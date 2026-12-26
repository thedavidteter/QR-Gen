# QR Studio — Brand & Design Specification (`Risograph Print Specimen`)

> **Archetype:** Risograph Print Specimen  
> **Brand:** QR Studio (free community tool provided by Set & Signal)  
> **Primary Surfaces:** Brand proof (`/about`), interactive designer (`/`), pricing breakdown (`/pricing`), help guide (`/help`)  
> **Constraint:** Zero npm dependencies, zero external CDN, zero build step — plain HTML/CSS/JS served from a single Cloudflare Worker.

---

## 1. Environment × Persona Matrix

QR Studio feels like a **tactile press proof pulled off a community risograph drum** — crisp registration marks, honest uncoated paper, two-color ink discipline, and zero SaaS gloss. It serves people who put real ink on real paper:

| Persona | Physical Environment | Device & Posture | Primary Job | UX Priority |
| --- | --- | --- | --- | --- |
| **Community print & signage maker** | Daylight copy shop, coworking desk, or makerspace beside a paper cutter and laser printer | Laptop or desktop browser (light mode default) | Design crisp SVG/PNG QR codes, check quiet zone & contrast, print cut-ready 1-up or 8-up sheets | Instant zero-login static output, exact monospace specs, honest print-cut crop marks, no watermarks |
| **Restaurant / cafe / retail operator** | Back office or counter between shifts; laminating table tents and Wi-Fi cards | Tablet or laptop in mixed overhead lighting | Paste Wi-Fi or menu URL, drop in a logo, download clean cards that scan reliably on any phone | Level H error correction readout, WCAG contrast guard, calm ownership badge, no expiring trial traps |
| **Local event organizer / promoter** | Venue table prep or green room on show day; stacking flyers and door check-in signage | Laptop or mobile browser (`44px`+ touch targets) | Generate batch labels or editable `/q/code` shortlinks that can redirect without reprinting | Dynamic link clarity (`/q/code` vs `/r/code`), batch CSV workflow, clean pairing links to OpenStudio & OpenTix |
| **Evening proofing reviewer** | Dim desk or backstage monitor at night reviewing layouts and shortlinks | Desktop/mobile in `prefers-color-scheme: dark` | Inspect print specs, preview vector output, copy redirect paths without screen glare | Full darkroom proofing-table parity (`#0C0D10` / `#15171C`) with WCAG AA+ rose & teal ink tokens |

---

## 2. Color System (2-Drum Risograph Discipline)

All tokens are codified in [`brand-tokens.json`](./brand-tokens.json) using strict **W3C DTCG `2025.10`** format. Light mode (warm uncoated paper `#F5F2EB`) is the natural print-specimen anchor; dark mode (`#0C0D10` proofing table) activates automatically via `color-scheme: light dark` and `@media (prefers-color-scheme: dark)`.

### Light Mode — Warm Uncoated Paper (Default)

