/**
 * checkout/types.ts — Canonical types for unified Stripe + Square multi-line
 * carts, connected-merchant payouts, normalized webhooks, and billing_events
 * telemetry (MIT, zero-dependency).
 */

export type CheckoutProvider = 'stripe' | 'square'
export type CheckoutKind = 'order' | 'subscription'
export type CheckoutEventStatus = 'paid' | 'refunded' | 'disputed' | 'canceled'
export type CheckoutFulfillmentMode = 'digital' | 'local_pickup' | 'event_ticket' | 'service'

export interface CheckoutLineItem {
  sku?: string
  name: string
  description?: string
  /** Integer minor units (cents for USD). Must be > 0. */
  unitAmountCents: number
  /** Positive integer quantity. */
  quantity: number
  currency?: string
}

export interface CheckoutFulfillment {
  mode: CheckoutFulfillmentMode
  /** Human-readable pickup desk, booth, or venue name for local pickup. */
  pickupLocation?: string
  /** Short pickup or order instruction attached to metadata / payment note. */
  pickupNote?: string
  /** When true, asks Stripe/Square to collect a mailing/billing shipping address. */
  collectAddress?: boolean
  /** ISO-3166-1 alpha-2 country allowlist for Stripe address collection (default ['US']). */
  allowedCountries?: string[]
}

export interface CartCheckoutRequest {
  provider: CheckoutProvider
  /** Ecosystem app identifier stamped as `[app:<slug>]` / `metadata.source`. */
  appSlug: string
  /** Host order ID stamped as `ref <orderId>` / `metadata.order_id`. */
  orderId: string
  /** Optional tenant/org ID. */
  orgId?: string
  /** Optional user account ID. */
  accountId?: string
  /** ISO currency code (default `'usd'`). */
  currency?: string
  /** Non-empty list of cart items. */
  items: CheckoutLineItem[]
  successUrl: string
  cancelUrl: string
  customerEmail?: string
  /** Enable Stripe Automatic Tax / Square auto_apply_taxes. */
  automaticTax?: boolean
  fulfillment?: CheckoutFulfillment
  /** Connected-merchant platform fee in integer cents. Ignored if <= 0. */
  platformFeeCents?: number
  /** Optional caller-supplied idempotency key. */
  idempotencyKey?: string
  /** Optional extra string metadata (never overrides mandatory origin tags). */
  metadata?: Record<string, string>

  // Stripe credentials (used when provider === 'stripe')
  stripeSecretKey?: string
  /** Connected Stripe account id (`acct_...`) welded via `stripeOnBehalf()`. */
  connectedAccountId?: string

  // Square credentials (used when provider === 'square')
  squareAccessToken?: string
  squareLocationId?: string
  squareSandbox?: boolean
  /** Optional Square label prefix shown before `[app:<slug>]`. */
  label?: string
}

export interface CartCheckoutResult {
  ok: boolean
  provider: CheckoutProvider
  url?: string
  sessionId?: string
  orderId: string
  externalOrderId?: string
  totalCents: number
  platformFeeCents: number
  originTag: string
  error?: string
  status?: number
}

export interface RefundRequest {
  provider: CheckoutProvider
  appSlug: string
  /** Stripe `pi_...` / `ch_...` or Square `payment_id`. */
  paymentId: string
  /** Optional partial refund amount in integer cents; omit for full refund. */
  amountCents?: number
  currency?: string
  reason?: string
  idempotencyKey: string
  orderId?: string
  orgId?: string

  // Stripe credentials
  stripeSecretKey?: string
  connectedAccountId?: string

  // Square credentials
  squareAccessToken?: string
  squareSandbox?: boolean
}

export interface RefundResult {
  ok: boolean
  provider: CheckoutProvider
  refundId?: string
  status?: string
  amountCents?: number
  error?: string
  httpStatus?: number
}

export interface NormalizedCheckoutEvent {
  provider: CheckoutProvider
  kind: CheckoutKind
  status: CheckoutEventStatus
  eventType: string
  amountCents: number
  platformFeeCents: number
  appSlug: string | null
  orgId: string | null
  orderId: string | null
  accountId: string | null
  planFrom?: string | null
  planTo?: string | null
  mrrDeltaCents?: number
  externalEventId: string
  occurredAt: string
  raw: Record<string, unknown>
}

export interface BillingSummary30d {
  mrrCents: number
  netNewMrrCents30d: number
  churnedMrrCents30d: number
  grossRevenue30dCents: number
}
