/**
 * integrations/calendar-ics.ts — RFC 5545 iCalendar (.ics) & webcal:// feed generator (MIT).
 * Zero dependencies, ES2020-safe, no DOM globals. Works in Apple Calendar, Google Calendar, Outlook.
 */

export interface CalendarEventInput {
  uid: string
  summary: string
  startIso: string
  endIso?: string
  durationMinutes?: number
  description?: string
  location?: string
  url?: string
  status?: 'CONFIRMED' | 'TENTATIVE' | 'CANCELLED'
  organizerName?: string
  organizerEmail?: string
  categories?: ReadonlyArray<string>
}

export interface CalendarIcsOptions {
  calendarName: string
  prodId?: string
  events: ReadonlyArray<CalendarEventInput>
  refreshMinutes?: number
  description?: string
}

function escapeIcsText(value: string): string {
  return String(value || '')
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
}

function formatUtcStamp(date: Date): string {
  const pad = (n: number): string => String(n).padStart(2, '0')
  return (
    String(date.getUTCFullYear()) +
    pad(date.getUTCMonth() + 1) +
    pad(date.getUTCDate()) +
    'T' +
    pad(date.getUTCHours()) +
    pad(date.getUTCMinutes()) +
    pad(date.getUTCSeconds()) +
    'Z'
  )
}

/** Fold an RFC 5545 content line at 75 UTF-8 octets without splitting multi-byte chars. */
export function foldIcsLine(line: string): string {
  const encoder = new TextEncoder()
  if (encoder.encode(line).length <= 75) return line
  const parts: string[] = []
  let current = ''
  let bytes = 0
  let limit = 75
  for (const ch of line) {
    const chBytes = encoder.encode(ch).length
    if (bytes + chBytes > limit && current.length > 0) {
      parts.push(current)
      current = ' ' + ch
      bytes = 1 + chBytes
      limit = 75
    } else {
      current += ch
      bytes += chBytes
    }
  }
  if (current) parts.push(current)
  return parts.join('\r\n')
}

/** Convert an https:// calendar URL to a subscribable webcal:// URL. */
export function toWebcalUrl(httpsUrl: string): string {
  return String(httpsUrl || '').trim().replace(/^https?:\/\//i, 'webcal://')
}

/** Render an RFC 5545 calendar document using CRLF endings and 75-octet folding. */
export function renderCalendarIcs(opts: CalendarIcsOptions): string {
  const prodId = opts.prodId || '-//Set & Signal//Ecosystem Calendar 1.0//EN'
  const refreshMins = Math.max(15, Math.round(opts.refreshMinutes ?? 60))
  const refreshIso = refreshMins % 60 === 0 ? `PT${refreshMins / 60}H` : `PT${refreshMins}M`
  const nowStamp = formatUtcStamp(new Date())

  const rawLines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:${prodId}`,
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(opts.calendarName)}`,
    `REFRESH-INTERVAL;VALUE=DURATION:${refreshIso}`,
    `X-PUBLISHED-TTL:${refreshIso}`,
  ]
  if (opts.description) {
    rawLines.push(`X-WR-CALDESC:${escapeIcsText(opts.description)}`)
  }

  for (let i = 0; i < opts.events.length; i++) {
    const ev = opts.events[i]
    if (!ev) continue
    const startMs = Date.parse(ev.startIso)
    if (!Number.isFinite(startMs)) continue
    const startDate = new Date(startMs)
    const endMs = ev.endIso && Number.isFinite(Date.parse(ev.endIso))
      ? Date.parse(ev.endIso)
      : startMs + Math.max(15, ev.durationMinutes ?? 120) * 60_000
    const endDate = new Date(endMs)

    rawLines.push(
      'BEGIN:VEVENT',
      `UID:${escapeIcsText(ev.uid)}`,
      `DTSTAMP:${nowStamp}`,
      `DTSTART:${formatUtcStamp(startDate)}`,
      `DTEND:${formatUtcStamp(endDate)}`,
      `SUMMARY:${escapeIcsText(ev.summary)}`,
    )
    if (ev.status) rawLines.push(`STATUS:${ev.status}`)
    if (ev.description) rawLines.push(`DESCRIPTION:${escapeIcsText(ev.description)}`)
    if (ev.location) rawLines.push(`LOCATION:${escapeIcsText(ev.location)}`)
    if (ev.url) rawLines.push(`URL:${ev.url.replace(/[\r\n]/g, '')}`)
    if (ev.organizerEmail) {
      const cn = ev.organizerName ? `;CN=${escapeIcsText(ev.organizerName)}` : ''
      rawLines.push(`ORGANIZER${cn}:mailto:${ev.organizerEmail.replace(/[\r\n]/g, '')}`)
    }
    if (ev.categories && ev.categories.length > 0) {
      rawLines.push(`CATEGORIES:${ev.categories.map((c) => escapeIcsText(c)).join(',')}`)
    }
    rawLines.push('END:VEVENT')
  }

  rawLines.push('END:VCALENDAR')
  return rawLines.map(foldIcsLine).join('\r\n') + '\r\n'
}

/** Wrap rendered ICS text in an HTTP Response suitable for download or webcal subscription. */
export function icsResponse(ics: string, filename = 'calendar.ics', cacheSeconds = 300): Response {
  const safeName = String(filename || 'calendar.ics').replace(/[^a-zA-Z0-9._-]/g, '-')
  return new Response(ics, {
    status: 200,
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': `inline; filename="${safeName}"`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': `public, max-age=${Math.max(0, Math.round(cacheSeconds))}`,
    },
  })
}
