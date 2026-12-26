// mark-place.ts — SMART ADAPTIVE WATERMARK PLACEMENT & CONTRAST ENGINE.
//
// Canonical source in thedavidteter/platform-core (src/mark-place/mark-place.ts).
// Parity twins kept in sync by test/mark-place.test.ts:
//   · src/mark-place/mark-place-esm.js  (zero-dep ES module for JS Workers / CLIs / browsers)
//   · src/mark-place/ss-mark-place.js   (strict-CSP classic <script> IIFE: window.SSMarkPlace)
//   · clips scripts/mark-place.mjs      (Node/sharp intake twin)
//
// Pure, zero-dependency, deterministic pixel analysis + WCAG contrast solver + 2-pass
// gallery coherence stabilizer. No learned models, no network calls.

export type MarkSlot = 'br' | 'bl' | 'bc' | 'tr' | 'tl' | 'tc'
export type MarkPolarity = 'ondark' | 'onlight'
export type CropSafeMode = 'none' | 'square' | '4:5' | 'story'

export interface MarkFaceBox {
  x: number
  y: number
  w: number
  h: number
  cx?: number
  headTop?: number
  chin?: number
  conf?: number
}

export interface LegacyFaceFrac {
  x: number
  y: number
  r?: number
}

export interface MarkBox {
  slot: MarkSlot
  x: number
  y: number
  w: number
  h: number
  margin: number
}

export interface MarkRegionStats {
  meanLum: number
  stdLum: number
  p10Lum: number
  p90Lum: number
  meanEdge: number
  p90Edge: number
  highEdgeShare: number
  haloEdge: number
  glareShare: number
  skinShare: number
  saliency: number
  meanChroma?: number
}

export interface MarkCandidate {
  slot: MarkSlot
  x: number
  y: number
  w: number
  h: number
  polarity: MarkPolarity
  scrimAlpha: number
  contrast: number
  cost: number
  faceOverlap: number
  torsoOverlap: number
  meanLum: number
  stdLum: number
  p10Lum: number
  p90Lum: number
  meanEdge: number
  p90Edge: number
  highEdgeShare: number
  glareShare: number
  skinShare: number
  saliency: number
  meanChroma?: number
}

export interface MarkPlan {
  v: 1
  slot: MarkSlot
  polarity: MarkPolarity
  scrimAlpha: number
  contrast: number
  reason: string
  candidates: MarkCandidate[]
  analyzedAt?: { w: number; h: number }
}

export interface MarkAnalyzeOptions {
  faces?: MarkFaceBox[] | null
  face?: LegacyFaceFrac | null
  allowLight?: boolean
  allowCenter?: boolean
  cropSafe?: CropSafeMode
  prefer?: MarkSlot | null
  hysteresis?: number
  targetContrast?: number
}

export interface PixelBuffer {
  width: number
  height: number
  data: Uint8Array | Uint8ClampedArray
  channels?: number
}

export const MARK_PLACE_VERSION = 1
export const MARK_SLOTS: readonly MarkSlot[] = Object.freeze(['br', 'bl', 'bc', 'tr', 'tl', 'tc'])
export const TARGET_CONTRAST = 7.0
export const DEFAULT_HYSTERESIS = 0.26
export const GALLERY_HYSTERESIS = 0.28

export const ANCHOR_BIAS: Readonly<Record<MarkSlot, number>> = Object.freeze({
  br: 0.0,
  bl: 0.09,
  bc: 0.22,
  tl: 0.26,
  tr: 0.32,
  tc: 0.42,
})

const SLOT_LABEL: Readonly<Record<MarkSlot, string>> = Object.freeze({
  br: 'bottom-right',
  bl: 'bottom-left',
  bc: 'bottom-center',
  tr: 'top-right',
  tl: 'top-left',
  tc: 'top-center',
})

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))
const r2 = (v: number): number => Math.round(v * 100) / 100
const r3 = (v: number): number => Math.round(v * 1000) / 1000
const r4 = (v: number): number => Math.round(v * 10000) / 10000

