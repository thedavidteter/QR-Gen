/**
 * Set & Signal Hub OAuth 2.1 + PKCE SSO, HS256 JWT sessions, and Bearer auth
 * for qr-gen (matching platform-core hub.ts / auth.ts protocol).
 */
import type { Env, QrAccount, SessionUser } from './types.ts';
import { extractHubIdentity, type HubUser } from './platform-core/accounts/hub.ts';
import { isAuthorizedHubRole, normalizeOrgSlug } from './platform-core/org/org-link.ts';
import {
  DEFAULT_HUB_ORIGIN,
  extractBearerToken,
  htmlResponse,
  jsonResponse,
  nonEmpty,
  randomId,
  renderStatusHtml,
  sanitizeNextPath,
  timingSafeEqualStr,
} from './security.ts';

export const SESSION_COOKIE_NAME = 'qr_session';
const HUB_STATE_COOKIE = 'qr_hub_state';
const HUB_NEXT_COOKIE = 'qr_hub_next';
const SESSION_TTL_SEC = 60 * 60 * 24 * 30;
const HUB_STATE_TTL_SEC = 600;
const DEFAULT_OPERATOR_EMAILS = ['thedavidteter@gmail.com'];

const utf8 = (s: string) => new TextEncoder().encode(s);

function b64url(bytes: ArrayBuffer | Uint8Array): string {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = '';
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64urlToBytes(str: string): Uint8Array<ArrayBuffer> {
  let s = str.replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  const bin = atob(s);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function b64urlRandom(byteCount = 32): string {
  const arr = new Uint8Array(byteCount);
  crypto.getRandomValues(arr);
  return b64url(arr);
}

async function sha256B64url(input: string): Promise<string> {
  return b64url(await crypto.subtle.digest('SHA-256', utf8(input)));
}

async function hmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', utf8(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
    'verify',
  ]);
}

export async function signSession(secret: string, payload: Record<string, unknown>): Promise<string> {
  const iat = typeof payload.iat === 'number' ? payload.iat : Math.floor(Date.now() / 1000);
  const exp = typeof payload.exp === 'number' ? payload.exp : iat + SESSION_TTL_SEC;
  const header = b64url(utf8(JSON.stringify({ alg: 'HS256', typ: 'JWT' })));
  const body = b64url(utf8(JSON.stringify({ ...payload, iat, exp })));
  const data = `${header}.${body}`;
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(secret), utf8(data));
  return `${data}.${b64url(sig)}`;
}

