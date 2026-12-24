# accounts — a vendorable accounts seam for a Cloudflare Worker

Magic-link sign-in, an HS256 JWT session cookie, plan gates, Stripe subscription
Checkout and Billing Portal, the webhook that drives plan state, a superadmin allowlist,
and two production gates that fail closed. Zero dependencies: Web Crypto, `fetch`, D1, KV.

**This folder is copied, byte for byte, into every product that uses it.** Nothing in it
imports from outside the folder, and nothing in it names a product. Configure it once,
mount it, apply its schema, set the secrets.

## Adopt it

```ts
// src/accounts.config.ts (yours — the ONE file that knows your product)
import { createAccounts } from './accounts'

export const accounts = createAccounts({
  tablePrefix: 'myapp_',            // → myapp_accounts
  cookieName: 'myapp_session',
  routePrefix: '/api/myapp',        // → /api/myapp/auth/verify …
  kvPrefix: 'myapp:',               // → myapp:magiclink:… , myapp:rl:auth:ip:…
  superadminEmails: ['owner@example.com'],
  plans: {
    defaultPlan: 'free',
    paidPlan: 'pro',
    plans: {
      free: { id: 'free', name: 'Free', priceLabel: '$0',    blurb: '…', features: ['…'], limits: { maxRooms: 1 } },
      pro:  { id: 'pro',  name: 'Pro',  priceLabel: '$9/mo', blurb: '…', features: ['…'], limits: { maxRooms: Infinity } },
    },
  },
  stripe: {
    priceIdEnvNames: { pro: 'STRIPE_PRICE_PRO' },
    successPath: '/app?billing=success',
    cancelPath: '/app?billing=cancelled',
    portalReturnPath: '/app',
  },
  mail: { from: 'login@myapp.example', brand: 'My App' },
  jwtSecretEnvName: 'JWT_SECRET',
  signInRedirect: '/app',
})
```

```ts
// in your router
const handled = await accounts.handleRequest(request, env, url.pathname, {
  isProductCheckout: (s) => !!s.metadata?.order_id,   // optional: your own Stripe checkouts
  onEvent: async (event) => { /* …fulfil them… */ },
})
if (handled) return handled
```

```ts
// migrations/NNN_accounts.sql — render once, commit the output
import { renderSchema } from './src/accounts'
renderSchema({ tablePrefix: 'myapp_', ownedResources: ['rooms'] })
```

Secrets (wrangler): `JWT_SECRET` (required for sign-in), `ADMIN_TOKEN` (required in
production — see the gates), `STRIPE_SECRET_KEY` + `STRIPE_WEBHOOK_SECRET` +
`STRIPE_PRICE_PRO` (billing; unset = "not configured", never a fake charge), `EMAIL`
`send_email` binding + `EMAIL_FROM` (unset = dev mode: the link is returned, off
production only), `SUPERADMIN_EMAILS` (comma-separated extension of the configured list).

Square (optional, sits beside Stripe): with `config.square` and its plan variation id set
(`planVariationEnvNames`, e.g. `SQUARE_PLAN_VARIATION_PRO`), checkout sells the paid plan
through a Square payment link; otherwise Stripe Checkout. Secrets `SQUARE_ACCESS_TOKEN` +
`SQUARE_WEBHOOK_SIGNATURE_KEY`; plain vars `SQUARE_ENVIRONMENT`, `SQUARE_LOCATION_ID`,
`SQUARE_APPLICATION_ID` (the card form) and `SQUARE_WEBHOOK_URL` (exactly as registered in
the Square dashboard, because Square signs it). An existing table gets the two Square
columns from `renderSquareUpgrade({ tablePrefix })`.

## Routes (under `routePrefix`)

