/**
 * oauth-server.ts — Zero-dependency stateless-client OAuth 2.1 + PKCE server (MIT).
 * Supports three scopes:
 *   - `mcp`: rotating 90-day refresh token + 1h access JWT (for AI / MCP connectors)
 *   - `platform`: owner-only fleet management connector scope
 *   - `signin`: opaque 1h `ssi_...` token + `/userinfo` for cross-app SSO
 */

import type { KVNamespaceLike } from '../env-types.ts'
import { constantTimeEqual } from '../org/org.ts'

export const OAUTH_ACCESS_TTL_SEC = 3600
export const OAUTH_GRANT_DAYS = 90
const REQUEST_TTL_SEC = 600
const CODE_TTL_SEC = 300
const ROTATE_GRACE_MS = 120_000
export const OAUTH_SCOPE = 'mcp'
export const PLATFORM_SCOPE = 'platform'
export const SIGNIN_SCOPE = 'signin'
const SIGNIN_TTL_SEC = 3600
export const MAX_REDIRECT_URIS = 12

export interface OAuthSession {
  sub?: string
  role?: string
  permissions?: string[]
  pat?: string
}

export interface OAuthDeps {
  secret: string
  kv: KVNamespaceLike | null
  kvKey: (k: string) => string
  loadPats: () => Promise<Record<string, any>>
  savePats: (reg: Record<string, any>, by: string) => Promise<void>
  mint: (claims: Record<string, unknown>, ttlSec: number) => Promise<string>
  roleOk: (role: string) => boolean
  platformAdmin?: (s: OAuthSession) => boolean
  identify?: (s: OAuthSession) => Promise<Record<string, unknown> | null>
  siteHost?: string
  now?: () => number
}

export interface OAuthResult {
  status: number
  body?: unknown
  location?: string
}

const enc = new TextEncoder()

function b64urlBytes(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i])
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
function b64urlText(s: string): string { return b64urlBytes(enc.encode(s)) }
function unb64urlText(s: string): string {
  const pad = s.length % 4 === 0 ? '' : '='.repeat(4 - (s.length % 4))
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + pad)
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)))
}
async function sha256(s: string): Promise<string> {
  return b64urlBytes(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s))))
}
function randomToken(bytes = 32): string {
  return b64urlBytes(crypto.getRandomValues(new Uint8Array(bytes)))
}
async function hmac(secret: string, data: string): Promise<string> {
  const base = await crypto.subtle.digest('SHA-256', enc.encode('pc-oauth-v1|' + secret))
  const key = await crypto.subtle.importKey('raw', base, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return b64urlBytes(new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(data))))
}
const nowOf = (d: OAuthDeps) => (d.now ? d.now() : Date.now())

export function authServerMetadata(origin: string, basePath = '/api/v1/_oauth') {
  const o = origin.replace(/\/+$/, '')
  const b = basePath.replace(/\/+$/, '')
  return {
    issuer: o,
    authorization_endpoint: `${o}${b}/authorize`,
    token_endpoint: `${o}${b}/token`,
    registration_endpoint: `${o}${b}/register`,
    revocation_endpoint: `${o}${b}/revoke`,
    userinfo_endpoint: `${o}${b}/userinfo`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    revocation_endpoint_auth_methods_supported: ['none'],
    scopes_supported: [OAUTH_SCOPE, PLATFORM_SCOPE, SIGNIN_SCOPE],
  }
}

export function redirectUriOk(u: string): boolean {
  if (typeof u !== 'string' || u.length > 500) return false
  let p: URL
  try { p = new URL(u) } catch { return false }
  if (p.hash) return false
  if (p.protocol === 'https:') return true
  return p.protocol === 'http:' && (p.hostname === 'localhost' || p.hostname === '127.0.0.1' || p.hostname === '[::1]')
}

export interface OAuthClient {
  name: string
  redirectUris: string[]
}

