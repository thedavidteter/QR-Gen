/**
 * Sign in through an identity hub (OAuth 2.1 authorization code + PKCE,
 * `scope=signin`), beside the magic link. Optional: on only when the config
 * names a `hub`.
 *
 *   GET {prefix}/auth/hub         302 → the hub's authorize page
 *   GET {prefix}/signin/callback  302 → signInRedirect, sets the session cookie
 *
 * The hub proves who the person is and answers with `{ user: { kind, email,
 * name, … } }` from its token endpoint. This Worker fetched that reply itself,
 * over TLS (or a service binding), for a one-time code bound to its own PKCE
 * verifier, so the reply needs no signature and no shared secret. A person
 * without an email on the hub (an access-code holder) cannot sign in here.
 *
 * The hub keeps no record of this product: registration is stateless (the
 * same name and return address always give the same client id), so it is
 * repeated on every start rather than cached.
 */
import type { Bindings, HubFetcher, HubSignInIdentity, HubTarget, HubTargetOptions, ResolvedConfig, SessionPayload } from './types.ts'
import {
  DEFAULT_SESSION_TTL_SEC, b64url, formatSessionCookie, readCookie,
  sessionCookie, signSession, timingSafeEqual, verifySessionRequest,
} from './auth.ts'
import { isSuperadminEmail } from './plans.ts'
import { HubLinkConflictError, type AccountsStore } from './store.ts'

export const HUB_STATE_TTL_SEC = 600
export const DEFAULT_HUB_ORIGIN = 'https://setandsignal.com'

export interface HubUser {
  sub?: string
  user_id?: string
  hub_sub?: string
  hubUserId?: string
  kind?: string
  email?: string
  email_verified?: boolean
  name?: string
  role?: string
  scope?: string
  site?: string
  orgSlug?: string
  org_slug?: string
  orgName?: string
  org_name?: string
  hubRoomSlug?: string
  hub_room_slug?: string
  plan?: {
    room?: string
    tier?: string
    onPlan?: boolean
    features?: unknown
  } | unknown
}

export type NormalizedHubIdentity = HubSignInIdentity

export interface StatelessHubOptions {
  clientName: string
  cookieName?: string
  stateCookieName?: string
  callbackPath?: string
  signInRedirect?: string
  sessionTtlSec?: number
  jwtSecretEnvName?: string
  defaultOrigin?: string
  originEnvName?: string
  bindingEnvName?: string
  fallbackBindingEnvNames?: readonly string[]
}

const HUB_ORG_SLUG_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/

function cleanHubOrgSlug(raw: unknown): string | null {
  const s = String(raw ?? '').trim().toLowerCase()
  return HUB_ORG_SLUG_RE.test(s) ? s : null
}

function stateCookieName(cfg: ResolvedConfig<any, any>): string {
  return cfg.cookieName + '_hub'
}

function readEnv(env: object, name: string): unknown {
  return (env as Record<string, unknown>)[name]
}

/** Resolve a hub target from `env` (service binding first, then fetch against origin). */
export function resolveHubTarget(env: object, opts?: HubTargetOptions): HubTarget | null {
  const originName = opts?.originEnvName || 'HUB_ORIGIN'
  const fromEnv = readEnv(env, originName)
  const rawOrigin = typeof fromEnv === 'string' && fromEnv.trim() ? fromEnv.trim() : (opts?.defaultOrigin || '')
  const origin = rawOrigin.replace(/\/+$/, '')
  if (!origin) return null
  const candidateBindings = [
    opts?.bindingEnvName || 'HUB',
    ...(opts?.fallbackBindingEnvNames || []),
  ]
  let binding: HubFetcher | undefined
  for (const name of candidateBindings) {
    const b = readEnv(env, name) as HubFetcher | undefined
    if (b && typeof b.fetch === 'function') {
      binding = b
      break
    }
  }
  const fetcher: HubFetcher = binding ?? { fetch: (i, init) => fetch(i, init) }
  return { origin, fetcher }
}

/** The hub's origin and how to reach it (a service binding when there is one). */
export function hubTarget(cfg: ResolvedConfig<any, any>, env: object): HubTarget | null {
  if (!cfg.hub) return null
  return resolveHubTarget(env, cfg.hub)
}

