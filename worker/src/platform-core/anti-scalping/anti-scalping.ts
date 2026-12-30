/**
 * anti-scalping.ts — Pure zero-dependency anti-scalping policies, HMAC rotating
 * QR tokens, delayed barcode reveal, cumulative buyer limits, order risk
 * scoring, self-return/exchange rules, Turnstile verification, and KV rate limiting (MIT).
 *
 * All functions work identically in Cloudflare Workers, Node 22+, and browsers.
 * Supports both OpenTix (`TIX-0001`) and Set & Signal Hub (`SS-0001`) ticket serials.
 */

export interface AntiScalpKvLike {
  get(key: string): Promise<string | null>
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>
}

export type SelfReturnMode = 'exchange_or_credit' | 'exchange_only' | 'credit_only'
export type OrderRiskLevel = 'low' | 'review' | 'high'

export interface AntiScalpConfig {
  transfersEnabled: boolean
  transferCutoffHours: number
  rotatingQrEnabled: boolean
  qrStepSeconds: number
  qrRevealHoursBefore: number
  requireIdCheck: boolean
  partyMustEnterTogether: boolean
  maxTicketsPerBuyer: number
  selfReturnEnabled: boolean
  selfReturnCutoffHours: number
  selfReturnMode: SelfReturnMode
  waitlistHoldMinutes: number
  turnstileRequired: boolean
  /** Hex secret used to sign rotating QR tokens. Never expose on public endpoints. */
  qrSecret: string | null
}

/** Public-safe subset of AntiScalpConfig (strips `qrSecret`). */
export type PublicAntiScalpPolicy = Omit<AntiScalpConfig, 'qrSecret'>

export const ROTATING_QR_PREFIX = 'OTX1'
export const DEFAULT_QR_STEP_SECONDS = 30
export const TICKET_SERIAL_RE = /^[A-Z0-9]{2,8}-\d{3,}$/

export const DEFAULT_ANTI_SCALP_CONFIG: AntiScalpConfig = {
  transfersEnabled: true,
  transferCutoffHours: 0,
  rotatingQrEnabled: false,
  qrStepSeconds: DEFAULT_QR_STEP_SECONDS,
  qrRevealHoursBefore: 0,
  requireIdCheck: false,
  partyMustEnterTogether: false,
  maxTicketsPerBuyer: 0,
  selfReturnEnabled: false,
  selfReturnCutoffHours: 24,
  selfReturnMode: 'exchange_or_credit',
  waitlistHoldMinutes: 120,
  turnstileRequired: false,
  qrSecret: null,
}

const DISPOSABLE_DOMAINS = new Set([
  'mailinator.com',
  'guerrillamail.com',
  '10minutemail.com',
  'tempmail.com',
  'trashmail.com',
  'yopmail.com',
  'throwawaymail.com',
  'getnada.com',
  'sharklasers.com',
])

/** Normalize OpenTix (`TIX-0001`) or Hub (`SS-0001`) ticket serials. */
export function normalizeTicketSerial(raw: unknown): string {
  const s = String(raw ?? '').trim().toUpperCase()
  return TICKET_SERIAL_RE.test(s) ? s : ''
}

function clampInt(val: unknown, fallback: number, min: number, max: number): number {
  const n = Number(val)
  if (!Number.isFinite(n)) return fallback
  return Math.max(min, Math.min(max, Math.round(n)))
}

function normalizeReturnMode(val: unknown, fallback: SelfReturnMode): SelfReturnMode {
  if (val === 'exchange_only' || val === 'credit_only' || val === 'exchange_or_credit') return val
  return fallback
}