| Route | Does |
|---|---|
| `POST /auth/request-link` `{email}` | mints a single-use KV token (15 min), emails the link; 5/5 min per IP; `devLink` in the reply only off production |
| `GET /auth/verify?token=` | consumes the token, upserts the account, sets the cookie (carrying `hubSub` / `hubUserId` when already linked), 302 → `signInRedirect` |
| `GET /auth/me` | `{authenticated, hubSub, hubUserId, tier, account:{id,email,hubSub,hubUserId,displayName,plan,tier,subscriptionStatus,superadmin}}` |
| `POST /auth/logout` | clears the cookie |
| `GET /auth/providers` | `{magicLink:true, hub:<bool>, google:<bool>}` — reports which sign-in buttons are configured (no secrets exposed) |
| `GET /auth/google` | only with `config.google`: mints `state`, PKCE `S256` verifier, and OIDC `nonce` in a 10-minute httpOnly cookie on `routePrefix`, 302 → Google's authorize page (`openid email profile`; Photos Picker scope stays incremental) |
| `GET /auth/google/callback` | only with `config.google`: checks `state`, exchanges the code at Google's token endpoint with PKCE, validates `iss`/`aud`/`exp`/`nonce`/`sub`/`email_verified`, links/upserts by `google_sub` or verified `email` (never overwrites a conflicting `google_sub`), sets the session cookie with `googleSub`, 302 → `signInRedirect`; failures land on `signInRedirect?signin=cancelled\|expired\|failed\|no-email\|conflict` |
| `GET /auth/hub` | only with `config.hub`: registers with the identity hub (stateless), keeps state + PKCE verifier in a 10-minute httpOnly cookie on `routePrefix`, 302 → the hub's authorize page with `scope=signin` |
| `GET /signin/callback` | only with `config.hub`: checks the state, trades the code at the hub's token endpoint, links an existing account by verified `user.email` or `hub_sub` (refusing conflicting links without overwriting `hub_sub`), sets the cookie with `hubSub`/`hubUserId`, 302 → `signInRedirect`; failures land on `signInRedirect?signin=cancelled\|expired\|failed\|no-email\|conflict` |
| `POST /auth/link-hub` | only with `config.hub`: authenticated session + hub OAuth `ssi_...` bearer/body token → verifies `{user}` via `/api/v1/_oauth/userinfo`, checks verified email match (403 on mismatch), links `hub_sub` idempotently (409 on conflict), refreshes session cookie |
| `POST /admin/plan` `{plan}` | superadmin-by-email only: flip your own plan paid ⇄ free without Stripe |
| `POST /billing/checkout` `{provider?}` | Square payment link when Square is set up (unless `provider:'stripe'`), else Stripe subscription Checkout; 503 until one is configured |
| `GET /billing/status` | the plan as the processor sees it: `{plan, status, provider, checkout, square:{status, renewsOn, endsOn, card, cardForm}, stripePortal}`; reads the Square subscription back (and links it by email on return from checkout) |
| `POST /billing/cancel` | Square: cancel at the end of the paid period (the plan stays paid until Square ends it) |
| `POST /billing/resume` | Square: undo that cancel |
| `POST /billing/card` `{sourceId}` | Square: a Web Payments SDK token → saved on the customer and charged from now on |
| `POST /billing/portal` | Stripe Billing Portal; 400 until the account has a Stripe customer |
| `POST /webhooks/square` | HMAC over `SQUARE_WEBHOOK_URL` + body; `payment.*` links the account by the `ref <id>` note, `subscription.*` (our variations only) sets the plan |
| `POST /webhooks/stripe` | signature-verified; `checkout.session.completed` (subscription) → paid plan, `customer.subscription.updated/deleted` → follows Stripe; everything else → `hooks.onEvent` |

## Helpers on the instance & standalone seam exports

- **Instance (`createAccounts`)**: `currentSession(request, env)`, `operatorContext(request, env)` (admin bearer / open mode → `{superadmin:true, accountId:null, hubSub:null, hubUserId:null}`; session → `{superadmin:<by email>, accountId, hubSub, hubUserId}`), `entitlementFor(request, env, feature?)`, `hubEntitlement(env, token, feature, opts?)`, `isAdminAuthorized`, `limitsFor(plan)`, `isSuperadmin(email, env)`, `store(env)` (`getById`, `getByEmail`, `getByHubSub`, `getByHubUserId`, `getByStripeCustomerId`, `getBySquareCustomerId`, `upsertByEmail`, `upsertByHub`, `linkHubSub`, `linkHubByEmail`, `updateBilling`), `stripe(env)`, `square(env)`, `sendMagicLink`, `devLinkAllowed`, `openModeAllowed`, `sessionCookie` / `clearCookie` / `readSessionToken`, `signSession` / `verifySession`, `renderSchema`.
- **Standalone JS/TS exports (`./accounts` subpath)**: `formatSessionCookie`, `formatClearCookie`, `readCookie`, `readBearerOrCookieToken`, `verifySessionRequest`, `signSession`, `verifySession`, `timingSafeEqual`, `bearerToken`, `devLinkAllowed`, `openModeAllowed`, `isAdminAuthorized`, `resolveHubTarget`, `registerHubClient`, `buildHubAuthorizeUrl`, `exchangeHubCode`, `fetchHubUserInfo`, `extractHubIdentity`, `hubStateCookie`, `parseHubStateCookie`, `checkHubEntitlement`, `resolveAccountEntitlement`, `cleanHubPlan`, `hubFeatureAllowed`, `tierForPlan`, `TIERS`.