function plain(text: string, status = 400): Response {
  return new Response(text, { status, headers: { 'content-type': 'text/plain; charset=utf-8' } })
}

export function hubStateCookie(
  name: string,
  value: string,
  secure: boolean,
  maxAge = HUB_STATE_TTL_SEC,
  path = '/',
): string {
  return [`${name}=${value}`, 'HttpOnly', 'SameSite=Lax', `Path=${path}`, `Max-Age=${maxAge}`, secure ? 'Secure' : '']
    .filter(Boolean)
    .join('; ')
}

export function parseHubStateCookie(request: Request, name: string): { state: string; verifier: string; clientId: string } {
  // state and verifier are base64url (no dots); signed `ssc_<payload>.<sig>` client ids carry a dot, so join the rest.
  const [state = '', verifier = '', ...rest] = readCookie(request, name).split('.')
  return { state, verifier, clientId: rest.join('.') }
}

function stateCookie(cfg: ResolvedConfig<any, any>, value: string, secure: boolean, maxAge: number): string {
  return hubStateCookie(stateCookieName(cfg), value, secure, maxAge, cfg.routePrefix)
}

function randomToken(): string {
  const bytes = new Uint8Array(32)
  crypto.getRandomValues(bytes)
  return b64url(bytes)
}

async function challengeOf(verifier: string): Promise<string> {
  return b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)))
}

export async function registerHubClient(
  target: HubTarget,
  opts: { clientName: string; redirectUri: string },
): Promise<string> {
  try {
    const res = await target.fetcher.fetch(target.origin + '/api/v1/_oauth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ client_name: opts.clientName, redirect_uris: [opts.redirectUri] }),
    })
    const body = (await res.json().catch(() => ({}))) as { client_id?: string }
    const clientId = res.ok && typeof body.client_id === 'string' ? body.client_id : ''
    // The hub's client ids are signed: `ssc_<payload>.<signature>`, well past 200 characters for a
    // long redirect. Accept `[\w.-]{1,2000}`.
    return /^[\w.-]{1,2000}$/.test(clientId) ? clientId : ''
  } catch {
    return ''
  }
}

export type HubAuthPrompt = 'login' | 'select_account' | 'consent'

export function normalizeHubPrompt(raw: string | null | undefined): HubAuthPrompt | undefined {
  const s = String(raw || '').trim().toLowerCase()
  if (s === 'login' || s === 'select_account' || s === 'consent') return s
  return undefined
}

export async function buildHubAuthorizeUrl(
  target: HubTarget,
  opts: { clientId: string; redirectUri: string; state: string; verifier: string; scope?: string; prompt?: HubAuthPrompt },
): Promise<string> {
  const authorize = new URL(target.origin + '/api/v1/_oauth/authorize')
  const params = new URLSearchParams({
    response_type: 'code',
    scope: opts.scope || 'signin',
    client_id: opts.clientId,
    redirect_uri: opts.redirectUri,
    state: opts.state,
    code_challenge: await challengeOf(opts.verifier),
    code_challenge_method: 'S256',
  })
  const prompt = normalizeHubPrompt(opts.prompt)
  if (prompt) params.set('prompt', prompt)
  authorize.search = params.toString()
  return authorize.toString()
}

export async function exchangeHubCode(
  target: HubTarget,
  opts: { code: string; clientId: string; redirectUri: string; verifier: string },
): Promise<HubUser | null> {
  try {
    const res = await target.fetcher.fetch(target.origin + '/api/v1/_oauth/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code: opts.code,
        client_id: opts.clientId,
        redirect_uri: opts.redirectUri,
        code_verifier: opts.verifier,
      }).toString(),
    })
    const body = (await res.json().catch(() => ({}))) as { scope?: string; user?: HubUser }
    if (res.ok && body.scope === 'signin' && body.user && typeof body.user === 'object') return body.user
    return null
  } catch {
    return null
  }
}

export async function fetchHubUserInfo(target: HubTarget, accessToken: string): Promise<HubUser | null> {
  const tok = String(accessToken || '').trim()
  if (!tok) return null
  try {
    const res = await target.fetcher.fetch(target.origin + '/api/v1/_oauth/userinfo', {
      headers: { authorization: 'Bearer ' + tok },
    })
    if (!res.ok) return null
    const body = (await res.json().catch(() => null)) as { user?: HubUser } | null
    return body?.user && typeof body.user === 'object' ? body.user : null
  } catch {
    return null
  }
}