export async function registerClient(d: OAuthDeps, body: Record<string, unknown>): Promise<OAuthResult> {
  const uris = Array.isArray(body?.redirect_uris) ? body.redirect_uris.map(String) : []
  if (!uris.length || uris.length > MAX_REDIRECT_URIS || !uris.every(redirectUriOk)) {
    return { status: 400, body: { error: 'invalid_redirect_uri', error_description: `Provide 1 to ${MAX_REDIRECT_URIS} https (or localhost http) redirect_uris.` } }
  }
  const name = String(body?.client_name || 'OAuth Client').replace(/[\r\n<>]+/g, ' ').trim().slice(0, 60) || 'OAuth Client'
  const payload = b64urlText(JSON.stringify({ n: name, r: uris }))
  const clientId = 'pc_' + payload + '.' + (await hmac(d.secret, 'client|' + payload))
  return {
    status: 201,
    body: {
      client_id: clientId,
      client_id_issued_at: Math.floor(nowOf(d) / 1000),
      client_name: name,
      redirect_uris: uris,
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    },
  }
}

export async function readClient(d: OAuthDeps, clientId: string): Promise<OAuthClient | null> {
  const s = String(clientId || '')
  if (!s.startsWith('pc_')) return null
  const dot = s.lastIndexOf('.')
  if (dot < 4) return null
  const payload = s.slice(3, dot)
  if (!constantTimeEqual(s.slice(dot + 1), await hmac(d.secret, 'client|' + payload))) return null
  try {
    const o = JSON.parse(unb64urlText(payload)) as { n?: string; r?: unknown[] }
    if (!Array.isArray(o.r) || !o.r.length) return null
    return { name: String(o.n || 'OAuth Client'), redirectUris: o.r.map(String) }
  } catch {
    return null
  }
}

function withParams(uri: string, params: Record<string, string>): string {
  const u = new URL(uri)
  for (const [k, v] of Object.entries(params)) if (v) u.searchParams.set(k, v)
  return u.toString()
}

export function wantsPlatform(scope: string, resource: string): boolean {
  if (String(scope || '').split(/\s+/).includes(PLATFORM_SCOPE)) return true
  try { return /\/platform\/mcp$/.test(new URL(String(resource || '')).pathname.replace(/\/+$/, '')) } catch { return false }
}

export function wantsSignin(scope: string): boolean {
  return String(scope || '').split(/\s+/).includes(SIGNIN_SCOPE)
}

export function firstParty(d: OAuthDeps, redirectUri: string): boolean {
  const site = String(d.siteHost || '').toLowerCase()
  if (!site) return false
  let u: URL
  try { u = new URL(redirectUri) } catch { return false }
  if (u.protocol !== 'https:') return false
  const h = u.hostname.toLowerCase()
  return (h === site || h.endsWith('.' + site)) && /\/signin\/callback$/.test(u.pathname)
}

export function scopeOfSession(d: OAuthDeps, s: OAuthSession | null): { scope: string; role?: string } | null {
  if (!s || s.pat) return null
  const perms = Array.isArray(s.permissions) ? s.permissions : []
  if (perms.includes('*')) return { scope: 'operator' }
  const role = String(s.role || '')
  if (role && d.roleOk(role) && perms.includes('role:' + role)) return { scope: role, role }
  return null
}

