/**
 * Sign in with Google (OpenID Connect authorization code + PKCE + nonce),
 * beside the magic link and optional identity hub. Optional: on only when the
 * config includes `google`.
 *
 *   GET {prefix}/auth/google           302 → Google's authorize endpoint
 *   GET {prefix}/auth/google/callback  302 → signInRedirect, sets session cookie
 *
 * Zero dependencies: Web Crypto + fetch only. This Worker trades the one-time
 * authorization code directly with Google's token endpoint over TLS (with PKCE
 * `code_verifier`), then validates the returned ID token claims (`iss`, `aud`,
 * `exp`, `nonce`, `sub`, `email_verified`, `email`) fail-closed.
 *
 * By default, `resolveGoogleClient` checks `GOOGLE_CLIENT_ID` /
 * `GOOGLE_CLIENT_SECRET` first and falls back to `GOOGLE_ADS_CLIENT_ID` /
 * `GOOGLE_ADS_CLIENT_SECRET` so operators who already registered one Google
 * OAuth client for Ads / Business Profile / Photos Picker get sign-in with zero
 * extra client setup. Photos Picker scope stays strictly separate (incremental).
 */
import type { Bindings, GoogleSignInOptions, ResolvedConfig } from './types.ts'
import { b64url, b64urlToBytes, readCookie, sessionCookie, signSession, timingSafeEqual } from './auth.ts'
import { isSuperadminEmail } from './plans.ts'
import { GoogleLinkConflictError, type AccountsStore } from './store.ts'

export const GOOGLE_STATE_TTL_SEC = 600
export const DEFAULT_GOOGLE_SCOPE = 'openid email profile'
export const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth'
export const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token'
const VALID_ISSUERS = new Set(['https://accounts.google.com', 'accounts.google.com'])
const CLOCK_SKEW_SEC = 60

export interface ResolvedGoogleClient {
  clientId: string
  clientSecret: string
  scope: string
  prompt: string
  redirectUri?: string
}

export interface GoogleIdTokenClaims {
  iss?: string
  aud?: string | string[]
  exp?: number
  iat?: number
  nonce?: string
  sub?: string
  email?: string
  email_verified?: boolean | string
  name?: string
  picture?: string
  [key: string]: unknown
}

export interface NormalizedGoogleIdentity {
  googleSub: string
  email: string
  emailVerified: boolean
  name: string | null
}

export interface GoogleCallbackOptions {
  fetcher?: typeof fetch
  nowSec?: number
}

function readEnvString(env: object, name: string): string {
  const val = (env as Record<string, unknown>)[name]
  return typeof val === 'string' && val.trim() ? val.trim() : ''
}

function stateCookieName(cfg: ResolvedConfig<any, any>): string {
  return cfg.cookieName + '_google'
}

export function googleStateCookie(
  name: string,
  value: string,
  secure: boolean,
  maxAge = GOOGLE_STATE_TTL_SEC,
  path = '/',
): string {
  return [`${name}=${value}`, 'HttpOnly', 'SameSite=Lax', `Path=${path}`, `Max-Age=${maxAge}`, secure ? 'Secure' : '']
    .filter(Boolean)
    .join('; ')
}

export function parseGoogleStateCookie(
  request: Request,
  name: string,
): { state: string; verifier: string; nonce: string } {
  const parts = readCookie(request, name).split('.')
  if (parts.length !== 3) return { state: '', verifier: '', nonce: '' }
  return { state: parts[0] || '', verifier: parts[1] || '', nonce: parts[2] || '' }
}

function stateCookie(cfg: ResolvedConfig<any, any>, value: string, secure: boolean, maxAge: number): string {
  return googleStateCookie(stateCookieName(cfg), value, secure, maxAge, cfg.routePrefix)
}

function plain(text: string, status = 400): Response {
  return new Response(text, { status, headers: { 'content-type': 'text/plain; charset=utf-8' } })
}

function randomToken(): string {
  const bytes = new Uint8Array(32)
  crypto.getRandomValues(bytes)
  return b64url(bytes)
}

async function challengeOf(verifier: string): Promise<string> {
  return b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)))
}

