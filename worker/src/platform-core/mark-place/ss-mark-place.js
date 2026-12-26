/* ss-mark-place.js — Zero-dependency smart watermark placement & Canvas runtime (MIT).
 * Strict-CSP safe (no innerHTML, no eval). Parity twin of src/mark-place/mark-place.ts.
 * Exposes window.SSMarkPlace (and globalThis.SSMarkPlace).
 */
(function (global) {
  'use strict';

//
// Zero-dependency pure ES module runtime twin of src/mark-place/mark-place.ts (MIT).
// Copied verbatim by scripts/build.mjs in both --ts and JS modes for plain-JS Workers, CLIs, and browsers.
//
// Pure, zero-dependency, deterministic pixel analysis + WCAG contrast solver + 2-pass
// gallery coherence stabilizer. No learned models, no network calls.

const MARK_PLACE_VERSION = 1;
const MARK_SLOTS = Object.freeze(['br', 'bl', 'bc', 'tr', 'tl', 'tc']);
const TARGET_CONTRAST = 7.0;
const DEFAULT_HYSTERESIS = 0.26;
const GALLERY_HYSTERESIS = 0.28;

const ANCHOR_BIAS = Object.freeze({
  br: 0.0,
  bl: 0.09,
  bc: 0.22,
  tl: 0.26,
  tr: 0.32,
  tc: 0.42,
});

const SLOT_LABEL = Object.freeze({
  br: 'bottom-right',
  bl: 'bottom-left',
  bc: 'bottom-center',
  tr: 'top-right',
  tl: 'top-left',
  tc: 'top-center',
});

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const r3 = (v) => Math.round(v * 1000) / 1000;
const r2 = (v) => Math.round(v * 100) / 100;
const r4 = (v) => Math.round(v * 10000) / 10000;

const SRGB_LUT = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  const c = i / 255;
  SRGB_LUT[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function isStoryShape(W, H, cropSafe) {
  return cropSafe === 'story' || H / Math.max(1, W) >= 1.7;
}

/** Candidate placement boxes on a `W`×`H` display frame for a `pw`×`ph` watermark plate. */
function candidateBoxes(W, H, pw, ph, opts = {}) {
  const safeW = Math.max(1, Math.round(W));
  const safeH = Math.max(1, Math.round(H));
  const rawMargin = Math.max(8, Math.round(Math.min(safeW, safeH) * 0.032));
  const maxMarginX = Math.max(0, Math.floor((safeW - pw) / 2));
  const maxMarginY = Math.max(0, Math.floor((safeH - ph) / 2));
  const margin = Math.min(rawMargin, maxMarginX, maxMarginY);

  let left = margin;
  let right = safeW - margin;
  let top = margin;
  let bottom = safeH - margin;

  if (isStoryShape(safeW, safeH, opts.cropSafe)) {
    top = Math.max(margin, Math.round((safeH * 250) / 1920));
    const foot = Math.max(margin, Math.round((safeH * 310) / 1920));
    bottom = safeH - foot;
  } else if (opts.cropSafe === 'square') {
    const side = Math.min(safeW, safeH);
    const cx0 = (safeW - side) / 2;
    const cy0 = (safeH - side) / 2;
    const mIn = Math.min(rawMargin, Math.max(0, Math.floor((side - Math.max(pw, ph)) / 2)));
    left = Math.round(cx0 + mIn);
    right = Math.round(cx0 + side - mIn);
    top = Math.round(cy0 + mIn);
    bottom = Math.round(cy0 + side - mIn);
  } else if (opts.cropSafe === '4:5') {
    const targetAspect = 4 / 5;
    let cw = safeW;
    let ch = safeH;
    if (safeW / safeH > targetAspect) {
      cw = safeH * targetAspect;
    } else {
      ch = safeW / targetAspect;
    }
    const cx0 = (safeW - cw) / 2;
    const cy0 = (safeH - ch) / 2;
    const mX = Math.min(rawMargin, Math.max(0, Math.floor((cw - pw) / 2)));
    const mY = Math.min(rawMargin, Math.max(0, Math.floor((ch - ph) / 2)));
    left = Math.round(cx0 + mX);
    right = Math.round(cx0 + cw - mX);
    top = Math.round(cy0 + mY);
    bottom = Math.round(cy0 + ch - mY);
  }

  const maxX = Math.max(0, safeW - pw);
  const maxY = Math.max(0, safeH - ph);
  const xL = clamp(Math.round(left), 0, maxX);
  const xR = clamp(Math.round(right - pw), 0, maxX);
  const xC = clamp(Math.round((safeW - pw) / 2), 0, maxX);
  const yT = clamp(Math.round(top), 0, maxY);
  const yB = clamp(Math.round(bottom - ph), 0, maxY);

  const slots = opts.allowCenter === false
    ? ['br', 'bl', 'tr', 'tl']
    : ['br', 'bl', 'bc', 'tr', 'tl', 'tc'];

  return slots.map((slot) => {
    const x = slot === 'br' || slot === 'tr' ? xR : slot === 'bc' || slot === 'tc' ? xC : xL;
    const y = slot === 'br' || slot === 'bl' || slot === 'bc' ? yB : yT;
    return { slot, x, y, w: pw, h: ph, margin };
  });
}

/**
 * Analytical WCAG contrast solver targeting `targetContrast` (default 7.0, AAA).
 * Only picks `'onlight'` when `allowLight` is true AND the region is calm and bright.
 */
function solvePlateStyle(stats, allowLight = true, targetContrast = TARGET_CONTRAST) {
  const cTarget = Math.max(3, Number(targetContrast) || TARGET_CONTRAST);

  // ondark: #FFFFFF text (L=0.92), warm dark ink scrim #0D0C0A (L=0.004)
  const dFg = 0.92;
  const dScrim = 0.004;
  const dEffMax = (dFg + 0.05) / cTarget - 0.05;
  const dBase = stats.p90Lum <= dEffMax
    ? 0.22
    : (stats.p90Lum - dEffMax) / Math.max(0.001, stats.p90Lum - dScrim);
  const chromaLift = Math.max(0, (stats.meanChroma || 0) - 0.15) * 0.45;
  const darkAlpha = clamp(dBase + 0.14 * stats.meanEdge + 0.08 * stats.p90Edge + chromaLift, 0.22, 0.78);
  const darkContrast = (dFg + 0.05) / ((1 - darkAlpha) * stats.p90Lum + darkAlpha * dScrim + 0.05);

  // onlight: #141210 text (L=0.008), house paper frost #F4EFE6 (L=0.865)
  const lightEligible = allowLight === true
    && stats.meanLum >= 0.54
    && stats.p10Lum >= 0.34
    && (stats.p90Lum - stats.p10Lum) <= 0.36;

  if (lightEligible) {
    const lFg = 0.008;
    const lScrim = 0.865;
    const lEffMin = cTarget * (lFg + 0.05) - 0.05;
    const lBase = stats.p10Lum >= lEffMin
      ? 0.22
      : (lEffMin - stats.p10Lum) / Math.max(0.001, lScrim - stats.p10Lum);
    const lightAlpha = clamp(lBase + 0.16 * stats.meanEdge + 0.08 * stats.p90Edge, 0.22, 0.74);
    const lightContrast = ((1 - lightAlpha) * stats.p10Lum + lightAlpha * lScrim + 0.05) / (lFg + 0.05);

    if (lightAlpha < darkAlpha - 0.06) {
      return { polarity: 'onlight', scrimAlpha: r3(lightAlpha), contrast: r2(lightContrast) };
    }
  }

  return { polarity: 'ondark', scrimAlpha: r3(darkAlpha), contrast: r2(darkContrast) };
}

function normalizeFaces(faces, legacyFace) {
  const out = [];
  const pushUnique = (item) => {
    for (const prev of out) {
      if (Math.hypot(prev.cx - item.cx, prev.cy - item.cy) < 0.03 && Math.abs(prev.h - item.h) < 0.05) return;
    }
    out.push(item);
  };

  if (Array.isArray(faces)) {
    for (const f of faces) {
      if (!f || !Number.isFinite(f.x) || !Number.isFinite(f.y) || !Number.isFinite(f.w) || !Number.isFinite(f.h)) continue;
      if (f.w <= 0 || f.h <= 0) continue;
      const cx = Number.isFinite(f.cx) ? f.cx : f.x + f.w / 2;
      const top = Number.isFinite(f.headTop) ? f.headTop : f.y - f.h * 0.25;
      const chin = Number.isFinite(f.chin) ? f.chin : f.y + f.h;
      const headH = Math.max(f.h, chin - top);
      const head = {
        x0: cx - f.w * 0.72,
        x1: cx + f.w * 0.72,
        y0: top,
        y1: chin + headH * 0.12,
      };
      const torso = {
        x0: cx - f.w * 0.9,
        x1: cx + f.w * 0.9,
        y0: chin,
        y1: Math.min(1, chin + 3.2 * headH),
      };
      pushUnique({ head, torso, cx, cy: (top + chin) / 2, h: headH });
    }
  }

  if (legacyFace && Number.isFinite(legacyFace.x) && Number.isFinite(legacyFace.y)) {
    const r = Math.max(0.04, Number(legacyFace.r) || 0.1);
    const head = {
      x0: legacyFace.x - 1.15 * r,
      x1: legacyFace.x + 1.15 * r,
      y0: legacyFace.y - 1.35 * r,
      y1: legacyFace.y + 1.2 * r,
    };
    const torso = {
      x0: legacyFace.x - 1.6 * r,
      x1: legacyFace.x + 1.6 * r,
      y0: legacyFace.y + 1.1 * r,
      y1: Math.min(1, legacyFace.y + 1.1 * r + 5.0 * r),
    };
    pushUnique({ head, torso, cx: legacyFace.x, cy: legacyFace.y, h: r * 2 });
  }

  return out;
}

function overlapArea(a, b) {
  const ox = Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0));
  const oy = Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
  return ox * oy;
}

function medianOf(arr) {
  if (!arr.length) return 0;
  const s = arr.slice().sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length & 1 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function quantileSorted(sorted, q) {
  if (!sorted.length) return 0;
  const pos = clamp(q, 0, 1) * (sorted.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.min(sorted.length - 1, lo + 1);
  const frac = pos - lo;
  return sorted[lo] + (sorted[hi] - sorted[lo]) * frac;
}

function computeCandidateCost(c, haloEdge, storyShape) {
  const facePenalty = c.faceOverlap > 0 ? 12.0 + c.faceOverlap * 30.0 : 0;
  const torsoPenalty = c.torsoOverlap * 1.15;
  const clutterCost = c.meanEdge * 4.2 + c.p90Edge * 1.8 + c.highEdgeShare * 2.4 + haloEdge * 1.3;
  const glareCost = c.glareShare * 3.8;
  const contrastCost = Math.max(0, TARGET_CONTRAST - c.contrast) * 0.45 + c.scrimAlpha * 0.75 + c.stdLum * 1.2;
  const skinCost = c.skinShare * 1.3;
  const saliencyCost = c.saliency * 0.35;
  let bias = ANCHOR_BIAS[c.slot] ?? 0;
  if (storyShape) {
    if (c.slot === 'br') bias += 0.18;
    else if (c.slot === 'tr') bias += 0.22;
  }
  return r4(facePenalty + torsoPenalty + clutterCost + glareCost + contrastCost + skinCost + saliencyCost + bias);
}

function buildReason(winner, candidates, preferredApplied) {
  const parts = [`${SLOT_LABEL[winner.slot]} (${winner.polarity}, ${winner.contrast}:1)`];
  if (preferredApplied && winner.slot !== 'br') {
    parts.push('matched gallery anchor');
  }
  const br = candidates.find((c) => c.slot === 'br');
  if (br && winner.slot !== 'br') {
    const why = [];
    if (br.faceOverlap > 0) why.push('face');
    if (br.highEdgeShare > 0.2 || br.meanEdge > 0.09) why.push('clutter');
    if (br.glareShare > 0.08) why.push('glare');
    if (!why.length && br.torsoOverlap > 0.15) why.push('subject');
    if (!why.length && br.skinShare > 0.18) why.push('skin tone');
    if (!why.length && br.contrast < winner.contrast - 0.5) why.push('low contrast');
    if (why.length) parts.push(`avoided ${why.join('/')} in br`);
  }
  return parts.join(' — ');
}

function pickBestCandidate(candidates, prefer, hysteresis = DEFAULT_HYSTERESIS) {
  const sorted = candidates.slice().sort((a, b) => a.cost - b.cost || (ANCHOR_BIAS[a.slot] - ANCHOR_BIAS[b.slot]));
  let winner = sorted[0];
  let preferredApplied = false;
  if (prefer) {
    const pref = candidates.find((c) => c.slot === prefer);
    if (pref && pref.faceOverlap === 0 && (winner.faceOverlap > 0 || pref.cost <= winner.cost + hysteresis)) {
      preferredApplied = pref.slot !== winner.slot;
      winner = pref;
    }
  }
  return { winner, preferredApplied };
}

/**
 * Analyze an oriented downsampled RGBA/RGB buffer and pick the best watermark slot + polarity.
 */
function analyzePixelsForMark(px, dims, plate, opts = {}) {
  const sw = Math.max(1, Math.round(px.width));
  const sh = Math.max(1, Math.round(px.height));
  const ch = px.channels || Math.max(3, Math.round(px.data.length / (sw * sh)));
  const n = sw * sh;
  const data = px.data;

  const lum = new Float32Array(n);
  const chroma = new Float32Array(n);
  const skin = new Uint8Array(n);
  const bR = [];
  const bG = [];
  const bB = [];

  const marginX = Math.max(1, Math.round(sw * 0.12));
  const marginY = Math.max(1, Math.round(sh * 0.12));

  for (let y = 0; y < sh; y++) {
    const row = y * sw;
    for (let x = 0; x < sw; x++) {
      const idx = row + x;
      const p = idx * ch;
      const r = data[p];
      const g = data[p + 1];
      const b = data[p + 2];
      lum[idx] = 0.2126 * SRGB_LUT[r] + 0.7152 * SRGB_LUT[g] + 0.0722 * SRGB_LUT[b];
      const mx = r > g ? (r > b ? r : b) : (g > b ? g : b);
      const mn = r < g ? (r < b ? r : b) : (g < b ? g : b);
      chroma[idx] = (mx - mn) / 255;

      const yVal = 0.299 * r + 0.587 * g + 0.114 * b;
      const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
      const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
      if (yVal > 55 && cb >= 77 && cb <= 127 && cr >= 133 && cr <= 173 && r > g && r > b && (r - mn) > 15) {
        skin[idx] = 1;
      }

      if (x < marginX || x >= sw - marginX || y < marginY || y >= sh - marginY) {
        bR.push(r);
        bG.push(g);
        bB.push(b);
      }
    }
  }

  const medR = medianOf(bR);
  const medG = medianOf(bG);
  const medB = medianOf(bB);

  const grad = new Float32Array(n);
  for (let y = 0; y < sh; y++) {
    const ym = y > 0 ? y - 1 : 0;
    const yp = y < sh - 1 ? y + 1 : sh - 1;
    for (let x = 0; x < sw; x++) {
      const xm = x > 0 ? x - 1 : 0;
      const xp = x < sw - 1 ? x + 1 : sw - 1;
      const a = lum[ym * sw + xm];
      const b = lum[ym * sw + x];
      const c = lum[ym * sw + xp];
      const d = lum[y * sw + xm];
      const f = lum[y * sw + xp];
      const g = lum[yp * sw + xm];
      const h = lum[yp * sw + x];
      const i = lum[yp * sw + xp];
      const gx = -a + c - 2 * d + 2 * f - g + i;
      const gy = -a - 2 * b - c + g + 2 * h + i;
      const sobel = Math.hypot(gx, gy) / 4.0;
      const lap = Math.abs(4 * lum[y * sw + x] - b - d - f - h) / 4.0;
      const mag = Math.max(sobel, lap * 0.65);
      grad[y * sw + x] = mag > 1 ? 1 : mag;
    }
  }

  const W = Math.max(1, Math.round(dims.w));
  const H = Math.max(1, Math.round(dims.h));
  const pw = Math.max(1, Math.round(plate.w));
  const ph = Math.max(1, Math.round(plate.h));
  const storyShape = isStoryShape(W, H, opts.cropSafe);
  const boxes = candidateBoxes(W, H, pw, ph, { allowCenter: opts.allowCenter, cropSafe: opts.cropSafe });
  const faces = normalizeFaces(opts.faces, opts.face);
  const allowLight = opts.allowLight !== false;
  const targetContrast = opts.targetContrast || TARGET_CONTRAST;

  const candidates = [];

  for (const box of boxes) {
    const nx0 = box.x / W;
    const ny0 = box.y / H;
    const nx1 = (box.x + box.w) / W;
    const ny1 = (box.y + box.h) / H;
    const slotRect = { x0: nx0, y0: ny0, x1: nx1, y1: ny1 };
    const slotArea = Math.max(1e-6, (nx1 - nx0) * (ny1 - ny0));

    let faceOv = 0;
    let torsoOv = 0;
    for (const f of faces) {
      faceOv += overlapArea(slotRect, f.head) / slotArea;
      torsoOv += overlapArea(slotRect, f.torso) / slotArea;
    }
    torsoOv = Math.min(1, torsoOv);

    const gx0 = clamp(Math.floor(nx0 * sw), 0, sw - 1);
    const gy0 = clamp(Math.floor(ny0 * sh), 0, sh - 1);
    const gx1 = clamp(Math.ceil(nx1 * sw), gx0 + 1, sw);
    const gy1 = clamp(Math.ceil(ny1 * sh), gy0 + 1, sh);

    const cnt = (gx1 - gx0) * (gy1 - gy0);
    const lumVals = new Float32Array(cnt);
    const edgeVals = new Float32Array(cnt);
    let sumL = 0;
    let sumG = 0;
    let sumC = 0;
    let highEdge = 0;
    let skinCnt = 0;
    let salSum = 0;
    let k = 0;

    for (let y = gy0; y < gy1; y++) {
      const row = y * sw;
      for (let x = gx0; x < gx1; x++) {
        const idx = row + x;
        const lv = lum[idx];
        const gv = grad[idx];
        lumVals[k] = lv;
        edgeVals[k] = gv;
        sumL += lv;
        sumG += gv;
        sumC += chroma[idx];
        if (gv > 0.16) highEdge++;
        skinCnt += skin[idx];
        const p = idx * ch;
        salSum += Math.hypot(data[p] - medR, data[p + 1] - medG, data[p + 2] - medB) / 441.67;
        k++;
      }
    }

    const meanLum = sumL / cnt;
    const meanChroma = sumC / cnt;
    let varL = 0;
    for (let i = 0; i < cnt; i++) {
      const d = lumVals[i] - meanLum;
      varL += d * d;
    }
    const stdLum = Math.sqrt(varL / cnt);

    lumVals.sort();
    edgeVals.sort();
    const p10Lum = quantileSorted(lumVals, 0.1);
    const p90Lum = quantileSorted(lumVals, 0.9);
    const meanEdge = sumG / cnt;
    const p90Edge = quantileSorted(edgeVals, 0.9);
    const highEdgeShare = highEdge / cnt;

    let glareCnt = 0;
    for (let y = gy0; y < gy1; y++) {
      const row = y * sw;
      for (let x = gx0; x < gx1; x++) {
        const idx = row + x;
        const lv = lum[idx];
        const gv = grad[idx];
        const cv = chroma[idx];
        if ((lv > 0.88 && (gv > 0.08 || stdLum > 0.1)) || (cv > 0.52 && lv > 0.3)) {
          glareCnt++;
        }
      }
    }
    const glareShare = glareCnt / cnt;
    const skinShare = skinCnt / cnt;
    const saliency = salSum / cnt;

    const padX = Math.max(1, Math.round((gx1 - gx0) * 0.25));
    const padY = Math.max(1, Math.round((gy1 - gy0) * 0.25));
    const hx0 = clamp(gx0 - padX, 0, sw - 1);
    const hy0 = clamp(gy0 - padY, 0, sh - 1);
    const hx1 = clamp(gx1 + padX, hx0 + 1, sw);
    const hy1 = clamp(gy1 + padY, hy0 + 1, sh);
    let haloSum = 0;
    let haloCnt = 0;
    for (let y = hy0; y < hy1; y++) {
      const row = y * sw;
      for (let x = hx0; x < hx1; x++) {
        if (x >= gx0 && x < gx1 && y >= gy0 && y < gy1) continue;
        haloSum += grad[row + x];
        haloCnt++;
      }
    }
    const haloEdge = haloCnt ? haloSum / haloCnt : meanEdge;

    const style = solvePlateStyle({ meanLum, p10Lum, p90Lum, meanEdge, p90Edge, meanChroma }, allowLight, targetContrast);
    const partial = {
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
    };
    partial.cost = computeCandidateCost(partial, haloEdge, storyShape);
    candidates.push(partial);
  }

  const { winner, preferredApplied } = pickBestCandidate(candidates, opts.prefer, opts.hysteresis ?? DEFAULT_HYSTERESIS);
  return {
    v: MARK_PLACE_VERSION,
    slot: winner.slot,
    polarity: winner.polarity,
    scrimAlpha: winner.scrimAlpha,
    contrast: winner.contrast,
    reason: buildReason(winner, candidates, preferredApplied),
    candidates,
    analyzedAt: { w: sw, h: sh },
  };
}

/**
 * Re-evaluate a precomputed `MarkPlan` for target dimensions, crop-safe bounds,
 * `allowLight`, updated faces, or gallery `prefer` slot without re-decoding pixels.
 */
function selectFromPlan(plan, dims, plate, opts = {}) {
  const W = Math.max(1, Math.round(dims.w));
  const H = Math.max(1, Math.round(dims.h));
  const pw = Math.max(1, Math.round(plate.w));
  const ph = Math.max(1, Math.round(plate.h));
  const storyShape = isStoryShape(W, H, opts.cropSafe);
  const boxes = candidateBoxes(W, H, pw, ph, { allowCenter: opts.allowCenter, cropSafe: opts.cropSafe });
  const faces = normalizeFaces(opts.faces, opts.face);
  const allowLight = opts.allowLight !== false;
  const targetContrast = opts.targetContrast || TARGET_CONTRAST;
  const bySlot = new Map();
  for (const c of Array.isArray(plan.candidates) ? plan.candidates : []) bySlot.set(c.slot, c);

  const candidates = boxes.map((box) => {
    const base = bySlot.get(box.slot);
    const nx0 = box.x / W;
    const ny0 = box.y / H;
    const nx1 = (box.x + box.w) / W;
    const ny1 = (box.y + box.h) / H;
    const slotRect = { x0: nx0, y0: ny0, x1: nx1, y1: ny1 };
    const slotArea = Math.max(1e-6, (nx1 - nx0) * (ny1 - ny0));

    let faceOv = base ? base.faceOverlap : 0;
    let torsoOv = base ? base.torsoOverlap : 0;
    if (faces.length) {
      let fSum = 0;
      let tSum = 0;
      for (const f of faces) {
        fSum += overlapArea(slotRect, f.head) / slotArea;
        tSum += overlapArea(slotRect, f.torso) / slotArea;
      }
      faceOv = r4(fSum);
      torsoOv = r4(Math.min(1, tSum));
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
        };
    const style = solvePlateStyle(stats, allowLight, targetContrast);
    const cand = {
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
    };
    cand.cost = computeCandidateCost(cand, stats.meanEdge, storyShape);
    return cand;
  });

  const { winner, preferredApplied } = pickBestCandidate(candidates, opts.prefer, opts.hysteresis ?? DEFAULT_HYSTERESIS);
  return {
    v: MARK_PLACE_VERSION,
    slot: winner.slot,
    polarity: winner.polarity,
    scrimAlpha: winner.scrimAlpha,
    contrast: winner.contrast,
    reason: buildReason(winner, candidates, preferredApplied),
    candidates,
    ...(plan.analyzedAt ? { analyzedAt: plan.analyzedAt } : {}),
  };
}

/**
 * Pure geometric multi-face fallback when pixels are not analyzed.
 */
function geometryOnlyPlan(dims, plate, opts = {}) {
  const W = Math.max(1, Math.round(dims.w));
  const H = Math.max(1, Math.round(dims.h));
  const pw = Math.max(1, Math.round(plate.w));
  const ph = Math.max(1, Math.round(plate.h));
  const storyShape = isStoryShape(W, H, opts.cropSafe);
  const boxes = candidateBoxes(W, H, pw, ph, { allowCenter: opts.allowCenter, cropSafe: opts.cropSafe });
  const faces = normalizeFaces(opts.faces, opts.face);

  const candidates = boxes.map((box) => {
    const slotRect = { x0: box.x / W, y0: box.y / H, x1: (box.x + box.w) / W, y1: (box.y + box.h) / H };
    const slotArea = Math.max(1e-6, (slotRect.x1 - slotRect.x0) * (slotRect.y1 - slotRect.y0));
    let faceOv = 0;
    let torsoOv = 0;
    for (const f of faces) {
      faceOv += overlapArea(slotRect, f.head) / slotArea;
      torsoOv += overlapArea(slotRect, f.torso) / slotArea;
    }
    torsoOv = Math.min(1, torsoOv);
    const cand = {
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
    };
    let bias = ANCHOR_BIAS[box.slot] ?? 0;
    if (storyShape) {
      if (box.slot === 'br') bias += 0.18;
      else if (box.slot === 'tr') bias += 0.22;
    }
    cand.cost = r4((faceOv > 0 ? 12.0 + faceOv * 30.0 : 0) + torsoOv * 1.15 + bias);
    return cand;
  });

  const { winner, preferredApplied } = pickBestCandidate(candidates, opts.prefer, opts.hysteresis ?? DEFAULT_HYSTERESIS);
  return {
    v: MARK_PLACE_VERSION,
    slot: winner.slot,
    polarity: winner.polarity,
    scrimAlpha: winner.scrimAlpha,
    contrast: winner.contrast,
    reason: buildReason(winner, candidates, preferredApplied),
    candidates,
  };
}

/**
 * 2-pass gallery coherence stabilizer:
 * Pass 1 picks the modal winning slot across face-free photos.
 * Pass 2 holds that modal slot on any photo where it is face-free and within `hysteresis`
 * of that photo's adaptive minimum cost; otherwise breaks away decisively.
 */
function stabilizeGalleryMarks(plans, opts = {}) {
  if (!Array.isArray(plans) || !plans.length) {
    return { modalSlot: 'br', heldCount: 0, adaptedCount: 0, plans: [] };
  }
  const hysteresis = typeof opts.hysteresis === 'number' ? opts.hysteresis : GALLERY_HYSTERESIS;
  const counts = new Map();
  for (const p of plans) {
    if (!p || !Array.isArray(p.candidates) || !p.candidates.length) continue;
    const win = p.candidates.find((c) => c.slot === p.slot);
    if (win && win.faceOverlap === 0) {
      counts.set(p.slot, (counts.get(p.slot) || 0) + 1);
    }
  }
  let modalSlot = 'br';
  let bestCount = -1;
  for (const slot of MARK_SLOTS) {
    const n = counts.get(slot) || 0;
    if (n > bestCount) {
      bestCount = n;
      modalSlot = slot;
    }
  }
  if (bestCount <= 0) modalSlot = plans[0]?.slot || 'br';

  let heldCount = 0;
  let adaptedCount = 0;
  const out = plans.map((p) => {
    if (!p || !Array.isArray(p.candidates) || !p.candidates.length) return p;
    const sorted = p.candidates.slice().sort((a, b) => a.cost - b.cost || (ANCHOR_BIAS[a.slot] - ANCHOR_BIAS[b.slot]));
    const best = sorted[0];
    const modalCand = p.candidates.find((c) => c.slot === modalSlot);
    if (modalCand && modalCand.faceOverlap === 0 && (best.faceOverlap > 0 || modalCand.cost <= best.cost + hysteresis)) {
      heldCount++;
      const moved = modalCand.slot !== best.slot;
      return {
        ...p,
        slot: modalCand.slot,
        polarity: modalCand.polarity,
        scrimAlpha: modalCand.scrimAlpha,
        contrast: modalCand.contrast,
        reason: moved ? buildReason(modalCand, p.candidates, true) : p.reason,
      };
    }
    adaptedCount++;
    return {
      ...p,
      slot: best.slot,
      polarity: best.polarity,
      scrimAlpha: best.scrimAlpha,
      contrast: best.contrast,
      reason: buildReason(best, p.candidates, false),
    };
  });

  return { modalSlot, heldCount, adaptedCount, plans: out };
}

  function analyzeCanvasForMark(source, opts) {
    var o = opts || {};
    var maxSide = Math.max(32, Math.min(256, Math.round(Number(o.sampleSize) || 160)));
    var srcW = Number(o.width || (source && (source.naturalWidth || source.videoWidth || source.width)) || 0);
    var srcH = Number(o.height || (source && (source.naturalHeight || source.videoHeight || source.height)) || 0);
    var plate = o.plate || (function () {
      var markH = Math.max(12, Math.round(Math.min(srcW || 1000, srcH || 1000) * 0.034));
      return { w: Math.ceil(markH * 8.76), h: Math.ceil(markH * 1.6) };
    })();
    if (!(srcW > 0 && srcH > 0) || !source) {
      return geometryOnlyPlan({ w: Math.max(1, srcW || 1), h: Math.max(1, srcH || 1) }, plate, o);
    }
    var scale = Math.min(1, maxSide / Math.max(srcW, srcH));
    var sw = Math.max(8, Math.round(srcW * scale));
    var sh = Math.max(8, Math.round(srcH * scale));
    var canvas = null;
    var ctx = null;
    if (typeof o.createCanvas === "function") {
      canvas = o.createCanvas(sw, sh);
    } else if (typeof global.OffscreenCanvas === "function") {
      canvas = new global.OffscreenCanvas(sw, sh);
    } else if (global.document && typeof global.document.createElement === "function") {
      canvas = global.document.createElement("canvas");
      canvas.width = sw;
      canvas.height = sh;
    }
    if (!canvas) {
      return geometryOnlyPlan({ w: srcW, h: srcH }, plate, o);
    }
    ctx = canvas.getContext && canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) {
      return geometryOnlyPlan({ w: srcW, h: srcH }, plate, o);
    }
    if (typeof ctx.drawImage === "function") {
      ctx.drawImage(source, 0, 0, sw, sh);
    }
    var imgData = typeof ctx.getImageData === "function" ? ctx.getImageData(0, 0, sw, sh) : null;
    if (!imgData || !imgData.data) {
      return geometryOnlyPlan({ w: srcW, h: srcH }, plate, o);
    }
    return analyzePixelsForMark(
      { width: sw, height: sh, data: imgData.data, channels: 4 },
      { w: srcW, h: srcH },
      plate,
      o
    );
  }

  function drawSmartPlate(ctx, plan, opts) {
    if (!ctx || !plan) return null;
    var o = opts || {};
    var polarity = o.polarity || plan.polarity || "ondark";
    var alpha = Number.isFinite(Number(o.scrimAlpha)) ? Number(o.scrimAlpha) : (Number.isFinite(Number(plan.scrimAlpha)) ? Number(plan.scrimAlpha) : 0.42);
    alpha = Math.max(0, Math.min(1, alpha));
    var x = Math.round(Number(o.x !== undefined ? o.x : plan.x) || 0);
    var y = Math.round(Number(o.y !== undefined ? o.y : plan.y) || 0);
    var w = Math.max(1, Math.round(Number(o.w !== undefined ? o.w : plan.w) || 120));
    var h = Math.max(1, Math.round(Number(o.h !== undefined ? o.h : plan.h) || 28));
    var radius = Math.max(2, Math.round(h * (o.radiusRatio !== undefined ? Number(o.radiusRatio) : 0.28)));
    ctx.save();
    ctx.beginPath();
    if (typeof ctx.roundRect === "function") ctx.roundRect(x, y, w, h, radius);
    else ctx.rect(x, y, w, h);
    ctx.fillStyle = polarity === "onlight"
      ? "rgba(244,239,230," + alpha.toFixed(3) + ")"
      : "rgba(13,12,10," + alpha.toFixed(3) + ")";
    ctx.fill();
    if (polarity === "onlight" || alpha >= 0.56) {
      ctx.lineWidth = Math.max(1, Math.round(h * 0.03));
      ctx.strokeStyle = polarity === "onlight" ? "rgba(13,12,10,0.18)" : "rgba(244,239,230,0.18)";
      ctx.stroke();
    }
    if (o.image && typeof ctx.drawImage === "function") {
      var padX = Math.round(h * 0.32);
      var padY = Math.round(h * 0.22);
      var iw = Number(o.image.naturalWidth || o.image.width || w);
      var ih = Number(o.image.naturalHeight || o.image.height || h);
      var fit = Math.min((w - padX * 2) / Math.max(1, iw), (h - padY * 2) / Math.max(1, ih));
      var dw = Math.max(1, iw * fit);
      var dh = Math.max(1, ih * fit);
      ctx.drawImage(o.image, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
    } else if (o.label && typeof ctx.fillText === "function") {
      var fontSize = Math.max(9, Math.round(o.fontSize || h * 0.5));
      ctx.font = o.font || ("700 " + fontSize + "px ui-monospace, SFMono-Regular, Menlo, monospace");
      ctx.fillStyle = polarity === "onlight" ? "#0D0C0A" : "#F4EFE6";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(o.label), x + w / 2, y + h / 2);
    }
    ctx.restore();
    return { x: x, y: y, w: w, h: h, polarity: polarity, scrimAlpha: alpha, slot: plan.slot };
  }

  function planProofSheet(entries, opts) {
    var list = Array.isArray(entries) ? entries : [];
    var o = opts || {};
    var includeProtected = Boolean(o.includeProtected);
    var cropSafe = o.cropSafe || "none";
    var mode = o.mode || "auto";
    var eligible = [];
    var eligibleIdx = [];
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      if (!e || !e.plan || !Array.isArray(e.plan.candidates)) continue;
      if (e.protected && !includeProtected) continue;
      eligible.push(e.plan);
      eligibleIdx.push(i);
    }
    var stabilized = eligible.length
      ? stabilizeGalleryMarks(eligible, {
          cropSafe: cropSafe,
          allowLight: mode === "auto" || mode === "onlight",
          hysteresis: o.hysteresis,
        })
      : { modalSlot: "br", plans: [], slotCounts: {} };
    var byIdx = new Map();
    for (var j = 0; j < eligibleIdx.length; j++) {
      byIdx.set(eligibleIdx[j], stabilized.plans[j]);
    }
    var items = list.map(function (e, idx) {
      if (!e || !e.plan || !Array.isArray(e.plan.candidates)) {
        return { id: e && e.id ? e.id : String(idx), skipped: true, reason: "no_plan" };
      }
      if (e.protected && !includeProtected) {
        return { id: e.id || String(idx), skipped: true, reason: "protected" };
      }
      var sel = byIdx.get(idx);
      if (e.overrideSlot && MARK_SLOTS.indexOf(e.overrideSlot) >= 0) {
        var cands = e.plan.candidates;
        var pick = cands.find(function (c) { return c.slot === e.overrideSlot; });
        if (pick) {
          sel = Object.assign({}, sel, {
            slot: pick.slot,
            polarity: mode === "ondark" ? "ondark" : (mode === "onlight" ? "onlight" : pick.polarity),
            scrimAlpha: pick.scrimAlpha,
            contrast: pick.contrast,
            overridden: true,
          });
        }
      } else if (mode === "ondark" || mode === "onlight") {
        sel = Object.assign({}, sel, { polarity: mode });
      }
      return { id: e.id || String(idx), skipped: false, plan: sel };
    });
    return {
      modalSlot: stabilized.modalSlot,
      slotCounts: stabilized.slotCounts,
      items: items,
    };
  }

  var api = {
    MARK_PLACE_VERSION: MARK_PLACE_VERSION,
    MARK_SLOTS: MARK_SLOTS,
    TARGET_CONTRAST: TARGET_CONTRAST,
    DEFAULT_HYSTERESIS: DEFAULT_HYSTERESIS,
    GALLERY_HYSTERESIS: GALLERY_HYSTERESIS,
    ANCHOR_BIAS: ANCHOR_BIAS,
    candidateBoxes: candidateBoxes,
    solvePlateStyle: solvePlateStyle,
    analyzePixelsForMark: analyzePixelsForMark,
    selectFromPlan: selectFromPlan,
    geometryOnlyPlan: geometryOnlyPlan,
    stabilizeGalleryMarks: stabilizeGalleryMarks,
    analyzeCanvasForMark: analyzeCanvasForMark,
    drawSmartPlate: drawSmartPlate,
    planProofSheet: planProofSheet,
  };
  global.SSMarkPlace = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
