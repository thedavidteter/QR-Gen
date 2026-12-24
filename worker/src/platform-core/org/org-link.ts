import type { D1DatabaseLike } from '../env-types.ts'
import type { SessionPayload } from '../accounts/types.ts'
import { bearerToken, verifySessionRequest } from '../accounts/auth.ts'
import { constantTimeEqual, randomHex } from './org.ts'

const ORG_SLUG_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/
const AUTHORIZED_HUB_ROLES = new Set(['operator', 'exec', 'admin', 'owner'])

export function normalizeOrgSlug(raw: unknown): string | null {
  const s = String(raw ?? '').trim().toLowerCase()
  return ORG_SLUG_RE.test(s) ? s : null
}

export function isAuthorizedHubRole(role: unknown): boolean {
  const r = String(role ?? '').trim().toLowerCase()
  return AUTHORIZED_HUB_ROLES.has(r)
}

export interface HubLinkedOrg {
  id: string
  slug: string
  name: string
  plan: string
  ownerAccountId: string | null
  hubRoomSlug: string | null
  createdAt: string
  updatedAt: string
  created: boolean
}

export interface EnsureHubLinkedOrgOptions {
  hubRoomSlug: string | null | undefined
  ownerAccountId: string
  name?: string | null
  plan?: string | null
  idPrefix?: string
  onCreate?: (db: D1DatabaseLike, orgId: string) => Promise<void>
}

function rowToLinkedOrg(row: Record<string, unknown>, created: boolean): HubLinkedOrg {
  return {
    id: String(row.id),
    slug: String(row.slug),
    name: String(row.name || row.slug),
    plan: String(row.plan || 'free'),
    ownerAccountId: row.owner_account_id ? String(row.owner_account_id) : null,
    hubRoomSlug: row.hub_room_slug ? String(row.hub_room_slug) : null,
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
    created,
  }
}

/**
 * Resolve or provision an `orgs` row linked to a Hub room slug (`hub_room_slug`).
 *
 * Security & co-member rules:
 * 1. Match `hub_room_slug = ?` first and return as-is WITHOUT overwriting `owner_account_id`
 *    (allows co-members of the same Hub room to share the organization).
 * 2. Only if no `hub_room_slug` match exists, match `slug = ? AND hub_room_slug IS NULL AND owner_account_id IS NULL`
 *    (claims an unowned seeded org only; never hijacks or exposes an org owned by another account).
 * 3. Otherwise create a new org row with `hub_room_slug = ?` and `owner_account_id = ?`,
 *    disambiguating `slug` if a standalone org already owns that slug.
 */