export function generateQrSecret(): string {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

/** Parse and normalize `anti_scalp_json` (accepts string JSON, partial object, or null). */
export function normalizeAntiScalpConfig(
  raw: string | Partial<AntiScalpConfig> | null | undefined,
  base: AntiScalpConfig = DEFAULT_ANTI_SCALP_CONFIG,
): AntiScalpConfig {
  let obj: Partial<AntiScalpConfig> = {}
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        obj = parsed as Partial<AntiScalpConfig>
      }
    } catch {
      obj = {}
    }
  } else if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    obj = raw
  }

  const rotatingQrEnabled = obj.rotatingQrEnabled !== undefined ? Boolean(obj.rotatingQrEnabled) : base.rotatingQrEnabled
  let qrSecret = typeof obj.qrSecret === 'string' && /^[0-9a-f]{16,128}$/i.test(obj.qrSecret.trim())
    ? obj.qrSecret.trim().toLowerCase()
    : base.qrSecret
  if (rotatingQrEnabled && !qrSecret) {
    qrSecret = generateQrSecret()
  }

  return {
    transfersEnabled: obj.transfersEnabled !== undefined ? Boolean(obj.transfersEnabled) : base.transfersEnabled,
    transferCutoffHours: clampInt(obj.transferCutoffHours, base.transferCutoffHours, 0, 168),
    rotatingQrEnabled,
    qrStepSeconds: clampInt(obj.qrStepSeconds, base.qrStepSeconds, 15, 300),
    qrRevealHoursBefore: clampInt(obj.qrRevealHoursBefore, base.qrRevealHoursBefore, 0, 720),
    requireIdCheck: obj.requireIdCheck !== undefined ? Boolean(obj.requireIdCheck) : base.requireIdCheck,
    partyMustEnterTogether: obj.partyMustEnterTogether !== undefined ? Boolean(obj.partyMustEnterTogether) : base.partyMustEnterTogether,
    maxTicketsPerBuyer: clampInt(obj.maxTicketsPerBuyer, base.maxTicketsPerBuyer, 0, 50),
    selfReturnEnabled: obj.selfReturnEnabled !== undefined ? Boolean(obj.selfReturnEnabled) : base.selfReturnEnabled,
    selfReturnCutoffHours: clampInt(obj.selfReturnCutoffHours, base.selfReturnCutoffHours, 0, 720),
    selfReturnMode: normalizeReturnMode(obj.selfReturnMode, base.selfReturnMode),
    waitlistHoldMinutes: clampInt(obj.waitlistHoldMinutes, base.waitlistHoldMinutes, 10, 24 * 60),
    turnstileRequired: obj.turnstileRequired !== undefined ? Boolean(obj.turnstileRequired) : base.turnstileRequired,
    qrSecret,
  }
}

export function serializeAntiScalpConfig(config: AntiScalpConfig): string {
  return JSON.stringify(normalizeAntiScalpConfig(config))
}

export function publicAntiScalpPolicy(config: AntiScalpConfig): PublicAntiScalpPolicy {
  const { qrSecret: _secret, ...rest } = config
  return rest
}

// ── Rotating QR Tokens (HMAC-SHA256 via Web Crypto) ──────────────────────────

function hexShort(buf: ArrayBuffer, chars = 12): string {
  const bytes = new Uint8Array(buf)
  let out = ''
  for (let i = 0; i < bytes.length && out.length < chars; i++) {
    out += bytes[i]!.toString(16).padStart(2, '0')
  }
  return out.slice(0, chars).toUpperCase()
}

function timingSafeStrEq(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

async function hmacTag(secret: string, message: string): Promise<string> {
  const enc = new TextEncoder()
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(message))
  return hexShort(sig, 12)
}

export function isRotatingQrPayload(raw: unknown): boolean {
  return typeof raw === 'string' && raw.trim().toUpperCase().startsWith(`${ROTATING_QR_PREFIX}.`)
}

export function extractQrSerial(raw: unknown): string {
  const s = String(raw ?? '').trim().toUpperCase()
  if (!s) return ''
  if (s.startsWith(`${ROTATING_QR_PREFIX}.`)) {
    const parts = s.split('.')
    if (parts.length === 4 && parts[1]) return normalizeTicketSerial(parts[1])
    return ''
  }
  return normalizeTicketSerial(s)
}

/**
 * Compute a compact rotating QR token: `OTX1.<SERIAL>.<bucket>.<SIG12>`.
 * Fits cleanly in QR Version 3–4 for instant phone-to-door camera scanning.
 */
