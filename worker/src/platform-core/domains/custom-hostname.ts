/**
 * custom-hostname.ts — Custom hostname validation, caching, and Cloudflare for SaaS helpers (MIT).
 * Enables Pro orgs to point `tickets.theirvenue.com` directly at any platform Worker.
 */

export const RESERVED_PLATFORM_LABELS: ReadonlySet<string> = new Set([
  'www', 'api', 'cdn', 'assets', 'static', 'files', 'img', 'media', 'r2',
  'mail', 'email', 'smtp', 'mx', 'ns', 'ns1', 'ns2', 'autodiscover', 'autoconfig',
  'dev', 'staging', 'stage', 'preview', 'test', 'demo', 'sandbox', 'status', 'health',
  'admin', 'platform', 'console', 'operator', 'studio', 'booth', 'door', 'signage',
  'auth', 'login', 'id', 'account', 'accounts', 'billing', 'pay', 'checkout',
  'tickets', 'ticket', 'support', 'help', 'docs', 'blog', 'shop', 'store',
  'app', 'apps', 'my', 'go', 'link', 'qr', 'press', 'epk', 'brand',
  'toolbox', 'clips', 'togetherplease', 'songappeal', 'opentix',
])

const HOSTNAME_RE = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/
const IPV4_RE = /^\d{1,3}(?:\.\d{1,3}){3}$/

export function normalizeHostname(raw: unknown): string {
  const s = String(raw ?? '').trim().toLowerCase().replace(/\.+$/, '')
  if (!s || s.includes('://') || s.includes('/') || s.includes('?') || s.includes('#') || s.includes(':')) {
    return ''
  }
  return s
}

export function isValidCustomHostname(
  raw: unknown,
  platformDomain?: string | null,
): { ok: true; hostname: string } | { ok: false; error: string } {
  const h = normalizeHostname(raw)
  if (!h) return { ok: false, error: 'Enter a bare hostname like tickets.yourvenue.com (no protocol, port, or path).' }
  if (IPV4_RE.test(h)) return { ok: false, error: 'IP addresses cannot be used as custom hostnames.' }
  if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.workers.dev')) {
    return { ok: false, error: 'Local and workers.dev hostnames are not allowed.' }
  }
  if (!HOSTNAME_RE.test(h)) return { ok: false, error: 'Hostname format is invalid.' }

  const base = normalizeHostname(platformDomain)
  if (base) {
    if (h === base) return { ok: false, error: 'The platform apex domain cannot be claimed by an organization.' }
    if (h.endsWith('.' + base)) {
      const label = h.slice(0, -(base.length + 1))
      if (!label || label.includes('.')) {
        return { ok: false, error: `Nested subdomains under ${base} are not allowed.` }
      }
      if (/^\d{3}$/.test(label) || RESERVED_PLATFORM_LABELS.has(label)) {
        return { ok: false, error: `Subdomain "${label}" is reserved.` }
      }
    }
  }
  return { ok: true, hostname: h }
}

/** Per-isolate TTL cache for hostname -> orgId lookups. */
export class CustomHostnameCache {
  private map = new Map<string, { value: string | null; at: number }>()
  private ttlMs: number

  constructor(ttlMs = 60_000) {
    this.ttlMs = ttlMs
  }

  get(hostname: string, now = Date.now()): { hit: boolean; value: string | null } {
    const h = normalizeHostname(hostname)
    const entry = this.map.get(h)
    if (!entry || now - entry.at >= this.ttlMs) return { hit: false, value: null }
    return { hit: true, value: entry.value }
  }

  set(hostname: string, value: string | null, now = Date.now()): void {
    const h = normalizeHostname(hostname)
    if (h) this.map.set(h, { value, at: now })
  }

  delete(hostname: string): void {
    this.map.delete(normalizeHostname(hostname))
  }

  clear(): void {
    this.map.clear()
  }
}

export interface CloudflareSaasConfig {
  zoneId: string
  apiToken: string
}

