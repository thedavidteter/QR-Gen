// photo-rating.ts — SHARED PHOTO GRADING, RANKING, DEDUP & CHAPTER ORDERING.
//
// Zero-dependency canonical TypeScript implementation (MIT).
// Keep exact behavioral parity with ./photo-rating-esm.js (verified by test/photo-rating.test.ts).
//
// Pure, deterministic: zero network calls, zero learned models, zero runtime dependencies.

export const PHOTO_RATING_VERSION = 1

export const BLUR_HEAVY = 20
export const BLUR_SHARP = 40
export const FACE_CONF_CLEAR = 0.85
export const EXPOSURE_TOLERANCE = 25

export type PhotoRankTier = 'critical' | 'keeper' | 'normal' | 'low'

export interface GradeInput {
  blur?: number | null
  faceConf?: number | null
  exposure?: number | null
  framed?: boolean | null
}

export interface GradeParts {
  clear: boolean
  sharp: boolean
  light: boolean
  framed: boolean
}

export interface ScorePhotoInput {
  id: string
  blur?: number | null
  faceConf?: number | null
  exposure?: number | null
  framed?: boolean | null
  width?: number | null
  height?: number | null
  faces?: number | null
  isPrivate?: boolean
  source?: string
  pinned?: boolean
  favorited?: boolean
  rating?: number | null
  referenced?: boolean
  hasCaption?: boolean
}

export interface ScorePhotoResult {
  score: number
  tier: PhotoRankTier
  reasons: string[]
  protected: boolean
}

export interface RankedPhotoItem extends ScorePhotoResult {
  id: string
}

export interface RankEventPhotosOptions {
  criticalTop?: number
  keepTop?: number
}

export interface RankEventPhotosResult {
  ranked: RankedPhotoItem[]
  criticalIds: string[]
  keeperIds: string[]
  lowIds: string[]
}

export interface BurstFrame {
  id: string
  dhash?: string | null
  sharpness?: number | null
  score?: number | null
  clippedPct?: number | null
  favorited?: boolean
  pinned?: boolean
  index?: number
}

export interface BurstOptions {
  maxHamming?: number
  minSharpness?: number
  maxClippedPct?: number
}

export interface BurstGroup {
  anchorDhash: string
  winnerId: string
  frameIds: string[]
}

export interface GroupBurstsResult<T extends BurstFrame = BurstFrame> {
  selects: T[]
  alternates: T[]
  bursts: BurstGroup[]
}

export const TIMELINE_CHAPTER_ORDER = [
  'ceremony',
  'portraits',
  'selects',
  'group',
  'celebration',
  'event',
  'candids',
  'room',
  'stage',
  'rehearsal',
  'headshots',
  'stills',
  'details',
  'crowd',
  'photobooth',
  'recap',
  'video',
] as const

export type TimelineChapterKey = (typeof TIMELINE_CHAPTER_ORDER)[number]

export const CHAPTER_LABELS: Readonly<Record<TimelineChapterKey, string>> = Object.freeze({
  ceremony: 'Ceremony',
  portraits: 'Portraits',
  selects: 'Selects',
  group: 'Group',
  celebration: 'Celebration',
  event: 'Event',
  candids: 'Candids',
  room: 'Room',
  stage: 'Stage',
  rehearsal: 'Rehearsal',
  headshots: 'Headshots',
  stills: 'Stills',
  details: 'Details',
  crowd: 'Crowd',
  photobooth: 'Photobooth',
  recap: 'Recap',
  video: 'Video',
})

export interface TimelineItem {
  chapter?: string | null
  section?: string | null
  takenAt?: string | number | Date | null
}

export interface OrderedTimelineChapter<T extends TimelineItem = TimelineItem> {
  key: string
  label: string
  items: T[]
}

const CHAPTER_ORDER_INDEX = new Map<string, number>(
  TIMELINE_CHAPTER_ORDER.map((key, idx) => [key, idx]),
)

const HEX64_RE = /^[0-9a-fA-F]{16}$/
const POPCOUNT4 = [0, 1, 1, 2, 1, 2, 2, 3, 1, 2, 2, 3, 2, 3, 3, 4] as const

const isFiniteNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v))
const r4 = (v: number): number => Math.round(v * 10000) / 10000

/**
 * Evaluate the four binary quality gates used by the 1-5 star grader.
 */
export function gradeParts(input: GradeInput = {}): GradeParts {
  const { blur, faceConf, exposure, framed } = input
  return {
    clear: isFiniteNum(faceConf) && faceConf >= FACE_CONF_CLEAR,
    sharp: isFiniteNum(blur) && blur >= BLUR_SHARP,
    light: isFiniteNum(exposure) && Math.abs(exposure) <= EXPOSURE_TOLERANCE,
    framed: Boolean(framed),
  }
}

/**
 * Grade a photo from 1 to 5 stars.
 * Starts at 1 and adds 1 point per passing gate in `gradeParts`.
 * Caps at 2 when a finite `blur` value falls below `BLUR_HEAVY` (20).
 */
export function gradePhoto(input: GradeInput = {}): number {
  const p = gradeParts(input)
  let stars = 1 + (p.clear ? 1 : 0) + (p.sharp ? 1 : 0) + (p.light ? 1 : 0) + (p.framed ? 1 : 0)
  const blur = input.blur
  if (blur !== undefined && blur !== null && Number.isFinite(blur) && blur < BLUR_HEAVY) {
    stars = Math.min(stars, 2)
  }
  return clamp(stars, 1, 5)
}

/**
 * Deterministically score a photo on a 0-100 scale with retention protection.
 */
export function scorePhoto(input: ScorePhotoInput): ScorePhotoResult {
  const reasons: string[] = []
  let score = 50

  // 1. Sharpness (blur)
  if (isFiniteNum(input.blur)) {
    if (input.blur < BLUR_HEAVY) {
      score -= 28
      reasons.push('heavily-blurred')
    } else if (input.blur < BLUR_SHARP) {
      score -= 10
      reasons.push('soft-focus')
    } else {
      score += Math.round(clamp(8 + ((input.blur - BLUR_SHARP) / 80) * 10, 8, 18))
      reasons.push('sharp')
    }
  } else {
    reasons.push('sharpness-unknown')
  }

  // 2. Clarity (faceConf / faces)
  if (isFiniteNum(input.faceConf)) {
    if (input.faceConf >= FACE_CONF_CLEAR) {
      score += Math.round(clamp(8 + (input.faceConf - FACE_CONF_CLEAR) * 40, 8, 14))
      reasons.push('clear-face')
    } else if (input.faceConf >= 0.5) {
      score += 3
      reasons.push('face-present')
    } else {
      score -= 6
      reasons.push('weak-face')
    }
  } else if (isFiniteNum(input.faces) && input.faces > 0) {
    score += 2
    reasons.push('face-present')
  }

  // 3. Exposure
  if (isFiniteNum(input.exposure)) {
    const absExp = Math.abs(input.exposure)
    if (absExp <= EXPOSURE_TOLERANCE) {
      score += 6
      reasons.push('balanced-exposure')
    } else if (absExp > 50) {
      score -= 10
      reasons.push('poor-exposure')
    }
  }

  // 4. Framing
  if (input.framed === true) {
    score += 6
    reasons.push('well-framed')
  }

  // 5. Resolution (long edge)
  if (isFiniteNum(input.width) && isFiniteNum(input.height) && input.width > 0 && input.height > 0) {
    const longEdge = Math.max(input.width, input.height)
    if (longEdge >= 1600) {
      score += 8
      reasons.push('high-res')
    } else if (longEdge >= 800) {
      score += 2
      reasons.push('mid-res')
    } else {
      score -= 10
      reasons.push('low-res')
    }
  }

  // 6. User & editorial signals
  if (isFiniteNum(input.rating)) {
    const r = Math.round(clamp(input.rating, 1, 5))
    score += (r - 3) * 7
    reasons.push(`rated-${r}`)
  }
  if (input.favorited) {
    score += 12
    reasons.push('favorited')
  }
  if (input.pinned) {
    score += 16
    reasons.push('pinned')
  }
  if (input.referenced) {
    score += 8
    reasons.push('referenced')
  }
  if (input.hasCaption) {
    score += 3
    reasons.push('captioned')
  }

  const finalScore = Math.round(clamp(score, 0, 100))

  const isProtected = Boolean(
    input.isPrivate ||
      input.source === 'photobooth' ||
      input.pinned ||
      input.favorited ||
      input.referenced,
  )
  if (input.isPrivate) reasons.push('private-event')
  if (input.source === 'photobooth') reasons.push('photobooth')

  let tier: PhotoRankTier
  if (isProtected && (input.pinned || input.favorited || input.referenced)) {
    tier = 'critical'
  } else if (finalScore >= 80) {
    tier = 'keeper'
  } else if (finalScore < 45 && !isProtected) {
    tier = 'low'
  } else {
    tier = 'normal'
  }

  return {
    score: finalScore,
    tier,
    reasons,
    protected: isProtected,
  }
}

