/**
 * ui/craft.ts — Canonical 10-year-craft UI helper primitives (MIT).
 * Zero runtime dependencies, ES2020-safe, no DOM globals, strict XSS escaping.
 * Complements `ui/resilience.ts` and `docs/DESIGN_SYSTEM.md`.
 */

export type ToastTone = 'info' | 'success' | 'warn' | 'error'

export interface ToastPayload {
  id: string
  message: string
  tone: ToastTone
  durationMs: number
  undoLabel: string | null
}

export interface EmptyStateOptions {
  title: string
  description: string
  icon?: string
  ctaLabel?: string
  ctaHref?: string
  ctaAriaLabel?: string
  secondaryLabel?: string
  secondaryHref?: string
}

export interface AccessibleDialogOptions {
  id: string
  title: string
  bodyHtml: string
  closeLabel?: string
  open?: boolean
  closedBy?: 'any' | 'closerequest' | 'none'
}

export interface SuiteActionItem {
  label: string
  href: string
  icon?: string
  badge?: string | number
  active?: boolean
  external?: boolean
  ariaLabel?: string
}

export interface SuiteActionBarOptions {
  id?: string
  ariaLabel?: string
  contextLabel?: string
  contextValue?: string
  slug?: string
  className?: string
}

export type ToolboxPhaseId = 'plan' | 'sell' | 'show' | 'close'

export interface ToolboxEventContext {
  id?: string | number | null
  title?: string | null
  date?: string | null
  venue?: string | null
  eventUrl?: string | null
  theme?: 'dark' | 'light' | null
  from?: string | null
}

export interface ToolboxAppEntry {
  id: string
  label: string
  phase: ToolboxPhaseId
  baseUrl: string
  shortNote: string
  feature?: string
  internalPath?: boolean
}

export interface ToolboxPhase {
  id: ToolboxPhaseId
  label: string
  shortTag: string
  order: number
  apps: ToolboxAppEntry[]
}

export const TOOLBOX_PHASES: readonly ToolboxPhase[] = [
  {
    id: 'plan',
    label: '1 · Plan & Book',
    shortTag: 'PLAN',
    order: 1,
    apps: [
      { id: 'advance', label: 'Book & Advance', phase: 'plan', baseUrl: '/advance', shortNote: 'Holds & deal memos', feature: 'advance', internalPath: true },
      { id: 'talent-roster', label: 'Talent Roster', phase: 'plan', baseUrl: '/console', shortNote: 'Artists & availability', feature: 'console', internalPath: true },
      { id: 'venues', label: 'Venues', phase: 'plan', baseUrl: '/console', shortNote: 'Rooms & specs', feature: 'console', internalPath: true },
      { id: 'layout', label: 'Layout', phase: 'plan', baseUrl: 'https://layout.setandsignal.com', shortNote: 'Floorplan & seating', feature: 'stage' },
    ],
  },
  {
    id: 'sell',
    label: '2 · Sell & Promote',
    shortTag: 'SELL',
    order: 2,
    apps: [
      { id: 'opentix', label: 'OpenTix', phase: 'sell', baseUrl: 'https://tickets.setandsignal.com/admin', shortNote: 'Tickets & tiers', feature: 'ticketing' },
      { id: 'openstudio', label: 'OpenStudio', phase: 'sell', baseUrl: 'https://studio.setandsignal.com', shortNote: 'Posters & graphics', feature: 'studio' },
      { id: 'social-engine', label: 'Social Engine', phase: 'sell', baseUrl: 'https://social.setandsignal.com/console', shortNote: 'Scheduled posts & reels', feature: 'social' },
      { id: 'qr-studio', label: 'QR Studio', phase: 'sell', baseUrl: 'https://qr.setandsignal.com', shortNote: 'Branded QR links', feature: 'qr' },
      { id: 'sponsors', label: 'Sponsors', phase: 'sell', baseUrl: '/sponsors', shortNote: 'Sponsor deck & fulfillments', feature: 'sponsors', internalPath: true },
      { id: 'partners', label: 'Partners', phase: 'sell', baseUrl: 'https://partners.setandsignal.com', shortNote: 'Promoter & venue portal', feature: 'partners' },
      { id: 'stateman', label: 'Stateman', phase: 'sell', baseUrl: 'https://stateman.setandsignal.com', shortNote: 'Brand sites & static CMS', feature: 'sites' },
      { id: 'indie-webring', label: 'Indie Webring', phase: 'sell', baseUrl: 'https://webring.teter.rocks', shortNote: 'Reciprocal catalog graph', feature: 'webring' },
    ],
  },
  {
    id: 'show',
    label: '3 · Run the Show',
    shortTag: 'SHOW',
    order: 3,
    apps: [
      { id: 'door', label: 'Unified Door', phase: 'show', baseUrl: 'https://tickets.setandsignal.com/door', shortNote: 'Scan & guest list', feature: 'ticketing' },
      { id: 'run-of-show', label: 'Run of Show', phase: 'show', baseUrl: 'https://runofshow.setandsignal.com', shortNote: 'Cues & timeline', feature: 'stage' },
      { id: 'toolbox', label: 'S&S Toolbox', phase: 'show', baseUrl: 'https://toolbox.setandsignal.com', shortNote: 'Live LAN utilities', feature: 'stage' },
      { id: 'dmx-god', label: 'DMX-God', phase: 'show', baseUrl: 'https://dmx.setandsignal.com', shortNote: 'Lighting control', feature: 'stage' },
      { id: 'song-appeal', label: 'Song Appeal', phase: 'show', baseUrl: 'https://songappeal.setandsignal.com', shortNote: 'Crowd music requests', feature: 'songappeal' },
      { id: 'box-office', label: 'Box Office', phase: 'show', baseUrl: 'https://boxoffice.setandsignal.com', shortNote: 'Walk-up & merch POS', feature: 'retail' },
      { id: 'photobooth', label: 'Together, Please', phase: 'show', baseUrl: 'https://togetherplease.setandsignal.com/console/', shortNote: 'Event photobooth', feature: 'booth' },
    ],
  },
  {
    id: 'close',
    label: '4 · Capture & Close',
    shortTag: 'CLOSE',
    order: 4,
    apps: [
      { id: 'settlement', label: 'Show Settlement', phase: 'close', baseUrl: 'https://tickets.setandsignal.com/settlement', shortNote: '1-page payout sheet', feature: 'ticketing' },
      { id: 'clips-desk', label: 'Clips & Desk', phase: 'close', baseUrl: '/desk', shortNote: 'Video cuts & desk', feature: 'clips', internalPath: true },
      { id: 'darkroom', label: 'Darkroom Vault', phase: 'close', baseUrl: 'https://darkroom.setandsignal.com', shortNote: 'Gallery & ZIP vault', feature: 'darkroom' },
    ],
  },
]

