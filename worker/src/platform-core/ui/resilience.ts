/**
 * ui/resilience.ts — Shared CSS resilience, progress bar, alert recovery, and 3-step FTU
 * HTML/JS primitives (MIT). Zero runtime dependencies, ES2020-safe, no DOM globals.
 */

function escapeHtml(value: string): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/**
 * Shared resilience stylesheet covering:
 * - Long-name overflow protection (.ss-truncate, .truncate, .ss-wrap-anywhere, .ss-min-0)
 * - Loading states (.ss-skeleton, .ss-spinner, [aria-busy="true"])
 * - Determinate & indeterminate progress bars (.ss-progress, progress.ss-progress-bar)
 * - Accessible alert banners (.ss-alert[role="alert"])
 * - Standard 3-step FTU onboarding empty-state cards (.ss-ftu-card, .ss-ftu-steps)
 * - Light & dark mode contrast tokens + prefers-reduced-motion
 */
export const UI_RESILIENCE_CSS = `
:root {
  color-scheme: light dark;
  interpolate-size: allow-keywords;
  --ss-ui-bg: #faf9f6;
  --ss-ui-surface: #ffffff;
  --ss-ui-surface-alt: #f3f1ec;
  --ss-ui-ink: #17150f;
  --ss-ui-muted: #57534a;
  --ss-ui-border: rgba(23, 21, 15, 0.16);
  --ss-ui-accent: #ff6600;
  --ss-ui-accent-ink: #ffffff;
  --ss-ui-scrollbar-thumb: #6b665c;
  --ss-ui-scrollbar-track: #f3f1ec;
  --ss-ui-danger-bg: #fef2f2;
  --ss-ui-danger-border: #dc2626;
  --ss-ui-danger-ink: #7f1d1d;
  --ss-ui-focus: #2563eb;
  --ss-ui-skeleton-base: #e7e5df;
  --ss-ui-skeleton-hi: #f5f4f0;
  accent-color: var(--ss-ui-accent);
  scrollbar-color: var(--ss-ui-scrollbar-thumb) var(--ss-ui-scrollbar-track);
}

@media (prefers-color-scheme: dark) {
  :root {
    --ss-ui-bg: #111110;
    --ss-ui-surface: #1b1a17;
    --ss-ui-surface-alt: #24221e;
    --ss-ui-ink: #f3f1ea;
    --ss-ui-muted: #b8b3a6;
    --ss-ui-border: rgba(243, 241, 234, 0.18);
    --ss-ui-accent: #ff7a1f;
    --ss-ui-accent-ink: #14120d;
    --ss-ui-scrollbar-thumb: #8f897c;
    --ss-ui-scrollbar-track: #24221e;
    --ss-ui-danger-bg: #3b1214;
    --ss-ui-danger-border: #f87171;
    --ss-ui-danger-ink: #fee2e2;
    --ss-ui-focus: #60a5fa;
    --ss-ui-skeleton-base: #2a2823;
    --ss-ui-skeleton-hi: #38352e;
  }
}

@supports not (scrollbar-color: auto) {
  :root {
    scrollbar-width: auto;
  }
  ::-webkit-scrollbar {
    width: 12px;
    height: 12px;
  }
  ::-webkit-scrollbar-thumb {
    background: var(--ss-ui-scrollbar-thumb);
  }
  ::-webkit-scrollbar-track {
    background: var(--ss-ui-scrollbar-track);
  }
}

@media (prefers-reduced-motion: no-preference) {
  @view-transition {
    navigation: auto;
  }
}

h1,
h2,
h3,
h4,
h5,
h6 {
  text-wrap: balance;
}

p,
blockquote,
li {
  text-wrap: pretty;
}

input:not([type="range"]):user-invalid,
textarea:user-invalid,
select:user-invalid {
  border-color: var(--ss-ui-danger-border);
  outline-color: var(--ss-ui-danger-border);
}

input:not([type="range"]):user-valid,
textarea:user-valid,
select:user-valid {
  border-color: #16a34a;
}

textarea.ss-autosize {
  field-sizing: content;
  width: 100%;
  height: auto;
  min-block-size: 3lh;
  max-block-size: 12lh;
}

input.ss-autosize,
select.ss-autosize {
  field-sizing: content;
  width: auto;
  min-inline-size: 12ch;
  max-inline-size: 50ch;
}

.ss-cv-auto {
  content-visibility: auto;
  contain-intrinsic-size: auto none auto 380px;
}

html,
body {
  max-width: 100%;
  overflow-x: hidden;
  overflow-x: clip;
}

main,
section,
article,
header,
footer,
aside,
nav,
.card,
[class*="card"],
[class*="panel"],
.ss-card,
.ss-ftu-card {
  min-width: 0;
  max-width: 100%;
}

h1,
h2,
h3,
h4,
h5,
h6,
p,
li,
td,
th,
dd,
dt,
label,
summary,
figcaption,
blockquote,
.ss-alert-message,
.ss-alert-msg {
  overflow-wrap: anywhere;
  word-break: break-word;
  min-width: 0;
  max-width: 100%;
}

pre {
  max-width: 100%;
  overflow-x: auto;
}

code {
  overflow-wrap: anywhere;
  max-width: 100%;
}

.ss-min-0 {
  min-width: 0;
}

.ss-truncate,
.truncate {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 100%;
  min-width: 0;
}

.ss-wrap-anywhere {
  overflow-wrap: anywhere;
  word-break: break-word;
  min-width: 0;
  max-width: 100%;
}

.ss-table-wrap {
  width: 100%;
  max-width: 100%;
  overflow-x: auto;
}

[aria-busy="true"] {
  cursor: progress;
}

.ss-is-busy {
  opacity: 0.78;
  transition: opacity 0.15s ease;
}

.ss-skeleton {
  position: relative;
  overflow: hidden;
  border-radius: 8px;
  background: linear-gradient(
    90deg,
    var(--ss-ui-skeleton-base) 25%,
    var(--ss-ui-skeleton-hi) 50%,
    var(--ss-ui-skeleton-base) 75%
  );
  background-size: 200% 100%;
  animation: ss-shimmer 1.4s ease-in-out infinite;
  min-height: 1em;
}

@keyframes ss-shimmer {
  0% { background-position: 200% 0; }
  100% { background-position: -200% 0; }
}

.ss-spinner {
  display: inline-block;
  width: 1.1em;
  height: 1.1em;
  border: 2px solid var(--ss-ui-border);
  border-top-color: var(--ss-ui-accent);
  border-radius: 50%;
  animation: ss-spin 0.75s linear infinite;
  vertical-align: middle;
}

@keyframes ss-spin {
  to { transform: rotate(360deg); }
}

.ss-progress-wrap {
  display: flex;
  flex-direction: column;
  gap: 6px;
  width: 100%;
  min-width: 0;
}

.ss-progress-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  font-size: 0.875rem;
  color: var(--ss-ui-ink);
  min-width: 0;
}

.ss-progress-value {
  font-variant-numeric: tabular-nums;
  color: var(--ss-ui-muted);
  white-space: nowrap;
  flex-shrink: 0;
}

.ss-progress {
  position: relative;
  width: 100%;
  height: 10px;
  border-radius: 999px;
  background: var(--ss-ui-surface-alt);
  border: 1px solid var(--ss-ui-border);
  overflow: hidden;
}

.ss-progress-fill {
  height: 100%;
  width: 0%;
  border-radius: 999px;
  background: var(--ss-ui-accent);
  transition: width 0.2s ease;
}

.ss-progress[data-indeterminate="true"] .ss-progress-fill {
  position: absolute;
  top: 0;
  left: 0;
  width: 38%;
  animation: ss-indeterminate 1.25s ease-in-out infinite;
}

progress.ss-progress-bar {
  appearance: none;
  border: 0 solid;
  overflow: clip;
  container-type: inline-size;
  --ss-progress-radius: 999px;
  --ss-progress-indeterminate-size: 34%;
  --ss-progress-indeterminate-duration: 1.5s;
  width: 100%;
  height: 10px;
  border-radius: var(--ss-progress-radius);
  background: var(--ss-ui-surface-alt);
  box-shadow: inset 0 0 0 1px var(--ss-ui-border);
}

progress.ss-progress-bar:dir(rtl) {
  --ss-progress-indeterminate-animation: ss-progress-indeterminate var(--ss-progress-indeterminate-duration) infinite linear reverse;
}

progress.ss-progress-bar:indeterminate {
  --ss-progress-animation: var(
    --ss-progress-indeterminate-animation,
    ss-progress-indeterminate var(--ss-progress-indeterminate-duration) infinite linear
  );
}

progress.ss-progress-bar::-webkit-progress-bar {
  background: transparent;
}

progress.ss-progress-bar::-webkit-progress-value {
  background: var(--ss-ui-accent);
  border-radius: var(--ss-progress-radius);
  transition: inline-size 0.3s ease;
  animation: var(--ss-progress-animation, revert-rule);
}

progress.ss-progress-bar::-moz-progress-bar {
  background: var(--ss-ui-accent);
  border-radius: var(--ss-progress-radius);
  transition: inline-size 0.3s ease;
  animation: var(--ss-progress-animation, revert-rule);
}

@keyframes ss-progress-indeterminate {
  from, to {
    inline-size: var(--ss-progress-indeterminate-size);
    margin-right: auto;
  }
  from {
    translate: -100%;
  }
  to {
    translate: 100cqi;
  }
}

@keyframes ss-indeterminate {
  0% { transform: translateX(-110%); }
  100% { transform: translateX(310%); }
}

.ss-alert[role="alert"] {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px 16px;
  padding: 14px 16px;
  border-radius: 10px;
  border: 1.5px solid var(--ss-ui-danger-border);
  background: var(--ss-ui-danger-bg);
  color: var(--ss-ui-danger-ink);
  min-width: 0;
  max-width: 100%;
}

.ss-alert-body {
  display: flex;
  flex-direction: column;
  gap: 4px;
  flex: 1 1 240px;
  min-width: 0;
}

.ss-alert-title {
  font-weight: 700;
  font-size: 0.95rem;
}

.ss-alert-message {
  margin: 0;
  font-size: 0.9rem;
  line-height: 1.45;
}

.ss-alert-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}

.ss-alert-retry {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 36px;
  padding: 6px 14px;
  border-radius: 8px;
  border: 1.5px solid var(--ss-ui-danger-border);
  background: var(--ss-ui-surface);
  color: var(--ss-ui-ink);
  font-weight: 600;
  font-size: 0.875rem;
  cursor: pointer;
}

.ss-alert-support {
  color: inherit;
  font-weight: 600;
  font-size: 0.875rem;
  text-decoration: underline;
  text-underline-offset: 2px;
}

.ss-ftu-card {
  padding: 24px;
  border-radius: 14px;
  border: 1px solid var(--ss-ui-border);
  background: var(--ss-ui-surface);
  color: var(--ss-ui-ink);
  min-width: 0;
  max-width: 100%;
}

.ss-ftu-eyebrow {
  margin: 0 0 6px;
  font-size: 0.75rem;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--ss-ui-accent);
}

.ss-ftu-title {
  margin: 0 0 6px;
  font-size: 1.25rem;
  line-height: 1.25;
}

.ss-ftu-subtitle {
  margin: 0 0 18px;
  font-size: 0.95rem;
  color: var(--ss-ui-muted);
  line-height: 1.5;
}

.ss-ftu-steps {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 14px;
  list-style: none;
  padding: 0;
  margin: 0;
}

@media (max-width: 720px) {
  .ss-ftu-steps {
    grid-template-columns: minmax(0, 1fr);
  }
}

.ss-ftu-step {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 14px;
  border-radius: 10px;
  background: var(--ss-ui-surface-alt);
  border: 1px solid var(--ss-ui-border);
  min-width: 0;
}

.ss-ftu-num {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: 999px;
  background: var(--ss-ui-accent);
  color: var(--ss-ui-accent-ink);
  font-weight: 700;
  font-size: 0.875rem;
}

.ss-ftu-step-body {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.ss-ftu-step-title {
  margin: 0;
  font-size: 0.95rem;
  line-height: 1.3;
}

.ss-ftu-step-desc {
  margin: 0;
  font-size: 0.85rem;
  color: var(--ss-ui-muted);
  line-height: 1.45;
}

.ss-ftu-actions {
  margin-top: 18px;
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}

.ss-ftu-cta {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 40px;
  padding: 8px 18px;
  border-radius: 9px;
  border: 1px solid transparent;
  background: var(--ss-ui-accent);
  color: var(--ss-ui-accent-ink);
  font-weight: 700;
  font-size: 0.925rem;
  text-decoration: none;
  cursor: pointer;
}

.ss-support-footer {
  margin-top: 32px;
  padding: 18px 20px;
  border-top: 1px solid var(--ss-ui-border);
  color: var(--ss-ui-muted);
  font-size: 0.875rem;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px 18px;
}

.ss-support-links {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 14px;
}

.ss-support-footer a {
  color: var(--ss-ui-ink);
  text-decoration: underline;
  text-underline-offset: 2px;
}

.ss-skip-link {
  position: absolute;
  left: -9999px;
  top: 8px;
  padding: 10px 14px;
  background: var(--ss-ui-ink);
  color: var(--ss-ui-surface);
  border-radius: 8px;
  font-weight: 700;
  z-index: 1000;
  text-decoration: none;
}

.ss-skip-link:focus {
  left: 12px;
}

:focus-visible {
  outline: 2.5px solid var(--ss-ui-focus);
  outline-offset: 2px;
}

@media (prefers-reduced-motion: reduce) {
  .ss-skeleton,
  .ss-spinner,
  .ss-progress[data-indeterminate="true"] .ss-progress-fill {
    animation: none;
  }
  progress.ss-progress-bar {
    --ss-progress-indeterminate-duration: 10s;
  }
  .ss-progress-fill,
  progress.ss-progress-bar::-webkit-progress-value,
  progress.ss-progress-bar::-moz-progress-bar,
  .ss-is-busy {
    transition: none;
  }
}
`.trim()

