/**
 * integrations/obs-overlay.ts — Shared OBS / vMix Browser Source overlay helpers (MIT).
 * Zero dependencies, ES2020-safe, no DOM globals.
 */

export function isObsOverlayRequest(urlOrSearch: string | URL): boolean {
  const params = typeof urlOrSearch === 'string'
    ? new URLSearchParams(urlOrSearch.includes('?') ? urlOrSearch.slice(urlOrSearch.indexOf('?') + 1) : urlOrSearch)
    : urlOrSearch.searchParams
  const overlay = String(params.get('overlay') || '').toLowerCase()
  const bg = String(params.get('bg') || '').toLowerCase()
  return overlay === 'obs' || bg === 'transparent'
}

export const OBS_OVERLAY_CSS = `
html,
body {
  background: transparent !important;
  background-color: transparent !important;
  margin: 0;
  padding: 0;
  overflow: hidden;
  color-scheme: dark;
}

.ss-obs-stage {
  box-sizing: border-box;
  width: 100vw;
  min-height: 100vh;
  padding: max(24px, 3vh) max(28px, 3vw);
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  background: transparent;
  color: #f8fafc;
  text-shadow: 0 2px 10px rgba(0, 0, 0, 0.8);
  font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
}

.ss-obs-card {
  display: inline-flex;
  align-items: center;
  gap: 16px;
  max-width: min(560px, 92vw);
  padding: 14px 18px;
  border-radius: 16px;
  background: rgba(15, 17, 21, 0.78);
  border: 1px solid rgba(255, 255, 255, 0.18);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
}

@media (prefers-reduced-motion: reduce) {
  .ss-obs-stage *,
  .ss-obs-card {
    animation: none !important;
    transition: none !important;
  }
}
`.trim()
