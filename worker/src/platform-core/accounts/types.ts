import type { D1DatabaseLike, KVNamespaceLike } from '../env-types.ts'

/**
 * accounts — shared types.
 *
 * This folder is a self-contained, vendorable module: magic-link sign-in,
 * stateless JWT sessions, plan gates, Stripe subscription billing and the
 * webhook that drives plan state. Nothing in here imports from outside the
 * folder; the only ambient types it relies on are the Cloudflare Workers
 * runtime globals (`D1Database`, `KVNamespace`, `crypto`, `fetch`).
 *
 * A consumer configures it once (`createAccounts(config)`) and every table,
 * cookie, route and KV key the module touches is derived from that config.
 */

// ---- plans ----------------------------------------------------------------

/**
 * One plan. `limits` is the consumer's own shape (what the product gates on);
 * the module never reads inside it, only hands it back from `limitsFor`.
 */
export interface PlanDef<L> {
  id: string
  name: string
  /** Display-only. The real Stripe Price comes from the env var named in `stripe.priceIdEnvNames`. */
  priceLabel: string
  blurb: string
  features: readonly string[]
  limits: L
}

export interface PlansConfig<L, P extends string = string> {
  /** The plan an unknown / unset / lapsed account resolves to (the free tier). */
  defaultPlan: P
  /** The plan a completed Stripe subscription — and a new superadmin — lands on. */
  paidPlan: P
  plans: Record<P, PlanDef<L>>
}

// ---- config ---------------------------------------------------------------

/**
 * Which keys on the Worker `env` the module reads. Every product names its
 * bindings in its own wrangler config, so these are configurable; the defaults
 * are the names the reference deployment uses.
 */
export interface EnvNames {
  /** D1 binding. */
  db: string
  /** KV binding — magic-link tokens and the sign-in rate limit. */
  kv: string
  /** Cloudflare `send_email` binding. Absent = dev mode (link returned, not sent). */
  email: string
  /** Sender address override; falls back to `mail.from`. */
  emailFrom: string
  /** 'production' turns the fail-closed gates on. */
  environment: string
  /** Bearer token that is the platform superadmin. Unset off-production = open mode. */
  adminToken: string
  /** Comma-separated extra superadmin emails, merged with `superadminEmails`. */
  superadminEmails: string
  stripeSecretKey: string
  stripeWebhookSecret: string
  /** Square access token (an app's production or sandbox token). */
  squareAccessToken: string
  /** The Square location the subscription sells from (one merchant may hold several brands). */
  squareLocationId: string
  /** Square webhook signature key. */
  squareWebhookKey: string
  /** 'sandbox' talks to Square's sandbox; anything else is production. */
  squareEnvironment: string
  /** Square application id, public; puts the card form on the manage page. */
  squareApplicationId: string
  /** The webhook URL exactly as registered with Square, when it differs from the request URL. */
  squareWebhookUrl: string
}

