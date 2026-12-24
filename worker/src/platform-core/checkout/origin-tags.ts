/**
 * checkout/origin-tags.ts — Mandatory `[app:<slug>]` origin tagging so shared
 * Square merchant location `<location_id>` and Stripe accounts never double-count
 * across ecosystem apps in `bench-ops` (`isNonReEcosystemSquareEvent`).
 */

const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,46}[a-z0-9])?$/
const ORIGIN_TAG_RE = /\[app:([a-z0-9][a-z0-9-]{0,47})\]/i
const ORDER_REF_RE = /\bref\s+([A-Za-z0-9][A-Za-z0-9._:-]{0,95})\b/i
const SQUARE_NOTE_MAX = 500
const SQUARE_LINE_ITEM_NAME_MAX = 512

/** Normalize and validate an ecosystem app slug (e.g. `'box-office'`, `'opentix'`). */
export function normalizeAppSlug(slug: string): string {
  const s = String(slug || '').trim().toLowerCase()
  if (!SLUG_RE.test(s)) {
    throw new Error(`Invalid appSlug "${slug}". Expected lowercase alphanumeric slug with dashes (e.g. "box-office").`)
  }
  return s
}

/** Canonical bracket tag: `[app:<slug>]`. */
export function formatOriginTag(appSlug: string): string {
  return `[app:${normalizeAppSlug(appSlug)}]`
}

/**
 * Format Square `payment_note` guaranteeing `[app:<slug>] · ref <orderId>`
 * survives truncation inside Square's 500-character limit.
 */
export function formatSquarePaymentNote(appSlug: string, orderId: string, label?: string): string {
  const tag = formatOriginTag(appSlug)
  const cleanOrder = String(orderId || '').trim().replace(/\s+/g, '-')
  if (!cleanOrder) throw new Error('orderId is required for Square payment_note tagging.')
  const suffix = `${tag} · ref ${cleanOrder}`
  if (suffix.length >= SQUARE_NOTE_MAX) {
    return suffix.slice(0, SQUARE_NOTE_MAX)
  }
  const cleanLabel = String(label || '').trim()
  if (!cleanLabel) return suffix
  const prefixMax = SQUARE_NOTE_MAX - suffix.length - 3
  if (prefixMax <= 0) return suffix
  const trimmedLabel = cleanLabel.length > prefixMax ? cleanLabel.slice(0, prefixMax).trimEnd() : cleanLabel
  return trimmedLabel ? `${trimmedLabel} · ${suffix}` : suffix
}

/** Idempotently append `[app:<slug>]` to a Square order line item name (<=512 chars). */
export function formatSquareLineItemName(name: string, appSlug: string): string {
  const tag = formatOriginTag(appSlug)
  const clean = String(name || 'Item').trim() || 'Item'
  if (clean.toLowerCase().includes(tag.toLowerCase())) {
    return clean.slice(0, SQUARE_LINE_ITEM_NAME_MAX)
  }
  const maxBase = SQUARE_LINE_ITEM_NAME_MAX - tag.length - 1
  const base = clean.length > maxBase ? clean.slice(0, Math.max(0, maxBase)).trimEnd() : clean
  return `${base} ${tag}`
}

/** Build Stripe metadata carrying mandatory `source`, `app`, and `origin_tag` keys. */
export function buildStripeMetadata(opts: {
  appSlug: string
  orderId?: string
  orgId?: string
  accountId?: string
  extra?: Record<string, string>
}): Record<string, string> {
  const slug = normalizeAppSlug(opts.appSlug)
  const out: Record<string, string> = {}
  if (opts.extra && typeof opts.extra === 'object') {
    for (const [k, v] of Object.entries(opts.extra)) {
      const key = String(k || '').trim().slice(0, 40)
      if (!key) continue
      out[key] = String(v ?? '').slice(0, 500)
    }
  }
  // Mandatory origin keys always win over caller extras.
  out.source = slug
  out.app = slug
  out.origin_tag = `[app:${slug}]`
  if (opts.orderId) out.order_id = String(opts.orderId).trim().slice(0, 128)
  if (opts.orgId) out.org_id = String(opts.orgId).trim().slice(0, 128)
  if (opts.accountId) out.account_id = String(opts.accountId).trim().slice(0, 128)
  return out
}

/** Extract `{ appSlug, orderId }` from a Square `payment_note`, `reference_id`, or line item name. */
export function parseOriginTag(text: unknown): { appSlug: string | null; orderId: string | null } {
  const raw = String(text ?? '')
  const appMatch = ORIGIN_TAG_RE.exec(raw)
  const refMatch = ORDER_REF_RE.exec(raw)
  return {
    appSlug: appMatch ? appMatch[1].toLowerCase() : null,
    orderId: refMatch ? refMatch[1] : null,
  }
}

/** True when a string or metadata object carries an explicit ecosystem origin tag. */
export function isEcosystemOriginTagged(input: unknown): boolean {
  if (!input) return false
  if (typeof input === 'string') return ORIGIN_TAG_RE.test(input)
  if (typeof input === 'object' && !Array.isArray(input)) {
    const rec = input as Record<string, unknown>
    if (typeof rec.origin_tag === 'string' && ORIGIN_TAG_RE.test(rec.origin_tag)) return true
    if (typeof rec.source === 'string' && SLUG_RE.test(rec.source.trim().toLowerCase())) return true
    if (typeof rec.app === 'string' && SLUG_RE.test(rec.app.trim().toLowerCase())) return true
    if (typeof rec.note === 'string' && ORIGIN_TAG_RE.test(rec.note)) return true
    if (typeof rec.payment_note === 'string' && ORIGIN_TAG_RE.test(rec.payment_note)) return true
  }
  return false
}
