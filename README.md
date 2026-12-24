# QR-Gen

Lightweight, **zero-database** batch QR code sheet generator, hosted as part of the [Set & Signal](https://setandsignal.com/apps) toolkit.

- **Live URL:** `https://qr.setandsignal.com`
- **Marketing page:** `https://qr.setandsignal.com/about` (Free Founding Preview)
- **Fleet endpoints:** `GET /health`, `GET /api/contract` (`contractVersion: "0.1"`), fail-closed `GET /_platform/summary`
- **Docs:** [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) · [docs/MARKETING_BRIEF.md](docs/MARKETING_BRIEF.md)

## What It Does

Open the page, enter one or more **Areas** (name + code) and **Sales** (name + ID), choose how many lots per area to generate, and click **Generate QR Codes**. Every QR code renders client-side (`easy.qrcode.min.js`) with error correction level `H`, encodes a structured JSON payload (`saleID`, `locationCode`, `sequenceCode`, `itemID`), and formats into print-ready grids with page breaks per area.

No database, no account, and no data leaves the browser.

## Layout

| Path | Purpose |
| --- | --- |
| `index.html`, `qr.css`, `generate-qr-codes.js`, `easy.qrcode.min.js` | Static client-side batch QR generator |
| `about.html` | Zero-dependency, script-free marketing landing page (`/about`) |
| `worker/wrangler.jsonc` | Cloudflare Workers Static Assets config (`qr.setandsignal.com/*`) |
| `worker/src/index.ts` | Zero-DB Worker entry (`/health`, `/api/contract`, fail-closed `/_platform/summary`, `/about` & `/` rewrites) |
| `worker/test/worker.test.mjs` | Node built-in test suite for the Worker |
| `.assetsignore` | Keeps `worker/`, `docs/`, and `README.md` out of public static assets |

## Run Tests

```bash
cd worker
npm test
```

## Current Gaps (Honest Scope)

- Originally built for estate-sale lot tagging (`index.html` heading still mentions the original title and contains a duplicate `#qrCodes` div).
- Custom URL/arbitrary-text QR modes, CSV import/export, and Set & Signal venue/table presets are not built yet.