| Token | Hex | Print Role | Verified WCAG Contrast |
| --- | --- | --- | --- |
| `surface.paper` (`--paper`) | `#F5F2EB` | Uncoated paper stock canvas | — |
| `surface.sheet` (`--sheet`) | `#FFFFFF` | Proof sheet card surface | — |
| `surface.subtle` (`--subtle`) | `#FAF8F4` | Soft table header & callout fill | — |
| `surface.plate` (`--plate`) | `#EBE6DB` | Spec strip & recessed tray | — |
| `text.primary` (`--ink`) | `#16181A` | Drum 01 · Carbon ink (type & QR modules) | `15.92:1` on `#F5F2EB`, `17.80:1` on `#FFFFFF` |
| `text.muted` (`--muted`) | `#575B60` | Supporting copy & nav links | `6.12:1` on `#F5F2EB`, `6.84:1` on `#FFFFFF` |
| `text.faint` (`--faint`) | `#636058` | Monospace print specs & colophon notes | `5.62:1` on `#F5F2EB`, `6.28:1` on `#FFFFFF` |
| `brand.crimsonRose` (`--accent`) | `#9F1239` | Drum 02 · Crimson rose (finder eyes, stamps, CTAs, links) | `7.17:1` on `#F5F2EB`, `8.02:1` on `#FFFFFF` & with `#FFFFFF` text |
| `brand.crimsonRoseHover` (`--accent-hover`) | `#881337` | Deep pressed crimson rose CTA state | `9.57:1` with `#FFFFFF` |
| `accent.inkTeal` (`--ink-teal`) | `#2A7F62` | Drum 03 · Ink teal (swatches, rules, button fills with white) | `4.87:1` on `#FFFFFF` & with `#FFFFFF` text |
| `accent.inkTealText` (`--ink-teal-text`) | `#1D6B45` | Text-safe ink teal directly on uncoated paper | `5.79:1` on `#F5F2EB`, `5.80:1` on `#E7F6EE` |
| `border.rule` (`--rule`) | `#DCD6C9` | Warm paper hairlines & ledger grid rules | Decorative structural rule |
| `border.ruleStrong` (`--rule-strong`) | `#BFB7A7` | Registration crop-marks & dashed cut lines | Decorative structural rule |

> **Light-Mode Teal Contrast Rule:** `#2A7F62` on `#F5F2EB` is `4.36:1` (just under `4.5:1` for body text). Always use `#1D6B45` (`5.79:1`) for readable teal text directly on uncoated paper; reserve `#2A7F62` for ink-chip swatches, graphical accents, borders, white-on-teal fills (`4.87:1`), or text on pure `#FFFFFF` sheets (`4.87:1`).

### Dark Mode — Proofing Table (`prefers-color-scheme: dark`)

| Token | Hex | Proof Role | Verified WCAG Contrast |
| --- | --- | --- | --- |
| `surface.paper` (`--paper`) | `#0C0D10` | Dark proofing-table canvas | — |
| `surface.sheet` (`--sheet`) | `#15171C` | Elevated proof sheet surface | — |
| `surface.subtle` (`--subtle`) | `#1C1F26` | Table headers & recessed wells | — |
| `surface.plate` (`--plate`) | `#1E222A` | Specimen strip & footer plate | — |
| `text.primary` (`--ink`) | `#F3F4F6` | Chalk primary ink | `17.66:1` on `#0C0D10`, `16.29:1` on `#15171C` |
| `text.muted` (`--muted`) | `#A1A7B3` | Secondary slate ink | `8.04:1` on `#0C0D10`, `7.42:1` on `#15171C` |
| `text.faint` (`--faint`) | `#8E95A4` | Monospace spec ink | `6.46:1` on `#0C0D10`, `5.96:1` on `#15171C` |
| `brand.crimsonRose` (`--accent-fill`) | `#E11D48` | Primary CTA fill with `#FFFFFF` text & ink chip | `4.70:1` with `#FFFFFF` (WCAG AA) |
| `brand.crimsonRoseHover` (`--accent-hover`) | `#BE123C` | Dark-mode pressed CTA fill | `6.29:1` with `#FFFFFF` |
| `brand.crimsonRoseText` (`--accent`) | `#FB7185` | Text-safe rose for links, kickers, focus rings | `7.22:1` on `#0C0D10`, `6.66:1` on `#15171C` |
| `brand.crimsonRoseHighlight` (`--accent-stamp-ink`) | `#FDA4AF` | High-contrast rose text inside tinted stamp badges | `8.47:1` on dark composited `#361823` |
| `accent.inkTeal` (`--ink-teal`, `--ink-teal-text`) | `#34D399` | Luminous ink teal for specs, marks, and links | `10.11:1` on `#0C0D10`, `9.33:1` on `#15171C` |
| `border.rule` (`--rule`) | `#272B34` | Hairline ledger dividers | Decorative structural rule |
| `border.ruleStrong` (`--rule-strong`) | `#3A404D` | Corner registration crop-marks | Decorative structural rule |

