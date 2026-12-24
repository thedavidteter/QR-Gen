/**
 * checkout/webhooks.ts — Fail-closed constant-time HMAC-SHA256 verification and
 * normalization of Stripe + Square one-time order and subscription webhooks.
 */
import { timingSafeEqual } from '../accounts/auth.ts'
import { parseOriginTag } from './origin-tags.ts'
import type { CheckoutProvider, NormalizedCheckoutEvent } from './types.ts'

const STRIPE_TOLERANCE_SEC = 300
const enc = new TextEncoder()

async function hmacSha256(secret: string, message: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(message)))
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('')
}

function toBase64(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i])
  return btoa(s)
}

/** Fail-closed Stripe webhook verification (5-min replay tolerance). */
export async function verifyStripeCheckoutSignature(
  rawBody: string,
  sigHeader: string,
  secret: string,
  nowSec = Date.now() / 1000,
): Promise<boolean> {
  if (!secret || !sigHeader) return false
  let timestamp = ''
  const v1s: string[] = []
  for (const part of sigHeader.split(',')) {
    const idx = part.indexOf('=')
    if (idx <= 0) continue
    const k = part.slice(0, idx).trim()
    const v = part.slice(idx + 1).trim()
    if (k === 't') timestamp = v
    else if (k === 'v1' && v) v1s.push(v)
  }
  if (!timestamp || v1s.length === 0) return false
  const age = Math.abs(nowSec - Number(timestamp))
  if (!Number.isFinite(age) || age > STRIPE_TOLERANCE_SEC) return false

  const expected = toHex(await hmacSha256(secret, `${timestamp}.${rawBody}`))
  return v1s.some((v1) => timingSafeEqual(v1, expected))
}

/** Fail-closed Square webhook verification (`notificationUrl + rawBody`, base64 HMAC-SHA256). */
export async function verifySquareCheckoutSignature(
  rawBody: string,
  sigHeader: string,
  webhookKey: string,
  notificationUrl: string,
): Promise<boolean> {
  if (!webhookKey || !sigHeader || !notificationUrl) return false
  const expected = toBase64(await hmacSha256(webhookKey, notificationUrl + rawBody))
  return timingSafeEqual(sigHeader.trim(), expected)
}

const strOrNull = (v: unknown): string | null => {
  const s = String(v ?? '').trim()
  return s ? s : null
}
const intOrZero = (v: unknown): number => {
  const n = Number(v)
  return Number.isFinite(n) ? Math.round(n) : 0
}
const isoFromUnix = (v: unknown): string => {
  const n = Number(v)
  if (Number.isFinite(n) && n > 0) return new Date(n > 1e12 ? n : n * 1000).toISOString()
  if (typeof v === 'string' && Number.isFinite(Date.parse(v))) return new Date(Date.parse(v)).toISOString()
  return new Date().toISOString()
}

