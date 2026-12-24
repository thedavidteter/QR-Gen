/**
 * accounts/routes — the HTTP surface, mounted under `routePrefix`.
 *
 *   POST {prefix}/auth/request-link   { email } → { ok, devLink? }
 *   GET  {prefix}/auth/verify?token=  302 → signInRedirect, sets the session cookie
 *   GET  {prefix}/auth/me             { authenticated, account }
 *   POST {prefix}/auth/logout         clears the cookie
 *   GET  {prefix}/auth/hub            302 → the identity hub (config.hub only)
 *   GET  {prefix}/signin/callback     302 → signInRedirect, sets the session cookie (config.hub only)
 *   POST {prefix}/admin/plan          superadmin-only self plan toggle { plan }
 *   POST {prefix}/billing/checkout    → { url } Square payment link (config.square + secrets), else Stripe Checkout
 *   GET  {prefix}/billing/status      the plan as the processor sees it (the manage page)
 *   POST {prefix}/billing/cancel      Square: cancel at the end of the paid period
 *   POST {prefix}/billing/resume      Square: undo that cancel
 *   POST {prefix}/billing/card        Square: { sourceId } from the card form → new card on the subscription
 *   POST {prefix}/billing/portal      → { url } Stripe Billing Portal
 *   POST {prefix}/webhooks/stripe     signature-verified; drives plan state
 *   POST {prefix}/webhooks/square     signature-verified; drives plan state
 *
 * `handleRequest` returns null for any other path so the consumer's own
 * router carries on.
 */
import type { Account, Bindings, ResolvedConfig, WebhookHooks } from './types.ts'
import {
  bearerToken, clearCookie, consumeMagicToken, currentSession, devLinkAllowed, mintMagicToken, rateLimit,
  sessionCookie, signSession,
} from './auth.ts'
import { isSuperadminEmail, tierForPlan } from './plans.ts'
import { AccountsStore, HubLinkConflictError } from './store.ts'
import { StripeBilling } from './stripe.ts'
import { SquareBilling, readPaymentRef, squareStatus, type SquareSubscription } from './square.ts'
import { sendMagicLink } from './email.ts'
import { extractHubIdentity, fetchHubUserInfo, finishHubSignIn, hubTarget, startHubSignIn } from './hub.ts'
import { finishGoogleSignIn, resolveGoogleClient, startGoogleSignIn } from './google.ts'

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' }
  })
}

function clientIp(request: Request): string {
  return request.headers.get('CF-Connecting-IP') || request.headers.get('X-Forwarded-For') || 'unknown'
}

function clean(s: unknown, max = 200): string {
  return String(s ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, max)
}

export interface RouteDeps {
  cfg: ResolvedConfig<any, any>
  /** The consumer's raw Worker env — only read for the per-plan Stripe Price id, by configured name. */
  env: object
  b: Bindings
  store: AccountsStore
  stripe: StripeBilling
  square: SquareBilling
  hooks?: WebhookHooks
}