> **Dark-Mode Rose Contrast Rule:** Never place `#E11D48` body text directly on `#15171C` (`3.82:1`) or `#0C0D10` (`4.14:1`). Use `#E11D48` strictly for solid button fills paired with `#FFFFFF` (`4.70:1`), ink-chip swatches, and graphical marks; use `#FB7185` (`6.66:1`+) or `#FDA4AF` (`8.47:1`+) for text, links, and stamp labels.

---

## 3. Typography

Zero external webfonts — instant offline-capable paint on any print-shop machine.

- **Display Serif:** `Georgia, "Iowan Old Style", "Times New Roman", serif` — warm editorial authority echoing hand-set wood/lead type on uncoated paper.
- **Print Spec Monospace:** `ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace` — used for plate IDs (`PLT-A`), hex ink specs, shortlink paths (`/q/code`, `/r/code`), error-correction levels, and quiet-zone notes.
- **Body Sans:** `-apple-system, BlinkMacSystemFont, "Segoe UI", Inter, Roboto, Helvetica, Arial, sans-serif` — clean, crisp UI legibility at small reading sizes.
- **Tabular Numerals:** `font-variant-numeric: tabular-nums` on plate numbers, ink hex readouts, batch counts, KPIs, and table figures so aligned specs stay locked on a vertical grid.
- **Units & Fluid Scaling:** All font sizes use `rem` (never fixed `px`). `<meta name="text-scale" content="scale">` respects OS font scaling. Every fluid `clamp()` obeys `max <= 2.5 * min` so 500% zoom still clears WCAG 1.4.4 (200% resize):
  - `h1`: `clamp(2rem, 1.35rem + 2.8vw, 3.25rem)` (`max/min = 1.625`)
  - `h2`: `clamp(1.45rem, 1.15rem + 1.3vw, 2.05rem)` (`max/min = 1.414`)
  - `lead`: `clamp(1rem, 0.96rem + 0.25vw, 1.15rem)` (`max/min = 1.15`)
  - `body`: `1rem` (`line-height: 1.6`, unitless)
- **Wrapping & Measure:** `text-wrap: balance` on `h1`–`h6`; `text-wrap: pretty` on `p, blockquote`; prose measure capped near `60ch` (`max-inline-size: 60ch`). Never apply `text-wrap: balance` globally or on bordered stamp boxes.
- **No Fixed Heights on Text:** Interactive controls, stamp badges, and proof cards use `min-block-size` (never fixed `height`) so WCAG 1.4.12 text-spacing overrides never clip content.

---

## 4. Layout Grammar (Proof-Sheet Anatomy)

QR Studio replaces soft rounded SaaS cards with **crisp print-shop proof geometry** (`2px–6px` radii, hairline borders, registration marks):

1. **Skip Link & Masthead (`<header>`):**
   - Visually hidden `.skip-link` jumps straight to `<h1 id="main-content" tabindex="-1">`.
   - Crisp inline SVG `brand-logo` mark (`#131115` badge, `#E11D48` finder cores), single-row `<nav aria-label="Primary">`, `min-block-size: 44px` on all links and buttons.
2. **Plate Specification Rail:**
   - Top monospace strip inside `<main>` showing `PLATE NO. QR-01`, `STOCK: UNCOATED 90 LB`, `RECOVERY: LEVEL H (30%)`, `INK: 2-DRUM ROSE / TEAL`, paired with a crisp static registration crosshair SVG (`aria-hidden="true"`).
3. **Paper-Stock Proof Sheet Hero (with CSS Corner Registration Crop-Marks):**
   - Sharp-cornered proof sheet (`--sheet`) framed by CSS L-shaped corner crop-marks extending into the padding gutter (no overflow at `320px`).
   - Left column: rectangular ink-stamp badge (`Free Founding Preview`), editorial Georgia serif `<h1>`, `60ch` lead, square-cornered action buttons (`min-block-size: 44px`).
   - Right column: semantic `<figure>` displaying a sample vector QR code inside a dashed cut-line frame with a monospace `<figcaption>` spec readout (`SVG / 1024px PNG`, `QUIET ZONE: 4 MOD`, `STATIC: NEVER EXPIRES`).
