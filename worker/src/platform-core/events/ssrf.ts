/**
 * ssrf.ts — Outbound webhook SSRF protection, delivery-time DoH resolution, and retry policy (MIT).
 * Zero dependencies; pure Web APIs.
 */

export const RETRY_DELAYS_SECONDS: readonly number[] = [60, 240, 600] // 4 total attempts: 0m, +1m, +5m, +15m
export const MAX_WEBHOOK_ATTEMPTS = RETRY_DELAYS_SECONDS.length + 1
export const DEFAULT_DOH_ENDPOINT = 'https://cloudflare-dns.com/dns-query'

function parseIpv4Octets(ip: string): number[] | null {
  const parts = ip.split('.')
  if (parts.length !== 4) return null
  const out: number[] = []
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null
    const n = Number(p)
    if (n < 0 || n > 255) return null
    out.push(n)
  }
  return out
}

function expandIpv6(raw: string): number[] | null {
  let addr = raw.toLowerCase().trim()
  if (addr.startsWith('[') && addr.endsWith(']')) addr = addr.slice(1, -1)
  const zoneIdx = addr.indexOf('%')
  if (zoneIdx >= 0) addr = addr.slice(0, zoneIdx)
  if (!addr.includes(':')) return null

  // Handle dotted IPv4 tail (e.g. ::ffff:127.0.0.1)
  const lastColon = addr.lastIndexOf(':')
  const tail = addr.slice(lastColon + 1)
  if (tail.includes('.')) {
    const v4 = parseIpv4Octets(tail)
    if (!v4) return null
    const hi = ((v4[0] << 8) | v4[1]).toString(16)
    const lo = ((v4[2] << 8) | v4[3]).toString(16)
    addr = addr.slice(0, lastColon + 1) + hi + ':' + lo
  }

  const dbl = addr.split('::')
  if (dbl.length > 2) return null
  const left = dbl[0] ? dbl[0].split(':') : []
  const right = dbl.length === 2 && dbl[1] ? dbl[1].split(':') : []
  const missing = 8 - (left.length + right.length)
  if (dbl.length === 1 && missing !== 0) return null
  if (dbl.length === 2 && missing < 0) return null
  const groups = dbl.length === 2 ? [...left, ...Array(missing).fill('0'), ...right] : left
  if (groups.length !== 8) return null
  const words: number[] = []
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null
    words.push(parseInt(g, 16))
  }
  return words
}

export function isBlockedIpv4(octets: readonly number[]): boolean {
  const [a, b] = octets
  if (a === 0) return true                          // 0.0.0.0/8 unspecified
  if (a === 10) return true                         // 10.0.0.0/8 RFC1918
  if (a === 100 && b >= 64 && b <= 127) return true // 100.64.0.0/10 CGNAT
  if (a === 127) return true                        // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true           // 169.254.0.0/16 link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true  // 172.16.0.0/12 RFC1918
  if (a === 192 && b === 0 && octets[2] === 0) return true // 192.0.0.0/24 IETF protocol
  if (a === 192 && b === 168) return true           // 192.168.0.0/16 RFC1918
  if (a === 198 && (b === 18 || b === 19)) return true // 198.18.0.0/15 benchmarking
  if (a >= 224) return true                         // multicast + reserved
  return false
}

export function isBlockedIp(rawIp: string): boolean {
  const ip = String(rawIp || '').trim().toLowerCase()
  if (!ip) return true
  const v4 = parseIpv4Octets(ip)
  if (v4) return isBlockedIpv4(v4)
  const v6 = expandIpv6(ip)
  if (!v6) return false

  // :: (unspecified) and ::1 (loopback)
  const isZeroPrefix = v6[0] === 0 && v6[1] === 0 && v6[2] === 0 && v6[3] === 0 && v6[4] === 0
  if (isZeroPrefix && v6[5] === 0 && v6[6] === 0 && (v6[7] === 0 || v6[7] === 1)) return true

  // ::ffff:0:0/96 IPv4-mapped IPv6
  if (isZeroPrefix && v6[5] === 0xffff) {
    return isBlockedIpv4([(v6[6] >> 8) & 0xff, v6[6] & 0xff, (v6[7] >> 8) & 0xff, v6[7] & 0xff])
  }

  // fc00::/7 (ULA)
  if ((v6[0] & 0xfe00) === 0xfc00) return true
  // fe80::/10 (link-local)
  if ((v6[0] & 0xffc0) === 0xfe80) return true
  // ff00::/8 (multicast)
  if ((v6[0] & 0xff00) === 0xff00) return true
  // 64:ff9b::/96 NAT64 well-known prefix embedding IPv4
  if (v6[0] === 0x0064 && v6[1] === 0xff9b && v6[2] === 0 && v6[3] === 0 && v6[4] === 0 && v6[5] === 0) {
    return isBlockedIpv4([(v6[6] >> 8) & 0xff, v6[6] & 0xff, (v6[7] >> 8) & 0xff, v6[7] & 0xff])
  }
  return false
}

/** Detect obfuscated numeric IPv4 literals (decimal, hex, octal, short dotted forms). */
function looksLikeNumericIpv4(host: string): boolean {
  if (/^\d+$/.test(host)) return true
  if (/^0x[0-9a-f]+$/i.test(host)) return true
  const parts = host.split('.')
  if (parts.length >= 2 && parts.length <= 4 && parts.every((p) => /^(0x[0-9a-f]+|0[0-7]*|\d+)$/i.test(p))) {
    return true
  }
  return false
}

