/**
 * seo/robots-sitemap.ts — Zero-dependency robots.txt and sitemap.xml generators (MIT).
 * Compatible with ES2020 + Cloudflare Workers (no DOM globals, no Node built-ins).
 */

export interface SitemapUrl {
  path: string
  lastmod?: string
  changefreq?: 'always' | 'hourly' | 'daily' | 'weekly' | 'monthly' | 'yearly' | 'never'
  priority?: number
}

export interface RobotsOptions {
  origin: string
  allow?: ReadonlyArray<string>
  disallow?: ReadonlyArray<string>
  sitemaps?: ReadonlyArray<string>
}

const DEFAULT_DISALLOW: ReadonlyArray<string> = ['/api/', '/_platform/', '/auth/', '/signin/']

function normalizeOrigin(origin: string): string {
  const raw = String(origin || '').trim()
  return raw.replace(/\/+$/, '')
}

function normalizePath(path: string): string {
  const trimmed = String(path || '/').trim()
  const qIdx = trimmed.indexOf('?')
  const hIdx = trimmed.indexOf('#')
  const cut = qIdx === -1 ? hIdx : (hIdx === -1 ? qIdx : Math.min(qIdx, hIdx))
  const clean = cut === -1 ? trimmed : trimmed.slice(0, cut)
  if (!clean || clean === '/') return '/'
  const withSlash = clean.charAt(0) === '/' ? clean : '/' + clean
  const collapsed = withSlash.replace(/\/{2,}/g, '/')
  return collapsed.length > 1 ? collapsed.replace(/\/+$/, '') : '/'
}

function resolveAbsoluteUrl(origin: string, pathOrUrl: string): string {
  const base = normalizeOrigin(origin)
  const raw = String(pathOrUrl || '').trim()
  if (/^https?:\/\//i.test(raw)) {
    const qIdx = raw.indexOf('?')
    const hIdx = raw.indexOf('#')
    const cut = qIdx === -1 ? hIdx : (hIdx === -1 ? qIdx : Math.min(qIdx, hIdx))
    return cut === -1 ? raw : raw.slice(0, cut)
  }
  const p = normalizePath(raw)
  return base ? base + p : p
}

function escapeXml(value: string): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

/** Generate a standard robots.txt with Allow, Disallow, and Sitemap directives. */
export function renderRobotsTxt(opts: RobotsOptions): string {
  const origin = normalizeOrigin(opts.origin)
  const allow = opts.allow && opts.allow.length > 0 ? opts.allow : ['/']
  const disallow = opts.disallow !== undefined ? opts.disallow : DEFAULT_DISALLOW
  const sitemaps = opts.sitemaps !== undefined
    ? opts.sitemaps
    : [origin ? origin + '/sitemap.xml' : '/sitemap.xml']

  const lines: string[] = ['User-agent: *']
  for (let i = 0; i < allow.length; i++) {
    const entry = String(allow[i] || '').trim()
    if (entry) lines.push('Allow: ' + entry)
  }
  for (let i = 0; i < disallow.length; i++) {
    const entry = String(disallow[i] || '').trim()
    if (entry) lines.push('Disallow: ' + entry)
  }
  for (let i = 0; i < sitemaps.length; i++) {
    const sm = String(sitemaps[i] || '').trim()
    if (!sm) continue
    const loc = /^https?:\/\//i.test(sm) ? sm : (origin ? origin + (sm.charAt(0) === '/' ? sm : '/' + sm) : sm)
    lines.push('Sitemap: ' + loc)
  }
  return lines.join('\n') + '\n'
}

/** Generate a valid UTF-8 XML sitemap (sitemaps.org 0.9) deduplicated by canonical URL. */
export function renderSitemapXml(origin: string, urls: ReadonlyArray<SitemapUrl | string>): string {
  const seen = new Set<string>()
  const entries: string[] = []

  for (let i = 0; i < urls.length; i++) {
    const item = urls[i]
    const spec: SitemapUrl = typeof item === 'string' ? { path: item } : item
    if (!spec || !spec.path) continue
    const loc = resolveAbsoluteUrl(origin, spec.path)
    if (!loc || seen.has(loc)) continue
    seen.add(loc)

    const parts: string[] = ['  <url>', '    <loc>' + escapeXml(loc) + '</loc>']
    if (spec.lastmod) {
      parts.push('    <lastmod>' + escapeXml(String(spec.lastmod).trim()) + '</lastmod>')
    }
    if (spec.changefreq) {
      parts.push('    <changefreq>' + escapeXml(spec.changefreq) + '</changefreq>')
    }
    if (typeof spec.priority === 'number' && !Number.isNaN(spec.priority)) {
      const clamped = Math.max(0, Math.min(1, spec.priority))
      parts.push('    <priority>' + clamped.toFixed(1) + '</priority>')
    }
    parts.push('  </url>')
    entries.push(parts.join('\n'))
  }

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    entries.join('\n'),
    '</urlset>',
    '',
  ].join('\n')
}

/** Return an HTTP 200 text/XML response with X-Content-Type-Options: nosniff and Cache-Control. */
export function textResponse(
  body: string,
  contentType = 'text/plain; charset=utf-8',
  cacheSeconds = 3600,
): Response {
  const ttl = typeof cacheSeconds === 'number' && cacheSeconds > 0 ? Math.floor(cacheSeconds) : 0
  return new Response(body, {
    status: 200,
    headers: {
      'Content-Type': contentType,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': ttl > 0 ? 'public, max-age=' + String(ttl) : 'no-store',
    },
  })
}
