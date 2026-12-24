/**
 * seo/og-card.ts — Studio-aligned 1200x630 Open Graph SVG card builder (MIT).
 * Mirrors studio/svg/cover.mjs & studio/svg/brandcard.mjs geometry: 48px safe frame,
 * corner registration ticks, editorial rule, accent bar, badges, and clean typography slots.
 * Zero runtime dependencies, ES2020-safe, no DOM globals.
 */

export interface OgCardSpec {
  appId: string
  title: string
  subtitle: string
  eyebrow?: string
  domain: string
  accentHex: string
  bgHex?: string
  inkHex?: string
  footerNote?: string
  badges?: ReadonlyArray<string>
  monogram?: string
}

export interface OgCardTextRun {
  role: 'eyebrow' | 'title' | 'subtitle' | 'domain' | 'badge' | 'footer' | 'mark'
  text: string
  x: number
  y: number
  size: number
  font: 'anton' | 'plex700' | 'plex500' | 'sans700' | 'sans400'
  fill: string
  letterSpacing?: number
  maxWidth?: number
  lineHeight?: number
  lines?: ReadonlyArray<string>
}

export interface OgCardBadgeBox {
  x: number
  y: number
  w: number
  h: number
  text: string
  textX: number
  textY: number
  fontSize: number
}

export interface OgCardLayout {
  width: 1200
  height: 630
  bg: string
  ink: string
  accent: string
  mutedInk: string
  safeBox: { x: number; y: number; w: number; h: number }
  runs: OgCardTextRun[]
  badgeBoxes: OgCardBadgeBox[]
  chromeParts: string[]
}

export type OgTextPathRenderer = (run: OgCardTextRun) => string

export type OgTextWidthMeasurer = (
  text: string,
  font: OgCardTextRun['font'],
  size: number,
  letterSpacing: number,
) => number

function escapeXml(value: string): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function wrapWordsApprox(text: string, maxCharsPerLine: number, maxLines: number): string[] {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return []
  const lines: string[] = []
  let cur = ''
  for (let i = 0; i < words.length; i++) {
    const w = words[i]
    const next = cur ? cur + ' ' + w : w
    if (!cur || next.length <= maxCharsPerLine) {
      cur = next
    } else {
      lines.push(cur)
      cur = w
      if (lines.length >= maxLines - 1) {
        const rest = words.slice(i + 1)
        if (rest.length > 0) cur = cur + ' ' + rest.join(' ')
        break
      }
    }
  }
  if (cur && lines.length < maxLines) lines.push(cur)
  return lines.slice(0, maxLines)
}

function isLightHex(hex: string): boolean {
  const h = String(hex || '').replace('#', '')
  if (!/^[0-9a-f]{6}$/i.test(h)) return false
  const r = parseInt(h.slice(0, 2), 16) / 255
  const g = parseInt(h.slice(2, 4), 16) / 255
  const b = parseInt(h.slice(4, 6), 16) / 255
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.55
}

/**
 * Compute deterministic Studio-aligned 1200x630 OG card layout geometry & text runs.
 * Can be rendered directly with `<text>` elements via `buildOgCardSvg(spec)` or
 * vectorized into `<path>` glyphs via `pathRenderer` using `studio/svg/text.mjs`.
 */
