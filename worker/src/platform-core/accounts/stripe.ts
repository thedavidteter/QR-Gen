/**
 * accounts/stripe — subscription billing, zero-dependency.
 *
 * Talks to Stripe's REST API directly (form-encoded fetch) and verifies
 * webhooks with Web Crypto, so no SDK is bundled into the Worker. The
 * signature check is constant-time and rejects stale events (5-minute
 * tolerance, same as Stripe's own SDKs); neither is configurable.
 *
 * A product that sells something else through the same Stripe account (a
 * one-off checkout, a tip) extends this class and builds on
 * `createCheckoutSession`, so the HTTP path exists once.
 */
import type { StripeWebhookEvent } from './types.ts'
import { timingSafeEqual } from './auth.ts'

export interface StripeCheckoutResult {
  url: string
  sessionId: string
}

export interface BillingUrls {
  successPath: string
  cancelPath: string
  portalReturnPath: string
}

export class StripeBilling {
  protected secretKey: string
  protected webhookSecret: string
  protected urls: BillingUrls

  constructor(
    secretKey: string,
    webhookSecret: string,
    urls: BillingUrls
  ) {
    this.secretKey = secretKey
    this.webhookSecret = webhookSecret
    this.urls = urls
  }

  isConfigured(): boolean {
    return !!this.secretKey
  }

  canVerifyWebhooks(): boolean {
    return !!this.webhookSecret
  }

  /** POST /v1/checkout/sessions with prepared params; null on any failure. */
  protected async createCheckoutSession(params: URLSearchParams, label: string): Promise<StripeCheckoutResult | null> {
    if (!this.isConfigured()) return null
    const res = await fetch('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: {
        authorization: 'Bearer ' + this.secretKey,
        'content-type': 'application/x-www-form-urlencoded'
      },
      body: params.toString()
    })
    if (!res.ok) {
      console.error(label + ' failed:', res.status, await res.text().catch(() => ''))
      return null
    }
    const session = (await res.json()) as { id: string; url: string }
    if (!session.url) return null
    return { url: session.url, sessionId: session.id }
  }

  /** Subscription Checkout (mode=subscription) for a paid plan. */
  async createSubscriptionCheckout(opts: {
    accountId: string
    email: string
    priceId: string
    origin: string
    customerId?: string
  }): Promise<StripeCheckoutResult | null> {
    if (!this.isConfigured()) return null
    const params = new URLSearchParams()
    params.set('mode', 'subscription')
    params.set('success_url', opts.origin + this.urls.successPath)
    params.set('cancel_url', opts.origin + this.urls.cancelPath)
    params.set('line_items[0][price]', opts.priceId)
    params.set('line_items[0][quantity]', '1')
    params.set('client_reference_id', opts.accountId)
    params.set('metadata[account_id]', opts.accountId)
    params.set('subscription_data[metadata][account_id]', opts.accountId)
    if (opts.customerId) params.set('customer', opts.customerId)
    else params.set('customer_email', opts.email)
    return this.createCheckoutSession(params, 'Stripe subscription checkout')
  }

  /** Stripe Billing Portal session so a customer can manage/cancel their sub. */
  async createBillingPortal(opts: { customerId: string; origin: string }): Promise<string | null> {
    if (!this.isConfigured()) return null
    const params = new URLSearchParams()
    params.set('customer', opts.customerId)
    params.set('return_url', opts.origin + this.urls.portalReturnPath)
    const res = await fetch('https://api.stripe.com/v1/billing_portal/sessions', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + this.secretKey, 'content-type': 'application/x-www-form-urlencoded' },
      body: params.toString(),
    })
    if (!res.ok) return null
    const s = (await res.json()) as { url: string }
    return s.url || null
  }

  /**
   * Verify a Stripe webhook request. Returns the parsed event when the
   * signature is valid and fresh, else null. Never throws on bad input.
   */
  async verifyWebhook(request: Request): Promise<StripeWebhookEvent | null> {
    if (!this.canVerifyWebhooks()) return null
    const sigHeader = request.headers.get('stripe-signature') || ''
    const payload = await request.text()

    let timestamp = ''
    const v1s: string[] = []
    for (const part of sigHeader.split(',')) {
      const [k, v] = part.split('=', 2)
      if (k?.trim() === 't') timestamp = v || ''
      if (k?.trim() === 'v1' && v) v1s.push(v)
    }
    if (!timestamp || v1s.length === 0) return null

    // Reject stale events (5 min tolerance, same as Stripe's SDKs).
    const age = Math.abs(Date.now() / 1000 - Number(timestamp))
    if (!Number.isFinite(age) || age > 300) return null

    const key = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(this.webhookSecret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign']
    )
    const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(timestamp + '.' + payload))
    const expected = Array.from(new Uint8Array(mac))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')

    const matches = v1s.some((v1) => timingSafeEqual(v1, expected))
    if (!matches) return null

    try {
      return JSON.parse(payload) as StripeWebhookEvent
    } catch {
      return null
    }
  }
}