export interface ProgressBarHtmlOptions {
  id?: string
  label: string
  value?: number
  max?: number
  indeterminate?: boolean
  showText?: boolean
}

/** Render an accessible determinate or indeterminate progress bar HTML fragment. */
export function renderProgressBarHtml(opts: ProgressBarHtmlOptions): string {
  const maxVal = typeof opts.max === 'number' && opts.max > 0 ? opts.max : 100
  const indeterminate = opts.indeterminate === true || opts.value === undefined
  const rawVal = typeof opts.value === 'number' && !Number.isNaN(opts.value) ? opts.value : 0
  const clamped = Math.max(0, Math.min(maxVal, rawVal))
  const pct = Math.round((clamped / maxVal) * 100)
  const idAttr = opts.id ? ` id="${escapeHtml(opts.id)}"` : ''
  const label = escapeHtml(opts.label)
  const valueText = indeterminate ? 'Loading...' : `${pct}% (${clamped}/${maxVal})`
  const showText = opts.showText !== false

  const headerHtml =
    `<div class="ss-progress-header">` +
    `<span class="ss-progress-label-text ss-truncate">${label}</span>` +
    (showText ? `<span class="ss-progress-value">${escapeHtml(valueText)}</span>` : '') +
    `</div>`

  if (indeterminate) {
    return (
      `<div class="ss-progress-wrap"${idAttr}>` +
      headerHtml +
      `<div class="ss-progress" role="progressbar" aria-label="${label}" aria-valuemin="0" aria-valuemax="${maxVal}" data-indeterminate="true">` +
      `<div class="ss-progress-fill"></div>` +
      `</div>` +
      `</div>`
    )
  }

  return (
    `<div class="ss-progress-wrap"${idAttr}>` +
    headerHtml +
    `<div class="ss-progress" role="progressbar" aria-label="${label}" aria-valuemin="0" aria-valuemax="${maxVal}" aria-valuenow="${clamped}">` +
    `<div class="ss-progress-fill" style="width:${pct}%"></div>` +
    `</div>` +
    `</div>`
  )
}