export function buildOgCardLayout(
  spec: OgCardSpec,
  options?: { measureText?: OgTextWidthMeasurer },
): OgCardLayout {
  const W = 1200
  const H = 630
  const bg = spec.bgHex || '#141414'
  const light = isLightHex(bg)
  const ink = spec.inkHex || (light ? '#141414' : '#F2F0E6')
  const accent = spec.accentHex || '#FF6600'
  const mutedInk = light ? '#4B483F' : '#C4C0B2'
  const hairline = light ? 'rgba(20,20,20,0.18)' : 'rgba(242,240,230,0.18)'
  const badgeBg = light ? 'rgba(20,20,20,0.06)' : 'rgba(242,240,230,0.08)'
  const badgeStroke = light ? 'rgba(20,20,20,0.22)' : 'rgba(242,240,230,0.24)'
  const pad = 48
  const safe = { x: pad, y: pad, w: W - pad * 2, h: H - pad * 2 }

  const measureWidth = (
    text: string,
    font: OgCardTextRun['font'],
    size: number,
    ls: number,
  ): number => {
    if (options && options.measureText) {
      return options.measureText(text, font, size, ls)
    }
    const factor = font === 'anton' ? 0.56 : 0.61
    return text.length * (size * factor + ls)
  }

  const chromeParts: string[] = [
    `<defs>`,
    `  <pattern id="og-grid" width="16" height="16" patternUnits="userSpaceOnUse">`,
    `    <circle cx="8" cy="8" r="1.15" fill="${ink}" fill-opacity="0.065"/>`,
    `  </pattern>`,
    `  <linearGradient id="og-accent-glow" x1="0" y1="0" x2="1" y2="1">`,
    `    <stop offset="0%" stop-color="${accent}" stop-opacity="0.18"/>`,
    `    <stop offset="65%" stop-color="${accent}" stop-opacity="0"/>`,
    `  </linearGradient>`,
    `</defs>`,
    `<rect width="${W}" height="${H}" fill="${bg}"/>`,
    `<rect width="${W}" height="${H}" fill="url(#og-grid)"/>`,
    `<rect width="${W}" height="${H}" fill="url(#og-accent-glow)"/>`,
    // Top-left & bottom-right Studio registration frame
    `<rect x="${safe.x}" y="${safe.y}" width="${safe.w}" height="${safe.h}" fill="none" stroke="${hairline}" stroke-width="1.5"/>`,
    // Corner registration ticks
    `<path d="M${safe.x - 10} ${safe.y}h20M${safe.x} ${safe.y - 10}v20M${safe.x + safe.w - 10} ${safe.y}h20M${safe.x + safe.w} ${safe.y - 10}v20M${safe.x - 10} ${safe.y + safe.h}h20M${safe.x} ${safe.y + safe.h - 10}v20M${safe.x + safe.w - 10} ${safe.y + safe.h}h20M${safe.x + safe.w} ${safe.y + safe.h - 10}v20" stroke="${accent}" stroke-width="2" stroke-opacity="0.72"/>`,
    // Left accent spine
    `<rect x="${safe.x}" y="${safe.y}" width="8" height="${safe.h}" fill="${accent}"/>`,
  ]

  const contentX = safe.x + 44
  const contentRight = safe.x + safe.w - 44
  const contentW = contentRight - contentX
  const runs: OgCardTextRun[] = []

  // Top bar: eyebrow left + optional monogram plate right
  const eyebrowText = (spec.eyebrow || spec.appId).toUpperCase()
  runs.push({
    role: 'eyebrow',
    text: eyebrowText,
    x: contentX,
    y: safe.y + 62,
    size: 20,
    font: 'plex700',
    fill: accent,
    letterSpacing: 3.2,
    maxWidth: contentW - 180,
  })

  if (spec.monogram) {
    const mono = String(spec.monogram).trim()
    const monoTextW = measureWidth(mono, 'anton', 22, 1.4)
    const plateW = Math.max(66, Math.round(monoTextW + 32))
    const plateH = 44
    const plateX = contentRight - plateW
    const plateY = safe.y + 34
    chromeParts.push(
      `<rect x="${plateX + 4}" y="${plateY + 4}" width="${plateW}" height="${plateH}" rx="6" fill="${accent}"/>`,
      `<rect x="${plateX}" y="${plateY}" width="${plateW}" height="${plateH}" rx="6" fill="${bg}" stroke="${ink}" stroke-width="2"/>`,
    )
    runs.push({
      role: 'mark',
      text: mono,
      x: Math.round(plateX + (plateW - monoTextW) / 2),
      y: plateY + 30,
      size: 22,
      font: 'anton',
      fill: ink,
      letterSpacing: 1.4,
      maxWidth: plateW - 20,
    })
  }

  // Editorial horizontal divider under eyebrow
  chromeParts.push(
    `<rect x="${contentX}" y="${safe.y + 88}" width="110" height="4" fill="${accent}"/>`,
    `<rect x="${contentX + 118}" y="${safe.y + 89.5}" width="${contentW - 118}" height="1" fill="${hairline}"/>`,
  )

  // Main headline (Anton display style)
  const rawTitle = String(spec.title || spec.appId).toUpperCase()
  const titleLines = wrapWordsApprox(rawTitle, 24, 2)
  const titleSize = titleLines.length > 1 || rawTitle.length > 18 ? 72 : 88
  const titleLh = Math.round(titleSize * 1.04)
  const titleStartY = safe.y + (titleLines.length > 1 ? 174 : 196)
  runs.push({
    role: 'title',
    text: titleLines.join('\n'),
    lines: titleLines,
    x: contentX,
    y: titleStartY,
    size: titleSize,
    font: 'anton',
    fill: ink,
    letterSpacing: 0.8,
    maxWidth: contentW,
    lineHeight: titleLh,
  })

  // Subtitle (IBM Plex Sans 400)
  const subLines = wrapWordsApprox(spec.subtitle, 56, 2)
  const subStartY = titleStartY + titleLines.length * titleLh + 22
  runs.push({
    role: 'subtitle',
    text: subLines.join('\n'),
    lines: subLines,
    x: contentX,
    y: subStartY,
    size: 28,
    font: 'sans400',
    fill: mutedInk,
    letterSpacing: 0,
    maxWidth: contentW - 40,
    lineHeight: 38,
  })

  // Badges row (up to 3 concise pills above the footer rule)
  const badgeBoxes: OgCardBadgeBox[] = []
  const badges = (spec.badges || []).slice(0, 3)
  let bx = contentX
  const by = safe.y + safe.h - 122
  for (let i = 0; i < badges.length; i++) {
    const label = String(badges[i] || '').trim()
    if (!label) continue
    const fontSize = 17
    const textW = measureWidth(label, 'plex500', fontSize, 0.4)
    const estW = Math.max(92, Math.round(textW + 32))
    const bh = 36
    if (bx + estW > contentRight) break
    chromeParts.push(
      `<rect x="${bx}" y="${by}" width="${estW}" height="${bh}" rx="6" fill="${badgeBg}" stroke="${badgeStroke}" stroke-width="1.2"/>`,
    )
    const box: OgCardBadgeBox = {
      x: bx,
      y: by,
      w: estW,
      h: bh,
      text: label,
      textX: Math.round(bx + (estW - textW) / 2),
      textY: by + 24,
      fontSize,
    }
    badgeBoxes.push(box)
    runs.push({
      role: 'badge',
      text: label,
      x: box.textX,
      y: box.textY,
      size: fontSize,
      font: 'plex500',
      fill: ink,
      letterSpacing: 0.4,
      maxWidth: estW - 24,
    })
    bx += estW + 12
  }

  // Footer bar: domain pill on left + optional footerNote on right
  const footerRuleY = safe.y + safe.h - 66
  chromeParts.push(
    `<rect x="${contentX}" y="${footerRuleY}" width="${contentW}" height="1.5" fill="${hairline}"/>`,
  )

  const domainText = String(spec.domain || '').trim()
  const domainTextW = measureWidth(domainText, 'plex700', 18, 0.6)
  const domainPillW = Math.max(190, Math.round(domainTextW + 32))
  const domainPillY = safe.y + safe.h - 48
  chromeParts.push(
    `<rect x="${contentX}" y="${domainPillY}" width="${domainPillW}" height="34" rx="5" fill="${accent}"/>`,
  )
  runs.push({
    role: 'domain',
    text: domainText,
    x: Math.round(contentX + (domainPillW - domainTextW) / 2),
    y: domainPillY + 23,
    size: 18,
    font: 'plex700',
    fill: isLightHex(accent) ? '#141414' : '#FFFFFF',
    letterSpacing: 0.6,
    maxWidth: domainPillW - 24,
  })

  if (spec.footerNote) {
    const note = String(spec.footerNote).trim()
    runs.push({
      role: 'footer',
      text: note,
      x: contentX + domainPillW + 20,
      y: domainPillY + 23,
      size: 18,
      font: 'sans700',
      fill: mutedInk,
      letterSpacing: 0.3,
      maxWidth: contentRight - (contentX + domainPillW + 20),
    })
  }

  return {
    width: W,
    height: H,
    bg,
    ink,
    accent,
    mutedInk,
    safeBox: safe,
    runs,
    badgeBoxes,
    chromeParts,
  }
}

