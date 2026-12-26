/**
 * ui/toolbox-ribbon.ts — Canonical 40px sticky Event Toolbox Ribbon (MIT).
 * Zero runtime dependencies, ES2020-safe, no DOM globals, strict XSS escaping.
 * Provides CSS, zero-flicker static HTML shell, and a pure-DOM classic browser script.
 */

import {
  TOOLBOX_APPS,
  TOOLBOX_PHASES,
  buildHubConsoleHref,
  buildToolboxHref,
  sanitizeCraftHref,
  type ToolboxEventContext,
  type ToolboxPhaseId,
} from './craft.ts'

export interface ToolboxRibbonOptions {
  hubOrigin?: string
  id?: string
  conditional?: 'hub-or-auth' | 'always'
}

export interface ToolboxRibbonScriptOptions {
  defaultAppId?: string
  hubOrigin?: string
  conditional?: 'hub-or-auth' | 'always'
}

const DEFAULT_HUB_ORIGIN = 'https://setandsignal.com'

const PHASE_SHORT_LABELS: Readonly<Record<ToolboxPhaseId, string>> = {
  plan: '1 Plan',
  sell: '2 Sell',
  show: '3 Show',
  close: '4 Close',
}

function escapeHtml(value: string): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function cleanOrigin(raw: string | null | undefined): string {
  if (!raw) return DEFAULT_HUB_ORIGIN
  const stripped = String(raw).trim().replace(/\/+$/, '')
  if (!stripped) return DEFAULT_HUB_ORIGIN
  const safe = sanitizeCraftHref(stripped)
  if (!safe || !/^https?:\/\/[^/?#\s]+$/i.test(safe)) return DEFAULT_HUB_ORIGIN
  return safe
}

function cleanText(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return ''
  return String(value).trim()
}

function escapeJsonForScript(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')
}

export const TOOLBOX_RIBBON_CSS = `
#ss-toolbox-ribbon,
.ss-tb-bar,
.ss-tb-pop,
.ss-tb-palette {
  --ss-tb-bg: #0B0D10;
  --ss-tb-surface: #14171D;
  --ss-tb-surface-hover: #1C2029;
  --ss-tb-border: rgba(255, 255, 255, 0.12);
  --ss-tb-border-strong: rgba(255, 255, 255, 0.22);
  --ss-tb-ink: #F4F4F5;
  --ss-tb-muted: #A1A1AA;
  --ss-tb-accent: #FF6600;
  --ss-tb-accent-soft: rgba(255, 102, 0, 0.14);
  --ss-tb-live-fg: #4ADE80;
  --ss-tb-live-bg: rgba(34, 197, 94, 0.14);
  --ss-tb-live-border: rgba(74, 222, 128, 0.38);
  --ss-tb-demo-fg: #FBBF24;
  --ss-tb-demo-bg: rgba(245, 158, 11, 0.18);
  --ss-tb-demo-border: rgba(251, 191, 36, 0.5);
  --ss-tb-local-fg: #D4D4D8;
  --ss-tb-local-bg: rgba(161, 161, 170, 0.12);
  --ss-tb-local-border: rgba(161, 161, 170, 0.32);
  --ss-tb-backdrop: rgba(5, 7, 10, 0.7);
  --ss-tb-shadow: 0 14px 36px rgba(0, 0, 0, 0.48);
  --ss-tb-font: 'IBM Plex Mono', ui-monospace, SFMono-Regular, Menlo, monospace;
}

html[data-ss-theme="dark"] #ss-toolbox-ribbon,
html[data-ss-theme="dark"] .ss-tb-bar,
html[data-ss-theme="dark"] .ss-tb-pop,
html[data-ss-theme="dark"] .ss-tb-palette {
  --ss-tb-bg: #0B0D10;
  --ss-tb-surface: #14171D;
  --ss-tb-surface-hover: #1C2029;
  --ss-tb-border: rgba(255, 255, 255, 0.12);
  --ss-tb-border-strong: rgba(255, 255, 255, 0.22);
  --ss-tb-ink: #F4F4F5;
  --ss-tb-muted: #A1A1AA;
  --ss-tb-accent: #FF6600;
  --ss-tb-accent-soft: rgba(255, 102, 0, 0.14);
  --ss-tb-live-fg: #4ADE80;
  --ss-tb-live-bg: rgba(34, 197, 94, 0.14);
  --ss-tb-live-border: rgba(74, 222, 128, 0.38);
  --ss-tb-demo-fg: #FBBF24;
  --ss-tb-demo-bg: rgba(245, 158, 11, 0.18);
  --ss-tb-demo-border: rgba(251, 191, 36, 0.5);
  --ss-tb-local-fg: #D4D4D8;
  --ss-tb-local-bg: rgba(161, 161, 170, 0.12);
  --ss-tb-local-border: rgba(161, 161, 170, 0.32);
  --ss-tb-backdrop: rgba(5, 7, 10, 0.7);
  --ss-tb-shadow: 0 14px 36px rgba(0, 0, 0, 0.48);
}

html[data-ss-theme="light"] #ss-toolbox-ribbon,
html[data-ss-theme="light"] .ss-tb-bar,
html[data-ss-theme="light"] .ss-tb-pop,
html[data-ss-theme="light"] .ss-tb-palette {
  --ss-tb-bg: #F6F4EF;
  --ss-tb-surface: #FFFFFF;
  --ss-tb-surface-hover: #ECE8DF;
  --ss-tb-border: rgba(24, 24, 27, 0.14);
  --ss-tb-border-strong: rgba(24, 24, 27, 0.26);
  --ss-tb-ink: #18181B;
  --ss-tb-muted: #52525B;
  --ss-tb-accent: #D94F04;
  --ss-tb-accent-soft: rgba(217, 79, 4, 0.11);
  --ss-tb-live-fg: #15803D;
  --ss-tb-live-bg: rgba(21, 128, 61, 0.1);
  --ss-tb-live-border: rgba(21, 128, 61, 0.32);
  --ss-tb-demo-fg: #92400E;
  --ss-tb-demo-bg: rgba(245, 158, 11, 0.22);
  --ss-tb-demo-border: rgba(180, 83, 9, 0.45);
  --ss-tb-local-fg: #3F3F46;
  --ss-tb-local-bg: rgba(63, 63, 70, 0.08);
  --ss-tb-local-border: rgba(63, 63, 70, 0.24);
  --ss-tb-backdrop: rgba(24, 24, 27, 0.36);
  --ss-tb-shadow: 0 14px 36px rgba(24, 24, 27, 0.14);
}

@media (prefers-color-scheme: light) {
  :root:not([data-ss-theme="dark"]) #ss-toolbox-ribbon,
  :root:not([data-ss-theme="dark"]) .ss-tb-bar,
  :root:not([data-ss-theme="dark"]) .ss-tb-pop,
  :root:not([data-ss-theme="dark"]) .ss-tb-palette {
    --ss-tb-bg: #F6F4EF;
    --ss-tb-surface: #FFFFFF;
    --ss-tb-surface-hover: #ECE8DF;
    --ss-tb-border: rgba(24, 24, 27, 0.14);
    --ss-tb-border-strong: rgba(24, 24, 27, 0.26);
    --ss-tb-ink: #18181B;
    --ss-tb-muted: #52525B;
    --ss-tb-accent: #D94F04;
    --ss-tb-accent-soft: rgba(217, 79, 4, 0.11);
    --ss-tb-live-fg: #15803D;
    --ss-tb-live-bg: rgba(21, 128, 61, 0.1);
    --ss-tb-live-border: rgba(21, 128, 61, 0.32);
    --ss-tb-demo-fg: #92400E;
    --ss-tb-demo-bg: rgba(245, 158, 11, 0.22);
    --ss-tb-demo-border: rgba(180, 83, 9, 0.45);
    --ss-tb-local-fg: #3F3F46;
    --ss-tb-local-bg: rgba(63, 63, 70, 0.08);
    --ss-tb-local-border: rgba(63, 63, 70, 0.24);
    --ss-tb-backdrop: rgba(24, 24, 27, 0.36);
    --ss-tb-shadow: 0 14px 36px rgba(24, 24, 27, 0.14);
  }
}

#ss-toolbox-ribbon,
.ss-tb-bar {
  position: sticky;
  top: 0;
  z-index: 9999;
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  height: 40px;
  min-height: 40px;
  max-height: 40px;
  padding: 0 10px;
  margin: 0;
  box-sizing: border-box;
  background: var(--ss-tb-bg);
  color: var(--ss-tb-ink);
  border-bottom: 1px solid var(--ss-tb-border);
  font-family: var(--ss-tb-font);
  font-size: 11px;
  line-height: 1;
  white-space: nowrap;
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: none;
  -webkit-overflow-scrolling: touch;
}

#ss-toolbox-ribbon[hidden],
.ss-tb-bar[hidden],
.ss-tb-pop[hidden],
.ss-tb-palette[hidden] {
  display: none !important;
}

#ss-toolbox-ribbon::-webkit-scrollbar,
.ss-tb-bar::-webkit-scrollbar {
  display: none;
}

#ss-toolbox-ribbon *,
.ss-tb-bar *,
.ss-tb-pop *,
.ss-tb-palette * {
  box-sizing: border-box;
  font-family: var(--ss-tb-font);
}

#ss-toolbox-ribbon :focus-visible,
.ss-tb-bar :focus-visible,
.ss-tb-pop :focus-visible,
.ss-tb-palette :focus-visible {
  outline: 2px solid var(--ss-tb-accent);
  outline-offset: 2px;
}

.ss-tb-left,
.ss-tb-center,
.ss-tb-right {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.ss-tb-right {
  margin-left: auto;
}

.ss-tb-brand {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 24px;
  padding: 0 6px;
  border-radius: 4px;
  background: var(--ss-tb-accent-soft);
  border: 1px solid var(--ss-tb-accent);
  color: var(--ss-tb-accent);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-decoration: none;
  flex-shrink: 0;
}

.ss-tb-hub {
  display: inline-flex;
  align-items: center;
  height: 26px;
  padding: 0 8px;
  border-radius: 5px;
  border: 1px solid var(--ss-tb-border);
  background: transparent;
  color: var(--ss-tb-ink);
  font-size: 11px;
  font-weight: 600;
  text-decoration: none;
  transition: background-color 0.14s ease, border-color 0.14s ease;
}

.ss-tb-hub:hover {
  background: var(--ss-tb-surface-hover);
  border-color: var(--ss-tb-border-strong);
}

.ss-tb-sync {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 24px;
  padding: 0 7px;
  border-radius: 999px;
  border: 1px solid var(--ss-tb-live-border);
  background: var(--ss-tb-live-bg);
  color: var(--ss-tb-live-fg);
  font-size: 11px;
  font-weight: 600;
  line-height: 1;
  white-space: nowrap;
  flex-shrink: 0;
}

.ss-tb-mode {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 24px;
  padding: 0 8px;
  border-radius: 999px;
  border: 1px solid var(--ss-tb-border);
  background: var(--ss-tb-surface);
  color: var(--ss-tb-ink);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.03em;
  line-height: 1;
  white-space: nowrap;
  flex-shrink: 0;
}

.ss-tb-mode--live {
  color: var(--ss-tb-live-fg);
  background: var(--ss-tb-live-bg);
  border-color: var(--ss-tb-live-border);
}

.ss-tb-mode--demo {
  color: var(--ss-tb-demo-fg);
  background: var(--ss-tb-demo-bg);
  border-color: var(--ss-tb-demo-border);
}

.ss-tb-mode--local {
  color: var(--ss-tb-local-fg);
  background: var(--ss-tb-local-bg);
  border-color: var(--ss-tb-local-border);
}

.ss-tb-ev {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  max-width: 240px;
  height: 26px;
  padding: 0 4px 0 8px;
  border-radius: 999px;
  border: 1px solid var(--ss-tb-border);
  background: var(--ss-tb-surface);
  color: var(--ss-tb-ink);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  flex-shrink: 0;
}

.ss-tb-ev-link {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  max-width: 200px;
  color: inherit;
  text-decoration: none;
}

.ss-tb-ev-link:hover .ss-tb-ev-text {
  color: var(--ss-tb-accent);
}

.ss-tb-ev-dot {
  width: 6px;
  height: 6px;
  border-radius: 999px;
  background: var(--ss-tb-accent);
  flex-shrink: 0;
}

.ss-tb-ev-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ss-tb-ev-clear {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  padding: 0;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--ss-tb-muted);
  font-size: 13px;
  line-height: 1;
  cursor: pointer;
  flex-shrink: 0;
}

.ss-tb-ev-clear:hover {
  background: var(--ss-tb-surface-hover);
  color: var(--ss-tb-ink);
}

.ss-tb-phase {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 26px;
  padding: 0 8px;
  border-radius: 5px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--ss-tb-muted);
  font-size: 11px;
  font-weight: 600;
  text-decoration: none;
  cursor: pointer;
  transition: background-color 0.14s ease, color 0.14s ease, border-color 0.14s ease;
}

.ss-tb-phase:hover,
.ss-tb-phase[aria-expanded="true"] {
  background: var(--ss-tb-surface-hover);
  color: var(--ss-tb-ink);
  border-color: var(--ss-tb-border);
}

.ss-tb-phase.is-active {
  color: var(--ss-tb-accent);
  background: var(--ss-tb-accent-soft);
  border-color: var(--ss-tb-accent);
}

.ss-tb-inline {
  display: none;
  align-items: center;
  gap: 4px;
  margin-left: 4px;
  padding-left: 8px;
  border-left: 1px solid var(--ss-tb-border);
  flex-shrink: 0;
}

.ss-tb-inline-link {
  display: inline-flex;
  align-items: center;
  height: 24px;
  padding: 0 7px;
  border-radius: 4px;
  border: 1px solid transparent;
  color: var(--ss-tb-muted);
  font-size: 11px;
  font-weight: 500;
  text-decoration: none;
  transition: background-color 0.14s ease, color 0.14s ease;
}

.ss-tb-inline-link:hover {
  background: var(--ss-tb-surface-hover);
  color: var(--ss-tb-ink);
}

@media (min-width: 1024px) {
  .ss-tb-inline {
    display: inline-flex;
  }
}

.ss-tb-kbd,
.ss-tb-theme {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 26px;
  padding: 0 8px;
  border-radius: 5px;
  border: 1px solid var(--ss-tb-border);
  background: var(--ss-tb-surface);
  color: var(--ss-tb-muted);
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  flex-shrink: 0;
  transition: background-color 0.14s ease, color 0.14s ease, border-color 0.14s ease;
}

.ss-tb-theme {
  width: 28px;
  padding: 0;
  font-size: 13px;
}

.ss-tb-kbd:hover,
.ss-tb-theme:hover {
  background: var(--ss-tb-surface-hover);
  color: var(--ss-tb-ink);
  border-color: var(--ss-tb-border-strong);
}

.ss-tb-pop {
  position: fixed;
  z-index: 10000;
  min-width: 256px;
  max-width: min(320px, calc(100vw - 16px));
  max-height: min(70vh, 420px);
  overflow-y: auto;
  padding: 6px;
  border-radius: 8px;
  border: 1px solid var(--ss-tb-border-strong);
  background: var(--ss-tb-surface);
  color: var(--ss-tb-ink);
  box-shadow: var(--ss-tb-shadow);
  font-family: var(--ss-tb-font);
  font-size: 11px;
}

.ss-tb-pop-head {
  padding: 4px 8px 6px;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--ss-tb-muted);
  border-bottom: 1px solid var(--ss-tb-border);
  margin-bottom: 4px;
}

.ss-tb-pop-item {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 7px 8px;
  border-radius: 6px;
  color: var(--ss-tb-ink);
  text-decoration: none;
  transition: background-color 0.12s ease;
}

.ss-tb-pop-item:hover {
  background: var(--ss-tb-surface-hover);
}

.ss-tb-pop-item.is-active {
  background: var(--ss-tb-accent-soft);
}

.ss-tb-pop-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.ss-tb-pop-dot {
  width: 6px;
  height: 6px;
  border-radius: 999px;
  background: transparent;
  flex-shrink: 0;
}

.ss-tb-pop-item.is-active .ss-tb-pop-dot {
  background: var(--ss-tb-accent);
}

.ss-tb-pop-label {
  font-weight: 600;
  color: var(--ss-tb-ink);
}

.ss-tb-pop-item.is-active .ss-tb-pop-label {
  color: var(--ss-tb-accent);
}

.ss-tb-pop-note {
  padding-left: 12px;
  font-size: 10px;
  color: var(--ss-tb-muted);
}

.ss-tb-pop-manage {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 4px;
  padding: 7px 8px 5px;
  border-top: 1px solid var(--ss-tb-border);
  border-radius: 0 0 6px 6px;
  color: var(--ss-tb-muted);
  font-size: 11px;
  font-weight: 600;
  text-decoration: none;
  transition: background-color 0.12s ease, color 0.12s ease;
}

.ss-tb-pop-manage:hover {
  background: var(--ss-tb-surface-hover);
  color: var(--ss-tb-ink);
}

.ss-tb-palette {
  position: fixed;
  inset: 0;
  z-index: 10001;
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding: 12vh 16px 16px;
  background: var(--ss-tb-backdrop);
  font-family: var(--ss-tb-font);
  font-size: 11px;
}

.ss-tb-palette-card {
  width: 100%;
  max-width: 520px;
  max-height: 72vh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border-radius: 10px;
  border: 1px solid var(--ss-tb-border-strong);
  background: var(--ss-tb-surface);
  color: var(--ss-tb-ink);
  box-shadow: var(--ss-tb-shadow);
}

.ss-tb-palette-input-wrap {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  border-bottom: 1px solid var(--ss-tb-border);
}

.ss-tb-palette-input {
  width: 100%;
  border: 0;
  background: transparent;
  color: var(--ss-tb-ink);
  font-size: 12px;
  outline: none;
}

.ss-tb-palette-input::placeholder {
  color: var(--ss-tb-muted);
}

.ss-tb-palette-list {
  overflow-y: auto;
  padding: 6px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.ss-tb-palette-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 10px;
  border-radius: 6px;
  color: var(--ss-tb-ink);
  text-decoration: none;
}

.ss-tb-palette-item:hover,
.ss-tb-palette-item.is-selected {
  background: var(--ss-tb-surface-hover);
}

.ss-tb-palette-item.is-active .ss-tb-palette-name {
  color: var(--ss-tb-accent);
}

.ss-tb-palette-main {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.ss-tb-palette-name {
  font-weight: 600;
  white-space: nowrap;
}

.ss-tb-palette-note {
  color: var(--ss-tb-muted);
  font-size: 10px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ss-tb-palette-tag {
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.06em;
  color: var(--ss-tb-muted);
  padding: 2px 6px;
  border-radius: 4px;
  border: 1px solid var(--ss-tb-border);
  flex-shrink: 0;
}

.ss-tb-palette-empty {
  padding: 20px 12px;
  text-align: center;
  color: var(--ss-tb-muted);
}

.ss-tb-palette-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 7px 12px;
  border-top: 1px solid var(--ss-tb-border);
  color: var(--ss-tb-muted);
  font-size: 10px;
}

@media (prefers-reduced-motion: reduce) {
  .ss-tb-hub,
  .ss-tb-phase,
  .ss-tb-inline-link,
  .ss-tb-kbd,
  .ss-tb-theme,
  .ss-tb-pop-item {
    transition: none;
  }
}

@media print {
  #ss-toolbox-ribbon,
  .ss-tb-pop,
  .ss-tb-palette {
    display: none !important;
  }
}
`

/** Render a zero-flicker static HTML shell for the 40px sticky Event Toolbox Ribbon. */
export function renderToolboxRibbonHtml(
  currentAppId: string,
  ctx?: ToolboxEventContext | null,
  options?: ToolboxRibbonOptions,
): string {
  const safeAppId = cleanText(currentAppId)
  const navId = cleanText(options?.id) || 'ss-toolbox-ribbon'
  const conditional = options?.conditional === 'hub-or-auth' ? 'hub-or-auth' : 'always'
  const hubOrigin = cleanOrigin(options?.hubOrigin)
  const hiddenAttr = conditional === 'hub-or-auth' ? ' hidden' : ''
  const originAttr = options?.hubOrigin ? ` data-ss-hub-origin="${escapeHtml(hubOrigin)}"` : ''

  const currentApp = TOOLBOX_APPS.find((entry) => entry.id === safeAppId)
  const activePhase = currentApp ? currentApp.phase : null

  const hubHref = buildHubConsoleHref(ctx, { hubOrigin })
  const evTitle = cleanText(ctx?.title) || cleanText(ctx?.id)
  const evDate = cleanText(ctx?.date)
  const evText = evTitle && evDate ? `${evTitle} · ${evDate}` : evTitle
  const evPillHtml = evText
    ? `<span class="ss-tb-ev"><a class="ss-tb-ev-link" href="${escapeHtml(hubHref)}"><span class="ss-tb-ev-dot" aria-hidden="true"></span><span class="ss-tb-ev-text">${escapeHtml(evText)}</span></a></span>`
    : ''

  const phaseLinks = TOOLBOX_PHASES.map((phase) => {
    const firstApp = phase.apps[0]
    const href = firstApp ? buildToolboxHref(firstApp.id, ctx, { hubOrigin }) : hubHref
    const isActive = activePhase === phase.id
    const cls = isActive ? 'ss-tb-phase is-active' : 'ss-tb-phase'
    const currentAttr = isActive ? ' aria-current="true"' : ''
    const label = PHASE_SHORT_LABELS[phase.id]
    return `<a class="${cls}" href="${escapeHtml(href)}" data-ss-tb-phase="${escapeHtml(phase.id)}"${currentAttr}>${escapeHtml(label)}</a>`
  }).join('')

  return `<nav id="${escapeHtml(navId)}" class="ss-tb-bar" data-ss-toolbox-ribbon data-ss-app="${escapeHtml(safeAppId)}" data-ss-conditional="${conditional}"${originAttr}${hiddenAttr} aria-label="Event Toolbox navigation"><div class="ss-tb-left"><span class="ss-tb-brand" aria-hidden="true">[S&amp;S]</span><a class="ss-tb-hub" href="${escapeHtml(hubHref)}" data-ss-tb-hub>← Hub</a>${evPillHtml}</div><div class="ss-tb-center">${phaseLinks}</div></nav>`
}

/** Build a self-contained, zero-dep classic browser IIFE that mounts and operates the Event Toolbox Ribbon. */
export function buildToolboxRibbonScript(options?: ToolboxRibbonScriptOptions): string {
  const defaultAppId = cleanText(options?.defaultAppId)
  const defaultHubOrigin = cleanOrigin(options?.hubOrigin)
  const defaultConditional = options?.conditional === 'hub-or-auth' ? 'hub-or-auth' : 'always'

  const phasesJson = escapeJsonForScript(
    TOOLBOX_PHASES.map((phase) => ({
      id: phase.id,
      label: phase.label,
      shortTag: phase.shortTag,
      order: phase.order,
      apps: phase.apps.map((app) => ({
        id: app.id,
        label: app.label,
        phase: app.phase,
        baseUrl: app.baseUrl,
        shortNote: app.shortNote,
        feature: app.feature || '',
        internalPath: app.internalPath ? true : false,
      })),
    })),
  )
  const shortLabelsJson = escapeJsonForScript(PHASE_SHORT_LABELS)
  const cssJson = escapeJsonForScript(TOOLBOX_RIBBON_CSS)
  const appIdJson = escapeJsonForScript(defaultAppId)
  const originJson = escapeJsonForScript(defaultHubOrigin)
  const conditionalJson = escapeJsonForScript(defaultConditional)

  return `(function () {
  'use strict';

  try {
    if (window.top !== window.self) return;
  } catch (e) {
    return;
  }

  var PHASES = ${phasesJson};
  var SHORT_LABELS = ${shortLabelsJson};
  var RIBBON_CSS = ${cssJson};
  var DEFAULT_APP_ID = ${appIdJson};
  var DEFAULT_HUB_ORIGIN = ${originJson};
  var DEFAULT_CONDITIONAL = ${conditionalJson};

  var CTX_KEY = 'ss_toolbox_ctx';
  var THEME_KEY = 'ss_toolbox_theme';
  var ACCT_KEY = 'ss_toolbox_account';
  var STYLE_ID = 'ss-toolbox-ribbon-css';
  var MODE_DEFAULTS = {
    live: { symbol: '\\u25cf', label: 'LIVE' },
    demo: { symbol: '\\u25b2', label: 'DEMO DATA' },
    local: { symbol: '\\u25cb', label: 'LOCAL DRAFT' }
  };
  var FULL_IDS = { advance: 1, sponsors: 1, settlement: 1, openstudio: 1, 'qr-studio': 1 };
  var MINIMAL_IDS = {
    door: 1, opentix: 1, 'clips-desk': 1, darkroom: 1, 'run-of-show': 1,
    toolbox: 1, 'dmx-god': 1, 'song-appeal': 1, layout: 1, photobooth: 1,
    partners: 1, 'box-office': 1
  };

  var ALL_APPS = [];
  var pIdx, aIdx;
  for (pIdx = 0; pIdx < PHASES.length; pIdx++) {
    for (aIdx = 0; aIdx < PHASES[pIdx].apps.length; aIdx++) {
      ALL_APPS.push(PHASES[pIdx].apps[aIdx]);
    }
  }

  function cleanStr(v) {
    if (v === null || v === undefined) return '';
    return String(v).trim();
  }

  function sanitizeHref(raw) {
    var s = cleanStr(raw);
    if (!s || /[\\r\\n\\\\\\u0000-\\u001f]/.test(s)) return null;
    if (s.charAt(0) === '/' && s.charAt(1) !== '/') return s;
    var m = /^https?:\\/\\/([^\\/?#\\s]+)(?:[\\/?#][^\\s]*)?$/i.exec(s);
    if (!m || !m[1] || m[1].indexOf('@') !== -1) return null;
    return s;
  }

  function sanitizeOrigin(raw) {
    var s = cleanStr(raw).replace(/\\/+$/, '');
    if (!s) return DEFAULT_HUB_ORIGIN;
    var safe = sanitizeHref(s);
    if (!safe || !/^https?:\\/\\/[^\\/?#\\s]+$/i.test(safe)) return DEFAULT_HUB_ORIGIN;
    return safe;
  }

  function sanitizeTheme(raw) {
    var s = cleanStr(raw).toLowerCase();
    return s === 'dark' || s === 'light' ? s : '';
  }

  function sanitizeFrom(raw) {
    var s = cleanStr(raw);
    return /^[a-z0-9][a-z0-9_-]{0,31}$/i.test(s) ? s : '';
  }

  function safeDecode(s) {
    try {
      return decodeURIComponent(String(s).replace(/\\+/g, ' '));
    } catch (e) {
      return String(s);
    }
  }

  function parseQuery(search) {
    var out = {};
    var str = String(search || '');
    if (str.charAt(0) === '?') str = str.slice(1);
    if (!str) return out;
    var parts = str.split('&');
    for (var i = 0; i < parts.length; i++) {
      if (!parts[i]) continue;
      var eq = parts[i].indexOf('=');
      var k = eq === -1 ? safeDecode(parts[i]) : safeDecode(parts[i].slice(0, eq));
      var v = eq === -1 ? '' : safeDecode(parts[i].slice(eq + 1));
      if (k) out[k] = v;
    }
    return out;
  }

  function readStorage(key) {
    try {
      return window.sessionStorage ? window.sessionStorage.getItem(key) : null;
    } catch (e) {
      return null;
    }
  }

  function writeStorage(key, val) {
    try {
      if (window.sessionStorage) window.sessionStorage.setItem(key, val);
    } catch (e) {}
  }

  function removeStorage(key) {
    try {
      if (window.sessionStorage) window.sessionStorage.removeItem(key);
    } catch (e) {}
  }

  function findApp(id) {
    for (var i = 0; i < ALL_APPS.length; i++) {
      if (ALL_APPS[i].id === id) return ALL_APPS[i];
    }
    return null;
  }

  function serializeParams(params) {
    var out = [];
    for (var i = 0; i < params.length; i++) {
      out.push(encodeURIComponent(params[i][0]) + '=' + encodeURIComponent(params[i][1]));
    }
    return out.join('&');
  }

  var scriptEl = document.currentScript || null;
  var existingNav = document.querySelector ? document.querySelector('[data-ss-toolbox-ribbon]') : null;

  var appId = cleanStr(
    (scriptEl && scriptEl.getAttribute && scriptEl.getAttribute('data-ss-app')) ||
    (existingNav && existingNav.getAttribute && existingNav.getAttribute('data-ss-app')) ||
    DEFAULT_APP_ID
  );
  var conditional = cleanStr(
    (scriptEl && scriptEl.getAttribute && scriptEl.getAttribute('data-ss-conditional')) ||
    (existingNav && existingNav.getAttribute && existingNav.getAttribute('data-ss-conditional')) ||
    DEFAULT_CONDITIONAL
  ) === 'hub-or-auth' ? 'hub-or-auth' : 'always';
  var hubOrigin = sanitizeOrigin(
    (scriptEl && scriptEl.getAttribute && scriptEl.getAttribute('data-ss-hub-origin')) ||
    (existingNav && existingNav.getAttribute && existingNav.getAttribute('data-ss-hub-origin')) ||
    DEFAULT_HUB_ORIGIN
  );

  var query = parseQuery(window.location ? window.location.search : '');
  var storedCtx = {};
  var rawStoredCtx = readStorage(CTX_KEY);
  if (rawStoredCtx) {
    try {
      var parsed = JSON.parse(rawStoredCtx);
      if (parsed && typeof parsed === 'object') storedCtx = parsed;
    } catch (e) {}
  }

  var urlTheme = sanitizeTheme(query.theme);
  var storedTheme = sanitizeTheme(readStorage(THEME_KEY));
  var urlFrom = sanitizeFrom(query.from);

  var urlCtx = {
    id: cleanStr(query.event || query.eventId || query.e),
    title: cleanStr(query.title || query.prefill_title),
    date: cleanStr(query.date || query.prefill_date),
    venue: cleanStr(query.venue || query.prefill_venue),
    eventUrl: cleanStr(query.eventUrl || query.prefill_url),
    from: urlFrom
  };

  var hasUrlEvent = !!(urlCtx.id || urlCtx.title || urlCtx.date || urlCtx.venue || urlCtx.eventUrl);
  var hasStoredEvent = !!(cleanStr(storedCtx.id) || cleanStr(storedCtx.title));
  var shouldMount = true;

  if (conditional === 'hub-or-auth') {
    var authed = false;
    try { authed = !!window.__ssAuthed; } catch (e) {}
    shouldMount = !!(
      urlCtx.id ||
      urlCtx.title ||
      urlFrom.toLowerCase() === 'hub' ||
      urlTheme ||
      hasStoredEvent ||
      authed
    );
  }

  if (!shouldMount) {
    if (existingNav && existingNav.parentNode) {
      existingNav.parentNode.removeChild(existingNav);
    }
    return;
  }

  var stateCtx = {
    id: urlCtx.id || cleanStr(storedCtx.id),
    title: urlCtx.title || cleanStr(storedCtx.title),
    date: urlCtx.date || cleanStr(storedCtx.date),
    venue: urlCtx.venue || cleanStr(storedCtx.venue),
    eventUrl: urlCtx.eventUrl || cleanStr(storedCtx.eventUrl),
    from: urlCtx.from || sanitizeFrom(storedCtx.from)
  };

  function persistCtx() {
    if (stateCtx.id || stateCtx.title || stateCtx.date || stateCtx.venue || stateCtx.eventUrl || stateCtx.from) {
      writeStorage(CTX_KEY, JSON.stringify({
        id: stateCtx.id,
        title: stateCtx.title,
        date: stateCtx.date,
        venue: stateCtx.venue,
        eventUrl: stateCtx.eventUrl,
        from: stateCtx.from
      }));
    } else {
      removeStorage(CTX_KEY);
    }
  }

  if (hasUrlEvent || urlFrom) persistCtx();
  if (urlTheme) writeStorage(THEME_KEY, urlTheme);

  function resolveInitialTheme() {
    if (urlTheme) return urlTheme;
    if (storedTheme) return storedTheme;
    var root = document.documentElement;
    if (root) {
      var dsTheme = sanitizeTheme(
        (root.dataset && root.dataset.ssTheme) ||
        (root.getAttribute && root.getAttribute('data-ss-theme'))
      );
      if (dsTheme) return dsTheme;
    }
    try {
      if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
        return 'dark';
      }
    } catch (e) {}
    return 'light';
  }

  var currentTheme = resolveInitialTheme();

  function applyThemeToDocument(theme) {
    var root = document.documentElement;
    if (!root) return;
    if (root.dataset) root.dataset.ssTheme = theme;
    if (root.setAttribute) root.setAttribute('data-ss-theme', theme);
    if (root.style) root.style.colorScheme = theme;

    if (root.getAttribute && root.setAttribute && root.removeAttribute) {
      if (theme === 'dark') {
        if (root.getAttribute('data-ground') === 'paper') {
          root.setAttribute('data-ss-default-ground', 'paper');
          root.removeAttribute('data-ground');
        }
      } else {
        if (root.getAttribute('data-ss-default-ground') === 'paper') {
          root.setAttribute('data-ground', 'paper');
        }
      }
    }
  }

  applyThemeToDocument(currentTheme);

  function buildHubHref(ctx) {
    var base = hubOrigin + '/console';
    var c = ctx || stateCtx;
    var params = [];
    var id = cleanStr(c && c.id);
    var t = sanitizeTheme((c && c.theme) || currentTheme);
    if (id) params.push(['event', id]);
    if (t) params.push(['theme', t]);
    if (!params.length) return sanitizeHref(base) || base;
    var full = base + '?' + serializeParams(params);
    return sanitizeHref(full) || base;
  }

  function buildHref(toolId, ctx) {
    var c = ctx || stateCtx;
    if (toolId === 'hub' || toolId === 'console') return buildHubHref(c);
    var app = findApp(toolId);
    if (!app) return buildHubHref(c);
    var rawBase = app.internalPath ? hubOrigin + app.baseUrl : app.baseUrl;
    var base = sanitizeHref(rawBase) || app.baseUrl;

    var id = cleanStr(c && c.id);
    var title = cleanStr(c && c.title);
    var date = cleanStr(c && c.date);
    var venue = cleanStr(c && c.venue);
    var rawEventUrl = cleanStr(c && c.eventUrl);
    var t = sanitizeTheme((c && c.theme) || currentTheme);
    var from = sanitizeFrom(c && c.from);

    var params = [];
    if (app.id === 'social-engine') {
      if (id) params.push(['event', id]);
      if (title) params.push(['prefill_title', title]);
      if (date) params.push(['prefill_date', date]);
      if (venue) params.push(['prefill_venue', venue]);
      if (rawEventUrl) {
        var safeEvUrl = sanitizeHref(rawEventUrl);
        if (safeEvUrl) params.push(['prefill_url', safeEvUrl]);
      } else if (id) {
        params.push(['prefill_url', hubOrigin + '/n/' + encodeURIComponent(id)]);
      }
    } else if (FULL_IDS[app.id]) {
      if (id) params.push(['event', id]);
      if (app.id === 'settlement' && id) params.push(['eventId', id]);
      if (title) params.push(['title', title]);
      if (date) params.push(['date', date]);
      if (venue) params.push(['venue', venue]);
    } else if (MINIMAL_IDS[app.id]) {
      if (id) params.push(['event', id]);
      if (title) params.push(['title', title]);
    }

    if (t) params.push(['theme', t]);
    if (from) params.push(['from', from]);

    if (!params.length) return base;
    var sep = base.indexOf('?') === -1 ? '?' : '&';
    return sanitizeHref(base + sep + serializeParams(params)) || base;
  }

  function injectCss() {
    if (document.getElementById && document.getElementById(STYLE_ID)) return;
    var head = document.head || (document.getElementsByTagName && document.getElementsByTagName('head')[0]);
    if (!head) return;
    var style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = RIBBON_CSS;
    head.appendChild(style);
  }

  function normalizeAccount(raw) {
    if (!raw || typeof raw !== 'object') return null;
    var tier = cleanStr(raw.tier).toLowerCase();
    var enabledApps = null;
    if (Array.isArray(raw.enabledApps)) {
      enabledApps = [];
      for (var i = 0; i < raw.enabledApps.length; i++) {
        var entry = cleanStr(raw.enabledApps[i]);
        if (entry) enabledApps.push(entry);
      }
    }
    var features = null;
    if (raw.features && typeof raw.features === 'object' && !Array.isArray(raw.features)) {
      features = {};
      var keys = Object.keys(raw.features);
      for (var k = 0; k < keys.length; k++) {
        var key = cleanStr(keys[k]);
        if (key) features[key] = raw.features[keys[k]] !== false;
      }
    }
    var syncConnected = typeof raw.syncConnected === 'boolean' ? raw.syncConnected : null;
    var isHouseOperator = raw.isHouseOperator === true;
    return {
      tier: tier,
      enabledApps: enabledApps,
      features: features,
      syncConnected: syncConnected,
      isHouseOperator: isHouseOperator
    };
  }

  function cloneAccount(acct) {
    if (!acct) return null;
    var featuresCopy = null;
    if (acct.features) {
      featuresCopy = {};
      var keys = Object.keys(acct.features);
      for (var k = 0; k < keys.length; k++) {
        featuresCopy[keys[k]] = acct.features[keys[k]];
      }
    }
    return {
      tier: acct.tier,
      enabledApps: acct.enabledApps ? acct.enabledApps.slice() : null,
      features: featuresCopy,
      syncConnected: acct.syncConnected,
      isHouseOperator: acct.isHouseOperator
    };
  }

  var currentAccount = null;
  var rawStoredAcct = readStorage(ACCT_KEY);
  if (rawStoredAcct) {
    try {
      currentAccount = normalizeAccount(JSON.parse(rawStoredAcct));
    } catch (e) {}
  }

  var currentDataMode = null;

  function isHouseAccount(acct) {
    if (!acct) return false;
    if (acct.tier === 'house' || acct.isHouseOperator === true) return true;
    if (Array.isArray(acct.enabledApps) && acct.enabledApps.indexOf('*') !== -1) return true;
    return false;
  }

  function isHubVisible() {
    if (!currentAccount) return true;
    return currentAccount.syncConnected !== false;
  }

  function isSyncPillVisible() {
    return isHouseAccount(currentAccount) && isHubVisible();
  }

  function isToolVisible(app) {
    if (!app) return false;
    if (!currentAccount) return true;
    if (isHouseAccount(currentAccount)) return true;
    if (app.id === appId) return true;
    if (Array.isArray(currentAccount.enabledApps)) {
      return currentAccount.enabledApps.indexOf(app.id) !== -1;
    }
    if (currentAccount.features) {
      if (app.feature && Object.prototype.hasOwnProperty.call(currentAccount.features, app.feature)) {
        return currentAccount.features[app.feature] !== false;
      }
      return true;
    }
    return true;
  }

  function getVisiblePhaseApps(phase) {
    var out = [];
    if (!phase || !phase.apps) return out;
    for (var i = 0; i < phase.apps.length; i++) {
      if (isToolVisible(phase.apps[i])) out.push(phase.apps[i]);
    }
    return out;
  }

  function clearEl(el) {
    while (el.firstChild) el.removeChild(el.firstChild);
  }

  var navEl = null;
  var popEl = null;
  var openPhaseId = null;
  var openTriggerBtn = null;
  var paletteEl = null;
  var paletteInput = null;
  var paletteList = null;
  var paletteSelectedIdx = 0;
  var paletteMatches = [];

  function closePopover() {
    if (popEl && popEl.parentNode) popEl.parentNode.removeChild(popEl);
    popEl = null;
    if (openTriggerBtn) openTriggerBtn.setAttribute('aria-expanded', 'false');
    openTriggerBtn = null;
    openPhaseId = null;
  }

  function openPopover(phase, triggerBtn) {
    if (openPhaseId === phase.id) {
      closePopover();
      return;
    }
    closePopover();
    openPhaseId = phase.id;
    openTriggerBtn = triggerBtn;
    triggerBtn.setAttribute('aria-expanded', 'true');

    var pop = document.createElement('div');
    pop.className = 'ss-tb-pop';
    pop.setAttribute('role', 'menu');
    pop.setAttribute('aria-label', phase.label);

    var head = document.createElement('div');
    head.className = 'ss-tb-pop-head';
    head.textContent = phase.label;
    pop.appendChild(head);

    var visibleApps = getVisiblePhaseApps(phase);
    for (var i = 0; i < visibleApps.length; i++) {
      var app = visibleApps[i];
      var isAct = app.id === appId;
      var a = document.createElement('a');
      a.className = isAct ? 'ss-tb-pop-item is-active' : 'ss-tb-pop-item';
      a.setAttribute('href', buildHref(app.id));
      a.setAttribute('target', '_self');
      a.setAttribute('role', 'menuitem');
      a.setAttribute('data-ss-tb-tool', app.id);
      if (isAct) a.setAttribute('aria-current', 'page');

      var row = document.createElement('div');
      row.className = 'ss-tb-pop-row';
      var dot = document.createElement('span');
      dot.className = 'ss-tb-pop-dot';
      dot.setAttribute('aria-hidden', 'true');
      var lbl = document.createElement('span');
      lbl.className = 'ss-tb-pop-label';
      lbl.textContent = app.label;
      row.appendChild(dot);
      row.appendChild(lbl);
      a.appendChild(row);

      if (app.shortNote) {
        var note = document.createElement('div');
        note.className = 'ss-tb-pop-note';
        note.textContent = app.shortNote;
        a.appendChild(note);
      }

      a.addEventListener('click', function () {
        closePopover();
      });

      pop.appendChild(a);
    }

    if (currentAccount && !isHouseAccount(currentAccount)) {
      var manageHref = sanitizeHref(hubOrigin + '/console?view=settings') || 'https://setandsignal.com/console?view=settings';
      var manage = document.createElement('a');
      manage.className = 'ss-tb-pop-manage';
      manage.setAttribute('href', manageHref);
      manage.setAttribute('target', '_self');
      manage.setAttribute('role', 'menuitem');
      manage.setAttribute('data-ss-tb-manage', '');
      manage.textContent = '+ Manage apps';
      manage.addEventListener('click', function () {
        closePopover();
      });
      pop.appendChild(manage);
    }

    document.body.appendChild(pop);
    popEl = pop;

    if (triggerBtn.getBoundingClientRect) {
      var rect = triggerBtn.getBoundingClientRect();
      var vw = window.innerWidth || 1024;
      var left = Math.max(8, Math.min(rect.left, vw - 272));
      pop.style.top = (Math.round(rect.bottom) + 4) + 'px';
      pop.style.left = Math.round(left) + 'px';
    } else {
      pop.style.top = '44px';
      pop.style.left = '8px';
    }
  }

  function closePalette() {
    if (paletteEl && paletteEl.parentNode) paletteEl.parentNode.removeChild(paletteEl);
    paletteEl = null;
    paletteInput = null;
    paletteList = null;
    paletteMatches = [];
    paletteSelectedIdx = 0;
  }

  function getPaletteEntries() {
    var list = [];
    if (isHubVisible()) {
      list.push({ id: 'hub', label: 'Hub Console', shortNote: 'All events & overview', tag: 'HUB' });
    }
    for (var i = 0; i < PHASES.length; i++) {
      var ph = PHASES[i];
      var visible = getVisiblePhaseApps(ph);
      for (var j = 0; j < visible.length; j++) {
        var ap = visible[j];
        list.push({ id: ap.id, label: ap.label, shortNote: ap.shortNote, tag: ph.shortTag });
      }
    }
    return list;
  }

  function renderPaletteItems(filterText) {
    if (!paletteList) return;
    clearEl(paletteList);
    var q = cleanStr(filterText).toLowerCase();
    var all = getPaletteEntries();
    paletteMatches = [];

    for (var i = 0; i < all.length; i++) {
      var item = all[i];
      var hay = (item.label + ' ' + item.shortNote + ' ' + item.tag + ' ' + item.id).toLowerCase();
      if (!q || hay.indexOf(q) !== -1) paletteMatches.push(item);
    }

    if (paletteSelectedIdx >= paletteMatches.length) paletteSelectedIdx = 0;
    if (!paletteMatches.length) {
      var empty = document.createElement('div');
      empty.className = 'ss-tb-palette-empty';
      empty.textContent = 'No matching tools.';
      paletteList.appendChild(empty);
      return;
    }

    for (var k = 0; k < paletteMatches.length; k++) {
      var entry = paletteMatches[k];
      var isSel = k === paletteSelectedIdx;
      var isAct = entry.id === appId;
      var a = document.createElement('a');
      a.className = 'ss-tb-palette-item' + (isSel ? ' is-selected' : '') + (isAct ? ' is-active' : '');
      a.setAttribute('href', buildHref(entry.id));
      a.setAttribute('target', '_self');
      a.setAttribute('data-ss-tb-tool', entry.id);

      var main = document.createElement('div');
      main.className = 'ss-tb-palette-main';
      var name = document.createElement('span');
      name.className = 'ss-tb-palette-name';
      name.textContent = entry.label;
      var note = document.createElement('span');
      note.className = 'ss-tb-palette-note';
      note.textContent = entry.shortNote;
      main.appendChild(name);
      main.appendChild(note);

      var tag = document.createElement('span');
      tag.className = 'ss-tb-palette-tag';
      tag.textContent = entry.tag;

      a.appendChild(main);
      a.appendChild(tag);
      paletteList.appendChild(a);
    }
  }

  function openPalette() {
    closePopover();
    if (paletteEl) {
      if (paletteInput && paletteInput.focus) paletteInput.focus();
      return;
    }

    var overlay = document.createElement('div');
    overlay.className = 'ss-tb-palette';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'Switch Event Toolbox app');

    var card = document.createElement('div');
    card.className = 'ss-tb-palette-card';

    var inputWrap = document.createElement('div');
    inputWrap.className = 'ss-tb-palette-input-wrap';

    var input = document.createElement('input');
    input.className = 'ss-tb-palette-input';
    input.setAttribute('type', 'search');
    input.setAttribute('placeholder', 'Jump to any Event Toolbox app...');
    input.setAttribute('aria-label', 'Search Event Toolbox apps');

    inputWrap.appendChild(input);
    card.appendChild(inputWrap);

    var list = document.createElement('div');
    list.className = 'ss-tb-palette-list';
    card.appendChild(list);

    var foot = document.createElement('div');
    foot.className = 'ss-tb-palette-foot';
    var footLeft = document.createElement('span');
    footLeft.textContent = 'Enter to open · Esc to close';
    var footRight = document.createElement('span');
    footRight.textContent = currentTheme === 'dark' ? 'Dark' : 'Light';
    foot.appendChild(footLeft);
    foot.appendChild(footRight);
    card.appendChild(foot);

    overlay.appendChild(card);

    overlay.addEventListener('click', function (ev) {
      if (ev && ev.target === overlay) closePalette();
    });

    input.addEventListener('input', function () {
      paletteSelectedIdx = 0;
      renderPaletteItems(input.value);
    });

    input.addEventListener('keydown', function (ev) {
      if (!ev) return;
      if (ev.key === 'ArrowDown') {
        ev.preventDefault();
        if (paletteMatches.length) {
          paletteSelectedIdx = (paletteSelectedIdx + 1) % paletteMatches.length;
          renderPaletteItems(input.value);
        }
      } else if (ev.key === 'ArrowUp') {
        ev.preventDefault();
        if (paletteMatches.length) {
          paletteSelectedIdx = (paletteSelectedIdx - 1 + paletteMatches.length) % paletteMatches.length;
          renderPaletteItems(input.value);
        }
      } else if (ev.key === 'Enter' && paletteMatches.length) {
        ev.preventDefault();
        var chosen = paletteMatches[paletteSelectedIdx] || paletteMatches[0];
        if (chosen && window.location) {
          window.location.href = buildHref(chosen.id);
        }
        closePalette();
      } else if (ev.key === 'Escape' || ev.key === 'Esc') {
        ev.preventDefault();
        closePalette();
      }
    });

    document.body.appendChild(overlay);
    paletteEl = overlay;
    paletteInput = input;
    paletteList = list;
    paletteSelectedIdx = 0;
    renderPaletteItems('');
    if (input.focus) input.focus();
  }

  function refreshLinks() {
    if (!navEl || !navEl.querySelectorAll) return;
    var hubLinks = navEl.querySelectorAll('[data-ss-tb-hub]');
    for (var h = 0; h < hubLinks.length; h++) {
      hubLinks[h].setAttribute('href', buildHubHref());
    }
    var toolLinks = navEl.querySelectorAll('[data-ss-tb-tool]');
    for (var i = 0; i < toolLinks.length; i++) {
      var tid = toolLinks[i].getAttribute('data-ss-tb-tool');
      if (tid) toolLinks[i].setAttribute('href', buildHref(tid));
    }
    if (popEl && popEl.querySelectorAll) {
      var popLinks = popEl.querySelectorAll('[data-ss-tb-tool]');
      for (var p = 0; p < popLinks.length; p++) {
        var ptid = popLinks[p].getAttribute('data-ss-tb-tool');
        if (ptid) popLinks[p].setAttribute('href', buildHref(ptid));
      }
    }
    if (paletteList && paletteInput) {
      renderPaletteItems(paletteInput.value);
    }
  }

  function renderRibbon() {
    if (!document.body) return;
    injectCss();
    closePopover();

    if (!navEl) {
      navEl = (document.querySelector && document.querySelector('[data-ss-toolbox-ribbon]')) || null;
      if (!navEl) {
        navEl = document.createElement('nav');
        navEl.id = 'ss-toolbox-ribbon';
        navEl.setAttribute('data-ss-toolbox-ribbon', '');
        navEl.setAttribute('data-ss-app', appId);
        navEl.setAttribute('data-ss-conditional', conditional);
        if (document.body.insertBefore && document.body.firstChild) {
          document.body.insertBefore(navEl, document.body.firstChild);
        } else {
          document.body.appendChild(navEl);
        }
      }
    }

    navEl.className = 'ss-tb-bar';
    navEl.removeAttribute('hidden');
    navEl.setAttribute('aria-label', 'Event Toolbox navigation');
    clearEl(navEl);

    var currentApp = findApp(appId);
    var activePhaseId = currentApp ? currentApp.phase : null;

    var left = document.createElement('div');
    left.className = 'ss-tb-left';

    var brand = document.createElement('span');
    brand.className = 'ss-tb-brand';
    brand.setAttribute('aria-hidden', 'true');
    brand.textContent = '[S&S]';
    left.appendChild(brand);

    if (isHubVisible()) {
      var hubLink = document.createElement('a');
      hubLink.className = 'ss-tb-hub';
      hubLink.setAttribute('href', buildHubHref());
      hubLink.setAttribute('target', '_self');
      hubLink.setAttribute('data-ss-tb-hub', '');
      hubLink.textContent = '\\u2190 Hub';
      left.appendChild(hubLink);
    }

    if (isSyncPillVisible()) {
      var syncPill = document.createElement('span');
      syncPill.className = 'ss-tb-sync';
      syncPill.setAttribute('data-ss-tb-sync', '');
      syncPill.textContent = '\\u25cf Hub Sync';
      left.appendChild(syncPill);
    }

    var evTitle = stateCtx.title || stateCtx.id;
    if (evTitle) {
      var pill = document.createElement('span');
      pill.className = 'ss-tb-ev';

      var evLink = document.createElement('a');
      evLink.className = 'ss-tb-ev-link';
      evLink.setAttribute('href', buildHubHref());
      evLink.setAttribute('target', '_self');
      evLink.setAttribute('data-ss-tb-hub', '');

      var evDot = document.createElement('span');
      evDot.className = 'ss-tb-ev-dot';
      evDot.setAttribute('aria-hidden', 'true');

      var evText = document.createElement('span');
      evText.className = 'ss-tb-ev-text';
      evText.textContent = stateCtx.date ? evTitle + ' \\u00b7 ' + stateCtx.date : evTitle;

      evLink.appendChild(evDot);
      evLink.appendChild(evText);

      var clearBtn = document.createElement('button');
      clearBtn.className = 'ss-tb-ev-clear';
      clearBtn.setAttribute('type', 'button');
      clearBtn.setAttribute('aria-label', 'Clear active event context');
      clearBtn.textContent = '\\u00d7';
      clearBtn.addEventListener('click', function () {
        clearContext();
      });

      pill.appendChild(evLink);
      pill.appendChild(clearBtn);
      left.appendChild(pill);
    }

    var center = document.createElement('div');
    center.className = 'ss-tb-center';

    var activePhaseObj = null;
    for (var i = 0; i < PHASES.length; i++) {
      (function (phase) {
        var visibleInPhase = getVisiblePhaseApps(phase);
        if (!visibleInPhase.length) return;
        var isAct = activePhaseId === phase.id;
        if (isAct) activePhaseObj = phase;
        var btn = document.createElement('button');
        btn.className = isAct ? 'ss-tb-phase is-active' : 'ss-tb-phase';
        btn.setAttribute('type', 'button');
        btn.setAttribute('aria-haspopup', 'menu');
        btn.setAttribute('aria-expanded', 'false');
        btn.setAttribute('data-ss-tb-phase', phase.id);
        btn.textContent = (SHORT_LABELS[phase.id] || phase.label) + ' \\u25be';
        btn.addEventListener('click', function (ev) {
          if (ev && ev.stopPropagation) ev.stopPropagation();
          openPopover(phase, btn);
        });
        center.appendChild(btn);
      })(PHASES[i]);
    }

    if (activePhaseObj) {
      var activeVisible = getVisiblePhaseApps(activePhaseObj);
      if (activeVisible.length > 1) {
        var inline = document.createElement('div');
        inline.className = 'ss-tb-inline';
        var shown = 0;
        for (var s = 0; s < activeVisible.length && shown < 3; s++) {
          var sib = activeVisible[s];
          if (sib.id === appId) continue;
          var slink = document.createElement('a');
          slink.className = 'ss-tb-inline-link';
          slink.setAttribute('href', buildHref(sib.id));
          slink.setAttribute('target', '_self');
          slink.setAttribute('data-ss-tb-tool', sib.id);
          slink.textContent = sib.label;
          inline.appendChild(slink);
          shown++;
        }
        if (shown > 0) center.appendChild(inline);
      }
    }

    var right = document.createElement('div');
    right.className = 'ss-tb-right';

    if (currentDataMode && MODE_DEFAULTS[currentDataMode.mode]) {
      var def = MODE_DEFAULTS[currentDataMode.mode];
      var modePill = document.createElement('span');
      modePill.className = 'ss-tb-mode ss-tb-mode--' + currentDataMode.mode;
      modePill.setAttribute('role', 'status');
      modePill.setAttribute('data-ss-tb-mode', currentDataMode.mode);
      modePill.textContent = def.symbol + ' ' + currentDataMode.label;
      right.appendChild(modePill);
    }

    var kbdBtn = document.createElement('button');
    kbdBtn.className = 'ss-tb-kbd';
    kbdBtn.setAttribute('type', 'button');
    kbdBtn.setAttribute('aria-label', 'Open Event Toolbox command palette');
    kbdBtn.textContent = '\\u2318K';
    kbdBtn.addEventListener('click', function () {
      openPalette();
    });
    right.appendChild(kbdBtn);

    var themeBtn = document.createElement('button');
    themeBtn.className = 'ss-tb-theme';
    themeBtn.setAttribute('type', 'button');
    themeBtn.setAttribute('aria-label', currentTheme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
    themeBtn.setAttribute('title', currentTheme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
    themeBtn.textContent = currentTheme === 'dark' ? '\\u2600' : '\\u263e';
    themeBtn.addEventListener('click', function () {
      setTheme(currentTheme === 'dark' ? 'light' : 'dark');
    });
    right.appendChild(themeBtn);

    navEl.appendChild(left);
    navEl.appendChild(center);
    navEl.appendChild(right);
  }

  function isEditableTarget(target) {
    var cur = target;
    while (cur && cur !== document) {
      var tag = cur.tagName ? String(cur.tagName).toUpperCase() : '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
      if (cur.isContentEditable) return true;
      if (cur.getAttribute) {
        var ce = cur.getAttribute('contenteditable');
        if (ce === '' || ce === 'true') return true;
      }
      cur = cur.parentNode;
    }
    return false;
  }

  function getContext() {
    return {
      id: stateCtx.id,
      title: stateCtx.title,
      date: stateCtx.date,
      venue: stateCtx.venue,
      eventUrl: stateCtx.eventUrl,
      from: stateCtx.from,
      theme: currentTheme
    };
  }

  function setContext(next) {
    if (!next || typeof next !== 'object') return getContext();
    if ('id' in next) stateCtx.id = cleanStr(next.id);
    if ('title' in next) stateCtx.title = cleanStr(next.title);
    if ('date' in next) stateCtx.date = cleanStr(next.date);
    if ('venue' in next) stateCtx.venue = cleanStr(next.venue);
    if ('eventUrl' in next) stateCtx.eventUrl = cleanStr(next.eventUrl);
    if ('from' in next) stateCtx.from = sanitizeFrom(next.from);
    if ('theme' in next) {
      var nt = sanitizeTheme(next.theme);
      if (nt) setTheme(nt);
    }
    persistCtx();
    renderRibbon();
    return getContext();
  }

  function clearContext() {
    stateCtx.id = '';
    stateCtx.title = '';
    stateCtx.date = '';
    stateCtx.venue = '';
    stateCtx.eventUrl = '';
    stateCtx.from = '';
    removeStorage(CTX_KEY);
    renderRibbon();
    return getContext();
  }

  function getAccount() {
    return cloneAccount(currentAccount);
  }

  function setAccount(acct) {
    if (acct === null || acct === undefined) {
      return clearAccount();
    }
    var normalized = normalizeAccount(acct);
    if (!normalized) return getAccount();
    currentAccount = normalized;
    writeStorage(ACCT_KEY, JSON.stringify(normalized));
    renderRibbon();
    if (paletteList && paletteInput) {
      renderPaletteItems(paletteInput.value);
    }
    return getAccount();
  }

  function clearAccount() {
    currentAccount = null;
    removeStorage(ACCT_KEY);
    renderRibbon();
    if (paletteList && paletteInput) {
      renderPaletteItems(paletteInput.value);
    }
    return null;
  }

  function getDataMode() {
    if (!currentDataMode) return null;
    return { mode: currentDataMode.mode, label: currentDataMode.label };
  }

  function setDataMode(mode, label) {
    if (mode === null || mode === undefined || mode === '') {
      currentDataMode = null;
      renderRibbon();
      return null;
    }
    var cleanMode = cleanStr(mode).toLowerCase();
    if (!MODE_DEFAULTS[cleanMode]) return getDataMode();
    var cleanLabel = cleanStr(label) || MODE_DEFAULTS[cleanMode].label;
    currentDataMode = { mode: cleanMode, label: cleanLabel };
    renderRibbon();
    return getDataMode();
  }

  function setTheme(nextTheme) {
    var clean = sanitizeTheme(nextTheme);
    if (!clean) return currentTheme;
    currentTheme = clean;
    writeStorage(THEME_KEY, currentTheme);
    applyThemeToDocument(currentTheme);
    if (navEl && navEl.querySelector) {
      var tb = navEl.querySelector('.ss-tb-theme');
      if (tb) {
        tb.setAttribute('aria-label', currentTheme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
        tb.setAttribute('title', currentTheme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
        tb.textContent = currentTheme === 'dark' ? '\\u2600' : '\\u263e';
      }
    }
    refreshLinks();
    try {
      if (typeof CustomEvent === 'function' && window.dispatchEvent) {
        window.dispatchEvent(new CustomEvent('ss-toolbox-theme', { detail: { theme: currentTheme } }));
      }
    } catch (e) {}
    return currentTheme;
  }

  function bindGlobalListeners() {
    if (!document.addEventListener) return;
    document.addEventListener('click', function (ev) {
      var t = ev && ev.target;
      if (popEl) {
        var insidePop = false;
        var insideTrig = false;
        var cur = t;
        while (cur) {
          if (cur === popEl) { insidePop = true; break; }
          if (cur === openTriggerBtn) { insideTrig = true; break; }
          cur = cur.parentNode;
        }
        if (!insidePop && !insideTrig) closePopover();
      }
    });

    document.addEventListener('keydown', function (ev) {
      if (!ev) return;
      var k = ev.key;
      if ((ev.metaKey || ev.ctrlKey) && (k === 'k' || k === 'K')) {
        if (isEditableTarget(ev.target)) return;
        if (ev.preventDefault) ev.preventDefault();
        openPalette();
        return;
      }
      if (k === 'Escape' || k === 'Esc') {
        if (paletteEl) {
          closePalette();
        } else if (popEl) {
          closePopover();
        }
      }
    });
  }

  function boot() {
    renderRibbon();
    bindGlobalListeners();
  }

  window.SSToolboxRibbon = {
    getContext: getContext,
    setContext: setContext,
    clearContext: clearContext,
    getAccount: getAccount,
    setAccount: setAccount,
    clearAccount: clearAccount,
    getDataMode: getDataMode,
    setDataMode: setDataMode,
    buildHref: buildHref,
    openPalette: openPalette,
    setTheme: setTheme,
    refresh: renderRibbon
  };

  if (document.body && document.readyState !== 'loading') {
    boot();
  } else if (document.addEventListener) {
    document.addEventListener('DOMContentLoaded', boot);
  }
})();`
}
