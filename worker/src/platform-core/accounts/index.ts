/**
 * accounts — a vendorable accounts seam for a Cloudflare Worker.
 *
 *   magic-link sign-in · HS256 JWT session cookie · plan gates ·
 *   Stripe subscription Checkout + Billing Portal · Square subscription
 *   checkout + a manage page's routes · the webhooks that drive plan state · a superadmin allowlist · fail-closed production gates
 *
 * Zero dependencies (Web Crypto, fetch, D1, KV). Copy this folder into a
 * Worker, call `createAccounts(config)` once at module scope, mount
 * `handleRequest` in the router, apply `renderSchema(...)` as a migration,
 * set the secrets. Every table, cookie, route and KV key is derived from the
 * config, so two products on one Cloudflare account never collide.
 *
 * See README.md in this folder for the contract, and for the one rule that
 * matters: a consumer never edits its copy.
 */
import type {
  Account, AccountEntitlement, AccountsConfig, Bindings, HubEntitlementResult, HubFetcher, HubPlanClaim,
  HubPlanFeature, HubSignInIdentity, HubTarget, HubTargetOptions, OperatorContext, PlanDef, ResolvedConfig,
  SessionPayload, WebhookHooks,
} from './types.ts'
import {
  AUTH_MIN_IAT_KEY, DEFAULT_SESSION_TTL_SEC, bearerToken, clearCookie, consumeMagicToken, currentSession, devLinkAllowed,
  formatClearCookie, formatSessionCookie, isAdminAuthorized, minValidIat, mintMagicToken, openModeAllowed, rateLimit,
  readBearerOrCookieToken, readBindings, readCookie, readSessionToken, resolveConfig, revokeSessionsBefore, sessionCookie, signSession,
  timingSafeEqual, verifySession, verifySessionRequest,
} from './auth.ts'
import { TIERS, cleanHubPlan, hubFeatureAllowed, isSuperadminEmail, limitsFor, tierForPlan, type EcosystemTier } from './plans.ts'
import { checkHubEntitlement, resolveAccountEntitlement } from './entitlement.ts'
import {
  DEFAULT_HUB_ORIGIN, HUB_STATE_TTL_SEC, buildHubAuthorizeUrl, exchangeHubCode, extractHubIdentity,
  fetchHubUserInfo, finishHubSignIn, finishStatelessHubSignIn, hubStateCookie, hubTarget, parseHubStateCookie,
  registerHubClient, resolveHubTarget, startHubSignIn, startStatelessHubSignIn, verifyStatelessHubSession,
  type HubUser, type NormalizedHubIdentity, type StatelessHubOptions,
} from './hub.ts'
import {
  DEFAULT_GOOGLE_SCOPE, GOOGLE_AUTH_URL, GOOGLE_STATE_TTL_SEC, GOOGLE_TOKEN_URL,
  buildGoogleAuthorizeUrl, exchangeGoogleCode, finishGoogleSignIn, googleCallbackUrl,
  googleStateCookie, parseGoogleIdTokenClaims, parseGoogleStateCookie, resolveGoogleClient,
  startGoogleSignIn, verifyGoogleIdTokenClaims,
  type GoogleCallbackOptions, type GoogleClaimCheck, type GoogleIdTokenClaims,
  type NormalizedGoogleIdentity, type ResolvedGoogleClient,
} from './google.ts'
import { AccountNotFoundError, AccountsStore, GoogleLinkConflictError, HubLinkConflictError, UnverifiedEmailError } from './store.ts'
import { StripeBilling } from './stripe.ts'
import { SquareBilling } from './square.ts'
import { sendMagicLink } from './email.ts'
import { handleAccountsRequest } from './routes.ts'
import { renderGoogleUpgrade, renderHubUpgrade, renderSchema, renderSquareUpgrade } from './schema.ts'