/** Resolve Google OAuth client credentials from `env`, honoring fallbacks. */
export function resolveGoogleClient(
  cfg: Pick<ResolvedConfig<any, any>, 'google'>,
  env: object,
): ResolvedGoogleClient | null {
  const g: GoogleSignInOptions | undefined = cfg.google
  if (!g) return null
  const idNames = [g.clientIdEnvName || 'GOOGLE_CLIENT_ID', ...(g.fallbackClientIdEnvNames ?? ['GOOGLE_ADS_CLIENT_ID'])]
  const secretNames = [
    g.clientSecretEnvName || 'GOOGLE_CLIENT_SECRET',
    ...(g.fallbackClientSecretEnvNames ?? ['GOOGLE_ADS_CLIENT_SECRET']),
  ]
  const clientId = idNames.map((n) => readEnvString(env, n)).find(Boolean) || ''
  const clientSecret = secretNames.map((n) => readEnvString(env, n)).find(Boolean) || ''
  if (!clientId || !clientSecret) return null
  return {
    clientId,
    clientSecret,
    scope: (g.scope || DEFAULT_GOOGLE_SCOPE).trim() || DEFAULT_GOOGLE_SCOPE,
    prompt: (g.prompt || 'select_account').trim() || 'select_account',
    redirectUri: g.redirectUri?.trim() || undefined,
  }
}

export function googleCallbackUrl(cfg: ResolvedConfig<any, any>, client: ResolvedGoogleClient, origin: string): string {
  return client.redirectUri || origin + cfg.routePrefix + '/auth/google/callback'
}

export async function buildGoogleAuthorizeUrl(opts: {
  clientId: string
  redirectUri: string
  state: string
  verifier: string
  nonce: string
  scope?: string
  prompt?: string
}): Promise<string> {
  const u = new URL(GOOGLE_AUTH_URL)
  u.search = new URLSearchParams({
    client_id: opts.clientId,
    redirect_uri: opts.redirectUri,
    response_type: 'code',
    scope: opts.scope || DEFAULT_GOOGLE_SCOPE,
    access_type: 'online',
    prompt: opts.prompt || 'select_account',
    state: opts.state,
    nonce: opts.nonce,
    code_challenge: await challengeOf(opts.verifier),
    code_challenge_method: 'S256',
  }).toString()
  return u.toString()
}

/** Decode the JSON payload of a Google OIDC `id_token` returned directly by Google's token endpoint. */
export function parseGoogleIdTokenClaims(idToken: string): GoogleIdTokenClaims | null {
  const raw = String(idToken || '').trim()
  const parts = raw.split('.')
  if (parts.length !== 3 || !parts[1]) return null
  try {
    const json = new TextDecoder().decode(b64urlToBytes(parts[1]))
    const parsed = JSON.parse(json)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as GoogleIdTokenClaims) : null
  } catch {
    return null
  }
}

export type GoogleClaimCheck =
  | { ok: true; identity: NormalizedGoogleIdentity }
  | { ok: false; reason: 'failed' | 'no-email' }

/**
 * Validate Google OIDC ID token claims strictly fail-closed:
 *   - `iss` is accounts.google.com (with or without https://)
 *   - `aud` matches `clientId` exactly
 *   - `exp` is a finite timestamp still valid (60s clock skew grace)
 *   - `nonce` matches the cookie nonce in constant time
 *   - `sub` is a non-empty string <= 255 chars
 *   - `email_verified` is true (or 'true') and `email` is valid lowercase <= 200 chars
 */
export function verifyGoogleIdTokenClaims(
  claims: GoogleIdTokenClaims | null | undefined,
  expect: { clientId: string; nonce: string; nowSec?: number },
): GoogleClaimCheck {
  if (!claims || typeof claims !== 'object') return { ok: false, reason: 'failed' }
  const nowSec = expect.nowSec ?? Math.floor(Date.now() / 1000)

  if (typeof claims.iss !== 'string' || !VALID_ISSUERS.has(claims.iss)) {
    return { ok: false, reason: 'failed' }
  }
  const aud = claims.aud
  const audOk = typeof aud === 'string' && timingSafeEqual(aud, expect.clientId)
  if (!audOk) return { ok: false, reason: 'failed' }

  if (typeof claims.exp !== 'number' || !Number.isFinite(claims.exp) || claims.exp <= nowSec - CLOCK_SKEW_SEC) {
    return { ok: false, reason: 'failed' }
  }
  if (!expect.nonce || typeof claims.nonce !== 'string' || !timingSafeEqual(claims.nonce, expect.nonce)) {
    return { ok: false, reason: 'failed' }
  }
  const sub = typeof claims.sub === 'string' ? claims.sub.trim() : ''
  if (!sub || sub.length > 255) return { ok: false, reason: 'failed' }

  const email = typeof claims.email === 'string' ? claims.email.trim().toLowerCase() : ''
  const emailValid = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) && email.length <= 200
  const emailVerified = claims.email_verified === true || claims.email_verified === 'true'
  if (!emailValid || !emailVerified) return { ok: false, reason: 'no-email' }

  const rawName = typeof claims.name === 'string' ? claims.name.replace(/[\r\n]+/g, ' ').trim().slice(0, 120) : ''
  return {
    ok: true,
    identity: {
      googleSub: sub,
      email,
      emailVerified: true,
      name: rawName || null,
    },
  }
}

