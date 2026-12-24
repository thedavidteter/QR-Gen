/**
 * connect.ts — Stripe Connect Standard & Square OAuth helpers (MIT).
 * Uses the fail-closed welded-key pattern (`sk_live_...|acct_...`):
 * a caller that forgets to split the key gets rejected by Stripe rather than charging the platform.
 */

export const STRIPE_CONNECT_CALLBACK_PATH = '/v1/org/connect/stripe/callback'
export const SQUARE_CONNECT_CALLBACK_PATH = '/v1/org/connect/square/callback'
export const SQUARE_FEE_SCOPE = 'PAYMENTS_WRITE_ADDITIONAL_RECIPIENTS'

export function stripeOnBehalf(platformKey: string, account: string): string {
  const k = String(platformKey || '').trim()
  const a = String(account || '').trim()
  if (!k) return ''
  return a ? `${k}|${a}` : k
}

export function splitStripeKey(key: string): { key: string; account: string } {
  const s = String(key || '')
  const i = s.indexOf('|')
  return i < 0 ? { key: s, account: '' } : { key: s.slice(0, i), account: s.slice(i + 1) }
}

export function stripeHeaders(secretKey: string, form = true): Record<string, string> {
  const { key, account } = splitStripeKey(secretKey)
  const h: Record<string, string> = { Authorization: `Bearer ${key}` }
  if (form) h['Content-Type'] = 'application/x-www-form-urlencoded'
  if (account) h['Stripe-Account'] = account
  return h
}

export function buildStripeConnectUrl(
  clientId: string,
  callbackOrigin: string,
  state: string,
  callbackPath = STRIPE_CONNECT_CALLBACK_PATH,
): string {
  const u = new URL('https://connect.stripe.com/oauth/authorize')
  u.searchParams.set('response_type', 'code')
  u.searchParams.set('client_id', clientId)
  u.searchParams.set('scope', 'read_write')
  u.searchParams.set('redirect_uri', callbackOrigin.replace(/\/+$/, '') + callbackPath)
  u.searchParams.set('stripe_landing', 'login')
  u.searchParams.set('state', state)
  return u.toString()
}

export async function exchangeStripeConnectCode(
  secretKey: string,
  code: string,
  fetcher: typeof fetch = fetch,
): Promise<
  | { ok: true; accountId: string; livemode: boolean; scope: string }
  | { ok: false; error: string }
> {
  if (!secretKey || !code) return { ok: false, error: 'Missing Stripe secret key or authorization code.' }
  const res = await fetcher('https://connect.stripe.com/oauth/token', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${secretKey}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({ grant_type: 'authorization_code', code }).toString(),
  })
  const j = (await res.json().catch(() => ({}))) as Record<string, unknown>
  if (!res.ok || !j.stripe_user_id) {
    return {
      ok: false,
      error: String(j.error_description || j.error || 'Stripe Connect token exchange failed.'),
    }
  }
  return {
    ok: true,
    accountId: String(j.stripe_user_id),
    livemode: Boolean(j.livemode),
    scope: String(j.scope || ''),
  }
}

export function squareOAuthHost(sandbox = false): string {
  return sandbox ? 'https://connect.squareupsandbox.com' : 'https://connect.squareup.com'
}

export function buildSquareConnectUrl(
  appId: string,
  callbackOrigin: string,
  state: string,
  sandbox = false,
  callbackPath = SQUARE_CONNECT_CALLBACK_PATH,
): string {
  const host = squareOAuthHost(sandbox)
  const u = new URL(`${host}/oauth2/authorize`)
  u.searchParams.set('client_id', appId)
  u.searchParams.set('scope', 'MERCHANT_PROFILE_READ PAYMENTS_WRITE PAYMENTS_READ ORDERS_WRITE ' + SQUARE_FEE_SCOPE)
  u.searchParams.set('session', 'false')
  u.searchParams.set('redirect_uri', callbackOrigin.replace(/\/+$/, '') + callbackPath)
  u.searchParams.set('state', state)
  return u.toString()
}

export async function exchangeSquareOAuthCode(
  opts: {
    appId: string
    appSecret: string
    code: string
    redirectUri: string
    sandbox?: boolean
  },
  fetcher: typeof fetch = fetch,
): Promise<
  | {
      ok: true
      merchantId: string
      accessToken: string
      refreshToken: string | null
      expiresAt: string | null
      scope: string
    }
  | { ok: false; error: string }
> {
  if (!opts.appId || !opts.appSecret || !opts.code) {
    return { ok: false, error: 'Missing Square app credentials or authorization code.' }
  }
  const host = squareOAuthHost(opts.sandbox)
  const res = await fetcher(`${host}/oauth2/token`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Square-Version': '2025-01-23',
    },
    body: JSON.stringify({
      client_id: opts.appId,
      client_secret: opts.appSecret,
      grant_type: 'authorization_code',
      code: opts.code,
      redirect_uri: opts.redirectUri,
    }),
  })
  const j = (await res.json().catch(() => ({}))) as Record<string, unknown>
  if (!res.ok || !j.access_token || !j.merchant_id) {
    const firstErr = Array.isArray(j.errors) && j.errors[0] && typeof j.errors[0] === 'object'
      ? (j.errors[0] as Record<string, unknown>).detail
      : undefined
    return {
      ok: false,
      error: String(firstErr || j.message || j.error_description || 'Square OAuth token exchange failed.'),
    }
  }
  return {
    ok: true,
    merchantId: String(j.merchant_id),
    accessToken: String(j.access_token),
    refreshToken: j.refresh_token ? String(j.refresh_token) : null,
    expiresAt: j.expires_at ? String(j.expires_at) : null,
    scope: Array.isArray(j.scopes) ? j.scopes.join(' ') : String(j.scope || ''),
  }
}

export function squareTakesAppFee(scopes: string): boolean {
  return String(scopes || '').split(/\s+/).includes(SQUARE_FEE_SCOPE)
}
