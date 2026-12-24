import type { D1DatabaseLike, KVNamespaceLike } from '../env-types.ts'
/**
 * accounts/auth — passwordless magic-link + stateless JWT sessions.
 *
 * Zero-dependency: the JWT is HMAC-SHA256 via Web Crypto; magic-link tokens
 * live in KV (single-use, short TTL). Nothing here is configurable beyond the
 * names (cookie, KV prefix, env keys): the algorithm, the constant-time
 * compare and the fail-closed production gates are fixed on purpose.
 */
import type { Bindings, ResolvedConfig, SessionPayload } from './types.ts'
import { DEFAULT_ENV_NAMES } from './types.ts'

// ---- base64url ------------------------------------------------------------
export function b64url(bytes: ArrayBuffer | Uint8Array): string {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  let s = ''
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i])
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
export function b64urlToBytes(str: string): Uint8Array<ArrayBuffer> {
  let s = str.replace(/-/g, '+').replace(/_/g, '/')
  while (s.length % 4) s += '='
  const bin = atob(s)
  const out = new Uint8Array(new ArrayBuffer(bin.length))
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}
const utf8 = (s: string) => new TextEncoder().encode(s)

/** Constant-time string compare — the only way a secret is ever compared here. */
export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let mismatch = 0
  for (let i = 0; i < a.length; i++) mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return mismatch === 0
}

export function bearerToken(request: Request): string {
  const header = request.headers.get('authorization') || ''
  return header.startsWith('Bearer ') ? header.slice(7) : ''
}

// ---- env resolution -------------------------------------------------------

/** Apply defaults to a consumer config. */
export function resolveConfig<L, P extends string>(config: {
  signInRedirect?: string
  sessionTtlSec?: number
  magicLinkTtlSec?: number
  envNames?: Partial<ResolvedConfig['envNames']>
} & Omit<ResolvedConfig<L, P>, 'signInRedirect' | 'sessionTtlSec' | 'magicLinkTtlSec' | 'envNames'>): ResolvedConfig<L, P> {
  return {
    ...config,
    signInRedirect: config.signInRedirect ?? '/',
    sessionTtlSec: config.sessionTtlSec ?? 60 * 60 * 24 * 30,
    magicLinkTtlSec: config.magicLinkTtlSec ?? 900,
    envNames: { ...DEFAULT_ENV_NAMES, ...(config.envNames || {}) },
  }
}

/** Read the bindings the module needs off a consumer's `env`, by configured name. */
export function readBindings(cfg: ResolvedConfig<any, any>, env: object): Bindings {
  const e = (env || {}) as Record<string, unknown>
  const n = cfg.envNames
  const str = (k: string): string | undefined => {
    const v = e[k]
    return typeof v === 'string' ? v : undefined
  }
  return {
    db: e[n.db] as D1DatabaseLike | undefined,
    kv: e[n.kv] as KVNamespaceLike | undefined,
    email: e[n.email] as Bindings['email'],
    emailFrom: str(n.emailFrom),
    environment: str(n.environment),
    adminToken: str(n.adminToken),
    jwtSecret: str(cfg.jwtSecretEnvName),
    superadminEmailsExtra: str(n.superadminEmails),
    stripeSecretKey: str(n.stripeSecretKey),
    stripeWebhookSecret: str(n.stripeWebhookSecret),
    squareAccessToken: str(n.squareAccessToken),
    squareLocationId: str(n.squareLocationId),
    squareWebhookKey: str(n.squareWebhookKey),
    squareEnvironment: str(n.squareEnvironment),
    squareApplicationId: str(n.squareApplicationId),
    squareWebhookUrl: str(n.squareWebhookUrl),
  }
}

// ---- production gates -----------------------------------------------------

/**
 * May this deployment return the magic link (`devLink`) in the API response?
 * Only outside production: in production, handing the sign-in link to the
 * caller is account takeover for ANY email (including the superadmin's), so a
 * production deploy without a working email binding must fail closed instead.
 */
export function devLinkAllowed(b: Pick<Bindings, 'environment'>): boolean {
  return b.environment !== 'production'
}

/**
 * May this deployment run in OPEN MODE — no admin token, so every operator
 * endpoint authorizes anyone? Only outside production, and only when the
 * secret really is unset.
 *
 * Nothing in the deploy path requires the secret: `wrangler deploy` succeeds
 * without it, a health check still says ok, and the app looks normal — while
 * any anonymous caller holds the platform superadmin's powers. So a production
 * deploy that forgot the token fails CLOSED (401 on operator routes) instead
 * of silently running wide open. Operators still sign in with magic links;
 * the token is only the platform-superadmin escape hatch.
 */