export async function startAuthorize(d: OAuthDeps, q: URLSearchParams, consentPath = '/connect'): Promise<OAuthResult> {
  if (!d.kv) return { status: 503, body: { error: 'temporarily_unavailable', error_description: 'KV store required for OAuth requests.' } }
  const client = await readClient(d, q.get('client_id') || '')
  if (!client) return { status: 400, body: { error: 'invalid_client', error_description: 'Unknown client_id.' } }
  const redirectUri = q.get('redirect_uri') || (client.redirectUris.length === 1 ? client.redirectUris[0] : '')
  if (!redirectUri || !client.redirectUris.includes(redirectUri)) {
    return { status: 400, body: { error: 'invalid_redirect_uri', error_description: 'Unregistered redirect_uri.' } }
  }
  const state = q.get('state') || ''
  const fail = (error: string, error_description: string): OAuthResult => ({
    status: 302,
    location: withParams(redirectUri, { error, error_description, state }),
  })
  if (q.get('response_type') !== 'code') return fail('unsupported_response_type', 'Only code flow is supported.')
  const challenge = q.get('code_challenge') || ''
  if (!/^[A-Za-z0-9_-]{43,128}$/.test(challenge) || (q.get('code_challenge_method') || 'plain') !== 'S256') {
    return fail('invalid_request', 'PKCE S256 is required.')
  }
  const rid = randomToken(18)
  const resource = (q.get('resource') || '').slice(0, 300)
  const platform = wantsPlatform(q.get('scope') || '', resource)
  const signin = !platform && wantsSignin(q.get('scope') || '')
  const rawPrompt = String(q.get('prompt') || '').trim().toLowerCase()
  const prompt = rawPrompt === 'login' || rawPrompt === 'select_account' || rawPrompt === 'consent' ? rawPrompt : ''
  const req = {
    clientId: q.get('client_id'),
    clientName: client.name,
    redirectUri,
    state,
    challenge,
    resource,
    platform,
    signin,
    prompt,
    first: !prompt && signin && firstParty(d, redirectUri),
    at: nowOf(d),
  }
  await d.kv.put(d.kvKey('oauth:req:' + rid), JSON.stringify(req), { expirationTtl: REQUEST_TTL_SEC })
  return { status: 302, location: `${consentPath}?req=${encodeURIComponent(rid)}` }
}

export async function readOAuthRequest(d: OAuthDeps, rid: string): Promise<any | null> {
  if (!d.kv || !/^[A-Za-z0-9_-]{10,64}$/.test(String(rid || ''))) return null
  const raw = await d.kv.get(d.kvKey('oauth:req:' + rid))
  if (!raw) return null
  try { return JSON.parse(raw) } catch { return null }
}

export async function approveAuthorize(d: OAuthDeps, rid: string, session: OAuthSession | null, allow: boolean): Promise<OAuthResult> {
  const req = await readOAuthRequest(d, rid)
  if (!req) return { status: 404, body: { error: 'Authorization request expired.' } }
  if (!allow) {
    await d.kv!.delete(d.kvKey('oauth:req:' + rid))
    return { status: 200, body: { redirect: withParams(req.redirectUri, { error: 'access_denied', state: req.state }) } }
  }
  if (!session) return { status: 401, body: { error: 'Sign in required.' } }
  if (req.signin) {
    const sc = scopeOfSession(d, session)
    if (!sc) return { status: 403, body: { error: 'Session cannot sign in to external apps.' } }
    const who = d.identify ? await d.identify(session) : { sub: String(session.sub || '') }
    if (!who) return { status: 403, body: { error: 'Account is not authorized.' } }
    const user = { ...who, sub: String(session.sub || ''), scope: sc.scope, role: String((who as any).role || sc.role || sc.scope) }
    const code = randomToken(32)
    await d.kv!.put(
      d.kvKey('oauth:code:' + (await sha256(code))),
      JSON.stringify({ clientId: req.clientId, clientName: req.clientName, redirectUri: req.redirectUri, challenge: req.challenge, scope: SIGNIN_SCOPE, user }),
      { expirationTtl: CODE_TTL_SEC },
    )
    await d.kv!.delete(d.kvKey('oauth:req:' + rid))
    return { status: 200, body: { redirect: withParams(req.redirectUri, { code, state: req.state }) } }
  }
  let sc = scopeOfSession(d, session)
  if (!sc) return { status: 403, body: { error: session.pat ? 'Agent tokens cannot approve new connections.' : 'Session cannot approve connections.' } }
  if (req.platform) {
    if (!(d.platformAdmin && d.platformAdmin(session))) {
      return { status: 403, body: { error: 'Only the platform owner can authorize platform scope.' } }
    }
    sc = { scope: PLATFORM_SCOPE }
  }
  const code = randomToken(32)
  await d.kv!.put(
    d.kvKey('oauth:code:' + (await sha256(code))),
    JSON.stringify({ clientId: req.clientId, clientName: req.clientName, redirectUri: req.redirectUri, challenge: req.challenge, scope: sc.scope, role: sc.role || '', by: String(session.sub || '') }),
    { expirationTtl: CODE_TTL_SEC },
  )
  await d.kv!.delete(d.kvKey('oauth:req:' + rid))
  return { status: 200, body: { redirect: withParams(req.redirectUri, { code, state: req.state }) } }
}