export function isBlockedHostname(rawHost: string): boolean {
  let host = String(rawHost || '').trim().toLowerCase().replace(/\.+$/, '')
  if (!host) return true
  if (host.startsWith('[') && host.endsWith(']')) {
    const inner = host.slice(1, -1)
    // Bracketed IPv6 literal: fail closed unless it parses and is demonstrably public.
    const expanded = expandIpv6(inner)
    if (!expanded) return true
    return isBlockedIp(inner)
  }
  if (
    host === 'localhost'
    || host.endsWith('.localhost')
    || host.endsWith('.local')
    || host.endsWith('.internal')
    || host.endsWith('.arpa')
    || host === 'metadata.google.internal'
    || host === 'metadata'
  ) {
    return true
  }
  if (parseIpv4Octets(host)) return isBlockedIp(host)
  if (looksLikeNumericIpv4(host)) return true
  if (host.includes(':')) return isBlockedIp(host)
  return false
}

export function validateWebhookUrl(
  rawUrl: string,
  opts: { allowHttp?: boolean; allowPrivate?: boolean } = {},
): { ok: true; url: URL } | { ok: false; reason: string } {
  let url: URL
  try {
    url = new URL(String(rawUrl || '').trim())
  } catch {
    return { ok: false, reason: 'invalid_url' }
  }
  if (url.username || url.password) return { ok: false, reason: 'url_credentials_forbidden' }
  const isHttps = url.protocol === 'https:'
  const isHttp = url.protocol === 'http:'
  if (!isHttps && !(opts.allowHttp && isHttp)) return { ok: false, reason: 'https_required' }
  if (!opts.allowHttp && url.port && url.port !== '443') return { ok: false, reason: 'non_standard_port_forbidden' }
  if (!opts.allowPrivate && isBlockedHostname(url.hostname)) return { ok: false, reason: 'blocked_host' }
  return { ok: true, url }
}

async function queryDoh(
  dohEndpoint: string,
  hostname: string,
  type: 'A' | 'AAAA',
  fetcher: typeof fetch,
  timeoutMs: number,
): Promise<string[]> {
  const qUrl = `${dohEndpoint}?name=${encodeURIComponent(hostname)}&type=${type}`
  const res = await fetcher(qUrl, {
    method: 'GET',
    headers: { Accept: 'application/dns-json' },
    redirect: 'manual',
    signal: AbortSignal.timeout(timeoutMs),
  })
  if (!res.ok) return []
  const json = (await res.json()) as { Answer?: Array<{ type?: number; data?: string }> }
  const wantType = type === 'A' ? 1 : 28
  return (Array.isArray(json.Answer) ? json.Answer : [])
    .filter((a) => a && a.type === wantType && typeof a.data === 'string')
    .map((a) => String(a.data).trim())
    .filter(Boolean)
}

/**
 * Delivery-time SSRF protection: validates URL syntax/scheme/hostname AND resolves live A/AAAA
 * records via DNS-over-HTTPS so DNS rebinding cannot pivot outbound deliveries onto internal IPs.
 */
export async function resolveAndValidateWebhookUrl(
  rawUrl: string,
  opts: {
    fetcher?: typeof fetch
    allowHttp?: boolean
    allowPrivate?: boolean
    skipDnsCheck?: boolean
    dohEndpoint?: string
    dnsTimeoutMs?: number
  } = {},
): Promise<{ ok: true; url: URL; ips: string[] } | { ok: false; reason: string }> {
  const syntax = validateWebhookUrl(rawUrl, { allowHttp: opts.allowHttp, allowPrivate: opts.allowPrivate })
  if (!syntax.ok) return { ok: false, reason: 'reason' in syntax ? syntax.reason : 'Invalid webhook URL.' }
  const { url } = syntax
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '')

  // Raw public IP literals don't need DNS lookup.
  if (parseIpv4Octets(host) || expandIpv6(host)) {
    return { ok: true, url, ips: [host] }
  }
  if (opts.skipDnsCheck || opts.allowPrivate) {
    return { ok: true, url, ips: [] }
  }

  const fetcher = opts.fetcher || fetch
  const doh = opts.dohEndpoint || DEFAULT_DOH_ENDPOINT
  const timeoutMs = opts.dnsTimeoutMs ?? 3000
  let v4: string[] = []
  let v6: string[] = []
  try {
    ;[v4, v6] = await Promise.all([
      queryDoh(doh, host, 'A', fetcher, timeoutMs),
      queryDoh(doh, host, 'AAAA', fetcher, timeoutMs),
    ])
  } catch {
    return { ok: false, reason: 'dns_resolution_failed' }
  }
  const ips = [...v4, ...v6]
  if (!ips.length) return { ok: false, reason: 'dns_no_records' }
  for (const ip of ips) {
    if (isBlockedIp(ip)) return { ok: false, reason: `blocked_resolved_ip:${ip}` }
  }
  return { ok: true, url, ips }
}

/** Terminal HTTP status codes where retries MUST stop immediately (410 Gone, 413 Payload Too Large). */
export function shouldStopRetrying(status: number | null | undefined): boolean {
  return status === 410 || status === 413
}

/**
 * Compute next retry timestamp (ISO UTC) for a failed attempt count (1-indexed after failure).
 * Returns `null` once bounded retry attempts (4 total over ~15 minutes) are exhausted.
 */
export function nextRetryAtIso(attemptsCompleted: number, nowMs = Date.now()): string | null {
  const idx = attemptsCompleted - 1
  if (idx < 0 || idx >= RETRY_DELAYS_SECONDS.length) return null
  return new Date(nowMs + RETRY_DELAYS_SECONDS[idx] * 1000).toISOString()
}
