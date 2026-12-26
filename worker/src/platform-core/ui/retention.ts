/**
 * ui/retention.ts — Ethical retention & anti-dark-pattern UX primitives (MIT).
 * Zero runtime dependencies, strict CSP safe, pure HTML escaping, no DOM globals.
 *
 * Includes:
 * - computeSmartEventDefaults(): smart Friday 20:00 local event defaults
 * - computeCompetitorFeeLoss(): honest mainstream platform junk-fee estimate
 * - computeRealSeatStakes(): honest CD6+CD8 seat & deadline stakes (never fabricated)
 * - computeStreakState(): real CD2+CD8 attendance/activity streak tracker
 * - computeProducerStakes(): CD1+CD2+CD8 producer fee savings, mastery & prep risks
 * - RETENTION_CSS: light/dark theme-aware CSS for goal-gradient & ownership bars
 * - renderGoalGradientHtml(): endowed-progress checklist with neutral dismiss
 * - renderOwnershipBarHtml(): "Your Work Is Yours" zero-hostage reciprocity bar
 * - auditDarkPatterns(): flags prechecked opt-ins, confirmshaming, fake urgency, hostage copy
 */

function escapeHtml(value: string): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function sanitizeRetentionHref(raw: string | undefined): string | null {
  if (!raw) return null
  const trimmed = String(raw).trim()
  if (!trimmed || /[\r\n\\\u0000-\u001f]/.test(trimmed)) return null
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed
  }
  const match = /^https?:\/\/([^/?#\s]+)(?:[/?#][^\s]*)?$/i.exec(trimmed)
  if (!match) return null
  const host = match[1]
  if (!host || host.includes('@')) return null
  return trimmed
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n)
}

function formatLocalDateTime(date: Date, hour: number, minute: number): string {
  return (
    `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}` +
    `T${pad2(hour)}:${pad2(minute)}`
  )
}

function detectTimezone(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
    return tz && typeof tz === 'string' ? tz : 'UTC'
  } catch {
    return 'UTC'
  }
}

export interface SmartEventDefaults {
  startsAtLocal: string
  doorsOpenLocal: string
  timezone: string
  priceCents: number
  capacity: number
  absorbFees: boolean
  marketingOptIn: false
}

/**
 * Compute calm, realistic default event settings from `now`:
 * - Next Friday at 20:00 local (or tonight at 20:00 if Friday before 17:00)
 * - Doors open at 19:00 local on the same date
 * - Detected IANA timezone
 * - priceCents: 2000, capacity: 100, absorbFees: true, marketingOptIn: false
 */
export function computeSmartEventDefaults(now?: Date): SmartEventDefaults {
  const base = now instanceof Date && !Number.isNaN(now.getTime()) ? now : new Date()
  const day = base.getDay() // 0 = Sun, ..., 5 = Fri, 6 = Sat
  let daysAhead: number
  if (day === 5) {
    daysAhead = base.getHours() < 17 ? 0 : 7
  } else {
    daysAhead = (5 - day + 7) % 7
  }

  const target = new Date(
    base.getFullYear(),
    base.getMonth(),
    base.getDate() + daysAhead,
    20,
    0,
    0,
    0,
  )

  return {
    startsAtLocal: formatLocalDateTime(target, 20, 0),
    doorsOpenLocal: formatLocalDateTime(target, 19, 0),
    timezone: detectTimezone(),
    priceCents: 2000,
    capacity: 100,
    absorbFees: true,
    marketingOptIn: false,
  }
}

function formatUsdCents(cents: number): string {
  const dollars = cents / 100
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(dollars)
  } catch {
    return `$${dollars.toFixed(2)}`
  }
}

export interface CompetitorFeeLoss {
  feeLossCents: number
  formattedLoss: string
  annual12ShowLossCents: number
}

/**
 * Estimate honest junk-fee loss on mainstream ticketing platforms (~18% + 179¢/ticket).
 * Clamps negative, NaN, and non-finite inputs cleanly to 0.
 */
export function computeCompetitorFeeLoss(faceCents: number, qty = 1): CompetitorFeeLoss {
  const safeFace = Number.isFinite(faceCents) && faceCents > 0 ? faceCents : 0
  const safeQty = Number.isFinite(qty) && qty > 0 ? Math.floor(qty) : 0
  if (safeFace === 0 || safeQty === 0) {
    return {
      feeLossCents: 0,
      formattedLoss: formatUsdCents(0),
      annual12ShowLossCents: 0,
    }
  }
  const perTicketFeeCents = Math.round(safeFace * 0.18 + 179)
  const feeLossCents = perTicketFeeCents * safeQty
  return {
    feeLossCents,
    formattedLoss: formatUsdCents(feeLossCents),
    annual12ShowLossCents: feeLossCents * 12,
  }
}

export interface RealSeatStakesInput {
  soldCount: number
  capacity: number
  salesEndAt?: string | null
  now?: Date
}

export interface RealSeatStakes {
  remaining: number
  fillPct: number
  seatMessage: string | null
  deadlineHours: number | null
  deadlineMessage: string | null
}