/** Normalize a verified Stripe webhook event into a `NormalizedCheckoutEvent`, or `null` if ignored. */
export function normalizeStripeCheckoutEvent(
  rawEvent: Record<string, any>,
  opts: { defaultAppSlug?: string } = {},
): NormalizedCheckoutEvent | null {
  const eventType = String(rawEvent?.type || '')
  const obj = (rawEvent?.data?.object || {}) as Record<string, any>
  const meta = (obj.metadata && typeof obj.metadata === 'object' ? obj.metadata : {}) as Record<string, unknown>
  const externalEventId = String(rawEvent?.id || '').trim()
  if (!eventType || !externalEventId) return null

  const appSlug = strOrNull(meta.source || meta.app || opts.defaultAppSlug)
  const orgId = strOrNull(meta.org_id || meta.orgId)
  const orderId = strOrNull(meta.order_id || obj.client_reference_id)
  const accountId = strOrNull(meta.account_id || meta.accountId)
  const occurredAt = isoFromUnix(rawEvent.created || obj.created)

  if (eventType === 'checkout.session.completed') {
    const isSub = String(obj.mode || '') === 'subscription'
    return {
      provider: 'stripe',
      kind: isSub ? 'subscription' : 'order',
      status: 'paid',
      eventType,
      amountCents: intOrZero(obj.amount_total),
      platformFeeCents: intOrZero(meta.platform_fee_cents || obj.application_fee_amount),
      appSlug,
      orgId,
      orderId,
      accountId,
      planTo: isSub ? strOrNull(meta.plan || meta.plan_to) : undefined,
      externalEventId,
      occurredAt,
      raw: rawEvent,
    }
  }

  if (eventType === 'charge.refunded') {
    return {
      provider: 'stripe',
      kind: 'order',
      status: 'refunded',
      eventType,
      amountCents: intOrZero(obj.amount_refunded || obj.amount),
      platformFeeCents: 0,
      appSlug,
      orgId,
      orderId,
      accountId,
      externalEventId,
      occurredAt,
      raw: rawEvent,
    }
  }

  if (eventType === 'charge.dispute.created') {
    return {
      provider: 'stripe',
      kind: 'order',
      status: 'disputed',
      eventType,
      amountCents: intOrZero(obj.amount),
      platformFeeCents: 0,
      appSlug,
      orgId,
      orderId,
      accountId,
      externalEventId,
      occurredAt,
      raw: rawEvent,
    }
  }

  if (eventType === 'invoice.paid' || eventType === 'invoice.payment_succeeded') {
    return {
      provider: 'stripe',
      kind: 'subscription',
      status: 'paid',
      eventType,
      amountCents: intOrZero(obj.amount_paid),
      platformFeeCents: 0,
      appSlug,
      orgId,
      orderId,
      accountId,
      planTo: strOrNull(meta.plan || meta.plan_to),
      externalEventId,
      occurredAt,
      raw: rawEvent,
    }
  }

  if (
    eventType === 'customer.subscription.created' ||
    eventType === 'customer.subscription.updated' ||
    eventType === 'customer.subscription.deleted'
  ) {
    const subStatus = String(obj.status || '').toLowerCase()
    const isCanceled = eventType === 'customer.subscription.deleted' || subStatus === 'canceled' || subStatus === 'unpaid'
    const unitAmt = intOrZero(obj?.items?.data?.[0]?.price?.unit_amount || obj?.plan?.amount)
    return {
      provider: 'stripe',
      kind: 'subscription',
      status: isCanceled ? 'canceled' : 'paid',
      eventType,
      amountCents: isCanceled ? 0 : unitAmt,
      platformFeeCents: 0,
      appSlug,
      orgId,
      orderId,
      accountId,
      planTo: isCanceled ? 'free' : strOrNull(meta.plan || meta.plan_to),
      externalEventId,
      occurredAt,
      raw: rawEvent,
    }
  }

  return null
}