const SRGB_LUT = new Float32Array(256)
for (let i = 0; i < 256; i++) {
  const c = i / 255
  SRGB_LUT[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
}

function isStoryShape(W: number, H: number, cropSafe?: CropSafeMode): boolean {
  return cropSafe === 'story' || H / Math.max(1, W) >= 1.7
}

/** Candidate placement boxes on a `W`×`H` display frame for a `pw`×`ph` watermark plate. */
export function candidateBoxes(
  W: number,
  H: number,
  pw: number,
  ph: number,
  opts: { allowCenter?: boolean; cropSafe?: CropSafeMode } = {},
): MarkBox[] {
  const safeW = Math.max(1, Math.round(W))
  const safeH = Math.max(1, Math.round(H))
  const rawMargin = Math.max(8, Math.round(Math.min(safeW, safeH) * 0.032))
  const maxMarginX = Math.max(0, Math.floor((safeW - pw) / 2))
  const maxMarginY = Math.max(0, Math.floor((safeH - ph) / 2))
  const margin = Math.min(rawMargin, maxMarginX, maxMarginY)

  let left = margin
  let right = safeW - margin
  let top = margin
  let bottom = safeH - margin

  if (isStoryShape(safeW, safeH, opts.cropSafe)) {
    top = Math.max(margin, Math.round((safeH * 250) / 1920))
    const foot = Math.max(margin, Math.round((safeH * 310) / 1920))
    bottom = safeH - foot
  } else if (opts.cropSafe === 'square') {
    const side = Math.min(safeW, safeH)
    const cx0 = (safeW - side) / 2
    const cy0 = (safeH - side) / 2
    const mIn = Math.min(rawMargin, Math.max(0, Math.floor((side - Math.max(pw, ph)) / 2)))
    left = Math.round(cx0 + mIn)
    right = Math.round(cx0 + side - mIn)
    top = Math.round(cy0 + mIn)
    bottom = Math.round(cy0 + side - mIn)
  } else if (opts.cropSafe === '4:5') {
    const targetAspect = 4 / 5
    let cw = safeW
    let ch = safeH
    if (safeW / safeH > targetAspect) {
      cw = safeH * targetAspect
    } else {
      ch = safeW / targetAspect
    }
    const cx0 = (safeW - cw) / 2
    const cy0 = (safeH - ch) / 2
    const mX = Math.min(rawMargin, Math.max(0, Math.floor((cw - pw) / 2)))
    const mY = Math.min(rawMargin, Math.max(0, Math.floor((ch - ph) / 2)))
    left = Math.round(cx0 + mX)
    right = Math.round(cx0 + cw - mX)
    top = Math.round(cy0 + mY)
    bottom = Math.round(cy0 + ch - mY)
  }

  const maxX = Math.max(0, safeW - pw)
  const maxY = Math.max(0, safeH - ph)
  const xL = clamp(Math.round(left), 0, maxX)
  const xR = clamp(Math.round(right - pw), 0, maxX)
  const xC = clamp(Math.round((safeW - pw) / 2), 0, maxX)
  const yT = clamp(Math.round(top), 0, maxY)
  const yB = clamp(Math.round(bottom - ph), 0, maxY)

  const slots: MarkSlot[] = opts.allowCenter === false
    ? ['br', 'bl', 'tr', 'tl']
    : ['br', 'bl', 'bc', 'tr', 'tl', 'tc']

  return slots.map((slot) => {
    const x = slot === 'br' || slot === 'tr' ? xR : slot === 'bc' || slot === 'tc' ? xC : xL
    const y = slot === 'br' || slot === 'bl' || slot === 'bc' ? yB : yT
    return { slot, x, y, w: pw, h: ph, margin }
  })
}

/**
 * Analytical WCAG contrast solver targeting `targetContrast` (default 7.0, AAA).
 * Only picks `'onlight'` when `allowLight` is true AND the region is calm and bright.
 */
export function solvePlateStyle(
  stats: Pick<MarkRegionStats, 'meanLum' | 'p10Lum' | 'p90Lum' | 'meanEdge' | 'p90Edge' | 'meanChroma'>,
  allowLight = true,
  targetContrast = TARGET_CONTRAST,
): { polarity: MarkPolarity; scrimAlpha: number; contrast: number } {
  const cTarget = Math.max(3, Number(targetContrast) || TARGET_CONTRAST)

  // ondark: #FFFFFF text (L=0.92), warm dark ink scrim #0D0C0A (L=0.004)
  const dFg = 0.92
  const dScrim = 0.004
  const dEffMax = (dFg + 0.05) / cTarget - 0.05
  const dBase = stats.p90Lum <= dEffMax
    ? 0.22
    : (stats.p90Lum - dEffMax) / Math.max(0.001, stats.p90Lum - dScrim)
  const chromaLift = Math.max(0, (stats.meanChroma || 0) - 0.15) * 0.45
  const darkAlpha = clamp(dBase + 0.14 * stats.meanEdge + 0.08 * stats.p90Edge + chromaLift, 0.22, 0.78)
  const darkContrast = (dFg + 0.05) / ((1 - darkAlpha) * stats.p90Lum + darkAlpha * dScrim + 0.05)

  // onlight: #141210 text (L=0.008), house paper frost #F4EFE6 (L=0.865)
  const lightEligible = allowLight === true
    && stats.meanLum >= 0.54
    && stats.p10Lum >= 0.34
    && (stats.p90Lum - stats.p10Lum) <= 0.36

  if (lightEligible) {
    const lFg = 0.008
    const lScrim = 0.865
    const lEffMin = cTarget * (lFg + 0.05) - 0.05
    const lBase = stats.p10Lum >= lEffMin
      ? 0.22
      : (lEffMin - stats.p10Lum) / Math.max(0.001, lScrim - stats.p10Lum)
    const lightAlpha = clamp(lBase + 0.16 * stats.meanEdge + 0.08 * stats.p90Edge, 0.22, 0.74)
    const lightContrast = ((1 - lightAlpha) * stats.p10Lum + lightAlpha * lScrim + 0.05) / (lFg + 0.05)

    if (lightAlpha < darkAlpha - 0.06) {
      return { polarity: 'onlight', scrimAlpha: r3(lightAlpha), contrast: r2(lightContrast) }
    }
  }

  return { polarity: 'ondark', scrimAlpha: r3(darkAlpha), contrast: r2(darkContrast) }
}

interface NormRect { x0: number; y0: number; x1: number; y1: number }

function normalizeFaces(
  faces?: MarkFaceBox[] | null,
  legacyFace?: LegacyFaceFrac | null,
): Array<{ head: NormRect; torso: NormRect; cx: number; cy: number; h: number }> {
  const out: Array<{ head: NormRect; torso: NormRect; cx: number; cy: number; h: number }> = []
  const pushUnique = (item: { head: NormRect; torso: NormRect; cx: number; cy: number; h: number }) => {
    for (const prev of out) {
      if (Math.hypot(prev.cx - item.cx, prev.cy - item.cy) < 0.03 && Math.abs(prev.h - item.h) < 0.05) return
    }
    out.push(item)
  }

  if (Array.isArray(faces)) {
    for (const f of faces) {
      if (!f || !Number.isFinite(f.x) || !Number.isFinite(f.y) || !Number.isFinite(f.w) || !Number.isFinite(f.h)) continue
      if (f.w <= 0 || f.h <= 0) continue
      const cx = Number.isFinite(f.cx) ? (f.cx as number) : f.x + f.w / 2
      const top = Number.isFinite(f.headTop) ? (f.headTop as number) : f.y - f.h * 0.25
      const chin = Number.isFinite(f.chin) ? (f.chin as number) : f.y + f.h
      const headH = Math.max(f.h, chin - top)
      const head: NormRect = {
        x0: cx - f.w * 0.72,
        x1: cx + f.w * 0.72,
        y0: top,
        y1: chin + headH * 0.12,
      }
      const torso: NormRect = {
        x0: cx - f.w * 0.9,
        x1: cx + f.w * 0.9,
        y0: chin,
        y1: Math.min(1, chin + 3.2 * headH),
      }
      pushUnique({ head, torso, cx, cy: (top + chin) / 2, h: headH })
    }
  }

  if (legacyFace && Number.isFinite(legacyFace.x) && Number.isFinite(legacyFace.y)) {
    const r = Math.max(0.04, Number(legacyFace.r) || 0.1)
    const head: NormRect = {
      x0: legacyFace.x - 1.15 * r,
      x1: legacyFace.x + 1.15 * r,
      y0: legacyFace.y - 1.35 * r,
      y1: legacyFace.y + 1.2 * r,
    }
    const torso: NormRect = {
      x0: legacyFace.x - 1.6 * r,
      x1: legacyFace.x + 1.6 * r,
      y0: legacyFace.y + 1.1 * r,
      y1: Math.min(1, legacyFace.y + 1.1 * r + 5.0 * r),
    }
    pushUnique({ head, torso, cx: legacyFace.x, cy: legacyFace.y, h: r * 2 })
  }

  return out
}

function overlapArea(a: NormRect, b: NormRect): number {
  const ox = Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0))
  const oy = Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0))
  return ox * oy
}

