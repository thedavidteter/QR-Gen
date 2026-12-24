# Set & Signal QR & Shortlinks (`qr-gen`)

Dynamic QR code, shortlink (`/r/:code`, `/q/:code`), Set & Signal event/reflink sync, batch print sheet, and scan analytics studio.

- **Live:** https://qr.setandsignal.com (`/`, `/about`, `/pricing`, `/help`, `/robots.txt`, `/sitemap.xml`, `/og-card.png`)
- **Branding:** Community-first ("Provided free to the community by Set & Signal")
- **Ecosystem connections:** Optionally connects via **Set & Signal Hub** (free dynamic shortlinks & analytics), **OpenTix** (event ticket signage), **Partners** (`ss_reflinks` promoter QR sync), and **OpenStudio** (posters + QR kits).
- **Status:** Free Founding Preview (`FREE_PREVIEW_MODE=true`)
- **Storage:** Cloudflare D1 (`qr-gen-db`), read-only Hub D1 (`setandsignal_db`), KV (`qr-gen-links`), Service Binding (`SETANDSIGNAL`)
- **Docs:** [ROADMAP.md](ROADMAP.md) · [Deploy](docs/DEPLOYMENT.md)

## Worker Configuration (`worker/wrangler.jsonc`)

- `DB`: D1 `qr-gen-db` (migrations in `worker/migrations/`)
- `HUB_DB`: read-only `SELECT` access to `setandsignal_db` (`ss_events`, `ss_reflinks`)
- `LINKS_KV`: edge cache for `/r/:code` and `/q/:code` redirects (300s TTL, invalidated on edit/delete)
- `SETANDSIGNAL`: Service Binding for Hub OAuth 2.1 SSO and public events API

## 3-Tier Secrets Strategy

1. **Internal Signing Secrets (MCP-Provisionable):**
   - `JWT_SECRET` — signs `qr_session` cookies; generated directly inside Cloudflare MCP (`crypto.getRandomValues` → `PUT /accounts/{account_id}/workers/scripts/qr-gen/secrets`) and safe to rotate without external coordination.
2. **Shared Fleet Secrets (Cloudflare Secrets Store `setandsignal-fleet`, ID `ca53aa115d3048c691c5df94c957c4b4`):**
   - `qr-gen` dual-reads `PLATFORM_ADMIN_TOKEN_STORE.get()` first and falls back to legacy per-Worker `PLATFORM_ADMIN_TOKEN`.
   - Once `PLATFORM_ADMIN_TOKEN` is created in the store (`npx wrangler secrets-store secret create ca53aa115d3048c691c5df94c957c4b4 --name PLATFORM_ADMIN_TOKEN --scopes workers --remote`), add this to `worker/wrangler.jsonc` (kept outside `wrangler.jsonc` comments because tests parse it as strict JSON):

   ```json
   "secrets_store_secrets": [
     {
       "binding": "PLATFORM_ADMIN_TOKEN_STORE",
       "store_id": "ca53aa115d3048c691c5df94c957c4b4",
       "secret_name": "PLATFORM_ADMIN_TOKEN"
     }
   ]
   ```

   - Rotate fleet-wide in one step: `npx wrangler secrets-store secret update ca53aa115d3048c691c5df94c957c4b4 --secret-id <SECRET_ID> --remote`.
3. **Fallback / External Secrets (`wrangler secret put`):**
   - Legacy per-Worker `PLATFORM_ADMIN_TOKEN` (already set; kept untouched during migration).

## Development & Tests

```bash
cd worker
npm install
npm run typecheck
npm test
npx wrangler deploy --dry-run
```
