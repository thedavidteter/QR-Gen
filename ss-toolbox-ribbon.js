(function () {
  'use strict';

  try {
    if (window.top !== window.self) return;
  } catch (e) {
    return;
  }

  var PHASES = [{"id":"plan","label":"1 · Plan & Book","shortTag":"PLAN","order":1,"apps":[{"id":"advance","label":"Book & Advance","phase":"plan","baseUrl":"/advance","shortNote":"Holds & deal memos","feature":"advance","internalPath":true},{"id":"talent-roster","label":"Talent Roster","phase":"plan","baseUrl":"/console","shortNote":"Artists & availability","feature":"console","internalPath":true},{"id":"venues","label":"Venues","phase":"plan","baseUrl":"/console","shortNote":"Rooms & specs","feature":"console","internalPath":true},{"id":"layout","label":"Layout","phase":"plan","baseUrl":"https://layout.setandsignal.com","shortNote":"Floorplan & seating","feature":"stage","internalPath":false}]},{"id":"sell","label":"2 · Sell & Promote","shortTag":"SELL","order":2,"apps":[{"id":"opentix","label":"OpenTix","phase":"sell","baseUrl":"https://tickets.setandsignal.com/admin","shortNote":"Tickets & tiers","feature":"ticketing","internalPath":false},{"id":"openstudio","label":"OpenStudio","phase":"sell","baseUrl":"https://studio.setandsignal.com","shortNote":"Posters & graphics","feature":"studio","internalPath":false},{"id":"social-engine","label":"Social Engine","phase":"sell","baseUrl":"https://social.setandsignal.com/console","shortNote":"Scheduled posts & reels","feature":"social","internalPath":false},{"id":"qr-studio","label":"QR Studio","phase":"sell","baseUrl":"https://qr.setandsignal.com","shortNote":"Branded QR links","feature":"qr","internalPath":false},{"id":"sponsors","label":"Sponsors","phase":"sell","baseUrl":"/sponsors","shortNote":"Sponsor deck & fulfillments","feature":"sponsors","internalPath":true},{"id":"partners","label":"Partners","phase":"sell","baseUrl":"https://partners.setandsignal.com","shortNote":"Promoter & venue portal","feature":"partners","internalPath":false}]},{"id":"show","label":"3 · Run the Show","shortTag":"SHOW","order":3,"apps":[{"id":"door","label":"Unified Door","phase":"show","baseUrl":"https://tickets.setandsignal.com/door","shortNote":"Scan & guest list","feature":"ticketing","internalPath":false},{"id":"run-of-show","label":"Run of Show","phase":"show","baseUrl":"https://runofshow.setandsignal.com","shortNote":"Cues & timeline","feature":"stage","internalPath":false},{"id":"toolbox","label":"S&S Toolbox","phase":"show","baseUrl":"https://toolbox.setandsignal.com","shortNote":"Live LAN utilities","feature":"stage","internalPath":false},{"id":"dmx-god","label":"DMX-God","phase":"show","baseUrl":"https://dmx.setandsignal.com","shortNote":"Lighting control","feature":"stage","internalPath":false},{"id":"song-appeal","label":"Song Appeal","phase":"show","baseUrl":"https://songappeal.setandsignal.com","shortNote":"Crowd music requests","feature":"songappeal","internalPath":false},{"id":"box-office","label":"Box Office","phase":"show","baseUrl":"https://boxoffice.setandsignal.com","shortNote":"Walk-up & merch POS","feature":"retail","internalPath":false},{"id":"photobooth","label":"Together, Please","phase":"show","baseUrl":"https://togetherplease.setandsignal.com/console/","shortNote":"Event photobooth","feature":"booth","internalPath":false}]},{"id":"close","label":"4 · Capture & Close","shortTag":"CLOSE","order":4,"apps":[{"id":"settlement","label":"Show Settlement","phase":"close","baseUrl":"https://tickets.setandsignal.com/settlement","shortNote":"1-page payout sheet","feature":"ticketing","internalPath":false},{"id":"clips-desk","label":"Clips & Desk","phase":"close","baseUrl":"/desk","shortNote":"Video cuts & desk","feature":"clips","internalPath":true},{"id":"darkroom","label":"Darkroom Vault","phase":"close","baseUrl":"https://darkroom.setandsignal.com","shortNote":"Gallery & ZIP vault","feature":"darkroom","internalPath":false}]}];
  var SHORT_LABELS = {"plan":"1 Plan","sell":"2 Sell","show":"3 Show","close":"4 Close"};
  var RIBBON_CSS = "\n#ss-toolbox-ribbon,\n.ss-tb-bar,\n.ss-tb-pop,\n.ss-tb-palette {\n  --ss-tb-bg: #0B0D10;\n  --ss-tb-surface: #14171D;\n  --ss-tb-surface-hover: #1C2029;\n  --ss-tb-border: rgba(255, 255, 255, 0.12);\n  --ss-tb-border-strong: rgba(255, 255, 255, 0.22);\n  --ss-tb-ink: #F4F4F5;\n  --ss-tb-muted: #A1A1AA;\n  --ss-tb-accent: #FF6600;\n  --ss-tb-accent-soft: rgba(255, 102, 0, 0.14);\n  --ss-tb-live-fg: #4ADE80;\n  --ss-tb-live-bg: rgba(34, 197, 94, 0.14);\n  --ss-tb-live-border: rgba(74, 222, 128, 0.38);\n  --ss-tb-demo-fg: #FBBF24;\n  --ss-tb-demo-bg: rgba(245, 158, 11, 0.18);\n  --ss-tb-demo-border: rgba(251, 191, 36, 0.5);\n  --ss-tb-local-fg: #D4D4D8;\n  --ss-tb-local-bg: rgba(161, 161, 170, 0.12);\n  --ss-tb-local-border: rgba(161, 161, 170, 0.32);\n  --ss-tb-backdrop: rgba(5, 7, 10, 0.7);\n  --ss-tb-shadow: 0 14px 36px rgba(0, 0, 0, 0.48);\n  --ss-tb-font: 'IBM Plex Mono', ui-monospace, SFMono-Regular, Menlo, monospace;\n}\n\nhtml[data-ss-theme=\"dark\"] #ss-toolbox-ribbon,\nhtml[data-ss-theme=\"dark\"] .ss-tb-bar,\nhtml[data-ss-theme=\"dark\"] .ss-tb-pop,\nhtml[data-ss-theme=\"dark\"] .ss-tb-palette {\n  --ss-tb-bg: #0B0D10;\n  --ss-tb-surface: #14171D;\n  --ss-tb-surface-hover: #1C2029;\n  --ss-tb-border: rgba(255, 255, 255, 0.12);\n  --ss-tb-border-strong: rgba(255, 255, 255, 0.22);\n  --ss-tb-ink: #F4F4F5;\n  --ss-tb-muted: #A1A1AA;\n  --ss-tb-accent: #FF6600;\n  --ss-tb-accent-soft: rgba(255, 102, 0, 0.14);\n  --ss-tb-live-fg: #4ADE80;\n  --ss-tb-live-bg: rgba(34, 197, 94, 0.14);\n  --ss-tb-live-border: rgba(74, 222, 128, 0.38);\n  --ss-tb-demo-fg: #FBBF24;\n  --ss-tb-demo-bg: rgba(245, 158, 11, 0.18);\n  --ss-tb-demo-border: rgba(251, 191, 36, 0.5);\n  --ss-tb-local-fg: #D4D4D8;\n  --ss-tb-local-bg: rgba(161, 161, 170, 0.12);\n  --ss-tb-local-border: rgba(161, 161, 170, 0.32);\n  --ss-tb-backdrop: rgba(5, 7, 10, 0.7);\n  --ss-tb-shadow: 0 14px 36px rgba(0, 0, 0, 0.48);\n}\n\nhtml[data-ss-theme=\"light\"] #ss-toolbox-ribbon,\nhtml[data-ss-theme=\"light\"] .ss-tb-bar,\nhtml[data-ss-theme=\"light\"] .ss-tb-pop,\nhtml[data-ss-theme=\"light\"] .ss-tb-palette {\n  --ss-tb-bg: #F6F4EF;\n  --ss-tb-surface: #FFFFFF;\n  --ss-tb-surface-hover: #ECE8DF;\n  --ss-tb-border: rgba(24, 24, 27, 0.14);\n  --ss-tb-border-strong: rgba(24, 24, 27, 0.26);\n  --ss-tb-ink: #18181B;\n  --ss-tb-muted: #52525B;\n  --ss-tb-accent: #D94F04;\n  --ss-tb-accent-soft: rgba(217, 79, 4, 0.11);\n  --ss-tb-live-fg: #15803D;\n  --ss-tb-live-bg: rgba(21, 128, 61, 0.1);\n  --ss-tb-live-border: rgba(21, 128, 61, 0.32);\n  --ss-tb-demo-fg: #92400E;\n  --ss-tb-demo-bg: rgba(245, 158, 11, 0.22);\n  --ss-tb-demo-border: rgba(180, 83, 9, 0.45);\n  --ss-tb-local-fg: #3F3F46;\n  --ss-tb-local-bg: rgba(63, 63, 70, 0.08);\n  --ss-tb-local-border: rgba(63, 63, 70, 0.24);\n  --ss-tb-backdrop: rgba(24, 24, 27, 0.36);\n  --ss-tb-shadow: 0 14px 36px rgba(24, 24, 27, 0.14);\n}\n\n@media (prefers-color-scheme: light) {\n  :root:not([data-ss-theme=\"dark\"]) #ss-toolbox-ribbon,\n  :root:not([data-ss-theme=\"dark\"]) .ss-tb-bar,\n  :root:not([data-ss-theme=\"dark\"]) .ss-tb-pop,\n  :root:not([data-ss-theme=\"dark\"]) .ss-tb-palette {\n    --ss-tb-bg: #F6F4EF;\n    --ss-tb-surface: #FFFFFF;\n    --ss-tb-surface-hover: #ECE8DF;\n    --ss-tb-border: rgba(24, 24, 27, 0.14);\n    --ss-tb-border-strong: rgba(24, 24, 27, 0.26);\n    --ss-tb-ink: #18181B;\n    --ss-tb-muted: #52525B;\n    --ss-tb-accent: #D94F04;\n    --ss-tb-accent-soft: rgba(217, 79, 4, 0.11);\n    --ss-tb-live-fg: #15803D;\n    --ss-tb-live-bg: rgba(21, 128, 61, 0.1);\n    --ss-tb-live-border: rgba(21, 128, 61, 0.32);\n    --ss-tb-demo-fg: #92400E;\n    --ss-tb-demo-bg: rgba(245, 158, 11, 0.22);\n    --ss-tb-demo-border: rgba(180, 83, 9, 0.45);\n    --ss-tb-local-fg: #3F3F46;\n    --ss-tb-local-bg: rgba(63, 63, 70, 0.08);\n    --ss-tb-local-border: rgba(63, 63, 70, 0.24);\n    --ss-tb-backdrop: rgba(24, 24, 27, 0.36);\n    --ss-tb-shadow: 0 14px 36px rgba(24, 24, 27, 0.14);\n  }\n}\n\n#ss-toolbox-ribbon,\n.ss-tb-bar {\n  position: sticky;\n  top: 0;\n  z-index: 9999;\n  display: flex;\n  align-items: center;\n  gap: 8px;\n  width: 100%;\n  height: 40px;\n  min-height: 40px;\n  max-height: 40px;\n  padding: 0 10px;\n  margin: 0;\n  box-sizing: border-box;\n  background: var(--ss-tb-bg);\n  color: var(--ss-tb-ink);\n  border-bottom: 1px solid var(--ss-tb-border);\n  font-family: var(--ss-tb-font);\n  font-size: 11px;\n  line-height: 1;\n  white-space: nowrap;\n  overflow-x: auto;\n  overflow-y: hidden;\n  scrollbar-width: none;\n  -webkit-overflow-scrolling: touch;\n}\n\n#ss-toolbox-ribbon[hidden],\n.ss-tb-bar[hidden],\n.ss-tb-pop[hidden],\n.ss-tb-palette[hidden] {\n  display: none !important;\n}\n\n#ss-toolbox-ribbon::-webkit-scrollbar,\n.ss-tb-bar::-webkit-scrollbar {\n  display: none;\n}\n\n#ss-toolbox-ribbon *,\n.ss-tb-bar *,\n.ss-tb-pop *,\n.ss-tb-palette * {\n  box-sizing: border-box;\n  font-family: var(--ss-tb-font);\n}\n\n#ss-toolbox-ribbon :focus-visible,\n.ss-tb-bar :focus-visible,\n.ss-tb-pop :focus-visible,\n.ss-tb-palette :focus-visible {\n  outline: 2px solid var(--ss-tb-accent);\n  outline-offset: 2px;\n}\n\n.ss-tb-left,\n.ss-tb-center,\n.ss-tb-right {\n  display: inline-flex;\n  align-items: center;\n  gap: 6px;\n  flex-shrink: 0;\n}\n\n.ss-tb-right {\n  margin-left: auto;\n}\n\n.ss-tb-brand {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  height: 24px;\n  padding: 0 6px;\n  border-radius: 4px;\n  background: var(--ss-tb-accent-soft);\n  border: 1px solid var(--ss-tb-accent);\n  color: var(--ss-tb-accent);\n  font-size: 11px;\n  font-weight: 700;\n  letter-spacing: 0.04em;\n  text-decoration: none;\n  flex-shrink: 0;\n}\n\n.ss-tb-hub {\n  display: inline-flex;\n  align-items: center;\n  height: 26px;\n  padding: 0 8px;\n  border-radius: 5px;\n  border: 1px solid var(--ss-tb-border);\n  background: transparent;\n  color: var(--ss-tb-ink);\n  font-size: 11px;\n  font-weight: 600;\n  text-decoration: none;\n  transition: background-color 0.14s ease, border-color 0.14s ease;\n}\n\n.ss-tb-hub:hover {\n  background: var(--ss-tb-surface-hover);\n  border-color: var(--ss-tb-border-strong);\n}\n\n.ss-tb-sync {\n  display: inline-flex;\n  align-items: center;\n  gap: 5px;\n  height: 24px;\n  padding: 0 7px;\n  border-radius: 999px;\n  border: 1px solid var(--ss-tb-live-border);\n  background: var(--ss-tb-live-bg);\n  color: var(--ss-tb-live-fg);\n  font-size: 11px;\n  font-weight: 600;\n  line-height: 1;\n  white-space: nowrap;\n  flex-shrink: 0;\n}\n\n.ss-tb-mode {\n  display: inline-flex;\n  align-items: center;\n  gap: 4px;\n  height: 24px;\n  padding: 0 8px;\n  border-radius: 999px;\n  border: 1px solid var(--ss-tb-border);\n  background: var(--ss-tb-surface);\n  color: var(--ss-tb-ink);\n  font-size: 11px;\n  font-weight: 700;\n  letter-spacing: 0.03em;\n  line-height: 1;\n  white-space: nowrap;\n  flex-shrink: 0;\n}\n\n.ss-tb-mode--live {\n  color: var(--ss-tb-live-fg);\n  background: var(--ss-tb-live-bg);\n  border-color: var(--ss-tb-live-border);\n}\n\n.ss-tb-mode--demo {\n  color: var(--ss-tb-demo-fg);\n  background: var(--ss-tb-demo-bg);\n  border-color: var(--ss-tb-demo-border);\n}\n\n.ss-tb-mode--local {\n  color: var(--ss-tb-local-fg);\n  background: var(--ss-tb-local-bg);\n  border-color: var(--ss-tb-local-border);\n}\n\n.ss-tb-ev {\n  display: inline-flex;\n  align-items: center;\n  gap: 4px;\n  max-width: 240px;\n  height: 26px;\n  padding: 0 4px 0 8px;\n  border-radius: 999px;\n  border: 1px solid var(--ss-tb-border);\n  background: var(--ss-tb-surface);\n  color: var(--ss-tb-ink);\n  font-size: 11px;\n  font-variant-numeric: tabular-nums;\n  flex-shrink: 0;\n}\n\n.ss-tb-ev-link {\n  display: inline-flex;\n  align-items: center;\n  gap: 6px;\n  min-width: 0;\n  max-width: 200px;\n  color: inherit;\n  text-decoration: none;\n}\n\n.ss-tb-ev-link:hover .ss-tb-ev-text {\n  color: var(--ss-tb-accent);\n}\n\n.ss-tb-ev-dot {\n  width: 6px;\n  height: 6px;\n  border-radius: 999px;\n  background: var(--ss-tb-accent);\n  flex-shrink: 0;\n}\n\n.ss-tb-ev-text {\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n}\n\n.ss-tb-ev-clear {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  width: 18px;\n  height: 18px;\n  padding: 0;\n  border: 0;\n  border-radius: 999px;\n  background: transparent;\n  color: var(--ss-tb-muted);\n  font-size: 13px;\n  line-height: 1;\n  cursor: pointer;\n  flex-shrink: 0;\n}\n\n.ss-tb-ev-clear:hover {\n  background: var(--ss-tb-surface-hover);\n  color: var(--ss-tb-ink);\n}\n\n.ss-tb-phase {\n  display: inline-flex;\n  align-items: center;\n  gap: 4px;\n  height: 26px;\n  padding: 0 8px;\n  border-radius: 5px;\n  border: 1px solid transparent;\n  background: transparent;\n  color: var(--ss-tb-muted);\n  font-size: 11px;\n  font-weight: 600;\n  text-decoration: none;\n  cursor: pointer;\n  transition: background-color 0.14s ease, color 0.14s ease, border-color 0.14s ease;\n}\n\n.ss-tb-phase:hover,\n.ss-tb-phase[aria-expanded=\"true\"] {\n  background: var(--ss-tb-surface-hover);\n  color: var(--ss-tb-ink);\n  border-color: var(--ss-tb-border);\n}\n\n.ss-tb-phase.is-active {\n  color: var(--ss-tb-accent);\n  background: var(--ss-tb-accent-soft);\n  border-color: var(--ss-tb-accent);\n}\n\n.ss-tb-inline {\n  display: none;\n  align-items: center;\n  gap: 4px;\n  margin-left: 4px;\n  padding-left: 8px;\n  border-left: 1px solid var(--ss-tb-border);\n  flex-shrink: 0;\n}\n\n.ss-tb-inline-link {\n  display: inline-flex;\n  align-items: center;\n  height: 24px;\n  padding: 0 7px;\n  border-radius: 4px;\n  border: 1px solid transparent;\n  color: var(--ss-tb-muted);\n  font-size: 11px;\n  font-weight: 500;\n  text-decoration: none;\n  transition: background-color 0.14s ease, color 0.14s ease;\n}\n\n.ss-tb-inline-link:hover {\n  background: var(--ss-tb-surface-hover);\n  color: var(--ss-tb-ink);\n}\n\n@media (min-width: 1024px) {\n  .ss-tb-inline {\n    display: inline-flex;\n  }\n}\n\n.ss-tb-kbd,\n.ss-tb-theme {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  height: 26px;\n  padding: 0 8px;\n  border-radius: 5px;\n  border: 1px solid var(--ss-tb-border);\n  background: var(--ss-tb-surface);\n  color: var(--ss-tb-muted);\n  font-size: 11px;\n  font-weight: 600;\n  cursor: pointer;\n  flex-shrink: 0;\n  transition: background-color 0.14s ease, color 0.14s ease, border-color 0.14s ease;\n}\n\n.ss-tb-theme {\n  width: 28px;\n  padding: 0;\n  font-size: 13px;\n}\n\n.ss-tb-kbd:hover,\n.ss-tb-theme:hover {\n  background: var(--ss-tb-surface-hover);\n  color: var(--ss-tb-ink);\n  border-color: var(--ss-tb-border-strong);\n}\n\n.ss-tb-pop {\n  position: fixed;\n  z-index: 10000;\n  min-width: 256px;\n  max-width: min(320px, calc(100vw - 16px));\n  max-height: min(70vh, 420px);\n  overflow-y: auto;\n  padding: 6px;\n  border-radius: 8px;\n  border: 1px solid var(--ss-tb-border-strong);\n  background: var(--ss-tb-surface);\n  color: var(--ss-tb-ink);\n  box-shadow: var(--ss-tb-shadow);\n  font-family: var(--ss-tb-font);\n  font-size: 11px;\n}\n\n.ss-tb-pop-head {\n  padding: 4px 8px 6px;\n  font-size: 10px;\n  font-weight: 700;\n  letter-spacing: 0.08em;\n  text-transform: uppercase;\n  color: var(--ss-tb-muted);\n  border-bottom: 1px solid var(--ss-tb-border);\n  margin-bottom: 4px;\n}\n\n.ss-tb-pop-item {\n  display: flex;\n  flex-direction: column;\n  gap: 3px;\n  padding: 7px 8px;\n  border-radius: 6px;\n  color: var(--ss-tb-ink);\n  text-decoration: none;\n  transition: background-color 0.12s ease;\n}\n\n.ss-tb-pop-item:hover {\n  background: var(--ss-tb-surface-hover);\n}\n\n.ss-tb-pop-item.is-active {\n  background: var(--ss-tb-accent-soft);\n}\n\n.ss-tb-pop-row {\n  display: flex;\n  align-items: center;\n  gap: 6px;\n}\n\n.ss-tb-pop-dot {\n  width: 6px;\n  height: 6px;\n  border-radius: 999px;\n  background: transparent;\n  flex-shrink: 0;\n}\n\n.ss-tb-pop-item.is-active .ss-tb-pop-dot {\n  background: var(--ss-tb-accent);\n}\n\n.ss-tb-pop-label {\n  font-weight: 600;\n  color: var(--ss-tb-ink);\n}\n\n.ss-tb-pop-item.is-active .ss-tb-pop-label {\n  color: var(--ss-tb-accent);\n}\n\n.ss-tb-pop-note {\n  padding-left: 12px;\n  font-size: 10px;\n  color: var(--ss-tb-muted);\n}\n\n.ss-tb-pop-manage {\n  display: flex;\n  align-items: center;\n  gap: 6px;\n  margin-top: 4px;\n  padding: 7px 8px 5px;\n  border-top: 1px solid var(--ss-tb-border);\n  border-radius: 0 0 6px 6px;\n  color: var(--ss-tb-muted);\n  font-size: 11px;\n  font-weight: 600;\n  text-decoration: none;\n  transition: background-color 0.12s ease, color 0.12s ease;\n}\n\n.ss-tb-pop-manage:hover {\n  background: var(--ss-tb-surface-hover);\n  color: var(--ss-tb-ink);\n}\n\n.ss-tb-palette {\n  position: fixed;\n  inset: 0;\n  z-index: 10001;\n  display: flex;\n  align-items: flex-start;\n  justify-content: center;\n  padding: 12vh 16px 16px;\n  background: var(--ss-tb-backdrop);\n  font-family: var(--ss-tb-font);\n  font-size: 11px;\n}\n\n.ss-tb-palette-card {\n  width: 100%;\n  max-width: 520px;\n  max-height: 72vh;\n  display: flex;\n  flex-direction: column;\n  overflow: hidden;\n  border-radius: 10px;\n  border: 1px solid var(--ss-tb-border-strong);\n  background: var(--ss-tb-surface);\n  color: var(--ss-tb-ink);\n  box-shadow: var(--ss-tb-shadow);\n}\n\n.ss-tb-palette-input-wrap {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n  padding: 10px 12px;\n  border-bottom: 1px solid var(--ss-tb-border);\n}\n\n.ss-tb-palette-input {\n  width: 100%;\n  border: 0;\n  background: transparent;\n  color: var(--ss-tb-ink);\n  font-size: 12px;\n  outline: none;\n}\n\n.ss-tb-palette-input::placeholder {\n  color: var(--ss-tb-muted);\n}\n\n.ss-tb-palette-list {\n  overflow-y: auto;\n  padding: 6px;\n  display: flex;\n  flex-direction: column;\n  gap: 2px;\n}\n\n.ss-tb-palette-item {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 10px;\n  padding: 8px 10px;\n  border-radius: 6px;\n  color: var(--ss-tb-ink);\n  text-decoration: none;\n}\n\n.ss-tb-palette-item:hover,\n.ss-tb-palette-item.is-selected {\n  background: var(--ss-tb-surface-hover);\n}\n\n.ss-tb-palette-item.is-active .ss-tb-palette-name {\n  color: var(--ss-tb-accent);\n}\n\n.ss-tb-palette-main {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n  min-width: 0;\n}\n\n.ss-tb-palette-name {\n  font-weight: 600;\n  white-space: nowrap;\n}\n\n.ss-tb-palette-note {\n  color: var(--ss-tb-muted);\n  font-size: 10px;\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n}\n\n.ss-tb-palette-tag {\n  font-size: 10px;\n  font-weight: 700;\n  letter-spacing: 0.06em;\n  color: var(--ss-tb-muted);\n  padding: 2px 6px;\n  border-radius: 4px;\n  border: 1px solid var(--ss-tb-border);\n  flex-shrink: 0;\n}\n\n.ss-tb-palette-empty {\n  padding: 20px 12px;\n  text-align: center;\n  color: var(--ss-tb-muted);\n}\n\n.ss-tb-palette-foot {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  padding: 7px 12px;\n  border-top: 1px solid var(--ss-tb-border);\n  color: var(--ss-tb-muted);\n  font-size: 10px;\n}\n\n@media (prefers-reduced-motion: reduce) {\n  .ss-tb-hub,\n  .ss-tb-phase,\n  .ss-tb-inline-link,\n  .ss-tb-kbd,\n  .ss-tb-theme,\n  .ss-tb-pop-item {\n    transition: none;\n  }\n}\n\n@media print {\n  #ss-toolbox-ribbon,\n  .ss-tb-pop,\n  .ss-tb-palette {\n    display: none !important;\n  }\n}\n";
  var DEFAULT_APP_ID = "";
  var DEFAULT_HUB_ORIGIN = "https://setandsignal.com";
  var DEFAULT_CONDITIONAL = "always";

  var CTX_KEY = 'ss_toolbox_ctx';
  var THEME_KEY = 'ss_toolbox_theme';
  var ACCT_KEY = 'ss_toolbox_account';
  var STYLE_ID = 'ss-toolbox-ribbon-css';
  var MODE_DEFAULTS = {
    live: { symbol: '\u25cf', label: 'LIVE' },
    demo: { symbol: '\u25b2', label: 'DEMO DATA' },
    local: { symbol: '\u25cb', label: 'LOCAL DRAFT' }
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
    if (!s || /[\r\n\\\u0000-\u001f]/.test(s)) return null;
    if (s.charAt(0) === '/' && s.charAt(1) !== '/') return s;
    var m = /^https?:\/\/([^\/?#\s]+)(?:[\/?#][^\s]*)?$/i.exec(s);
    if (!m || !m[1] || m[1].indexOf('@') !== -1) return null;
    return s;
  }

  function sanitizeOrigin(raw) {
    var s = cleanStr(raw).replace(/\/+$/, '');
    if (!s) return DEFAULT_HUB_ORIGIN;
    var safe = sanitizeHref(s);
    if (!safe || !/^https?:\/\/[^\/?#\s]+$/i.test(safe)) return DEFAULT_HUB_ORIGIN;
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
      return decodeURIComponent(String(s).replace(/\+/g, ' '));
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
      hubLink.textContent = '\u2190 Hub';
      left.appendChild(hubLink);
    }

    if (isSyncPillVisible()) {
      var syncPill = document.createElement('span');
      syncPill.className = 'ss-tb-sync';
      syncPill.setAttribute('data-ss-tb-sync', '');
      syncPill.textContent = '\u25cf Hub Sync';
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
      evText.textContent = stateCtx.date ? evTitle + ' \u00b7 ' + stateCtx.date : evTitle;

      evLink.appendChild(evDot);
      evLink.appendChild(evText);

      var clearBtn = document.createElement('button');
      clearBtn.className = 'ss-tb-ev-clear';
      clearBtn.setAttribute('type', 'button');
      clearBtn.setAttribute('aria-label', 'Clear active event context');
      clearBtn.textContent = '\u00d7';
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
        btn.textContent = (SHORT_LABELS[phase.id] || phase.label) + ' \u25be';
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
    kbdBtn.textContent = '\u2318K';
    kbdBtn.addEventListener('click', function () {
      openPalette();
    });
    right.appendChild(kbdBtn);

    var themeBtn = document.createElement('button');
    themeBtn.className = 'ss-tb-theme';
    themeBtn.setAttribute('type', 'button');
    themeBtn.setAttribute('aria-label', currentTheme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
    themeBtn.setAttribute('title', currentTheme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
    themeBtn.textContent = currentTheme === 'dark' ? '\u2600' : '\u263e';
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
        tb.textContent = currentTheme === 'dark' ? '\u2600' : '\u263e';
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
})();