function medianOf(arr: number[]): number {
  if (!arr.length) return 0
  const s = arr.slice().sort((a, b) => a - b)
  const mid = s.length >> 1
  return s.length & 1 ? s[mid] : (s[mid - 1] + s[mid]) / 2
}

function quantileSorted(sorted: Float32Array, q: number): number {
  if (!sorted.length) return 0
  const pos = clamp(q, 0, 1) * (sorted.length - 1)
  const lo = Math.floor(pos)
  const hi = Math.min(sorted.length - 1, lo + 1)
  const frac = pos - lo
  return sorted[lo] + (sorted[hi] - sorted[lo]) * frac
}

function computeCandidateCost(
  c: Pick<MarkCandidate, 'slot' | 'faceOverlap' | 'torsoOverlap' | 'meanEdge' | 'p90Edge' | 'highEdgeShare' | 'glareShare' | 'contrast' | 'scrimAlpha' | 'stdLum' | 'skinShare' | 'saliency'>,
  haloEdge: number,
  storyShape: boolean,
): number {
  const facePenalty = c.faceOverlap > 0 ? 12.0 + c.faceOverlap * 30.0 : 0
  const torsoPenalty = c.torsoOverlap * 1.15
  const clutterCost = c.meanEdge * 4.2 + c.p90Edge * 1.8 + c.highEdgeShare * 2.4 + haloEdge * 1.3
  const glareCost = c.glareShare * 3.8
  const contrastCost = Math.max(0, TARGET_CONTRAST - c.contrast) * 0.45 + c.scrimAlpha * 0.75 + c.stdLum * 1.2
  const skinCost = c.skinShare * 1.3
  const saliencyCost = c.saliency * 0.35
  let bias = ANCHOR_BIAS[c.slot] ?? 0
  if (storyShape) {
    if (c.slot === 'br') bias += 0.18
    else if (c.slot === 'tr') bias += 0.22
  }
  return r4(facePenalty + torsoPenalty + clutterCost + glareCost + contrastCost + skinCost + saliencyCost + bias)
}

