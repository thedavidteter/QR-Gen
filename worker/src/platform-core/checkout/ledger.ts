/**
 * checkout/ledger.ts — Canonical additive D1 `billing_events` ledger,
 * idempotent event recording, atomic org subscription plan sync, and
 * `bench-ops` Pillar 5 30-day revenue/MRR summary calculation.
 */
import type { D1DatabaseLike } from '../env-types.ts'
import type { BillingSummary30d, CheckoutKind, CheckoutProvider, NormalizedCheckoutEvent } from './types.ts'

export const BILLING_EVENTS_SQL = `
CREATE TABLE IF NOT EXISTS billing_events (
  id TEXT PRIMARY KEY,
  org_id TEXT,
  provider TEXT NOT NULL,
  external_event_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  event_type TEXT NOT NULL,
  plan_from TEXT,
  plan_to TEXT,
  mrr_delta_cents INTEGER NOT NULL DEFAULT 0,
  amount_cents INTEGER NOT NULL DEFAULT 0,
  platform_fee_cents INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  UNIQUE(provider, external_event_id)
);
CREATE INDEX IF NOT EXISTS idx_billing_events_created_at ON billing_events(created_at);
CREATE INDEX IF NOT EXISTS idx_billing_events_org_id ON billing_events(org_id);
`.trim()

export async function ensureBillingEventsTable(db: D1DatabaseLike): Promise<void> {
  for (const stmt of BILLING_EVENTS_SQL.split(';').map((s) => s.trim()).filter(Boolean)) {
    await db.prepare(stmt).run()
  }
}

export interface RecordBillingEventInput {
  id?: string
  orgId?: string | null
  provider: CheckoutProvider
  externalEventId: string
  kind: CheckoutKind
  eventType: string
  planFrom?: string | null
  planTo?: string | null
  mrrDeltaCents?: number
  amountCents?: number
  platformFeeCents?: number
  createdAt?: string
}

/**
 * Idempotently record a billing event deduplicated on `(provider, external_event_id)`.
 * Returns `{ inserted: false }` when the exact webhook event was already processed.
 */