export interface AccountsConfig<L = unknown, P extends string = string> {
  /** Prefix for every table the module owns, e.g. `myapp_` → `myapp_accounts`. */
  tablePrefix: string
  /** Session cookie name. */
  cookieName: string
  /** Mount point for the routes, e.g. `/api/myapp` → `/api/myapp/auth/verify`. */
  routePrefix: string
  /** Prefix for every KV key the module writes, e.g. `myapp:` → `myapp:magiclink:…`. */
  kvPrefix: string
  /** Emails that are platform superadmins by identity (Pro without Stripe, plan toggle). */
  superadminEmails: readonly string[]
  plans: PlansConfig<L, P>
  stripe: {
    /** Per plan id, the env var holding that plan's Stripe Price id. */
    priceIdEnvNames: Partial<Record<P, string>>
    /** Where Stripe sends the customer back. Paths on the request origin. */
    successPath: string
    cancelPath: string
    portalReturnPath: string
  }
  /**
   * Sell the paid plan through Square as well (or instead). Absent = Stripe
   * only. When the Square secrets and the plan's variation id are set,
   * checkout uses Square; otherwise it falls back to Stripe.
   */
  square?: {
    /** Per plan id, the env var holding that plan's Square SUBSCRIPTION_PLAN_VARIATION id. */
    planVariationEnvNames: Partial<Record<P, string>>
    /** Per plan id, the first charge in cents; must equal the variation's price. */
    amountCents: Partial<Record<P, number>>
    /** Per plan id, the line the buyer sees on Square's checkout and receipt. */
    itemName: Partial<Record<P, string>>
  }
  mail: {
    /** Default sender when the `emailFrom` env var is unset. */
    from: string
    /** Product name as it appears in the sign-in email. */
    brand: string
    /** Right-hand side of the generated Message-ID. Defaults to a slug of `brand`. */
    messageIdHost?: string
  }
  /** Name of the env var holding the session-signing secret. */
  jwtSecretEnvName: string
  /** Where `/auth/verify` sends the browser after setting the cookie. Default `/`. */
  signInRedirect?: string
  /** Session lifetime in seconds. Default 30 days. */
  sessionTtlSec?: number
  /** Magic-link lifetime in seconds. Default 15 minutes. */
  magicLinkTtlSec?: number
  /** Override any of the env key names (defaults in `DEFAULT_ENV_NAMES`). */
  envNames?: Partial<EnvNames>
  /**
   * Sign in through an identity hub (OAuth 2.1 + PKCE, `scope=signin`) beside the
   * magic link. Absent = off. See `hub.ts`.
   */
  hub?: {
    /** This product's name, as the hub's sign-in page shows it. */
    clientName: string
    /** The hub's origin when the env var below is unset, e.g. `https://hub.example`. */
    defaultOrigin: string
    /** Env var holding the hub's origin. Default `HUB_ORIGIN`. */
    originEnvName?: string
    /** Env var holding a service binding to the hub, used when present. Default `HUB`. */
    bindingEnvName?: string
    /** Optional fallback binding env names (checked after `bindingEnvName` when `HUB` is absent). */
    fallbackBindingEnvNames?: readonly string[]
    /**
     * Optional hook run during Hub sign-in callback after the local account is upserted.
     * May provision/link an org and override the `hubOrgSlug` / `hubRole` claims stamped into the session JWT.
     */
    onHubSignIn?: (ctx: {
      account: Account
      identity: HubSignInIdentity
      env: object
    }) => Promise<{ orgSlug?: string | null; hubRole?: string | null } | void>
  }
  /**
   * Sign in with Google (OIDC + PKCE + nonce) beside the magic link and hub SSO.
   * Absent = off. Reuses `GOOGLE_ADS_CLIENT_ID` / `GOOGLE_ADS_CLIENT_SECRET` as
   * automatic fallbacks when `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` are unset.
   * See `google.ts`.
   */
  google?: GoogleSignInOptions
}

export interface GoogleSignInOptions {
  /** Env var holding Google OAuth Client ID. Default `GOOGLE_CLIENT_ID`. */
  clientIdEnvName?: string
  /** Env var holding Google OAuth Client Secret. Default `GOOGLE_CLIENT_SECRET`. */
  clientSecretEnvName?: string
  /** Fallback client id env vars checked in order. Default `['GOOGLE_ADS_CLIENT_ID']`. */
  fallbackClientIdEnvNames?: readonly string[]
  /** Fallback client secret env vars checked in order. Default `['GOOGLE_ADS_CLIENT_SECRET']`. */
  fallbackClientSecretEnvNames?: readonly string[]
  /** OIDC scope. Default `'openid email profile'`. Keep Photos Picker scope incremental. */
  scope?: string
  /** Optional explicit callback URL override. Default `${origin}${routePrefix}/auth/google/callback`. */
  redirectUri?: string
  /** OAuth prompt parameter. Default `'select_account'`. */
  prompt?: string
}

export const DEFAULT_ENV_NAMES: EnvNames = {
  db: 'DB',
  kv: 'CACHE',
  email: 'EMAIL',
  emailFrom: 'EMAIL_FROM',
  environment: 'ENVIRONMENT',
  adminToken: 'ADMIN_TOKEN',
  superadminEmails: 'SUPERADMIN_EMAILS',
  stripeSecretKey: 'STRIPE_SECRET_KEY',
  stripeWebhookSecret: 'STRIPE_WEBHOOK_SECRET',
  squareAccessToken: 'SQUARE_ACCESS_TOKEN',
  squareLocationId: 'SQUARE_LOCATION_ID',
  squareWebhookKey: 'SQUARE_WEBHOOK_SIGNATURE_KEY',
  squareEnvironment: 'SQUARE_ENVIRONMENT',
  squareApplicationId: 'SQUARE_APPLICATION_ID',
  squareWebhookUrl: 'SQUARE_WEBHOOK_URL',
}