function buildReason(winner: MarkCandidate, candidates: MarkCandidate[], preferredApplied: boolean): string {
  const parts: string[] = [`${SLOT_LABEL[winner.slot]} (${winner.polarity}, ${winner.contrast}:1)`]
  if (preferredApplied && winner.slot !== 'br') {
    parts.push('matched gallery anchor')
  }
  const br = candidates.find((c) => c.slot === 'br')
  if (br && winner.slot !== 'br') {
    const why: string[] = []
    if (br.faceOverlap > 0) why.push('face')
    if (br.highEdgeShare > 0.2 || br.meanEdge > 0.09) why.push('clutter')
    if (br.glareShare > 0.08) why.push('glare')
    if (!why.length && br.torsoOverlap > 0.15) why.push('subject')
    if (!why.length && br.skinShare > 0.18) why.push('skin tone')
    if (!why.length && br.contrast < winner.contrast - 0.5) why.push('low contrast')
    if (why.length) parts.push(`avoided ${why.join('/')} in br`)
  }
  return parts.join(' — ')
}

function pickBestCandidate(
  candidates: MarkCandidate[],
  prefer?: MarkSlot | null,
  hysteresis = DEFAULT_HYSTERESIS,
): { winner: MarkCandidate; preferredApplied: boolean } {
  const sorted = candidates.slice().sort((a, b) => a.cost - b.cost || (ANCHOR_BIAS[a.slot] - ANCHOR_BIAS[b.slot]))
  let winner = sorted[0]
  let preferredApplied = false
  if (prefer) {
    const pref = candidates.find((c) => c.slot === prefer)
    if (pref && pref.faceOverlap === 0 && (winner.faceOverlap > 0 || pref.cost <= winner.cost + hysteresis)) {
      preferredApplied = pref.slot !== winner.slot
      winner = pref
    }
  }
  return { winner, preferredApplied }
}

/**
 * Analyze an oriented downsampled RGBA/RGB buffer and pick the best watermark slot + polarity.
 */