export async function computeRotatingQrToken(
  secret: string,
  serial: string,
  nowMs = Date.now(),
  stepSeconds = DEFAULT_QR_STEP_SECONDS,
): Promise<{ token: string; bucket: number; expiresAt: string; stepSeconds: number }> {
  const cleanSerial = normalizeTicketSerial(serial)
  const step = clampInt(stepSeconds, DEFAULT_QR_STEP_SECONDS, 15, 300)
  const bucket = Math.floor(nowMs / (step * 1000))
  const sig = await hmacTag(secret, `${ROTATING_QR_PREFIX}:${cleanSerial}:${bucket}`)
  const expiresMs = (bucket + 1) * step * 1000
  return {
    token: `${ROTATING_QR_PREFIX}.${cleanSerial}.${bucket}.${sig}`,
    bucket,
    expiresAt: new Date(expiresMs).toISOString(),
    stepSeconds: step,
  }
}

export interface VerifyQrResult {
  ok: boolean
  serial: string
  mode: 'rotating' | 'static'
  reason?: 'invalid_format' | 'bad_signature' | 'expired' | 'static_disallowed'
}

/**
 * Verify a scanned QR payload (either `OTX1.<SERIAL>.<bucket>.<SIG12>` or static serial).
 * When `requireRotating` is true, plain static serials are rejected unless caller passes `allowManualSerial`.
 */
export async function verifyRotatingQrToken(opts: {
  secret: string | null
  payload: unknown
  requireRotating: boolean
  allowManualSerial?: boolean
  nowMs?: number
  stepSeconds?: number
  windowSteps?: number
}): Promise<VerifyQrResult> {
  const raw = String(opts.payload ?? '').trim().toUpperCase()
  if (!raw) return { ok: false, serial: '', mode: 'static', reason: 'invalid_format' }

  if (!raw.startsWith(`${ROTATING_QR_PREFIX}.`)) {
    const serial = normalizeTicketSerial(raw)
    if (!serial) return { ok: false, serial: '', mode: 'static', reason: 'invalid_format' }
    if (opts.requireRotating && !opts.allowManualSerial) {
      return { ok: false, serial, mode: 'static', reason: 'static_disallowed' }
    }
    return { ok: true, serial, mode: 'static' }
  }

  const parts = raw.split('.')
  if (parts.length !== 4) return { ok: false, serial: '', mode: 'rotating', reason: 'invalid_format' }
  const serial = normalizeTicketSerial(parts[1])
  const bucket = Number(parts[2])
  const providedSig = parts[3]!
  if (!serial || !Number.isInteger(bucket) || bucket < 0 || !/^[0-9A-F]{12}$/.test(providedSig)) {
    return { ok: false, serial, mode: 'rotating', reason: 'invalid_format' }
  }
  if (!opts.secret) {
    return { ok: false, serial, mode: 'rotating', reason: 'bad_signature' }
  }

  const step = clampInt(opts.stepSeconds, DEFAULT_QR_STEP_SECONDS, 15, 300)
  const windowSteps = clampInt(opts.windowSteps, 1, 0, 5)
  const nowBucket = Math.floor((opts.nowMs ?? Date.now()) / (step * 1000))
  const expected = await hmacTag(opts.secret, `${ROTATING_QR_PREFIX}:${serial}:${bucket}`)
  if (!timingSafeStrEq(expected, providedSig)) {
    return { ok: false, serial, mode: 'rotating', reason: 'bad_signature' }
  }
  if (Math.abs(nowBucket - bucket) > windowSteps) {
    return { ok: false, serial, mode: 'rotating', reason: 'expired' }
  }
  return { ok: true, serial, mode: 'rotating' }
}

// ── Delayed Barcode Delivery ─────────────────────────────────────────────────

export interface QrRevealStatus {
  revealed: boolean
  revealAt: string | null
  msRemaining: number
}

export function evaluateQrReveal(
  event: { doorsAt?: string | null; startsAt: string },
  policy: Pick<AntiScalpConfig, 'qrRevealHoursBefore'>,
  nowMs = Date.now(),
): QrRevealStatus {
  const hours = clampInt(policy.qrRevealHoursBefore, 0, 0, 720)
  if (hours <= 0) return { revealed: true, revealAt: null, msRemaining: 0 }
  const anchorRaw = event.doorsAt || event.startsAt
  const anchorMs = Date.parse(anchorRaw)
  if (!Number.isFinite(anchorMs)) return { revealed: true, revealAt: null, msRemaining: 0 }
  const revealMs = anchorMs - hours * 3600_000
  if (nowMs >= revealMs) return { revealed: true, revealAt: new Date(revealMs).toISOString(), msRemaining: 0 }
  return {
    revealed: false,
    revealAt: new Date(revealMs).toISOString(),
    msRemaining: revealMs - nowMs,
  }
}

