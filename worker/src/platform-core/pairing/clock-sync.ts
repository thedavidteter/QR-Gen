/**
 * Time-sensitive multi-device clock sync & RTT tracker.
 *
 * Shared zero-dependency primitive for Song Appeal, Photobooth, Run of Show,
 * DMX God, and Set & Signal Toolbox.
 *
 * Features:
 *   - Multi-domain clock isolation (`ws`, `hub`, `lan`, etc.) so a WS clock
 *     offset never pollutes a local LAN hub's clock space.
 *   - Outlier rejection (`rtt < 0 || rtt > maxRttMs`).
 *   - EWMA RTT smoothing + bounded offset step clamping after initial lock so
 *     transient Wi-Fi spikes do not cause wild cue-expiry jumps.
 */

export type ClockDomain = 'ws' | 'hub' | 'lan' | string

export interface PingFrame {
  t: 'ping'
  cAt: number
}

export interface PongFrame {
  t: 'pong'
  cAt: number
  sAt: number
}

export interface ClockDomainState {
  synced: boolean
  rttMs: number | null
  offsetMs: number
  samples: number
  lastSyncAt: number
}

export interface ClockSyncOptions {
  /** Reject pong samples with RTT higher than this (default 10_000 ms). */
  maxRttMs?: number
  /** EWMA smoothing weight for new RTT samples (0..1, default 0.35). */
  rttAlpha?: number
  /** Max pre-slew offset delta clamped per subsequent sample (applied step is 0.5 * maxStepMs, default 150 ms). */
  maxStepMs?: number
  /** Custom clock source for deterministic testing (default Date.now). */
  now?: () => number
}

export function createPingFrame(cAt: number = Date.now()): PingFrame {
  const n = Number(cAt)
  return { t: 'ping', cAt: Number.isFinite(n) ? Math.round(n) : 0 }
}

export function createPongFrame(cAt: unknown, sAt: number = Date.now()): PongFrame {
  const c = Number(cAt)
  const s = Number(sAt)
  return {
    t: 'pong',
    cAt: Number.isFinite(c) ? c : 0,
    sAt: Number.isFinite(s) ? Math.round(s) : Date.now(),
  }
}

export function parsePongFrame(raw: unknown): PongFrame | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const o = raw as Record<string, unknown>
  if (o.t !== 'pong') return null
  if (typeof o.cAt !== 'number' || typeof o.sAt !== 'number') return null
  if (!Number.isFinite(o.cAt) || !Number.isFinite(o.sAt) || o.sAt <= 0) return null
  return { t: 'pong', cAt: o.cAt, sAt: o.sAt }
}

export class ClockSyncTracker {
  private readonly maxRttMs: number
  private readonly rttAlpha: number
  private readonly maxStepMs: number
  private readonly nowFn: () => number
  private readonly domains = new Map<string, ClockDomainState>()

  constructor(opts: ClockSyncOptions = {}) {
    const maxRtt = Number(opts.maxRttMs)
    const alpha = Number(opts.rttAlpha)
    const maxStep = Number(opts.maxStepMs)
    this.maxRttMs = Number.isFinite(maxRtt) && maxRtt > 0 ? maxRtt : 10_000
    this.rttAlpha = Number.isFinite(alpha) ? Math.max(0.05, Math.min(1, alpha)) : 0.35
    this.maxStepMs = Number.isFinite(maxStep) && maxStep > 0 ? Math.max(10, maxStep) : 150
    this.nowFn = opts.now ?? (() => Date.now())
  }

  private ensure(domain: ClockDomain): ClockDomainState {
    const key = String(domain || 'ws')
    let st = this.domains.get(key)
    if (!st) {
      st = { synced: false, rttMs: null, offsetMs: 0, samples: 0, lastSyncAt: 0 }
      this.domains.set(key, st)
    }
    return st
  }

  /**
   * Record a `pong` sample (or HTTP `{ now }` response) for a clock domain.
   * Returns `{ accepted, rttMs, offsetMs }`.
   */
  recordSample(
    domain: ClockDomain,
    cAt: number,
    sAt: number,
    receivedAt?: number,
  ): { accepted: boolean; rttMs: number; offsetMs: number } {
    const now = receivedAt ?? this.nowFn()
    const key = String(domain || 'ws')
    if (!Number.isFinite(cAt) || !Number.isFinite(sAt) || !Number.isFinite(now)) {
      const existing = this.domains.get(key)
      return { accepted: false, rttMs: existing?.rttMs ?? 0, offsetMs: existing?.offsetMs ?? 0 }
    }
    const rawRtt = now - cAt
    if (rawRtt < 0 || rawRtt > this.maxRttMs) {
      const existing = this.domains.get(key)
      return { accepted: false, rttMs: rawRtt, offsetMs: existing?.offsetMs ?? 0 }
    }
    const st = this.ensure(key)
    const rawOffset = sAt + rawRtt / 2 - now
    if (!st.synced) {
      st.synced = true
      st.rttMs = Math.round(rawRtt)
      st.offsetMs = Math.round(rawOffset)
    } else {
      const prevRtt = st.rttMs ?? rawRtt
      st.rttMs = Math.round(prevRtt * (1 - this.rttAlpha) + rawRtt * this.rttAlpha)
      // Slew/clamp offset jumps so a single asymmetric Wi-Fi jitter spike cannot break TTL checks
      const delta = rawOffset - st.offsetMs
      const clampedDelta = Math.max(-this.maxStepMs, Math.min(this.maxStepMs, delta))
      st.offsetMs = Math.round(st.offsetMs + clampedDelta * 0.5)
    }
    st.samples++
    st.lastSyncAt = now
    return { accepted: true, rttMs: st.rttMs, offsetMs: st.offsetMs }
  }

  /** Estimate current remote server time in the requested clock domain. */
  syncedNow(domain: ClockDomain, localNow?: number): number {
    const now = localNow ?? this.nowFn()
    const st = this.domains.get(String(domain || 'ws'))
    return st && st.synced ? Math.round(now + st.offsetMs) : Math.round(now)
  }

  getState(domain: ClockDomain): ClockDomainState {
    const st = this.domains.get(String(domain || 'ws'))
    return st ? { ...st } : { synced: false, rttMs: null, offsetMs: 0, samples: 0, lastSyncAt: 0 }
  }

  reset(domain?: ClockDomain): void {
    if (domain === undefined) this.domains.clear()
    else this.domains.delete(String(domain || 'ws'))
  }
}
