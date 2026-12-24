/**
 * vault.ts — Encrypted Web Console Connections Vault seam (MIT).
 *
 * Reusable across Cloudflare Workers for storing, overlaying, and safely
 * managing allowlisted integration secrets in D1 without running
 * `wrangler secret put` for every key.
 *
 * Security invariants:
 *   - AES-256-GCM encrypted at rest using raw 32-byte key (64 hex chars) or
 *     SHA-256(key), matching the existing `v1.<b64u(iv)>.<b64u(ciphertext)>` format.
 *   - AAD bound to `'vault:' + name` so ciphertexts cannot be swapped across keys.
 *   - Strict allowlist enforcement on both overlay reads and HTTP PUT writes.
 *   - Secret values are NEVER returned by GET and NEVER passed to audit callbacks.
 *   - Enforces HTTP 401 when unauthenticated and HTTP 403 when `isSupportSession === true`.
 */

import type { D1DatabaseLike } from '../env-types.ts'

export type VaultValueKind = 'secret' | 'plain' | 'url' | 'email' | 'phone' | 'json'

export interface VaultGroup {
  id: string
  title: string
  description: string
}

export interface VaultKeySpec {
  group: string
  label: string
  secret: boolean
  kind: VaultValueKind
  placeholder?: string
  /** When `kind === 'json'`, require `client_email` + `private_key` (Google service account shape). */
  jsonShape?: 'object' | 'service_account'
}

export interface VaultItemSummary {
  key: string
  group: string
  label: string
  secret: boolean
  kind: VaultValueKind
  configured: boolean
  source: 'vault' | 'env' | null
  hint: string | null
  value: string | null
  updated_at: string | null
}

export interface VaultSummary {
  lockbox_ready: boolean
  groups: readonly VaultGroup[]
  items: Record<string, VaultItemSummary>
}

export interface VaultOverlayMetaEntry {
  hint: string | null
  updated_at: string | null
}

export interface VaultAuditEntry {
  keys: string[]
  cleared: string[]
  actor: string | null
}

export interface VaultOverlayOptions {
  allowlist: Record<string, VaultKeySpec>
  db?: D1DatabaseLike | null
  lockboxKey?: string
  lockboxKeyEnv?: string
  tableName?: string
}

export interface VaultRequestOptions {
  allowlist: Record<string, VaultKeySpec>
  groups: readonly VaultGroup[]
  db?: D1DatabaseLike | null
  lockboxKey?: string
  lockboxKeyEnv?: string
  tableName?: string
  isAuthenticated: boolean
  isSupportSession?: boolean
  isDirectOperator?: boolean
  actor?: string | null
  onAudit?: (entry: VaultAuditEntry) => Promise<void> | void
  validateValue?: (key: string, spec: VaultKeySpec, value: string) => string | null
  computeHint?: (key: string, spec: VaultKeySpec, value: string) => string | null
}

const DEFAULT_TABLE = 'integration_secrets'
const DEFAULT_KEY_ENV = 'LOCKBOX_KEY'
const MIN_KEY_LENGTH = 16
const TABLE_NAME_RE = /^[a-zA-Z_][a-zA-Z0-9_]*$/
const HEX_64_RE = /^[0-9a-f]{64}$/i
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/
const E164_PHONE_RE = /^\+[1-9]\d{6,14}$/
const NO_STORE_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex',
}

function sanitizeTableName(name?: string): string {
  const t = String(name || DEFAULT_TABLE).trim()
  if (!TABLE_NAME_RE.test(t)) {
    throw new Error(`Invalid vault table name: ${t}`)
  }
  return t
}

function isAllowedKey(allowlist: Record<string, VaultKeySpec>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(allowlist, key)
}

function b64uFromBytes(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i])
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function b64uToBytes(str: string): Uint8Array {
  const norm = String(str).replace(/-/g, '+').replace(/_/g, '/')
  const bin = atob(norm + '='.repeat((4 - (norm.length % 4)) % 4))
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
}

function jsonResp(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: NO_STORE_HEADERS })
}

export function isLockboxKeyReady(key: unknown): boolean {
  return String(key ?? '').length >= MIN_KEY_LENGTH
}

async function importVaultCryptoKey(key: string): Promise<CryptoKey> {
  const secret = String(key ?? '')
  if (secret.length < MIN_KEY_LENGTH) {
    throw new Error('LOCKBOX_KEY is not set (16+ characters) — refusing to handle vault secrets.')
  }
  let raw: Uint8Array
  if (HEX_64_RE.test(secret)) {
    raw = new Uint8Array(32)
    for (let i = 0; i < 32; i++) {
      raw[i] = parseInt(secret.slice(i * 2, i * 2 + 2), 16)
    }
  } else {
    raw = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret)))
  }
  return crypto.subtle.importKey('raw', toArrayBuffer(raw), { name: 'AES-GCM' }, false, ['encrypt', 'decrypt'])
}

