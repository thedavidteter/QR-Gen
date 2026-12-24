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
import { checkPlatformAdminAuth, checkPlatformAdminAuthAsync, handleAuthRoutes } from './auth.ts';
import { handleRedirect } from './redirect.ts';
import { handleLinksAndHubApi } from './links-api.ts';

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
          storage: hasDb ? 'd1+kv' : 'none',
          endpoints: {
            health: '/health',
            contract: '/api/contract',
            platformSummary: '/_platform/summary',
            platformOrgs: '/_platform/orgs',
            icon: '/icon.svg',
            about: '/about',
            shortlink: '/r/:code',
            qrRedirect: '/q/:code',
            hubAuth: '/auth/hub',
            me: '/api/me',
            links: '/api/links',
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

      return jsonResponse(
        {
          app: 'qr-gen',
          version,
          environment: nonEmpty(env.ENVIRONMENT) ?? 'production',
          counts: {
            orgs: accRow?.cnt ?? 0,
            activeOrgs: accRow?.cnt ?? 0,
            links: linkRow?.total ?? 0,
            activeLinks: linkRow?.active ?? 0,
          },
          metrics: {
            humanScansTotal: linkRow?.human_scans ?? 0,
            humanScans30d: scanRow?.human_30d ?? 0,
            qrScans30d: scanRow?.qr_30d ?? 0,
            linkClicks30d: scanRow?.link_30d ?? 0,
          },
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
      const orgs = (rows.results ?? []).map((r) => ({
        ...r,
        slug: r.org_slug,
        hubRoomSlug: r.org_slug && r.org_slug !== 'default' ? r.org_slug : null,
      }));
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

    // Authenticated Links, Hub Sync & Analytics API
    const apiRes = await handleLinksAndHubApi(request, env, pathname);
    if (apiRes) return apiRes;

    if (pathname.startsWith('/api/') || pathname.startsWith('/_platform/')) {
      return jsonResponse({ error: 'not_found' }, 404, method);
    }

    if (method !== 'GET' && method !== 'HEAD') {
      return new Response('Method Not Allowed', { status: 405 });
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

    return env.ASSETS.fetch(request);
  },
};
