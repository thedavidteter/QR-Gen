/**
 * ui/error-page.ts — Brand-isolated, content-negotiated error page helper (MIT).
 * Zero runtime dependencies, ES2020-safe, no DOM globals, strict XSS escaping.
 *
 * Supports 401, 403, 404, 410, 500, and 503 with:
 * - Self-contained HTML5 + light/dark CSS (zero external CDN/font blocking)
 * - Automatic JSON vs HTML negotiation via `wantsHtmlError(request)`
 * - Strict brand isolation (never hardcodes any parent brand, handle, or email)
 * - Safe href sanitization and `noindex,nofollow` headers
 */

export type ErrorPageStatus = 401 | 403 | 404 | 410 | 500 | 503

export interface ErrorPageLink {
  label: string
  href: string
  primary?: boolean
}

export interface ErrorRequestLike {
  readonly url: string
  readonly headers: { get(name: string): string | null }
}

export interface ErrorPageOptions {
  status: ErrorPageStatus
  brandName: string
  title: string
  message: string
  kicker?: string
  errorCode?: string
  accentLight?: string
  accentDark?: string
  iconSvg?: string
  links?: readonly ErrorPageLink[]
  supportEmail?: string
  footerText?: string
}

const DEFAULT_COPY: Readonly<Record<ErrorPageStatus, { kicker: string; code: string }>> = {
  401: { kicker: 'Sign-in required', code: 'unauthorized' },
  403: { kicker: 'Access restricted', code: 'forbidden' },
  404: { kicker: 'Page not found', code: 'not_found' },
  410: { kicker: 'Link expired', code: 'gone' },
  500: { kicker: 'Something went wrong', code: 'internal_error' },
  503: { kicker: 'Temporarily unavailable', code: 'service_unavailable' },
}

const NON_HTML_PREFIXES = ['/api/', '/v1/', '/_platform/', '/.well-known/'] as const
const NON_HTML_EXT_RE = /\.(?:json|xml|txt|js|mjs|css|map|svg|png|jpe?g|webp|gif|ico|woff2?|pdf|zip|rss|webmanifest)$/i

function escapeHtml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function sanitizeHex(raw: string | undefined, fallback: string): string {
  const s = String(raw ?? '').trim()
  return /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(s) ? s : fallback
}

/** Allow only single-slash relative paths or http/https URLs (ES2020, no DOM globals). */
function sanitizeErrorHref(raw: string | undefined): string | null {
  if (!raw) return null
  const trimmed = String(raw).trim()
  if (!trimmed || /[\r\n\\\u0000-\u001f]/.test(trimmed)) return null
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed
  }
  const match = /^https?:\/\/([^/?#\s]+)(?:[/?#][^\s]*)?$/i.exec(trimmed)
  if (!match) return null
  const host = match[1]
  if (!host || host.includes('@')) return null
  return trimmed
}

function sanitizeIconSvg(raw: string | undefined): string {
  const trimmed = String(raw ?? '').trim()
  if (!trimmed.startsWith('<svg') || !trimmed.endsWith('</svg>')) return ''
  if (/<script\b|\bon[a-z]+\s*=|javascript:/i.test(trimmed)) return ''
  return trimmed
}

/** Extract pathname without relying on the DOM `URL` global (ES2020-safe). */
function extractPathname(rawUrl: string): string | null {
  const trimmed = String(rawUrl ?? '').trim()
  if (!trimmed || /[\r\n\u0000-\u001f]/.test(trimmed)) return null
  let rest = trimmed
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(rest)) {
    const schemeEnd = rest.indexOf('://')
    const afterScheme = rest.slice(schemeEnd + 3)
    if (!afterScheme) return null
    const slashIdx = afterScheme.indexOf('/')
    const qIdx = afterScheme.indexOf('?')
    const hIdx = afterScheme.indexOf('#')
    let authEnd = afterScheme.length
    if (slashIdx !== -1 && slashIdx < authEnd) authEnd = slashIdx
    if (qIdx !== -1 && qIdx < authEnd) authEnd = qIdx
    if (hIdx !== -1 && hIdx < authEnd) authEnd = hIdx
    const authority = afterScheme.slice(0, authEnd)
    if (!authority) return null
    rest = slashIdx !== -1 && slashIdx === authEnd ? afterScheme.slice(slashIdx) : '/'
  } else if (!rest.startsWith('/')) {
    return null
  }
  const qIdx = rest.indexOf('?')
  const hIdx = rest.indexOf('#')
  let pathEnd = rest.length
  if (qIdx !== -1 && qIdx < pathEnd) pathEnd = qIdx
  if (hIdx !== -1 && hIdx < pathEnd) pathEnd = hIdx
  return rest.slice(0, pathEnd) || '/'
}