export function renderVaultSchema(opts?: { tableName?: string }): string {
  const table = sanitizeTableName(opts?.tableName)
  return [
    `CREATE TABLE IF NOT EXISTS ${table} (`,
    `  key TEXT PRIMARY KEY,`,
    `  value_enc TEXT NOT NULL,`,
    `  hint TEXT,`,
    `  updated_at TEXT NOT NULL DEFAULT (datetime('now')),`,
    `  updated_by TEXT`,
    `);`,
  ].join('\n') + '\n'
}

export async function encryptVaultValue(key: string, name: string, plaintext: string): Promise<string> {
  const cryptoKey = await importVaultCryptoKey(key)
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const aad = new TextEncoder().encode('vault:' + name)
  const ct = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv), additionalData: toArrayBuffer(aad) },
    cryptoKey,
    new TextEncoder().encode(String(plaintext)),
  )
  return 'v1.' + b64uFromBytes(iv) + '.' + b64uFromBytes(new Uint8Array(ct))
}

export async function decryptVaultValue(key: string, name: string, encoded: string): Promise<string | null> {
  const cryptoKey = await importVaultCryptoKey(key)
  const parts = String(encoded ?? '').split('.')
  if (parts.length !== 3 || parts[0] !== 'v1') return null
  try {
    const iv = b64uToBytes(parts[1])
    const ct = b64uToBytes(parts[2])
    const aad = new TextEncoder().encode('vault:' + name)
    const pt = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(iv), additionalData: toArrayBuffer(aad) },
      cryptoKey,
      toArrayBuffer(ct),
    )
    return new TextDecoder().decode(pt)
  } catch {
    return null
  }
}

export function computeVaultHint(name: string, spec: VaultKeySpec, value: string): string | null {
  if (!spec || !spec.secret) return null
  const s = String(value ?? '')
  if (!s) return null
  if (name === 'GOOGLE_SA_JSON' || spec.kind === 'json') {
    try {
      const parsed = JSON.parse(s) as Record<string, unknown>
      if (parsed && typeof parsed.client_email === 'string' && parsed.client_email.trim()) {
        return 'sa:' + parsed.client_email.trim()
      }
    } catch {
      // fall through to masked hint
    }
    return '••••'
  }
  if (s.length <= 4) return '••••'
  return '••••' + s.slice(-4)
}