export function analyzePixelsForMark(
  px: PixelBuffer,
  dims: { w: number; h: number },
  plate: { w: number; h: number },
  opts: MarkAnalyzeOptions = {},
): MarkPlan {
  const sw = Math.max(1, Math.round(px.width))
  const sh = Math.max(1, Math.round(px.height))
  const ch = px.channels || Math.max(3, Math.round(px.data.length / (sw * sh)))
  const n = sw * sh
  const data = px.data

  const lum = new Float32Array(n)
  const chroma = new Float32Array(n)
  const skin = new Uint8Array(n)
  const bR: number[] = []
  const bG: number[] = []
  const bB: number[] = []

  const marginX = Math.max(1, Math.round(sw * 0.12))
  const marginY = Math.max(1, Math.round(sh * 0.12))

  for (let y = 0; y < sh; y++) {
    const row = y * sw
    for (let x = 0; x < sw; x++) {
      const idx = row + x
      const p = idx * ch
      const r = data[p]
      const g = data[p + 1]
      const b = data[p + 2]
      lum[idx] = 0.2126 * SRGB_LUT[r] + 0.7152 * SRGB_LUT[g] + 0.0722 * SRGB_LUT[b]
      const mx = r > g ? (r > b ? r : b) : (g > b ? g : b)
      const mn = r < g ? (r < b ? r : b) : (g < b ? g : b)
      chroma[idx] = (mx - mn) / 255

      const yVal = 0.299 * r + 0.587 * g + 0.114 * b
      const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b
      const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b
      if (yVal > 55 && cb >= 77 && cb <= 127 && cr >= 133 && cr <= 173 && r > g && r > b && (r - mn) > 15) {
        skin[idx] = 1
      }

      if (x < marginX || x >= sw - marginX || y < marginY || y >= sh - marginY) {
        bR.push(r)
        bG.push(g)
        bB.push(b)
      }
    }
  }

  const medR = medianOf(bR)
  const medG = medianOf(bG)
  const medB = medianOf(bB)

  // Sobel gradient magnitude on relative luminance, normalized by 4.0 and clamped to [0, 1]
  const grad = new Float32Array(n)
  for (let y = 0; y < sh; y++) {
    const ym = y > 0 ? y - 1 : 0
    const yp = y < sh - 1 ? y + 1 : sh - 1
    for (let x = 0; x < sw; x++) {
      const xm = x > 0 ? x - 1 : 0
      const xp = x < sw - 1 ? x + 1 : sw - 1
      const a = lum[ym * sw + xm]
      const b = lum[ym * sw + x]
      const c = lum[ym * sw + xp]
      const d = lum[y * sw + xm]
      const f = lum[y * sw + xp]
      const g = lum[yp * sw + xm]
      const h = lum[yp * sw + x]
      const i = lum[yp * sw + xp]
      const gx = -a + c - 2 * d + 2 * f - g + i
      const gy = -a - 2 * b - c + g + 2 * h + i
      const sobel = Math.hypot(gx, gy) / 4.0
      const lap = Math.abs(4 * lum[y * sw + x] - b - d - f - h) / 4.0
      const mag = Math.max(sobel, lap * 0.65)
      grad[y * sw + x] = mag > 1 ? 1 : mag
    }
  }

  const W = Math.max(1, Math.round(dims.w))
  const H = Math.max(1, Math.round(dims.h))
  const pw = Math.max(1, Math.round(plate.w))
  const ph = Math.max(1, Math.round(plate.h))
  const storyShape = isStoryShape(W, H, opts.cropSafe)
  const boxes = candidateBoxes(W, H, pw, ph, { allowCenter: opts.allowCenter, cropSafe: opts.cropSafe })
  const faces = normalizeFaces(opts.faces, opts.face)
  const allowLight = opts.allowLight !== false
  const targetContrast = opts.targetContrast || TARGET_CONTRAST

  const candidates: MarkCandidate[] = []
  const haloMap = new Map<MarkSlot, number>()

  for (const box of boxes) {
    const nx0 = box.x / W
    const ny0 = box.y / H
    const nx1 = (box.x + box.w) / W
    const ny1 = (box.y + box.h) / H
    const slotRect: NormRect = { x0: nx0, y0: ny0, x1: nx1, y1: ny1 }
    const slotArea = Math.max(1e-6, (nx1 - nx0) * (ny1 - ny0))

    let faceOv = 0
    let torsoOv = 0
    for (const f of faces) {
      faceOv += overlapArea(slotRect, f.head) / slotArea
      torsoOv += overlapArea(slotRect, f.torso) / slotArea
    }
    torsoOv = Math.min(1, torsoOv)

    const gx0 = clamp(Math.floor(nx0 * sw), 0, sw - 1)
    const gy0 = clamp(Math.floor(ny0 * sh), 0, sh - 1)
    const gx1 = clamp(Math.ceil(nx1 * sw), gx0 + 1, sw)
    const gy1 = clamp(Math.ceil(ny1 * sh), gy0 + 1, sh)

    const cnt = (gx1 - gx0) * (gy1 - gy0)
    const lumVals = new Float32Array(cnt)
    const edgeVals = new Float32Array(cnt)
    let sumL = 0
    let sumG = 0
    let sumC = 0
    let highEdge = 0
    let skinCnt = 0
    let salSum = 0
    let k = 0

    for (let y = gy0; y < gy1; y++) {
      const row = y * sw
      for (let x = gx0; x < gx1; x++) {
        const idx = row + x
        const lv = lum[idx]
        const gv = grad[idx]
        lumVals[k] = lv
        edgeVals[k] = gv
        sumL += lv
        sumG += gv
        sumC += chroma[idx]
        if (gv > 0.16) highEdge++
        skinCnt += skin[idx]
        const p = idx * ch
        salSum += Math.hypot(data[p] - medR, data[p + 1] - medG, data[p + 2] - medB) / 441.67
        k++
      }
    }

    const meanLum = sumL / cnt
    const meanChroma = sumC / cnt
    let varL = 0
    for (let i = 0; i < cnt; i++) {
      const d = lumVals[i] - meanLum
      varL += d * d
    }
    const stdLum = Math.sqrt(varL / cnt)

    lumVals.sort()
    edgeVals.sort()
    const p10Lum = quantileSorted(lumVals, 0.1)
    const p90Lum = quantileSorted(lumVals, 0.9)
    const meanEdge = sumG / cnt
    const p90Edge = quantileSorted(edgeVals, 0.9)
    const highEdgeShare = highEdge / cnt

    let glareCnt = 0
    for (let y = gy0; y < gy1; y++) {
      const row = y * sw
      for (let x = gx0; x < gx1; x++) {
        const idx = row + x
        const lv = lum[idx]
        const gv = grad[idx]
        const cv = chroma[idx]
        if ((lv > 0.88 && (gv > 0.08 || stdLum > 0.1)) || (cv > 0.52 && lv > 0.3)) {
          glareCnt++
        }
      }
    }
    const glareShare = glareCnt / cnt
    const skinShare = skinCnt / cnt
    const saliency = salSum / cnt

    // 25% breathing halo ring outside the slot
    const padX = Math.max(1, Math.round((gx1 - gx0) * 0.25))
    const padY = Math.max(1, Math.round((gy1 - gy0) * 0.25))
    const hx0 = clamp(gx0 - padX, 0, sw - 1)
    const hy0 = clamp(gy0 - padY, 0, sh - 1)
    const hx1 = clamp(gx1 + padX, hx0 + 1, sw)
    const hy1 = clamp(gy1 + padY, hy0 + 1, sh)
    let haloSum = 0
    let haloCnt = 0
    for (let y = hy0; y < hy1; y++) {
      const row = y * sw
      for (let x = hx0; x < hx1; x++) {
        if (x >= gx0 && x < gx1 && y >= gy0 && y < gy1) continue
        haloSum += grad[row + x]
        haloCnt++
      }
    }
    const haloEdge = haloCnt ? haloSum / haloCnt : meanEdge
    haloMap.set(box.slot, haloEdge)

    const style = solvePlateStyle({ meanLum, p10Lum, p90Lum, meanEdge, p90Edge, meanChroma }, allowLight, targetContrast)
    const partial: MarkCandidate = {
      slot: box.slot,
      x: box.x,
      y: box.y,
      w: box.w,
      h: box.h,
      polarity: style.polarity,
      scrimAlpha: style.scrimAlpha,
      contrast: style.contrast,
      cost: 0,
      faceOverlap: r4(faceOv),
      torsoOverlap: r4(torsoOv),
      meanLum: r4(meanLum),
      stdLum: r4(stdLum),
      p10Lum: r4(p10Lum),
      p90Lum: r4(p90Lum),
      meanEdge: r4(meanEdge),
      p90Edge: r4(p90Edge),
      highEdgeShare: r4(highEdgeShare),
      glareShare: r4(glareShare),
      skinShare: r4(skinShare),
      saliency: r4(saliency),
      meanChroma: r4(meanChroma),
    }
    partial.cost = computeCandidateCost(partial, haloEdge, storyShape)
    candidates.push(partial)
  }

  const { winner, preferredApplied } = pickBestCandidate(candidates, opts.prefer, opts.hysteresis ?? DEFAULT_HYSTERESIS)
  return {
    v: MARK_PLACE_VERSION,
    slot: winner.slot,
    polarity: winner.polarity,
    scrimAlpha: winner.scrimAlpha,
    contrast: winner.contrast,
    reason: buildReason(winner, candidates, preferredApplied),
    candidates,
    analyzedAt: { w: sw, h: sh },
  }
}