/**
 * Honest CD6+CD8 stakes for buyers:
 * - Emits seat pressure ONLY when real capacity > 0, remaining > 0, and (fillPct >= 60 or remaining <= 15).
 * - Emits deadline pressure ONLY when real salesEndAt is in the future within 48 hours.
 * - Returns null otherwise (never fabricates scarcity).
 */
export function computeRealSeatStakes(input: RealSeatStakesInput): RealSeatStakes | null {
  const safeCapacity =
    Number.isFinite(input.capacity) && input.capacity > 0 ? Math.floor(input.capacity) : 0
  const safeSold =
    Number.isFinite(input.soldCount) && input.soldCount > 0 ? Math.floor(input.soldCount) : 0
  const remaining = safeCapacity > 0 ? Math.max(0, safeCapacity - safeSold) : 0
  const fillPct = safeCapacity > 0 ? Math.min(100, Math.round((safeSold / safeCapacity) * 100)) : 0

  let seatMessage: string | null = null
  if (safeCapacity > 0 && remaining > 0 && (fillPct >= 60 || remaining <= 15)) {
    const noun = remaining === 1 ? 'ticket' : 'tickets'
    seatMessage =
      remaining <= 15
        ? `${remaining} ${noun} left of ${safeCapacity} (${fillPct}% claimed)`
        : `${fillPct}% claimed — ${remaining} of ${safeCapacity} ${noun} remaining`
  }

  let deadlineHours: number | null = null
  let deadlineMessage: string | null = null
  if (typeof input.salesEndAt === 'string' && input.salesEndAt.trim().length > 0) {
    const endMs = Date.parse(input.salesEndAt)
    const nowDate = input.now instanceof Date && !Number.isNaN(input.now.getTime()) ? input.now : new Date()
    const diffMs = endMs - nowDate.getTime()
    const maxMs = 48 * 60 * 60 * 1000
    if (Number.isFinite(endMs) && diffMs > 0 && diffMs <= maxMs) {
      const hours = Math.max(1, Math.ceil(diffMs / (60 * 60 * 1000)))
      deadlineHours = hours
      deadlineMessage =
        hours === 1
          ? 'Current ticket tier closes in under 1 hour'
          : `Current ticket tier closes in ${hours} hours`
    }
  }

  if (!seatMessage && !deadlineMessage) {
    return null
  }

  return {
    remaining,
    fillPct,
    seatMessage,
    deadlineHours,
    deadlineMessage,
  }
}

export type StreakTier = 'First-Timer' | 'Regular' | 'Front-Row Insider' | 'Scene Legend'

export interface StreakState {
  currentStreak: number
  bestStreak: number
  playedToday: boolean
  atRisk: boolean
  tier: StreakTier
  nextTierAt: number | null
}

function parseIsoDayIndex(raw: string): number | null {
  if (typeof raw !== 'string') return null
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw.trim())
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (month < 1 || month > 12 || day < 1 || day > 31) return null
  const ms = Date.UTC(year, month - 1, day)
  const check = new Date(ms)
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null
  }
  return Math.floor(ms / 86_400_000)
}

/**
 * Real CD2+CD8 streak tracker from ISO dates (`YYYY-MM-DD` or full ISO timestamps).
 * Deduplicates same-day entries, ignores invalid/future dates, and computes honest tier status.
 */
export function computeStreakState(
  datesIso: readonly string[],
  todayIso?: string,
): StreakState {
  const fallbackToday = new Date().toISOString().slice(0, 10)
  const todayIdx =
    (typeof todayIso === 'string' ? parseIsoDayIndex(todayIso) : null) ??
    (parseIsoDayIndex(fallbackToday) as number)

  const daySet = new Set<number>()
  if (Array.isArray(datesIso)) {
    for (const raw of datesIso) {
      const idx = parseIsoDayIndex(raw)
      if (idx !== null && idx <= todayIdx) {
        daySet.add(idx)
      }
    }
  }

  const playedToday = daySet.has(todayIdx)
  let currentStreak = 0
  if (playedToday || daySet.has(todayIdx - 1)) {
    let cursor = playedToday ? todayIdx : todayIdx - 1
    while (daySet.has(cursor)) {
      currentStreak += 1
      cursor -= 1
    }
  }

  const sortedDays = [...daySet].sort((a, b) => a - b)
  let bestStreak = 0
  let run = 0
  let prev: number | null = null
  for (const d of sortedDays) {
    if (prev !== null && d === prev + 1) run += 1
    else run = 1
    if (run > bestStreak) bestStreak = run
    prev = d
  }

  const atRisk = !playedToday && currentStreak > 0
  const tierScore = Math.max(currentStreak, bestStreak)
  let tier: StreakTier
  let nextTierAt: number | null
  if (tierScore >= 10) {
    tier = 'Scene Legend'
    nextTierAt = null
  } else if (tierScore >= 5) {
    tier = 'Front-Row Insider'
    nextTierAt = 10
  } else if (tierScore >= 2) {
    tier = 'Regular'
    nextTierAt = 5
  } else {
    tier = 'First-Timer'
    nextTierAt = 2
  }

  return {
    currentStreak,
    bestStreak,
    playedToday,
    atRisk,
    tier,
    nextTierAt,
  }
}

