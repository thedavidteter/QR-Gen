/**
 * Set & Signal QR & Shortlink Studio Worker entrypoint (`qr.setandsignal.com`).
 */
import type { Env } from './types.ts';
import {
  DEFAULT_APP_VERSION,
  DEFAULT_HUB_ORIGIN,
  DEFAULT_PUBLIC_ORIGIN,
  jsonResponse,
  nonEmpty,
} from './security.ts';
import {
  checkPlatformAdminAuth,
  checkPlatformAdminAuthAsync,
  handleAuthRoutes,
  resolveApiActor,
} from './auth.ts';
import { handleRedirect } from './redirect.ts';
import {
  FREE_PREVIEW_MAX_LINKS_PER_ORG,
  handleFleetLinksApi,
  handleLinksAndHubApi,
} from './links-api.ts';
import { normalizeOrgSlug } from './platform-core/org/org-link.ts';
import type { D1DatabaseLike as CoreD1DatabaseLike } from './platform-core/env-types.ts';
import {
  hasCheckoutProvider,
  processBillingWebhook,
  readBillingMetrics30d,
  startBillingCheckout,
} from './billing.ts';
import { SS_CHECKOUT_JS } from './ss-checkout-asset.ts';
import { QR_HELP_HTML } from './help-page.ts';
import { ogCardPngResponse } from './og-card.ts';
import { PLATFORM_CORE_VERSION } from './platform-core/index.ts';
import { renderRobotsTxt, renderSitemapXml, textResponse } from './platform-core/seo/robots-sitemap.ts';
import { errorPageResponse, wantsHtmlError } from './platform-core/ui/error-page.ts';
import { handleAutomationManifest, handleMcpDiscovery, handleOEmbed } from './discovery.ts';

export type { Env };
export { checkPlatformAdminAuth, checkPlatformAdminAuthAsync };

const CONTRACT_CORS_HEADERS: Record<string, string> = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, HEAD, OPTIONS',
  'access-control-allow-headers': 'Content-Type, Authorization',
};

function rewriteAsset(request: Request, targetPath: string): Request {
  const url = new URL(request.url);
  url.pathname = targetPath;
  return new Request(url.toString(), {
    method: request.method,
    headers: request.headers,
  });
}

