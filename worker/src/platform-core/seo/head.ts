/**
 * seo/head.ts — Canonical URL, Open Graph, Twitter Card, and JSON-LD head tag builders (MIT).
 * Zero dependencies, ES2020-safe, no DOM globals.
 */

export interface SeoMetaOptions {
  title: string
  description: string
  origin: string
  path: string
  siteName: string
  ogImagePath?: string
  ogImageAlt?: string
  ogType?: 'website' | 'article'
  twitterCard?: 'summary_large_image' | 'summary'
  noindex?: boolean
  colorScheme?: string | null
  themeColorLight?: string
  themeColorDark?: string
  jsonLd?: ReadonlyArray<Record<string, unknown>>
}

export interface SoftwareAppJsonLdOptions {
  name: string
  description: string
  url: string
  applicationCategory?: string
  operatingSystem?: string
  price?: string
  priceCurrency?: string
  publisherName?: string
  publisherUrl?: string
  featureList?: ReadonlyArray<string>
}

export interface FaqJsonLdItem {
  question: string
  answer: string
}

function escapeHtmlAttr(value: string): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

function escapeHtmlText(value: string): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

function stripHtmlTags(value: string): string {
  return String(value || '')
    .replace(/<\/?(?:p|div|br|li|ul|ol|h[1-6]|tr|td|th|section|article|header|footer)\b[^>]*>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function normalizeOrigin(origin: string): string {
  return String(origin || '').trim().replace(/\/+$/, '')
}

/** Build a canonical URL from origin + path, stripping query strings and hash fragments. */
export function canonicalUrl(origin: string, path: string): string {
  const base = normalizeOrigin(origin)
  const raw = String(path || '/').trim()
  const qIdx = raw.indexOf('?')
  const hIdx = raw.indexOf('#')
  const cut = qIdx === -1 ? hIdx : (hIdx === -1 ? qIdx : Math.min(qIdx, hIdx))
  const stripped = cut === -1 ? raw : raw.slice(0, cut)
  if (!stripped || stripped === '/') return base + '/'
  const withLeading = stripped.charAt(0) === '/' ? stripped : '/' + stripped
  const collapsed = withLeading.replace(/\/{2,}/g, '/')
  const normalizedPath = collapsed.length > 1 ? collapsed.replace(/\/+$/, '') : '/'
  return base + normalizedPath
}

function resolveAssetUrl(origin: string, assetPathOrUrl: string): string {
  const raw = String(assetPathOrUrl || '').trim()
  if (/^https?:\/\//i.test(raw)) return raw
  const base = normalizeOrigin(origin)
  const clean = raw.charAt(0) === '/' ? raw : '/' + raw
  return base + clean
}

/** Build a schema.org/SoftwareApplication JSON-LD payload. */
export function buildSoftwareAppJsonLd(opts: SoftwareAppJsonLdOptions): Record<string, unknown> {
  const out: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: String(opts.name),
    description: stripHtmlTags(opts.description),
    url: String(opts.url),
    applicationCategory: opts.applicationCategory || 'BusinessApplication',
    operatingSystem: opts.operatingSystem || 'Web',
    offers: {
      '@type': 'Offer',
      price: opts.price !== undefined ? String(opts.price) : '0',
      priceCurrency: opts.priceCurrency || 'USD',
    },
  }
  if (opts.publisherName || opts.publisherUrl) {
    const publisher: Record<string, unknown> = { '@type': 'Organization' }
    if (opts.publisherName) publisher.name = String(opts.publisherName)
    if (opts.publisherUrl) publisher.url = String(opts.publisherUrl)
    out.publisher = publisher
  }
  if (opts.featureList && opts.featureList.length > 0) {
    out.featureList = opts.featureList.map((f) => String(f))
  }
  return out
}

/** Build a schema.org/FAQPage JSON-LD payload (strips inline HTML tags from answers). */
export function buildFaqPageJsonLd(items: ReadonlyArray<FaqJsonLdItem>): Record<string, unknown> {
  const mainEntity: Array<Record<string, unknown>> = []
  for (let i = 0; i < items.length; i++) {
    const item = items[i]
    if (!item) continue
    const q = stripHtmlTags(item.question)
    const a = stripHtmlTags(item.answer)
    if (!q || !a) continue
    mainEntity.push({
      '@type': 'Question',
      name: q,
      acceptedAnswer: {
        '@type': 'Answer',
        text: a,
      },
    })
  }
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity,
  }
}

/** Render title, description, canonical link, Open Graph, Twitter Card, and JSON-LD head tags. */
export function renderSeoHeadTags(opts: SeoMetaOptions): string {
  const url = canonicalUrl(opts.origin, opts.path)
  const imageUrl = resolveAssetUrl(opts.origin, opts.ogImagePath || '/og-card.png')
  const imageAlt = opts.ogImageAlt || (opts.title + ' — ' + opts.siteName)
  const ogType = opts.ogType || 'website'
  const twitterCard = opts.twitterCard || 'summary_large_image'
  const cleanDesc = stripHtmlTags(opts.description)

  const lines: string[] = [
    `<title>${escapeHtmlText(opts.title)}</title>`,
    `<meta name="description" content="${escapeHtmlAttr(cleanDesc)}">`,
    `<link rel="canonical" href="${escapeHtmlAttr(url)}">`,
    `<meta name="robots" content="${opts.noindex ? 'noindex,nofollow' : 'index,follow'}">`,
  ]

  if (opts.colorScheme !== null) {
    lines.push(`<meta name="color-scheme" content="${escapeHtmlAttr(opts.colorScheme || 'light dark')}">`)
  }

  if (opts.themeColorLight) {
    lines.push(`<meta name="theme-color" media="(prefers-color-scheme: light)" content="${escapeHtmlAttr(opts.themeColorLight)}">`)
  }
  if (opts.themeColorDark) {
    lines.push(`<meta name="theme-color" media="(prefers-color-scheme: dark)" content="${escapeHtmlAttr(opts.themeColorDark)}">`)
  }

  lines.push(
    `<meta property="og:type" content="${escapeHtmlAttr(ogType)}">`,
    `<meta property="og:site_name" content="${escapeHtmlAttr(opts.siteName)}">`,
    `<meta property="og:title" content="${escapeHtmlAttr(opts.title)}">`,
    `<meta property="og:description" content="${escapeHtmlAttr(cleanDesc)}">`,
    `<meta property="og:url" content="${escapeHtmlAttr(url)}">`,
    `<meta property="og:image" content="${escapeHtmlAttr(imageUrl)}">`,
    `<meta property="og:image:type" content="image/png">`,
    `<meta property="og:image:width" content="1200">`,
    `<meta property="og:image:height" content="630">`,
    `<meta property="og:image:alt" content="${escapeHtmlAttr(imageAlt)}">`,
    `<meta name="twitter:card" content="${escapeHtmlAttr(twitterCard)}">`,
    `<meta name="twitter:title" content="${escapeHtmlAttr(opts.title)}">`,
    `<meta name="twitter:description" content="${escapeHtmlAttr(cleanDesc)}">`,
    `<meta name="twitter:image" content="${escapeHtmlAttr(imageUrl)}">`,
    `<meta name="twitter:image:alt" content="${escapeHtmlAttr(imageAlt)}">`,
  )

  if (opts.jsonLd && opts.jsonLd.length > 0) {
    for (let i = 0; i < opts.jsonLd.length; i++) {
      const ld = opts.jsonLd[i]
      if (!ld) continue
      const safeJson = JSON.stringify(ld).replace(/</g, '\\u003c')
      lines.push(`<script type="application/ld+json">${safeJson}</script>`)
    }
  }

  return lines.join('\n')
}