/**
 * Re-evaluate a precomputed `MarkPlan` for target dimensions, crop-safe bounds,
 * `allowLight`, updated faces, or gallery `prefer` slot without re-decoding pixels.
 */
export function selectFromPlan(
  plan: MarkPlan,
  dims: { w: number; h: number },
  plate: { w: number; h: number },
  opts: MarkAnalyzeOptions = {},
): MarkPlan {
  const W = Math.max(1, Math.round(dims.w))
  const H = Math.max(1, Math.round(dims.h))
  const pw = Math.max(1, Math.round(plate.w))
  const ph = Math.max(1, Math.round(plate.h))
  const storyShape = isStoryShape(W, H, opts.cropSafe)
  const boxes = candidateBoxes(W, H, pw, ph, { allowCenter: opts.allowCenter, cropSafe: opts.cropSafe })
  const faces = normalizeFaces(opts.faces, opts.face)
  const allowLight = opts.allowLight !== false
  const targetContrast = opts.targetContrast || TARGET_CONTRAST
  const bySlot = new Map<MarkSlot, MarkCandidate>()
  for (const c of Array.isArray(plan.candidates) ? plan.candidates : []) bySlot.set(c.slot, c)

  const candidates: MarkCandidate[] = boxes.map((box) => {
    const base = bySlot.get(box.slot)
    const nx0 = box.x / W
    const ny0 = box.y / H
    const nx1 = (box.x + box.w) / W
    const ny1 = (box.y + box.h) / H
    const slotRect: NormRect = { x0: nx0, y0: ny0, x1: nx1, y1: ny1 }
    const slotArea = Math.max(1e-6, (nx1 - nx0) * (ny1 - ny0))

    let faceOv = base ? base.faceOverlap : 0
    let torsoOv = base ? base.torsoOverlap : 0
    if (faces.length) {
      let fSum = 0
      let tSum = 0
      for (const f of faces) {
        fSum += overlapArea(slotRect, f.head) / slotArea
        tSum += overlapArea(slotRect, f.torso) / slotArea
      }
      faceOv = r4(fSum)
      torsoOv = r4(Math.min(1, tSum))
    }

    const stats = base
      ? {
          meanLum: base.meanLum,
          stdLum: base.stdLum,
          p10Lum: base.p10Lum,
          p90Lum: base.p90Lum,
          meanEdge: base.meanEdge,
          p90Edge: base.p90Edge,
          highEdgeShare: base.highEdgeShare,
          glareShare: base.glareShare,
          skinShare: base.skinShare,
          saliency: base.saliency,
          meanChroma: base.meanChroma,
        }
      : {
          meanLum: 0.15,
          stdLum: 0.05,
          p10Lum: 0.1,
          p90Lum: 0.2,
          meanEdge: 0,
          p90Edge: 0,
          highEdgeShare: 0,
          glareShare: 0,
          skinShare: 0,
          saliency: 0,
          meanChroma: 0,
        }
    const style = solvePlateStyle(stats, allowLight, targetContrast)
    const cand: MarkCandidate = {
      slot: box.slot,
      x: box.x,
      y: box.y,
      w: box.w,
      h: box.h,
      polarity: style.polarity,
      scrimAlpha: style.scrimAlpha,
      contrast: style.contrast,
      cost: 0,
      faceOverlap: faceOv,
      torsoOverlap: torsoOv,
      ...stats,
    }
    cand.cost = computeCandidateCost(cand, stats.meanEdge, storyShape)
    return cand
  })

  const { winner, preferredApplied } = pickBestCandidate(candidates, opts.prefer, opts.hysteresis ?? DEFAULT_HYSTERESIS)
  return {
    v: MARK_PLACE_VERSION,
    slot: winner.slot,
    polarity: winner.polarity,
    scrimAlpha: winner.scrimAlpha,
    contrast: winner.contrast,
    reason: buildReason(winner, candidates, preferredApplied),
    candidates,
    ...(plan.analyzedAt ? { analyzedAt: plan.analyzedAt } : {}),
  }
}