export async function userinfo(d: OAuthDeps, authorization: string): Promise<OAuthResult> {
  const m = /^Bearer\s+(ssi_[A-Za-z0-9_-]{20,100})$/i.exec(String(authorization || '').trim())
  if (!m || !d.kv) return { status: 401, body: { error: 'invalid_token' } }
  const raw = await d.kv.get(d.kvKey('oauth:signin:' + (await sha256(m[1]))))
  if (!raw) return { status: 401, body: { error: 'invalid_token' } }
  try { return { status: 200, body: { user: JSON.parse(raw) } } } catch { return { status: 401, body: { error: 'invalid_token' } } }
}

function tokenErr(error: string, error_description: string, status = 400): OAuthResult {
  return { status, body: { error, error_description } }
}

async function issuePatJwt(d: OAuthDeps, row: any, origin: string) {
  const scope = String(row.scope || 'operator')
  const claims: Record<string, unknown> = {
    sub: 'pat:' + row.id,
    type: 'staff',
    sessionId: crypto.randomUUID(),
    permissions: scope === 'operator' || scope === PLATFORM_SCOPE ? ['*'] : ['role:' + scope],
    pat: row.id,
    oc: 1,
    site: origin,
  }
  if (scope === PLATFORM_SCOPE) claims.plat = 1
  else if (scope !== 'operator') claims.role = scope
  return {
    access_token: await d.mint(claims, OAUTH_ACCESS_TTL_SEC),
    token_type: 'Bearer',
    expires_in: OAUTH_ACCESS_TTL_SEC,
    scope: scope === PLATFORM_SCOPE ? PLATFORM_SCOPE : OAUTH_SCOPE,
  }
}

