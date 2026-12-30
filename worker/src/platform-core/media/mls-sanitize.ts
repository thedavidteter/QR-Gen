/**
 * media/mls-sanitize.ts — Canonical strict MLS unbranded isolation (MIT).
 *
 * Matches Field Media and Hounds & Houses Media marketing Worker 1:1:
 * strips photographer watermarks, agent headshots/names, brokerage logos/colors,
 * phone/email/URL strings, off-site amenity links, and lead-capture forms,
 * and rejects any `/preview/` asset path.
 */

export const FORBIDDEN_TOP_LEVEL_KEYS = Object.freeze([
  'agent',
  'agent_id',
  'agent_name',
  'agent_email',
  'agent_phone',
  'headshot_r2_key',
  'brokerage',
  'brokerage_id',
  'brokerage_name',
  'logo_r2_key',
  'brand_color_hex',
  'watermark',
  'watermarked',
  'photographer',
  'photographer_credit',
  'lead_form',
  'leads_enabled',
  'amenities',
  'amenity_packs',
  'custom_hostname',
  'social_links',
] as const)

export const CONTACT_OR_URL_RE =
  /(https?:\/\/[^\s]+|www\.[^\s]+|[\w.+-]+@[\w-]+\.[\w.-]+|(?:\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4})/gi

export interface MlsPhotoInput {
  mls_r2_key?: string | null
  preview_r2_key?: string | null
  room_tag?: string | null
  caption?: string | null
}

export interface MlsFloorplanInput {
  unbranded_svg_key?: string | null
  svg_key?: string | null
  gla_sq_ft?: number | null
  dollhouse_enabled?: boolean | null
}

export interface MlsInput {
  slug?: string | null
  address_line?: string | null
  city?: string | null
  state?: string | null
  zip?: string | null
  listing_status?: string | null
  list_price_cents?: number | null
  bedrooms?: number | null
  bathrooms?: number | null
  sq_ft?: number | null
  photos?: readonly MlsPhotoInput[] | null
  floorplan?: MlsFloorplanInput | null
  [key: string]: unknown
}

export interface MlsCleanPhoto {
  index: number
  key: string
  room_tag: string | null
  caption: string
}

export interface MlsCleanFloorplan {
  svg_key: string | null
  gla_sq_ft: number
  dollhouse_enabled: boolean
  unbranded: true
}

export interface MlsCleanPayload {
  unbranded: true
  slug: string
  address_line: string
  city: string
  state: string
  zip: string
  listing_status: string
  list_price_cents: number | null
  bedrooms: number | null
  bathrooms: number | null
  sq_ft: number | null
  photos: MlsCleanPhoto[]
  floorplan: MlsCleanFloorplan | null
}

/** Strip URLs, emails, and phone numbers from MLS-visible strings. */
export function stripContactStrings(text: string | null | undefined): string {
  try {
    return String(text || '')
      .replace(CONTACT_OR_URL_RE, '')
      .replace(/\s{2,}/g, ' ')
      .trim()
  } finally {
    CONTACT_OR_URL_RE.lastIndex = 0
  }
}

function hasContactOrUrl(text: string | null | undefined): boolean {
  CONTACT_OR_URL_RE.lastIndex = 0
  const hit = CONTACT_OR_URL_RE.test(String(text || ''))
  CONTACT_OR_URL_RE.lastIndex = 0
  return hit
}

/**
 * Return a strictly unbranded MLS payload suitable for `/p/:slug/mls`.
 */
export function sanitizeForMls(input: MlsInput | null | undefined): MlsCleanPayload {
  const src: MlsInput = input && typeof input === 'object' ? input : {}
  const rawPhotos = Array.isArray(src.photos) ? src.photos : []
  const mlsPhotos: MlsCleanPhoto[] = rawPhotos
    .filter((p): p is MlsPhotoInput & { mls_r2_key: string } => {
      return Boolean(p && typeof p.mls_r2_key === 'string' && p.mls_r2_key.trim() !== '')
    })
    .map((p, idx) => ({
      index: idx,
      key: p.mls_r2_key,
      room_tag: p.room_tag ? stripContactStrings(p.room_tag) : null,
      caption: p.caption ? stripContactStrings(p.caption) : '',
    }))

  const fp = src.floorplan && typeof src.floorplan === 'object' ? src.floorplan : null
  const unbrandedFloorplan: MlsCleanFloorplan | null = fp
    ? {
        svg_key: fp.unbranded_svg_key || fp.svg_key || null,
        gla_sq_ft: Number(fp.gla_sq_ft) || 0,
        dollhouse_enabled: Boolean(fp.dollhouse_enabled),
        unbranded: true,
      }
    : null

  return {
    unbranded: true,
    slug: String(src.slug || ''),
    address_line: String(src.address_line || ''),
    city: String(src.city || ''),
    state: String(src.state || ''),
    zip: String(src.zip || ''),
    listing_status: String(src.listing_status || 'active'),
    list_price_cents: typeof src.list_price_cents === 'number' ? src.list_price_cents : null,
    bedrooms: typeof src.bedrooms === 'number' ? src.bedrooms : null,
    bathrooms: typeof src.bathrooms === 'number' ? src.bathrooms : null,
    sq_ft: typeof src.sq_ft === 'number' ? src.sq_ft : null,
    photos: mlsPhotos,
    floorplan: unbrandedFloorplan,
  }
}

/**
 * Audit predicate asserting an object contains zero forbidden MLS-branding keys,
 * zero watermarked/preview keys (`/preview/`), and zero embedded URLs/emails/phone numbers.
 */
export function isMlsClean(payload: unknown): payload is MlsCleanPayload {
  if (!payload || typeof payload !== 'object') return false
  const rec = payload as Record<string, unknown>
  if (rec.unbranded !== true) return false
  for (const k of FORBIDDEN_TOP_LEVEL_KEYS) {
    if (Object.prototype.hasOwnProperty.call(rec, k)) return false
  }
  if (!Array.isArray(rec.photos)) return false
  for (const raw of rec.photos) {
    if (!raw || typeof raw !== 'object') return false
    const p = raw as Record<string, unknown>
    if (typeof p.key !== 'string' || p.key.trim() === '') return false
    if (/(?:^|\/)preview\//i.test(p.key)) return false
    if (p.caption !== undefined && p.caption !== null && typeof p.caption !== 'string') return false
    if (p.room_tag !== undefined && p.room_tag !== null && typeof p.room_tag !== 'string') return false
    if (hasContactOrUrl(typeof p.caption === 'string' ? p.caption : '')) return false
    if (hasContactOrUrl(typeof p.room_tag === 'string' ? p.room_tag : '')) return false
  }
  if (rec.floorplan && typeof rec.floorplan === 'object') {
    const fp = rec.floorplan as Record<string, unknown>
    if (fp.svg_key !== undefined && fp.svg_key !== null && typeof fp.svg_key !== 'string') return false
    if (typeof fp.svg_key === 'string' && /(?:^|\/)preview\//i.test(fp.svg_key)) return false
  }
  return true
}