export function validateVaultValue(name: string, spec: VaultKeySpec, value: string): string | null {
  if (spec.kind === 'url') {
    let parsed: URL
    try {
      parsed = new URL(value)
    } catch {
      return `${name} must be a valid URL.`
    }
    const isHttps = parsed.protocol === 'https:'
    const isLocalHttp =
      parsed.protocol === 'http:' && (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost')
    if (!isHttps && !isLocalHttp) {
      return `${name} must use https:// (or http://localhost / http://127.0.0.1 for local tests).`
    }
  } else if (spec.kind === 'email') {
    if (value.length > 200 || !EMAIL_RE.test(value)) {
      return `${name} must be a valid email address.`
    }
  } else if (spec.kind === 'phone') {
    if (!E164_PHONE_RE.test(value)) {
      return `${name} must be a valid E.164 phone number (e.g. +17655550100).`
    }
  } else if (spec.kind === 'json') {
    let parsed: unknown
    try {
      parsed = JSON.parse(value)
    } catch {
      return `${name} must be valid JSON.`
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return `${name} must be a JSON object.`
    }
    const requireSa = spec.jsonShape === 'service_account' || name === 'GOOGLE_SA_JSON'
    if (requireSa) {
      const obj = parsed as Record<string, unknown>
      if (typeof obj.client_email !== 'string' || !obj.client_email.trim()) {
        return `${name} must include client_email.`
      }
      if (typeof obj.private_key !== 'string' || !obj.private_key.trim()) {
        return `${name} must include private_key.`
      }
    }
  }
  return null
}

function getRawEnv<E extends Record<string, unknown>>(env: E): E {
  return (env && (env as { __rawEnv?: E }).__rawEnv) || env
}

function getVaultMeta(env: Record<string, unknown>): Record<string, VaultOverlayMetaEntry> {
  return (env && (env as { __vaultMeta?: Record<string, VaultOverlayMetaEntry> }).__vaultMeta) || {}
}

function attachOverlayMeta<E extends Record<string, unknown>>(
  overlay: E,
  rawEnv: E,
  meta: Record<string, VaultOverlayMetaEntry>,
): E {
  Object.defineProperty(overlay, '__vaultMeta', { value: meta, enumerable: false, configurable: true })
  Object.defineProperty(overlay, '__rawEnv', { value: rawEnv, enumerable: false, configurable: true })
  return overlay
}

/**
 * Overlay decrypted vault rows onto `env` (non-mutating copy).
 * Safe no-op if DB/LOCKBOX_KEY is missing or the table has not been migrated yet.
 * Skips unknown/non-allowlisted keys and corrupt/tampered rows silently.
 */
export async function createVaultOverlay<E extends Record<string, unknown>>(
  env: E,
  opts: VaultOverlayOptions,
): Promise<E> {
  if (!env) return env
  const rawEnv = getRawEnv(env)
  const keyEnv = opts.lockboxKeyEnv || DEFAULT_KEY_ENV
  const lockboxKey = opts.lockboxKey ?? String(rawEnv[keyEnv] ?? '')
  const db = (opts.db ?? (rawEnv.DB as D1DatabaseLike | undefined)) || null
  if (!db || !isLockboxKeyReady(lockboxKey)) return env

  const table = sanitizeTableName(opts.tableName)
  let rows: Array<{ key?: string; value_enc?: string; hint?: string | null; updated_at?: string | null }>
  try {
    const res = await db
      .prepare(`SELECT key, value_enc, hint, updated_at FROM ${table}`)
      .all<{ key?: string; value_enc?: string; hint?: string | null; updated_at?: string | null }>()
    rows = res?.results || []
  } catch {
    return env
  }

  const decrypted: Record<string, string> = {}
  const meta: Record<string, VaultOverlayMetaEntry> = {}
  for (const row of rows) {
    const key = row?.key
    if (!key || !isAllowedKey(opts.allowlist, key)) continue
    if (typeof row.value_enc !== 'string' || !row.value_enc) continue
    const val = await decryptVaultValue(lockboxKey, key, row.value_enc)
    if (val === null || val === '') continue
    decrypted[key] = val
    meta[key] = { hint: row.hint ?? null, updated_at: row.updated_at ?? null }
  }

  const overlay = { ...rawEnv, ...decrypted } as E
  return attachOverlayMeta(overlay, rawEnv, meta)
}

export function buildVaultSummary(
  env: Record<string, unknown>,
  opts: {
    allowlist: Record<string, VaultKeySpec>
    groups: readonly VaultGroup[]
    lockboxKey?: string
    lockboxKeyEnv?: string
    computeHint?: (key: string, spec: VaultKeySpec, value: string) => string | null
  },
): VaultSummary {
  const rawEnv = getRawEnv(env || {})
  const vaultMeta = getVaultMeta(env || {})
  const keyEnv = opts.lockboxKeyEnv || DEFAULT_KEY_ENV
  const lockboxKey = opts.lockboxKey ?? String(rawEnv[keyEnv] ?? '')
  const hintFn = opts.computeHint || computeVaultHint
  const items: Record<string, VaultItemSummary> = {}

  for (const [key, spec] of Object.entries(opts.allowlist)) {
    const meta = Object.prototype.hasOwnProperty.call(vaultMeta, key) ? vaultMeta[key] : null
    const rawVal = rawEnv[key]
    const activeVal = env ? env[key] : undefined
    const hasVault = meta !== null
    const hasEnv = rawVal !== undefined && rawVal !== null && String(rawVal) !== ''
    const source: 'vault' | 'env' | null = hasVault ? 'vault' : hasEnv ? 'env' : null
    const configured = source !== null
    const hint = hasVault
      ? meta.hint
      : hasEnv && spec.secret
        ? hintFn(key, spec, String(rawVal))
        : null
    items[key] = {
      key,
      group: spec.group,
      label: spec.label,
      secret: spec.secret,
      kind: spec.kind,
      configured,
      source,
      hint,
      value: spec.secret ? null : configured ? String(activeVal ?? '') : '',
      updated_at: hasVault ? meta.updated_at || null : null,
    }
  }

  return {
    lockbox_ready: isLockboxKeyReady(lockboxKey),
    groups: opts.groups,
    items,
  }
}

/**
 * Handle `GET` and `PUT` for a Connections Vault settings endpoint.
 * Strictly enforces:
 *   - 401 when `!opts.isAuthenticated`
 *   - 403 when `opts.isSupportSession === true` or `opts.isDirectOperator === false`
 * Never returns plaintext secret values or passes secret values to `onAudit`.
 */
export async function handleVaultRequest(
  request: Request,
  env: Record<string, unknown>,
  opts: VaultRequestOptions,
): Promise<Response> {
  if (!opts.isAuthenticated) {
    return jsonResp({ error: 'Sign in required.' }, 401)
  }
  if (opts.isSupportSession === true || opts.isDirectOperator === false) {
    return jsonResp({ error: 'Only a direct operator session can manage integration secrets.' }, 403)
  }

  const rawEnv = getRawEnv(env || {})
  const keyEnv = opts.lockboxKeyEnv || DEFAULT_KEY_ENV
  const lockboxKey = opts.lockboxKey ?? String(rawEnv[keyEnv] ?? '')
  const db = (opts.db ?? (rawEnv.DB as D1DatabaseLike | undefined)) || null
  const table = sanitizeTableName(opts.tableName)
  const hintFn = opts.computeHint || computeVaultHint

  if (request.method === 'GET') {
    return jsonResp(
      buildVaultSummary(env, {
        allowlist: opts.allowlist,
        groups: opts.groups,
        lockboxKey,
        lockboxKeyEnv: keyEnv,
        computeHint: hintFn,
      }),
      200,
    )
  }

  if (request.method === 'PUT') {
    let body: unknown
    try {
      body = await request.json()
    } catch {
      return jsonResp({ error: 'Invalid JSON body.' }, 400)
    }
    if (
      !body ||
      typeof body !== 'object' ||
      !('values' in body) ||
      !(body as { values?: unknown }).values ||
      typeof (body as { values?: unknown }).values !== 'object' ||
      Array.isArray((body as { values?: unknown }).values)
    ) {
      return jsonResp({ error: 'Expected { values: { ... } }.' }, 400)
    }

    const values = (body as { values: Record<string, unknown> }).values
    const toSet: Array<[string, VaultKeySpec, string]> = []
    const toClear: string[] = []

    for (const [key, rawVal] of Object.entries(values)) {
      if (!isAllowedKey(opts.allowlist, key)) {
        return jsonResp({ error: `Key is not allowed in the connections vault: ${key}` }, 400)
      }
      const spec = opts.allowlist[key]
      if (rawVal === null || (typeof rawVal === 'string' && rawVal.trim() === '')) {
        toClear.push(key)
        continue
      }
      if (typeof rawVal !== 'string') {
        return jsonResp({ error: `${key} must be a string or null.` }, 400)
      }
      const val = rawVal.trim()
      const err = validateVaultValue(key, spec, val) || (opts.validateValue ? opts.validateValue(key, spec, val) : null)
      if (err) return jsonResp({ error: err }, 400)
      toSet.push([key, spec, val])
    }

    if (!isLockboxKeyReady(lockboxKey)) {
      return jsonResp({ error: `${keyEnv} is not set (${MIN_KEY_LENGTH}+ characters) on this Worker.` }, 503)
    }
    if (!db) {
      return jsonResp({ error: 'The D1 database is not bound on this Worker.' }, 500)
    }

    const actor = opts.actor ?? null
    for (const key of toClear) {
      await db.prepare(`DELETE FROM ${table} WHERE key = ?`).bind(key).run()
    }
    for (const [key, spec, val] of toSet) {
      const enc = await encryptVaultValue(lockboxKey, key, val)
      const hint = hintFn(key, spec, val)
      await db
        .prepare(
          `INSERT INTO ${table} (key, value_enc, hint, updated_at, updated_by) VALUES (?, ?, ?, datetime('now'), ?) ` +
            `ON CONFLICT(key) DO UPDATE SET value_enc = excluded.value_enc, hint = excluded.hint, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
        )
        .bind(key, enc, hint, actor)
        .run()
    }

    if (opts.onAudit) {
      try {
        await opts.onAudit({
          keys: toSet.map(([k]) => k),
          cleared: toClear,
          actor,
        })
      } catch {
        // Audit callback failure never breaks the save.
      }
    }

    const refreshed = await createVaultOverlay(rawEnv, {
      allowlist: opts.allowlist,
      db,
      lockboxKey,
      lockboxKeyEnv: keyEnv,
      tableName: table,
    })

    return jsonResp(
      buildVaultSummary(refreshed, {
        allowlist: opts.allowlist,
        groups: opts.groups,
        lockboxKey,
        lockboxKeyEnv: keyEnv,
        computeHint: hintFn,
      }),
      200,
    )
  }

  return jsonResp({ error: 'Method not allowed.' }, 405)
}