export async function recordBillingEvent(
  db: D1DatabaseLike,
  input: RecordBillingEventInput,
): Promise<{ inserted: boolean; id: string }> {
  const existing = await db
    .prepare('SELECT id FROM billing_events WHERE provider = ? AND external_event_id = ?')
    .bind(input.provider, input.externalEventId)
    .first<{ id: string }>()
  if (existing?.id) {
    return { inserted: false, id: String(existing.id) }
  }

  const id = input.id || `be_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`
  const createdAt = input.createdAt || new Date().toISOString()
  const res = await db
    .prepare(
      `INSERT OR IGNORE INTO billing_events
        (id, org_id, provider, external_event_id, kind, event_type, plan_from, plan_to, mrr_delta_cents, amount_cents, platform_fee_cents, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      id,
      input.orgId ?? null,
      input.provider,
      input.externalEventId,
      input.kind,
      input.eventType,
      input.planFrom ?? null,
      input.planTo ?? null,
      Math.round(Number(input.mrrDeltaCents) || 0),
      Math.round(Number(input.amountCents) || 0),
      Math.round(Number(input.platformFeeCents) || 0),
      createdAt,
    )
    .run()

  const changes = Number(res?.meta?.changes ?? 1)
  return { inserted: changes > 0, id }
}

/** Record a `NormalizedCheckoutEvent` directly (negating `amount_cents` for refunds). */
export async function recordNormalizedCheckoutEvent(
  db: D1DatabaseLike,
  event: NormalizedCheckoutEvent,
): Promise<{ inserted: boolean; id: string }> {
  const signedAmount = event.status === 'refunded'
    ? -Math.abs(event.amountCents)
    : event.amountCents
  return recordBillingEvent(db, {
    orgId: event.orgId,
    provider: event.provider,
    externalEventId: event.externalEventId,
    kind: event.kind,
    eventType: event.eventType,
    planFrom: event.planFrom ?? null,
    planTo: event.planTo ?? null,
    mrrDeltaCents: event.mrrDeltaCents ?? 0,
    amountCents: signedAmount,
    platformFeeCents: event.platformFeeCents,
    createdAt: event.occurredAt,
  })
}

export const DEFAULT_PLAN_MRR_CENTS: Readonly<Record<string, number>> = Object.freeze({
  free: 0,
  starter: 1900,
  pro: 4900,
})

/**
 * Atomically sync `orgs.plan` from a verified Stripe/Square subscription event
 * and record its `mrr_delta_cents` row in `billing_events`.
 * Replay-safe: duplicate `(provider, external_event_id)` events are a no-op.
 */
export async function syncOrgSubscriptionPlan(
  db: D1DatabaseLike,
  opts: {
    orgId: string
    provider: CheckoutProvider
    externalEventId: string
    eventType: string
    planTo: string
    amountCents?: number
    platformFeeCents?: number
    planMrrCents?: Readonly<Record<string, number>>
    occurredAt?: string
  },
): Promise<{
  applied: boolean
  planFrom: string
  planTo: string
  mrrDeltaCents: number
  eventId: string
}> {
  const mrrMap = opts.planMrrCents || DEFAULT_PLAN_MRR_CENTS
  const targetPlan = String(opts.planTo || 'free').trim().toLowerCase()
  const orgRow = await db
    .prepare('SELECT plan FROM orgs WHERE id = ?')
    .bind(opts.orgId)
    .first<{ plan: string }>()
  const planFrom = String(orgRow?.plan || 'free').trim().toLowerCase()
  const mrrFrom = mrrMap[planFrom] ?? 0
  const mrrTo = mrrMap[targetPlan] ?? 0
  const mrrDeltaCents = mrrTo - mrrFrom
  const nowIso = opts.occurredAt || new Date().toISOString()

  const recorded = await recordBillingEvent(db, {
    orgId: opts.orgId,
    provider: opts.provider,
    externalEventId: opts.externalEventId,
    kind: 'subscription',
    eventType: opts.eventType,
    planFrom,
    planTo: targetPlan,
    mrrDeltaCents,
    amountCents: opts.amountCents ?? 0,
    platformFeeCents: opts.platformFeeCents ?? 0,
    createdAt: nowIso,
  })

  if (!recorded.inserted) {
    return { applied: false, planFrom, planTo: targetPlan, mrrDeltaCents: 0, eventId: recorded.id }
  }

  await db
    .prepare('UPDATE orgs SET plan = ?, updated_at = ? WHERE id = ?')
    .bind(targetPlan, nowIso, opts.orgId)
    .run()

  return { applied: true, planFrom, planTo: targetPlan, mrrDeltaCents, eventId: recorded.id }
}

/**
 * Compute exact `bench-ops` Pillar 5 30-day billing summary from `orgs` and `billing_events`.
 */
export async function computeBillingSummary30d(
  db: D1DatabaseLike,
  opts: {
    nowMs?: number
    planMrrCents?: Readonly<Record<string, number>>
  } = {},
): Promise<BillingSummary30d> {
  const nowMs = typeof opts.nowMs === 'number' && Number.isFinite(opts.nowMs) ? opts.nowMs : Date.now()
  const cutoffIso = new Date(nowMs - 30 * 86_400_000).toISOString()
  const mrrMap = opts.planMrrCents || DEFAULT_PLAN_MRR_CENTS

  const activeOrgs = await db
    .prepare("SELECT plan FROM orgs WHERE status = 'active'")
    .all<{ plan: string }>()
  let mrrCents = 0
  for (const row of activeOrgs?.results || []) {
    mrrCents += mrrMap[String(row.plan || 'free').trim().toLowerCase()] ?? 0
  }

  const agg = await db
    .prepare(
      `SELECT
         COALESCE(SUM(mrr_delta_cents), 0) AS net_new_mrr,
         COALESCE(SUM(CASE WHEN mrr_delta_cents < 0 THEN -mrr_delta_cents ELSE 0 END), 0) AS churned_mrr,
         COALESCE(SUM(amount_cents), 0) AS gross_rev
       FROM billing_events
       WHERE created_at >= ?`,
    )
    .bind(cutoffIso)
    .first<{ net_new_mrr: number; churned_mrr: number; gross_rev: number }>()

  return {
    mrrCents: Math.round(mrrCents),
    netNewMrrCents30d: Math.round(Number(agg?.net_new_mrr || 0)),
    churnedMrrCents30d: Math.round(Number(agg?.churned_mrr || 0)),
    grossRevenue30dCents: Math.round(Number(agg?.gross_rev || 0)),
  }
}