export type ProducerMasteryTier = 'New Producer' | 'Local Builder' | 'House Favorite' | 'Scene Fixture'

export interface ProducerRisk {
  id: string
  stake: string
  actionLabel: string
}

export interface ProducerStakesInput {
  showsRun: number
  totalTickets: number
  avgTicketCents?: number
  activeTools?: readonly string[]
  hasPoster?: boolean
  hasTiers?: boolean
  hasPromo?: boolean
  daysUntilShow?: number | null
}

export interface ProducerStakes {
  junkFeesDefeatedCents: number
  masteryTier: ProducerMasteryTier
  nextTierShows: number | null
  risks: ProducerRisk[]
}

/**
 * Compute producer CD1+CD2+CD8 stakes: estimated junk fees defeated vs mainstream platforms,
 * mastery tier progression, and honest prep risks tied to real missing setup.
 */
export function computeProducerStakes(input: ProducerStakesInput): ProducerStakes {
  const safeShows =
    Number.isFinite(input.showsRun) && input.showsRun > 0 ? Math.floor(input.showsRun) : 0
  const safeTickets =
    Number.isFinite(input.totalTickets) && input.totalTickets > 0
      ? Math.floor(input.totalTickets)
      : 0
  const avgTicketCents =
    typeof input.avgTicketCents === 'number' &&
    Number.isFinite(input.avgTicketCents) &&
    input.avgTicketCents > 0
      ? input.avgTicketCents
      : 2000

  const { feeLossCents: junkFeesDefeatedCents } = computeCompetitorFeeLoss(
    avgTicketCents,
    safeTickets,
  )

  let masteryTier: ProducerMasteryTier
  let nextTierShows: number | null
  if (safeShows >= 25) {
    masteryTier = 'Scene Fixture'
    nextTierShows = null
  } else if (safeShows >= 10) {
    masteryTier = 'House Favorite'
    nextTierShows = 25
  } else if (safeShows >= 3) {
    masteryTier = 'Local Builder'
    nextTierShows = 10
  } else {
    masteryTier = 'New Producer'
    nextTierShows = 3
  }

  const days =
    typeof input.daysUntilShow === 'number' && Number.isFinite(input.daysUntilShow)
      ? input.daysUntilShow
      : null
  const risks: ProducerRisk[] = []

  if (input.hasPoster === false) {
    const timing =
      days !== null && days >= 0 && days <= 7
        ? `Show is ${days === 0 ? 'today' : `in ${Math.ceil(days)}d`} without a poster — shared links get fewer clicks`
        : 'No event poster yet — social links look bare without artwork'
    risks.push({
      id: 'missing-poster',
      stake: timing,
      actionLabel: 'Create poster',
    })
  }

  if (input.hasTiers === false) {
    risks.push({
      id: 'missing-tiers',
      stake: 'Single price tier only — early fans cannot lock in a lower rate',
      actionLabel: 'Add ticket tiers',
    })
  }

  if (input.hasPromo === false) {
    risks.push({
      id: 'missing-promo',
      stake: 'No promo code or tracking link set — harder to see what fills the room',
      actionLabel: 'Set up promo',
    })
  }

  const toolCount = Array.isArray(input.activeTools) ? input.activeTools.length : 0
  if (days !== null && days >= 0 && days <= 3 && Array.isArray(input.activeTools) && toolCount === 0) {
    risks.push({
      id: 'unlinked-tools',
      stake: `Show is ${days === 0 ? 'today' : `in ${Math.ceil(days)}d`} with no companion tools linked yet`,
      actionLabel: 'Open toolbox',
    })
  }

  return {
    junkFeesDefeatedCents,
    masteryTier,
    nextTierShows,
    risks,
  }
}

/**
 * Light/dark theme-aware CSS for ethical retention components:
 * - .ss-goal-card (endowed-progress / goal-gradient card)
 * - .ss-goal-bar (accessible progress bar)
 * - .ss-goal-steps (step checklist with starter/done states & next CTA)
 * - .ss-own-bar ("Your Work Is Yours" zero-hostage reciprocity bar)
 */