export function extractHubIdentity(user: HubUser | null | undefined): NormalizedHubIdentity {
  const rawSub = String(user?.sub || user?.user_id || user?.hub_sub || user?.hubUserId || '').trim()
  const hubSub = rawSub || null
  const rawEmail = String(user?.email || '').trim().toLowerCase()
  const emailValid = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(rawEmail) && rawEmail.length <= 200
  const emailVerified = user?.kind === 'email' && user?.email_verified !== false && emailValid
  const planObj = user?.plan && typeof user.plan === 'object' ? (user.plan as Record<string, unknown>) : null
  const planRoom = planObj && typeof planObj.room === 'string'
    ? (planObj.room === '' ? 'setandsignal' : planObj.room)
    : undefined
  const orgSlug =
    cleanHubOrgSlug(user?.orgSlug ?? user?.org_slug) ||
    cleanHubOrgSlug(user?.hubRoomSlug ?? user?.hub_room_slug) ||
    cleanHubOrgSlug(planRoom) ||
    null
  const hubRoomSlug =
    cleanHubOrgSlug(user?.hubRoomSlug ?? user?.hub_room_slug) ||
    cleanHubOrgSlug(planRoom) ||
    orgSlug
  const rawOrgName = typeof (user?.orgName ?? user?.org_name) === 'string'
    ? String(user?.orgName ?? user?.org_name).trim()
    : ''
  const orgName = rawOrgName || null
  const rawTier = planObj && typeof planObj.tier === 'string' ? planObj.tier.trim().toLowerCase() : ''
  const hubTier = rawTier || null
  const role = typeof user?.role === 'string' && user.role.trim() ? user.role.trim() : null
  const hubRole = role ? role.toLowerCase() : null
  return {
    hubSub,
    hubUserId: hubSub,
    email: emailValid ? rawEmail : null,
    emailVerified,
    kind: String(user?.kind || ''),
    name: typeof user?.name === 'string' && user.name.trim() ? user.name.trim() : null,
    role,
    scope: typeof user?.scope === 'string' && user.scope.trim() ? user.scope.trim() : null,
    site: typeof user?.site === 'string' && user.site.trim() ? user.site.trim() : null,
    orgSlug,
    orgName,
    hubRoomSlug,
    hubTier,
    hubRole,
  }
}

/** GET {prefix}/auth/hub — register, then send the person to the hub. */
export async function startHubSignIn(cfg: ResolvedConfig<any, any>, env: object, request: Request): Promise<Response> {
  const target = hubTarget(cfg, env)
  if (!target || !cfg.hub) return plain('Sign-in through the hub is not set up here.', 404)
  const url = new URL(request.url)
  const redirectUri = url.origin + cfg.routePrefix + '/signin/callback'
  const clientId = await registerHubClient(target, { clientName: cfg.hub.clientName, redirectUri })
  if (!clientId) return plain('Could not reach the sign-in hub. Try again, or use the email link.', 502)

  const state = randomToken()
  const verifier = randomToken()
  const prompt = normalizeHubPrompt(url.searchParams.get('prompt'))
  const authorizeUrl = await buildHubAuthorizeUrl(target, { clientId, redirectUri, state, verifier, scope: 'signin', prompt })
  const secure = url.protocol === 'https:'
  return new Response(null, {
    status: 302,
    headers: {
      location: authorizeUrl,
      'set-cookie': stateCookie(cfg, `${state}.${verifier}.${clientId}`, secure, HUB_STATE_TTL_SEC),
    },
  })
}

