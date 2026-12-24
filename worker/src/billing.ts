import {
  computeBillingSummary30d,
  createCartCheckout,
  handleCheckoutWebhook,
  recordNormalizedCheckoutEvent,
  syncOrgSubscriptionPlan,
} from './platform-core/checkout/index.ts';
import type { CheckoutLineItem } from './platform-core/checkout/types.ts';
import type { D1DatabaseLike } from './platform-core/env-types.ts';

export const BILLING_APP_SLUG = 'qr-gen';

export const QR_GEN_PLAN_MRR_CENTS: Readonly<Record<string, number>> = Object.freeze({
  free: 0,
  starter: 1900,
  pro: 2900,
  business: 4900,
});

const PLAN_LABELS: Readonly<Record<string, string>> = Object.freeze({
  starter: 'QR Studio Starter (Monthly)',
  pro: 'QR Studio Pro (Monthly)',
  business: 'Set & Signal Business (Monthly)',
});

export interface BillingEnv {
  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  SQUARE_ACCESS_TOKEN?: string;
  SQUARE_LOCATION_ID?: string;
  SQUARE_WEBHOOK_SIGNATURE_KEY?: string;
  SQUARE_WEBHOOK_URL?: string;
  SQUARE_ENV?: string;
  PUBLIC_ORIGIN?: string;
}

export function hasCheckoutProvider(env: BillingEnv): boolean {
  const hasStripe = Boolean(String(env.STRIPE_SECRET_KEY || '').trim());
  const hasSquare = Boolean(
    String(env.SQUARE_ACCESS_TOKEN || '').trim() &&
      String(env.SQUARE_LOCATION_ID || '').trim(),
  );
  return hasStripe || hasSquare;
}

export function pickCheckoutProvider(
  env: BillingEnv,
  requested?: unknown,
): 'stripe' | 'square' | null {
  const pref = String(requested || '').trim().toLowerCase();
  const hasStripe = Boolean(String(env.STRIPE_SECRET_KEY || '').trim());
  const hasSquare = Boolean(
    String(env.SQUARE_ACCESS_TOKEN || '').trim() &&
      String(env.SQUARE_LOCATION_ID || '').trim(),
  );
  if (pref === 'stripe') return hasStripe ? 'stripe' : null;
  if (pref === 'square') return hasSquare ? 'square' : null;
  if (hasStripe) return 'stripe';
  if (hasSquare) return 'square';
  return null;
}

export async function ensureOrgRow(db: D1DatabaseLike, orgId: string): Promise<void> {
  const cleanId = String(orgId || '').trim();
  if (!cleanId) return;
  const now = new Date().toISOString();
  await db
    .prepare(
      "INSERT OR IGNORE INTO orgs (id, plan, status, created_at, updated_at) VALUES (?, 'free', 'active', ?, ?)",
    )
    .bind(cleanId, now, now)
    .run();
}

export async function getOrgPlan(
  db: D1DatabaseLike,
  orgId: string,
): Promise<{ plan: string; status: string }> {
  try {
    const row = await db
      .prepare('SELECT plan, status FROM orgs WHERE id = ? LIMIT 1')
      .bind(orgId)
      .first<{ plan: string; status: string }>();
    if (!row) return { plan: 'free', status: 'active' };
    return {
      plan: String(row.plan || 'free').trim().toLowerCase() || 'free',
      status: String(row.status || 'active').trim().toLowerCase() || 'active',
    };
  } catch {
    return { plan: 'free', status: 'active' };
  }
}

export async function isPaidOrg(db: D1DatabaseLike, orgId: string): Promise<boolean> {
  const info = await getOrgPlan(db, orgId);
  return info.status === 'active' && info.plan !== 'free';
}

function safeRedirectUrl(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  try {
    const u = new URL(raw.trim());
    if (u.protocol === 'https:') return u.toString();
    if (
      u.protocol === 'http:' &&
      ['localhost', '127.0.0.1', '::1', '[::1]'].includes(u.hostname.toLowerCase())
    ) {
      return u.toString();
    }
  } catch {
    // fallback
  }
  return fallback;
}