/**
 * Rank a set of photos for an event and assign retention tiers.
 * Promotes the top `criticalTop` (default 3) non-low items to `'critical'`,
 * guarantees ranks `0..keepTop-1` (default 8) are at least `'keeper'`,
 * and never marks any `protected` item `'low'`.
 */
export function rankEventPhotos(
  items: ScorePhotoInput[],
  opts: RankEventPhotosOptions = {},
): RankEventPhotosResult {
  const criticalTop = Math.max(0, Math.floor(isFiniteNum(opts.criticalTop) ? opts.criticalTop : 3))
  const keepTop = Math.max(0, Math.floor(isFiniteNum(opts.keepTop) ? opts.keepTop : 8))

  const ranked: RankedPhotoItem[] = []
  for (const item of items) {
    if (!item || !item.id) continue
    const scored = scorePhoto(item)
    ranked.push({ id: String(item.id), ...scored })
  }

  ranked.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))

  let criticalPromoted = 0
  for (let i = 0; i < ranked.length; i++) {
    const entry = ranked[i]
    if (criticalPromoted < criticalTop && entry.tier !== 'low') {
      criticalPromoted++
      if (entry.tier !== 'critical') {
        entry.tier = 'critical'
        if (!entry.reasons.includes('top-critical')) entry.reasons.push('top-critical')
      }
    } else if (i < keepTop && entry.tier !== 'critical') {
      if (entry.tier !== 'keeper') {
        entry.tier = 'keeper'
        if (!entry.reasons.includes('top-keeper')) entry.reasons.push('top-keeper')
      }
    }
    if (entry.protected && entry.tier === 'low') {
      entry.tier = 'normal'
    }
  }

  const criticalIds: string[] = []
  const keeperIds: string[] = []
  const lowIds: string[] = []
  for (const entry of ranked) {
    if (entry.tier === 'critical') criticalIds.push(entry.id)
    else if (entry.tier === 'keeper') keeperIds.push(entry.id)
    else if (entry.tier === 'low') lowIds.push(entry.id)
  }

  return { ranked, criticalIds, keeperIds, lowIds }
}

/**
 * Compute the variance of a 4-neighbor discrete Laplacian over the center crop of a grayscale buffer.
 */
export function laplacianVariance(
  gray: ArrayLike<number>,
  width: number,
  height: number,
  centerRatio = 0.7,
): number {
  const w = Math.floor(width)
  const h = Math.floor(height)
  if (!gray || w < 3 || h < 3 || gray.length < w * h) return 0

  const ratio = clamp(isFiniteNum(centerRatio) ? centerRatio : 0.7, 0.1, 1)
  const cw = Math.max(3, Math.round(w * ratio))
  const ch = Math.max(3, Math.round(h * ratio))
  const x0 = Math.max(1, Math.floor((w - cw) / 2))
  const y0 = Math.max(1, Math.floor((h - ch) / 2))
  const x1 = Math.min(w - 1, x0 + cw)
  const y1 = Math.min(h - 1, y0 + ch)
  if (x1 <= x0 || y1 <= y0) return 0

  let n = 0
  let mean = 0
  let m2 = 0

  for (let y = y0; y < y1; y++) {
    const row = y * w
    for (let x = x0; x < x1; x++) {
      const idx = row + x
      const lap =
        gray[idx - w] +
        gray[idx + w] +
        gray[idx - 1] +
        gray[idx + 1] -
        4 * gray[idx]
      n++
      const delta = lap - mean
      mean += delta / n
      m2 += delta * (lap - mean)
    }
  }

  if (n === 0) return 0
  return r4(Math.max(0, m2 / n))
}

