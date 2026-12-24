# Set & Signal QR & Shortlinks (`qr-gen`)

Dynamic QR code, shortlink (`/r/:code`, `/q/:code`), Set & Signal event/reflink sync, batch print sheet, and scan analytics studio.

- **Live:** https://qr.setandsignal.com (`/about` for overview)
- **Status:** Free Founding Preview (`FREE_PREVIEW_MODE=true`)
- **Storage:** Cloudflare D1 (`qr-gen-db`), read-only Hub D1 (`setandsignal_db`), KV (`qr-gen-links`), Service Binding (`SETANDSIGNAL`)
- **Docs:** [ROADMAP.md](ROADMAP.md) · [Deploy](docs/DEPLOYMENT.md)

## Worker Configuration (`worker/wrangler.jsonc`)

- `DB`: D1 `qr-gen-db` (migrations in `worker/migrations/`)
- `HUB_DB`: read-only `SELECT` access to `setandsignal_db` (`ss_events`, `ss_reflinks`)
- `LINKS_KV`: edge cache for `/r/:code` and `/q/:code` redirects (300s TTL, invalidated on edit/delete)
- `SETANDSIGNAL`: Service Binding for Hub OAuth 2.1 SSO and public events API
- Secrets: `PLATFORM_ADMIN_TOKEN` (shared fleet bearer), `JWT_SECRET` (session cookie signing)

## Development & Tests

```bash
cd worker
npm install
npm run typecheck
npm test
npx wrangler deploy --dry-run
```