// ── Transfer & Cutoff Policy ─────────────────────────────────────────────────

export function evaluateTransferPolicy(
  event: { doorsAt?: string | null; startsAt: string },
  tierTransferable: boolean,
  policy: Pick<AntiScalpConfig, 'transfersEnabled' | 'transferCutoffHours'>,
  nowMs = Date.now(),
): string | null {
  if (!policy.transfersEnabled) {
    return 'Transfers are disabled for this event. Use official box-office return or bring the matching ID to the door.'
  }
  if (!tierTransferable) {
    return 'This ticket tier is non-transferable and tied to the original buyer.'
  }
  const cutoffHrs = clampInt(policy.transferCutoffHours, 0, 0, 168)
  if (cutoffHrs > 0) {
    const anchorMs = Date.parse(event.doorsAt || event.startsAt)
    if (Number.isFinite(anchorMs) && nowMs >= anchorMs - cutoffHrs * 3600_000) {
      return `Transfers closed ${cutoffHrs}h before doors.`
    }
  }
  return null
}

// ── Cumulative Per-Buyer Purchase Limit ──────────────────────────────────────

export function evaluateBuyerTicketLimit(
  existingTickets: number,
  requestedSeats: number,
  maxTicketsPerBuyer: number,
): string | null {
  const cap = clampInt(maxTicketsPerBuyer, 0, 0, 50)
  if (cap <= 0) return null
  const existing = Math.max(0, Math.floor(existingTickets))
  const req = Math.max(0, Math.floor(requestedSeats))
  if (existing + req > cap) {
    const left = Math.max(0, cap - existing)
    return left === 0
      ? `Ticket limit reached: max ${cap} tickets per buyer for this event.`
      : `Ticket limit exceeded: max ${cap} tickets per buyer (${left} remaining for this account).`
  }
  return null
}

// ── Self-Service Return / Face-Value Exchange Policy ─────────────────────────

export function evaluateSelfReturn(
  ticket: { status: string; paidBy: string },
  event: { status: string; doorsAt?: string | null; startsAt: string },
  policy: Pick<AntiScalpConfig, 'selfReturnEnabled' | 'selfReturnCutoffHours' | 'selfReturnMode'>,
  nowMs = Date.now(),
): { allowed: boolean; reason?: string; allowedModes: Array<'exchange' | 'credit'> } {
  const allowedModes: Array<'exchange' | 'credit'> =
    policy.selfReturnMode === 'exchange_only'
      ? ['exchange']
      : policy.selfReturnMode === 'credit_only'
        ? ['credit']
        : ['exchange', 'credit']

  if (!policy.selfReturnEnabled) {
    return { allowed: false, reason: 'Self-service returns are not enabled for this event.', allowedModes }
  }
  if (ticket.status !== 'valid') {
    return { allowed: false, reason: 'Only active, unused tickets can be returned.', allowedModes }
  }
  if (ticket.paidBy === 'comp') {
    return { allowed: false, reason: 'Complimentary guest-list tickets cannot be returned for credit.', allowedModes }
  }
  if (event.status === 'cancelled') {
    return { allowed: false, reason: 'This event has been cancelled.', allowedModes }
  }
  const cutoffHrs = clampInt(policy.selfReturnCutoffHours, 24, 0, 720)
  const anchorMs = Date.parse(event.doorsAt || event.startsAt)
  if (Number.isFinite(anchorMs) && nowMs >= anchorMs - cutoffHrs * 3600_000) {
    return {
      allowed: false,
      reason: cutoffHrs > 0
        ? `Self-service returns closed ${cutoffHrs}h before doors.`
        : 'This event has already started.',
      allowedModes,
    }
  }
  return { allowed: true, allowedModes }
}