export const RETENTION_CSS = `
.ss-goal-card {
  --ss-ret-bg: var(--ss-ui-surface, #ffffff);
  --ss-ret-alt: var(--ss-ui-surface-alt, #f3f1ec);
  --ss-ret-ink: var(--ss-ui-ink, #17150f);
  --ss-ret-muted: var(--ss-ui-muted, #57534a);
  --ss-ret-border: var(--ss-ui-border, rgba(23, 21, 15, 0.16));
  --ss-ret-accent: var(--ss-ui-accent, #ff6600);
  --ss-ret-accent-ink: var(--ss-ui-accent-ink, #ffffff);
  --ss-ret-done: #15803d;
  --ss-ret-done-bg: #f0fdf4;
  --ss-ret-done-border: rgba(21, 128, 61, 0.28);
  --ss-ret-focus: var(--ss-ui-focus, #2563eb);
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 20px;
  border-radius: 14px;
  border: 1px solid var(--ss-ret-border);
  background: var(--ss-ret-bg);
  color: var(--ss-ret-ink);
  min-width: 0;
  max-width: 100%;
}

.ss-goal-header {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px 16px;
  min-width: 0;
}

.ss-goal-heading {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  flex: 1 1 220px;
}

.ss-goal-title {
  margin: 0;
  font-size: 1.05rem;
  font-weight: 700;
  line-height: 1.3;
  overflow-wrap: anywhere;
}

.ss-goal-subtitle {
  margin: 0;
  font-size: 0.9rem;
  color: var(--ss-ret-muted);
  line-height: 1.45;
  overflow-wrap: anywhere;
}

.ss-goal-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  font-size: 0.875rem;
  font-variant-numeric: tabular-nums;
  color: var(--ss-ret-muted);
}

.ss-goal-summary {
  margin: 0;
  font-weight: 600;
  color: var(--ss-ret-ink);
}

.ss-goal-bar {
  position: relative;
  width: 100%;
  height: 10px;
  border-radius: 999px;
  background: var(--ss-ret-alt);
  border: 1px solid var(--ss-ret-border);
  overflow: hidden;
}

.ss-goal-bar-fill {
  height: 100%;
  width: 0%;
  border-radius: 999px;
  background: var(--ss-ret-accent);
  transition: width 0.25s ease;
}

.ss-goal-steps {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
  gap: 10px;
  list-style: none;
  margin: 0;
  padding: 0;
}

.ss-goal-step {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 44px;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid var(--ss-ret-border);
  background: var(--ss-ret-alt);
  color: var(--ss-ret-ink);
  font-size: 0.9rem;
  line-height: 1.35;
  min-width: 0;
}

.ss-goal-step[data-done="true"] {
  background: var(--ss-ret-done-bg);
  border-color: var(--ss-ret-done-border);
}

.ss-goal-step-mark {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border-radius: 999px;
  border: 1.5px solid var(--ss-ret-border);
  background: var(--ss-ret-bg);
  color: var(--ss-ret-muted);
  font-size: 0.75rem;
  font-weight: 700;
}

.ss-goal-step[data-done="true"] .ss-goal-step-mark {
  border-color: var(--ss-ret-done);
  background: var(--ss-ret-done);
  color: #ffffff;
}

.ss-goal-step-label {
  flex: 1 1 auto;
  min-width: 0;
  overflow-wrap: anywhere;
}

.ss-goal-step-badge {
  flex: 0 0 auto;
  font-size: 0.72rem;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--ss-ret-bg);
  border: 1px solid var(--ss-ret-done-border);
  color: var(--ss-ret-done);
  white-space: nowrap;
}

.ss-goal-footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px 14px;
}

.ss-goal-cta {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 44px;
  padding: 10px 18px;
  border-radius: 10px;
  border: 1px solid transparent;
  background: var(--ss-ret-accent);
  color: var(--ss-ret-accent-ink);
  font-weight: 700;
  font-size: 0.925rem;
  text-decoration: none;
  cursor: pointer;
}

.ss-goal-dismiss {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 44px;
  padding: 10px 14px;
  border-radius: 10px;
  border: 1px solid var(--ss-ret-border);
  background: transparent;
  color: var(--ss-ret-muted);
  font-weight: 600;
  font-size: 0.875rem;
  cursor: pointer;
}

.ss-goal-dismiss:hover {
  color: var(--ss-ret-ink);
  background: var(--ss-ret-alt);
}

.ss-own-bar {
  --ss-ret-bg: var(--ss-ui-surface, #ffffff);
  --ss-ret-alt: var(--ss-ui-surface-alt, #f3f1ec);
  --ss-ret-ink: var(--ss-ui-ink, #17150f);
  --ss-ret-muted: var(--ss-ui-muted, #57534a);
  --ss-ret-border: var(--ss-ui-border, rgba(23, 21, 15, 0.16));
  --ss-ret-focus: var(--ss-ui-focus, #2563eb);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px 18px;
  padding: 14px 18px;
  border-radius: 12px;
  border: 1px solid var(--ss-ret-border);
  background: var(--ss-ret-alt);
  color: var(--ss-ret-ink);
  min-width: 0;
  max-width: 100%;
}

.ss-own-copy {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  flex: 1 1 240px;
}

.ss-own-title-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.ss-own-statement {
  margin: 0;
  font-size: 0.95rem;
  font-weight: 700;
  color: var(--ss-ret-ink);
}

.ss-own-saved {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: 999px;
  border: 1px solid var(--ss-ret-border);
  background: var(--ss-ret-bg);
  color: var(--ss-ret-muted);
  font-size: 0.75rem;
  font-weight: 600;
}

.ss-own-exit {
  margin: 0;
  font-size: 0.85rem;
  color: var(--ss-ret-muted);
  line-height: 1.4;
  overflow-wrap: anywhere;
}

.ss-own-exports {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.ss-own-export-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 44px;
  padding: 8px 14px;
  border-radius: 9px;
  border: 1px solid var(--ss-ret-border);
  background: var(--ss-ret-bg);
  color: var(--ss-ret-ink);
  font-size: 0.875rem;
  font-weight: 600;
  text-decoration: none;
  cursor: pointer;
}

.ss-own-export-btn:hover {
  border-color: var(--ss-ret-ink);
}

.ss-goal-card :focus-visible,
.ss-own-bar :focus-visible {
  outline: 2.5px solid var(--ss-ret-focus);
  outline-offset: 2px;
}

@media (prefers-color-scheme: dark) {
  .ss-goal-card {
    --ss-ret-bg: var(--ss-ui-surface, #1b1a17);
    --ss-ret-alt: var(--ss-ui-surface-alt, #24221e);
    --ss-ret-ink: var(--ss-ui-ink, #f3f1ea);
    --ss-ret-muted: var(--ss-ui-muted, #b8b3a6);
    --ss-ret-border: var(--ss-ui-border, rgba(243, 241, 234, 0.18));
    --ss-ret-accent: var(--ss-ui-accent, #ff7a1f);
    --ss-ret-accent-ink: var(--ss-ui-accent-ink, #14120d);
    --ss-ret-done: #4ade80;
    --ss-ret-done-bg: rgba(34, 197, 94, 0.14);
    --ss-ret-done-border: rgba(74, 222, 128, 0.32);
    --ss-ret-focus: var(--ss-ui-focus, #60a5fa);
  }

  .ss-goal-step[data-done="true"] .ss-goal-step-mark {
    color: #0b1910;
  }

  .ss-own-bar {
    --ss-ret-bg: var(--ss-ui-surface, #1b1a17);
    --ss-ret-alt: var(--ss-ui-surface-alt, #24221e);
    --ss-ret-ink: var(--ss-ui-ink, #f3f1ea);
    --ss-ret-muted: var(--ss-ui-muted, #b8b3a6);
    --ss-ret-border: var(--ss-ui-border, rgba(243, 241, 234, 0.18));
    --ss-ret-focus: var(--ss-ui-focus, #60a5fa);
  }
}

@media (prefers-reduced-motion: reduce) {
  .ss-goal-bar-fill {
    transition: none;
  }
}
`.trim()

