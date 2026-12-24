/**
 * checkout/cart.ts — Unified multi-line cart checkout & refund helpers for
 * Stripe Checkout (`mode=payment`) and Square Payment Links (MIT, zero-dep).
 *
 * Reuses `connect/connect.ts` welded-key `stripeOnBehalf()` / `stripeHeaders()`
 * so connected-merchant calls fail closed rather than accidentally charging the platform.
 */
import { splitStripeKey, stripeHeaders, stripeOnBehalf } from '../connect/connect.ts'
import {
  buildStripeMetadata,
  formatOriginTag,
  formatSquareLineItemName,
  formatSquarePaymentNote,
  normalizeAppSlug,
} from './origin-tags.ts'
import type {
  CartCheckoutRequest,
  CartCheckoutResult,
  CheckoutLineItem,
  RefundRequest,
  RefundResult,
} from './types.ts'

const SQUARE_API_VERSION = '2025-01-23'

function squareApiHost(sandbox = false): string {
  return sandbox ? 'https://connect.squareupsandbox.com' : 'https://connect.squareup.com'
}

export function computeCartTotals(items: readonly CheckoutLineItem[]): {
  totalCents: number
  itemCount: number
} {
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error('Cart must contain at least one line item.')
  }
  let totalCents = 0
  let itemCount = 0
  for (const item of items) {
    const unit = Number(item?.unitAmountCents)
    const qty = Number(item?.quantity)
    if (!item?.name || !String(item.name).trim()) {
      throw new Error('Each line item must include a non-empty name.')
    }
    if (!Number.isInteger(unit) || unit <= 0) {
      throw new Error(`Invalid unitAmountCents (${item?.unitAmountCents}) for "${item.name}". Expected positive integer cents.`)
    }
    if (!Number.isInteger(qty) || qty <= 0) {
      throw new Error(`Invalid quantity (${item?.quantity}) for "${item.name}". Expected positive integer.`)
    }
    totalCents += unit * qty
    itemCount += qty
  }
  return { totalCents, itemCount }
}

/**
 * Create a hosted multi-line cart checkout URL on Stripe or Square with
 * mandatory `[app:<slug>]` origin tagging, optional automatic tax, optional
 * local pickup / address collection, and optional connected-merchant fees.
 */
