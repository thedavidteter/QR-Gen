/**
 * Time-sensitive command envelopes, idempotency dedup, stale-cue TTL guards,
 * bounded offline pending queue, and terminal close (4000) semantics.
 */

import type { ClockDomain } from './clock-sync.ts'

export const TERMINAL_CLOSE_CODE = 4000
export const FAST_CMD_TTL_MS = 1500
export const SLOW_CMD_TTL_MS = 10_000
export const MIN_CMD_TTL_MS = 100
export const MAX_CMD_TTL_MS = 60_000

export const CID_RE = /^[A-Za-z0-9_.:-]{4,64}$/
export const CMD_RE = /^[a-z0-9_-]{1,40}$/

export interface PairingCommandEnvelope<TPayload = unknown> {
  t: 'cmd'
  cid: string
  c: string
  payload: TPayload
  sentAt: number
  maxAgeMs: number
  clockSrc?: ClockDomain
}

export type TtlEvaluation =
  | { ok: true; ageMs: number; maxAgeMs: number }
  | { ok: false; expired: true; ageMs: number; maxAgeMs: number; why: string }

export function clampCommandTtl(maxAgeMs: unknown, fallback = FAST_CMD_TTL_MS): number {
  const n = Number(maxAgeMs)
  if (!Number.isFinite(n) || n <= 0) return fallback
  return Math.max(MIN_CMD_TTL_MS, Math.min(MAX_CMD_TTL_MS, Math.round(n)))
}

export function generateCommandId(seat = 'c'): string {
  const prefix = String(seat || 'c').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 16) || 'c'
  const rand = Math.random().toString(36).slice(2, 8)
  return `${prefix}_${Date.now().toString(36)}_${rand}`
}

export function createCommandEnvelope<TPayload = unknown>(
  c: string,
  payload: TPayload,
  opts: {
    seat?: string
    cid?: string
    sentAt?: number
    maxAgeMs?: number
    clockSrc?: ClockDomain
  } = {},
): PairingCommandEnvelope<TPayload> {
  const cmd = String(c || '').trim()
  if (!CMD_RE.test(cmd)) throw new Error(`Invalid pairing command name: ${cmd}`)
  const cid = opts.cid && CID_RE.test(opts.cid) ? opts.cid : generateCommandId(opts.seat)
  const sentAt = typeof opts.sentAt === 'number' && Number.isFinite(opts.sentAt) ? Math.round(opts.sentAt) : Date.now()
  const maxAgeMs = clampCommandTtl(opts.maxAgeMs, FAST_CMD_TTL_MS)
  const env: PairingCommandEnvelope<TPayload> = {
    t: 'cmd',
    cid,
    c: cmd,
    payload,
    sentAt,
    maxAgeMs,
  }
  if (opts.clockSrc) env.clockSrc = opts.clockSrc
  return env
}

/**
 * Evaluate whether an incoming command envelope is still within its TTL window.
 * If `requireClockDomain` is provided and does not match `envelope.clockSrc`,
 * skips TTL rejection (prevents false expiry across unsynced clock domains).
 */
export function evaluateCommandTtl(
  envelope: { sentAt?: unknown; maxAgeMs?: unknown; clockSrc?: ClockDomain },
  syncedNow: number,
  opts: { requireClockDomain?: ClockDomain; receiverClockSynced?: boolean } = {},
): TtlEvaluation {
  const maxAgeMs = clampCommandTtl(envelope.maxAgeMs, FAST_CMD_TTL_MS)
  if (opts.receiverClockSynced === false) return { ok: true, ageMs: 0, maxAgeMs }
  if (opts.requireClockDomain && envelope.clockSrc && envelope.clockSrc !== opts.requireClockDomain) {
    return { ok: true, ageMs: 0, maxAgeMs }
  }
  const sentAt = typeof envelope.sentAt === 'number' && Number.isFinite(envelope.sentAt) ? envelope.sentAt : null
  if (sentAt === null || !Number.isFinite(syncedNow)) return { ok: true, ageMs: 0, maxAgeMs }
  const ageMs = Math.round(syncedNow - sentAt)
  if (ageMs > maxAgeMs) {
    return {
      ok: false,
      expired: true,
      ageMs,
      maxAgeMs,
      why: `Cue expired (${ageMs}ms lag) — not fired`,
    }
  }
  return { ok: true, ageMs, maxAgeMs }
}