export type {
  Account, AccountEntitlement, AccountsConfig, Bindings, BillingPatch, EmailSender, EnvNames, GoogleSignInOptions,
  HubEntitlementResult, HubFetcher, HubPlanClaim, HubPlanFeature, HubSignInIdentity, HubTarget, HubTargetOptions,
  OperatorContext, PlanDef, PlansConfig, ResolvedConfig, SessionPayload, StripeWebhookEvent, WebhookHooks,
} from './types.ts'
export type { EcosystemTier } from './plans.ts'
export type { HubUser, NormalizedHubIdentity, StatelessHubOptions } from './hub.ts'
export type {
  GoogleCallbackOptions, GoogleClaimCheck, GoogleIdTokenClaims, NormalizedGoogleIdentity, ResolvedGoogleClient,
} from './google.ts'
export { DEFAULT_ENV_NAMES } from './types.ts'
export { AccountsStore, HubLinkConflictError, GoogleLinkConflictError, UnverifiedEmailError, AccountNotFoundError } from './store.ts'
export { StripeBilling } from './stripe.ts'
export type { BillingUrls, StripeCheckoutResult } from './stripe.ts'
export { SquareBilling, squareStatus, paymentRef, readPaymentRef } from './square.ts'
export type { SquareCard, SquareSubscription, SquareWebhookEvent } from './square.ts'
export { renderSchema, renderSquareUpgrade, renderHubUpgrade, renderGoogleUpgrade } from './schema.ts'
export type { SchemaOptions } from './schema.ts'
export {
  AUTH_MIN_IAT_KEY, DEFAULT_SESSION_TTL_SEC, signSession, verifySession, timingSafeEqual, bearerToken, b64url, b64urlToBytes,
  devLinkAllowed, openModeAllowed, isAdminAuthorized, formatSessionCookie, formatClearCookie, readCookie,
  readBearerOrCookieToken, verifySessionRequest, minValidIat, revokeSessionsBefore,
} from './auth.ts'
export { TIERS, limitsFor, tierForPlan, cleanHubPlan, hubFeatureAllowed, isSuperadminEmail } from './plans.ts'
export { checkHubEntitlement, resolveAccountEntitlement } from './entitlement.ts'
export {
  DEFAULT_HUB_ORIGIN, HUB_STATE_TTL_SEC, resolveHubTarget, hubTarget, hubStateCookie, parseHubStateCookie,
  registerHubClient, buildHubAuthorizeUrl, exchangeHubCode, fetchHubUserInfo, extractHubIdentity,
  startHubSignIn, finishHubSignIn, startStatelessHubSignIn, finishStatelessHubSignIn, verifyStatelessHubSession,
} from './hub.ts'
export {
  DEFAULT_GOOGLE_SCOPE, GOOGLE_AUTH_URL, GOOGLE_STATE_TTL_SEC, GOOGLE_TOKEN_URL,
  resolveGoogleClient, googleCallbackUrl, googleStateCookie, parseGoogleStateCookie,
  buildGoogleAuthorizeUrl, parseGoogleIdTokenClaims, verifyGoogleIdTokenClaims,
  exchangeGoogleCode, startGoogleSignIn, finishGoogleSignIn,
} from './google.ts'

export interface Accounts<L, P extends string> {
  config: ResolvedConfig<L, P>
  plans: Record<P, PlanDef<L>>

  /** The bindings the module reads off `env`, resolved by configured name. */
  bindings(env: object): Bindings

  // ---- production gates + the admin bearer ----
  devLinkAllowed(env: object): boolean
  openModeAllowed(env: object): boolean
  isAdminAuthorized(request: Request, env: object): boolean

  // ---- sessions ----
  signSession(secret: string, payload: SessionPayload): Promise<string>
  verifySession(secret: string, token: string): Promise<SessionPayload | null>
  mintMagicToken(env: object, email: string, ttlSec?: number): Promise<string>
  consumeMagicToken(env: object, token: string): Promise<string | null>
  sessionCookie(token: string, secure: boolean, maxAgeSec?: number): string
  clearCookie(secure: boolean): string
  readSessionToken(request: Request): string
  currentSession(request: Request, env: object): Promise<SessionPayload | null>
  minValidIat(env: object, scopeKey?: string): Promise<number>
  revokeSessionsBefore(env: object, scopeKey?: string, nowSec?: number): Promise<number>
  /** Fixed-window KV counter under `${kvPrefix}rl:<bucket>`; fails open without KV. */
  rateLimit(env: object, bucket: string, limit: number, windowSec: number): Promise<boolean>

