/**
 * integrations/oembed.ts — Zero-dependency oEmbed 1.0 JSON provider & discovery helpers (MIT).
 * ES2020-safe, no DOM globals. Lets WordPress, Notion, Ghost, Medium, and Webflow turn a bare
 * URL into a live responsive iframe embed with zero plugin installation.
 */

export interface OEmbedPayload {
  version: '1.0'
  type: 'rich'
  title: string
  provider_name: string
  provider_url: string
  width: number
  height: number
  html: string
  author_name?: string
  thumbnail_url?: string
  thumbnail_width?: number
  thumbnail_height?: number
  cache_age?: number
}

export interface OEmbedResolution {
  title: string
  embedUrl: string
  width?: number
  height?: number
  providerName?: string
  providerUrl?: string
  authorName?: string
  thumbnailUrl?: string
  thumbnailWidth?: number
  thumbnailHeight?: number
  cacheAge?: number
}

export interface OEmbedHandlerOptions {
  allowedOrigins: ReadonlyArray<string>
  providerName: string
  providerUrl: string
  resolve: (targetUrl: URL) => Promise<OEmbedResolution | null> | OEmbedResolution | null
}

function escapeAttr(value: string): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

function clampDim(raw: string | null, fallback: number, min: number, max: number): number {
  if (!raw) return fallback
  const n = Math.floor(Number(raw))
  if (!Number.isFinite(n) || n <= 0) return fallback
  return Math.max(min, Math.min(max, n))
}

function jsonWithCors(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': status === 200 ? 'public, max-age=300' : 'no-store',
    },
  })
}

function normalizeOrigin(raw: string): string {
  return String(raw || '').trim().replace(/\/+$/, '').toLowerCase()
}

function safeHttpsOrHttp(raw: string): URL | null {
  try {
    const parsed = new URL(String(raw || '').trim())
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null
    return parsed
  } catch {
    return null
  }
}

/** Build an oEmbed discovery `<link>` tag for HTML `<head>`. */
export function renderOEmbedDiscoveryLink(origin: string, pageUrl: string, title: string): string {
  const base = String(origin || '').trim().replace(/\/+$/, '')
  const href = `${base}/api/oembed?url=${encodeURIComponent(pageUrl)}&format=json`
  return `<link rel="alternate" type="application/json+oembed" href="${escapeAttr(href)}" title="${escapeAttr(title)}">`
}

/** Build a safe oEmbed 1.0 `rich` payload with a sandboxed lazy iframe. */
export function buildOEmbedRichPayload(
  res: OEmbedResolution,
  opts: { providerName: string; providerUrl: string; maxWidth?: number; maxHeight?: number },
): OEmbedPayload {
  const maxW = opts.maxWidth ?? 1920
  const maxH = opts.maxHeight ?? 1400
  const width = Math.max(240, Math.min(maxW, Math.round(res.width ?? 640)))
  const height = Math.max(160, Math.min(maxH, Math.round(res.height ?? 520)))
  const title = String(res.title || res.providerName || opts.providerName).slice(0, 200)
  const embedSafe = escapeAttr(res.embedUrl)
  const html =
    `<iframe src="${embedSafe}" width="${width}" height="${height}" title="${escapeAttr(title)}" ` +
    `loading="lazy" referrerpolicy="strict-origin-when-cross-origin" ` +
    `style="border:0;width:100%;max-width:${width}px;height:${height}px;border-radius:12px;overflow:hidden;" ` +
    `allow="payment; clipboard-write" allowfullscreen></iframe>`

  const payload: OEmbedPayload = {
    version: '1.0',
    type: 'rich',
    title,
    provider_name: res.providerName || opts.providerName,
    provider_url: res.providerUrl || opts.providerUrl,
    width,
    height,
    html,
    cache_age: res.cacheAge ?? 3600,
  }
  if (res.authorName) payload.author_name = String(res.authorName).slice(0, 120)
  if (res.thumbnailUrl) {
    payload.thumbnail_url = String(res.thumbnailUrl)
    payload.thumbnail_width = res.thumbnailWidth ?? 1200
    payload.thumbnail_height = res.thumbnailHeight ?? 630
  }
  return payload
}

/**
 * Handle `GET /api/oembed?url=...&maxwidth=...&maxheight=...&format=json`.
 * Rejects disallowed origins (400), XML format (501), and unresolved targets (404).
 */
export async function handleOEmbedRequest(request: Request, opts: OEmbedHandlerOptions): Promise<Response> {
  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
      },
    })
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return jsonWithCors({ error: 'Method not allowed' }, 405)
  }

  const reqUrl = new URL(request.url)
  const format = String(reqUrl.searchParams.get('format') || 'json').toLowerCase()
  if (format !== 'json') {
    return jsonWithCors({ error: 'Only format=json is supported' }, 501)
  }

  const rawTarget = reqUrl.searchParams.get('url')
  if (!rawTarget) {
    return jsonWithCors({ error: 'Missing required url query parameter' }, 400)
  }

  const target = safeHttpsOrHttp(rawTarget)
  if (!target) {
    return jsonWithCors({ error: 'Invalid url parameter' }, 400)
  }

  const allowed = opts.allowedOrigins.map(normalizeOrigin)
  if (!allowed.includes(normalizeOrigin(target.origin))) {
    return jsonWithCors({ error: 'Origin not allowed for oEmbed' }, 400)
  }

  const maxWidth = clampDim(reqUrl.searchParams.get('maxwidth'), 1920, 240, 1920)
  const maxHeight = clampDim(reqUrl.searchParams.get('maxheight'), 1400, 160, 1400)

  const resolved = await opts.resolve(target)
  if (!resolved) {
    return jsonWithCors({ error: 'Resource not found' }, 404)
  }

  const safeEmbed = safeHttpsOrHttp(resolved.embedUrl)
  if (!safeEmbed || !allowed.includes(normalizeOrigin(safeEmbed.origin))) {
    return jsonWithCors({ error: 'Resolved embed URL origin is not allowed' }, 500)
  }

  const payload = buildOEmbedRichPayload(
    { ...resolved, embedUrl: safeEmbed.toString() },
    {
      providerName: opts.providerName,
      providerUrl: opts.providerUrl,
      maxWidth,
      maxHeight,
    },
  )

  return jsonWithCors(payload as unknown as Record<string, unknown>, 200)
}