/** GET {prefix}/signin/callback — trade the code for who the person is. */
export async function finishHubSignIn(
  cfg: ResolvedConfig<any, any>, b: Bindings, env: object, store: AccountsStore, request: Request,
): Promise<Response> {
  const target = hubTarget(cfg, env)
  if (!target) return plain('Sign-in through the hub is not set up here.', 404)
  if (!b.jwtSecret) return plain('Sign-in is not configured on this deployment.', 503)
  const url = new URL(request.url)
  const secure = url.protocol === 'https:'
  const clear = stateCookie(cfg, '', secure, 0)

  const back = (reason: string) => {
    const to = cfg.signInRedirect + (cfg.signInRedirect.includes('?') ? '&' : '?') + 'signin=' + reason
    return new Response(null, { status: 302, headers: { location: to, 'set-cookie': clear } })
  }
  if (url.searchParams.get('error')) return back('cancelled')

  const { state, verifier, clientId } = parseHubStateCookie(request, stateCookieName(cfg))
  const given = url.searchParams.get('state') || ''
  const code = url.searchParams.get('code') || ''
  if (!state || !verifier || !clientId || !code || !timingSafeEqual(given, state)) return back('expired')

  const user = await exchangeHubCode(target, {
    code,
    clientId,
    redirectUri: url.origin + cfg.routePrefix + '/signin/callback',
    verifier,
  })
  if (!user) return back('failed')

  const id = extractHubIdentity(user)
  if (!id.emailVerified || !id.email) return back('no-email')

  let account
  try {
    account = await store.upsertByHub(
      id.hubSub || undefined,
      id.email,
      isSuperadminEmail(cfg.superadminEmails, id.email, b.superadminEmailsExtra),
      { emailVerified: true },
    )
  } catch (err) {
    if (err instanceof HubLinkConflictError) return back('conflict')
    return back('failed')
  }
  let hookResult: { orgSlug?: string | null; hubRole?: string | null } | void = undefined
  if (cfg.hub?.onHubSignIn) {
    try {
      hookResult = await cfg.hub.onHubSignIn({ account, identity: id, env })
    } catch {
      return back('failed')
    }
  }
  const hubOrgSlug = cleanHubOrgSlug(hookResult?.orgSlug) || id.orgSlug || id.hubRoomSlug || undefined
  const hubRole = (typeof hookResult?.hubRole === 'string' && hookResult.hubRole.trim()
    ? hookResult.hubRole.trim().toLowerCase()
    : id.hubRole) || undefined
  const hubId = account.hubSub || id.hubSub || undefined
  const exp = Math.floor(Date.now() / 1000) + cfg.sessionTtlSec
  const jwt = await signSession(b.jwtSecret, {
    sub: account.id,
    email: account.email,
    ...(hubId ? { hubSub: hubId, hubUserId: hubId } : {}),
    ...(hubOrgSlug ? { hubOrgSlug } : {}),
    ...(hubRole ? { hubRole } : {}),
    exp,
  })
  const headers = new Headers({ location: cfg.signInRedirect })
  headers.append('set-cookie', sessionCookie(cfg, jwt, secure))
  headers.append('set-cookie', clear)
  return new Response(null, { status: 302, headers })
}

function statelessStateCookieName(opts: StatelessHubOptions): string {
  return opts.stateCookieName || `${opts.cookieName || 'ss_hub_session'}_hub`
}

/**
 * Stateless Hub SSO start (`GET /auth/hub`) for D1-light / KV-less Workers.
 * Stores PKCE verifier + state + clientId in an `HttpOnly; SameSite=Lax` cookie.
 */
export async function startStatelessHubSignIn(
  request: Request,
  env: object,
  opts: StatelessHubOptions,
): Promise<Response> {
  const target = resolveHubTarget(env, {
    defaultOrigin: opts.defaultOrigin || DEFAULT_HUB_ORIGIN,
    originEnvName: opts.originEnvName,
    bindingEnvName: opts.bindingEnvName,
    fallbackBindingEnvNames: opts.fallbackBindingEnvNames,
  })
  if (!target) return plain('Sign-in through the hub is not set up here.', 404)
  const url = new URL(request.url)
  const callbackPath = opts.callbackPath || '/signin/callback'
  const redirectUri = url.origin + callbackPath
  const clientId = await registerHubClient(target, { clientName: opts.clientName, redirectUri })
  if (!clientId) return plain('Could not reach the sign-in hub. Try again later.', 502)

  const state = randomToken()
  const verifier = randomToken()
  const prompt = normalizeHubPrompt(url.searchParams.get('prompt'))
  const authorizeUrl = await buildHubAuthorizeUrl(target, {
    clientId,
    redirectUri,
    state,
    verifier,
    scope: 'signin',
    prompt,
  })
  const secure = url.protocol === 'https:'
  return new Response(null, {
    status: 302,
    headers: {
      location: authorizeUrl,
      'set-cookie': hubStateCookie(statelessStateCookieName(opts), `${state}.${verifier}.${clientId}`, secure, HUB_STATE_TTL_SEC, '/'),
    },
  })
}