export interface GoalGradientStep {
  id: string
  label: string
  done: boolean
  endowed?: boolean
  href?: string
  actionId?: string
}

export interface GoalGradientOptions {
  id?: string
  title: string
  subtitle?: string
  steps: readonly GoalGradientStep[]
  dismissId?: string
  dismissLabel?: string
}

/**
 * Render an endowed-progress / goal-gradient strip HTML fragment.
 * Shows real progress plus pre-completed starter steps, a single next-step CTA,
 * and a neutral "Hide checklist" dismiss button (never confirmshaming).
 */
export function renderGoalGradientHtml(opts: GoalGradientOptions): string {
  const steps = Array.isArray(opts.steps) ? opts.steps : []
  const total = steps.length
  let doneCount = 0
  let nextStep: GoalGradientStep | null = null
  for (const step of steps) {
    if (step.done) doneCount += 1
    else if (!nextStep) nextStep = step
  }
  const pct = total > 0 ? Math.round((doneCount / total) * 100) : 0
  const idAttr = opts.id ? ` id="${escapeHtml(opts.id)}"` : ''
  const title = escapeHtml(opts.title)
  const summary = total > 0 ? `${doneCount} of ${total} ready — ${pct}% there` : '0 of 0 ready'
  const subtitleHtml = opts.subtitle
    ? `<p class="ss-goal-subtitle">${escapeHtml(opts.subtitle)}</p>`
    : ''

  const dismissLabel = escapeHtml(opts.dismissLabel || 'Hide checklist')
  const dismissIdAttr = opts.dismissId ? ` id="${escapeHtml(opts.dismissId)}"` : ''
  const dismissHtml = `<button type="button" class="ss-goal-dismiss"${dismissIdAttr} data-ss-goal-dismiss="true">${dismissLabel}</button>`

  const stepsHtml = steps
    .map((step) => {
      const doneAttr = step.done ? 'true' : 'false'
      const endowedAttr = step.endowed ? ' data-endowed="true"' : ''
      const mark = step.done ? '&#10003;' : '&bull;'
      const badgeHtml =
        step.done && step.endowed
          ? `<span class="ss-goal-step-badge">Starter ready</span>`
          : ''
      return (
        `<li class="ss-goal-step" data-step-id="${escapeHtml(step.id)}" data-done="${doneAttr}"${endowedAttr}>` +
        `<span class="ss-goal-step-mark" aria-hidden="true">${mark}</span>` +
        `<span class="ss-goal-step-label">${escapeHtml(step.label)}</span>` +
        badgeHtml +
        `</li>`
      )
    })
    .join('')

  let ctaHtml = ''
  if (nextStep) {
    const safeHref = sanitizeRetentionHref(nextStep.href)
    const actionIdAttr = nextStep.actionId ? ` id="${escapeHtml(nextStep.actionId)}"` : ''
    const nextLabel = escapeHtml(`Next: ${nextStep.label}`)
    if (safeHref) {
      ctaHtml = `<a class="ss-goal-cta"${actionIdAttr} href="${escapeHtml(safeHref)}" data-ss-goal-action="${escapeHtml(nextStep.id)}">${nextLabel}</a>`
    } else {
      ctaHtml = `<button type="button" class="ss-goal-cta"${actionIdAttr} data-ss-goal-action="${escapeHtml(nextStep.id)}">${nextLabel}</button>`
    }
  }

  return (
    `<section class="ss-goal-card"${idAttr} aria-label="${title}">` +
    `<div class="ss-goal-header">` +
    `<div class="ss-goal-heading">` +
    `<h2 class="ss-goal-title">${title}</h2>` +
    subtitleHtml +
    `</div>` +
    dismissHtml +
    `</div>` +
    `<div class="ss-goal-meta">` +
    `<p class="ss-goal-summary">${escapeHtml(summary)}</p>` +
    `</div>` +
    `<div class="ss-goal-bar" role="progressbar" aria-label="${title}" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${doneCount}">` +
    `<div class="ss-goal-bar-fill" style="width:${pct}%"></div>` +
    `</div>` +
    `<ol class="ss-goal-steps">${stepsHtml}</ol>` +
    (ctaHtml ? `<div class="ss-goal-footer">${ctaHtml}</div>` : '') +
    `</section>`
  )
}