  // ---- plans + superadmin + entitlements ----
  limitsFor(plan: string | undefined | null): L
  /** `extra` is the comma-separated env extension (already read off env by `isSuperadmin`). */
  isSuperadminEmail(email: string | null | undefined, extra?: string | null): boolean
  isSuperadmin(email: string | null | undefined, env: object): boolean
  hubEntitlement(
    env: object,
    token: string,
    feature: string,
    opts?: { ignoreTokenPrefixes?: readonly string[]; hubSub?: string | null; hubUserId?: string | null; requireBinding?: boolean },
  ): Promise<HubEntitlementResult>
  entitlementFor(request: Request, env: object, feature?: string): Promise<AccountEntitlement<L>>

  // ---- identity for a request ----
  /**
   * Admin bearer / open mode → `{ superadmin: true, accountId: null, hubSub: null, hubUserId: null }`;
   * a session → `{ superadmin: <by email>, accountId, hubSub, hubUserId }`; otherwise null.
   */
  operatorContext(request: Request, env: object): Promise<OperatorContext | null>

  // ---- services ----
  store(env: object): AccountsStore
  stripe(env: object): StripeBilling
  square(env: object): SquareBilling
  sendMagicLink(env: object, email: string, link: string): Promise<{ sent: boolean; devLink?: string }>

  // ---- HTTP ----
  /** The module's routes under `routePrefix`; null when the path is not one of them. */
  handleRequest(request: Request, env: object, pathname: string, hooks?: WebhookHooks): Promise<Response | null>

  // ---- schema ----
  /** The migration SQL for this config's `tablePrefix`. */
  renderSchema(ownedResources?: readonly string[]): string
}