export async function startBillingCheckout(
  db: D1DatabaseLike,
  env: BillingEnv,
  opts: {
    orgId: string;
    accountId?: string | null;
    body: Record<string, unknown>;
    publicOrigin: string;
    fetcher?: typeof fetch;
  },
): Promise<{ status: number; body: Record<string, unknown> }> {
  const provider = pickCheckoutProvider(env, opts.body.provider);
  if (!provider) {
    return { status: 503, body: { error: 'billing_not_configured' } };
  }

  await ensureOrgRow(db, opts.orgId);

  const origin = opts.publicOrigin.replace(/\/+$/, '');
  const rawItems = opts.body.items;
  let items: CheckoutLineItem[];
  let planMeta: Record<string, string> = {};
  let label = 'QR Studio Checkout';
  let orderId =
    typeof opts.body.orderId === 'string' && opts.body.orderId.trim()
      ? opts.body.orderId.trim().slice(0, 96)
      : '';

  if (Array.isArray(rawItems) && rawItems.length > 0) {
    items = [];
    for (const entry of rawItems) {
      if (!entry || typeof entry !== 'object') {
        return { status: 400, body: { error: 'invalid_line_item' } };
      }
      const item = entry as Record<string, unknown>;
      const name = typeof item.name === 'string' ? item.name.trim() : '';
      const unitAmountCents = Number(item.unitAmountCents);
      const quantity = Number(item.quantity ?? 1);
      if (
        !name ||
        !Number.isInteger(unitAmountCents) ||
        unitAmountCents <= 0 ||
        !Number.isInteger(quantity) ||
        quantity <= 0
      ) {
        return { status: 400, body: { error: 'invalid_line_item' } };
      }
      items.push({
        sku: typeof item.sku === 'string' && item.sku.trim() ? item.sku.trim() : undefined,
        name,
        description:
          typeof item.description === 'string' && item.description.trim()
            ? item.description.trim()
            : undefined,
        unitAmountCents,
        quantity,
      });
    }
    if (!orderId) orderId = `ord_${opts.orgId}_${Date.now()}`;
  } else {
    const plan = String(opts.body.plan || 'pro').trim().toLowerCase();
    if (!(plan in PLAN_LABELS) || !(plan in QR_GEN_PLAN_MRR_CENTS)) {
      return { status: 400, body: { error: 'invalid_plan' } };
    }
    const unitAmountCents = QR_GEN_PLAN_MRR_CENTS[plan];
    items = [
      {
        sku: `qr-gen-${plan}`,
        name: PLAN_LABELS[plan],
        unitAmountCents,
        quantity: 1,
      },
    ];
    label = `QR Studio ${plan.toUpperCase()} Plan`;
    planMeta = { plan, plan_to: plan, billing_kind: 'subscription' };
    if (!orderId) orderId = `sub_${opts.orgId}_${plan}_${Date.now()}`;
  }

  const extraMeta: Record<string, string> = { ...planMeta };
  if (opts.body.metadata && typeof opts.body.metadata === 'object' && !Array.isArray(opts.body.metadata)) {
    for (const [k, v] of Object.entries(opts.body.metadata as Record<string, unknown>)) {
      if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
        extraMeta[k] = String(v);
      }
    }
  }

  const res = await createCartCheckout(
    {
      provider,
      appSlug: BILLING_APP_SLUG,
      orderId,
      orgId: opts.orgId,
      accountId: opts.accountId || undefined,
      currency: typeof opts.body.currency === 'string' ? opts.body.currency : 'usd',
      items,
      successUrl: safeRedirectUrl(opts.body.successUrl, `${origin}/?paid=1`),
      cancelUrl: safeRedirectUrl(opts.body.cancelUrl, `${origin}/?canceled=1`),
      customerEmail:
        typeof opts.body.customerEmail === 'string' && opts.body.customerEmail.trim()
          ? opts.body.customerEmail.trim()
          : undefined,
      automaticTax: Boolean(opts.body.automaticTax),
      label,
      metadata: extraMeta,
      stripeSecretKey: env.STRIPE_SECRET_KEY,
      squareAccessToken: env.SQUARE_ACCESS_TOKEN,
      squareLocationId: env.SQUARE_LOCATION_ID,
      squareSandbox: String(env.SQUARE_ENV || '').trim().toLowerCase() === 'sandbox',
    },
    opts.fetcher ?? fetch,
  );

  if (!res.ok || !res.url) {
    return {
      status: res.status || 502,
      body: {
        ok: false,
        error: res.error || 'checkout_failed',
        originTag: res.originTag,
      },
    };
  }

  return {
    status: 200,
    body: {
      ok: true,
      provider: res.provider,
      url: res.url,
      sessionId: res.sessionId,
      orderId: res.orderId,
      totalCents: res.totalCents,
      originTag: res.originTag,
    },
  };
}