export async function handleAccountsRequest(request: Request, pathname: string, d: RouteDeps): Promise<Response | null> {
  const { cfg, b, store, stripe } = d
  const prefix = cfg.routePrefix
  if (!pathname.startsWith(prefix + '/')) return null
  const route = pathname.slice(prefix.length)
  const method = request.method
  const isSuper = (email: string | null | undefined) => isSuperadminEmail(cfg.superadminEmails, email, b.superadminEmailsExtra)

  // ---- Operator auth: passwordless magic-link + JWT session cookie ----------
  if (route === '/auth/request-link' && method === 'POST') {
    if (!b.jwtSecret) return json({ error: 'Auth not configured' }, 503)
    if (!(await rateLimit(cfg, b, 'auth:ip:' + clientIp(request), 5, 300))) {
      return json({ error: 'Too many sign-in attempts — wait a few minutes.' }, 429)
    }
    let body: { email?: string }
    try { body = (await request.json()) as typeof body } catch { return json({ error: 'Invalid JSON body' }, 400) }
    const email = clean(body.email, 200).toLowerCase()
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ error: 'Valid email required' }, 400)
    const token = await mintMagicToken(cfg, b, email)
    const origin = new URL(request.url).origin
    const link = origin + prefix + '/auth/verify?token=' + encodeURIComponent(token)
    const result = await sendMagicLink(cfg, b, email, link)
    // devLink is only present when no email provider is configured (dev/testing)
    // AND never in production — returning the sign-in link to the caller would be
    // account takeover for any email. A production deploy without a working email
    // binding fails closed here instead of leaking the link.
    if (result.devLink && !devLinkAllowed(b)) {
      return json({ error: 'Sign-in email is not configured on this deployment yet.' }, 503)
    }
    return json({ ok: true, ...(result.devLink ? { devLink: result.devLink } : {}) })
  }

  if (route === '/auth/verify' && method === 'GET') {
    if (!b.jwtSecret) return json({ error: 'Auth not configured' }, 503)
    const url = new URL(request.url)
    const token = url.searchParams.get('token') || ''
    const email = token ? await consumeMagicToken(cfg, b, token) : null
    if (!email) return new Response('Invalid or expired sign-in link.', { status: 400, headers: { 'content-type': 'text/plain' } })
    const account = await store.upsertByEmail(email, isSuper(email))
    const exp = Math.floor(Date.now() / 1000) + cfg.sessionTtlSec
    const jwt = await signSession(b.jwtSecret, {
      sub: account.id,
      email: account.email,
      ...(account.hubSub ? { hubSub: account.hubSub, hubUserId: account.hubSub } : {}),
      ...(account.googleSub ? { googleSub: account.googleSub } : {}),
      exp,
    })
    const secure = url.protocol === 'https:'
    return new Response(null, { status: 302, headers: { location: cfg.signInRedirect, 'set-cookie': sessionCookie(cfg, jwt, secure) } })
  }

  // ---- Advertise enabled sign-in providers (no secrets exposed) ---------------
  if (route === '/auth/providers' && method === 'GET') {
    return json({
      magicLink: true,
      hub: !!hubTarget(cfg, d.env),
      google: !!resolveGoogleClient(cfg, d.env),
    })
  }

  // ---- Sign in through the identity hub (only when the config names one) ------
  if (cfg.hub && route === '/auth/hub' && method === 'GET') return startHubSignIn(cfg, d.env, request)
  if (cfg.hub && route === '/signin/callback' && method === 'GET') return finishHubSignIn(cfg, b, d.env, store, request)

  // ---- Sign in with Google (OIDC + PKCE + nonce; only when config.google set) -
  if (cfg.google && route === '/auth/google' && method === 'GET') return startGoogleSignIn(cfg, d.env, request)
  if (cfg.google && route === '/auth/google/callback' && method === 'GET') return finishGoogleSignIn(cfg, b, d.env, store, request)

  if (cfg.hub && route === '/auth/link-hub' && method === 'POST') {
    if (!b.jwtSecret) return json({ error: 'Auth not configured' }, 503)
    const session = await currentSession(cfg, b, request)
    const account = session ? await store.getById(session.sub) : null
    if (!account) return json({ error: 'Unauthorized' }, 401)
    const target = hubTarget(cfg, d.env)
    if (!target) return json({ error: 'Hub sign-in not configured' }, 404)
    const body = (await request.json().catch(() => ({}))) as { accessToken?: string }
    const token = clean(body?.accessToken, 4096) || bearerToken(request)
    if (!token) return json({ error: 'Hub access token required' }, 400)
    const user = await fetchHubUserInfo(target, token)
    if (!user) return json({ error: 'Invalid or expired hub token' }, 401)
    const id = extractHubIdentity(user)
    if (!id.emailVerified || !id.email || !id.hubSub) {
      return json({ error: 'Verified hub email and user id required' }, 400)
    }
    if (id.email !== account.email.trim().toLowerCase()) {
      return json({ error: 'Hub email does not match the signed-in account' }, 403)
    }
    let linked: Account
    try {
      linked = await store.linkHubSub(account.id, id.hubSub)
    } catch (err) {
      if (err instanceof HubLinkConflictError) return json({ error: err.message, code: err.code }, 409)
      return json({ error: 'Could not link hub account' }, 500)
    }
    const exp = Math.floor(Date.now() / 1000) + cfg.sessionTtlSec
    const jwt = await signSession(b.jwtSecret, {
      sub: linked.id,
      email: linked.email,
      hubSub: id.hubSub,
      hubUserId: id.hubSub,
      exp,
    })
    const secure = new URL(request.url).protocol === 'https:'
    const superadmin = isSuper(linked.email)
    const tier = tierForPlan(linked.plan, { superadmin })
    return new Response(
      JSON.stringify({
        ok: true,
        hubSub: id.hubSub,
        hubUserId: id.hubSub,
        account: {
          id: linked.id,
          email: linked.email,
          hubSub: id.hubSub,
          hubUserId: id.hubSub,
          displayName: linked.displayName,
          plan: linked.plan,
          tier,
          subscriptionStatus: linked.subscriptionStatus,
          superadmin,
        },
      }),
      { status: 200, headers: { 'content-type': 'application/json', 'set-cookie': sessionCookie(cfg, jwt, secure) } },
    )
  }

  if (route === '/auth/me' && method === 'GET') {
    const session = await currentSession(cfg, b, request)
    const account = session ? await store.getById(session.sub) : null
    if (!account) return json({ authenticated: false }, 401)
    const hubSub = account.hubSub || session?.hubSub || session?.hubUserId || null
    const googleSub = account.googleSub || session?.googleSub || null
    const superadmin = isSuper(account.email)
    const tier = tierForPlan(account.plan, { superadmin })
    return json({
      authenticated: true,
      hubSub,
      hubUserId: hubSub,
      googleSub,
      tier,
      account: {
        id: account.id,
        email: account.email,
        hubSub,
        hubUserId: hubSub,
        googleSub,
        displayName: account.displayName,
        plan: account.plan,
        tier,
        subscriptionStatus: account.subscriptionStatus,
        superadmin,
      },
    })
  }

  // ---- POST {prefix}/admin/plan — superadmin self plan toggle -----------------
  // Lets a configured superadmin flip their OWN plan (paid ⇄ free) without
  // Stripe, to preview the free experience. Restricted to superadmin emails so
  // a normal account can never self-upgrade.
  if (route === '/admin/plan' && method === 'POST') {
    const session = await currentSession(cfg, b, request)
    if (!session || !isSuper(session.email)) {
      return json({ error: 'Forbidden' }, 403)
    }
    const body = (await request.json().catch(() => ({}))) as { plan?: string }
    const plan = body.plan === cfg.plans.defaultPlan ? cfg.plans.defaultPlan : cfg.plans.paidPlan
    await store.updateBilling(session.sub, {
      plan,
      subscriptionStatus: plan === cfg.plans.paidPlan ? 'admin' : 'canceled'
    })
    return json({ ok: true, plan })
  }

  if (route === '/auth/logout' && method === 'POST') {
    const secure = new URL(request.url).protocol === 'https:'
    return new Response(JSON.stringify({ ok: true }), {
      status: 200, headers: { 'content-type': 'application/json', 'set-cookie': clearCookie(cfg, secure) }
    })
  }

  // ---- POST {prefix}/billing/checkout — subscribe to the paid plan ------------
  if (route === '/billing/checkout' && method === 'POST') {
    const session = await currentSession(cfg, b, request)
    if (!session) return json({ error: 'Unauthorized' }, 401)
    const want = (await request.json().catch(() => ({})) as { provider?: string }).provider
    const sq = squarePlan(d)
    if (sq && want !== 'stripe') {
      const account = await store.getById(session.sub)
      if (!account) return json({ error: 'Unauthorized' }, 401)
      const link = await d.square.createSubscriptionLink({
        accountId: account.id,
        email: account.email,
        planVariationId: sq.variationId,
        amountCents: sq.amountCents,
        name: sq.name,
        redirectUrl: new URL(request.url).origin + cfg.stripe.successPath,
      })
      if (!link) return json({ error: 'Checkout failed' }, 502)
      return json({ url: link.url, provider: 'square' })
    }
    const priceEnv = cfg.stripe.priceIdEnvNames[cfg.plans.paidPlan]
    const priceId = priceEnv ? readEnvString(d.env, priceEnv) : undefined
    if (!stripe.isConfigured() || !priceId) return json({ error: 'Billing not configured' }, 503)
    const account = await store.getById(session.sub)
    if (!account) return json({ error: 'Unauthorized' }, 401)
    const checkout = await stripe.createSubscriptionCheckout({
      accountId: account.id,
      email: account.email,
      priceId,
      origin: new URL(request.url).origin,
      customerId: account.stripeCustomerId
    })
    if (!checkout) return json({ error: 'Checkout failed' }, 502)
    return json({ url: checkout.url, provider: 'stripe' })
  }

  // ---- The manage page: Square has no hosted portal, so these are ours ----------
  if (route.startsWith('/billing/') && ['/billing/status', '/billing/cancel', '/billing/resume', '/billing/card'].includes(route)) {
    const session = await currentSession(cfg, b, request)
    if (!session) return json({ error: 'Unauthorized' }, 401)
    let account = await store.getById(session.sub)
    if (!account) return json({ error: 'Unauthorized' }, 401)

    if (route === '/billing/status' && method === 'GET') {
      const sq = squarePlan(d)
      let sub: SquareSubscription | null = null
      if (sq) {
        // Read the subscription back from Square; on the way back from checkout this is
        // also what links the account if the webhooks have not arrived yet.
        const synced = await syncSquare(d, account, { byEmail: true })
        account = synced.account
        sub = synced.sub
      }
      const card = sub?.cardId ? await d.square.getCard(sub.cardId) : null
      const provider = account.squareSubscriptionId ? 'square' : account.stripeCustomerId ? 'stripe' : null
      return json({
        plan: account.plan,
        status: account.subscriptionStatus || null,
        provider,
        checkout: sq ? 'square' : stripe.isConfigured() ? 'stripe' : null,
        square: sub
          ? {
              status: squareStatus(sub).status,
              renewsOn: sub.canceledDate ? null : sub.chargedThroughDate || null,
              endsOn: sub.canceledDate ? sub.chargedThroughDate || sub.canceledDate : null,
              card: card ? { brand: card.brand || null, last4: card.last4 || null, expMonth: card.expMonth || null, expYear: card.expYear || null } : null,
              cardForm: d.square.browserConfig(),
            }
          : null,
        stripePortal: !!(stripe.isConfigured() && account.stripeCustomerId),
      })
    }

    if (method !== 'POST') return null
    if (!d.square.isConfigured()) return json({ error: 'Billing not configured' }, 503)
    if (!account.squareSubscriptionId) return json({ error: 'No Square subscription on this account' }, 400)

    if (route === '/billing/cancel' || route === '/billing/resume') {
      const sub = route === '/billing/cancel'
        ? await d.square.cancel(account.squareSubscriptionId)
        : await d.square.resume(account.squareSubscriptionId)
      if (!sub) return json({ error: 'Square did not accept that — try again' }, 502)
      await applySquare(d, account, sub)
      const st = squareStatus(sub)
      return json({ ok: true, status: st.status, endsOn: sub.canceledDate ? sub.chargedThroughDate || sub.canceledDate : null })
    }

    if (route === '/billing/card') {
      const body = (await request.json().catch(() => ({}))) as { sourceId?: string }
      const sourceId = clean(body.sourceId, 300)
      if (!sourceId) return json({ error: 'Card token required' }, 400)
      const sub = await d.square.getSubscription(account.squareSubscriptionId)
      if (!sub) return json({ error: 'Subscription not found' }, 404)
      const card = await d.square.replaceCard(sub, sourceId)
      if (!card) return json({ error: 'Square did not accept that card' }, 502)
      return json({ ok: true, card: { brand: card.brand || null, last4: card.last4 || null } })
    }
  }

  // ---- POST {prefix}/billing/portal — manage subscription ---------------------
  if (route === '/billing/portal' && method === 'POST') {
    const session = await currentSession(cfg, b, request)
    if (!session) return json({ error: 'Unauthorized' }, 401)
    const account = await store.getById(session.sub)
    if (!account) return json({ error: 'Unauthorized' }, 401)
    if (!stripe.isConfigured() || !account.stripeCustomerId) return json({ error: 'No billing account yet' }, 400)
    const url = await stripe.createBillingPortal({ customerId: account.stripeCustomerId, origin: new URL(request.url).origin })
    if (!url) return json({ error: 'Portal failed' }, 502)
    return json({ url })
  }

  // ---- POST {prefix}/webhooks/stripe ------------------------------------------
  // Public endpoint; authenticity comes from the signature, not a token.
  if (route === '/webhooks/stripe' && method === 'POST') {
    if (!stripe.canVerifyWebhooks()) return json({ error: 'Webhook not configured' }, 503)
    const event = await stripe.verifyWebhook(request)
    if (!event) return json({ error: 'Invalid signature' }, 400)

    if (event.type === 'checkout.session.completed') {
      const session = event.data.object || {}
      const accountId = session.metadata?.account_id || session.client_reference_id
      const productCheckout = d.hooks?.isProductCheckout ? d.hooks.isProductCheckout(session) : false
      if (session.mode === 'subscription' || (accountId && !productCheckout)) {
        // Subscription purchase → upgrade the account to the paid plan.
        if (accountId) {
          await store.updateBilling(accountId, {
            plan: cfg.plans.paidPlan,
            subscriptionStatus: 'active',
            stripeCustomerId: session.customer ? String(session.customer) : undefined,
            stripeSubscriptionId: session.subscription ? String(session.subscription) : undefined
          })
        }
      } else if (d.hooks?.onEvent) {
        await d.hooks.onEvent(event)
      }
    } else if (event.type === 'customer.subscription.updated' || event.type === 'customer.subscription.deleted') {
      const sub = event.data.object || {}
      const account = sub.customer ? await store.getByStripeCustomerId(String(sub.customer)) : null
      if (account) {
        const canceled = event.type === 'customer.subscription.deleted'
        const active = !canceled && (sub.status === 'active' || sub.status === 'trialing')
        await store.updateBilling(account.id, {
          plan: active ? cfg.plans.paidPlan : cfg.plans.defaultPlan,
          subscriptionStatus: canceled ? 'canceled' : String(sub.status || 'active'),
          stripeSubscriptionId: sub.id ? String(sub.id) : undefined
        })
      }
    } else if (d.hooks?.onEvent) {
      await d.hooks.onEvent(event)
    }
    // Acknowledge everything else so Stripe stops retrying event types we ignore.
    return json({ received: true })
  }

  // ---- POST {prefix}/webhooks/square ------------------------------------------
  // Public endpoint; authenticity comes from the signature over URL + body.
  if (route === '/webhooks/square' && method === 'POST') {
    if (!d.square.canVerifyWebhooks()) return json({ error: 'Webhook not configured' }, 503)
    const event = await d.square.verifyWebhook(request, b.squareWebhookUrl || request.url)
    if (!event) return json({ error: 'Invalid signature' }, 400)
    const obj = event.data?.object || {}

    if (event.type === 'payment.created' || event.type === 'payment.updated') {
      // The payment link's note names the account; the payment names the customer.
      const p = obj.payment || {}
      const accountId = readPaymentRef(p.note)
      const account = accountId ? await store.getById(accountId) : null
      if (account && p.customer_id && account.squareCustomerId !== String(p.customer_id)) {
        await store.updateBilling(account.id, { squareCustomerId: String(p.customer_id) })
        await syncSquare(d, { ...account, squareCustomerId: String(p.customer_id) }, { byEmail: false })
      }
    } else if (event.type === 'subscription.created' || event.type === 'subscription.updated') {
      const raw = obj.subscription || {}
      const variations = squareVariationIds(d)
      const planVariation = raw.plan_variation_id || raw.plan_id
      if (raw.id && raw.customer_id && (!variations.length || variations.includes(planVariation))) {
        const account = await store.getBySquareCustomerId(String(raw.customer_id))
        if (account) {
          // Read it back when we can; the event body is the fallback.
          const live = d.square.isConfigured() ? await d.square.getSubscription(String(raw.id)) : null
          await applySquare(d, account, live || {
            id: String(raw.id), status: String(raw.status || ''), customerId: String(raw.customer_id),
            planVariationId: planVariation, canceledDate: raw.canceled_date || undefined,
            chargedThroughDate: raw.charged_through_date || undefined, cardId: raw.card_id || undefined,
          })
        }
      }
    }
    // Acknowledge everything so Square stops retrying event types we ignore.
    return json({ received: true })
  }

  return null
}