/**
 * Stateless Hub SSO callback (`GET /signin/callback`) for D1-light / KV-less Workers.
 * Fails closed (`503`) if `JWT_SECRET` is missing; otherwise mints an HS256 JWT cookie
 * carrying `sub`, `email`, `hubSub`, `hubOrgSlug`, and `hubRole`.
 */
export async function finishStatelessHubSignIn(
  request: Request,
  env: object,
  opts: StatelessHubOptions,
): Promise<Response> {
  const target = resolveHubTarget(env, {
    defaultOrigin: opts.defaultOrigin || DEFAULT_HUB_ORIGIN,
    originEnvName: opts.originEnvName,
    bindingEnvName: opts.bindingEnvName,
    fallbackBindingEnvNames: opts.fallbackBindingEnvNames,
  })
  if (!target) return plain('Sign-in through the hub is not set up here.', 404)
  const secretRaw = readEnv(env, opts.jwtSecretEnvName || 'JWT_SECRET')
  const jwtSecret = typeof secretRaw === 'string' ? secretRaw.trim() : ''
  if (!jwtSecret) return plain('Sign-in is not configured on this deployment.', 503)

  const url = new URL(request.url)
  const secure = url.protocol === 'https:'
  const stateCookieId = statelessStateCookieName(opts)
  const clear = hubStateCookie(stateCookieId, '', secure, 0, '/')
  const redirectTarget = opts.signInRedirect || '/'
  const back = (reason: string) => {
    const to = redirectTarget + (redirectTarget.includes('?') ? '&' : '?') + 'signin=' + reason
    return new Response(null, { status: 302, headers: { location: to, 'set-cookie': clear } })
  }
  if (url.searchParams.get('error')) return back('cancelled')

  const { state, verifier, clientId } = parseHubStateCookie(request, stateCookieId)
  const given = url.searchParams.get('state') || ''
  const code = url.searchParams.get('code') || ''
  if (!state || !verifier || !clientId || !code || !timingSafeEqual(given, state)) return back('expired')

  const callbackPath = opts.callbackPath || '/signin/callback'
  const user = await exchangeHubCode(target, {
    code,
    clientId,
    redirectUri: url.origin + callbackPath,
    verifier,
  })
  if (!user) return back('failed')

  const id = extractHubIdentity(user)
  if (!id.emailVerified || !id.email) return back('no-email')

  const ttl = opts.sessionTtlSec ?? DEFAULT_SESSION_TTL_SEC
  const exp = Math.floor(Date.now() / 1000) + ttl
  const hubOrgSlug = id.orgSlug || id.hubRoomSlug || undefined
  const sub = id.hubSub || `email:${id.email}`
  const jwt = await signSession(jwtSecret, {
    sub,
    email: id.email,
    ...(id.hubSub ? { hubSub: id.hubSub, hubUserId: id.hubSub } : {}),
    ...(hubOrgSlug ? { hubOrgSlug } : {}),
    ...(id.hubRole ? { hubRole: id.hubRole } : {}),
    exp,
  })
  const headers = new Headers({ location: redirectTarget })
  headers.append(
    'set-cookie',
    formatSessionCookie({
      cookieName: opts.cookieName || 'ss_hub_session',
      token: jwt,
      secure,
      maxAgeSec: ttl,
    }),
  )
  headers.append('set-cookie', clear)
  return new Response(null, { status: 302, headers })
}

/** Verify a stateless Hub session cookie or Bearer JWT signed with `JWT_SECRET`. */
export async function verifyStatelessHubSession(
  request: Request,
  env: object,
  opts?: Pick<StatelessHubOptions, 'cookieName' | 'jwtSecretEnvName'> & { allowBearer?: boolean },
): Promise<SessionPayload | null> {
  const secretRaw = readEnv(env, opts?.jwtSecretEnvName || 'JWT_SECRET')
  const jwtSecret = typeof secretRaw === 'string' ? secretRaw.trim() : ''
  if (!jwtSecret) return null
  const res = await verifySessionRequest(
    request,
    jwtSecret,
    opts?.cookieName || 'ss_hub_session',
    { allowBearer: opts?.allowBearer ?? true },
  )
  return res ? res.payload : null
}
