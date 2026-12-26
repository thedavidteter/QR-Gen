/**
 * webhooks.ts — Canonical HMAC-SHA256 webhook signing & verification (MIT).
 * Header format: `X-OpenTix-Signature: t=<unix_seconds>,v1=<hex_hmac>`
 */

import { constantTimeEqual } from '../org/org.ts'

export interface WebhookEnvelope<T = Record<string, unknown>, E extends string = string> {
  id: string
  type: E
  orgId: string
  createdAt: string
  data: T
}

export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const enc = new TextEncoder()
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(message))
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, '0')).join('')
}

export async function signWebhookPayload(secret: string, rawBody: string, timestamp?: number): Promise<string> {
  const t = Math.floor(timestamp ?? Date.now() / 1000)
  const v1 = await hmacSha256Hex(secret, `${t}.${rawBody}`)
  return `t=${t},v1=${v1}`
}

export async function verifyWebhookSignature(
  secret: string,
  rawBody: string,
  header: string | null | undefined,
  maxAgeSeconds = 300,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<boolean> {
  if (!secret || !header) return false
  let t = ''
  let v1 = ''
  for (const part of String(header).split(',')) {
    const [k, v] = part.trim().split('=')
    if (k === 't') t = v || ''
    if (k === 'v1') v1 = v || ''
  }
  if (!/^\d+$/.test(t) || !/^[0-9a-f]{64}$/i.test(v1)) return false
  if (maxAgeSeconds > 0 && Math.abs(nowSeconds - Number(t)) > maxAgeSeconds) return false
  const expected = await hmacSha256Hex(secret, `${t}.${rawBody}`)
  return constantTimeEqual(expected.toLowerCase(), v1.toLowerCase())
}

export function webhookSubscribes(subscribedEvents: readonly string[], type: string): boolean {
  return subscribedEvents.includes('*') || subscribedEvents.includes(type)
}

export {
  STANDARD_WEBHOOK_MAX_SKEW_SEC,
  WHSEC_PREFIX,
  mintWhsecSecret,
  parseWhsecSecret,
  signStandardWebhook,
  verifyStandardWebhook,
  buildStandardWebhookHeaders,
  newDeliveryWebhookId,
} from '../events/standard-webhooks.ts'