/** The paid plan's Square terms, or null when Square cannot sell it on this deployment. */
function squarePlan(d: RouteDeps): { variationId: string; amountCents: number; name: string } | null {
  const sq = d.cfg.square
  const paid = d.cfg.plans.paidPlan
  if (!sq || !d.square.isConfigured()) return null
  const envName = sq.planVariationEnvNames[paid]
  const variationId = envName ? readEnvString(d.env, envName) : undefined
  const amountCents = sq.amountCents[paid]
  if (!variationId || !amountCents) return null
  return { variationId, amountCents, name: sq.itemName[paid] || d.cfg.plans.plans[paid]?.name || 'Subscription' }
}

/** Every configured Square plan variation id; only these subscriptions are ours. */
function squareVariationIds(d: RouteDeps): string[] {
  const names = Object.values(d.cfg.square?.planVariationEnvNames || {}) as string[]
  return names.map((n) => readEnvString(d.env, n)).filter((v): v is string => !!v)
}

/** Write a Square subscription's state onto the account. */
async function applySquare(d: RouteDeps, account: Account, sub: SquareSubscription): Promise<void> {
  const st = squareStatus(sub)
  // A superadmin's own plan is theirs to toggle; a lapsed Square plan never demotes it.
  const plan = st.paid ? d.cfg.plans.paidPlan : account.subscriptionStatus === 'admin' ? account.plan : d.cfg.plans.defaultPlan
  await d.store.updateBilling(account.id, {
    plan,
    subscriptionStatus: st.status,
    squareSubscriptionId: sub.id,
    ...(sub.customerId ? { squareCustomerId: sub.customerId } : {}),
  })
}