## JS-consumable build & vendoring

Consumers using plain ESM JavaScript (or parity tests in Node) do not need a TypeScript toolchain:

```bash
npm run build:accounts            # compiles src/accounts/*.ts → dist/accounts/*.js + *.d.ts
npm run check:accounts            # verifies dist/accounts/ matches src/accounts/ with zero drift
node scripts/build-accounts.mjs --out ../other-app/cloud/src/accounts   # vendor JS + .d.ts directly
node scripts/build-accounts.mjs --ts --out ../ts-app/src/accounts       # vendor raw TS sources
```

`package.json` exposes `./accounts` (resolved to `dist/accounts/index.js` for Node/ESM and `src/accounts/index.ts` for TypeScript types) and `./accounts/*`.

## What is configurable

Names only: table prefix, cookie name, route prefix, KV prefix, env key names
(`envNames`, `jwtSecretEnvName`), plans and their limits, which env var holds each plan's
Stripe Price id, the three billing return paths, sender/brand for the email, the
post-sign-in redirect, session and magic-link lifetimes, and an optional identity `hub`
(`clientName`, `defaultOrigin`, the env var for its origin and for a service binding to it,
plus optional `fallbackBindingEnvNames`) that adds "sign in with the hub" beside the magic link (`hub.ts`), and an optional `google` block (`google.ts`, default env vars `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` with automatic fallback to `GOOGLE_ADS_CLIENT_ID` / `GOOGLE_ADS_CLIENT_SECRET`; authorized redirect URI `https://<origin><routePrefix>/auth/google/callback`; existing tables add `google_sub` via `renderGoogleUpgrade({ tablePrefix })`).

## What is deliberately NOT configurable

- **The constant-time compare.** Every secret comparison (admin token, webhook
  signature) goes through `timingSafeEqual`. There is no fast path.
- **The JWT algorithm.** HS256 over the configured secret, `exp` checked on every read.
  No `alg` is read from the token.
- **Fail-closed production gates.** With `ENVIRONMENT=production`: no `devLink` is ever
  returned (a missing email binding is a 503, not a leak), and a missing admin token is a
  401 on every admin route, never open mode. Off production, both relax so local work
  needs no secrets.
- **Single-use magic links** with a hard TTL, in KV.
- **Non-destructive hub linking.** Existing accounts link automatically by verified email
  when `hub_sub` is empty; once linked, a conflicting `hub_sub` is never overwritten.
- **Webhook freshness**: 5-minute tolerance, same as Stripe's SDKs.
- **No fake charges.** Stripe unset means "billing not configured" (503), never a
  pretend upgrade.

## The drift rule

A consumer **never edits its copy**. A change — a fix, a new route, a schema column —
lands in the module's home repo and is re-copied (or re-built via `scripts/build-accounts.mjs`)
into every consumer; each consumer guards its copy against its pin the way a vendored
component is guarded. If your product needs behaviour the module lacks, add it *here*,
generically, or put it in your own code beside the module. A patched copy is a fork nobody
can diff, and the next re-copy silently reverts it.

## Portability notes

- Type-checks against `@cloudflare/workers-types` (ambient `D1Database`, `KVNamespace`,
  `crypto`). No imports from the host project.
- `cloudflare:email` is loaded with a dynamic import inside a try; a Worker without the
  binding never touches it.
- Node (18+) imports the built ESM output (`dist/accounts/index.js` or `./accounts`)
  directly for session cookies, hub OAuth helpers, entitlement checks, schema rendering,
  and SQLite-backed store parity tests; the full Worker routes run in Wrangler/workerd
  or a D1 + KV harness.