function defaultTextSvg(run: OgCardTextRun): string {
  const family =
    run.font === 'anton'
      ? "'Anton', 'Impact', 'Arial Black', sans-serif"
      : run.font === 'sans400' || run.font === 'sans700'
        ? "'IBM Plex Sans', system-ui, -apple-system, sans-serif"
        : "'IBM Plex Mono', ui-monospace, monospace"
  const weight = run.font === 'anton' || run.font === 'plex700' || run.font === 'sans700' ? '700' : run.font === 'plex500' ? '500' : '400'
  const ls = run.letterSpacing ? ` letter-spacing="${run.letterSpacing}"` : ''
  const lines = run.lines && run.lines.length > 0 ? run.lines : [run.text]
  const lh = run.lineHeight || Math.round(run.size * 1.15)
  const out: string[] = []
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (!line) continue
    out.push(
      `<text x="${run.x}" y="${run.y + i * lh}" font-family="${family}" font-size="${run.size}" font-weight="${weight}" fill="${run.fill}"${ls}>${escapeXml(line)}</text>`,
    )
  }
  return out.join('')
}

/**
 * Render a 1200x630 Open Graph SVG card aligned with Studio's cover/brandcard aesthetic.
 * Optionally pass `pathRenderer` (e.g. powered by `studio/svg/text.mjs` `runPath`) to
 * emit font-free `<path>` glyphs for deterministic resvg rasterization.
 */
export function buildOgCardSvg(
  spec: OgCardSpec,
  options?: { pathRenderer?: OgTextPathRenderer; measureText?: OgTextWidthMeasurer },
): string {
  const layout = buildOgCardLayout(spec, options)
  const renderRun = options && options.pathRenderer ? options.pathRenderer : defaultTextSvg
  const textParts: string[] = []
  for (let i = 0; i < layout.runs.length; i++) {
    const markup = renderRun(layout.runs[i])
    if (markup) textParts.push(markup)
  }
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${layout.width}" height="${layout.height}" viewBox="0 0 ${layout.width} ${layout.height}">`,
    layout.chromeParts.join('\n'),
    textParts.join('\n'),
    `</svg>`,
  ].join('\n')
}
