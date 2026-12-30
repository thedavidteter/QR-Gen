/**
 * media/variants.ts — Shared responsive gallery width helpers, edge cache keys,
 * and fail-closed Web Crypto HMAC signed media URL builders/verifiers (MIT).
 */

export const DEFAULT_GALLERY_WIDTHS = [320, 640, 1024, 1600] as const
export type GalleryWidth = (typeof DEFAULT_GALLERY_WIDTHS)[number]

export const DEFAULT_PREVIEW_TTL_SEC = 3600
export const DEFAULT_DOWNLOAD_TTL_SEC = 900

export interface ImageVariantShape {
  kind: 'sq' | 'pad' | 'box'
  fx: number
  fy: number
}

export interface MediaVariantUrlOptions {
  shape?: ImageVariantShape | null
  allowedWidths?: readonly number[]
  paramName?: string
}

export interface BuildSrcsetOptions {
  maxWidth?: number
  shape?: ImageVariantShape | null
  allowedWidths?: readonly number[]
  paramName?: string
}

export interface SignMediaPayloadParams {
  key: string
  exp: number
  dl?: boolean
  oid?: string
  prefix?: string
}

export interface BuildSignedMediaUrlOptions {
  baseUrl?: string
  routePrefix?: string
  key: string
  secret: string
  ttlSec?: number
  nowSec?: number
  dl?: boolean
  oid?: string
  prefix?: string
  width?: number | null
  downloadFilename?: string
}

export interface VerifySignedMediaUrlOptions {
  url: string | URL
  routePrefix?: string
  key?: string
  secret: string
  nowSec?: number
  prefix?: string
  requireOid?: boolean
  requiredKeyPrefix?: string
}

export type VerifySignedMediaResult =
  | { ok: true; key: string; exp: number; dl: boolean; oid: string }
  | { ok: false; reason: string }

const textEncoder = new TextEncoder()
const DUMMY_ORIGIN = 'https://media.invalid'

function b64urlEncode(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]!)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

function cleanSafeMediaHref(raw: string | null | undefined): { url: URL; isRelative: boolean } | null {
  if (!raw || typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed || /[\r\n\\\u0000-\u001f]/.test(trimmed)) return null
  if (trimmed.startsWith('/')) {
    if (trimmed.startsWith('//')) return null
    try {
      return { url: new URL(trimmed, DUMMY_ORIGIN), isRelative: true }
    } catch {
      return null
    }
  }
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null
    if (parsed.username || parsed.password) return null
    return { url: parsed, isRelative: false }
  } catch {
    return null
  }
}

/** Validate `param` against an allowed width list (default `DEFAULT_GALLERY_WIDTHS`). */
export function normalizeGalleryWidth(
  param: string | number | null | undefined,
  allowed: readonly number[] = DEFAULT_GALLERY_WIDTHS,
): number | null {
  if (param === null || param === undefined || param === '') return null
  const n = Number(param)
  if (!Number.isFinite(n) || n <= 0) return null
  return allowed.includes(n) ? n : null
}

/** Parse `?shape=sq|pad|box&fx=&fy=` query params into a bounded ImageVariantShape. */
export function parseVariantShape(q: URLSearchParams): ImageVariantShape | null {
  const k = q.get('shape')
  if (k !== 'sq' && k !== 'pad' && k !== 'box') return null
  const pct = (v: string | null, d: number): number => {
    const n = Math.round(Number(v))
    return v !== null && v !== '' && Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : d
  }
  return { kind: k, fx: pct(q.get('fx'), 50), fy: pct(q.get('fy'), 30) }
}

/** True only for raster image MIME types safe to resize on the edge. */
export function isResizableContentType(contentType: string | undefined): boolean {
  return /^image\/(png|jpeg|webp|avif)$/i.test(String(contentType || '').split(';')[0]!.trim())
}

/**
 * Versioned edge-cache key for a resized image variant (keyed by R2 `etag`).
 */
export function sizedCacheKey(
  key: string,
  etag: string,
  w: number,
  shape?: ImageVariantShape | null,
): string {
  return (
    'https://image-sizes.invalid/' +
    encodeURIComponent(key) +
    '?w=' +
    w +
    (shape ? '&shape=' + shape.kind + '&fx=' + shape.fx + '&fy=' + shape.fy : '') +
    '&v=' +
    encodeURIComponent(etag)
  )
}

/**
 * Append or update a responsive `?w=<width>` (and optional `shape`) query parameter on a
 * safe relative `/...` or `http(s)://` media URL. Returns `''` if `baseUrl` is unsafe.
 */
