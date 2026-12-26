/**
 * sep3415.ts — SEP-3415 (`io.modelcontextprotocol/events`, revision 2026-07-28) helpers (MIT).
 * Zero dependencies; pure Web APIs.
 */

import { MAX_EVENT_PAYLOAD_BYTES, utf8ByteLength } from './cursor.ts'
import { resolveAndValidateWebhookUrl, shouldStopRetrying } from './ssrf.ts'
import {
  buildStandardWebhookHeaders,
  newDeliveryWebhookId,
  signStandardWebhook,
} from './standard-webhooks.ts'
import type { McpEvent, Sep3415Modes } from './types.ts'

export const SEP_3415_PROTOCOL = '2026-07-28'
export const SEP_3415_CAPABILITY_KEY = 'io.modelcontextprotocol/events'

export const MIN_SUBSCRIPTION_TTL_SEC = 300       // 5 min
export const DEFAULT_SUBSCRIPTION_TTL_SEC = 86400 // 24 h
export const MAX_SUBSCRIPTION_TTL_SEC = 604800    // 7 d

export function buildEventsCapability(modes: Partial<Sep3415Modes>): Record<string, unknown> {
  return {
    [SEP_3415_CAPABILITY_KEY]: {
      poll: modes.poll !== false,
      stream: Boolean(modes.stream),
      webhook: Boolean(modes.webhook),
    },
  }
}

export function clampSubscriptionTtl(
  requestedSec?: number | null,
  nowMs = Date.now(),
): { ttlSeconds: number; expiresAt: string; refreshBefore: string } {
  const raw = Number(requestedSec)
  const ttlSeconds = Number.isFinite(raw) && raw > 0
    ? Math.max(MIN_SUBSCRIPTION_TTL_SEC, Math.min(MAX_SUBSCRIPTION_TTL_SEC, Math.floor(raw)))
    : DEFAULT_SUBSCRIPTION_TTL_SEC
  const expiresMs = nowMs + ttlSeconds * 1000
  const refreshLeadMs = Math.max(Math.min(300_000, ttlSeconds * 200), Math.floor(ttlSeconds * 200))
  const refreshMs = Math.min(expiresMs - 60_000, Math.max(nowMs + 60_000, expiresMs - refreshLeadMs))
  return {
    ttlSeconds,
    expiresAt: new Date(expiresMs).toISOString(),
    refreshBefore: new Date(refreshMs).toISOString(),
  }
}

export function matchesEventFilter(
  event: { type?: string; name?: string; severity?: string; entity_type?: string; entity_id?: string },
  subscribedEvents: readonly string[],
  filter: Record<string, unknown> = {},
): boolean {
  const type = String(event.type || event.name || '')
  if (subscribedEvents.length && !subscribedEvents.includes('*') && !subscribedEvents.includes(type)) {
    return false
  }
  const fTypes = Array.isArray(filter.types) ? filter.types.map(String).filter(Boolean) : []
  if (fTypes.length && !fTypes.includes('*') && !fTypes.includes(type)) return false
  if (typeof filter.entity_type === 'string' && filter.entity_type && filter.entity_type !== event.entity_type) {
    return false
  }
  if (typeof filter.entity_id === 'string' && filter.entity_id && filter.entity_id !== event.entity_id) {
    return false
  }
  if (typeof filter.severity === 'string' && filter.severity) {
    const rank: Record<string, number> = { info: 0, warn: 1, error: 2, critical: 3 }
    if ((rank[String(event.severity || 'info')] ?? 0) < (rank[filter.severity] ?? 0)) return false
  }
  return true
}

/**
 * Verify ownership/opt-in of a webhook callback endpoint inside `events/subscribe`:
 *  1. SSRF URL + DoH check (always required unless explicitly skipped in tests).
 *  2. Exact match against server-configured `allowlist`, OR
 *  3. `GET <origin>/.well-known/mcp-webhook-receiver.json` listing the endpoint, OR
 *  4. Signed echo-challenge POST (`{ type: 'mcp.events.verify', challenge, subscriptionId }`)
 *     returning 2xx JSON `{ challenge }` exact echo.
 */