/**
 * Find this account's Square subscription and apply it. `byEmail` lets the
 * manage page find a customer Square made at checkout before any webhook
 * linked it (the email the account signed in with, exact match).
 */
async function syncSquare(
  d: RouteDeps,
  account: Account,
  opts: { byEmail: boolean }
): Promise<{ account: Account; sub: SquareSubscription | null }> {
  if (!d.square.isConfigured()) return { account, sub: null }
  let sub: SquareSubscription | null = null
  if (account.squareSubscriptionId) sub = await d.square.getSubscription(account.squareSubscriptionId)
  let customerId = account.squareCustomerId || sub?.customerId || null
  if (!customerId && opts.byEmail) customerId = await d.square.customerIdByEmail(account.email)
  if (customerId && (!sub || squareStatus(sub).status === 'canceled')) {
    const subs = await d.square.subscriptionsFor(customerId, squareVariationIds(d))
    sub = subs.find((s) => squareStatus(s).paid) || subs[0] || sub
  }
  if (!sub) return { account, sub: null }
  await applySquare(d, account, sub)
  return { account: (await d.store.getById(account.id)) || account, sub }
}

/** A price id is deployment config, not a secret; it is read off env by name at request time. */
function readEnvString(env: object, name: string): string | undefined {
  const v = (env as Record<string, unknown>)[name]
  return typeof v === 'string' && v ? v : undefined
}