export function mediaVariantUrl(
  baseUrl: string,
  width?: number | null,
  opts: MediaVariantUrlOptions = {},
): string {
  const parsed = cleanSafeMediaHref(baseUrl)
  if (!parsed) return ''
  const paramName = typeof opts.paramName === 'string' && /^[a-zA-Z0-9_-]{1,16}$/.test(opts.paramName)
    ? opts.paramName
    : 'w'

  if (width !== undefined && width !== null) {
    const rawW = Math.round(Number(width))
    if (Number.isFinite(rawW) && rawW > 0) {
      const clampedW = Math.max(16, Math.min(8192, rawW))
      if (!opts.allowedWidths || opts.allowedWidths.includes(clampedW)) {
        parsed.url.searchParams.set(paramName, String(clampedW))
      }
    }
  }

  if (opts.shape) {
    parsed.url.searchParams.set('shape', opts.shape.kind)
    parsed.url.searchParams.set('fx', String(Math.max(0, Math.min(100, Math.round(opts.shape.fx)))))
    parsed.url.searchParams.set('fy', String(Math.max(0, Math.min(100, Math.round(opts.shape.fy)))))
  }

  if (parsed.isRelative) {
    return parsed.url.pathname + parsed.url.search + parsed.url.hash
  }
  return parsed.url.toString()
}

/**
 * Build a responsive `srcset` attribute string from `widths` (default `[320, 640, 1024, 1600]`).
 * Optionally caps widths at `opts.maxWidth` to avoid upscaling small originals.
 */
export function buildSrcset(
  baseUrl: string,
  widths: readonly number[] = DEFAULT_GALLERY_WIDTHS,
  opts: BuildSrcsetOptions = {},
): string {
  const safeBase = cleanSafeMediaHref(baseUrl)
  if (!safeBase) return ''

  const rawList = Array.isArray(widths) && widths.length > 0 ? widths : DEFAULT_GALLERY_WIDTHS
  const unique = Array.from(
    new Set(
      rawList
        .map((w) => Math.round(Number(w)))
        .filter((w) => Number.isFinite(w) && w >= 16 && w <= 8192),
    ),
  ).sort((a, b) => a - b)

  const maxWidth =
    typeof opts.maxWidth === 'number' && Number.isFinite(opts.maxWidth) && opts.maxWidth > 0
      ? Math.round(opts.maxWidth)
      : null

  let chosen = maxWidth !== null ? unique.filter((w) => w <= maxWidth) : unique
  if (chosen.length === 0 && maxWidth !== null && maxWidth >= 16) {
    chosen = [Math.min(8192, maxWidth)]
  }

  const parts: string[] = []
  for (const w of chosen) {
    const u = mediaVariantUrl(baseUrl, w, {
      shape: opts.shape,
      allowedWidths: opts.allowedWidths,
      paramName: opts.paramName,
    })
    if (u) parts.push(`${u} ${w}w`)
  }
  return parts.join(', ')
}

/**
 * Validate and normalize an R2/media object key, rejecting path traversal and unsafe characters.
 */
