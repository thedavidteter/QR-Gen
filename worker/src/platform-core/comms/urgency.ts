/**
 * urgency.ts — Shared fleet SMS urgency & free-channel-first policy (MIT).
 *
 * Zero-dependency, pure ES2022 policy module shared across Set & Signal Workers:
 *   - Push -> Email first for non-urgent operator notices (never SMS)
 *   - Explicit allowlist for SMS wire failures allowed to fall back to email
 *   - GSM-7 inspection, sanitization, and segment estimation
 *   - Deduplicated email-first notification runner
 */

export type NotificationUrgency = 'urgent' | 'normal' | 'digest'

export type NotificationAudience = 'operator' | 'guest' | 'auth'

export interface NotificationChannelPlan {
  primary: 'push' | 'email' | 'sms'
  fallback: 'email' | 'sms' | 'none'
  smsAllowed: boolean
  reason: string
}

export function routeNotificationChannel(input: {
  audience: NotificationAudience
  urgency?: NotificationUrgency
  typed?: boolean
}): NotificationChannelPlan {
  const { audience, urgency, typed } = input
  if (audience === 'operator' && urgency !== 'urgent' && !typed) {
    return {
      primary: 'push',
      fallback: 'email',
      smsAllowed: false,
      reason: 'non_urgent_operator_notice',
    }
  }
  if (audience === 'operator' && (urgency === 'urgent' || typed)) {
    return {
      primary: 'push',
      fallback: 'sms',
      smsAllowed: true,
      reason: 'urgent_operator_alert',
    }
  }
  if (audience === 'auth') {
    return {
      primary: 'sms',
      fallback: 'email',
      smsAllowed: true,
      reason: 'auth_credential',
    }
  }
  return {
    primary: 'email',
    fallback: 'sms',
    smsAllowed: true,
    reason: 'guest_notification',
  }
}

/**
 * Wire-level SMS failure reasons where falling back to email is permitted.
 * Explicitly excludes 'opted-out', 'forgotten', 'consent-unreadable',
 * 'holiday-blackout', and 'sms-dedupe'.
 */
export const SMS_WIRE_FALLBACK_REASONS: readonly string[] = Object.freeze([
  'no-number',
  'no-consent',
  'sms-not-configured',
  'send-failed',
  'cooldown',
  'not-on-plan',
  'texts-cap',
  'no-sender',
  'sms-paused',
  'sms-urgent-only',
  'sms-daily-cap',
  'sms-monthly-cap',
  'sms-rate-limit',
  'sms-too-long',
])

const SMS_WIRE_FALLBACK_SET = new Set<string>(SMS_WIRE_FALLBACK_REASONS)

export function mayFallBackToEmail(
  out: { sent?: boolean; reason?: string } | null | undefined,
): boolean {
  if (!out || out.sent) return false
  return SMS_WIRE_FALLBACK_SET.has(String(out.reason || ''))
}

const GSM7_BASIC_CHARS =
  '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà'
const GSM7_EXTENDED_CHARS = '^{}\\[~]|€'

const GSM7_BASIC_SET = new Set<string>([...GSM7_BASIC_CHARS])
const GSM7_EXTENDED_SET = new Set<string>([...GSM7_EXTENDED_CHARS])

export function isGsm7(text: string): boolean {
  for (const ch of text) {
    if (!GSM7_BASIC_SET.has(ch) && !GSM7_EXTENDED_SET.has(ch)) return false
  }
  return true
}

export function sanitizeGsm7(text: string): string {
  const normalized = String(text ?? '')
    .replace(/[\u2018\u2019\u201A\u201B\u2032]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F\u2033]/g, '"')
    .replace(/[\u2013\u2014\u2015\u2212]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u00A0/g, ' ')
    .replace(/[\u2022\u00B7]/g, '-')
    .replace(/\u00D7/g, 'x')
    .replace(/[\u2190-\u21FF]/g, '->')

  let filtered = ''
  for (const ch of normalized) {
    if (GSM7_BASIC_SET.has(ch) || GSM7_EXTENDED_SET.has(ch)) {
      filtered += ch
    }
  }
  return filtered
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .trim()
}

export function estimateSmsSegments(text: string): {
  encoding: 'GSM-7' | 'UCS-2'
  units: number
  segments: number
} {
  if (text.length === 0) {
    return { encoding: 'GSM-7', units: 0, segments: 0 }
  }
  if (isGsm7(text)) {
    let units = 0
    for (const ch of text) {
      units += GSM7_EXTENDED_SET.has(ch) ? 2 : 1
    }
    const segments = units <= 160 ? 1 : Math.ceil(units / 153)
    return { encoding: 'GSM-7', units, segments }
  }
  const units = text.length
  const segments = units <= 70 ? 1 : Math.ceil(units / 67)
  return { encoding: 'UCS-2', units, segments }
}

export function extractBareEmail(raw: unknown): string {
  if (raw == null) return ''
  const str = String(raw).trim()
  if (!str) return ''
  const angled = str.match(/<([^>]*)>/)
  const addr = (angled ? angled[1] : str).trim().toLowerCase()
  return addr
}

/**
 * Notify recipients via Push first, falling back to Email on miss or error.
 * Never sends SMS.
 */
export async function notifyEmailFirst(deps: {
  recipients: string[]
  sendPush?: (email: string) => Promise<number | boolean>
  sendEmail: (email: string) => Promise<boolean>
}): Promise<{ delivered: number; viaPush: number; viaEmail: number }> {
  const unique = new Set<string>()
  for (const raw of deps.recipients) {
    const email = extractBareEmail(raw)
    if (email) unique.add(email)
  }

  let delivered = 0
  let viaPush = 0
  let viaEmail = 0

  for (const email of unique) {
    if (deps.sendPush) {
      let pushRes: number | boolean = false
      try {
        pushRes = await deps.sendPush(email)
      } catch {
        pushRes = false
      }
      if (pushRes === true || (typeof pushRes === 'number' && pushRes > 0)) {
        viaPush += 1
        delivered += 1
        continue
      }
    }

    let emailOk = false
    try {
      emailOk = Boolean(await deps.sendEmail(email))
    } catch {
      emailOk = false
    }
    if (emailOk) {
      viaEmail += 1
      delivered += 1
    }
  }

  return { delivered, viaPush, viaEmail }
}
