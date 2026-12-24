# QR-Gen Deployment Guide

QR-Gen deploys as a **zero-database** Cloudflare Worker with Static Assets serving the root directory (`..`).

## Production Route & Safety Vars

Configured in [`worker/wrangler.jsonc`](../worker/wrangler.jsonc):

| Key | Value | Purpose |
| --- | --- | --- |
| Route | `qr.setandsignal.com/*` (`zone_name: "setandsignal.com"`) | Custom domain on Cloudflare |
| `PUBLIC_ORIGIN` | `https://qr.setandsignal.com` | Canonical public URL returned by `/api/contract` |
| `HUB_ORIGIN` | `https://setandsignal.com` | Set & Signal hub origin |
| `ENVIRONMENT` | `production` | Production runtime flag |
| `DEV_MODE` | `false` | Disables dev behavior |
| `DEV_AUTH_BYPASS` | `false` | Disables auth bypasses |
| `FREE_PREVIEW_MODE` | `true` | Free Founding Preview flag |
| `assets.directory` | `..` | Serves `index.html`, `about.html`, `qr.css`, JS assets |
| `assets.html_handling` | `none` | Prevents `/about.html` 307 redirect loops |
| `assets.run_worker_first` | `true` | Ensures Worker handles `/`, `/about`, `/health`, `/api/contract`, `/_platform/summary` |

[`.assetsignore`](../.assetsignore) excludes `worker/`, `docs/`, `README.md`, `.git`, `.gitignore`, and `.DS_Store` from public asset uploads.

## Secrets (never commit values)

```bash
cd worker
wrangler secret put PLATFORM_ADMIN_TOKEN   # Preferred Bearer secret for GET /_platform/summary
# Optional fallback if PLATFORM_ADMIN_TOKEN is not set:
wrangler secret put ADMIN_TOKEN
```

`GET /_platform/summary` fails closed (`401`) if neither secret is configured.

## Deploy

```bash
cd worker
npm test
npx wrangler deploy
```

## Post-Deploy Verification

```bash
curl -sS https://qr.setandsignal.com/health
curl -sS https://qr.setandsignal.com/api/contract
curl -sS -o /dev/null -w "%{http_code}\n" https://qr.setandsignal.com/          # expect 200
curl -sS -o /dev/null -w "%{http_code}\n" https://qr.setandsignal.com/about     # expect 200
curl -sS -o /dev/null -w "%{http_code}\n" https://qr.setandsignal.com/_platform/summary  # expect 401
curl -sS -H "Authorization: Bearer $PLATFORM_ADMIN_TOKEN" https://qr.setandsignal.com/_platform/summary  # expect 200
```