export interface ErrorBannerHtmlOptions {
  id?: string
  title?: string
  message: string
  retryId?: string
  retryLabel?: string
  helpHref?: string
  supportEmail?: string
}

/** Render an accessible role="alert" error recovery banner with Retry button and Support links. */
export function renderErrorBannerHtml(opts: ErrorBannerHtmlOptions): string {
  const idAttr = opts.id ? ` id="${escapeHtml(opts.id)}"` : ''
  const retryIdAttr = opts.retryId ? ` id="${escapeHtml(opts.retryId)}"` : ''
  const retryLabel = escapeHtml(opts.retryLabel || 'Retry')
  const helpHref = escapeHtml(opts.helpHref || '/help')
  const email = escapeHtml(opts.supportEmail || 'hello@setandsignal.com')
  const titleHtml = opts.title
    ? `<strong class="ss-alert-title ss-wrap-anywhere">${escapeHtml(opts.title)}</strong>`
    : ''

  return (
    `<div class="ss-alert"${idAttr} role="alert" aria-live="assertive">` +
    `<div class="ss-alert-body ss-min-0">` +
    titleHtml +
    `<p class="ss-alert-message ss-wrap-anywhere">${escapeHtml(opts.message)}</p>` +
    `</div>` +
    `<div class="ss-alert-actions">` +
    `<button type="button" class="ss-alert-retry"${retryIdAttr}>${retryLabel}</button>` +
    `<a class="ss-alert-support" href="${helpHref}">Help</a>` +
    `<a class="ss-alert-support" href="mailto:${email}">Contact support</a>` +
    `</div>` +
    `</div>`
  )
}

export interface FtuStepSpec {
  title: string
  desc: string
}

export interface FtuCardHtmlOptions {
  id?: string
  eyebrow?: string
  title: string
  subtitle?: string
  steps: readonly [FtuStepSpec, FtuStepSpec, FtuStepSpec]
  ctaLabel: string
  ctaHref?: string
  ctaId?: string
}

/** Render a standardized 3-step first-time-use (FTU) onboarding empty-state card. */
export function renderFtuCardHtml(opts: FtuCardHtmlOptions): string {
  const idAttr = opts.id ? ` id="${escapeHtml(opts.id)}"` : ''
  const eyebrowHtml = opts.eyebrow
    ? `<p class="ss-ftu-eyebrow">${escapeHtml(opts.eyebrow)}</p>`
    : ''
  const subtitleHtml = opts.subtitle
    ? `<p class="ss-ftu-subtitle ss-wrap-anywhere">${escapeHtml(opts.subtitle)}</p>`
    : ''

  const stepsHtml = opts.steps
    .map((step, idx) => {
      return (
        `<li class="ss-ftu-step ss-min-0">` +
        `<span class="ss-ftu-num" aria-hidden="true">${idx + 1}</span>` +
        `<div class="ss-ftu-step-body ss-min-0">` +
        `<h3 class="ss-ftu-step-title ss-wrap-anywhere">${escapeHtml(step.title)}</h3>` +
        `<p class="ss-ftu-step-desc ss-wrap-anywhere">${escapeHtml(step.desc)}</p>` +
        `</div>` +
        `</li>`
      )
    })
    .join('')

  const ctaIdAttr = opts.ctaId ? ` id="${escapeHtml(opts.ctaId)}"` : ''
  const ctaHtml = opts.ctaHref
    ? `<a class="ss-ftu-cta"${ctaIdAttr} href="${escapeHtml(opts.ctaHref)}">${escapeHtml(opts.ctaLabel)}</a>`
    : `<button type="button" class="ss-ftu-cta"${ctaIdAttr}>${escapeHtml(opts.ctaLabel)}</button>`

  return (
    `<section class="ss-ftu-card"${idAttr} aria-label="${escapeHtml(opts.title)}">` +
    eyebrowHtml +
    `<h2 class="ss-ftu-title ss-wrap-anywhere">${escapeHtml(opts.title)}</h2>` +
    subtitleHtml +
    `<ol class="ss-ftu-steps">${stepsHtml}</ol>` +
    `<div class="ss-ftu-actions">${ctaHtml}</div>` +
    `</section>`
  )
}

