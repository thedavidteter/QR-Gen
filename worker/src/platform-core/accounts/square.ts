/**
 * accounts/square — subscription billing through Square, zero-dependency.
 *
 * Square sits beside Stripe, not in place of it: a consumer that sets the
 * Square secrets and a plan variation id sells the paid plan through a Square
 * payment link; one that sets only Stripe keeps Stripe Checkout. Both drive
 * the same `plan` column.
 *
 * Square has no hosted "billing portal", so the module carries what a portal
 * would: read the subscription, cancel at the end of the paid period, undo
 * that cancel, and put a new card on it (the card is tokenized in the browser
 * by Square's Web Payments SDK; only the one-time token reaches us).
 *
 * How a payment becomes an account's plan, without trusting the browser:
 *   1. checkout creates a payment link whose `payment_note` carries `ref <accountId>`;
 *   2. Square's `payment.*` webhook (signed) carries that note and the buyer's
 *      `customer_id`, so the account learns its Square customer;
 *   3. `subscription.*` webhooks (signed) are matched by that customer id and
 *      set the plan. A sync reads the subscription back whenever the account
 *      or its customer is known, so webhook order never matters.
 *
 * Webhook verification is Square's own scheme: HMAC-SHA256 over the
 * notification URL followed by the raw body, base64, compared in constant time.
 */
import { timingSafeEqual } from './auth.ts'

const API_VERSION = '2025-01-23'

export interface SquareSubscription {
  id: string
  status: string
  customerId?: string
  planVariationId?: string
  locationId?: string
  cardId?: string
  chargedThroughDate?: string
  canceledDate?: string
  startDate?: string
  createdAt?: string
}

export interface SquareCard {
  id: string
  brand?: string
  last4?: string
  expMonth?: number
  expYear?: number
}

export interface SquareWebhookEvent {
  type: string
  event_id?: string
  data: { type?: string; id?: string; object: any }
}

function toSub(s: any): SquareSubscription {
  return {
    id: String(s.id),
    status: String(s.status || ''),
    customerId: s.customer_id || undefined,
    planVariationId: s.plan_variation_id || s.plan_id || undefined,
    locationId: s.location_id || undefined,
    cardId: s.card_id || undefined,
    chargedThroughDate: s.charged_through_date || undefined,
    canceledDate: s.canceled_date || undefined,
    startDate: s.start_date || undefined,
    createdAt: s.created_at || undefined,
  }
}

/** The text a payment link leaves on its payment, and how it is read back. */
export function paymentRef(label: string, accountId: string): string {
  return `${label} · ref ${accountId}`.slice(0, 500)
}
export function readPaymentRef(note: unknown): string | null {
  const m = String(note || '').match(/\bref ([A-Za-z0-9-]{8,64})\b/)
  return m ? m[1] : null
}

/**
 * Plan state from a Square subscription. Paid while Square still charges or
 * honours it (ACTIVE, PENDING); a scheduled cancel stays paid until Square
 * flips it to CANCELED at the end of the period.
 */
export function squareStatus(sub: SquareSubscription | null): { paid: boolean; status: string } {
  if (!sub) return { paid: false, status: 'canceled' }
  const s = sub.status.toUpperCase()
  if (s === 'ACTIVE') return { paid: true, status: sub.canceledDate ? 'canceling' : 'active' }
  if (s === 'PENDING') return { paid: true, status: 'pending' }
  if (s === 'PAUSED') return { paid: false, status: 'paused' }
  return { paid: false, status: 'canceled' }
}

export class SquareBilling {
  protected accessToken: string
  protected webhookKey: string
  protected locationId: string
  protected environment: string
  protected applicationId: string

  constructor(
    accessToken: string,
    webhookKey: string,
    locationId: string,
    environment: string,
    applicationId: string
  ) {
    this.accessToken = accessToken
    this.webhookKey = webhookKey
    this.locationId = locationId
    this.environment = environment
    this.applicationId = applicationId
  }

  isConfigured(): boolean {
    return !!this.accessToken && !!this.locationId
  }

  canVerifyWebhooks(): boolean {
    return !!this.webhookKey
  }

  get sandbox(): boolean {
    return this.environment === 'sandbox'
  }

  /** What a browser needs to put Square's card form on a page. All public values. */
  browserConfig(): { applicationId: string; locationId: string; sdkUrl: string } | null {
    if (!this.isConfigured() || !this.applicationId) return null
    return {
      applicationId: this.applicationId,
      locationId: this.locationId,
      sdkUrl: this.sandbox ? 'https://sandbox.web.squarecdn.com/v1/square.js' : 'https://web.squarecdn.com/v1/square.js',
    }
  }