/**
 * Compute a 64-bit horizontal gradient difference hash (dHash) from a 9x8 grayscale sample.
 * Returns a 16-char lowercase hex string, or `''` if `gray9x8` has fewer than 72 samples.
 */
export function dHashFrom9x8(gray9x8: ArrayLike<number>): string {
  if (!gray9x8 || gray9x8.length < 72) return ''
  let hex = ''
  let nibble = 0
  let bitCount = 0

  for (let y = 0; y < 8; y++) {
    const row = y * 9
    for (let x = 0; x < 8; x++) {
      const bit = gray9x8[row + x] > gray9x8[row + x + 1] ? 1 : 0
      nibble = (nibble << 1) | bit
      bitCount++
      if (bitCount === 4) {
        hex += nibble.toString(16)
        nibble = 0
        bitCount = 0
      }
    }
  }

  return hex
}

/**
 * Compute the Hamming distance (0..64) between two 16-char hex 64-bit hashes.
 * Returns `64` if either input is not a valid 16-char hex string.
 */
export function hammingDistance64(hexA: string, hexB: string): number {
  if (typeof hexA !== 'string' || typeof hexB !== 'string') return 64
  if (!HEX64_RE.test(hexA) || !HEX64_RE.test(hexB)) return 64

  let dist = 0
  for (let i = 0; i < 16; i++) {
    const a = parseInt(hexA[i], 16)
    const b = parseInt(hexB[i], 16)
    dist += POPCOUNT4[a ^ b]
  }
  return dist
}

/**
 * Group near-duplicate frames into bursts by dHash Hamming distance, pick the best frame per burst,
 * and route duplicates or soft/severely clipped frames to `alternates` unless `favorited || pinned`.
 */
export function groupBurstsAndPick<T extends BurstFrame>(
  frames: T[],
  opts: BurstOptions = {},
): GroupBurstsResult<T> {
  const maxHamming = Math.max(0, Math.floor(isFiniteNum(opts.maxHamming) ? opts.maxHamming : 8))
  const minSharpness = isFiniteNum(opts.minSharpness) ? opts.minSharpness : 12
  const maxClippedPct = isFiniteNum(opts.maxClippedPct) ? opts.maxClippedPct : 35

  interface IndexedFrame {
    frame: T
    pos: number
    orderKey: number
    value: number
    validHash: string
  }

  const buckets: Array<{ anchorDhash: string; items: IndexedFrame[] }> = []

  for (let pos = 0; pos < frames.length; pos++) {
    const frame = frames[pos]
    if (!frame) continue
    const rawHash = typeof frame.dhash === 'string' ? frame.dhash.toLowerCase() : ''
    const validHash = HEX64_RE.test(rawHash) ? rawHash : ''
    const value = isFiniteNum(frame.score)
      ? frame.score
      : isFiniteNum(frame.sharpness)
        ? frame.sharpness
        : 0
    const orderKey = isFiniteNum(frame.index) ? frame.index : pos
    const item: IndexedFrame = { frame, pos, orderKey, value, validHash }

    if (!validHash) {
      buckets.push({ anchorDhash: '', items: [item] })
      continue
    }

    let matched: { anchorDhash: string; items: IndexedFrame[] } | null = null
    for (const bucket of buckets) {
      if (bucket.anchorDhash && hammingDistance64(validHash, bucket.anchorDhash) <= maxHamming) {
        matched = bucket
        break
      }
    }

    if (matched) {
      matched.items.push(item)
    } else {
      buckets.push({ anchorDhash: validHash, items: [item] })
    }
  }

  const selectPos = new Set<number>()
  const alternatePos = new Set<number>()
  const bursts: BurstGroup[] = []

  for (const bucket of buckets) {
    let best = bucket.items[0]
    for (let i = 1; i < bucket.items.length; i++) {
      const cand = bucket.items[i]
      if (cand.value > best.value) {
        best = cand
      } else if (cand.value === best.value) {
        const candFav = cand.frame.pinned ? 2 : cand.frame.favorited ? 1 : 0
        const bestFav = best.frame.pinned ? 2 : best.frame.favorited ? 1 : 0
        if (candFav > bestFav || (candFav === bestFav && cand.orderKey < best.orderKey)) {
          best = cand
        }
      }
    }

    for (const item of bucket.items) {
      const f = item.frame
      const isProtected = Boolean(f.favorited || f.pinned)
      const isSoft = isFiniteNum(f.sharpness) && f.sharpness < minSharpness
      const isClipped = isFiniteNum(f.clippedPct) && f.clippedPct > maxClippedPct
      const isWinner = item.pos === best.pos

      if (isProtected) {
        selectPos.add(item.pos)
      } else if (isWinner && !isSoft && !isClipped) {
        selectPos.add(item.pos)
      } else {
        alternatePos.add(item.pos)
      }
    }

    bursts.push({
      anchorDhash: bucket.anchorDhash,
      winnerId: String(best.frame.id),
      frameIds: bucket.items.map((x) => String(x.frame.id)),
    })
  }

  const selects: T[] = []
  const alternates: T[] = []
  for (let pos = 0; pos < frames.length; pos++) {
    if (selectPos.has(pos)) selects.push(frames[pos])
    else if (alternatePos.has(pos)) alternates.push(frames[pos])
  }

  return { selects, alternates, bursts }
}