export interface CustomHostnameStatus {
  id: string
  hostname: string
  status: string
  sslStatus: string
  ownershipVerification?: { type?: string; name?: string; value?: string } | null
}

function cfHeaders(apiToken: string): Record<string, string> {
  return {
    Authorization: `Bearer ${apiToken}`,
    'Content-Type': 'application/json',
  }
}

function mapCfHostname(r: Record<string, unknown>): CustomHostnameStatus {
  const ssl = r.ssl && typeof r.ssl === 'object' ? (r.ssl as Record<string, unknown>) : {}
  const ov = r.ownership_verification && typeof r.ownership_verification === 'object'
    ? (r.ownership_verification as Record<string, unknown>)
    : null
  return {
    id: String(r.id || ''),
    hostname: String(r.hostname || ''),
    status: String(r.status || 'unknown'),
    sslStatus: String(ssl.status || 'pending'),
    ownershipVerification: ov
      ? { type: String(ov.type || ''), name: String(ov.name || ''), value: String(ov.value || '') }
      : null,
  }
}

export async function registerCustomHostname(
  cfg: CloudflareSaasConfig,
  hostname: string,
  fetcher: typeof fetch = fetch,
): Promise<{ ok: true; record: CustomHostnameStatus } | { ok: false; error: string }> {
  const url = `https://api.cloudflare.com/client/v4/zones/${encodeURIComponent(cfg.zoneId)}/custom_hostnames`
  const res = await fetcher(url, {
    method: 'POST',
    headers: cfHeaders(cfg.apiToken),
    body: JSON.stringify({
      hostname: normalizeHostname(hostname),
      ssl: { method: 'http', type: 'dv' },
    }),
  })
  const j = (await res.json().catch(() => ({}))) as { success?: boolean; result?: Record<string, unknown>; errors?: Array<{ message?: string }> }
  if (!res.ok || !j.success || !j.result) {
    return { ok: false, error: j.errors?.[0]?.message || `Cloudflare API error (${res.status}).` }
  }
  return { ok: true, record: mapCfHostname(j.result) }
}

export async function getCustomHostnameStatus(
  cfg: CloudflareSaasConfig,
  hostnameOrId: string,
  fetcher: typeof fetch = fetch,
): Promise<{ ok: true; record: CustomHostnameStatus | null } | { ok: false; error: string }> {
  const base = `https://api.cloudflare.com/client/v4/zones/${encodeURIComponent(cfg.zoneId)}/custom_hostnames`
  const isHostname = hostnameOrId.includes('.')
  const url = isHostname ? `${base}?hostname=${encodeURIComponent(normalizeHostname(hostnameOrId))}` : `${base}/${encodeURIComponent(hostnameOrId)}`
  const res = await fetcher(url, { headers: cfHeaders(cfg.apiToken) })
  const j = (await res.json().catch(() => ({}))) as { success?: boolean; result?: unknown; errors?: Array<{ message?: string }> }
  if (!res.ok || !j.success) {
    return { ok: false, error: j.errors?.[0]?.message || `Cloudflare API error (${res.status}).` }
  }
  const row = Array.isArray(j.result) ? j.result[0] : j.result
  return { ok: true, record: row && typeof row === 'object' ? mapCfHostname(row as Record<string, unknown>) : null }
}

export async function deleteCustomHostname(
  cfg: CloudflareSaasConfig,
  hostnameId: string,
  fetcher: typeof fetch = fetch,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const url = `https://api.cloudflare.com/client/v4/zones/${encodeURIComponent(cfg.zoneId)}/custom_hostnames/${encodeURIComponent(hostnameId)}`
  const res = await fetcher(url, { method: 'DELETE', headers: cfHeaders(cfg.apiToken) })
  const j = (await res.json().catch(() => ({}))) as { success?: boolean; errors?: Array<{ message?: string }> }
  if (!res.ok || !j.success) {
    return { ok: false, error: j.errors?.[0]?.message || `Cloudflare API error (${res.status}).` }
  }
  return { ok: true }
}