/** Normalize a verified Square webhook event into a `NormalizedCheckoutEvent`, or `null` if ignored. */
export function normalizeSquareCheckoutEvent(
  rawEvent: Record<string, any>,
  opts: { defaultAppSlug?: string } = {},
): NormalizedCheckoutEvent | null {
  const eventType = String(rawEvent?.type || '')
  const externalEventId = String(rawEvent?.event_id || rawEvent?.id || '').trim()
  if (!eventType || !externalEventId) return null

  const objRoot = (rawEvent?.data?.object || {}) as Record<string, any>
  const payment = objRoot.payment as Record<string, any> | undefined
  const order = objRoot.order as Record<string, any> | undefined
  const orderUpdated = objRoot.order_updated as Record<string, any> | undefined
  const refund = objRoot.refund as Record<string, any> | undefined
  const sub = objRoot.subscription as Record<string, any> | undefined

  const meta = ((order?.metadata || payment?.metadata || sub?.metadata || {}) as Record<string, unknown>)
  const noteCandidate = [
    payment?.note,
    refund?.reason,
    order?.reference_id,
    ...(Array.isArray(order?.line_items) ? order.line_items.map((l: any) => l?.name) : []),
  ]
    .filter(Boolean)
    .join(' · ')
  const parsed = parseOriginTag(noteCandidate)
  const appSlug = strOrNull(meta.source || meta.app || parsed.appSlug || opts.defaultAppSlug)
  const orgId = strOrNull(meta.org_id || meta.orgId)
  const accountId = strOrNull(meta.account_id || meta.accountId)
  const orderId = strOrNull(meta.order_id || parsed.orderId || payment?.order_id || order?.order_id || orderUpdated?.order_id || refund?.order_id)
  const occurredAt = isoFromUnix(rawEvent.created_at || payment?.updated_at || refund?.updated_at || sub?.created_at)

  if (eventType === 'payment.created' || eventType === 'payment.updated') {
    const pStatus = String(payment?.status || '').toUpperCase()
    if (pStatus && pStatus !== 'COMPLETED' && pStatus !== 'CANCELED' && pStatus !== 'FAILED') return null
    return {
      provider: 'square',
      kind: 'order',
      status: pStatus === 'COMPLETED' ? 'paid' : 'canceled',
      eventType,
      amountCents: intOrZero(payment?.amount_money?.amount || payment?.total_money?.amount),
      platformFeeCents: intOrZero(payment?.application_details?.app_fee_money?.amount || payment?.app_fee_money?.amount),
      appSlug,
      orgId,
      orderId,
      accountId,
      externalEventId,
      occurredAt,
      raw: rawEvent,
    }
  }

  if (eventType === 'order.updated') {
    const state = String(order?.state || orderUpdated?.state || '').toUpperCase()
    if (state !== 'COMPLETED' && state !== 'CANCELED') return null
    return {
      provider: 'square',
      kind: 'order',
      status: state === 'COMPLETED' ? 'paid' : 'canceled',
      eventType,
      amountCents: intOrZero(order?.total_money?.amount),
      platformFeeCents: 0,
      appSlug,
      orgId,
      orderId,
      accountId,
      externalEventId,
      occurredAt,
      raw: rawEvent,
    }
  }

  if (eventType === 'refund.created' || eventType === 'refund.updated') {
    const rStatus = String(refund?.status || '').toUpperCase()
    if (rStatus && rStatus !== 'COMPLETED' && rStatus !== 'PENDING') return null
    return {
      provider: 'square',
      kind: 'order',
      status: 'refunded',
      eventType,
      amountCents: intOrZero(refund?.amount_money?.amount),
      platformFeeCents: 0,
      appSlug,
      orgId,
      orderId,
      accountId,
      externalEventId,
      occurredAt,
      raw: rawEvent,
    }
  }

  if (eventType === 'subscription.created' || eventType === 'subscription.updated') {
    const sStatus = String(sub?.status || '').toUpperCase()
    const isCanceled = sStatus === 'CANCELED' || sStatus === 'DEACTIVATED'
    return {
      provider: 'square',
      kind: 'subscription',
      status: isCanceled ? 'canceled' : 'paid',
      eventType,
      amountCents: isCanceled ? 0 : intOrZero(sub?.price_override_money?.amount),
      platformFeeCents: 0,
      appSlug,
      orgId,
      orderId,
      accountId,
      planTo: isCanceled ? 'free' : strOrNull(meta.plan || meta.plan_to),
      externalEventId,
      occurredAt,
      raw: rawEvent,
    }
  }

  return null
}

export interface HandleCheckoutWebhookOptions {
  provider: CheckoutProvider
  request: Request
  stripeWebhookSecret?: string
  squareWebhookKey?: string
  squareNotificationUrl?: string
  defaultAppSlug?: string
  nowSec?: number
}

export type HandleCheckoutWebhookResult =
  | { ok: true; status: 200; event: NormalizedCheckoutEvent | null; ignored: boolean }
  | { ok: false; status: 400 | 401; error: string }

/** Fail-closed request handler verifying signature once and normalizing the event. */
export async function handleCheckoutWebhook(
  opts: HandleCheckoutWebhookOptions,
): Promise<HandleCheckoutWebhookResult> {
  const rawBody = await opts.request.text()
  if (opts.provider === 'stripe') {
    const sig = opts.request.headers.get('stripe-signature') || ''
    const valid = await verifyStripeCheckoutSignature(rawBody, sig, opts.stripeWebhookSecret || '', opts.nowSec)
    if (!valid) return { ok: false, status: 401, error: 'Invalid or stale Stripe webhook signature.' }
  } else {
    const sig = opts.request.headers.get('x-square-hmacsha256-signature') || ''
    const valid = await verifySquareCheckoutSignature(
      rawBody,
      sig,
      opts.squareWebhookKey || '',
      opts.squareNotificationUrl || opts.request.url,
    )
    if (!valid) return { ok: false, status: 401, error: 'Invalid Square webhook signature.' }
  }

  let parsed: Record<string, any>
  try {
    parsed = JSON.parse(rawBody) as Record<string, any>
  } catch {
    return { ok: false, status: 400, error: 'Invalid JSON webhook payload.' }
  }

  const event = opts.provider === 'stripe'
    ? normalizeStripeCheckoutEvent(parsed, { defaultAppSlug: opts.defaultAppSlug })
    : normalizeSquareCheckoutEvent(parsed, { defaultAppSlug: opts.defaultAppSlug })

  return { ok: true, status: 200, event, ignored: event === null }
}
