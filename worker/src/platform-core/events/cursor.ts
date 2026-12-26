/**
 * cursor.ts — Opaque monotonic cursors, Web-API base64 helpers, untrusted text sanitization,
 * and normalized action metadata validation (MIT). Zero dependencies, no Buffer / node:* imports.
 */

import type { ActionMetadata, EventSeverity } from './types.ts'

export const MAX_EVENT_PAYLOAD_BYTES = 262144 // 256 KiB cap
export const CURSOR_PREFIX = 'cur_'

const SEVERITY_ORDER: Record<EventSeverity, number> = {
  info: 0,
  warn: 1,
  error: 2,
  critical: 3,
}

export function utf8Bytes(text: string): Uint8Array {
  return new TextEncoder().encode(text)
}

export function utf8ByteLength(text: string): number {
  return utf8Bytes(text).byteLength
}

export function bytesToBase64(bytes: Uint8Array): string {
  let bin = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(bin)
}

export function base64ToBytes(b64: string): Uint8Array | null {
  const clean = String(b64 || '').trim()
  if (!clean || /[^A-Za-z0-9+/=]/.test(clean)) return null
  try {
    const bin = atob(clean)
    const out = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
    return out
  } catch {
    return null
  }
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function base64UrlToBytes(input: string): Uint8Array | null {
  const s = String(input || '').trim()
  if (!s || /[^A-Za-z0-9\-_]/.test(s)) return null
  const pad = s.length % 4 === 0 ? '' : '='.repeat(4 - (s.length % 4))
  return base64ToBytes(s.replace(/-/g, '+').replace(/_/g, '/') + pad)
}

export interface DecodedCursor {
  v: 1
  s: number
  t?: string
}

export function encodeCursor(seq: number, scopeTag?: string): string {
  const s = Number.isFinite(seq) && seq >= 0 ? Math.floor(seq) : 0
  const payload: DecodedCursor = { v: 1, s, ...(scopeTag ? { t: String(scopeTag).slice(0, 32) } : {}) }
  return CURSOR_PREFIX + bytesToBase64Url(utf8Bytes(JSON.stringify(payload)))
}

/**
 * Decode an opaque cursor string.
 * - Empty/null/undefined returns `null` (caller starts from beginning or default).
 * - `'latest'` returns `'latest'` (caller anchors at current head with zero events).
 * - Valid `cur_<b64url>` returns `{ v: 1, s, t? }`.
 * - Malformed cursor throws a descriptive Error so callers fail loudly instead of replaying everything.
 */
export function decodeCursor(cursor?: string | null): DecodedCursor | 'latest' | null {
  if (cursor === undefined || cursor === null) return null
  const raw = String(cursor).trim()
  if (!raw) return null
  if (raw === 'latest') return 'latest'
  if (!raw.startsWith(CURSOR_PREFIX)) {
    throw new Error('Invalid cursor: expected cur_... token or "latest".')
  }
  const bytes = base64UrlToBytes(raw.slice(CURSOR_PREFIX.length))
  if (!bytes) throw new Error('Invalid cursor: malformed encoding.')
  let parsed: unknown
  try {
    parsed = JSON.parse(new TextDecoder().decode(bytes))
  } catch {
    throw new Error('Invalid cursor: unreadable payload.')
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Invalid cursor: expected object payload.')
  }
  const obj = parsed as Record<string, unknown>
  if (obj.v !== 1 || typeof obj.s !== 'number' || !Number.isInteger(obj.s) || obj.s < 0) {
    throw new Error('Invalid cursor: unsupported version or sequence.')
  }
  const out: DecodedCursor = { v: 1, s: obj.s }
  if (typeof obj.t === 'string' && obj.t) out.t = obj.t.slice(0, 32)
  return out
}

/**
 * Untrusted-data boundary helper: strips ASCII control characters, collapses whitespace,
 * and caps output length so email/SMS/webhook text never injects prompt or terminal control noise.
 */
export function sanitizeSummary(raw: unknown, maxLen = 280): string {
  const cleaned = String(raw ?? '')
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (cleaned.length <= maxLen) return cleaned
  return cleaned.slice(0, Math.max(0, maxLen - 1)).trimEnd() + '…'
}

export function severityAtLeast(sev: EventSeverity, minSev?: EventSeverity | '' | null): boolean {
  if (!minSev) return true
  return (SEVERITY_ORDER[sev] ?? 0) >= (SEVERITY_ORDER[minSev] ?? 0)
}

export function normalizeSeverity(raw: unknown): EventSeverity {
  const s = String(raw ?? 'info').trim().toLowerCase()
  if (s === 'critical' || s === 'error' || s === 'warn' || s === 'info') return s
  return 'info'
}

export function normalizeActionMetadata(
  partial: Partial<ActionMetadata> | null | undefined,
  opts: {
    allowedTools?: ReadonlySet<string>
    fallbackNextTool?: string | null
    fallbackDedupeKey?: string
    defaultSafe?: boolean
  } = {},
): ActionMetadata {
  const p = partial && typeof partial === 'object' ? partial : {}
  const candidateTool = p.suggested_next_tool ?? opts.fallbackNextTool ?? null
  let suggestedNextTool: string | null = null
  if (typeof candidateTool === 'string' && candidateTool.trim()) {
    const clean = candidateTool.trim()
    if (!opts.allowedTools || opts.allowedTools.has(clean)) {
      suggestedNextTool = clean
    }
  }
  const missing = Array.isArray(p.required_fields_missing)
    ? [...new Set(p.required_fields_missing.map((x) => sanitizeSummary(x, 64)).filter(Boolean))].slice(0, 20)
    : []
  const deepLinkRaw = typeof p.deep_link === 'string' ? p.deep_link.trim() : ''
  const deepLink = /^https?:\/\/|^\/[A-Za-z0-9]/.test(deepLinkRaw) ? deepLinkRaw.slice(0, 512) : ''
  const deadlineRaw = typeof p.deadline_iso === 'string' ? p.deadline_iso.trim() : ''
  const deadlineIso = deadlineRaw && Number.isFinite(Date.parse(deadlineRaw)) ? new Date(deadlineRaw).toISOString() : null
  const approvalId = typeof p.approval_id === 'string' && p.approval_id.trim()
    ? sanitizeSummary(p.approval_id, 120)
    : null
  const dedupeKey = typeof p.dedupe_key === 'string' && p.dedupe_key.trim()
    ? sanitizeSummary(p.dedupe_key, 180)
    : sanitizeSummary(opts.fallbackDedupeKey || '', 180)
  // Human-in-the-loop gate: default false unless explicitly marked safe by trusted server logic.
  const safeToAutoRun = p.safe_to_auto_run === true && Boolean(suggestedNextTool)
    ? true
    : (opts.defaultSafe === true && Boolean(suggestedNextTool) && p.safe_to_auto_run !== false)

  return {
    deep_link: deepLink,
    approval_id: approvalId,
    required_fields_missing: missing,
    deadline_iso: deadlineIso,
    suggested_next_tool: suggestedNextTool,
    safe_to_auto_run: safeToAutoRun,
    dedupe_key: dedupeKey,
  }
}

/**
 * Truncate event page cleanly to stay within the 256 KiB payload budget.
 * Returns the subset of items that fit and whether truncation occurred (`hasMore`).
 */
export function capItemsByByteSize<T>(items: readonly T[], maxBytes = MAX_EVENT_PAYLOAD_BYTES): { items: T[]; truncatedByBytes: boolean } {
  const out: T[] = []
  let bytes = 128 // reserve envelope overhead
  for (const item of items) {
    const size = utf8ByteLength(JSON.stringify(item)) + 2
    if (out.length > 0 && bytes + size > maxBytes) {
      return { items: out, truncatedByBytes: true }
    }
    if (out.length === 0 && size > maxBytes) {
      return { items: [], truncatedByBytes: true }
    }
    out.push(item)
    bytes += size
  }
  return { items: out, truncatedByBytes: false }
}