  protected async call(method: string, path: string, body?: unknown): Promise<any | null> {
    if (!this.isConfigured()) return null
    const base = this.sandbox ? 'https://connect.squareupsandbox.com' : 'https://connect.squareup.com'
    const res = await fetch(base + path, {
      method,
      headers: {
        authorization: 'Bearer ' + this.accessToken,
        'square-version': API_VERSION,
        'content-type': 'application/json',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    if (!res.ok) {
      console.error('Square ' + method + ' ' + path.split('?')[0] + ' failed:', res.status, await res.text().catch(() => ''))
      return null
    }
    return res.json().catch(() => ({}))
  }

  /** A hosted Square checkout that starts the subscription on payment. */
  async createSubscriptionLink(opts: {
    accountId: string
    email: string
    planVariationId: string
    amountCents: number
    name: string
    redirectUrl: string
  }): Promise<{ url: string; orderId?: string } | null> {
    const out = await this.call('POST', '/v2/online-checkout/payment-links', {
      idempotency_key: crypto.randomUUID(),
      quick_pay: {
        name: opts.name,
        price_money: { amount: opts.amountCents, currency: 'USD' },
        location_id: this.locationId,
      },
      checkout_options: {
        subscription_plan_id: opts.planVariationId,
        redirect_url: opts.redirectUrl,
        ask_for_shipping_address: false,
      },
      pre_populated_data: { buyer_email: opts.email },
      payment_note: paymentRef(opts.name, opts.accountId),
    })
    const link = out?.payment_link
    if (!link?.url) return null
    return { url: String(link.url), orderId: link.order_id || undefined }
  }

  async getSubscription(id: string): Promise<SquareSubscription | null> {
    const out = await this.call('GET', '/v2/subscriptions/' + encodeURIComponent(id))
    return out?.subscription ? toSub(out.subscription) : null
  }

  /** This customer's subscriptions at our location, newest first, limited to the given plan variations. */
  async subscriptionsFor(customerId: string, variationIds: readonly string[]): Promise<SquareSubscription[]> {
    const out = await this.call('POST', '/v2/subscriptions/search', {
      query: { filter: { customer_ids: [customerId], location_ids: [this.locationId] } },
    })
    const subs = ((out?.subscriptions || []) as any[]).map(toSub)
    return subs
      .filter((s) => !variationIds.length || (s.planVariationId && variationIds.includes(s.planVariationId)))
      .sort((a, b) => String(b.createdAt || b.startDate || '').localeCompare(String(a.createdAt || a.startDate || '')))
  }

  /** The customer Square made for this email at checkout (exact match), if any. */
  async customerIdByEmail(email: string): Promise<string | null> {
    const out = await this.call('POST', '/v2/customers/search', {
      query: { filter: { email_address: { exact: email } } },
      limit: 1,
    })
    const c = out?.customers?.[0]
    return c?.id ? String(c.id) : null
  }

  /** Cancel at the end of the paid period (Square's only cancel). */
  async cancel(id: string): Promise<SquareSubscription | null> {
    const out = await this.call('POST', '/v2/subscriptions/' + encodeURIComponent(id) + '/cancel', {})
    return out?.subscription ? toSub(out.subscription) : null
  }

  /** Undo a scheduled cancel by deleting its pending CANCEL action. */
  async resume(id: string): Promise<SquareSubscription | null> {
    const out = await this.call('GET', '/v2/subscriptions/' + encodeURIComponent(id) + '?include=actions')
    const action = ((out?.subscription?.actions || []) as any[]).find((a) => a.type === 'CANCEL')
    if (!action?.id) return out?.subscription ? toSub(out.subscription) : null
    const del = await this.call(
      'DELETE',
      '/v2/subscriptions/' + encodeURIComponent(id) + '/actions/' + encodeURIComponent(action.id)
    )
    return del?.subscription ? toSub(del.subscription) : this.getSubscription(id)
  }

  async getCard(cardId: string): Promise<SquareCard | null> {
    const out = await this.call('GET', '/v2/cards/' + encodeURIComponent(cardId))
    const c = out?.card
    if (!c?.id) return null
    return { id: c.id, brand: c.card_brand, last4: c.last_4, expMonth: c.exp_month, expYear: c.exp_year }
  }

  /** Save a browser-tokenized card on the customer and charge the subscription to it from now on. */
  async replaceCard(sub: SquareSubscription, sourceId: string): Promise<SquareCard | null> {
    if (!sub.customerId) return null
    const made = await this.call('POST', '/v2/cards', {
      idempotency_key: crypto.randomUUID(),
      source_id: sourceId,
      card: { customer_id: sub.customerId },
    })
    const c = made?.card
    if (!c?.id) return null
    const upd = await this.call('PUT', '/v2/subscriptions/' + encodeURIComponent(sub.id), { subscription: { card_id: c.id } })
    if (!upd?.subscription) return null
    return { id: c.id, brand: c.card_brand, last4: c.last_4, expMonth: c.exp_month, expYear: c.exp_year }
  }

  /**
   * Verify a Square webhook. `notificationUrl` must be the URL exactly as it
   * is registered in the Square dashboard. Returns the event, or null.
   */
  async verifyWebhook(request: Request, notificationUrl: string): Promise<SquareWebhookEvent | null> {
    if (!this.canVerifyWebhooks()) return null
    const given = request.headers.get('x-square-hmacsha256-signature') || ''
    const payload = await request.text()
    if (!given) return null
    const key = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(this.webhookKey),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign']
    )
    const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(notificationUrl + payload)))
    let bin = ''
    for (const byte of mac) bin += String.fromCharCode(byte)
    if (!timingSafeEqual(given, btoa(bin))) return null
    try {
      return JSON.parse(payload) as SquareWebhookEvent
    } catch {
      return null
    }
  }
}