export interface OwnershipExportItem {
  id?: string
  label: string
  href?: string
}

export interface OwnershipBarOptions {
  id?: string
  statement?: string
  exports: readonly OwnershipExportItem[]
  exitNote?: string
  savedLocallyLabel?: string
}

/**
 * Render a "Your Work Is Yours" zero-hostage reciprocity bar HTML fragment.
 */
export function renderOwnershipBarHtml(opts: OwnershipBarOptions): string {
  const idAttr = opts.id ? ` id="${escapeHtml(opts.id)}"` : ''
  const statementText = opts.statement || 'Your Work Is Yours'
  const statement = escapeHtml(statementText)
  const savedHtml = opts.savedLocallyLabel
    ? `<span class="ss-own-saved">${escapeHtml(opts.savedLocallyLabel)}</span>`
    : ''
  const exitHtml = opts.exitNote
    ? `<p class="ss-own-exit">${escapeHtml(opts.exitNote)}</p>`
    : ''

  const exportsList = Array.isArray(opts.exports) ? opts.exports : []
  const exportsHtml = exportsList
    .map((item) => {
      const safeHref = sanitizeRetentionHref(item.href)
      const itemIdAttr = item.id ? ` id="${escapeHtml(item.id)}"` : ''
      const label = escapeHtml(item.label)
      if (safeHref) {
        return `<a class="ss-own-export-btn"${itemIdAttr} href="${escapeHtml(safeHref)}" data-ss-own-export="true">${label}</a>`
      }
      return `<button type="button" class="ss-own-export-btn"${itemIdAttr} data-ss-own-export="true">${label}</button>`
    })
    .join('')

  return (
    `<section class="ss-own-bar"${idAttr} aria-label="${statement}">` +
    `<div class="ss-own-copy">` +
    `<div class="ss-own-title-row">` +
    `<strong class="ss-own-statement">${statement}</strong>` +
    savedHtml +
    `</div>` +
    exitHtml +
    `</div>` +
    (exportsHtml ? `<div class="ss-own-exports">${exportsHtml}</div>` : '') +
    `</section>`
  )
}

export type DarkPatternKind =
  | 'prechecked_opt_in'
  | 'confirmshaming'
  | 'fake_urgency'
  | 'hostage_copy'

export interface DarkPatternFinding {
  kind: DarkPatternKind
  match: string
  snippet: string
}

const OPT_IN_KEYWORD_RE = /(?:marketing|newsletter|promo|sms|textIt|updates|offers)/i
const CHECKBOX_TYPE_RE = /\btype\s*=\s*(?:"checkbox"|'checkbox'|checkbox)(?=\s|\/?>|$)/i
const CHECKED_ATTR_RE =
  /(?:^|\s)checked(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|(\{\{[\s\S]*?\}\})|(\{[^}]*\})|([^\s/>]+)))?(?=\s|\/?>|$)/i

function hasLiteralCheckedAttr(tag: string): boolean {
  const match = CHECKED_ATTR_RE.exec(tag)
  if (!match) return false
  const rawValue = match[1] ?? match[2] ?? match[3] ?? match[4] ?? match[5]
  if (rawValue === undefined) return true
  const value = rawValue.trim()
  if (value.includes('{{') || value.includes('{')) return false
  return true
}
const ID_ATTR_RE = /\bid\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s/>]+))/i