export async function exchangeToken(d: OAuthDeps, form: URLSearchParams, origin: string, authorization?: string): Promise<OAuthResult> {
  const grant = form.get('grant_type') || ''
  let clientId = form.get('client_id') || ''
  if (!clientId && authorization) {
    const m = /^Basic\s+([A-Za-z0-9+/=]+)$/i.exec(authorization.trim())
    if (m) {
      try {
        const raw = atob(m[1])
        const sep = raw.indexOf(':')
        clientId = decodeURIComponent((sep < 0 ? raw : raw.slice(0, sep)).replace(/\+/g, '%20'))
      } catch { /* ignore */ }
    }
  }

  if (grant === 'authorization_code') {
    if (!d.kv) return tokenErr('temporarily_unavailable', 'KV store unavailable.', 503)
    const code = form.get('code') || ''
    if (!code) return tokenErr('invalid_request', 'code is required.')
    const key = d.kvKey('oauth:code:' + (await sha256(code)))
    const raw = await d.kv.get(key)
    if (!raw) return tokenErr('invalid_grant', 'Code is invalid, expired, or used.')
    await d.kv.delete(key)
    const rec = JSON.parse(raw) as any
    if (!clientId || clientId !== rec.clientId) return tokenErr('invalid_grant', 'Client mismatch.')
    if ((form.get('redirect_uri') || rec.redirectUri) !== rec.redirectUri) return tokenErr('invalid_grant', 'redirect_uri mismatch.')
    const verifier = form.get('code_verifier') || ''
    if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier) || !constantTimeEqual(await sha256(verifier), rec.challenge)) {
      return tokenErr('invalid_grant', 'PKCE verifier mismatch.')
    }
    if (rec.scope === SIGNIN_SCOPE) {
      const access = 'ssi_' + randomToken(32)
      const user = { ...(rec.user || {}), site: origin }
      await d.kv.put(d.kvKey('oauth:signin:' + (await sha256(access))), JSON.stringify(user), { expirationTtl: SIGNIN_TTL_SEC })
      return { status: 200, body: { access_token: access, token_type: 'Bearer', expires_in: SIGNIN_TTL_SEC, scope: SIGNIN_SCOPE, user } }
    }
    const now = nowOf(d)
    const id = 'pat_' + crypto.randomUUID().replace(/-/g, '').slice(0, 20)
    const secret = randomToken(32)
    const refreshHash = await sha256(secret)
    const reg = await d.loadPats()
    reg[id] = {
      id,
      label: `${rec.clientName} · ${String(rec.by || '').replace(/^op:/, '')}`.slice(0, 80),
      createdAt: now,
      expiresAt: now + OAUTH_GRANT_DAYS * 86400_000,
      revoked: false,
      by: rec.by,
      scope: rec.scope,
      oauth: { client: rec.clientName, clientHash: await sha256(clientId), refresh: refreshHash, prev: '', rotatedAt: 0, site: origin },
    }
    await d.savePats(reg, rec.by)
    return { status: 200, body: { ...(await issuePatJwt(d, reg[id], origin)), refresh_token: `pcr_${id}.${secret}` } }
  }

  if (grant === 'refresh_token') {
    const rt = form.get('refresh_token') || ''
    const m = /^pcr_(pat_[A-Za-z0-9]{1,40})\.([A-Za-z0-9_-]{20,100})$/.exec(rt)
    if (!m) return tokenErr('invalid_grant', 'Invalid refresh token format.')
    const [, id, secret] = m
    const reg = await d.loadPats()
    const row = reg[id]
    const now = nowOf(d)
    if (!row || !row.oauth || row.revoked) return tokenErr('invalid_grant', 'Connection revoked or missing.')
    if (row.expiresAt && now > Number(row.expiresAt)) return tokenErr('invalid_grant', 'Connection expired.')
    if (row.oauth.clientHash && !constantTimeEqual(await sha256(clientId), row.oauth.clientHash)) {
      return tokenErr('invalid_grant', 'Client mismatch.')
    }
    const h = await sha256(secret)
    const current = constantTimeEqual(h, String(row.oauth.refresh || ''))
    const justRotated = !current && !!row.oauth.prev && constantTimeEqual(h, String(row.oauth.prev)) && now - Number(row.oauth.rotatedAt || 0) < ROTATE_GRACE_MS
    if (!current && !justRotated) return tokenErr('invalid_grant', 'Refresh token already rotated.')
    const nextSecret = randomToken(32)
    const nextHash = await sha256(nextSecret)
    reg[id] = {
      ...row,
      expiresAt: now + OAUTH_GRANT_DAYS * 86400_000,
      oauth: { ...row.oauth, refresh: nextHash, prev: current ? row.oauth.refresh : row.oauth.prev, rotatedAt: now },
    }
    await d.savePats(reg, String(row.by || ''))
    return { status: 200, body: { ...(await issuePatJwt(d, reg[id], origin)), refresh_token: `pcr_${id}.${nextSecret}` } }
  }

  return tokenErr('unsupported_grant_type', 'Use authorization_code or refresh_token.')
}

export async function revokeToken(d: OAuthDeps, form: URLSearchParams): Promise<OAuthResult> {
  const m = /^pcr_(pat_[A-Za-z0-9]{1,40})\.([A-Za-z0-9_-]{20,100})$/.exec(form.get('token') || '')
  if (!m) return { status: 200, body: {} }
  const reg = await d.loadPats()
  const row = reg[m[1]]
  if (row && row.oauth && !row.revoked && constantTimeEqual(await sha256(m[2]), String(row.oauth.refresh || ''))) {
    reg[m[1]] = { ...row, revoked: true, revokedAt: nowOf(d) }
    await d.savePats(reg, String(row.by || ''))
  }
  return { status: 200, body: {} }
}