4. **Ink-Chip Swatch Specimen Strip:**
   - Horizontal-wrapping color bar showing the 4 print tokens (`Paper Stock`, `Carbon Ink`, `Crimson Rose`, `Ink Teal`), each with a crisp color swatch, role label, and `ui-monospace` hex readout, plus a decorative two-drum overprint circle pair (`mix-blend-mode: multiply` in light mode, `screen` in dark mode).
5. **Job-Ticket Specimen Columns (`#icp`):**
   - 3-column numbered proof tickets (`01`, `02`, `03`) with dashed top perforation lines (`Who it's for`, `What it solves / replaces`, `Your first 3 minutes (happy path)`).
6. **Print-Plate Feature Cards (`#features`):**
   - 3-column cards capped with solid `4px` drum registration bars (Carbon / Crimson Rose / Ink Teal) and monospace plate codes (`PLT-A`, `PLT-B`, `PLT-C`).
7. **Semantic Output Specification Table (`#specs`):**
   - Real HTML `<table>` with `<caption>`, `<th scope="col">`, and `<th scope="row">` comparing static SVG, 1024px PNG, cut sheets, and dynamic shortlinks.
8. **Hairline Ledger Grid (`#dynamic`):**
   - 2×2 print-manual ledger (`gap: 1px` on `var(--rule)`) covering editable destinations, `/q/code` vs `/r/code`, bot filtering, and privacy-first daily hashes.
9. **Companion Slips & Colophon Callout (`#pairings`):**
   - Print-ready companion slips for **OpenStudio** and **OpenTix**, anchored by a double-bar colophon (`Provided free to the community by Set & Signal`).
10. **Print Stylesheet (`@media print`):**
    - Hides navigation chrome, flattens sheet shadows, renders crisp high-contrast ink rules on pure `#FFFFFF` paper so the `/about` proof page itself prints cleanly.

---

## 5. Motion, Accessibility & Surface Scope

- **Zero persistent animations:** All registration marks and swatch bars are crisp and static. `@view-transition { navigation: auto; }` and subtle color transitions run inside `@media (prefers-reduced-motion: no-preference)`.
- **Focus & Target Safety:** High-contrast `:focus-visible` outlines (`3px solid`, `3px` offset); minimum `44px` block-size on nav, button, and CTA targets; `scrollbar-color` paired with `@supports not (scrollbar-color: auto)` WebKit fallback.
- **Valid ARIA & Landmarks:** One `<header>`, one `<main>`, one `<footer>`, one `<h1>`, labeled `<nav aria-label="Primary">`, `<figure>`/`<figcaption>` for the sample QR preview (never `aria-label` on plain `<div>`/`<span>`).
- **Surface Alignment Note:** `about.html` is the canonical Risograph Print Specimen marketing proof. The interactive generator (`index.html`, `qr.css`, `app.js`) and `pricing.html` continue sharing the same `#F5F2EB` / `#0C0D10` / `#9F1239` / `#E11D48` / `#2A7F62` / `#34D399` palette and zero-CDN architecture while remaining untouched in this branch.

---

## 6. Anti-Patterns (Never Ship)

- **No SaaS chrome:** Avoid purple/blue hero gradients, heavy drop shadows, floating pill-card soup, or dashboard sidebars.
- **No bait-and-switch QR tactics:** Never show fake countdown timers, watermark locks, or mandatory sign-up walls for static QR exports.
- **No failing ink combinations:** Never set `#FFFFFF` text on `#FB7185`, `#E11D48` body text on `#15171C`, or `#2A7F62` body text directly on `#F5F2EB`.
- **No external dependencies:** Zero CDN scripts, webfonts, or icon packs — static codes and print sheets must work offline in a print shop.
- **No invalid ARIA or clipped zoom:** Never add `aria-label` to unroled `<div>`/`<span>` elements or fixed `height` on text-bearing controls.