/**
 * Pure geometric multi-face fallback when pixels are not analyzed.
 */
export function geometryOnlyPlan(
  dims: { w: number; h: number },
  plate: { w: number; h: number },
  opts: MarkAnalyzeOptions = {},
): MarkPlan {
  const W = Math.max(1, Math.round(dims.w))
  const H = Math.max(1, Math.round(dims.h))
  const pw = Math.max(1, Math.round(plate.w))
  const ph = Math.max(1, Math.round(plate.h))
  const storyShape = isStoryShape(W, H, opts.cropSafe)
  const boxes = candidateBoxes(W, H, pw, ph, { allowCenter: opts.allowCenter, cropSafe: opts.cropSafe })
  const faces = normalizeFaces(opts.faces, opts.face)

  const candidates: MarkCandidate[] = boxes.map((box) => {
    const slotRect: NormRect = { x0: box.x / W, y0: box.y / H, x1: (box.x + box.w) / W, y1: (box.y + box.h) / H }
    const slotArea = Math.max(1e-6, (slotRect.x1 - slotRect.x0) * (slotRect.y1 - slotRect.y0))
    let faceOv = 0
    let torsoOv = 0
    for (const f of faces) {
      faceOv += overlapArea(slotRect, f.head) / slotArea
      torsoOv += overlapArea(slotRect, f.torso) / slotArea
    }
    torsoOv = Math.min(1, torsoOv)
    const cand: MarkCandidate = {
      slot: box.slot,
      x: box.x,
      y: box.y,
      w: box.w,
      h: box.h,
      polarity: 'ondark',
      scrimAlpha: 0.46,
      contrast: 10.6,
      cost: 0,
      faceOverlap: r4(faceOv),
      torsoOverlap: r4(torsoOv),
      meanLum: 0.2,
      stdLum: 0.05,
      p10Lum: 0.15,
      p90Lum: 0.25,
      meanEdge: 0,
      p90Edge: 0,
      highEdgeShare: 0,
      glareShare: 0,
      skinShare: 0,
      saliency: 0,
    }
    let bias = ANCHOR_BIAS[box.slot] ?? 0
    if (storyShape) {
      if (box.slot === 'br') bias += 0.18
      else if (box.slot === 'tr') bias += 0.22
    }
    cand.cost = r4((faceOv > 0 ? 12.0 + faceOv * 30.0 : 0) + torsoOv * 1.15 + bias)
    return cand
  })

  const { winner, preferredApplied } = pickBestCandidate(candidates, opts.prefer, opts.hysteresis ?? DEFAULT_HYSTERESIS)
  return {
    v: MARK_PLACE_VERSION,
    slot: winner.slot,
    polarity: winner.polarity,
    scrimAlpha: winner.scrimAlpha,
    contrast: winner.contrast,
    reason: buildReason(winner, candidates, preferredApplied),
    candidates,
  }
}