export async function ensureHubLinkedOrg(
  db: D1DatabaseLike,
  opts: EnsureHubLinkedOrgOptions,
): Promise<HubLinkedOrg | null> {
  const hubRoomSlug = normalizeOrgSlug(opts.hubRoomSlug)
  const ownerAccountId = String(opts.ownerAccountId || '').trim()
  if (!hubRoomSlug || !ownerAccountId) return null

  const selectCols = 'id, slug, name, plan, owner_account_id, hub_room_slug, created_at, updated_at'

  // 1. Existing org already linked to this Hub room (co-members share without overwriting owner).
  const byHub = await db
    .prepare(`SELECT ${selectCols} FROM orgs WHERE hub_room_slug = ? ORDER BY created_at ASC LIMIT 1`)
    .bind(hubRoomSlug)
    .first<Record<string, unknown>>()
  if (byHub) return rowToLinkedOrg(byHub, false)

  // 2. Unowned seeded org with matching slug (never match an owned org).
  const displayName = String(opts.name || '').trim().slice(0, 120) || hubRoomSlug
  const now = new Date().toISOString()
  const unowned = await db
    .prepare(
      `SELECT ${selectCols} FROM orgs
       WHERE slug = ? AND hub_room_slug IS NULL AND owner_account_id IS NULL
       LIMIT 1`,
    )
    .bind(hubRoomSlug)
    .first<Record<string, unknown>>()
  if (unowned) {
    await db
      .prepare(
        `UPDATE orgs
         SET owner_account_id = ?, hub_room_slug = ?, name = COALESCE(NULLIF(name, ''), ?), updated_at = ?
         WHERE id = ? AND hub_room_slug IS NULL AND owner_account_id IS NULL`,
      )
      .bind(ownerAccountId, hubRoomSlug, displayName, now, String(unowned.id))
      .run()
    const claimed = await db
      .prepare(`SELECT ${selectCols} FROM orgs WHERE id = ? LIMIT 1`)
      .bind(String(unowned.id))
      .first<Record<string, unknown>>()
    if (claimed && String(claimed.hub_room_slug || '') === hubRoomSlug) {
      return rowToLinkedOrg(claimed, false)
    }
    const racedByHub = await db
      .prepare(`SELECT ${selectCols} FROM orgs WHERE hub_room_slug = ? ORDER BY created_at ASC LIMIT 1`)
      .bind(hubRoomSlug)
      .first<Record<string, unknown>>()
    if (racedByHub) return rowToLinkedOrg(racedByHub, false)
  }

  // 3. Create a new org row (disambiguating slug if a standalone org already uses it).
  const plan = String(opts.plan || 'free').trim().toLowerCase() || 'free'
  const prefix = opts.idPrefix || 'org_'
  const tryInsert = async (slugCandidate: string): Promise<HubLinkedOrg | null> => {
    const id = prefix + randomHex(12)
    try {
      await db
        .prepare(
          `INSERT INTO orgs (id, slug, name, plan, owner_account_id, hub_room_slug, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(id, slugCandidate, displayName, plan, ownerAccountId, hubRoomSlug, now, now)
        .run()
      const created = await db
        .prepare(`SELECT ${selectCols} FROM orgs WHERE id = ? LIMIT 1`)
        .bind(id)
        .first<Record<string, unknown>>()
      if (created) {
        if (opts.onCreate) await opts.onCreate(db, String(created.id))
        return rowToLinkedOrg(created, true)
      }
      return null
    } catch {
      return null
    }
  }

  const firstAttempt = await tryInsert(hubRoomSlug)
  if (firstAttempt) return firstAttempt

  // Check if a concurrent co-member created it first.
  const concurrent = await db
    .prepare(`SELECT ${selectCols} FROM orgs WHERE hub_room_slug = ? ORDER BY created_at ASC LIMIT 1`)
    .bind(hubRoomSlug)
    .first<Record<string, unknown>>()
  if (concurrent) return rowToLinkedOrg(concurrent, false)

  // Slug collided with another owner's standalone org -> disambiguate.
  const disambiguated = `${hubRoomSlug.slice(0, 55)}-${randomHex(3)}`
  const secondAttempt = await tryInsert(disambiguated)
  if (secondAttempt) return secondAttempt

  const finalCheck = await db
    .prepare(`SELECT ${selectCols} FROM orgs WHERE hub_room_slug = ? ORDER BY created_at ASC LIMIT 1`)
    .bind(hubRoomSlug)
    .first<Record<string, unknown>>()
  return finalCheck ? rowToLinkedOrg(finalCheck, false) : null
}

export interface VerifiedOrgContext {
  orgId: string
  via: 'admin' | 'api-key' | 'hub-session' | 'dev-bypass'
  actorId: string | null
  email: string | null
  hubRole: string | null
  superadmin: boolean
}

export type VerifiedOrgResult =
  | { ok: true; context: VerifiedOrgContext }
  | { ok: false; status: 400 | 401 | 403; error: string }

export interface ResolveVerifiedOrgOptions {
  requestedOrgId?: string | null
  cookieName?: string
  jwtSecretEnvName?: string
  apiKeysEnvName?: string
  fallbackApiKeysEnvNames?: readonly string[]
  extraAdminEnvNames?: readonly string[]
  defaultAdminOrgId?: string | null
  defaultDevOrgId?: string | null
  requireOrgId?: boolean
  allowDevBypass?: boolean
  lookupApiKey?: (token: string) => Promise<{ orgId: string; actorId?: string | null } | null>
  resolveSessionOrg?: (session: SessionPayload) => Promise<string | null>
}

function parseApiKeyMap(raw: unknown): Array<[string, string]> {
  if (typeof raw !== 'string' || !raw.trim()) return []
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return []
    const entries: Array<[string, string]> = []
    for (const [key, val] of Object.entries(parsed)) {
      const k = String(key || '').trim()
      const org = normalizeOrgSlug(val)
      if (k && org) entries.push([k, org])
    }
    return entries
  } catch {
    return []
  }
}

function readCandidateApiToken(request: Request): string {
  const bearer = bearerToken(request).trim()
  if (bearer) return bearer
  return String(request.headers.get('X-API-Key') || '').trim()
}

/**
 * Fail-closed organization context resolver for standalone Workers.
 * Precedence:
 *   1. `PLATFORM_ADMIN_TOKEN || ADMIN_TOKEN` (plus optional `extraAdminEnvNames`) -> admin
 *   2. `ORG_API_KEYS` / `ORG_KEYS` / `lookupApiKey` (`sk_live_*`) -> locked to key's org (403 on mismatch)
 *   3. Verified Hub/App session cookie or Bearer JWT (`JWT_SECRET`) -> locked to session's org (403 on mismatch)
 *   4. Explicit local dev bypass ONLY when `(DEV_MODE === 'true' || DEV_AUTH_BYPASS === 'true') && ENVIRONMENT !== 'production'`
 *   5. Otherwise 401 Unauthorized.
 */
export async function resolveVerifiedOrgContext(
  request: Request,
  env: object,
  opts?: ResolveVerifiedOrgOptions,
): Promise<VerifiedOrgResult> {
  const e = (env || {}) as Record<string, unknown>
  const url = new URL(request.url)
  const rawRequested =
    opts?.requestedOrgId !== undefined && opts?.requestedOrgId !== null
      ? String(opts.requestedOrgId)
      : (request.headers.get('X-Org-Id') ?? url.searchParams.get('orgId') ?? url.searchParams.get('org') ?? '')
  const trimmedRequested = rawRequested.trim()
  const requestedOrg = trimmedRequested ? normalizeOrgSlug(trimmedRequested) : null
  const requireOrgId = opts?.requireOrgId !== false

  const token = readCandidateApiToken(request)

  // 1. Admin / operator shared bearer token.
  const primaryAdmin = String(e.PLATFORM_ADMIN_TOKEN || e.ADMIN_TOKEN || '').trim()
  const adminCandidates = [primaryAdmin]
  for (const k of opts?.extraAdminEnvNames || []) {
    const val = String(e[k] || '').trim()
    if (val) adminCandidates.push(val)
  }
  let isAdmin = false
  if (token) {
    for (const secret of adminCandidates) {
      if (secret && constantTimeEqual(token, secret)) isAdmin = true
    }
  }
  if (isAdmin) {
    if (trimmedRequested && !requestedOrg) {
      return { ok: false, status: 400, error: 'Missing or invalid orgId' }
    }
    const fallbackOrg = opts?.defaultAdminOrgId ? normalizeOrgSlug(opts.defaultAdminOrgId) : null
    const orgId = requestedOrg || fallbackOrg || ''
    if (requireOrgId && !orgId) {
      return { ok: false, status: 400, error: 'Missing or invalid orgId' }
    }
    return {
      ok: true,
      context: {
        orgId,
        via: 'admin',
        actorId: null,
        email: null,
        hubRole: 'admin',
        superadmin: true,
      },
    }
  }

  // 2. Scoped API key (ORG_API_KEYS / ORG_KEYS / lookupApiKey).
  if (token) {
    const keyEnvNames = [
      opts?.apiKeysEnvName || 'ORG_API_KEYS',
      ...(opts?.fallbackApiKeysEnvNames || ['ORG_KEYS']),
    ]
    let matchedOrg: string | null = null
    for (const envName of keyEnvNames) {
      for (const [k, org] of parseApiKeyMap(e[envName])) {
        if (constantTimeEqual(token, k)) matchedOrg = org
      }
    }
    let matchedActor: string | null = null
    if (!matchedOrg && opts?.lookupApiKey) {
      const found = await opts.lookupApiKey(token)
      if (found) {
        matchedOrg = normalizeOrgSlug(found.orgId)
        matchedActor = found.actorId ?? null
      }
    }
    if (matchedOrg) {
      if (trimmedRequested && !requestedOrg) {
        return { ok: false, status: 400, error: 'Missing or invalid orgId' }
      }
      if (requestedOrg && requestedOrg !== matchedOrg) {
        return { ok: false, status: 403, error: 'Organization mismatch for API key' }
      }
      return {
        ok: true,
        context: {
          orgId: matchedOrg,
          via: 'api-key',
          actorId: matchedActor,
          email: null,
          hubRole: null,
          superadmin: false,
        },
      }
    }
  }

  // 3. Verified Hub / App session cookie or Bearer JWT.
  const jwtSecret = String(e[opts?.jwtSecretEnvName || 'JWT_SECRET'] || '').trim()
  if (jwtSecret) {
    const verified = await verifySessionRequest(
      request,
      jwtSecret,
      opts?.cookieName || 'ss_hub_session',
      { allowBearer: true },
    )
    if (verified) {
      const session = verified.payload
      let sessionOrg = normalizeOrgSlug(session.hubOrgSlug)
      if (!sessionOrg && opts?.resolveSessionOrg) {
        sessionOrg = normalizeOrgSlug(await opts.resolveSessionOrg(session))
      }
      if (!sessionOrg) {
        return { ok: false, status: 403, error: 'Session does not carry a verified organization' }
      }
      if (trimmedRequested && !requestedOrg) {
        return { ok: false, status: 400, error: 'Missing or invalid orgId' }
      }
      if (requestedOrg && requestedOrg !== sessionOrg) {
        return { ok: false, status: 403, error: 'Organization mismatch for session' }
      }
      return {
        ok: true,
        context: {
          orgId: sessionOrg,
          via: 'hub-session',
          actorId: session.sub || null,
          email: session.email || null,
          hubRole: session.hubRole || null,
          superadmin: false,
        },
      }
    }
  }

  // 4. Explicit local dev bypass (strictly forbidden in production).
  const envName = String(e.ENVIRONMENT || 'production').trim().toLowerCase()
  const devBypass =
    opts?.allowDevBypass !== false &&
    envName !== 'production' &&
    (String(e.DEV_MODE || '').trim().toLowerCase() === 'true' ||
      String(e.DEV_AUTH_BYPASS || '').trim().toLowerCase() === 'true')
  if (devBypass) {
    if (trimmedRequested && !requestedOrg) {
      return { ok: false, status: 400, error: 'Missing or invalid orgId' }
    }
    const devFallback = opts?.defaultDevOrgId !== undefined
      ? (opts.defaultDevOrgId ? normalizeOrgSlug(opts.defaultDevOrgId) : null)
      : 'default'
    const orgId = requestedOrg || devFallback || ''
    if (requireOrgId && !orgId) {
      return { ok: false, status: 400, error: 'Missing or invalid orgId' }
    }
    return {
      ok: true,
      context: {
        orgId,
        via: 'dev-bypass',
        actorId: 'dev-bypass',
        email: null,
        hubRole: 'operator',
        superadmin: false,
      },
    }
  }

  return { ok: false, status: 401, error: 'Unauthorized' }
}