export function openModeAllowed(b: Pick<Bindings, 'environment' | 'adminToken'>): boolean {
  return !b.adminToken && b.environment !== 'production'
}

/**
 * Platform-superadmin gate: the admin bearer token (constant-time), or open
 * mode where that is allowed.
 */
export function isAdminAuthorized(request: Request, b: Pick<Bindings, 'environment' | 'adminToken'>): boolean {
  if (b.adminToken) return timingSafeEqual(bearerToken(request), b.adminToken)
  if (!openModeAllowed(b)) return false
  return !bearerToken(request)
}

// ---- JWT session ----------------------------------------------------------
async function hmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', utf8(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'])
}

export async function signSession(secret: string, payload: SessionPayload): Promise<string> {
  const withIat: SessionPayload = payload.iat ? payload : { ...payload, iat: Math.floor(Date.now() / 1000) }
  const header = b64url(utf8(JSON.stringify({ alg: 'HS256', typ: 'JWT' })))
  const body = b64url(utf8(JSON.stringify(withIat)))
  const data = `${header}.${body}`
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(secret), utf8(data))
  return `${data}.${b64url(sig)}`
}

export const DEFAULT_SESSION_TTL_SEC = 60 * 60 * 24 * 30

export async function verifySession(secret: string, token: string): Promise<SessionPayload | null> {
  if (!secret || typeof token !== 'string') return null
  const parts = token.split('.')
  if (parts.length !== 3) return null
  const data = `${parts[0]}.${parts[1]}`
  let ok = false
  try {
    ok = await crypto.subtle.verify('HMAC', await hmacKey(secret), b64urlToBytes(parts[2]), utf8(data))
  } catch { return null }
  if (!ok) return null
  try {
    const payload = JSON.parse(new TextDecoder().decode(b64urlToBytes(parts[1]))) as SessionPayload
    if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) return null
    const hubId = typeof payload.hubSub === 'string' && payload.hubSub.trim()
      ? payload.hubSub.trim()
      : typeof payload.hubUserId === 'string' && payload.hubUserId.trim()
        ? payload.hubUserId.trim()
        : ''
    if (hubId) {
      payload.hubSub = hubId
      payload.hubUserId = hubId
    }
    return payload
  } catch { return null }
}

// ---- magic-link tokens (KV, single-use) -----------------------------------
export async function mintMagicToken(cfg: ResolvedConfig<any, any>, b: Bindings, email: string, ttlSec = cfg.magicLinkTtlSec): Promise<string> {
  const bytes = new Uint8Array(32)
  crypto.getRandomValues(bytes)
  const token = b64url(bytes)
  await b.kv!.put(cfg.kvPrefix + 'magiclink:' + token, email, { expirationTtl: ttlSec })
  return token
}

export async function consumeMagicToken(cfg: ResolvedConfig<any, any>, b: Bindings, token: string): Promise<string | null> {
  const key = cfg.kvPrefix + 'magiclink:' + token
  const email = await b.kv!.get(key)
  if (email) await b.kv!.delete(key) // single use
  return email
}

// ---- session cookie -------------------------------------------------------
export function formatSessionCookie(opts: {
  cookieName: string
  token: string
  secure: boolean
  maxAgeSec?: number
  path?: string
  sameSite?: 'Lax' | 'Strict' | 'None'
}): string {
  const maxAge = opts.maxAgeSec ?? DEFAULT_SESSION_TTL_SEC
  return [
    `${opts.cookieName}=${opts.token}`,
    'HttpOnly',
    `SameSite=${opts.sameSite || 'Lax'}`,
    `Path=${opts.path || '/'}`,
    `Max-Age=${maxAge}`,
    opts.secure ? 'Secure' : '',
  ]
    .filter(Boolean)
    .join('; ')
}

export function formatClearCookie(opts: {
  cookieName: string
  secure: boolean
  path?: string
  sameSite?: 'Lax' | 'Strict' | 'None'
}): string {
  return [
    `${opts.cookieName}=`,
    'HttpOnly',
    `SameSite=${opts.sameSite || 'Lax'}`,
    `Path=${opts.path || '/'}`,
    'Max-Age=0',
    opts.secure ? 'Secure' : '',
  ]
    .filter(Boolean)
    .join('; ')
}

