/**
 * standard-webhooks.ts — Standard Webhooks HMAC-SHA256 signing & verification (MIT).
 * Wire contract:
 *   webhook-id: <unique per delivery attempt, NOT copied from eventId>
 *   webhook-timestamp: <unix seconds>
 *   webhook-signature: v1,<base64> [v1,<base64_prev>]
 *   X-MCP-Subscription-Id: <subscription id>
 */

import { constantTimeEqual } from '../org/org.ts'
import { base64ToBytes, bytesToBase64, utf8Bytes } from './cursor.ts'

export const STANDARD_WEBHOOK_MAX_SKEW_SEC = 300
export const WHSEC_PREFIX = 'whsec_'

export function mintWhsecSecret(byteCount = 32): string {
  const raw = new Uint8Array(Math.max(24, byteCount))
  crypto.getRandomValues(raw)
  return WHSEC_PREFIX + bytesToBase64(raw)
}

export function parseWhsecSecret(secret: string): Uint8Array | null {
  const s = String(secret || '').trim()
  if (!s.startsWith(WHSEC_PREFIX)) return null
  const bytes = base64ToBytes(s.slice(WHSEC_PREFIX.length))
  if (!bytes || bytes.byteLength < 16) return null
  return bytes
}

async function hmacSha256Base64(keyBytes: Uint8Array, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    keyBytes.buffer.slice(keyBytes.byteOffset, keyBytes.byteOffset + keyBytes.byteLength) as ArrayBuffer,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const sig = await crypto.subtle.sign('HMAC', key, utf8Bytes(message) as BufferSource)
  return bytesToBase64(new Uint8Array(sig))
}

/**
 * Sign a raw UTF-8 body using Standard Webhooks format (`v1,<base64>`).
 * Pass `prevSecret` during key rotation windows to emit dual signatures.
 */
export async function signStandardWebhook(
  secret: string,
  webhookId: string,
  timestampSec: number,
  rawBody: string,
  prevSecret?: string | null,
): Promise<string> {
  const keyBytes = parseWhsecSecret(secret)
  if (!keyBytes) throw new Error('Invalid whsec_ signing secret (expected whsec_<base64>, min 16 bytes).')
  const signedPayload = `${webhookId}.${Math.floor(timestampSec)}.${rawBody}`
  const sigs = [`v1,${await hmacSha256Base64(keyBytes, signedPayload)}`]
  if (prevSecret) {
    const prevKey = parseWhsecSecret(prevSecret)
    if (prevKey) {
      sigs.push(`v1,${await hmacSha256Base64(prevKey, signedPayload)}`)
    }
  }
  return sigs.join(' ')
}

function readHeader(
  headers: Headers | Record<string, string | null | undefined>,
  name: string,
): string {
  if (typeof Headers !== 'undefined' && headers instanceof Headers) {
    return (headers.get(name) || '').trim()
  }
  const target = name.toLowerCase()
  const rec = headers as Record<string, string | null | undefined>
  for (const k of Object.keys(rec)) {
    if (k.toLowerCase() === target) return String(rec[k] ?? '').trim()
  }
  return ''
}

export async function verifyStandardWebhook(
  secrets: string | readonly string[],
  headers: Headers | Record<string, string | null | undefined>,
  rawBody: string,
  opts: { maxAgeSeconds?: number; nowSeconds?: number } = {},
): Promise<{ ok: boolean; webhookId?: string; timestamp?: number; reason?: string }> {
  const list = (Array.isArray(secrets) ? secrets : [secrets])
    .map((s) => parseWhsecSecret(String(s || '')))
    .filter((b): b is Uint8Array => b !== null)
  if (!list.length) return { ok: false, reason: 'no_valid_secret' }

  const webhookId = readHeader(headers, 'webhook-id')
  const tsHeader = readHeader(headers, 'webhook-timestamp')
  const sigHeader = readHeader(headers, 'webhook-signature')
  if (!webhookId || !tsHeader || !sigHeader) return { ok: false, reason: 'missing_headers' }
  if (!/^\d+$/.test(tsHeader)) return { ok: false, reason: 'invalid_timestamp' }

  const timestamp = Number(tsHeader)
  const nowSec = opts.nowSeconds ?? Math.floor(Date.now() / 1000)
  const maxSkew = opts.maxAgeSeconds ?? STANDARD_WEBHOOK_MAX_SKEW_SEC
  if (maxSkew > 0 && Math.abs(nowSec - timestamp) > maxSkew) {
    return { ok: false, webhookId, timestamp, reason: 'timestamp_out_of_window' }
  }

  const candidates = sigHeader
    .split(/\s+/)
    .map((part) => part.trim())
    .filter((part) => part.startsWith('v1,'))
    .map((part) => part.slice(3))
    .filter(Boolean)
  if (!candidates.length) return { ok: false, webhookId, timestamp, reason: 'no_v1_signature' }

  const signedPayload = `${webhookId}.${timestamp}.${rawBody}`
  for (const keyBytes of list) {
    const expected = await hmacSha256Base64(keyBytes, signedPayload)
    for (const candidate of candidates) {
      if (constantTimeEqual(expected, candidate)) {
        return { ok: true, webhookId, timestamp }
      }
    }
  }
  return { ok: false, webhookId, timestamp, reason: 'signature_mismatch' }
}

export function buildStandardWebhookHeaders(params: {
  webhookId: string
  timestamp: number
  signature: string
  subscriptionId?: string | null
  extraHeaders?: Record<string, string>
}): Record<string, string> {
  return {
    'content-type': 'application/json',
    'webhook-id': params.webhookId,
    'webhook-timestamp': String(Math.floor(params.timestamp)),
    'webhook-signature': params.signature,
    ...(params.subscriptionId ? { 'X-MCP-Subscription-Id': params.subscriptionId } : {}),
    ...(params.extraHeaders || {}),
  }
}

export function newDeliveryWebhookId(prefix = 'msg_'): string {
  const raw = new Uint8Array(12)
  crypto.getRandomValues(raw)
  return prefix + Array.from(raw, (b) => b.toString(16).padStart(2, '0')).join('')
}