export async function createCartCheckout(
  req: CartCheckoutRequest,
  fetcher: typeof fetch = fetch,
): Promise<CartCheckoutResult> {
  const appSlug = normalizeAppSlug(req.appSlug)
  const originTag = formatOriginTag(appSlug)
  const orderId = String(req.orderId || '').trim()
  if (!orderId) {
    return {
      ok: false,
      provider: req.provider,
      orderId: '',
      totalCents: 0,
      platformFeeCents: 0,
      originTag,
      error: 'orderId is required.',
    }
  }

  let totalCents = 0
  try {
    totalCents = computeCartTotals(req.items).totalCents
  } catch (e) {
    return {
      ok: false,
      provider: req.provider,
      orderId,
      totalCents: 0,
      platformFeeCents: 0,
      originTag,
      error: (e as Error).message,
    }
  }

  const feeCents =
    req.platformFeeCents !== undefined && Number.isInteger(req.platformFeeCents) && req.platformFeeCents > 0
      ? Math.min(req.platformFeeCents, totalCents)
      : 0
  const currency = String(req.currency || 'usd').trim().toLowerCase()

  if (req.provider === 'stripe') {
    const rawKey = String(req.stripeSecretKey || '').trim()
    if (!rawKey) {
      return { ok: false, provider: 'stripe', orderId, totalCents, platformFeeCents: 0, originTag, error: 'Missing stripeSecretKey.' }
    }
    const weldedKey = req.connectedAccountId ? stripeOnBehalf(rawKey, req.connectedAccountId) : rawKey
    const { account } = splitStripeKey(weldedKey)
    const appliedFee = account ? feeCents : 0

    const extra: Record<string, string> = { ...(req.metadata || {}) }
    if (req.fulfillment?.mode) extra.fulfillment_mode = req.fulfillment.mode
    if (req.fulfillment?.pickupLocation) extra.pickup_location = req.fulfillment.pickupLocation
    if (req.fulfillment?.pickupNote) extra.pickup_note = req.fulfillment.pickupNote

    const meta = buildStripeMetadata({
      appSlug,
      orderId,
      orgId: req.orgId,
      accountId: req.accountId,
      extra,
    })

    const params = new URLSearchParams()
    params.set('mode', 'payment')
    params.set('success_url', req.successUrl)
    params.set('cancel_url', req.cancelUrl)
    params.set('client_reference_id', orderId)
    if (req.customerEmail) params.set('customer_email', req.customerEmail)
    if (req.automaticTax) params.set('automatic_tax[enabled]', 'true')
    if (req.fulfillment?.collectAddress) {
      const countries = req.fulfillment.allowedCountries?.length ? req.fulfillment.allowedCountries : ['US']
      countries.forEach((c, i) => params.set(`shipping_address_collection[allowed_countries][${i}]`, c.toUpperCase()))
    }

    req.items.forEach((item, i) => {
      const lineCurrency = String(item.currency || currency).trim().toLowerCase()
      params.set(`line_items[${i}][price_data][currency]`, lineCurrency)
      params.set(`line_items[${i}][price_data][unit_amount]`, String(item.unitAmountCents))
      params.set(`line_items[${i}][price_data][product_data][name]`, item.name.trim())
      if (item.description) {
        params.set(`line_items[${i}][price_data][product_data][description]`, item.description.trim())
      }
      if (item.sku) {
        params.set(`line_items[${i}][price_data][product_data][metadata][sku]`, item.sku.trim())
      }
      params.set(`line_items[${i}][quantity]`, String(item.quantity))
    })

    for (const [k, v] of Object.entries(meta)) {
      params.set(`metadata[${k}]`, v)
      params.set(`payment_intent_data[metadata][${k}]`, v)
    }
    if (appliedFee > 0) {
      params.set('payment_intent_data[application_fee_amount]', String(appliedFee))
    }

    const headers = stripeHeaders(weldedKey, true)
    if (req.idempotencyKey) headers['Idempotency-Key'] = req.idempotencyKey

    const res = await fetcher('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers,
      body: params.toString(),
    })
    const body = (await res.json().catch(() => ({}))) as Record<string, any>
    if (!res.ok || !body.url) {
      return {
        ok: false,
        provider: 'stripe',
        orderId,
        totalCents,
        platformFeeCents: appliedFee,
        originTag,
        status: res.status,
        error: String(body?.error?.message || `Stripe checkout failed (HTTP ${res.status}).`),
      }
    }
    return {
      ok: true,
      provider: 'stripe',
      url: String(body.url),
      sessionId: body.id ? String(body.id) : undefined,
      orderId,
      externalOrderId: body.payment_intent ? String(body.payment_intent) : undefined,
      totalCents,
      platformFeeCents: appliedFee,
      originTag,
    }
  }

  // Square Payment Link flow
  const sqToken = String(req.squareAccessToken || '').trim()
  const sqLoc = String(req.squareLocationId || '').trim()
  if (!sqToken || !sqLoc) {
    return {
      ok: false,
      provider: 'square',
      orderId,
      totalCents,
      platformFeeCents: 0,
      originTag,
      error: 'Missing squareAccessToken or squareLocationId.',
    }
  }

  const sqCurrency = currency.toUpperCase()
  const labelParts = [req.label]
  if (req.fulfillment?.mode === 'local_pickup' && req.fulfillment.pickupLocation) {
    labelParts.push(`Pickup: ${req.fulfillment.pickupLocation}`)
  } else if (req.fulfillment?.pickupNote) {
    labelParts.push(req.fulfillment.pickupNote)
  }
  const combinedLabel = labelParts.filter((s) => s && String(s).trim()).join(' · ')
  const paymentNote = formatSquarePaymentNote(appSlug, orderId, combinedLabel || undefined)

  const order: Record<string, unknown> = {
    location_id: sqLoc,
    reference_id: `${appSlug}:${orderId}`.slice(0, 40),
    line_items: req.items.map((item) => ({
      name: formatSquareLineItemName(item.name, appSlug),
      quantity: String(item.quantity),
      ...(item.description ? { note: item.description.trim().slice(0, 500) } : {}),
      base_price_money: {
        amount: item.unitAmountCents,
        currency: String(item.currency || sqCurrency).trim().toUpperCase(),
      },
    })),
    metadata: {
      source: appSlug,
      app: appSlug,
      origin_tag: originTag,
      order_id: orderId,
      ...(req.orgId ? { org_id: req.orgId } : {}),
      ...(req.accountId ? { account_id: req.accountId } : {}),
    },
  }
  if (req.automaticTax) {
    order.pricing_options = { auto_apply_taxes: true }
  }

  const checkoutOptions: Record<string, unknown> = {
    redirect_url: req.successUrl,
  }
  if (req.fulfillment?.collectAddress) {
    checkoutOptions.ask_for_shipping_address = true
  }
  if (feeCents > 0) {
    checkoutOptions.app_fee_money = {
      amount: feeCents,
      currency: sqCurrency,
    }
  }

  const payload: Record<string, unknown> = {
    idempotency_key: req.idempotencyKey || `${appSlug}-${orderId}`,
    order,
    checkout_options: checkoutOptions,
    payment_note: paymentNote,
  }
  if (req.customerEmail) {
    payload.pre_populated_data = { buyer_email: req.customerEmail }
  }

  const res = await fetcher(`${squareApiHost(req.squareSandbox)}/v2/online-checkout/payment-links`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${sqToken}`,
      'Content-Type': 'application/json',
      'Square-Version': SQUARE_API_VERSION,
    },
    body: JSON.stringify(payload),
  })
  const body = (await res.json().catch(() => ({}))) as Record<string, any>
  const link = body?.payment_link
  if (!res.ok || !link?.url) {
    const msg = body?.errors?.[0]?.detail || `Square payment link failed (HTTP ${res.status}).`
    return {
      ok: false,
      provider: 'square',
      orderId,
      totalCents,
      platformFeeCents: feeCents,
      originTag,
      status: res.status,
      error: String(msg),
    }
  }
  return {
    ok: true,
    provider: 'square',
    url: String(link.url),
    sessionId: link.id ? String(link.id) : undefined,
    orderId,
    externalOrderId: link.order_id ? String(link.order_id) : undefined,
    totalCents,
    platformFeeCents: feeCents,
    originTag,
  }
}

/** Unified idempotent refund helper for Stripe and Square. */
export async function createRefund(
  req: RefundRequest,
  fetcher: typeof fetch = fetch,
): Promise<RefundResult> {
  const appSlug = normalizeAppSlug(req.appSlug)
  const originTag = formatOriginTag(appSlug)
  const paymentId = String(req.paymentId || '').trim()
  if (!paymentId) {
    return { ok: false, provider: req.provider, error: 'Missing paymentId.' }
  }
  if (!req.idempotencyKey || !String(req.idempotencyKey).trim()) {
    return { ok: false, provider: req.provider, error: 'idempotencyKey is required for refunds.' }
  }

  if (req.provider === 'stripe') {
    const rawKey = String(req.stripeSecretKey || '').trim()
    if (!rawKey) return { ok: false, provider: 'stripe', error: 'Missing stripeSecretKey.' }
    const weldedKey = req.connectedAccountId ? stripeOnBehalf(rawKey, req.connectedAccountId) : rawKey
    const params = new URLSearchParams()
    if (paymentId.startsWith('ch_')) params.set('charge', paymentId)
    else params.set('payment_intent', paymentId)
    if (req.amountCents !== undefined && Number.isInteger(req.amountCents) && req.amountCents > 0) {
      params.set('amount', String(req.amountCents))
    }
    const meta = buildStripeMetadata({
      appSlug,
      orderId: req.orderId,
      orgId: req.orgId,
      extra: req.reason ? { reason_note: req.reason } : undefined,
    })
    for (const [k, v] of Object.entries(meta)) params.set(`metadata[${k}]`, v)
    if (req.reason && ['duplicate', 'fraudulent', 'requested_by_customer'].includes(req.reason)) {
      params.set('reason', req.reason)
    }

    const headers = stripeHeaders(weldedKey, true)
    headers['Idempotency-Key'] = req.idempotencyKey

    const res = await fetcher('https://api.stripe.com/v1/refunds', {
      method: 'POST',
      headers,
      body: params.toString(),
    })
    const body = (await res.json().catch(() => ({}))) as Record<string, any>
    if (!res.ok || !body.id) {
      return {
        ok: false,
        provider: 'stripe',
        httpStatus: res.status,
        error: String(body?.error?.message || `Stripe refund failed (HTTP ${res.status}).`),
      }
    }
    return {
      ok: true,
      provider: 'stripe',
      refundId: String(body.id),
      status: String(body.status || 'pending'),
      amountCents: Number.isFinite(Number(body.amount)) ? Number(body.amount) : undefined,
      httpStatus: res.status,
    }
  }

  const sqToken = String(req.squareAccessToken || '').trim()
  if (!sqToken) return { ok: false, provider: 'square', error: 'Missing squareAccessToken.' }

  const reason = req.reason ? `${req.reason.trim()} ${originTag}`.slice(0, 192) : originTag
  const payload: Record<string, unknown> = {
    idempotency_key: req.idempotencyKey,
    payment_id: paymentId,
    reason,
  }
  if (req.amountCents !== undefined && Number.isInteger(req.amountCents) && req.amountCents > 0) {
    payload.amount_money = {
      amount: req.amountCents,
      currency: String(req.currency || 'USD').trim().toUpperCase(),
    }
  }

  const res = await fetcher(`${squareApiHost(req.squareSandbox)}/v2/refunds`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${sqToken}`,
      'Content-Type': 'application/json',
      'Square-Version': SQUARE_API_VERSION,
    },
    body: JSON.stringify(payload),
  })
  const body = (await res.json().catch(() => ({}))) as Record<string, any>
  const refund = body?.refund
  if (!res.ok || !refund?.id) {
    const msg = body?.errors?.[0]?.detail || `Square refund failed (HTTP ${res.status}).`
    return { ok: false, provider: 'square', httpStatus: res.status, error: String(msg) }
  }
  return {
    ok: true,
    provider: 'square',
    refundId: String(refund.id),
    status: String(refund.status || 'PENDING'),
    amountCents: Number.isFinite(Number(refund?.amount_money?.amount)) ? Number(refund.amount_money.amount) : undefined,
    httpStatus: res.status,
  }
}