/**
 * Determine whether an HTTP error response should render branded HTML instead of JSON.
 * API prefixes, discovery endpoints, and asset extensions always receive JSON.
 */
export function wantsHtmlError(request: ErrorRequestLike): boolean {
  const pathname = extractPathname(request.url)
  if (pathname === null) return false
  const lower = pathname.toLowerCase()
  for (const prefix of NON_HTML_PREFIXES) {
    if (lower.startsWith(prefix)) return false
  }
  if (NON_HTML_EXT_RE.test(lower)) return false
  const accept = String(request.headers.get('Accept') || '').toLowerCase()
  return accept.includes('text/html')
}

/** Render a self-contained, light/dark, brand-isolated HTML5 error page. */
export function renderErrorPageHtml(opts: ErrorPageOptions): string {
  const defaults = DEFAULT_COPY[opts.status] || DEFAULT_COPY[500]
  const kicker = opts.kicker || defaults.kicker
  const accentLight = sanitizeHex(opts.accentLight, '#1F5F5B')
  const accentDark = sanitizeHex(opts.accentDark, '#5EC2BB')
  const safeIcon = sanitizeIconSvg(opts.iconSvg)
  const iconHtml = safeIcon ? `<span class="ss-err-icon" aria-hidden="true">${safeIcon}</span>` : ''

  const linksHtml = (opts.links || [])
    .map((link) => {
      const href = sanitizeErrorHref(link.href)
      if (!href) return ''
      const cls = link.primary ? 'ss-err-btn primary' : 'ss-err-btn'
      return `<a class="${cls}" href="${escapeHtml(href)}">${escapeHtml(link.label)}</a>`
    })
    .filter(Boolean)
    .join('')

  const linksWrap = linksHtml ? `<nav class="ss-err-links" aria-label="Recovery links">${linksHtml}</nav>` : ''

  const emailRaw = String(opts.supportEmail ?? '').trim()
  const emailSafe = /^[^@\s<>"']+@[^@\s<>"']+\.[^@\s<>"']+$/.test(emailRaw) ? emailRaw : ''
  const emailHtml = emailSafe
    ? `<a href="mailto:${escapeHtml(emailSafe)}">${escapeHtml(emailSafe)}</a>`
    : ''
  const footerTextHtml = opts.footerText ? escapeHtml(opts.footerText) : ''
  const footerParts = [emailHtml, footerTextHtml].filter(Boolean).join(' &middot; ')
  const footerHtml = footerParts ? `<footer class="ss-err-foot">${footerParts}</footer>` : ''

  return (
    `<!doctype html>\n` +
    `<html lang="en">\n` +
    `<head>\n` +
    `<meta charset="utf-8">\n` +
    `<meta name="viewport" content="width=device-width,initial-scale=1">\n` +
    `<meta name="color-scheme" content="light dark">\n` +
    `<meta name="robots" content="noindex,nofollow">\n` +
    `<title>${escapeHtml(opts.title)} — ${escapeHtml(opts.brandName)}</title>\n` +
    `<style>\n` +
    `:root{color-scheme:light dark;--bg:#f8f6f1;--card:#ffffff;--ink:#17150f;--dim:#57534a;--rule:rgba(23,21,15,.16);--accent:${accentLight};--accent-ink:#ffffff}\n` +
    `@media(prefers-color-scheme:dark){:root{--bg:#12110e;--card:#1b1915;--ink:#f4eee0;--dim:#b8b09c;--rule:rgba(244,238,224,.18);--accent:${accentDark};--accent-ink:#10110e}}\n` +
    `*{box-sizing:border-box}\n` +
    `html,body{margin:0;padding:0;min-height:100vh}\n` +
    `body{display:flex;flex-direction:column;background:var(--bg);color:var(--ink);font:16px/1.6 system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;-webkit-font-smoothing:antialiased}\n` +
    `a:focus-visible{outline:2.5px solid var(--accent);outline-offset:3px}\n` +
    `.ss-err-main{flex:1;display:flex;flex-direction:column;justify-content:center;align-items:flex-start;width:100%;max-width:680px;margin:0 auto;padding:48px clamp(20px,6vw,48px)}\n` +
    `.ss-err-brand{display:inline-flex;align-items:center;gap:10px;font-weight:700;font-size:15px;letter-spacing:.01em;margin-bottom:34px;color:var(--ink)}\n` +
    `.ss-err-icon svg{display:block;width:28px;height:28px}\n` +
    `.ss-err-code{font-size:clamp(60px,16vw,120px);font-weight:800;line-height:.9;letter-spacing:-.04em;color:var(--accent);font-variant-numeric:tabular-nums}\n` +
    `.ss-err-kicker{font-size:12px;font-weight:700;letter-spacing:.16em;text-transform:uppercase;color:var(--dim);margin:20px 0 8px}\n` +
    `h1{font-size:clamp(24px,5vw,34px);line-height:1.12;letter-spacing:-.02em;margin:0 0 12px;text-wrap:balance}\n` +
    `.ss-err-msg{margin:0 0 28px;max-width:50ch;color:var(--dim);font-size:15.5px;line-height:1.6;text-wrap:pretty}\n` +
    `.ss-err-links{display:flex;flex-wrap:wrap;gap:10px}\n` +
    `.ss-err-btn{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:0 18px;border-radius:10px;border:1px solid var(--rule);background:var(--card);color:var(--ink);text-decoration:none;font-weight:600;font-size:14px}\n` +
    `.ss-err-btn:hover{border-color:var(--accent);color:var(--accent)}\n` +
    `.ss-err-btn.primary{background:var(--accent);border-color:var(--accent);color:var(--accent-ink)}\n` +
    `.ss-err-btn.primary:hover{opacity:.9;color:var(--accent-ink)}\n` +
    `.ss-err-foot{border-top:1px solid var(--rule);padding:16px clamp(20px,6vw,48px);font-size:13px;color:var(--dim)}\n` +
    `.ss-err-foot a{color:var(--accent);text-decoration:none;font-weight:600}\n` +
    `</style>\n` +
    `</head>\n` +
    `<body>\n` +
    `<main class="ss-err-main">\n` +
    `<div class="ss-err-brand">${iconHtml}<span>${escapeHtml(opts.brandName)}</span></div>\n` +
    `<div class="ss-err-code">${escapeHtml(String(opts.status))}</div>\n` +
    `<div class="ss-err-kicker">${escapeHtml(kicker)}</div>\n` +
    `<h1>${escapeHtml(opts.title)}</h1>\n` +
    `<p class="ss-err-msg">${escapeHtml(opts.message)}</p>\n` +
    `${linksWrap}\n` +
    `</main>\n` +
    `${footerHtml}\n` +
    `</body>\n` +
    `</html>`
  )
}

/** Build a content-negotiated HTTP error Response (branded HTML for browsers, JSON otherwise). */
export function errorPageResponse(request: ErrorRequestLike, opts: ErrorPageOptions): Response {
  const defaults = DEFAULT_COPY[opts.status] || DEFAULT_COPY[500]
  if (wantsHtmlError(request)) {
    return new Response(renderErrorPageHtml(opts), {
      status: opts.status,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'X-Robots-Tag': 'noindex, nofollow',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'strict-origin-when-cross-origin',
        'Cache-Control': 'no-store',
      },
    })
  }
  return new Response(
    JSON.stringify({
      ok: false,
      error: opts.errorCode || defaults.code,
      message: opts.title,
      status: opts.status,
    }),
    {
      status: opts.status,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store',
      },
    },
  )
}