function parseTakenAt(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  if (value instanceof Date) {
    const ms = value.getTime()
    return Number.isFinite(ms) ? ms : null
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null
  }
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (!trimmed) return null
    const ms = Date.parse(trimmed)
    return Number.isFinite(ms) ? ms : null
  }
  return null
}

function labelForChapter(key: string): string {
  if (Object.hasOwn(CHAPTER_LABELS, key)) {
    return (CHAPTER_LABELS as Record<string, string>)[key]
  }
  return key
    .replace(/[-_]+/g, ' ')
    .replace(/\b[a-z]/g, (ch) => ch.toUpperCase())
}

/**
 * Group items into ordered timeline chapters.
 * Sorts items inside each chapter by `takenAt` ascending when valid dates exist,
 * preserving original relative order on ties or missing dates.
 * Orders known chapters by `TIMELINE_CHAPTER_ORDER`, then unknown custom chapters alphabetically.
 */
export function orderTimelineChapters<T extends TimelineItem>(
  items: T[],
): Array<OrderedTimelineChapter<T>> {
  const grouped = new Map<string, Array<{ item: T; pos: number; ts: number | null }>>()

  for (let pos = 0; pos < items.length; pos++) {
    const item = items[pos]
    if (!item) continue
    const rawKey = typeof item.chapter === 'string' && item.chapter.trim()
      ? item.chapter
      : typeof item.section === 'string' && item.section.trim()
        ? item.section
        : 'event'
    const key = rawKey.trim().toLowerCase()
    let list = grouped.get(key)
    if (!list) {
      list = []
      grouped.set(key, list)
    }
    list.push({ item, pos, ts: parseTakenAt(item.takenAt) })
  }

  const keys = [...grouped.keys()].sort((a, b) => {
    const ia = CHAPTER_ORDER_INDEX.get(a)
    const ib = CHAPTER_ORDER_INDEX.get(b)
    if (ia !== undefined && ib !== undefined) return ia - ib
    if (ia !== undefined) return -1
    if (ib !== undefined) return 1
    return a.localeCompare(b)
  })

  return keys.map((key) => {
    const list = grouped.get(key)!
    list.sort((a, b) => {
      if (a.ts !== null && b.ts !== null) {
        if (a.ts !== b.ts) return a.ts - b.ts
        return a.pos - b.pos
      }
      if (a.ts !== null) return -1
      if (b.ts !== null) return 1
      return a.pos - b.pos
    })
    return {
      key,
      label: labelForChapter(key),
      items: list.map((x) => x.item),
    }
  })
}