/** Verbatim copy of src/ui/ss-ui.js for SSR/Worker serving without static file reads. */
export const SS_UI_JS = `/* ss-ui.js — Zero-dependency UI resilience & onboarding runtime (MIT).
 * Pure DOM node builder (createElement / textContent only). Safe for strict CSP & white-label consumers.
 * Exposes window.SSUI: setBusy, setProgress, setIndeterminate, showAlert, clearAlert, renderFtu,
 *                      isImeComposing, bindLightDismiss, ssConfirm, ssShortcuts, createSuiteActionBar,
 *                      draftStore, renderGoalGradient, renderOwnershipBar.
 * Also attaches window.ssConfirm, window.ssShortcuts, window.createSuiteActionBar.
 */
(function (global) {
  'use strict';

  function clearChildren(node) {
    if (!node) return;
    if (typeof node.replaceChildren === 'function') {
      node.replaceChildren();
      return;
    }
    while (node.firstChild) {
      node.removeChild(node.firstChild);
    }
  }

  function makeEl(tag, className, text) {
    var el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined && text !== null) el.textContent = String(text);
    return el;
  }

  /** Guard custom Enter-to-submit handlers against active IME composition (incl. Safari keyCode 229). */
  function isImeComposing(event) {
    if (!event) return false;
    var native = event.nativeEvent || event;
    return Boolean(event.isComposing || native.isComposing || event.keyCode === 229 || native.keyCode === 229);
  }

  /**
   * Light-dismiss fallback for native <dialog closedby="any"> in browsers lacking closedBy.
   * Uses pointerdown+pointerup bounding-box checks (never e.target === dialog).
   */
  function bindLightDismiss(dialog) {
    if (!dialog || typeof dialog.addEventListener !== 'function') return function () {};
    if (typeof HTMLDialogElement !== 'undefined' && 'closedBy' in HTMLDialogElement.prototype) {
      return function () {};
    }
    var pressedOutside = false;
    function isOutside(e) {
      if (typeof dialog.getBoundingClientRect !== 'function') return false;
      var r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    }
    function onDown(e) {
      pressedOutside = dialog.open && isOutside(e);
    }
    function onUp(e) {
      if (pressedOutside && dialog.open && isOutside(e) && typeof dialog.close === 'function') {
        dialog.close();
      }
      pressedOutside = false;
    }
    dialog.addEventListener('pointerdown', onDown);
    dialog.addEventListener('pointerup', onUp);
    return function () {
      if (typeof dialog.removeEventListener === 'function') {
        dialog.removeEventListener('pointerdown', onDown);
        dialog.removeEventListener('pointerup', onUp);
      }
    };
  }

  function setBusy(el, busy, label) {
    if (!el) return;
    var isBusy = Boolean(busy);
    if (isBusy) {
      el.setAttribute('aria-busy', 'true');
      if (el.classList) el.classList.add('ss-is-busy');
      if (label) el.setAttribute('data-ss-busy-label', String(label));
    } else {
      el.removeAttribute('aria-busy');
      if (el.classList) el.classList.remove('ss-is-busy');
      el.removeAttribute('data-ss-busy-label');
    }
    var statusEl = el.querySelector ? el.querySelector('[data-ss-busy-text]') : null;
    if (statusEl && label !== undefined) {
      statusEl.textContent = isBusy ? String(label) : '';
    }
  }

  function findBar(el) {
    if (!el) return null;
    if (el.tagName === 'PROGRESS' || el.getAttribute('role') === 'progressbar') return el;
    return el.querySelector ? el.querySelector('progress, [role="progressbar"]') : null;
  }

  function updateLabel(el, label, suffix) {
    if (!el || !el.querySelector) return;
    var labelEl = el.querySelector('.ss-progress-label-text');
    if (labelEl && label !== undefined && label !== null) {
      labelEl.textContent = String(label);
    }
    var valEl = el.querySelector('.ss-progress-value');
    if (valEl && suffix !== undefined) {
      valEl.textContent = String(suffix);
    }
  }

  function setProgress(el, done, total, label) {
    var bar = findBar(el);
    if (!bar) return;
    var maxVal = Number(total);
    if (!isFinite(maxVal) || maxVal <= 0) maxVal = 100;
    var curVal = Number(done);
    if (!isFinite(curVal) || curVal < 0) curVal = 0;
    if (curVal > maxVal) curVal = maxVal;
    var pct = Math.round((curVal / maxVal) * 100);

    bar.removeAttribute('data-indeterminate');
    bar.setAttribute('aria-valuemin', '0');
    bar.setAttribute('aria-valuemax', String(maxVal));
    bar.setAttribute('aria-valuenow', String(curVal));
    if (label) bar.setAttribute('aria-label', String(label));

    if (bar.tagName === 'PROGRESS') {
      bar.max = maxVal;
      bar.value = curVal;
    } else {
      var fill = bar.querySelector ? bar.querySelector('.ss-progress-fill') : null;
      if (fill) fill.style.width = pct + '%';
    }
    updateLabel(el, label, pct + '% (' + curVal + '/' + maxVal + ')');
  }

  function setIndeterminate(el, active, label) {
    var bar = findBar(el);
    if (!bar) return;
    var on = active !== false;
    if (on) {
      bar.setAttribute('data-indeterminate', 'true');
      bar.removeAttribute('aria-valuenow');
      bar.setAttribute('aria-valuemin', '0');
      bar.setAttribute('aria-valuemax', '100');
      if (label) bar.setAttribute('aria-label', String(label));
      if (bar.tagName === 'PROGRESS') {
        bar.removeAttribute('value');
      } else {
        var fill = bar.querySelector ? bar.querySelector('.ss-progress-fill') : null;
        if (fill) fill.style.width = '';
      }
      updateLabel(el, label, 'Loading...');
    } else {
      bar.removeAttribute('data-indeterminate');
      setProgress(el, 100, 100, label);
    }
  }

  function ensureAlertRegion(container) {
    if (!container || typeof container.setAttribute !== 'function') return;
    if (!container.getAttribute('role')) {
      container.setAttribute('role', 'alert');
    }
    if (!container.getAttribute('aria-live')) {
      container.setAttribute('aria-live', 'assertive');
    }
  }

  function clearAlert(container) {
    if (!container) return;
    ensureAlertRegion(container);
    clearChildren(container);
  }

  function showAlert(container, opts) {
    if (!container) return null;
    var cfg = opts || {};
    ensureAlertRegion(container);
    clearChildren(container);

    var banner = makeEl('div', 'ss-alert');
    banner.setAttribute('role', 'alert');

    var body = makeEl('div', 'ss-alert-body ss-min-0');
    if (cfg.title) {
      body.appendChild(makeEl('strong', 'ss-alert-title ss-wrap-anywhere', cfg.title));
    }
    body.appendChild(
      makeEl('p', 'ss-alert-message ss-wrap-anywhere', cfg.message || 'Unable to load data right now.')
    );
    banner.appendChild(body);

    var actions = makeEl('div', 'ss-alert-actions');
    if (typeof cfg.onRetry === 'function') {
      var retryBtn = makeEl('button', 'ss-alert-retry', cfg.retryLabel || 'Retry');
      retryBtn.type = 'button';
      retryBtn.addEventListener('click', function () {
        cfg.onRetry();
      });
      actions.appendChild(retryBtn);
    }

    var helpHref = cfg.helpHref || '/help';
    var helpLink = makeEl('a', 'ss-alert-support', 'Help');
    helpLink.href = helpHref;
    actions.appendChild(helpLink);

    var email = cfg.supportEmail || 'hello@setandsignal.com';
    var mailLink = makeEl('a', 'ss-alert-support', 'Contact support');
    mailLink.href = 'mailto:' + email;
    actions.appendChild(mailLink);

    banner.appendChild(actions);
    container.appendChild(banner);
    return banner;
  }

  function renderFtu(container, opts) {
    if (!container) return null;
    var cfg = opts || {};
    clearChildren(container);

    var card = makeEl('section', 'ss-ftu-card');
    card.setAttribute('aria-label', cfg.title || 'Getting started');

    if (cfg.eyebrow) {
      card.appendChild(makeEl('p', 'ss-ftu-eyebrow', cfg.eyebrow));
    }
    card.appendChild(makeEl('h2', 'ss-ftu-title ss-wrap-anywhere', cfg.title || 'Get started in 3 steps'));
    if (cfg.subtitle) {
      card.appendChild(makeEl('p', 'ss-ftu-subtitle ss-wrap-anywhere', cfg.subtitle));
    }

    var steps = Array.isArray(cfg.steps) ? cfg.steps.slice(0, 3) : [];
    var list = makeEl('ol', 'ss-ftu-steps');
    for (var i = 0; i < steps.length; i++) {
      var st = steps[i] || {};
      var li = makeEl('li', 'ss-ftu-step ss-min-0');
      var num = makeEl('span', 'ss-ftu-num', String(i + 1));
      num.setAttribute('aria-hidden', 'true');
      li.appendChild(num);
      var txt = makeEl('div', 'ss-ftu-step-body ss-min-0');
      txt.appendChild(makeEl('h3', 'ss-ftu-step-title ss-wrap-anywhere', st.title || ('Step ' + (i + 1))));
      if (st.desc) {
        txt.appendChild(makeEl('p', 'ss-ftu-step-desc ss-wrap-anywhere', st.desc));
      }
      li.appendChild(txt);
      list.appendChild(li);
    }
    card.appendChild(list);

    if (cfg.ctaLabel) {
      var actions = makeEl('div', 'ss-ftu-actions');
      if (cfg.ctaHref) {
        var link = makeEl('a', 'ss-ftu-cta', cfg.ctaLabel);
        link.href = cfg.ctaHref;
        actions.appendChild(link);
      } else {
        var btn = makeEl('button', 'ss-ftu-cta', cfg.ctaLabel);
        btn.type = 'button';
        if (typeof cfg.onCta === 'function') {
          btn.addEventListener('click', function () {
            cfg.onCta();
          });
        }
        actions.appendChild(btn);
      }
      card.appendChild(actions);
    }

    container.appendChild(card);
    return card;
  }

  var dialogSeq = 0;

  function sanitizeHref(raw) {
    if (!raw) return null;
    var trimmed = String(raw).trim();
    if (!trimmed || /[\\r\\n\\\\\\u0000-\\u001f]/.test(trimmed)) return null;
    if (trimmed.charAt(0) === '/' && trimmed.charAt(1) !== '/') {
      return trimmed;
    }
    var match = /^https?:\\/\\/([^/?#\\s]+)(?:[/?#][^\\s]*)?$/i.exec(trimmed);
    if (!match) return null;
    var host = match[1];
    if (!host || host.indexOf('@') !== -1) return null;
    return trimmed;
  }

  function isEditableTarget(target) {
    var cur = target;
    while (cur) {
      var tag = cur.tagName ? String(cur.tagName).toUpperCase() : '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
      if (cur.isContentEditable === true) return true;
      if (typeof cur.getAttribute === 'function') {
        var ce = cur.getAttribute('contenteditable');
        if (ce !== null && ce !== 'false') return true;
      }
      cur = cur.parentNode || null;
    }
    return false;
  }

  function ssConfirm(opts) {
    var cfg = opts || {};
    if (typeof document === 'undefined' || !document || typeof document.createElement !== 'function') {
      return Promise.resolve(false);
    }

    var isDanger = cfg.tone === 'danger';
    var titleText = cfg.title ? String(cfg.title) : 'Are you sure?';
    var messageText = cfg.message ? String(cfg.message) : '';
    var confirmLabel = cfg.confirmLabel ? String(cfg.confirmLabel) : 'Confirm';
    var cancelLabel = cfg.cancelLabel ? String(cfg.cancelLabel) : 'Cancel';

    dialogSeq += 1;
    var titleId = 'ss-confirm-title-' + dialogSeq;
    var descId = 'ss-confirm-desc-' + dialogSeq;

    var dialog = makeEl('dialog', isDanger ? 'ss-dialog ss-confirm-dialog ss-confirm-dialog--danger' : 'ss-dialog ss-confirm-dialog');
    dialog.setAttribute('closedby', 'any');
    dialog.setAttribute('aria-labelledby', titleId);
    if (messageText) {
      dialog.setAttribute('aria-describedby', descId);
    }

    var titleEl = makeEl('h2', 'ss-confirm-dialog__title', titleText);
    titleEl.id = titleId;
    dialog.appendChild(titleEl);

    if (messageText) {
      var msgEl = makeEl('p', 'ss-confirm-dialog__message', messageText);
      msgEl.id = descId;
      dialog.appendChild(msgEl);
    }

    var actions = makeEl('div', 'ss-confirm-dialog__actions');
    var cancelBtn = makeEl('button', 'ss-btn-ghost ss-touch ss-confirm-dialog__btn ss-confirm-dialog__btn--cancel', cancelLabel);
    cancelBtn.type = 'button';

    var confirmCls = isDanger
      ? 'ss-touch ss-confirm-dialog__btn ss-confirm-dialog__btn--confirm ss-confirm-dialog__btn--danger'
      : 'ss-btn-primary-solid ss-touch ss-confirm-dialog__btn ss-confirm-dialog__btn--confirm';
    var confirmBtn = makeEl('button', confirmCls, confirmLabel);
    confirmBtn.type = 'button';

    actions.appendChild(cancelBtn);
    actions.appendChild(confirmBtn);
    dialog.appendChild(actions);

    var prevFocus = document.activeElement || null;

    return new Promise(function (resolve) {
      var settled = false;
      var cleanupDismiss = bindLightDismiss(dialog);

      function finish(result) {
        if (settled) return;
        settled = true;
        cleanupDismiss();
        if (typeof dialog.removeEventListener === 'function') {
          dialog.removeEventListener('cancel', onCancel);
          dialog.removeEventListener('close', onClose);
          dialog.removeEventListener('keydown', onKeyDown);
        }
        if (dialog.parentNode && typeof dialog.parentNode.removeChild === 'function') {
          dialog.parentNode.removeChild(dialog);
        }
        try {
          if (prevFocus && typeof prevFocus.focus === 'function') {
            prevFocus.focus();
          }
        } catch (err) {
          /* ignore focus restore failures */
        }
        resolve(Boolean(result));
      }

      function onCancel(e) {
        if (e && typeof e.preventDefault === 'function') e.preventDefault();
        if (typeof dialog.close === 'function') dialog.close('cancel');
        finish(false);
      }

      function onClose() {
        finish(dialog.returnValue === 'confirm');
      }

      function onKeyDown(e) {
        if (e && (e.key === 'Escape' || e.key === 'Esc')) {
          if (typeof e.preventDefault === 'function') e.preventDefault();
          if (typeof dialog.close === 'function') dialog.close('cancel');
          finish(false);
        }
      }

      cancelBtn.addEventListener('click', function () {
        if (typeof dialog.close === 'function') dialog.close('cancel');
        finish(false);
      });

      confirmBtn.addEventListener('click', function () {
        dialog.returnValue = 'confirm';
        if (typeof dialog.close === 'function') dialog.close('confirm');
        finish(true);
      });

      if (typeof dialog.addEventListener === 'function') {
        dialog.addEventListener('cancel', onCancel);
        dialog.addEventListener('close', onClose);
        dialog.addEventListener('keydown', onKeyDown);
      }

      if (document.body && typeof document.body.appendChild === 'function') {
        document.body.appendChild(dialog);
      }

      if (typeof dialog.showModal === 'function') {
        dialog.showModal();
      } else {
        dialog.setAttribute('open', '');
      }

      var initialFocus = isDanger ? cancelBtn : confirmBtn;
      if (typeof initialFocus.focus === 'function') {
        try {
          initialFocus.focus();
        } catch (err) {
          /* ignore focus failures */
        }
      }
    });
  }

  var shortcutItems = [];
  var quickJumpCallback = null;
  var shortcutsBound = false;
  var shortcutDialog = null;

  function normalizeShortcutList(list) {
    var out = [];
    if (!Array.isArray(list)) return out;
    for (var i = 0; i < list.length; i++) {
      var raw = list[i];
      if (!raw) continue;
      var keys = Array.isArray(raw.keys) ? raw.keys.join(' + ') : String(raw.keys || raw.key || '').trim();
      var label = String(raw.label || raw.description || '').trim();
      if (!keys || !label) continue;
      out.push({
        keys: keys,
        label: label,
        group: raw.group ? String(raw.group).trim() : ''
      });
    }
    return out;
  }

  function onShortcutKeyDown(e) {
    if (!e || isImeComposing(e)) return;
    var key = e.key;
    if ((e.metaKey || e.ctrlKey) && !e.altKey && (key === 'k' || key === 'K')) {
      if (typeof quickJumpCallback === 'function') {
        if (typeof e.preventDefault === 'function') e.preventDefault();
        quickJumpCallback(e);
      }
      return;
    }
    if (key === '?' && !e.metaKey && !e.ctrlKey && !e.altKey) {
      if (isEditableTarget(e.target)) return;
      if (typeof e.preventDefault === 'function') e.preventDefault();
      openShortcutsDialog();
    }
  }

  function ensureShortcutListener() {
    if (shortcutsBound) return;
    if (typeof document !== 'undefined' && document && typeof document.addEventListener === 'function') {
      document.addEventListener('keydown', onShortcutKeyDown);
      shortcutsBound = true;
    }
  }

  function closeShortcutsDialog() {
    if (!shortcutDialog) return;
    var dlg = shortcutDialog;
    shortcutDialog = null;
    if (typeof dlg.close === 'function' && dlg.open) {
      dlg.close();
    }
    if (dlg.parentNode && typeof dlg.parentNode.removeChild === 'function') {
      dlg.parentNode.removeChild(dlg);
    }
  }

  function openShortcutsDialog() {
    if (shortcutDialog && shortcutDialog.open) return shortcutDialog;
    if (typeof document === 'undefined' || !document || typeof document.createElement !== 'function') {
      return null;
    }

    dialogSeq += 1;
    var titleId = 'ss-shortcut-title-' + dialogSeq;

    var dialog = makeEl('dialog', 'ss-dialog ss-shortcut-dialog');
    dialog.setAttribute('closedby', 'any');
    dialog.setAttribute('aria-labelledby', titleId);

    var header = makeEl('div', 'ss-shortcut-dialog__header');
    var titleEl = makeEl('h2', 'ss-shortcut-dialog__title', 'Keyboard shortcuts');
    titleEl.id = titleId;
    var closeBtn = makeEl('button', 'ss-btn-ghost ss-touch ss-shortcut-dialog__close', '\\u00d7');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', 'Close keyboard shortcuts');
    header.appendChild(titleEl);
    header.appendChild(closeBtn);
    dialog.appendChild(header);

    var rows = shortcutItems.slice();
    var hasHelpKey = false;
    var hasQuickJump = false;
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].keys === '?') hasHelpKey = true;
      if (rows[i].keys.toLowerCase().indexOf('k') !== -1 && (rows[i].keys.indexOf('Ctrl') !== -1 || rows[i].keys.indexOf('\\u2318') !== -1 || rows[i].keys.indexOf('Cmd') !== -1)) {
        hasQuickJump = true;
      }
    }
    if (typeof quickJumpCallback === 'function' && !hasQuickJump) {
      rows.unshift({ keys: '\\u2318K / Ctrl+K', label: 'Quick jump', group: '' });
    }
    if (!hasHelpKey) {
      rows.push({ keys: '?', label: 'Show keyboard shortcuts', group: '' });
    }

    var listEl = makeEl('ul', 'ss-shortcut-dialog__list');
    for (var j = 0; j < rows.length; j++) {
      var item = rows[j];
      var li = makeEl('li', 'ss-shortcut-dialog__item');
      li.appendChild(makeEl('span', 'ss-shortcut-dialog__desc', item.label));
      li.appendChild(makeEl('kbd', 'ss-shortcut-dialog__kbd ss-tabular', item.keys));
      listEl.appendChild(li);
    }
    dialog.appendChild(listEl);

    var cleanupDismiss = bindLightDismiss(dialog);

    function handleClose() {
      cleanupDismiss();
      if (shortcutDialog === dialog) {
        shortcutDialog = null;
      }
      if (dialog.parentNode && typeof dialog.parentNode.removeChild === 'function') {
        dialog.parentNode.removeChild(dialog);
      }
    }

    closeBtn.addEventListener('click', function () {
      if (typeof dialog.close === 'function') dialog.close();
      handleClose();
    });

    if (typeof dialog.addEventListener === 'function') {
      dialog.addEventListener('close', handleClose);
      dialog.addEventListener('cancel', function (e) {
        if (e && typeof e.preventDefault === 'function') e.preventDefault();
        if (typeof dialog.close === 'function') dialog.close();
        handleClose();
      });
    }

    if (document.body && typeof document.body.appendChild === 'function') {
      document.body.appendChild(dialog);
    }

    shortcutDialog = dialog;
    if (typeof dialog.showModal === 'function') {
      dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
    return dialog;
  }

  var ssShortcuts = {
    register: function (list, opts) {
      var normalized = normalizeShortcutList(list);
      if (opts && opts.append) {
        shortcutItems = shortcutItems.concat(normalized);
      } else {
        shortcutItems = normalized;
      }
      if (opts && typeof opts.onQuickJump === 'function') {
        quickJumpCallback = opts.onQuickJump;
      }
      ensureShortcutListener();
      return ssShortcuts;
    },
    setQuickJump: function (cb) {
      quickJumpCallback = typeof cb === 'function' ? cb : null;
      ensureShortcutListener();
      return ssShortcuts;
    },
    open: openShortcutsDialog,
    close: closeShortcutsDialog,
    list: function () {
      return shortcutItems.slice();
    }
  };

  function createSuiteActionBar(items, opts) {
    var cfg = opts || {};
    var nav = makeEl('nav', cfg.className ? 'ss-suite-bar ' + String(cfg.className).trim() : 'ss-suite-bar');
    if (cfg.id) nav.id = String(cfg.id);
    nav.setAttribute('aria-label', cfg.ariaLabel ? String(cfg.ariaLabel) : 'Suite quick actions');

    var ctxLabel = cfg.contextLabel ? String(cfg.contextLabel).trim() : '';
    var ctxValue = cfg.contextValue ? String(cfg.contextValue).trim() : '';
    var ctxSlug = cfg.slug ? String(cfg.slug).trim() : '';

    if (ctxLabel || ctxValue || ctxSlug) {
      var ctxEl = makeEl('div', 'ss-suite-bar__context');
      if (ctxLabel) {
        ctxEl.appendChild(makeEl('span', 'ss-suite-bar__context-label', ctxLabel));
      }
      if (ctxValue) {
        ctxEl.appendChild(makeEl('span', 'ss-suite-bar__context-value ss-tabular', ctxValue));
      }
      if (ctxSlug && ctxSlug !== ctxValue) {
        ctxEl.appendChild(makeEl('span', 'ss-suite-bar__slug ss-tabular', ctxSlug));
      }
      nav.appendChild(ctxEl);
    }

    var actionsEl = makeEl('div', 'ss-suite-bar__actions');
    var list = Array.isArray(items) ? items : [];
    for (var i = 0; i < list.length; i++) {
      var item = list[i];
      if (!item) continue;
      var safeHref = sanitizeHref(item.href);
      var label = item.label !== undefined && item.label !== null ? String(item.label).trim() : '';
      if (!safeHref || !label) continue;

      var link = makeEl('a', item.active ? 'ss-suite-bar__item is-active' : 'ss-suite-bar__item');
      link.href = safeHref;
      link.setAttribute('href', safeHref);
      if (item.active) link.setAttribute('aria-current', 'page');
      if (item.ariaLabel) link.setAttribute('aria-label', String(item.ariaLabel));
      if (item.external) {
        link.setAttribute('target', '_blank');
        link.setAttribute('rel', 'noopener noreferrer');
      }
      if (item.icon) {
        var iconEl = makeEl('span', 'ss-suite-bar__icon', String(item.icon));
        iconEl.setAttribute('aria-hidden', 'true');
        link.appendChild(iconEl);
      }
      link.appendChild(makeEl('span', 'ss-suite-bar__label', label));
      var badgeStr = item.badge !== undefined && item.badge !== null ? String(item.badge).trim() : '';
      if (badgeStr) {
        link.appendChild(makeEl('span', 'ss-suite-bar__badge ss-tabular', badgeStr));
      }
      actionsEl.appendChild(link);
    }
    nav.appendChild(actionsEl);
    return nav;
  }

  var memoryDrafts = {};

  function cloneShallow(obj) {
    var out = {};
    if (!obj || typeof obj !== 'object') return out;
    for (var k in obj) {
      if (Object.prototype.hasOwnProperty.call(obj, k)) {
        out[k] = obj[k];
      }
    }
    return out;
  }

  function getSafeLocalStorage() {
    try {
      if (typeof global !== 'undefined' && global && global.localStorage) {
        return global.localStorage;
      }
      if (typeof localStorage !== 'undefined' && localStorage) {
        return localStorage;
      }
    } catch (err) {
      return null;
    }
    return null;
  }

  /**
   * Local-first draft persistence helper (localStorage with safe in-memory fallback).
   * Returns { key, load, save, patch, clear, bindForm }.
   */
  function draftStore(key, defaults) {
    var storageKey = String(key || 'ss-draft');
    var baseDefaults = cloneShallow(defaults);

    function readRaw() {
      var ls = getSafeLocalStorage();
      if (ls) {
        try {
          var raw = ls.getItem(storageKey);
          if (raw) {
            var parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object') return parsed;
          }
        } catch (err) {
          /* fall back to memory */
        }
      }
      if (Object.prototype.hasOwnProperty.call(memoryDrafts, storageKey)) {
        try {
          var memParsed = JSON.parse(memoryDrafts[storageKey]);
          if (memParsed && typeof memParsed === 'object') return memParsed;
        } catch (err2) {
          return null;
        }
      }
      return null;
    }

    function writeRaw(data) {
      var serialized = JSON.stringify(data);
      memoryDrafts[storageKey] = serialized;
      var ls = getSafeLocalStorage();
      if (ls) {
        try {
          ls.setItem(storageKey, serialized);
        } catch (err) {
          /* ignore quota/security failures */
        }
      }
    }

    function load() {
      var merged = cloneShallow(baseDefaults);
      var stored = readRaw();
      if (stored) {
        for (var k in stored) {
          if (Object.prototype.hasOwnProperty.call(stored, k)) {
            merged[k] = stored[k];
          }
        }
      }
      return merged;
    }

    function save(data) {
      var next = cloneShallow(baseDefaults);
      if (data && typeof data === 'object') {
        for (var k in data) {
          if (Object.prototype.hasOwnProperty.call(data, k)) {
            next[k] = data[k];
          }
        }
      }
      writeRaw(next);
      return next;
    }

    function patch(partial) {
      var cur = load();
      if (partial && typeof partial === 'object') {
        for (var k in partial) {
          if (Object.prototype.hasOwnProperty.call(partial, k)) {
            cur[k] = partial[k];
          }
        }
      }
      writeRaw(cur);
      return cur;
    }

    function clear() {
      delete memoryDrafts[storageKey];
      var ls = getSafeLocalStorage();
      if (ls) {
        try {
          ls.removeItem(storageKey);
        } catch (err) {
          /* ignore storage failures */
        }
      }
      return cloneShallow(baseDefaults);
    }

    function bindForm(form, opts) {
      if (!form || typeof form.querySelectorAll !== 'function') {
        return function () {};
      }
      var cfg = opts || {};
      var current = load();
      var fields = form.querySelectorAll('input, select, textarea');
      var i;
      for (i = 0; i < fields.length; i++) {
        var f = fields[i];
        var fk = f.name || f.id;
        if (!fk || !Object.prototype.hasOwnProperty.call(current, fk)) continue;
        if (f.type === 'checkbox') {
          f.checked = Boolean(current[fk]);
        } else if (f.type !== 'password' && f.type !== 'file') {
          f.value = current[fk] === null || current[fk] === undefined ? '' : String(current[fk]);
        }
      }
      function onFieldEvent(ev) {
        var target = ev && ev.target ? ev.target : null;
        if (!target) return;
        var tk = target.name || target.id;
        if (!tk) return;
        if (target.type === 'password' || target.type === 'file') return;
        var update = {};
        update[tk] = target.type === 'checkbox' ? Boolean(target.checked) : target.value;
        var nextState = patch(update);
        if (typeof cfg.onChange === 'function') {
          cfg.onChange(nextState, tk);
        }
      }
      if (typeof form.addEventListener === 'function') {
        form.addEventListener('input', onFieldEvent);
        form.addEventListener('change', onFieldEvent);
      }
      return function () {
        if (typeof form.removeEventListener === 'function') {
          form.removeEventListener('input', onFieldEvent);
          form.removeEventListener('change', onFieldEvent);
        }
      };
    }

    return {
      key: storageKey,
      load: load,
      save: save,
      patch: patch,
      clear: clear,
      bindForm: bindForm
    };
  }

  /**
   * Render an endowed-progress / goal-gradient card using pure DOM nodes.
   */
  function renderGoalGradient(container, opts) {
    if (!container) return null;
    var cfg = opts || {};
    clearChildren(container);

    var steps = Array.isArray(cfg.steps) ? cfg.steps : [];
    var total = steps.length;
    var doneCount = 0;
    var nextStep = null;
    var i;
    for (i = 0; i < steps.length; i++) {
      var s = steps[i] || {};
      if (s.done) doneCount += 1;
      else if (!nextStep) nextStep = s;
    }
    var pct = total > 0 ? Math.round((doneCount / total) * 100) : 0;
    var titleText = cfg.title ? String(cfg.title) : 'Checklist';
    var summaryText = total > 0 ? (doneCount + ' of ' + total + ' ready \\u2014 ' + pct + '% there') : '0 of 0 ready';

    var card = makeEl('section', 'ss-goal-card');
    if (cfg.id) card.id = String(cfg.id);
    card.setAttribute('aria-label', titleText);

    var header = makeEl('div', 'ss-goal-header');
    var heading = makeEl('div', 'ss-goal-heading');
    heading.appendChild(makeEl('h2', 'ss-goal-title', titleText));
    if (cfg.subtitle) {
      heading.appendChild(makeEl('p', 'ss-goal-subtitle', cfg.subtitle));
    }
    header.appendChild(heading);

    var dismissBtn = makeEl('button', 'ss-goal-dismiss', cfg.dismissLabel || 'Hide checklist');
    dismissBtn.type = 'button';
    if (cfg.dismissId) dismissBtn.id = String(cfg.dismissId);
    dismissBtn.setAttribute('data-ss-goal-dismiss', 'true');
    dismissBtn.addEventListener('click', function () {
      if (cfg.autoHide !== false) {
        card.hidden = true;
        card.setAttribute('hidden', '');
      }
      if (typeof cfg.onDismiss === 'function') {
        cfg.onDismiss(card);
      }
    });
    header.appendChild(dismissBtn);
    card.appendChild(header);

    var meta = makeEl('div', 'ss-goal-meta');
    meta.appendChild(makeEl('p', 'ss-goal-summary', summaryText));
    card.appendChild(meta);

    var bar = makeEl('div', 'ss-goal-bar');
    bar.setAttribute('role', 'progressbar');
    bar.setAttribute('aria-label', titleText);
    bar.setAttribute('aria-valuemin', '0');
    bar.setAttribute('aria-valuemax', String(total));
    bar.setAttribute('aria-valuenow', String(doneCount));
    var fill = makeEl('div', 'ss-goal-bar-fill');
    fill.style.width = pct + '%';
    bar.appendChild(fill);
    card.appendChild(bar);

    var list = makeEl('ol', 'ss-goal-steps');
    for (i = 0; i < steps.length; i++) {
      var st = steps[i] || {};
      var li = makeEl('li', 'ss-goal-step');
      li.setAttribute('data-step-id', String(st.id || ('step-' + (i + 1))));
      li.setAttribute('data-done', st.done ? 'true' : 'false');
      if (st.endowed) li.setAttribute('data-endowed', 'true');

      var mark = makeEl('span', 'ss-goal-step-mark', st.done ? '\\u2713' : '\\u2022');
      mark.setAttribute('aria-hidden', 'true');
      li.appendChild(mark);
      li.appendChild(makeEl('span', 'ss-goal-step-label', st.label || ('Step ' + (i + 1))));
      if (st.done && st.endowed) {
        li.appendChild(makeEl('span', 'ss-goal-step-badge', 'Starter ready'));
      }
      list.appendChild(li);
    }
    card.appendChild(list);

    if (nextStep) {
      var footer = makeEl('div', 'ss-goal-footer');
      var nextHref = sanitizeHref(nextStep.href);
      var nextLabel = 'Next: ' + String(nextStep.label || 'Continue');
      var ctaEl;
      if (nextHref) {
        ctaEl = makeEl('a', 'ss-goal-cta', nextLabel);
        ctaEl.href = nextHref;
        ctaEl.setAttribute('href', nextHref);
      } else {
        ctaEl = makeEl('button', 'ss-goal-cta', nextLabel);
        ctaEl.type = 'button';
        ctaEl.addEventListener('click', function () {
          if (typeof cfg.onAction === 'function') {
            cfg.onAction(nextStep);
          } else if (typeof nextStep.onAction === 'function') {
            nextStep.onAction(nextStep);
          }
        });
      }
      if (nextStep.actionId) ctaEl.id = String(nextStep.actionId);
      ctaEl.setAttribute('data-ss-goal-action', String(nextStep.id || ''));
      footer.appendChild(ctaEl);
      card.appendChild(footer);
    }

    container.appendChild(card);
    return card;
  }

  /**
   * Render a "Your Work Is Yours" zero-hostage reciprocity bar using pure DOM nodes.
   */
  function renderOwnershipBar(container, opts) {
    if (!container) return null;
    var cfg = opts || {};
    clearChildren(container);

    var statementText = cfg.statement ? String(cfg.statement) : 'Your Work Is Yours';
    var bar = makeEl('section', 'ss-own-bar');
    if (cfg.id) bar.id = String(cfg.id);
    bar.setAttribute('aria-label', statementText);

    var copy = makeEl('div', 'ss-own-copy');
    var titleRow = makeEl('div', 'ss-own-title-row');
    titleRow.appendChild(makeEl('strong', 'ss-own-statement', statementText));
    if (cfg.savedLocallyLabel) {
      titleRow.appendChild(makeEl('span', 'ss-own-saved', cfg.savedLocallyLabel));
    }
    copy.appendChild(titleRow);
    if (cfg.exitNote) {
      copy.appendChild(makeEl('p', 'ss-own-exit', cfg.exitNote));
    }
    bar.appendChild(copy);

    var exportsList = Array.isArray(cfg.exports) ? cfg.exports : [];
    if (exportsList.length > 0) {
      var exportsWrap = makeEl('div', 'ss-own-exports');
      for (var i = 0; i < exportsList.length; i++) {
        var item = exportsList[i] || {};
        var safeHref = sanitizeHref(item.href);
        var expLabel = item.label ? String(item.label) : 'Export';
        var el;
        if (safeHref) {
          el = makeEl('a', 'ss-own-export-btn', expLabel);
          el.href = safeHref;
          el.setAttribute('href', safeHref);
        } else {
          el = makeEl('button', 'ss-own-export-btn', expLabel);
          el.type = 'button';
          (function (exportItem) {
            el.addEventListener('click', function () {
              if (typeof exportItem.onExport === 'function') {
                exportItem.onExport(exportItem);
              } else if (typeof cfg.onExport === 'function') {
                cfg.onExport(exportItem);
              }
            });
          })(item);
        }
        if (item.id) el.id = String(item.id);
        el.setAttribute('data-ss-own-export', 'true');
        exportsWrap.appendChild(el);
      }
      bar.appendChild(exportsWrap);
    }

    container.appendChild(bar);
    return bar;
  }

  /**
   * Wire a dismissible, re-openable First-Time User guide element (localStorage + Esc + ARIA).
   */
  function initFtuGuide(rootOrSelector) {
    var root = typeof rootOrSelector === 'string'
      ? (document && document.querySelector ? document.querySelector(rootOrSelector) : null)
      : rootOrSelector;
    if (!root || !root.querySelector) return null;
    var appId = root.getAttribute('data-ss-ftu-guide') || 'app';
    var key = root.getAttribute('data-ss-ftu-key') || ('ss_ftu_v1:' + appId);
    var toggle = root.querySelector('[data-ss-ftu-toggle]');
    var panel = root.querySelector('.ss-ftu-guide-panel');
    var dismiss = root.querySelector('[data-ss-ftu-dismiss]');
    if (!toggle || !panel) return null;

    function readDismissed() {
      try { return global.localStorage && global.localStorage.getItem(key) === '1'; } catch (e) { return false; }
    }
    function writeDismissed(val) {
      try {
        if (!global.localStorage) return;
        if (val) global.localStorage.setItem(key, '1');
        else global.localStorage.removeItem(key);
      } catch (e) {}
    }
    function setOpen(open) {
      panel.hidden = !open;
      if (open) panel.removeAttribute('hidden');
      else panel.setAttribute('hidden', '');
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    }

    setOpen(!readDismissed());

    toggle.addEventListener('click', function () {
      var nextOpen = Boolean(panel.hidden);
      setOpen(nextOpen);
      if (nextOpen) writeDismissed(false);
    });
    if (dismiss) {
      dismiss.addEventListener('click', function () {
        setOpen(false);
        writeDismissed(true);
        if (toggle.focus) toggle.focus();
      });
    }
    panel.addEventListener('keydown', function (ev) {
      if (ev && ev.key === 'Escape') {
        setOpen(false);
        writeDismissed(true);
        if (toggle.focus) toggle.focus();
      }
    });

    return { setOpen: setOpen, key: key };
  }

  global.SSUI = {
    setBusy: setBusy,
    setProgress: setProgress,
    setIndeterminate: setIndeterminate,
    showAlert: showAlert,
    clearAlert: clearAlert,
    renderFtu: renderFtu,
    initFtuGuide: initFtuGuide,
    isImeComposing: isImeComposing,
    bindLightDismiss: bindLightDismiss,
    ssConfirm: ssConfirm,
    ssShortcuts: ssShortcuts,
    createSuiteActionBar: createSuiteActionBar,
    draftStore: draftStore,
    renderGoalGradient: renderGoalGradient,
    renderOwnershipBar: renderOwnershipBar
  };
  global.ssConfirm = ssConfirm;
  global.ssShortcuts = ssShortcuts;
  global.createSuiteActionBar = createSuiteActionBar;
})(typeof window !== 'undefined' ? window : globalThis);
`