/**
 * 2-pass gallery coherence stabilizer:
 * Pass 1 picks the modal winning slot across face-free photos.
 * Pass 2 holds that modal slot on any photo where it is face-free and within `hysteresis`
 * of that photo's adaptive minimum cost; otherwise breaks away decisively.
 */
export function stabilizeGalleryMarks(
  plans: MarkPlan[],
  opts: { hysteresis?: number } = {},
): { modalSlot: MarkSlot; heldCount: number; adaptedCount: number; plans: MarkPlan[] } {
  if (!Array.isArray(plans) || !plans.length) {
    return { modalSlot: 'br', heldCount: 0, adaptedCount: 0, plans: [] }
  }
  const hysteresis = typeof opts.hysteresis === 'number' ? opts.hysteresis : GALLERY_HYSTERESIS
  const counts = new Map<MarkSlot, number>()
  for (const p of plans) {
    if (!p || !Array.isArray(p.candidates) || !p.candidates.length) continue
    const win = p.candidates.find((c) => c.slot === p.slot)
    if (win && win.faceOverlap === 0) {
      counts.set(p.slot, (counts.get(p.slot) || 0) + 1)
    }
  }
  let modalSlot: MarkSlot = 'br'
  let bestCount = -1
  for (const slot of MARK_SLOTS) {
    const n = counts.get(slot) || 0
    if (n > bestCount) {
      bestCount = n
      modalSlot = slot
    }
  }
  if (bestCount <= 0) modalSlot = plans[0]?.slot || 'br'

  let heldCount = 0
  let adaptedCount = 0
  const out = plans.map((p) => {
    if (!p || !Array.isArray(p.candidates) || !p.candidates.length) return p
    const sorted = p.candidates.slice().sort((a, b) => a.cost - b.cost || (ANCHOR_BIAS[a.slot] - ANCHOR_BIAS[b.slot]))
    const best = sorted[0]
    const modalCand = p.candidates.find((c) => c.slot === modalSlot)
    if (modalCand && modalCand.faceOverlap === 0 && (best.faceOverlap > 0 || modalCand.cost <= best.cost + hysteresis)) {
      heldCount++
      const moved = modalCand.slot !== best.slot
      return {
        ...p,
        slot: modalCand.slot,
        polarity: modalCand.polarity,
        scrimAlpha: modalCand.scrimAlpha,
        contrast: modalCand.contrast,
        reason: moved ? buildReason(modalCand, p.candidates, true) : p.reason,
      }
    }
    adaptedCount++
    return {
      ...p,
      slot: best.slot,
      polarity: best.polarity,
      scrimAlpha: best.scrimAlpha,
      contrast: best.contrast,
      reason: buildReason(best, p.candidates, false),
    }
  })

  return { modalSlot, heldCount, adaptedCount, plans: out }
}
