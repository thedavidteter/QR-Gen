/**
 * accounts/entitlement — fail-open hub plan checks and unified account entitlement.
 *
 * Keeps the single-caller contract with the hub's `GET /api/v1/_plans/entitled`
 * while consistently surfacing the canonical hub user identity (`hubSub` / `hubUserId`)
 * alongside local account plans and four-tier ecosystem mapping.
 */
import type {
  Account, AccountEntitlement, HubEntitlementResult, HubPlanClaim, HubTarget, PlansConfig, SessionPayload,
} from './types.ts'
import { TIERS, hubFeatureAllowed, limitsFor, tierForPlan, type EcosystemTier } from './plans.ts'

function cleanId(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const s = v.trim()
  return s ? s : null
}

/**
 * Ask the hub's `GET /api/v1/_plans/entitled?feature=...` endpoint whether a
 * room/bearer is entitled to a feature. Fails open unless the hub explicitly
 * responds with `entitled: false`.
 */
export async function checkHubEntitlement(
  target: HubTarget | null,
  token: string,
  feature: string,
  opts?: {
    ignoreTokenPrefixes?: readonly string[]
    hubSub?: string | null
    hubUserId?: string | null
  },
): Promise<HubEntitlementResult> {
  const fallbackHub = cleanId(opts?.hubSub) || cleanId(opts?.hubUserId)
  const open = (why: string, tier?: string, hubId: string | null = fallbackHub): HubEntitlementResult => ({
    entitled: true,
    why,
    needs: null,
    ...(tier ? { tier } : {}),
    ...(hubId ? { hubSub: hubId, hubUserId: hubId } : {}),
  })
  const ignored = (opts?.ignoreTokenPrefixes || []).some((p) => token.startsWith(p))
  if (!target || !token || ignored || token.length > 4096) {
    return open('No identity hub room to ask.')
  }
  try {
    const res = await target.fetcher.fetch(
      target.origin + '/api/v1/_plans/entitled?feature=' + encodeURIComponent(feature),
      { headers: { authorization: 'Bearer ' + token } },
    )
    if (!res.ok) return open('The plan check is not available, so nothing is switched off.')
    const j = (await res.json().catch(() => null)) as {
      entitled?: unknown
      why?: unknown
      needs?: unknown
      tier?: unknown
      hubSub?: unknown
      hubUserId?: unknown
      hub_sub?: unknown
      user_id?: unknown
      sub?: unknown
    } | null
    const tier = typeof j?.tier === 'string' && j.tier ? j.tier : undefined
    const hubId = cleanId(j?.hubSub ?? j?.hubUserId ?? j?.hub_sub ?? j?.user_id ?? j?.sub) || fallbackHub
    if (!j || j.entitled !== false) {
      return open(typeof j?.why === 'string' ? j.why : 'On the plan.', tier, hubId)
    }
    return {
      entitled: false,
      why: typeof j.why === 'string' ? j.why : 'Needs Business (Pro).',
      needs: typeof j.needs === 'string' ? j.needs : 'pro',
      ...(tier ? { tier } : {}),
      ...(hubId ? { hubSub: hubId, hubUserId: hubId } : {}),
    }
  } catch {
    return open('The plan check could not be reached, so nothing is switched off.')
  }
}

/**
 * Resolve unified entitlement + canonical hub user identity (`hubSub` / `hubUserId`)
 * for an account/session/hub-plan combination.
 */
export function resolveAccountEntitlement<L, P extends string>(opts: {
  plans: PlansConfig<L, P>
  account?: Pick<Account, 'plan' | 'hubSub' | 'hubUserId'> | null
  session?: Pick<SessionPayload, 'hubSub' | 'hubUserId'> | null
  superadmin?: boolean
  feature?: string
  hubPlan?: HubPlanClaim | null
  hubResult?: HubEntitlementResult | null
  localOnly?: boolean
}): AccountEntitlement<L> {
  const plan = opts.account?.plan || opts.plans.defaultPlan
  const limits = limitsFor(opts.plans, plan)
  const superadmin = !!opts.superadmin
  const hubSub =
    cleanId(opts.hubResult?.hubSub) ||
    cleanId(opts.hubResult?.hubUserId) ||
    cleanId(opts.account?.hubSub) ||
    cleanId(opts.account?.hubUserId) ||
    cleanId(opts.session?.hubSub) ||
    cleanId(opts.session?.hubUserId) ||
    null

  const rawTier = opts.hubResult?.tier || opts.hubPlan?.tier || null
  const hubTier = rawTier && TIERS.includes(rawTier as EcosystemTier) ? (rawTier as EcosystemTier) : null
  const tier = tierForPlan(plan, { superadmin, hubTier, localOnly: opts.localOnly })

  let entitled = true
  let why = 'On the plan.'
  let needs: string | null = null

  if (!superadmin) {
    if (opts.hubResult && opts.hubResult.entitled === false) {
      entitled = false
      why = opts.hubResult.why
      needs = opts.hubResult.needs
    } else if (opts.hubPlan && opts.feature) {
      const f = hubFeatureAllowed(opts.hubPlan, opts.feature)
      entitled = f.entitled
      why = f.why
      needs = f.needs
    } else if (opts.hubResult) {
      entitled = opts.hubResult.entitled
      why = opts.hubResult.why
      needs = opts.hubResult.needs
    }
  }

  return {
    entitled,
    why,
    needs,
    plan,
    tier,
    limits,
    superadmin,
    hubSub,
    hubUserId: hubSub,
  }
}