export function readCookie(request: Request, cookieName: string): string {
  const cookie = request?.headers?.get('cookie') || ''
  const m = cookie.match(new RegExp('(?:^|;\\s*)' + cookieName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '=([^;]+)'))
  return m ? m[1] : ''
}

export function readBearerOrCookieToken(request: Request, cookieName: string): { token: string; via: 'cookie' | 'bearer' | '' } {
  const fromCookie = readCookie(request, cookieName)
  if (fromCookie) return { token: fromCookie, via: 'cookie' }
  const bearer = bearerToken(request)
  if (bearer && bearer.split('.').length === 3) return { token: bearer, via: 'bearer' }
  return { token: '', via: '' }
}

export async function verifySessionRequest(
  request: Request,
  secret: string,
  cookieName: string,
  opts?: { allowBearer?: boolean },
): Promise<{ payload: SessionPayload; via: 'cookie' | 'bearer' } | null> {
  if (!secret) return null
  const { token, via } = opts?.allowBearer
    ? readBearerOrCookieToken(request, cookieName)
    : (() => {
        const c = readCookie(request, cookieName)
        return c ? { token: c, via: 'cookie' as const } : { token: '', via: '' as const }
      })()
  if (!token || !via) return null
  const payload = await verifySession(secret, token)
  return payload ? { payload, via } : null
}

export function sessionCookie(cfg: ResolvedConfig<any, any>, token: string, secure: boolean, maxAgeSec = cfg.sessionTtlSec): string {
  return formatSessionCookie({ cookieName: cfg.cookieName, token, secure, maxAgeSec })
}
export function clearCookie(cfg: ResolvedConfig<any, any>, secure: boolean): string {
  return formatClearCookie({ cookieName: cfg.cookieName, secure })
}
export function readSessionToken(cfg: ResolvedConfig<any, any>, request: Request): string {
  return readCookie(request, cfg.cookieName)
}

export const AUTH_MIN_IAT_KEY = 'auth_min_iat'

function minIatKey(cfg: ResolvedConfig<any, any>, scopeKey?: string): string {
  return `${cfg.kvPrefix}${scopeKey ? `${scopeKey}:` : ''}${AUTH_MIN_IAT_KEY}`
}

/** Instant break-glass cutoff ("sign out all sessions"). Fails OPEN on KV blip/absence. */
export async function minValidIat(cfg: ResolvedConfig<any, any>, b: Bindings, scopeKey?: string): Promise<number> {
  if (!b.kv) return 0
  try {
    const raw = await b.kv.get(minIatKey(cfg, scopeKey))
    return raw ? parseInt(raw, 10) || 0 : 0
  } catch {
    return 0
  }
}

export async function revokeSessionsBefore(
  cfg: ResolvedConfig<any, any>,
  b: Bindings,
  scopeKey?: string,
  nowSec = Math.floor(Date.now() / 1000),
): Promise<number> {
  if (!b.kv) throw new Error('KV store required for session revocation.')
  await b.kv.put(minIatKey(cfg, scopeKey), String(nowSec), { expirationTtl: 60 * 60 * 24 * 60 })
  return nowSec
}

/** The signed-in session from the cookie, or null. Honors `auth_min_iat` when `iat` is stamped. */
export async function currentSession(cfg: ResolvedConfig<any, any>, b: Bindings, request: Request): Promise<SessionPayload | null> {
  if (!b.jwtSecret) return null
  const token = readSessionToken(cfg, request)
  if (!token) return null
  const payload = await verifySession(b.jwtSecret, token)
  if (!payload) return null
  if (typeof payload.iat === 'number') {
    const minIat = await minValidIat(cfg, b)
    if (minIat && payload.iat < minIat) return null
  }
  return payload
}

// ---- KV rate limit --------------------------------------------------------
/** Fixed-window counter in KV. Fails OPEN (no KV, KV error → allowed). */
export async function rateLimit(cfg: ResolvedConfig<any, any>, b: Bindings, bucket: string, limit: number, windowSec: number): Promise<boolean> {
  if (!b.kv) return true
  const key = cfg.kvPrefix + 'rl:' + bucket
  try {
    const raw = await b.kv.get(key)
    const n = raw ? parseInt(raw, 10) || 0 : 0
    if (n >= limit) return false
    await b.kv.put(key, String(n + 1), { expirationTtl: windowSec })
    return true
  } catch {
    return true
  }
}