/** Bounded insertion-order Set for O(1) idempotent `cid` deduplication. */
export class CidDedupRing {
  private readonly maxSize: number
  private readonly seen = new Set<string>()

  constructor(maxSize = 128) {
    const n = Number(maxSize)
    this.maxSize = Number.isFinite(n) ? Math.max(8, Math.floor(n)) : 128
  }

  /** Returns `true` if `cid` is new (and remembers it), `false` if already seen. */
  remember(cid: string): boolean {
    if (this.seen.has(cid)) return false
    this.seen.add(cid)
    while (this.seen.size > this.maxSize) {
      const oldest = this.seen.values().next().value
      if (oldest !== undefined) this.seen.delete(oldest)
      else break
    }
    return true
  }

  has(cid: string): boolean {
    return this.seen.has(cid)
  }

  get size(): number {
    return this.seen.size
  }

  clear(): void {
    this.seen.clear()
  }
}

export interface QueuedCommand<TPayload = unknown> {
  envelope: PairingCommandEnvelope<TPayload>
  queuedAtMono: number
}

/**
 * Bounded offline queue for time-sensitive commands.
 * Automatically drops commands whose elapsed wait exceeds `maxAgeMs` before
 * flushing, and back-dates `sentAt` by elapsed queue time so the receiver sees
 * true end-to-end age.
 */
export class PendingCommandQueue<TPayload = unknown> {
  private readonly maxItems: number
  private readonly monoNow: () => number
  private readonly items: Array<QueuedCommand<TPayload>> = []

  constructor(opts: { maxItems?: number; monoNow?: () => number } = {}) {
    const n = Number(opts.maxItems)
    this.maxItems = Number.isFinite(n) && n >= 1 ? Math.floor(n) : 5
    this.monoNow = opts.monoNow ?? (() => Date.now())
  }

  enqueue(envelope: PairingCommandEnvelope<TPayload>): void {
    const t = this.monoNow()
    this.items.push({ envelope, queuedAtMono: Number.isFinite(t) ? t : Date.now() })
    while (this.items.length > this.maxItems) this.items.shift()
  }

  /**
   * Drain commands ready to send at `syncedNow`, separating fresh commands
   * (with `sentAt` back-dated by elapsed wait) from expired commands.
   */
  drain(syncedNow: number): {
    ready: Array<PairingCommandEnvelope<TPayload>>
    expired: Array<{ envelope: PairingCommandEnvelope<TPayload>; ageMs: number }>
  } {
    const rawMono = this.monoNow()
    const nowMono = Number.isFinite(rawMono) ? rawMono : Date.now()
    const baseNow = Number.isFinite(syncedNow) ? syncedNow : Date.now()
    const ready: Array<PairingCommandEnvelope<TPayload>> = []
    const expired: Array<{ envelope: PairingCommandEnvelope<TPayload>; ageMs: number }> = []
    while (this.items.length) {
      const item = this.items.shift()!
      const elapsed = Math.max(0, Math.round(nowMono - item.queuedAtMono))
      const limit = clampCommandTtl(item.envelope.maxAgeMs, FAST_CMD_TTL_MS)
      if (elapsed > limit) {
        expired.push({ envelope: item.envelope, ageMs: elapsed })
      } else {
        ready.push({
          ...item.envelope,
          sentAt: Math.round(baseNow - elapsed),
        })
      }
    }
    return { ready, expired }
  }

  get length(): number {
    return this.items.length
  }

  clear(): void {
    this.items.length = 0
  }
}

export type TerminalCloseKind = 'replaced' | 'unpaired' | null

/**
 * Classify a WebSocket close event. Close code 4000 is terminal across the
 * Set & Signal fleet — clients MUST stop reconnecting and surface the reason.
 */
export function classifyTerminalClose(code: number, reason = ''): TerminalCloseKind {
  if (code !== TERMINAL_CLOSE_CODE) return null
  return /replaced/i.test(String(reason || '')) ? 'replaced' : 'unpaired'
}