export default {
  async fetch(request: Request, env: Env, ctx?: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;
    const method = request.method.toUpperCase();
    const version = nonEmpty(env.APP_VERSION) ?? DEFAULT_APP_VERSION;
    const hasDb = Boolean(env.DB);

    if (
      (method === 'GET' || method === 'HEAD') &&
      !pathname.startsWith('/api/') &&
      !pathname.startsWith('/auth/')
    ) {
      const cleanRedirectMap: Record<string, string> = {
        '/index.html': '/',
        '/about.html': '/about',
        '/pricing.html': '/pricing',
      };
      const cleanTarget = cleanRedirectMap[pathname];
      if (cleanTarget) {
        return new Response(null, {
          status: 301,
          headers: {
            location: cleanTarget + url.search,
            'cache-control': 'public, max-age=3600',
          },
        });
      }
    }

    if (pathname === '/health') {
      if (method !== 'GET' && method !== 'HEAD') {
        return jsonResponse({ error: 'method_not_allowed' }, 405, method);
      }
      return jsonResponse(
        {
          ok: true,
          app: 'qr-gen',
          status: 'ok',
          mode: hasDb ? 'd1-kv-studio' : 'static-zero-db',
          version,
        },
        200,
        method,
      );
    }

    if (pathname === '/api/contract') {
      if (method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: CONTRACT_CORS_HEADERS });
      }
      if (method !== 'GET' && method !== 'HEAD') {
        return jsonResponse({ error: 'method_not_allowed' }, 405, method, CONTRACT_CORS_HEADERS);
      }
      return jsonResponse(
        {
          contractVersion: '0.1',
          app: 'qr-gen',
          name: 'QR Studio — Free QR Codes & Dynamic Shortlinks',
          origin: nonEmpty(env.PUBLIC_ORIGIN) ?? DEFAULT_PUBLIC_ORIGIN,
          hubOrigin: nonEmpty(env.HUB_ORIGIN) ?? DEFAULT_HUB_ORIGIN,
          version,
          freePreviewMode: env.FREE_PREVIEW_MODE === 'true',
          billing: {
            configured: hasCheckoutProvider(env),
          },
          limits: {
            freePreviewMode: env.FREE_PREVIEW_MODE === 'true',
            maxLinksPerOrg: FREE_PREVIEW_MAX_LINKS_PER_ORG,
          },
          storage: hasDb ? 'd1+kv' : 'none',
          endpoints: {
            health: '/health',
            contract: '/api/contract',
            platformSummary: '/_platform/summary',
            platformOrgs: '/_platform/orgs',
            icon: '/icon.svg',
            about: '/about',
            pricing: '/pricing',
            help: '/help',
            robots: '/robots.txt',
            sitemap: '/sitemap.xml',
            ogCard: '/og-card.png',
            mcpDiscovery: '/.well-known/mcp.json',
            automationManifest: '/api/automation/manifest',
            oembed: '/api/oembed',
            platformCoreVersion: PLATFORM_CORE_VERSION,
            shortlink: '/r/:code',
            qrRedirect: '/q/:code',
            hubAuth: '/auth/hub',
            me: '/api/me',
            checkout: '/v1/billing/checkout',
            webhooksStripe: '/v1/webhooks/stripe',
            webhooksSquare: '/v1/webhooks/square',
            checkoutEmbed: '/embed/ss-checkout.js',
            links: '/api/links',
            v1Links: '/v1/links',
            linksMint: '/v1/links/mint',
            batchLinks: '/api/links/batch',
            syncReflinks: '/api/links/sync-reflinks',
            hubEvents: '/api/hub/events',
            hubReflinks: '/api/hub/reflinks',
            analyticsOverview: '/api/analytics/overview',
          },
          capabilities: [
            'styled-vector-qr',
            'custom-logo-qr',
            'contrast-guard',
            'dynamic-shortlinks',
            'tracked-qr-codes',
            'setandsignal-event-sync',
            'setandsignal-reflink-sync',
            'scan-analytics',
            'bot-preview-filtering',
            'batch-print-sheets',
            'hub-sso',
          ],
        },
        200,
        method,
        {
          ...CONTRACT_CORS_HEADERS,
          'cache-control': 'public, max-age=60',
        },
      );
    }

    if (pathname === '/.well-known/mcp.json') {
      const publicOrigin = nonEmpty(env.PUBLIC_ORIGIN) ?? DEFAULT_PUBLIC_ORIGIN;
      return handleMcpDiscovery(request, publicOrigin);
    }

    if (pathname === '/api/automation/manifest') {
      const publicOrigin = nonEmpty(env.PUBLIC_ORIGIN) ?? DEFAULT_PUBLIC_ORIGIN;
      return handleAutomationManifest(request, publicOrigin);
    }

    if (pathname === '/api/oembed') {
      const publicOrigin = nonEmpty(env.PUBLIC_ORIGIN) ?? DEFAULT_PUBLIC_ORIGIN;
      return handleOEmbed(request, publicOrigin);
    }

    if (pathname === '/embed/ss-checkout.js') {
      const embedCors: Record<string, string> = {
        'access-control-allow-origin': '*',
        'access-control-allow-methods': 'GET, HEAD, OPTIONS',
        'cache-control': 'public, max-age=300',
      };
      if (method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: embedCors });
      }
      if (method !== 'GET' && method !== 'HEAD') {
        return jsonResponse({ error: 'method_not_allowed' }, 405, method, embedCors);
      }
      return new Response(method === 'HEAD' ? null : SS_CHECKOUT_JS, {
        status: 200,
        headers: {
          'content-type': 'application/javascript; charset=utf-8',
          'x-content-type-options': 'nosniff',
          ...embedCors,
        },
      });
    }

    if (pathname === '/v1/webhooks/stripe' || pathname === '/v1/webhooks/square') {
      if (method !== 'POST') {
        return jsonResponse({ error: 'method_not_allowed' }, 405, method, { 'cache-control': 'no-store' });
      }
      const provider = pathname === '/v1/webhooks/stripe' ? 'stripe' : 'square';
      const publicOrigin = nonEmpty(env.PUBLIC_ORIGIN) ?? DEFAULT_PUBLIC_ORIGIN;
      const out = await processBillingWebhook(
        request,
        env.DB as unknown as CoreD1DatabaseLike | undefined,
        env,
        provider,
        publicOrigin,
      );
      return jsonResponse(out.body, out.status, method, { 'cache-control': 'no-store' });
    }

    if (pathname === '/v1/billing/checkout') {
      if (method !== 'POST') {
        return jsonResponse({ error: 'method_not_allowed' }, 405, method, { 'cache-control': 'no-store' });
      }
      const actor = await resolveApiActor(request, env);
      if (!actor) {
        return jsonResponse({ error: 'unauthorized' }, 401, method, { 'cache-control': 'no-store' });
      }
      if (!actor.isOrgAdmin) {
        return jsonResponse({ error: 'forbidden' }, 403, method, { 'cache-control': 'no-store' });
      }
      if (!env.DB) {
        return jsonResponse({ error: 'database_unavailable' }, 503, method, { 'cache-control': 'no-store' });
      }
      let bodyData: Record<string, unknown> = {};
      const rawText = await request.text();
      if (rawText.trim()) {
        try {
          const parsed = JSON.parse(rawText);
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            return jsonResponse({ error: 'Invalid JSON body.' }, 400, method, { 'cache-control': 'no-store' });
          }
          bodyData = parsed as Record<string, unknown>;
        } catch {
          return jsonResponse({ error: 'Invalid JSON body.' }, 400, method, { 'cache-control': 'no-store' });
        }
      }
      const requestedOrg = actor.isOperator
        ? normalizeOrgSlug(bodyData.orgSlug ?? bodyData.orgId)
        : null;
      const orgId = requestedOrg || normalizeOrgSlug(actor.orgSlug) || 'default';
      const publicOrigin = nonEmpty(env.PUBLIC_ORIGIN) ?? DEFAULT_PUBLIC_ORIGIN;
      const out = await startBillingCheckout(
        env.DB as unknown as CoreD1DatabaseLike,
        env,
        {
          orgId,
          accountId: actor.id,
          body: bodyData,
          publicOrigin,
        },
      );
      return jsonResponse(out.body, out.status, method, { 'cache-control': 'no-store' });
    }

    if (pathname === '/_platform/summary') {
      if (method !== 'GET' && method !== 'HEAD') {
        return jsonResponse({ error: 'method_not_allowed' }, 405, method, {
          'cache-control': 'no-store',
        });
      }
      if (!(await checkPlatformAdminAuthAsync(request, env))) {
        return jsonResponse({ error: 'unauthorized' }, 401, method, {
          'cache-control': 'no-store',
        });
      }

      if (!env.DB) {
        return jsonResponse(
          {
            app: 'qr-gen',
            version,
            environment: nonEmpty(env.ENVIRONMENT) ?? 'production',
            counts: {},
            metrics: {},
          },
          200,
          method,
          { 'cache-control': 'no-store' },
        );
      }

      const sinceDay = new Date(Date.now() - 29 * 86400 * 1000).toISOString().slice(0, 10);
      const [accRow, linkRow, scanRow] = await Promise.all([
        env.DB.prepare("SELECT COUNT(DISTINCT CASE WHEN org_slug != 'default' AND org_slug != '' THEN org_slug ELSE id END) AS cnt FROM qr_accounts").first<{ cnt: number }>(),
        env.DB.prepare(
          'SELECT COUNT(*) AS total, SUM(CASE WHEN active = 1 THEN 1 ELSE 0 END) AS active, COALESCE(SUM(human_scans), 0) AS human_scans FROM qr_links',
        ).first<{ total: number; active: number; human_scans: number }>(),
        env.DB.prepare(
          'SELECT COALESCE(SUM(human_hits), 0) AS human_30d, COALESCE(SUM(qr_hits), 0) AS qr_30d, COALESCE(SUM(link_hits), 0) AS link_30d FROM qr_daily_stats WHERE day_key >= ?',
        )
          .bind(sinceDay)
          .first<{ human_30d: number; qr_30d: number; link_30d: number }>(),
      ]);

      let paidOrgs = 0;
      try {
        const paidRow = await env.DB.prepare(
          "SELECT COUNT(*) AS cnt FROM orgs WHERE status = 'active' AND LOWER(plan) != 'free'",
        ).first<{ cnt: number }>();
        paidOrgs = Number(paidRow?.cnt ?? 0);
      } catch {
        paidOrgs = 0;
      }

      const countsPayload: Record<string, number> = {
        orgs: accRow?.cnt ?? 0,
        activeOrgs: accRow?.cnt ?? 0,
        links: linkRow?.total ?? 0,
        activeLinks: linkRow?.active ?? 0,
      };
      if (paidOrgs > 0) {
        countsPayload.paidOrgs = paidOrgs;
        if (countsPayload.orgs < paidOrgs) countsPayload.orgs = paidOrgs;
      }

      const metricsPayload: Record<string, number> = {
        humanScansTotal: linkRow?.human_scans ?? 0,
        humanScans30d: scanRow?.human_30d ?? 0,
        qrScans30d: scanRow?.qr_30d ?? 0,
        linkClicks30d: scanRow?.link_30d ?? 0,
      };
      const billingMetrics = await readBillingMetrics30d(
        env.DB as unknown as CoreD1DatabaseLike,
      );
      if (billingMetrics) {
        Object.assign(metricsPayload, billingMetrics);
      }

      return jsonResponse(
        {
          app: 'qr-gen',
          version,
          environment: nonEmpty(env.ENVIRONMENT) ?? 'production',
          counts: countsPayload,
          metrics: metricsPayload,
        },
        200,
        method,
        { 'cache-control': 'no-store' },
      );
    }

    if (pathname === '/_platform/orgs') {
      if (method !== 'GET' && method !== 'HEAD') {
        return jsonResponse({ error: 'method_not_allowed' }, 405, method, {
          'cache-control': 'no-store',
        });
      }
      if (!(await checkPlatformAdminAuthAsync(request, env))) {
        return jsonResponse({ error: 'unauthorized' }, 401, method, {
          'cache-control': 'no-store',
        });
      }
      if (!env.DB) {
        return jsonResponse({ app: 'qr-gen', orgs: [] }, 200, method, { 'cache-control': 'no-store' });
      }
      const orgPlanMap = new Map<string, string>();
      try {
        const orgRows = await env.DB.prepare('SELECT id, plan FROM orgs').all<{ id: string; plan: string }>();
        for (const row of orgRows.results ?? []) {
          orgPlanMap.set(String(row.id), String(row.plan || 'free'));
        }
      } catch {
        // orgs table may not exist yet in unmigrated DBs
      }

      const rows = await env.DB
        .prepare(
          `SELECT a.id, a.email, a.name, a.role, a.org_slug, a.last_login_at, a.created_at,
                  COUNT(DISTINCT l.id) AS links_count,
                  COALESCE(SUM(l.human_scans), 0) AS human_scans
           FROM qr_accounts a
           LEFT JOIN qr_links l ON (
             (a.org_slug != 'default' AND a.org_slug != '' AND l.org_slug = a.org_slug)
             OR ((a.org_slug = 'default' OR a.org_slug = '') AND l.owner_id = a.id)
           )
           GROUP BY a.id
           ORDER BY a.created_at DESC
           LIMIT 200`,
        )
        .all<Record<string, unknown>>();
      const orgs = (rows.results ?? []).map((r) => {
        const slug = String(r.org_slug || 'default');
        return {
          ...r,
          slug: r.org_slug,
          plan: orgPlanMap.get(slug) || 'free',
          hubRoomSlug: r.org_slug && r.org_slug !== 'default' ? r.org_slug : null,
        };
      });
      return jsonResponse({ app: 'qr-gen', orgs }, 200, method, {
        'cache-control': 'no-store',
      });
    }

    // Shortlink & QR redirect routes (`/r/:code`, `/q/:code`)
    const redirectMatch = pathname.match(/^\/(r|q)\/([^/]+)$/);
    if (redirectMatch) {
      if (method !== 'GET' && method !== 'HEAD') {
        return jsonResponse({ error: 'method_not_allowed' }, 405, method);
      }
      return handleRedirect(
        request,
        env,
        ctx,
        redirectMatch[2],
        redirectMatch[1] === 'q' ? 'qr' : 'link',
      );
    }

    // Auth & Hub SSO routes
    if (
      pathname === '/auth/hub' ||
      pathname === '/signin/callback' ||
      pathname === '/logout' ||
      pathname === '/api/me'
    ) {
      const authRes = await handleAuthRoutes(request, env, pathname);
      if (authRes) return authRes;
    }

    // Fleet Shortlink Mint & Listing API (`/v1/links/mint`, `/v1/links`)
    const fleetLinksRes = await handleFleetLinksApi(request, env, pathname);
    if (fleetLinksRes) return fleetLinksRes;

    // Authenticated Links, Hub Sync & Analytics API
    const apiRes = await handleLinksAndHubApi(request, env, pathname);
    if (apiRes) return apiRes;

    if (pathname.startsWith('/api/') || pathname.startsWith('/_platform/') || pathname.startsWith('/v1/')) {
      return jsonResponse({ error: 'not_found' }, 404, method);
    }

    if (method !== 'GET' && method !== 'HEAD') {
      return new Response('Method Not Allowed', { status: 405 });
    }

    if (pathname === '/robots.txt') {
      if (method !== 'GET' && method !== 'HEAD') {
        return new Response('Method Not Allowed', { status: 405 });
      }
      const origin = nonEmpty(env.PUBLIC_ORIGIN) ?? DEFAULT_PUBLIC_ORIGIN;
      const res = textResponse(
        renderRobotsTxt({
          origin,
          disallow: ['/api/', '/_platform/', '/v1/', '/auth/', '/signin/'],
        }),
        'text/plain; charset=utf-8',
        3600,
      );
      return method === 'HEAD' ? new Response(null, { status: 200, headers: res.headers }) : res;
    }

    if (pathname === '/sitemap.xml') {
      if (method !== 'GET' && method !== 'HEAD') {
        return new Response('Method Not Allowed', { status: 405 });
      }
      const origin = nonEmpty(env.PUBLIC_ORIGIN) ?? DEFAULT_PUBLIC_ORIGIN;
      const res = textResponse(
        renderSitemapXml(origin, [
          { path: '/', changefreq: 'weekly', priority: 1.0 },
          { path: '/about', changefreq: 'weekly', priority: 0.9 },
          { path: '/pricing', changefreq: 'monthly', priority: 0.7 },
          { path: '/help', changefreq: 'monthly', priority: 0.8 },
        ]),
        'application/xml; charset=utf-8',
        3600,
      );
      return method === 'HEAD' ? new Response(null, { status: 200, headers: res.headers }) : res;
    }

    if (pathname === '/og-card.png') {
      if (method !== 'GET' && method !== 'HEAD') {
        return new Response('Method Not Allowed', { status: 405 });
      }
      const res = ogCardPngResponse(86400);
      return method === 'HEAD' ? new Response(null, { status: 200, headers: res.headers }) : res;
    }

    if (pathname === '/help' || pathname === '/help/') {
      if (method !== 'GET' && method !== 'HEAD') {
        return new Response('Method Not Allowed', { status: 405 });
      }
      return new Response(method === 'HEAD' ? null : QR_HELP_HTML, {
        status: 200,
        headers: {
          'content-type': 'text/html; charset=utf-8',
          'cache-control': 'public, max-age=300',
          'x-content-type-options': 'nosniff',
        },
      });
    }

    if (pathname === '/') {
      return env.ASSETS.fetch(rewriteAsset(request, '/index.html'));
    }

    if (pathname === '/about' || pathname === '/about/') {
      return env.ASSETS.fetch(rewriteAsset(request, '/about.html'));
    }

    if (pathname === '/pricing' || pathname === '/pricing/') {
      return env.ASSETS.fetch(rewriteAsset(request, '/pricing.html'));
    }

    const assetRes = await env.ASSETS.fetch(request);
    if (assetRes.status === 404 && wantsHtmlError(request)) {
      const res = errorPageResponse(request, {
        status: 404,
        brandName: 'QR Studio',
        title: 'Page not found',
        message: 'We could not find that shortlink or page.',
        accentLight: '#0F766E',
        accentDark: '#2DD4BF',
        links: [
          { label: 'Home', href: '/', primary: true },
          { label: 'About', href: '/about' },
          { label: 'Help', href: '/help' },
        ],
      });
      return method === 'HEAD'
        ? new Response(null, { status: res.status, headers: res.headers })
        : res;
    }
    return assetRes;
  },
};