export const TOOLBOX_APPS: readonly ToolboxAppEntry[] = TOOLBOX_PHASES.flatMap((phase) => phase.apps)

export const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

function escapeHtml(value: string): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/** Allow only single-slash relative paths or http/https URLs (ES2020, no DOM globals). */
export function sanitizeCraftHref(raw: string | null | undefined): string | null {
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

/** Pure keyboard check for dismissing dialogs/menus with Escape. */
export function isEscapeKey(key: string | null | undefined): boolean {
  return key === 'Escape' || key === 'Esc'
}

/** Normalize a non-blocking toast payload with safe defaults. */
export function buildToastPayload(
  message: string,
  tone: ToastTone = 'info',
  options: { id?: string; durationMs?: number; undoLabel?: string | null } = {},
): ToastPayload {
  const cleanMessage = String(message || '').trim().slice(0, 280)
  const validTone: ToastTone =
    tone === 'success' || tone === 'warn' || tone === 'error' ? tone : 'info'
  const rawDuration = Number(options.durationMs)
  const durationMs =
    Number.isFinite(rawDuration) && rawDuration >= 1000
      ? Math.min(30000, Math.round(rawDuration))
      : validTone === 'error'
        ? 7000
        : 4000
  const undo = typeof options.undoLabel === 'string' && options.undoLabel.trim()
    ? options.undoLabel.trim().slice(0, 32)
    : null
  const id = typeof options.id === 'string' && options.id.trim()
    ? options.id.trim().slice(0, 64)
    : `toast-${cleanMessage.length}-${durationMs}`

  return {
    id,
    message: cleanMessage,
    tone: validTone,
    durationMs,
    undoLabel: undo,
  }
}

/**
 * Shared additive CSS embodying docs/DESIGN_SYSTEM.md:
 * - 4/8px spacing rhythm, 11px hard floor (12px preferred for captions/footers)
 * - tabular-nums utility for KPIs, pricing, clocks, and counters
 * - 44px touch targets & crisp :focus-visible rings
 * - horizontal scroll wrapper for responsive mobile tables
 * - accessible empty-state card & non-blocking toast region
 */
export const UI_CRAFT_CSS = `
:root {
  --ss-space-1: 4px;
  --ss-space-2: 8px;
  --ss-space-3: 12px;
  --ss-space-4: 16px;
  --ss-space-6: 24px;
  --ss-space-8: 32px;
  --ss-touch-min: 44px;
  --ss-font-floor: 11px;
  --ss-caption-min: 12px;
  --ss-focus-ring: 2px solid var(--ss-ui-focus, #2563eb);
  --ss-focus-offset: 2px;
}

.ss-tabular {
  font-variant-numeric: tabular-nums;
}

.ss-touch {
  min-height: var(--ss-touch-min);
  min-width: var(--ss-touch-min);
}

:where(a, button, input, select, textarea, summary, [tabindex]):focus-visible {
  outline: var(--ss-focus-ring);
  outline-offset: var(--ss-focus-offset);
}

.ss-table-wrap {
  width: 100%;
  overflow-x: auto;
  -webkit-overflow-scrolling: touch;
}

.ss-empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  gap: var(--ss-space-3);
  padding: var(--ss-space-8) var(--ss-space-6);
  border: 1px dashed var(--ss-ui-border, rgba(23, 21, 15, 0.2));
  border-radius: 12px;
  background: var(--ss-ui-surface, #ffffff);
  color: var(--ss-ui-ink, #17150f);
}

.ss-empty-state__icon {
  font-size: 1.75rem;
  line-height: 1;
}

.ss-empty-state__title {
  margin: 0;
  font-size: 1.125rem;
  font-weight: 700;
  line-height: 1.3;
}

.ss-empty-state__desc {
  margin: 0;
  max-width: 46ch;
  font-size: 0.9375rem;
  color: var(--ss-ui-muted, #57534a);
}

.ss-empty-state__actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: var(--ss-space-2);
  margin-top: var(--ss-space-2);
}

.ss-btn-primary-solid {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: var(--ss-touch-min);
  padding: 0 var(--ss-space-4);
  border-radius: 8px;
  border: 1px solid #c2410c;
  background-color: #c2410c;
  color: #ffffff;
  font-weight: 600;
  font-size: 0.9375rem;
  text-decoration: none;
  cursor: pointer;
}

.ss-btn-ghost {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: var(--ss-touch-min);
  padding: 0 var(--ss-space-4);
  border-radius: 8px;
  border: 1px solid var(--ss-ui-border, rgba(23, 21, 15, 0.2));
  background-color: transparent;
  color: var(--ss-ui-ink, #17150f);
  font-weight: 600;
  font-size: 0.9375rem;
  text-decoration: none;
  cursor: pointer;
}

.ss-toast-region {
  position: fixed;
  right: var(--ss-space-4);
  bottom: var(--ss-space-4);
  z-index: 900;
  display: flex;
  flex-direction: column;
  gap: var(--ss-space-2);
  max-width: min(420px, calc(100vw - 32px));
  pointer-events: none;
}

.ss-toast {
  pointer-events: auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--ss-space-3);
  padding: var(--ss-space-3) var(--ss-space-4);
  border-radius: 10px;
  background-color: #17150f;
  color: #f3f1ea;
  font-size: 0.875rem;
  border: 1px solid rgba(243, 241, 234, 0.2);
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.28);
}

.ss-dialog {
  width: min(560px, calc(100vw - 32px));
  border-radius: 12px;
  border: 1px solid var(--ss-ui-border, rgba(23, 21, 15, 0.2));
  background-color: var(--ss-ui-surface, #ffffff);
  color: var(--ss-ui-ink, #17150f);
  padding: var(--ss-space-6);
  opacity: 0;
  transform: translateY(6px) scale(0.985);
  transition:
    opacity 0.18s ease,
    transform 0.18s ease,
    overlay 0.18s,
    display 0.18s;
  transition-behavior: allow-discrete;
}

.ss-dialog:open,
.ss-dialog[open] {
  opacity: 1;
  transform: translateY(0) scale(1);
}

@starting-style {
  .ss-dialog:open,
  .ss-dialog[open] {
    opacity: 0;
    transform: translateY(6px) scale(0.985);
  }
}

dialog:modal {
  overscroll-behavior: contain;
}

dialog::backdrop {
  overflow: hidden;
  overscroll-behavior: contain;
}

.ss-dialog::backdrop {
  background: rgba(17, 17, 16, 0);
  transition:
    background-color 0.18s ease,
    overlay 0.18s,
    display 0.18s;
  transition-behavior: allow-discrete;
}

.ss-dialog:open::backdrop,
.ss-dialog[open]::backdrop {
  background: rgba(17, 17, 16, 0.54);
}

@starting-style {
  .ss-dialog:open::backdrop,
  .ss-dialog[open]::backdrop {
    background: rgba(17, 17, 16, 0);
  }
}

.ss-dialog__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--ss-space-3);
  margin-bottom: var(--ss-space-4);
}

.ss-confirm-dialog {
  width: min(440px, calc(100vw - 32px));
  border-radius: 14px;
  border: 1px solid var(--ss-ui-border, rgba(23, 21, 15, 0.2));
  background-color: var(--ss-ui-surface, #ffffff);
  color: var(--ss-ui-ink, #17150f);
  padding: var(--ss-space-6);
  box-shadow: 0 20px 48px rgba(0, 0, 0, 0.28);
}

.ss-confirm-dialog--danger {
  border-color: var(--ss-ui-danger-border, #dc2626);
}

.ss-confirm-dialog__title {
  margin: 0 0 var(--ss-space-2);
  font-size: 1.125rem;
  font-weight: 700;
  line-height: 1.3;
}

.ss-confirm-dialog__message {
  margin: 0 0 var(--ss-space-6);
  font-size: 0.9375rem;
  line-height: 1.5;
  color: var(--ss-ui-muted, #57534a);
}

.ss-confirm-dialog__actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: var(--ss-space-2);
}

.ss-confirm-dialog__btn {
  min-height: var(--ss-touch-min);
  min-width: var(--ss-touch-min);
  padding: 0 var(--ss-space-4);
  border-radius: 8px;
  font-size: 0.9375rem;
  font-weight: 600;
  cursor: pointer;
}

.ss-confirm-dialog__btn:focus-visible {
  outline: var(--ss-focus-ring);
  outline-offset: var(--ss-focus-offset);
}

.ss-confirm-dialog__btn--danger {
  border: 1px solid #b91c1c;
  background-color: #b91c1c;
  color: #ffffff;
}

.ss-confirm-dialog__btn--danger:hover {
  background-color: #991b1b;
  border-color: #991b1b;
}

.ss-shortcut-dialog {
  width: min(520px, calc(100vw - 32px));
  border-radius: 14px;
  border: 1px solid var(--ss-ui-border, rgba(23, 21, 15, 0.2));
  background-color: var(--ss-ui-surface, #ffffff);
  color: var(--ss-ui-ink, #17150f);
  padding: var(--ss-space-6);
  box-shadow: 0 20px 48px rgba(0, 0, 0, 0.28);
}

.ss-shortcut-dialog__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--ss-space-3);
  margin-bottom: var(--ss-space-4);
}

.ss-shortcut-dialog__title {
  margin: 0;
  font-size: 1.125rem;
  font-weight: 700;
  line-height: 1.3;
}

.ss-shortcut-dialog__close {
  min-height: var(--ss-touch-min);
  min-width: var(--ss-touch-min);
}

.ss-shortcut-dialog__list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--ss-space-2);
}

.ss-shortcut-dialog__item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--ss-space-3);
  padding: var(--ss-space-2) var(--ss-space-3);
  border-radius: 8px;
  background-color: var(--ss-ui-surface-alt, #f3f1ec);
  font-size: 0.875rem;
}

.ss-shortcut-dialog__desc {
  color: var(--ss-ui-ink, #17150f);
}

.ss-shortcut-dialog__kbd {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 28px;
  padding: 0 var(--ss-space-2);
  border-radius: 6px;
  border: 1px solid var(--ss-ui-border, rgba(23, 21, 15, 0.2));
  background-color: var(--ss-ui-surface, #ffffff);
  color: var(--ss-ui-ink, #17150f);
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: max(var(--ss-caption-min, 12px), 0.75rem);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.ss-suite-bar {
  display: flex;
  align-items: center;
  gap: var(--ss-space-3);
  width: 100%;
  min-height: var(--ss-touch-min);
  padding: var(--ss-space-1) var(--ss-space-3);
  border-radius: 10px;
  border: 1px solid var(--ss-ui-border, rgba(23, 21, 15, 0.16));
  background-color: var(--ss-ui-surface, #ffffff);
  color: var(--ss-ui-ink, #17150f);
  overflow-x: auto;
  -webkit-overflow-scrolling: touch;
  font-size: 0.875rem;
}

.ss-suite-bar__context {
  display: inline-flex;
  align-items: center;
  gap: var(--ss-space-2);
  flex-shrink: 0;
  padding-right: var(--ss-space-3);
  border-right: 1px solid var(--ss-ui-border, rgba(23, 21, 15, 0.16));
  white-space: nowrap;
}

.ss-suite-bar__context-label {
  font-size: max(var(--ss-caption-min, 12px), 0.75rem);
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--ss-ui-muted, #57534a);
}

.ss-suite-bar__context-value {
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: var(--ss-ui-ink, #17150f);
}

.ss-suite-bar__slug {
  display: inline-flex;
  align-items: center;
  padding: 2px var(--ss-space-2);
  border-radius: 999px;
  background-color: var(--ss-ui-surface-alt, #f3f1ec);
  color: var(--ss-ui-muted, #57534a);
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: max(var(--ss-caption-min, 12px), 0.75rem);
  font-variant-numeric: tabular-nums;
}

.ss-suite-bar__actions {
  display: inline-flex;
  align-items: center;
  gap: var(--ss-space-1);
  flex-wrap: nowrap;
  flex-shrink: 0;
}

.ss-suite-bar__item {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--ss-space-2);
  min-height: var(--ss-touch-min);
  min-width: var(--ss-touch-min);
  padding: 0 var(--ss-space-3);
  border-radius: 8px;
  border: 1px solid transparent;
  background-color: transparent;
  color: var(--ss-ui-ink, #17150f);
  font-weight: 600;
  text-decoration: none;
  white-space: nowrap;
  transition: background-color 0.15s ease, border-color 0.15s ease;
}

.ss-suite-bar__item:hover {
  background-color: var(--ss-ui-surface-alt, #f3f1ec);
}

.ss-suite-bar__item.is-active {
  background-color: var(--ss-ui-surface-alt, #f3f1ec);
  border-color: var(--ss-ui-border, rgba(23, 21, 15, 0.24));
}

.ss-suite-bar__item:focus-visible {
  outline: var(--ss-focus-ring);
  outline-offset: var(--ss-focus-offset);
}

.ss-suite-bar__icon {
  display: inline-flex;
  align-items: center;
  line-height: 1;
}

.ss-suite-bar__badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 20px;
  padding: 1px 6px;
  border-radius: 999px;
  background-color: var(--ss-ui-surface-alt, #f3f1ec);
  color: var(--ss-ui-ink, #17150f);
  font-size: max(var(--ss-caption-min, 12px), 0.75rem);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.ss-toolbox-crumb {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: nowrap;
  overflow-x: auto;
  scrollbar-width: none;
  font-size: 11px;
  white-space: nowrap;
  -webkit-overflow-scrolling: touch;
}

.ss-toolbox-crumb::-webkit-scrollbar {
  display: none;
}

.ss-toolbox-crumb__hub,
.ss-toolbox-crumb__link {
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;
  min-height: 28px;
  padding: 0 10px;
  border-radius: 999px;
  border: 1px solid var(--ss-ui-border, rgba(23, 21, 15, 0.16));
  background-color: var(--ss-ui-surface, #ffffff);
  color: var(--ss-ui-muted, #57534a);
  font-weight: 600;
  line-height: 1;
  text-decoration: none;
  transition: background-color 0.15s ease, color 0.15s ease, border-color 0.15s ease;
}

.ss-toolbox-crumb__hub {
  color: var(--ss-ui-ink, #17150f);
}

.ss-toolbox-crumb__hub:hover,
.ss-toolbox-crumb__link:hover {
  background-color: var(--ss-ui-surface-alt, #f3f1ec);
  color: var(--ss-ui-ink, #17150f);
  border-color: var(--ss-ui-border, rgba(23, 21, 15, 0.28));
}

.ss-toolbox-crumb__hub:focus-visible,
.ss-toolbox-crumb__link:focus-visible {
  outline: var(--ss-focus-ring);
  outline-offset: var(--ss-focus-offset);
}

@media (prefers-color-scheme: dark) {
  .ss-confirm-dialog,
  .ss-shortcut-dialog,
  .ss-suite-bar {
    background-color: var(--ss-ui-surface, #1b1a17);
    color: var(--ss-ui-ink, #f3f1ea);
    border-color: var(--ss-ui-border, rgba(243, 241, 234, 0.2));
  }

  .ss-confirm-dialog__message,
  .ss-suite-bar__context-label,
  .ss-suite-bar__slug {
    color: var(--ss-ui-muted, #b8b3a6);
  }

  .ss-shortcut-dialog__item,
  .ss-suite-bar__slug,
  .ss-suite-bar__item:hover,
  .ss-suite-bar__item.is-active,
  .ss-suite-bar__badge,
  .ss-toolbox-crumb__hub:hover,
  .ss-toolbox-crumb__link:hover {
    background-color: var(--ss-ui-surface-alt, #24221e);
  }

  .ss-toolbox-crumb__hub,
  .ss-toolbox-crumb__link {
    background-color: var(--ss-ui-surface, #1b1a17);
    color: var(--ss-ui-muted, #b8b3a6);
    border-color: var(--ss-ui-border, rgba(243, 241, 234, 0.2));
  }

  .ss-toolbox-crumb__hub,
  .ss-toolbox-crumb__hub:hover,
  .ss-toolbox-crumb__link:hover {
    color: var(--ss-ui-ink, #f3f1ea);
  }

  .ss-shortcut-dialog__kbd {
    background-color: var(--ss-ui-surface, #1b1a17);
    color: var(--ss-ui-ink, #f3f1ea);
    border-color: var(--ss-ui-border, rgba(243, 241, 234, 0.24));
  }
}

@media (prefers-reduced-motion: reduce) {
  .ss-toast,
  .ss-dialog,
  .ss-dialog::backdrop,
  .ss-confirm-dialog,
  .ss-confirm-dialog::backdrop,
  .ss-confirm-dialog__btn,
  .ss-shortcut-dialog,
  .ss-shortcut-dialog::backdrop,
  .ss-suite-bar__item,
  .ss-toolbox-crumb__hub,
  .ss-toolbox-crumb__link,
  .ss-btn-primary-solid,
  .ss-btn-ghost {
    transition: none;
    animation: none;
  }
}
`

/** Render an inviting, accessible empty-state card with at most one primary CTA. */
export function renderEmptyStateHtml(opts: EmptyStateOptions): string {
  const iconHtml = opts.icon
    ? `<div class="ss-empty-state__icon" aria-hidden="true">${escapeHtml(opts.icon)}</div>`
    : ''
  const primaryHref = sanitizeCraftHref(opts.ctaHref)
  const secondaryHref = sanitizeCraftHref(opts.secondaryHref)
  const actions: string[] = []
  if (opts.ctaLabel && primaryHref) {
    const aria = opts.ctaAriaLabel ? ` aria-label="${escapeHtml(opts.ctaAriaLabel)}"` : ''
    actions.push(
      `<a class="ss-btn-primary-solid" href="${escapeHtml(primaryHref)}"${aria}>${escapeHtml(opts.ctaLabel)}</a>`,
    )
  }
  if (opts.secondaryLabel && secondaryHref) {
    actions.push(
      `<a class="ss-btn-ghost" href="${escapeHtml(secondaryHref)}">${escapeHtml(opts.secondaryLabel)}</a>`,
    )
  }
  const actionsHtml = actions.length > 0
    ? `<div class="ss-empty-state__actions">${actions.join('')}</div>`
    : ''

  return `<section class="ss-empty-state" role="status" aria-live="polite">${iconHtml}<h2 class="ss-empty-state__title">${escapeHtml(opts.title)}</h2><p class="ss-empty-state__desc">${escapeHtml(opts.description)}</p>${actionsHtml}</section>`
}

/** Render an empty polite live region for non-blocking toast notifications. */
export function renderToastRegionHtml(id = 'ss-toast-region'): string {
  return `<div id="${escapeHtml(id)}" class="ss-toast-region" role="status" aria-live="polite" aria-atomic="false"></div>`
}

/** Render an accessible native dialog shell with light-dismiss closedby, labelled close button, and Escape hook. */
export function renderAccessibleDialogHtml(opts: AccessibleDialogOptions): string {
  const titleId = `${opts.id}-title`
  const closeLabel = opts.closeLabel || 'Close dialog'
  const openAttr = opts.open ? ' open' : ''
  const closedBy = opts.closedBy === 'closerequest' || opts.closedBy === 'none' ? opts.closedBy : 'any'
  return `<dialog id="${escapeHtml(opts.id)}" class="ss-dialog" closedby="${closedBy}" aria-labelledby="${escapeHtml(titleId)}"${openAttr}><div class="ss-dialog__header"><h2 id="${escapeHtml(titleId)}" class="ss-empty-state__title">${escapeHtml(opts.title)}</h2><button type="button" class="ss-btn-ghost ss-touch" data-ss-dialog-close aria-label="${escapeHtml(closeLabel)}">&times;</button></div><div class="ss-dialog__body">${opts.bodyHtml}</div></dialog>`
}

/** Render a compact horizontal suite action bar with active event/slug context and strict href sanitization. */
export function renderSuiteActionBar(
  items: ReadonlyArray<SuiteActionItem>,
  opts: SuiteActionBarOptions = {},
): string {
  const idAttr = opts.id ? ` id="${escapeHtml(opts.id)}"` : ''
  const ariaLabel = opts.ariaLabel || 'Suite quick actions'
  const classes = opts.className ? `ss-suite-bar ${opts.className.trim()}` : 'ss-suite-bar'

  const contextParts: string[] = []
  const ctxLabel = opts.contextLabel ? String(opts.contextLabel).trim() : ''
  const ctxValue = opts.contextValue ? String(opts.contextValue).trim() : ''
  const ctxSlug = opts.slug ? String(opts.slug).trim() : ''

  if (ctxLabel) {
    contextParts.push(`<span class="ss-suite-bar__context-label">${escapeHtml(ctxLabel)}</span>`)
  }
  if (ctxValue) {
    contextParts.push(
      `<span class="ss-suite-bar__context-value ss-tabular">${escapeHtml(ctxValue)}</span>`,
    )
  }
  if (ctxSlug && ctxSlug !== ctxValue) {
    contextParts.push(`<span class="ss-suite-bar__slug ss-tabular">${escapeHtml(ctxSlug)}</span>`)
  }
  const contextHtml =
    contextParts.length > 0 ? `<div class="ss-suite-bar__context">${contextParts.join('')}</div>` : ''

  const links: string[] = []
  for (const item of items) {
    if (!item) continue
    const safeHref = sanitizeCraftHref(item.href)
    const label = item.label !== undefined && item.label !== null ? String(item.label).trim() : ''
    if (!safeHref || !label) continue

    const itemCls = item.active ? 'ss-suite-bar__item is-active' : 'ss-suite-bar__item'
    const currentAttr = item.active ? ' aria-current="page"' : ''
    const itemAria = item.ariaLabel ? ` aria-label="${escapeHtml(item.ariaLabel)}"` : ''
    const externalAttrs = item.external ? ' target="_blank" rel="noopener noreferrer"' : ''
    const iconHtml = item.icon
      ? `<span class="ss-suite-bar__icon" aria-hidden="true">${escapeHtml(item.icon)}</span>`
      : ''
    const badgeStr =
      item.badge !== undefined && item.badge !== null ? String(item.badge).trim() : ''
    const badgeHtml = badgeStr
      ? `<span class="ss-suite-bar__badge ss-tabular">${escapeHtml(badgeStr)}</span>`
      : ''

    links.push(
      `<a class="${itemCls}" href="${escapeHtml(safeHref)}"${currentAttr}${itemAria}${externalAttrs}>${iconHtml}<span class="ss-suite-bar__label">${escapeHtml(label)}</span>${badgeHtml}</a>`,
    )
  }

  return `<nav${idAttr} class="${escapeHtml(classes)}" aria-label="${escapeHtml(ariaLabel)}">${contextHtml}<div class="ss-suite-bar__actions">${links.join('')}</div></nav>`
}

const TOOLBOX_HUB_CONSOLE_URL = 'https://setandsignal.com/console'
const TOOLBOX_FULL_CONTEXT_IDS = new Set([
  'advance',
  'sponsors',
  'settlement',
  'openstudio',
  'qr-studio',
])
const TOOLBOX_MINIMAL_CONTEXT_IDS = new Set([
  'door',
  'opentix',
  'clips-desk',
  'darkroom',
  'run-of-show',
  'toolbox',
  'dmx-god',
  'song-appeal',
  'layout',
  'photobooth',
  'partners',
  'box-office',
])
const TOOLBOX_CONSOLE_VIEW_IDS = new Set(['talent-roster', 'venues'])

function cleanToolboxText(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return ''
  return String(value).trim()
}

function sanitizeToolboxOrigin(raw: string | null | undefined): string | null {
  if (!raw) return null
  const stripped = String(raw).trim().replace(/\/+$/, '')
  if (!stripped) return null
  const safe = sanitizeCraftHref(stripped)
  if (!safe || !/^https?:\/\/[^/?#\s]+$/i.test(safe)) return null
  return safe
}

function sanitizeToolboxTheme(raw: unknown): 'dark' | 'light' | null {
  if (raw !== 'dark' && raw !== 'light') return null
  return raw
}

function sanitizeToolboxFrom(raw: string | null | undefined): string | null {
  const cleaned = cleanToolboxText(raw)
  if (!cleaned) return null
  return /^[a-z0-9][a-z0-9_-]{0,31}$/i.test(cleaned) ? cleaned : null
}

function serializeToolboxParams(params: Array<[string, string]>): string {
  return params
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&')
}

/** Build a safe Hub Console deep link carrying optional event id and theme (ES2020, no URLSearchParams). */
export function buildHubConsoleHref(
  ctx?: ToolboxEventContext | null,
  options?: { hubOrigin?: string },
): string {
  const origin = sanitizeToolboxOrigin(options?.hubOrigin) ?? 'https://setandsignal.com'
  const base = `${origin}/console`
  const id = cleanToolboxText(ctx?.id)
  const theme = sanitizeToolboxTheme(ctx?.theme)

  const params: Array<[string, string]> = []
  if (id) params.push(['event', id])
  if (theme) params.push(['theme', theme])

  if (params.length === 0) return sanitizeCraftHref(base) ?? TOOLBOX_HUB_CONSOLE_URL
  const query = serializeToolboxParams(params)
  return sanitizeCraftHref(`${base}?${query}`) ?? base
}

/** Build a context-forwarding URL for an Event Toolbox app with strict URL sanitization. */
export function buildToolboxHref(
  toolId: string,
  ctx?: ToolboxEventContext | null,
  options?: { hubOrigin?: string },
): string {
  if (toolId === 'hub' || toolId === 'console') {
    return buildHubConsoleHref(ctx, options)
  }

  const app = TOOLBOX_APPS.find((entry) => entry.id === toolId)
  if (!app) return buildHubConsoleHref(ctx, options)

  const safeOrigin = sanitizeToolboxOrigin(options?.hubOrigin)
  const rawBase = app.internalPath && safeOrigin ? `${safeOrigin}${app.baseUrl}` : app.baseUrl
  const base = sanitizeCraftHref(rawBase) ?? app.baseUrl

  const id = cleanToolboxText(ctx?.id)
  const title = cleanToolboxText(ctx?.title)
  const date = cleanToolboxText(ctx?.date)
  const venue = cleanToolboxText(ctx?.venue)
  const rawEventUrl = cleanToolboxText(ctx?.eventUrl)
  const theme = sanitizeToolboxTheme(ctx?.theme)
  const from = sanitizeToolboxFrom(ctx?.from)

  const params: Array<[string, string]> = []

  if (app.id === 'social-engine') {
    if (id) params.push(['event', id])
    if (title) params.push(['prefill_title', title])
    if (date) params.push(['prefill_date', date])
    if (venue) params.push(['prefill_venue', venue])
    if (rawEventUrl) {
      const safeEventUrl = sanitizeCraftHref(rawEventUrl)
      if (safeEventUrl) params.push(['prefill_url', safeEventUrl])
    } else if (id) {
      params.push(['prefill_url', `https://setandsignal.com/n/${encodeURIComponent(id)}`])
    }
  } else if (TOOLBOX_FULL_CONTEXT_IDS.has(app.id)) {
    if (id) params.push(['event', id])
    if (app.id === 'settlement' && id) params.push(['eventId', id])
    if (title) params.push(['title', title])
    if (date) params.push(['date', date])
    if (venue) params.push(['venue', venue])
  } else if (TOOLBOX_MINIMAL_CONTEXT_IDS.has(app.id)) {
    if (id) params.push(['event', id])
    if (title) params.push(['title', title])
  }

  if (theme) params.push(['theme', theme])
  if (from) params.push(['from', from])

  if (params.length === 0) return base

  const query = serializeToolboxParams(params)
  const sep = base.includes('?') ? '&' : '?'
  return sanitizeCraftHref(`${base}${sep}${query}`) ?? base
}

/** Render a calm, single-line Event Toolbox breadcrumb bar leading back to Hub Console. */
export function renderToolboxBreadcrumb(
  currentAppId: string,
  ctx?: ToolboxEventContext | null,
  options?: { hubUrl?: string; maxSiblings?: number; hubOrigin?: string },
): string {
  const safeCurrentId = cleanToolboxText(currentAppId)
  const hubHref = sanitizeCraftHref(options?.hubUrl) ?? TOOLBOX_HUB_CONSOLE_URL
  const rawMax = options?.maxSiblings
  const maxSiblings =
    typeof rawMax === 'number' && Number.isFinite(rawMax)
      ? Math.max(0, Math.floor(rawMax))
      : 4

  const phaseOrder = new Map<ToolboxPhaseId, number>()
  for (const phase of TOOLBOX_PHASES) phaseOrder.set(phase.id, phase.order)

  const currentApp = TOOLBOX_APPS.find((entry) => entry.id === safeCurrentId)
  const currentOrder = currentApp ? (phaseOrder.get(currentApp.phase) ?? 0) : 0

  const candidates = TOOLBOX_APPS
    .map((app, index) => ({ app, index, order: phaseOrder.get(app.phase) ?? 0 }))
    .filter(({ app }) => app.id !== safeCurrentId && !TOOLBOX_CONSOLE_VIEW_IDS.has(app.id))

  if (currentApp) {
    candidates.sort((a, b) => {
      const distA = Math.abs(a.order - currentOrder)
      const distB = Math.abs(b.order - currentOrder)
      if (distA !== distB) return distA - distB
      if (a.order !== b.order) return a.order - b.order
      return a.index - b.index
    })
  }

  const parts: string[] = [
    `<a class="ss-toolbox-crumb__hub" href="${escapeHtml(hubHref)}">← Hub Console</a>`,
  ]

  for (const { app } of candidates.slice(0, maxSiblings)) {
    const href = sanitizeCraftHref(
      buildToolboxHref(app.id, ctx, { hubOrigin: options?.hubOrigin }),
    )
    if (!href) continue
    const isExternal = !app.internalPath && /^https?:\/\//i.test(href)
    const relAttr = isExternal ? ' rel="noopener noreferrer"' : ''
    parts.push(
      `<a class="ss-toolbox-crumb__link" href="${escapeHtml(href)}" data-toolbox-app="${escapeHtml(app.id)}"${relAttr}>${escapeHtml(app.label)}</a>`,
    )
  }

  return `<nav class="ss-toolbox-crumb" aria-label="Event Toolbox navigation" data-toolbox-current="${escapeHtml(safeCurrentId)}">${parts.join('')}</nav>`
}