/** The config after defaults are applied. */
export interface ResolvedConfig<L = unknown, P extends string = string> extends AccountsConfig<L, P> {
  signInRedirect: string
  sessionTtlSec: number
  magicLinkTtlSec: number
  envNames: EnvNames
}

// ---- runtime --------------------------------------------------------------

/** Cloudflare `send_email` binding (see `cloudflare:email`). */
export interface EmailSender {
  send(message: unknown): Promise<void>
}

/**
 * What the module actually reads off a consumer's `env`, resolved through
 * `envNames`. Everything is optional because every path degrades: no KV = no
 * rate limit, no secret = "not configured", no email binding = dev link.
 */
export interface Bindings {
  db?: D1DatabaseLike
  kv?: KVNamespaceLike
  email?: EmailSender
  emailFrom?: string
  environment?: string
  adminToken?: string
  jwtSecret?: string
  superadminEmailsExtra?: string
  stripeSecretKey?: string
  stripeWebhookSecret?: string
  squareAccessToken?: string
  squareLocationId?: string
  squareWebhookKey?: string
  squareEnvironment?: string
  squareApplicationId?: string
  squareWebhookUrl?: string
}

export interface HubSignInIdentity {
  hubSub: string | null
  hubUserId: string | null
  email: string | null
  emailVerified: boolean
  kind: string
  name: string | null
  role: string | null
  scope: string | null
  site: string | null
  orgSlug: string | null
  orgName: string | null
  hubRoomSlug: string | null
  hubTier: string | null
  hubRole: string | null
}

export interface SessionPayload {
  sub: string
  email: string
  hubSub?: string
  hubUserId?: string
  hubOrgSlug?: string
  hubRole?: string
  googleSub?: string
  iat?: number
  exp: number
}

export interface Account {
  id: string
  email: string
  hubSub?: string
  hubUserId?: string
  googleSub?: string
  displayName?: string
  plan: string
  subscriptionStatus?: string
  stripeCustomerId?: string
  stripeSubscriptionId?: string
  squareCustomerId?: string
  squareSubscriptionId?: string
  createdAt: string
  updatedAt: string
}

export interface BillingPatch {
  plan?: string
  subscriptionStatus?: string | null
  stripeCustomerId?: string | null
  stripeSubscriptionId?: string | null
  squareCustomerId?: string | null
  squareSubscriptionId?: string | null
}

/**
 * Who is acting: the platform superadmin (bearer token, or open mode — no
 * account row), or a signed-in account (which may itself be a superadmin by
 * email). `null` = anonymous.
 */
export interface OperatorContext {
  superadmin: boolean
  accountId: string | null
  hubSub?: string | null
  hubUserId?: string | null
}

export interface HubFetcher {
  fetch(input: RequestInfo, init?: RequestInit): Promise<Response>
}

export interface HubTarget {
  origin: string
  fetcher: HubFetcher
}

export interface HubTargetOptions {
  defaultOrigin?: string
  originEnvName?: string
  bindingEnvName?: string
  fallbackBindingEnvNames?: readonly string[]
}

export interface HubPlanFeature {
  entitled: boolean
  needs: string | null
  why: string
}

export interface HubPlanClaim {
  room: string
  tier?: 'house' | 'business' | 'personal' | 'local'
  onPlan: boolean
  features: Record<string, HubPlanFeature>
}

export interface HubEntitlementResult {
  entitled: boolean
  why: string
  needs: string | null
  tier?: string
  hubSub?: string | null
  hubUserId?: string | null
}

export interface AccountEntitlement<L = unknown> {
  entitled: boolean
  why: string
  needs: string | null
  plan: string
  tier: 'house' | 'business' | 'personal' | 'local'
  limits: L
  superadmin: boolean
  hubSub: string | null
  hubUserId: string | null
}

export interface StripeWebhookEvent {
  type: string
  data: { object: any }
}

/**
 * Product hooks for the Stripe webhook. The module owns subscription
 * lifecycle; anything else a product sells through the same endpoint (one-off
 * checkouts, tips, add-ons) arrives here.
 */
export interface WebhookHooks {
  /**
   * Is this `checkout.session.completed` a product checkout rather than a
   * subscription? Consulted only when `mode !== 'subscription'`. Default: no,
   * so any completed checkout carrying an account id upgrades that account.
   */
  isProductCheckout?(session: any): boolean
  /** Every event the module did not consume (including product checkouts). */
  onEvent?(event: StripeWebhookEvent): Promise<void>
}