export async function verifySession(
  secret: string,
  token: string,
): Promise<Record<string, unknown> | null> {
  if (!secret || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const data = `${parts[0]}.${parts[1]}`;
  let ok = false;
  try {
    ok = await crypto.subtle.verify('HMAC', await hmacKey(secret), b64urlToBytes(parts[2]), utf8(data));
  } catch {
    return null;
  }
  if (!ok) return null;
  try {
    const payload = JSON.parse(new TextDecoder().decode(b64urlToBytes(parts[1]))) as Record<
      string,
      unknown
    >;
    if (typeof payload.exp !== 'number' || payload.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export function readCookie(request: Request, cookieName: string): string {
  const cookie = request.headers.get('cookie') || '';
  const escaped = cookieName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = cookie.match(new RegExp(`(?:^|;\\s*)${escaped}=([^;]+)`));
  return m ? m[1] : '';
}

function formatCookie(name: string, value: string, secure: boolean, maxAge: number): string {
  return [
    `${name}=${value}`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/',
    `Max-Age=${maxAge}`,
    secure ? 'Secure' : '',
  ]
    .filter(Boolean)
    .join('; ');
}

function resolveSigningSecret(env: Env): string | null {
  return nonEmpty(env.JWT_SECRET) ?? nonEmpty(env.PLATFORM_ADMIN_TOKEN) ?? nonEmpty(env.ADMIN_TOKEN);
}

export function getOperatorEmailSet(env: Env): Set<string> {
  const out = new Set<string>(DEFAULT_OPERATOR_EMAILS);
  const extra = nonEmpty(env.OPERATOR_EMAILS);
  if (extra) {
    for (const part of extra.split(',')) {
      const e = part.trim().toLowerCase();
      if (e) out.add(e);
    }
  }
  return out;
}

export function isOperatorRoleOrEmail(env: Env, email: string, role: string | null | undefined): boolean {
  if (getOperatorEmailSet(env).has(email.trim().toLowerCase())) return true;
  const r = String(role || '').trim().toLowerCase();
  return r === 'exec' || r === 'admin' || r === 'operator';
}

export function isPlatformOperator(
  env: Env,
  email: string,
  role: string | null | undefined,
  orgSlug: string | null | undefined,
): boolean {
  if (getOperatorEmailSet(env).has(email.trim().toLowerCase())) return true;
  const cleanOrg = normalizeOrgSlug(orgSlug);
  if (!cleanOrg || cleanOrg === 'default' || cleanOrg === 'setandsignal') {
    return isAuthorizedHubRole(role);
  }
  return false;
}

/**
 * Resolve `PLATFORM_ADMIN_TOKEN` preferring the Cloudflare Secrets Store
 * binding (`PLATFORM_ADMIN_TOKEN_STORE.get()`) with fallback to legacy
 * per-Worker `PLATFORM_ADMIN_TOKEN`.
 */
export async function resolvePlatformAdminToken(
  env: Pick<Env, 'PLATFORM_ADMIN_TOKEN' | 'PLATFORM_ADMIN_TOKEN_STORE'>,
): Promise<string | null> {
  const store = env.PLATFORM_ADMIN_TOKEN_STORE;
  if (store && typeof store.get === 'function') {
    try {
      const val = nonEmpty(await store.get());
      if (val) return val;
    } catch {
      /* fall back cleanly to per-Worker secret */
    }
  }
  return nonEmpty(env.PLATFORM_ADMIN_TOKEN);
}

/**
 * Fail-closed Bearer gate for `/_platform/*`.
 * `PLATFORM_ADMIN_TOKEN` takes precedence when set; falls back to `ADMIN_TOKEN`
 * only when `PLATFORM_ADMIN_TOKEN` is unset/blank.
 */
export function checkPlatformAdminAuth(
  request: Request,
  env: Pick<Env, 'PLATFORM_ADMIN_TOKEN' | 'ADMIN_TOKEN'>,
): boolean {
  const expected = nonEmpty(env.PLATFORM_ADMIN_TOKEN) ?? nonEmpty(env.ADMIN_TOKEN);
  if (!expected) return false;
  const presented = extractBearerToken(request);
  if (!presented) return false;
  return timingSafeEqualStr(presented, expected);
}

export async function checkPlatformAdminAuthAsync(
  request: Request,
  env: Pick<Env, 'PLATFORM_ADMIN_TOKEN' | 'PLATFORM_ADMIN_TOKEN_STORE' | 'ADMIN_TOKEN'>,
): Promise<boolean> {
  const expected = (await resolvePlatformAdminToken(env)) ?? nonEmpty(env.ADMIN_TOKEN);
  if (!expected) return false;
  const presented = extractBearerToken(request);
  if (!presented) return false;
  return timingSafeEqualStr(presented, expected);
}

export async function resolveApiActor(request: Request, env: Env): Promise<SessionUser | null> {
  // 1. Service-to-service / headless Bearer auth (`PLATFORM_ADMIN_TOKEN_STORE` / `PLATFORM_ADMIN_TOKEN` || `ADMIN_TOKEN`)
  if (await checkPlatformAdminAuthAsync(request, env)) {
    return {
      id: 'system:platform',
      email: 'platform@setandsignal.com',
      name: 'Set & Signal Platform',
      role: 'operator',
      hubRole: 'operator',
      orgSlug: 'default',
      isOperator: true,
      isOrgAdmin: true,
      via: 'bearer',
    };
  }

  // 2. Browser session cookie (`qr_session`) or Bearer session JWT
  const secret = resolveSigningSecret(env);
  if (!secret) return null;
  const cookieToken = readCookie(request, SESSION_COOKIE_NAME);
  const bearerJwt = extractBearerToken(request);
  const token = cookieToken || bearerJwt;
  if (!token) return null;
  const payload = await verifySession(secret, token);
  if (!payload) return null;

  const id = typeof payload.sub === 'string' ? payload.sub.trim() : '';
  const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
  if (!id || !email) return null;

  const role = typeof payload.role === 'string' ? payload.role : 'member';
  const hubRole = typeof payload.hubRole === 'string' && payload.hubRole.trim()
    ? payload.hubRole.trim().toLowerCase()
    : role.toLowerCase();
  const name = typeof payload.name === 'string' ? payload.name : email;
  const orgSlug = normalizeOrgSlug(payload.orgSlug) || 'default';
  const hubSub = typeof payload.hubSub === 'string' ? payload.hubSub : undefined;
  const isOperator = isPlatformOperator(env, email, hubRole, orgSlug);

  return {
    id,
    hubSub,
    email,
    name,
    role,
    hubRole,
    orgSlug,
    isOperator,
    isOrgAdmin: isOperator || isAuthorizedHubRole(hubRole),
    via: cookieToken ? 'cookie' : 'bearer',
  };
}

interface HubTarget {
  origin: string;
  fetcher: { fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> };
}

function getHubTarget(env: Env): HubTarget {
  const origin = (nonEmpty(env.HUB_ORIGIN) ?? DEFAULT_HUB_ORIGIN).replace(/\/+$/, '');
  const fetcher =
    env.SETANDSIGNAL && typeof env.SETANDSIGNAL.fetch === 'function'
      ? env.SETANDSIGNAL
      : { fetch: (i: RequestInfo | URL, init?: RequestInit) => fetch(i, init) };
  return { origin, fetcher };
}

function parseHubStateCookie(request: Request): { state: string; verifier: string; clientId: string } {
  const [state = '', verifier = '', ...rest] = readCookie(request, HUB_STATE_COOKIE).split('.');
  return { state, verifier, clientId: rest.join('.') };
}

async function upsertQrAccount(
  db: D1Database | undefined,
  data: { hubSub: string | null; email: string; name: string; role: string; orgSlug: string },
): Promise<QrAccount> {
  const nowIso = new Date().toISOString();
  const fallbackId = randomId('acc', 8);

  if (!db) {
    return {
      id: data.hubSub ? `hub:${data.hubSub}` : fallbackId,
      hub_sub: data.hubSub,
      email: data.email,
      name: data.name,
      role: data.role,
      org_slug: data.orgSlug,
      last_login_at: nowIso,
      created_at: nowIso,
    };
  }

  const existing = await db
    .prepare('SELECT * FROM qr_accounts WHERE email = ? OR (hub_sub IS NOT NULL AND hub_sub = ?) LIMIT 1')
    .bind(data.email, data.hubSub)
    .first<QrAccount>();

  if (existing) {
    await db
      .prepare(
        `UPDATE qr_accounts
         SET hub_sub = COALESCE(?, hub_sub),
             email = ?,
             name = ?,
             role = ?,
             org_slug = ?,
             last_login_at = ?
         WHERE id = ?`,
      )
      .bind(data.hubSub, data.email, data.name, data.role, data.orgSlug, nowIso, existing.id)
      .run();
    return {
      ...existing,
      hub_sub: data.hubSub ?? existing.hub_sub,
      email: data.email,
      name: data.name,
      role: data.role,
      org_slug: data.orgSlug,
      last_login_at: nowIso,
    };
  }

  const id = randomId('acc', 8);
  await db
    .prepare(
      `INSERT INTO qr_accounts (id, hub_sub, email, name, role, org_slug, last_login_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(id, data.hubSub, data.email, data.name, data.role, data.orgSlug, nowIso, nowIso)
    .run();

  return {
    id,
    hub_sub: data.hubSub,
    email: data.email,
    name: data.name,
    role: data.role,
    org_slug: data.orgSlug,
    last_login_at: nowIso,
    created_at: nowIso,
  };
}

export async function handleAuthRoutes(
  request: Request,
  env: Env,
  pathname: string,
): Promise<Response | null> {
  const url = new URL(request.url);
  const origin = url.origin;
  const secure = url.protocol === 'https:';
  const method = request.method.toUpperCase();

  if (pathname === '/api/me') {
    if (method !== 'GET' && method !== 'HEAD') {
      return jsonResponse({ error: 'method_not_allowed' }, 405, method, {
        'cache-control': 'no-store',
      });
    }
    const actor = await resolveApiActor(request, env);
    if (!actor) {
      return jsonResponse({ authenticated: false, user: null }, 200, method, {
        'cache-control': 'no-store',
      });
    }
    return jsonResponse(
      {
        authenticated: true,
        user: {
          id: actor.id,
          email: actor.email,
          name: actor.name,
          role: actor.role,
          hubRole: actor.hubRole ?? actor.role,
          orgSlug: actor.orgSlug,
          isOperator: actor.isOperator,
          isOrgAdmin: Boolean(actor.isOrgAdmin ?? actor.isOperator),
        },
      },
      200,
      method,
      { 'cache-control': 'no-store' },
    );
  }

  if (pathname === '/logout' && (method === 'POST' || method === 'GET')) {
    const clear = formatCookie(SESSION_COOKIE_NAME, '', secure, 0);
    return new Response(null, {
      status: 303,
      headers: {
        location: '/',
        'set-cookie': clear,
        'cache-control': 'no-store',
      },
    });
  }

  if (pathname === '/auth/hub' && method === 'GET') {
    if (!resolveSigningSecret(env)) {
      return htmlResponse(
        renderStatusHtml({
          code: 503,
          title: 'Sign-In Unavailable',
          message: 'JWT_SECRET is not configured on this deployment yet.',
        }),
        503,
      );
    }

    const nextPath = sanitizeNextPath(url.searchParams.get('next'), '/');
    const redirectUri = `${origin}/signin/callback`;
    const target = getHubTarget(env);

    let clientId = '';
    try {
      const regRes = await target.fetcher.fetch(`${target.origin}/api/v1/_oauth/register`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ client_name: 'qr-gen', redirect_uris: [redirectUri] }),
      });
      const regBody = (await regRes.json().catch(() => ({}))) as { client_id?: string };
      if (regRes.ok && typeof regBody.client_id === 'string' && /^[\w.-]{1,2000}$/.test(regBody.client_id)) {
        clientId = regBody.client_id;
      }
    } catch {
      clientId = '';
    }

    if (!clientId) {
      return htmlResponse(
        renderStatusHtml({
          code: 502,
          title: 'Hub Unreachable',
          message: 'Could not register with Set & Signal Hub for sign-in. Please try again in a moment.',
        }),
        502,
      );
    }

    const state = b64urlRandom(24);
    const verifier = b64urlRandom(32);
    const challenge = await sha256B64url(verifier);

    const authorizeUrl = new URL(`${target.origin}/api/v1/_oauth/authorize`);
    authorizeUrl.search = new URLSearchParams({
      response_type: 'code',
      scope: 'signin',
      client_id: clientId,
      redirect_uri: redirectUri,
      state,
      code_challenge: challenge,
      code_challenge_method: 'S256',
    }).toString();

    const headers = new Headers({
      location: authorizeUrl.toString(),
      'cache-control': 'no-store',
    });
    headers.append(
      'set-cookie',
      formatCookie(HUB_STATE_COOKIE, `${state}.${verifier}.${clientId}`, secure, HUB_STATE_TTL_SEC),
    );
    headers.append(
      'set-cookie',
      formatCookie(HUB_NEXT_COOKIE, encodeURIComponent(nextPath), secure, HUB_STATE_TTL_SEC),
    );
    return new Response(null, { status: 302, headers });
  }

  if (pathname === '/signin/callback' && method === 'GET') {
    const clearCookies = () => {
      const h = new Headers({ 'cache-control': 'no-store' });
      h.append('set-cookie', formatCookie(HUB_STATE_COOKIE, '', secure, 0));
      h.append('set-cookie', formatCookie(HUB_NEXT_COOKIE, '', secure, 0));
      return h;
    };

    const fail = (reason: string) => {
      const h = clearCookies();
      h.set('location', `/?signin=${encodeURIComponent(reason)}`);
      return new Response(null, { status: 302, headers: h });
    };

    if (url.searchParams.get('error')) return fail('cancelled');

    const secret = resolveSigningSecret(env);
    if (!secret) return fail('unconfigured');

    const code = url.searchParams.get('code') || '';
    const state = url.searchParams.get('state') || '';
    const cookie = parseHubStateCookie(request);
    if (
      !code ||
      !state ||
      !cookie.state ||
      !cookie.verifier ||
      !cookie.clientId ||
      !timingSafeEqualStr(state, cookie.state)
    ) {
      return fail('expired');
    }

    const target = getHubTarget(env);
    let hubUser: Record<string, unknown> | null = null;
    try {
      const tokenRes = await target.fetcher.fetch(`${target.origin}/api/v1/_oauth/token`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          code,
          client_id: cookie.clientId,
          redirect_uri: `${origin}/signin/callback`,
          code_verifier: cookie.verifier,
        }).toString(),
      });
      const body = (await tokenRes.json().catch(() => ({}))) as {
        scope?: string;
        user?: Record<string, unknown>;
      };
      if (tokenRes.ok && body.scope === 'signin' && body.user && typeof body.user === 'object') {
        hubUser = body.user;
      }
    } catch {
      hubUser = null;
    }

    if (!hubUser) return fail('failed');

    const identity = extractHubIdentity(hubUser as HubUser);
    if (!identity.emailVerified || !identity.email) return fail('no-email');

    const rawEmail = identity.email;
    const hubSub = identity.hubSub;
    const rawName = identity.name || rawEmail;
    const hubRole = (identity.hubRole || 'member').toLowerCase();
    const orgSlug = identity.orgSlug || identity.hubRoomSlug || 'default';
    const isOperator = isPlatformOperator(env, rawEmail, hubRole, orgSlug);
    const effectiveRole = isOperator ? 'operator' : hubRole || 'member';

    const account = await upsertQrAccount(env.DB, {
      hubSub,
      email: rawEmail,
      name: rawName,
      role: effectiveRole,
      orgSlug,
    });

    const jwt = await signSession(secret, {
      sub: account.id,
      hubSub: account.hub_sub ?? undefined,
      email: account.email,
      name: account.name,
      role: account.role,
      hubRole,
      orgSlug: account.org_slug,
    });

    let rawNext = '/';
    try {
      rawNext = decodeURIComponent(readCookie(request, HUB_NEXT_COOKIE) || '/');
    } catch {
      rawNext = '/';
    }

    const h = clearCookies();
    h.append('set-cookie', formatCookie(SESSION_COOKIE_NAME, jwt, secure, SESSION_TTL_SEC));
    h.set('location', sanitizeNextPath(rawNext, '/'));
    return new Response(null, { status: 302, headers: h });
  }

  return null;
}
