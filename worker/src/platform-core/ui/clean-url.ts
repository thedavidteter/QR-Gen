/**
 * ui/clean-url.ts — Canonical clean-URL redirect helper (MIT).
 * Zero runtime dependencies, strict ES2020-safe, no DOM globals.
 */

export interface CleanUrlOptions {
  stripDcHtml?: boolean
  preserveEmbed?: boolean
  aliases?: Readonly<Record<string, string>>
}

const SKIP_PREFIXES: readonly string[] = [
  '/api/',
  '/v1/',
  '/_platform/',
  '/vendor/',
  '/assets/',
  '/embed/',
  '/well-known/',
  '/.well-known/',
]

const URL_RE = /^(https?:\/\/[^/?#\s]+)([^?#]*)(\?[^#]*)?(#.*)?$/i
const EMBED_QUERY_RE = /(?:^|&)embed=/

/**
 * Compute a canonical clean-URL redirect target for an incoming HTTP URL,
 * or return `null` when the URL is already canonical, skipped, or malformed.
 */
export function canonicalCleanUrlRedirect(
  rawUrl: string,
  options?: CleanUrlOptions,
): string | null {
  if (typeof rawUrl !== 'string' || !rawUrl) return null
  if (/[\r\n\\\u0000-\u001f]/.test(rawUrl)) return null

  const match = URL_RE.exec(rawUrl)
  if (!match) return null

  const origin = match[1]
  if (!origin || origin.indexOf('@') !== -1) return null

  const pathname = match[2] || '/'
  if (pathname.charAt(0) !== '/') return null

  const search = match[3] || ''
  const hash = match[4] || ''

  for (let i = 0; i < SKIP_PREFIXES.length; i++) {
    if (pathname.startsWith(SKIP_PREFIXES[i])) return null
  }

  const preserveEmbed = options?.preserveEmbed !== false
  if (preserveEmbed && search.length > 1) {
    if (EMBED_QUERY_RE.test(search.slice(1))) return null
  }

  if (options?.aliases && Object.prototype.hasOwnProperty.call(options.aliases, pathname)) {
    const rawTarget = options.aliases[pathname]
    if (typeof rawTarget === 'string' && rawTarget.startsWith('/') && !rawTarget.startsWith('//')) {
      const targetQueryIdx = rawTarget.indexOf('?')
      const targetPath = targetQueryIdx === -1 ? rawTarget : rawTarget.slice(0, targetQueryIdx)
      if (targetPath === pathname && targetQueryIdx === -1) return null
      if (targetQueryIdx !== -1 && search.length > 1) {
        return `${origin}${rawTarget}&${search.slice(1)}${hash}`
      }
      return `${origin}${rawTarget}${search}${hash}`
    }
    return null
  }

  let newPath = pathname

  if (pathname === '/index.html') {
    newPath = '/'
  } else if (pathname.endsWith('/index.html')) {
    newPath = pathname.slice(0, -'index.html'.length)
  } else if (pathname.endsWith('.dc.html')) {
    if (options?.stripDcHtml !== true) return null
    const stripped = pathname.slice(0, -'.dc.html'.length)
    if (stripped.length > 0 && !stripped.endsWith('/')) {
      newPath = stripped
    }
  } else if (pathname.endsWith('.html')) {
    const stripped = pathname.slice(0, -'.html'.length)
    if (stripped.length > 0 && !stripped.endsWith('/')) {
      newPath = stripped
    }
  }

  if (newPath === pathname) return null
  return `${origin}${newPath}${search}${hash}`
}