export function createAccounts<L, P extends string>(config: AccountsConfig<L, P>): Accounts<L, P> {
  const cfg = resolveConfig<L, P>(config as ResolvedConfig<L, P>)
  const b = (env: object) => readBindings(cfg, env)
  const store = (env: object): AccountsStore => {
    const db = b(env).db
    if (!db) throw new Error(`accounts: no D1 binding at env.${cfg.envNames.db}`)
    return new AccountsStore(db, cfg.tablePrefix, cfg.plans.defaultPlan, cfg.plans.paidPlan)
  }
  const stripe = (env: object): StripeBilling => {
    const x = b(env)
    return new StripeBilling(x.stripeSecretKey || '', x.stripeWebhookSecret || '', cfg.stripe)
  }
  const square = (env: object): SquareBilling => {
    const x = b(env)
    return new SquareBilling(
      x.squareAccessToken || '', x.squareWebhookKey || '', x.squareLocationId || '',
      x.squareEnvironment || 'production', x.squareApplicationId || ''
    )
  }
  const isSuper = (email: string | null | undefined, extra?: string | null) => isSuperadminEmail(cfg.superadminEmails, email, extra)
  const bindingTarget = (env: object, requireBinding = false): HubTarget | null => {
    if (!requireBinding) return hubTarget(cfg, env)
    const hub = cfg.hub
    if (!hub) return null
    const candidates = [hub.bindingEnvName || 'HUB', ...(hub.fallbackBindingEnvNames || [])]
    const e = (env || {}) as Record<string, unknown>
    const hasBinding = candidates.some((name) => {
      const val = e[name] as { fetch?: unknown } | undefined
      return !!(val && typeof val.fetch === 'function')
    })
    return hasBinding ? hubTarget(cfg, env) : null
  }

  return {
    config: cfg,
    plans: cfg.plans.plans,
    bindings: b,

    devLinkAllowed: (env) => devLinkAllowed(b(env)),
    openModeAllowed: (env) => openModeAllowed(b(env)),
    isAdminAuthorized: (request, env) => isAdminAuthorized(request, b(env)),

    signSession,
    verifySession,
    mintMagicToken: (env, email, ttlSec) => mintMagicToken(cfg, b(env), email, ttlSec),
    consumeMagicToken: (env, token) => consumeMagicToken(cfg, b(env), token),
    sessionCookie: (token, secure, maxAgeSec) => sessionCookie(cfg, token, secure, maxAgeSec),
    clearCookie: (secure) => clearCookie(cfg, secure),
    readSessionToken: (request) => readSessionToken(cfg, request),
    currentSession: (request, env) => currentSession(cfg, b(env), request),
    minValidIat: (env, scopeKey) => minValidIat(cfg, b(env), scopeKey),
    revokeSessionsBefore: (env, scopeKey, nowSec) => revokeSessionsBefore(cfg, b(env), scopeKey, nowSec),
    rateLimit: (env, bucket, limit, windowSec) => rateLimit(cfg, b(env), bucket, limit, windowSec),

    limitsFor: (plan) => limitsFor(cfg.plans, plan),
    isSuperadminEmail: isSuper,
    isSuperadmin: (email, env) => isSuper(email, b(env).superadminEmailsExtra),
    hubEntitlement: (env, token, feature, opts) =>
      checkHubEntitlement(bindingTarget(env, opts?.requireBinding), token, feature, opts),
    entitlementFor: async (request, env, feature) => {
      const x = b(env)
      const tok = bearerToken(request)
      if (x.adminToken && timingSafeEqual(tok, x.adminToken)) {
        return resolveAccountEntitlement({
          plans: cfg.plans,
          account: { plan: cfg.plans.paidPlan },
          superadmin: true,
          feature,
        })
      }
      const rawSessionToken = readSessionToken(cfg, request)
      const session = await currentSession(cfg, x, request)
      if (!session && !rawSessionToken && isAdminAuthorized(request, x)) {
        return resolveAccountEntitlement({
          plans: cfg.plans,
          account: { plan: cfg.plans.paidPlan },
          superadmin: true,
          feature,
        })
      }
      let account: Account | null = null
      if (session && x.db) {
        try { account = await store(env).getById(session.sub) } catch { account = null }
      }
      const roleLower = typeof session?.hubRole === 'string' ? session.hubRole.trim().toLowerCase() : ''
      const restrictedHubRole = !!roleLower && !['operator', 'exec', 'admin', 'owner'].includes(roleLower)
      const superadmin = session && !restrictedHubRole
        ? isSuper(account?.email || session.email, x.superadminEmailsExtra)
        : false
      const hubResult = feature && tok ? await checkHubEntitlement(bindingTarget(env, true), tok, feature, {
        hubSub: account?.hubSub ?? session?.hubSub ?? session?.hubUserId ?? null,
      }) : null
      return resolveAccountEntitlement({
        plans: cfg.plans,
        account,
        session,
        superadmin,
        feature,
        hubResult,
      })
    },

    operatorContext: async (request, env) => {
      const x = b(env)
      const tok = bearerToken(request)
      if (x.adminToken && timingSafeEqual(tok, x.adminToken)) {
        return { superadmin: true, accountId: null, hubSub: null, hubUserId: null }
      }
      const rawSessionToken = readSessionToken(cfg, request)
      const session = await currentSession(cfg, x, request)
      // A superadmin email is a platform superadmin too, authenticated by its
      // session rather than the admin token.
      if (session) {
        let hubId = session.hubSub ?? session.hubUserId ?? null
        if (!hubId && x.db) {
          try {
            const acct = await store(env).getById(session.sub)
            hubId = acct?.hubSub ?? acct?.hubUserId ?? null
          } catch { /* best-effort */ }
        }
        const roleLower = typeof session.hubRole === 'string' ? session.hubRole.trim().toLowerCase() : ''
        const restrictedHubRole = !!roleLower && !['operator', 'exec', 'admin', 'owner'].includes(roleLower)
        return {
          superadmin: !restrictedHubRole && isSuper(session.email, x.superadminEmailsExtra),
          accountId: session.sub,
          hubSub: hubId,
          hubUserId: hubId,
        }
      }
      if (!rawSessionToken && isAdminAuthorized(request, x)) {
        return { superadmin: true, accountId: null, hubSub: null, hubUserId: null }
      }
      return null
    },

    store,
    stripe,
    square,
    sendMagicLink: (env, email, link) => sendMagicLink(cfg, b(env), email, link),

    handleRequest: async (request, env, pathname, hooks) => {
      if (!pathname.startsWith(cfg.routePrefix + '/')) return null
      return handleAccountsRequest(request, pathname, { cfg, env, b: b(env), store: store(env), stripe: stripe(env), square: square(env), hooks })
    },

    renderSchema: (ownedResources) => renderSchema({ tablePrefix: cfg.tablePrefix, ownedResources }),
  }
}