const CONFIRMSHAMING_RES: readonly RegExp[] = [
  /no thanks,\s*i hate/gi,
  /i don(?:'|\u2019|&#39;|&apos;)t want to save/gi,
  /i prefer paying more/gi,
  /keep overpaying/gi,
  /no,\s*i like losing/gi,
]

const FAKE_URGENCY_RES: readonly RegExp[] = [
  /\bonly\s+[0-9]+\s+left\b/gi,
  /\bact now before\b/gi,
  /\bspots disappearing\b/gi,
]

const HOSTAGE_COPY_RES: readonly RegExp[] = [
  /to release the guests(?:'|\u2019|&#39;|&apos;) photos/gi,
  /remove the watermark/gi,
  /upgrade to export/gi,
  /upgrade to download/gi,
  /contact us to cancel/gi,
  /contact support to delete/gi,
]

function makeSnippet(source: string, index: number, length: number): string {
  const start = Math.max(0, index - 40)
  const end = Math.min(source.length, index + length + 40)
  return source.slice(start, end).replace(/\s+/g, ' ').trim()
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function getSurroundingLabelText(html: string, inputStart: number, inputEnd: number, inputId: string | null): string {
  const parts: string[] = []

  // 1. Check enclosing <label ...>...</label>
  const before = html.slice(0, inputStart)
  const lastLabelOpen = before.toLowerCase().lastIndexOf('<label')
  const lastLabelClose = before.toLowerCase().lastIndexOf('</label>')
  if (lastLabelOpen !== -1 && lastLabelOpen > lastLabelClose) {
    const afterLabelClose = html.toLowerCase().indexOf('</label>', inputEnd)
    if (afterLabelClose !== -1) {
      parts.push(html.slice(lastLabelOpen, afterLabelClose))
    }
  }

  // 2. Check explicit <label for="id">...</label>
  if (inputId) {
    const forRe = new RegExp(
      `<label\\b[^>]*\\bfor\\s*=\\s*(?:"${escapeRegExp(inputId)}"|'${escapeRegExp(inputId)}'|${escapeRegExp(inputId)})[^>]*>([\\s\\S]*?)<\\/label>`,
      'gi',
    )
    let forMatch: RegExpExecArray | null
    while ((forMatch = forRe.exec(html)) !== null) {
      parts.push(forMatch[1])
    }
  }

  // 3. Immediate adjacent text after the input until next boundary element
  const tail = html.slice(inputEnd, inputEnd + 160)
  const boundaryIdx = tail.search(/<(?:input|select|textarea|button|\/div|\/p|\/li|\/form|\/section|\/fieldset|br)\b/i)
  const immediate = boundaryIdx === -1 ? tail : tail.slice(0, boundaryIdx)
  parts.push(immediate.replace(/<[^>]+>/g, ' '))

  return parts.join(' ')
}

function scanPatterns(
  html: string,
  kind: DarkPatternKind,
  patterns: readonly RegExp[],
  out: DarkPatternFinding[],
): void {
  for (const baseRe of patterns) {
    const re = new RegExp(baseRe.source, baseRe.flags)
    let match: RegExpExecArray | null
    while ((match = re.exec(html)) !== null) {
      out.push({
        kind,
        match: match[0],
        snippet: makeSnippet(html, match.index, match[0].length),
      })
    }
  }
}

/**
 * Audit an HTML fragment for common dark patterns:
 * - prechecked_opt_in: pre-checked checkbox tied to marketing/newsletter/promo/sms/textIt/updates/offers
 * - confirmshaming: manipulative decline phrasing
 * - fake_urgency: artificial scarcity/countdown pressure phrasing
 * - hostage_copy: lock-in / ransom / obstructionist cancellation phrasing
 */
export function auditDarkPatterns(html: string): DarkPatternFinding[] {
  const source = String(html || '')
  const findings: DarkPatternFinding[] = []

  // 1. Pre-checked marketing/opt-in checkboxes
  const inputRe = /<input\b[^>]*>/gi
  let inputMatch: RegExpExecArray | null
  while ((inputMatch = inputRe.exec(source)) !== null) {
    const tag = inputMatch[0]
    if (!CHECKBOX_TYPE_RE.test(tag)) continue
    if (!hasLiteralCheckedAttr(tag)) continue

    const idMatch = ID_ATTR_RE.exec(tag)
    const inputId = idMatch ? (idMatch[1] ?? idMatch[2] ?? idMatch[3] ?? null) : null
    const surrounding = getSurroundingLabelText(
      source,
      inputMatch.index,
      inputMatch.index + tag.length,
      inputId,
    )
    if (OPT_IN_KEYWORD_RE.test(tag) || OPT_IN_KEYWORD_RE.test(surrounding)) {
      findings.push({
        kind: 'prechecked_opt_in',
        match: tag,
        snippet: makeSnippet(source, inputMatch.index, tag.length),
      })
    }
  }

  // 2-4. Copy-based dark patterns
  scanPatterns(source, 'confirmshaming', CONFIRMSHAMING_RES, findings)
  scanPatterns(source, 'fake_urgency', FAKE_URGENCY_RES, findings)
  scanPatterns(source, 'hostage_copy', HOSTAGE_COPY_RES, findings)

  return findings
}

export interface FtuGuideStep {
  title: string
  body: string
}

export interface FtuGuideOptions {
  appId: string
  title: string
  subtitle?: string
  steps: readonly FtuGuideStep[]
  storageKey?: string
  triggerLabel?: string
  dismissLabel?: string
}

export const FTU_GUIDE_CSS = `
.ss-ftu-guide-wrap {
  position: relative;
  display: inline-block;
  font-family: system-ui, -apple-system, sans-serif;
}
.ss-ftu-guide-trigger {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 36px;
  padding: 6px 12px;
  border-radius: 999px;
  border: 1px solid var(--ss-ui-border, rgba(128,128,128,.35));
  background: var(--ss-ui-surface, transparent);
  color: var(--ss-ui-ink, inherit);
  font: 600 12px/1.2 system-ui, -apple-system, sans-serif;
  cursor: pointer;
}
.ss-ftu-guide-trigger:focus-visible {
  outline: 2px solid var(--ss-ui-focus, #2563eb);
  outline-offset: 2px;
}
.ss-ftu-guide-panel {
  margin-top: 10px;
  max-width: 680px;
  border-radius: 12px;
  border: 1px solid var(--ss-ui-border, rgba(128,128,128,.32));
  background: var(--ss-ui-surface, #1b1a17);
  color: var(--ss-ui-ink, #f3f1ea);
  padding: 16px 18px;
}
.ss-ftu-guide-panel[hidden] { display: none !important; }
.ss-ftu-guide-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
}
.ss-ftu-guide-title {
  margin: 0;
  font-size: 15px;
  font-weight: 700;
}
.ss-ftu-guide-sub {
  margin: 4px 0 0;
  font-size: 13px;
  color: var(--ss-ui-muted, #b8b3a6);
}
.ss-ftu-guide-close {
  border: 1px solid var(--ss-ui-border, rgba(128,128,128,.35));
  background: transparent;
  color: inherit;
  border-radius: 8px;
  min-height: 32px;
  padding: 4px 10px;
  font: 600 12px/1.2 system-ui, -apple-system, sans-serif;
  cursor: pointer;
  white-space: nowrap;
}
.ss-ftu-guide-steps {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
  gap: 10px;
}
.ss-ftu-guide-step {
  border: 1px solid var(--ss-ui-border, rgba(128,128,128,.22));
  border-radius: 10px;
  padding: 10px 12px;
  background: var(--ss-ui-surface-alt, rgba(128,128,128,.08));
}
.ss-ftu-guide-step strong {
  display: block;
  font-size: 13px;
  margin-bottom: 4px;
}
.ss-ftu-guide-step p {
  margin: 0;
  font-size: 12px;
  line-height: 1.45;
  color: var(--ss-ui-muted, #b8b3a6);
}
`

/**
 * Render a calm, dismissible, re-openable First-Time User (FTU) guide block.
 * State persists client-side under `ss_ftu_v1:<appId>` via `SSUI.initFtuGuide`.
 */
export function renderFtuGuideHtml(opts: FtuGuideOptions): string {
  const safeAppId = String(opts.appId || 'app').replace(/[^a-z0-9_-]/gi, '').toLowerCase() || 'app'
  const storageKey = opts.storageKey || `ss_ftu_v1:${safeAppId}`
  const panelId = `ss-ftu-guide-${safeAppId}`
  const triggerLabel = opts.triggerLabel || '? Quick guide'
  const dismissLabel = opts.dismissLabel || 'Got it'
  const subtitleHtml = opts.subtitle
    ? `<p class="ss-ftu-guide-sub">${escapeHtml(opts.subtitle)}</p>`
    : ''
  const stepsHtml = opts.steps
    .slice(0, 4)
    .map(
      (step, i) =>
        `<li class="ss-ftu-guide-step"><strong>${i + 1}. ${escapeHtml(step.title)}</strong><p>${escapeHtml(step.body)}</p></li>`,
    )
    .join('')

  return (
    `<div class="ss-ftu-guide-wrap" data-ss-ftu-guide="${escapeHtml(safeAppId)}" data-ss-ftu-key="${escapeHtml(storageKey)}">` +
    `<button type="button" class="ss-ftu-guide-trigger" data-ss-ftu-toggle aria-expanded="true" aria-controls="${escapeHtml(panelId)}">${escapeHtml(triggerLabel)}</button>` +
    `<section class="ss-ftu-guide-panel" id="${escapeHtml(panelId)}" role="region" aria-label="${escapeHtml(opts.title)}">` +
    `<div class="ss-ftu-guide-head">` +
    `<div><h2 class="ss-ftu-guide-title">${escapeHtml(opts.title)}</h2>${subtitleHtml}</div>` +
    `<button type="button" class="ss-ftu-guide-close" data-ss-ftu-dismiss>${escapeHtml(dismissLabel)}</button>` +
    `</div>` +
    `<ol class="ss-ftu-guide-steps">${stepsHtml}</ol>` +
    `</section>` +
    `</div>`
  )
}