export async function exchangeGoogleCode(
  opts: { code: string; clientId: string; clientSecret: string; redirectUri: string; verifier: string },
  fetcher: typeof fetch = fetch,
): Promise<GoogleIdTokenClaims | null> {
  try {
    const res = await fetcher(GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code: opts.code,
        client_id: opts.clientId,
        client_secret: opts.clientSecret,
        redirect_uri: opts.redirectUri,
        code_verifier: opts.verifier,
      }).toString(),
    })
    const body = (await res.json().catch(() => null)) as { id_token?: string } | null
    if (!res.ok || !body || typeof body.id_token !== 'string') return null
    return parseGoogleIdTokenClaims(body.id_token)
  } catch {
    return null
  }
}

/** GET {prefix}/auth/google — mint state/PKCE/nonce cookie and redirect to Google. */
export async function startGoogleSignIn(
  cfg: ResolvedConfig<any, any>,
  env: object,
  request: Request,
): Promise<Response> {
  const client = resolveGoogleClient(cfg, env)
  if (!client) return plain('Sign-in with Google is not set up here.', 404)
  const url = new URL(request.url)
  const redirectUri = googleCallbackUrl(cfg, client, url.origin)
  const state = randomToken()
  const verifier = randomToken()
  const nonce = randomToken()
  const authorizeUrl = await buildGoogleAuthorizeUrl({
    clientId: client.clientId,
    redirectUri,
    state,
    verifier,
    nonce,
    scope: client.scope,
    prompt: client.prompt,
  })
  const secure = url.protocol === 'https:'
  return new Response(null, {
    status: 302,
    headers: {
      location: authorizeUrl,
      'set-cookie': stateCookie(cfg, `${state}.${verifier}.${nonce}`, secure, GOOGLE_STATE_TTL_SEC),
    },
  })
}

/** GET {prefix}/auth/google/callback — validate state/nonce/ID token and issue session cookie. */
export async function finishGoogleSignIn(
  cfg: ResolvedConfig<any, any>,
  b: Bindings,
  env: object,
  store: AccountsStore,
  request: Request,
  opts?: GoogleCallbackOptions,
): Promise<Response> {
  const client = resolveGoogleClient(cfg, env)
  if (!client) return plain('Sign-in with Google is not set up here.', 404)
  if (!b.jwtSecret) return plain('Sign-in is not configured on this deployment.', 503)
  const url = new URL(request.url)
  const secure = url.protocol === 'https:'
  const clear = stateCookie(cfg, '', secure, 0)

  const back = (reason: string) => {
    const to = cfg.signInRedirect + (cfg.signInRedirect.includes('?') ? '&' : '?') + 'signin=' + reason
    return new Response(null, { status: 302, headers: { location: to, 'set-cookie': clear } })
  }
  if (url.searchParams.get('error')) return back('cancelled')

  const { state, verifier, nonce } = parseGoogleStateCookie(request, stateCookieName(cfg))
  const given = url.searchParams.get('state') || ''
  const code = url.searchParams.get('code') || ''
  if (!state || !verifier || !nonce || !code || !timingSafeEqual(given, state)) return back('expired')

  const claims = await exchangeGoogleCode(
    {
      code,
      clientId: client.clientId,
      clientSecret: client.clientSecret,
      redirectUri: googleCallbackUrl(cfg, client, url.origin),
      verifier,
    },
    opts?.fetcher,
  )
  const checked = verifyGoogleIdTokenClaims(claims, {
    clientId: client.clientId,
    nonce,
    nowSec: opts?.nowSec,
  })
  if (!checked.ok) return back(checked.reason)

  let account
  try {
    account = await store.upsertByGoogle(
      checked.identity.googleSub,
      checked.identity.email,
      isSuperadminEmail(cfg.superadminEmails, checked.identity.email, b.superadminEmailsExtra),
      { emailVerified: checked.identity.emailVerified, displayName: checked.identity.name },
    )
  } catch (err) {
    if (err instanceof GoogleLinkConflictError) return back('conflict')
    return back('failed')
  }

  const exp = Math.floor(Date.now() / 1000) + cfg.sessionTtlSec
  const jwt = await signSession(b.jwtSecret, {
    sub: account.id,
    email: account.email,
    ...(account.hubSub ? { hubSub: account.hubSub, hubUserId: account.hubSub } : {}),
    googleSub: account.googleSub || checked.identity.googleSub,
    exp,
  })
  const headers = new Headers({ location: cfg.signInRedirect })
  headers.append('set-cookie', sessionCookie(cfg, jwt, secure))
  headers.append('set-cookie', clear)
  return new Response(null, { status: 302, headers })
}