// ── Order Audit & Broker Risk Scoring ────────────────────────────────────────

export interface OrderRiskAssessment {
  score: number
  level: OrderRiskLevel
  flags: string[]
}

export function assessOrderRisk(input: {
  email: string
  ip?: string | null
  billingPostal?: string | null
  totalSeats: number
  priorOrdersSameIp?: number
  priorOrdersSameEmail?: number
  priorOrdersSamePostal?: number
  distinctEmailsSameIp?: number
  maxTicketsPerBuyer?: number
}): OrderRiskAssessment {
  let score = 0
  const flags: string[] = []
  const email = String(input.email || '').trim().toLowerCase()
  const domain = email.includes('@') ? email.split('@')[1] || '' : ''
  if (domain && DISPOSABLE_DOMAINS.has(domain)) {
    score += 35
    flags.push('disposable_email')
  }
  const local = email.includes('@') ? email.split('@')[0] || '' : ''
  if (local.includes('+') && (input.priorOrdersSameIp || 0) >= 1) {
    score += 20
    flags.push('email_plus_alias')
  }
  if (input.ip && (input.priorOrdersSameIp || 0) >= 2) {
    score += 30
    flags.push('high_ip_velocity')
  }
  if (input.ip && (input.distinctEmailsSameIp || 0) >= 2) {
    score += 35
    flags.push('multi_email_same_ip')
  }
  if ((input.priorOrdersSameEmail || 0) >= 2) {
    score += 20
    flags.push('repeat_orders_email')
  }
  if (input.billingPostal && (input.priorOrdersSamePostal || 0) >= 3) {
    score += 25
    flags.push('high_postal_velocity')
  }
  const maxPer = clampInt(input.maxTicketsPerBuyer, 0, 0, 50)
  if (input.totalSeats >= 6 && (maxPer === 0 || input.totalSeats >= maxPer)) {
    score += 20
    flags.push('bulk_order')
  }
  score = Math.min(100, score)
  const level: OrderRiskLevel = score >= 60 ? 'high' : score >= 30 ? 'review' : 'low'
  return { score, level, flags }
}

// ── Anti-Bot Turnstile Verification & KV Rate Limiting ───────────────────────

export async function verifyTurnstileToken(opts: {
  secret?: string
  token?: unknown
  ip?: string | null
  required?: boolean
  fetchFn?: typeof fetch
}): Promise<{ ok: boolean; skipped?: boolean; error?: string }> {
  const secret = String(opts.secret || '').trim()
  if (!secret) {
    return { ok: true, skipped: true }
  }
  const token = String(opts.token ?? '').trim()
  if (!token) {
    return opts.required
      ? { ok: false, error: 'Bot verification is required. Please refresh and try again.' }
      : { ok: true, skipped: true }
  }
  const doFetch = opts.fetchFn || fetch
  try {
    const form = new URLSearchParams()
    form.set('secret', secret)
    form.set('response', token)
    if (opts.ip) form.set('remoteip', opts.ip)
    const res = await doFetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
    })
    if (!res.ok) return { ok: false, error: 'Bot verification unavailable.' }
    const data = (await res.json()) as { success?: boolean }
    return data.success === true
      ? { ok: true }
      : { ok: false, error: 'Bot verification failed. Please retry.' }
  } catch {
    return { ok: false, error: 'Bot verification error.' }
  }
}

export async function checkRateLimit(
  kv: AntiScalpKvLike | undefined,
  key: string,
  maxHits: number,
  windowSec: number,
): Promise<{ ok: boolean; count: number; limit: number }> {
  if (!kv) return { ok: true, count: 0, limit: maxHits }
  const safeWindow = Math.max(1, Math.floor(Number(windowSec) || 60))
  const bucket = Math.floor(Date.now() / (safeWindow * 1000))
  const fullKey = `rl:${key}:${bucket}`
  try {
    const raw = await kv.get(fullKey)
    const count = (Number(raw) || 0) + 1
    await kv.put(fullKey, String(count), { expirationTtl: Math.max(60, safeWindow * 2) })
    return { ok: count <= maxHits, count, limit: maxHits }
  } catch {
    return { ok: true, count: 0, limit: maxHits }
  }
}
