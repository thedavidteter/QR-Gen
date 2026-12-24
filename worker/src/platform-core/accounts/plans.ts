/**
 * accounts/plans — plan lookup and the superadmin allowlist.
 *
 * Plans are whatever the consumer configured (`PlansConfig`): the module knows
 * a default (free) plan and a paid plan, and hands a plan's `limits` back
 * without reading inside them. Feature gating is the product's job; this file
 * just answers "which limits apply to this plan id".
 */
import type { HubPlanClaim, HubPlanFeature, PlansConfig } from './types.ts'

/** Limits for a plan id; an unknown / unset plan resolves to the default tier. */
export function limitsFor<L, P extends string>(plans: PlansConfig<L, P>, plan: string | undefined | null): L {
  const def = plan && Object.prototype.hasOwnProperty.call(plans.plans, plan) ? plans.plans[plan as P] : undefined
  return (def ?? plans.plans[plans.defaultPlan]).limits
}

export type EcosystemTier = 'house' | 'business' | 'personal' | 'local'
export const TIERS: readonly EcosystemTier[] = ['house', 'business', 'personal', 'local']

/**
 * Map a product-local plan id (`free` / `pro` / etc.) to the canonical four-tier
 * ecosystem id (`house` / `business` / `personal` / `local`).
 */
export function tierForPlan(
  plan: string | undefined | null,
  opts?: { superadmin?: boolean; hubTier?: EcosystemTier | null; localOnly?: boolean },
): EcosystemTier {
  if (opts?.superadmin) return 'house'
  if (opts?.localOnly) return 'local'
  if (opts?.hubTier && TIERS.includes(opts.hubTier)) return opts.hubTier
  return String(plan || '').trim().toLowerCase() === 'pro' ? 'business' : 'personal'
}

const FEATURE_RE = /^[a-z][a-z0-9-]{0,23}$/

/** Clean a `user.plan` claim from the hub's sign-in response (null when invalid). */
export function cleanHubPlan(raw: unknown): HubPlanClaim | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>
  const f = r.features
  if (!f || typeof f !== 'object' || Array.isArray(f)) return null
  const features: Record<string, HubPlanFeature> = {}
  for (const [k, v] of Object.entries(f as Record<string, unknown>)) {
    if (!FEATURE_RE.test(k) || !v || typeof v !== 'object') continue
    const x = v as Record<string, unknown>
    if (typeof x.entitled !== 'boolean') continue
    features[k] = {
      entitled: x.entitled,
      needs: typeof x.needs === 'string' ? x.needs.slice(0, 24) : null,
      why: typeof x.why === 'string' ? x.why.slice(0, 200) : '',
    }
  }
  const tier = typeof r.tier === 'string' && TIERS.includes(r.tier as EcosystemTier)
    ? (r.tier as EcosystemTier)
    : undefined
  return {
    room: typeof r.room === 'string' ? r.room.slice(0, 64) : '',
    ...(tier ? { tier } : {}),
    onPlan: r.onPlan === true,
    features,
  }
}

/** May a hub-plan claim use the named feature? Fails open when absent or unknown. */
export function hubFeatureAllowed(plan: HubPlanClaim | null | undefined, feature: string): HubPlanFeature {
  const f = plan?.features[feature]
  if (!f) {
    return {
      entitled: true,
      needs: null,
      why: plan ? 'Not on the site’s list, so it stays on.' : 'No plan from identity hub, so everything is on.',
    }
  }
  return f
}

/**
 * Is this email a platform superadmin — on the configured list, or in the
 * comma-separated env extension (staff / test accounts)?
 */
export function isSuperadminEmail(configured: readonly string[], email: string | null | undefined, extra?: string | null): boolean {
  if (!email) return false
  const target = email.trim().toLowerCase()
  const list = [...configured, ...(extra ? extra.split(',') : [])]
  return list.some((e) => e.trim().toLowerCase() === target)
}