export async function verifyWebhookEndpoint(params: {
  url: string
  secret: string
  subscriptionId: string
  allowlist?: readonly string[]
  fetcher?: typeof fetch
  skipDnsCheck?: boolean
  allowHttp?: boolean
  timeoutMs?: number
}): Promise<{ ok: true; method: 'allowlist' | 'well-known' | 'echo' } | { ok: false; reason: string }> {
  const fetcher = params.fetcher || fetch
  const timeoutMs = params.timeoutMs ?? 5000
  const check = await resolveAndValidateWebhookUrl(params.url, {
    fetcher,
    skipDnsCheck: params.skipDnsCheck,
    allowHttp: params.allowHttp,
  })
  if (!check.ok) return { ok: false, reason: 'reason' in check ? check.reason : 'Webhook URL rejected.' }
  const normalizedUrl = check.url.toString()

  // Method 1: explicit server allowlist
  if (Array.isArray(params.allowlist) && params.allowlist.length > 0) {
    const hit = params.allowlist.some((entry) => {
      const e = String(entry || '').trim()
      return e === normalizedUrl || e === check.url.origin
    })
    if (hit) return { ok: true, method: 'allowlist' }
  }

  // Method 2: /.well-known/mcp-webhook-receiver.json receiver declaration
  try {
    const wkRes = await fetcher(`${check.url.origin}/.well-known/mcp-webhook-receiver.json`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    })
    if (wkRes.status >= 200 && wkRes.status < 300) {
      const meta = (await wkRes.json().catch(() => null)) as Record<string, unknown> | null
      const receivers = meta && Array.isArray(meta.receivers) ? meta.receivers.map(String) : []
      const single = meta && typeof meta.url === 'string' ? meta.url : ''
      if (receivers.includes(normalizedUrl) || receivers.includes(check.url.origin) || single === normalizedUrl) {
        return { ok: true, method: 'well-known' }
      }
    }
  } catch {
    // Fall through to signed echo challenge.
  }

  // Method 3: signed echo challenge
  const challengeBytes = new Uint8Array(18)
  crypto.getRandomValues(challengeBytes)
  const challenge = Array.from(challengeBytes, (b) => b.toString(16).padStart(2, '0')).join('')
  const webhookId = newDeliveryWebhookId('ver_')
  const ts = Math.floor(Date.now() / 1000)
  const rawBody = JSON.stringify({
    type: 'mcp.events.verify',
    subscriptionId: params.subscriptionId,
    challenge,
    timestamp: new Date(ts * 1000).toISOString(),
  })
  const signature = await signStandardWebhook(params.secret, webhookId, ts, rawBody)
  try {
    const res = await fetcher(normalizedUrl, {
      method: 'POST',
      headers: buildStandardWebhookHeaders({
        webhookId,
        timestamp: ts,
        signature,
        subscriptionId: params.subscriptionId,
      }),
      body: rawBody,
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    })
    if (res.status >= 300 && res.status < 400) return { ok: false, reason: 'verification_redirect_blocked' }
    if (!res.ok) return { ok: false, reason: `verification_http_${res.status}` }
    const data = (await res.json().catch(() => null)) as Record<string, unknown> | null
    if (!data || data.challenge !== challenge) return { ok: false, reason: 'verification_challenge_mismatch' }
    return { ok: true, method: 'echo' }
  } catch (err) {
    return { ok: false, reason: `verification_error:${String((err as Error)?.message || err).slice(0, 120)}` }
  }
}

export interface WebhookDeliveryResult {
  ok: boolean
  status: number | null
  webhookId: string
  terminal: boolean
  error: string | null
}

/**
 * Deliver one MCP event over Standard Webhooks with:
 * - 256 KiB payload cap
 * - Delivery-time SSRF + DoH validation
 * - Unique `webhook-id` per delivery attempt (never copied from `event.eventId`)
 * - Dual-signing when `prevSecret` is active
 * - `redirect: 'manual'` (3xx fails)
 * - Terminal stop on HTTP 410 or 413
 */
export async function deliverStandardWebhook(params: {
  url: string
  secret: string
  prevSecret?: string | null
  subscriptionId?: string | null
  event: McpEvent | Record<string, unknown>
  rawBodyOverride?: string
  webhookId?: string
  timestampSec?: number
  fetcher?: typeof fetch
  skipDnsCheck?: boolean
  allowHttp?: boolean
  timeoutMs?: number
  extraHeaders?: Record<string, string>
}): Promise<WebhookDeliveryResult> {
  const fetcher = params.fetcher || fetch
  const webhookId = params.webhookId || newDeliveryWebhookId('msg_')
  const rawBody = params.rawBodyOverride ?? JSON.stringify(params.event)
  if (utf8ByteLength(rawBody) > MAX_EVENT_PAYLOAD_BYTES) {
    return { ok: false, status: 413, webhookId, terminal: true, error: 'payload_exceeds_256kib' }
  }

  const check = await resolveAndValidateWebhookUrl(params.url, {
    fetcher,
    skipDnsCheck: params.skipDnsCheck,
    allowHttp: params.allowHttp,
  })
  if (!check.ok) {
    return { ok: false, status: null, webhookId, terminal: false, error: 'reason' in check ? check.reason : 'Webhook URL rejected.' }
  }

  const ts = params.timestampSec ?? Math.floor(Date.now() / 1000)
  const signature = await signStandardWebhook(params.secret, webhookId, ts, rawBody, params.prevSecret)
  try {
    const res = await fetcher(check.url.toString(), {
      method: 'POST',
      headers: buildStandardWebhookHeaders({
        webhookId,
        timestamp: ts,
        signature,
        subscriptionId: params.subscriptionId,
        extraHeaders: params.extraHeaders,
      }),
      body: rawBody,
      redirect: 'manual',
      signal: AbortSignal.timeout(params.timeoutMs ?? 5000),
    })
    if (res.status >= 300 && res.status < 400) {
      return { ok: false, status: res.status, webhookId, terminal: false, error: 'redirect_blocked' }
    }
    if (res.ok) {
      return { ok: true, status: res.status, webhookId, terminal: false, error: null }
    }
    return {
      ok: false,
      status: res.status,
      webhookId,
      terminal: shouldStopRetrying(res.status),
      error: `http_${res.status}`,
    }
  } catch (err) {
    return {
      ok: false,
      status: null,
      webhookId,
      terminal: false,
      error: String((err as Error)?.message || err).slice(0, 200),
    }
  }
}
