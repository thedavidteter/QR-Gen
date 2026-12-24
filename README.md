# QR-Gen

Zero-database, client-side batch QR code sheet generator (error correction level `H`, print-ready area grids).

- **Live:** https://qr.setandsignal.com (`/about` for product overview)
- **Status:** Free Founding Preview (`FREE_PREVIEW_MODE=true`) — No paid billing / Stripe / Square checkouts for Jan 1.
- **Docs:** [ROADMAP.md](ROADMAP.md) · [Deploy](docs/DEPLOYMENT.md) · [Marketing Brief](docs/MARKETING_BRIEF.md)

## `.dev.vars` (`worker/.dev.vars`)

| Var | Required | Purpose |
| --- | --- | --- |
| `PLATFORM_ADMIN_TOKEN` | Yes (or `ADMIN_TOKEN`) | Bearer token for `GET /_platform/summary` (fail-closed `401`) |
| `ADMIN_TOKEN` | Fallback | Alternate Bearer token for `GET /_platform/summary` |

## Run Tests

```bash
cd worker
npm test   # Node built-in test runner (zero-DB, no install required)
```

## Zero-DB Free-Trial Limits

- **Storage:** None (`storage: "none"`) — no database, no accounts, no data leaves the browser.
- **Batch generation:** Client-side only via `easy.qrcode.min.js` (bounded by browser memory/print size).
- **Telemetry:** `GET /_platform/summary` omits all DB and financial counts rather than fabricating `0`s.
- **Non-goal:** No paid billing / Stripe / Square checkouts for Jan 1.