export async function processBillingWebhook(
  request: Request,
  db: D1DatabaseLike | undefined,
  env: BillingEnv,
  provider: 'stripe' | 'square',
  publicOrigin: string,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const origin = publicOrigin.replace(/\/+$/, '');
  const result = await handleCheckoutWebhook({
    provider,
    request,
    stripeWebhookSecret: env.STRIPE_WEBHOOK_SECRET || '',
    squareWebhookKey: env.SQUARE_WEBHOOK_SIGNATURE_KEY || '',
    squareNotificationUrl: env.SQUARE_WEBHOOK_URL || `${origin}/v1/webhooks/square`,
    defaultAppSlug: BILLING_APP_SLUG,
  });

  if (!result.ok) {
    return { status: result.status, body: { ok: false, error: result.error } };
  }
  if (!db) {
    return { status: 503, body: { error: 'database_unavailable' } };
  }
  if (result.ignored || !result.event) {
    return { status: 200, body: { ok: true, ignored: true } };
  }

  const ev = result.event;
  if (ev.orgId) {
    await ensureOrgRow(db, ev.orgId);
  }

  const rawObj = ((ev.raw as Record<string, any>)?.data?.object || {}) as Record<string, any>;
  const rawMeta = (rawObj.metadata ||
    rawObj.order?.metadata ||
    rawObj.payment?.metadata ||
    rawObj.subscription?.metadata ||
    {}) as Record<string, any>;
  const rawPlan = String(ev.planTo || rawMeta.plan_to || rawMeta.plan || '')
    .trim()
    .toLowerCase();
  const isSubscription =
    ev.kind === 'subscription' ||
    String(rawMeta.billing_kind || '').trim().toLowerCase() === 'subscription' ||
    (rawPlan !== '' && rawPlan in QR_GEN_PLAN_MRR_CENTS);

  if (isSubscription && ev.orgId) {
    const planTo =
      ev.status === 'canceled'
        ? 'free'
        : rawPlan && rawPlan in QR_GEN_PLAN_MRR_CENTS
          ? rawPlan
          : 'pro';
    const sync = await syncOrgSubscriptionPlan(db, {
      orgId: ev.orgId,
      provider: ev.provider,
      externalEventId: ev.externalEventId,
      eventType: ev.eventType,
      planTo,
      amountCents: ev.amountCents,
      platformFeeCents: ev.platformFeeCents,
      planMrrCents: QR_GEN_PLAN_MRR_CENTS,
      occurredAt: ev.occurredAt,
    });
    return {
      status: 200,
      body: {
        ok: true,
        kind: 'subscription',
        deduped: !sync.applied,
        ...sync,
      },
    };
  }

  const recorded = await recordNormalizedCheckoutEvent(db, ev);
  return {
    status: 200,
    body: {
      ok: true,
      kind: ev.kind,
      inserted: recorded.inserted,
      deduped: !recorded.inserted,
      eventId: recorded.id,
    },
  };
}

export async function readBillingMetrics30d(
  db: D1DatabaseLike,
): Promise<Record<string, number> | null> {
  try {
    const row = await db
      .prepare('SELECT COUNT(*) AS cnt FROM billing_events')
      .first<{ cnt: number }>();
    if (!row || Number(row.cnt || 0) === 0) return null;
    const summary = await computeBillingSummary30d(db, {
      planMrrCents: QR_GEN_PLAN_MRR_CENTS,
    });
    return {
      mrrCents: summary.mrrCents,
      netNewMrrCents30d: summary.netNewMrrCents30d,
      churnedMrrCents30d: summary.churnedMrrCents30d,
      grossRevenue30dCents: summary.grossRevenue30dCents,
    };
  } catch {
    return null;
  }
}