export function sanitizeMediaKey(
  rawKey: string | null | undefined,
  requiredPrefix = '',
): string | null {
  if (typeof rawKey !== 'string') return null
  const trimmed = rawKey.trim()
  if (!trimmed || trimmed.length > 512) return null
  if (/[\r\n\\\u0000-\u001f?#]/.test(trimmed)) return null
  if (trimmed.startsWith('/') || trimmed.includes('..')) return null
  const parts = trimmed.split('/')
  if (parts.some((seg) => !seg || seg === '.' || seg === '..')) return null
  if (requiredPrefix && !trimmed.startsWith(requiredPrefix)) return null
  return trimmed
}

function normalizeRoutePrefix(rawPrefix?: string): string {
  const raw = rawPrefix !== undefined ? String(rawPrefix) : '/media/'
  const trimmed = raw.replace(/^\/+|\/+$/g, '')
  return trimmed ? `/${trimmed}/` : '/'
}

/**
 * Compute an HMAC-SHA256 base64url signature for a signed media URL.
 * Canonicalizes `dl` as `'1'` (true) or `'0'` (false) and trims `oid`.
 */
export async function signMediaPayload(
  secret: string,
  params: SignMediaPayloadParams,
): Promise<string> {
  if (!secret || typeof secret !== 'string') {
    throw new Error('Signing secret is required.')
  }
  const cleanKey = sanitizeMediaKey(params.key)
  if (!cleanKey) {
    throw new Error('Invalid media key.')
  }
  const exp = Math.floor(Number(params.exp))
  if (!Number.isFinite(exp) || exp <= 0) {
    throw new Error('Invalid expiration timestamp.')
  }
  const prefix = String(params.prefix || 'ss-media').trim() || 'ss-media'
  const dlFlag = params.dl ? '1' : '0'
  const oid = params.oid ? String(params.oid).trim() : ''
  const msg = `${prefix}:${cleanKey}:${exp}:${dlFlag}:${oid}`

  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    textEncoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const sigBuf = await crypto.subtle.sign('HMAC', cryptoKey, textEncoder.encode(msg))
  return b64urlEncode(new Uint8Array(sigBuf))
}

/** Build a signed, expiring media delivery or download URL. */
export async function buildSignedMediaUrl(
  opts: BuildSignedMediaUrlOptions,
): Promise<{ url: string; key: string; exp: number; sig: string }> {
  const cleanKey = sanitizeMediaKey(opts.key)
  if (!cleanKey) {
    throw new Error('Invalid media key.')
  }
  const nowSec = Math.floor(
    typeof opts.nowSec === 'number' && Number.isFinite(opts.nowSec) ? opts.nowSec : Date.now() / 1000,
  )
  const defaultTtl = opts.dl ? DEFAULT_DOWNLOAD_TTL_SEC : DEFAULT_PREVIEW_TTL_SEC
  const ttlSec = Math.max(
    1,
    Math.floor(typeof opts.ttlSec === 'number' && Number.isFinite(opts.ttlSec) ? opts.ttlSec : defaultTtl),
  )
  const exp = nowSec + ttlSec
  const dl = Boolean(opts.dl)
  const oid = dl && opts.oid ? String(opts.oid).trim() : ''
  const sig = await signMediaPayload(opts.secret, {
    key: cleanKey,
    exp,
    dl,
    oid,
    prefix: opts.prefix,
  })

  const base = opts.baseUrl ? String(opts.baseUrl).trim().replace(/\/+$/, '') : ''
  if (base) {
    const parsedBase = cleanSafeMediaHref(base)
    if (!parsedBase || parsedBase.isRelative) {
      throw new Error('baseUrl must be a valid http(s) origin.')
    }
  }
  const routePrefix = normalizeRoutePrefix(opts.routePrefix)
  const encodedKey = cleanKey.split('/').map((seg) => encodeURIComponent(seg)).join('/')
  const params = new URLSearchParams()
  params.set('e', String(exp))
  params.set('s', sig)
  if (dl) {
    const cleanName = opts.downloadFilename ? String(opts.downloadFilename).trim().slice(0, 120) : ''
    const dlVal =
      !cleanName
        ? '1'
        : cleanName === '0' || cleanName.toLowerCase() === 'false'
          ? `download-${cleanName}`
          : cleanName
    params.set('dl', dlVal)
    if (oid) params.set('oid', oid)
  }
  if (opts.width !== undefined && opts.width !== null && Number.isFinite(Number(opts.width)) && Number(opts.width) > 0) {
    params.set('w', String(Math.round(Number(opts.width))))
  }
  const url = `${base}${routePrefix}${encodedKey}?${params.toString()}`
  return { url, key: cleanKey, exp, sig }
}

/** Verify an incoming signed media URL in constant time, failing closed on expiry, tampering, or traversal. */
export async function verifySignedMediaUrl(
  opts: VerifySignedMediaUrlOptions,
): Promise<VerifySignedMediaResult> {
  if (!opts.secret || typeof opts.secret !== 'string') {
    return { ok: false, reason: 'missing_secret' }
  }
  let parsed: URL
  try {
    parsed = opts.url instanceof URL
      ? opts.url
      : new URL(String(opts.url || ''), DUMMY_ORIGIN)
  } catch {
    return { ok: false, reason: 'invalid_url' }
  }

  let key = opts.key
  if (key === undefined) {
    const normPrefix = normalizeRoutePrefix(opts.routePrefix)
    if (!parsed.pathname.startsWith(normPrefix)) {
      return { ok: false, reason: 'prefix_mismatch' }
    }
    try {
      key = parsed.pathname
        .slice(normPrefix.length)
        .split('/')
        .map((seg) => decodeURIComponent(seg))
        .join('/')
    } catch {
      return { ok: false, reason: 'malformed_key' }
    }
  }

  const cleanKey = sanitizeMediaKey(key, opts.requiredKeyPrefix || '')
  if (!cleanKey) {
    return { ok: false, reason: 'invalid_key' }
  }

  const expRaw = parsed.searchParams.get('e')
  const exp = Math.floor(Number(expRaw || 0))
  const sig = parsed.searchParams.get('s') || ''
  if (!expRaw || !Number.isFinite(exp) || exp <= 0 || !sig) {
    return { ok: false, reason: 'missing_signature' }
  }

  const nowSec = typeof opts.nowSec === 'number' && Number.isFinite(opts.nowSec)
    ? opts.nowSec
    : Date.now() / 1000
  if (exp < nowSec) {
    return { ok: false, reason: 'expired' }
  }

  const dlParam = parsed.searchParams.get('dl')
  const dl = Boolean(dlParam && dlParam !== '0' && dlParam.toLowerCase() !== 'false')
  const oid = (parsed.searchParams.get('oid') || '').trim()
  if (opts.requireOid && dl && !oid) {
    return { ok: false, reason: 'missing_oid' }
  }

  const expected = await signMediaPayload(opts.secret, {
    key: cleanKey,
    exp,
    dl,
    oid: dl ? oid : '',
    prefix: opts.prefix,
  })
  if (!constantTimeEqual(sig, expected)) {
    return { ok: false, reason: 'invalid_signature' }
  }

  return { ok: true, key: cleanKey, exp, dl, oid: dl ? oid : '' }
}
