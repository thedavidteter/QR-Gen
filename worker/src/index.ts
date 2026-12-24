export interface AssetFetcher {
  fetch(input: Request | URL | string, init?: RequestInit): Promise<Response>;
}

export interface Env {
  ASSETS: AssetFetcher;
  PLATFORM_ADMIN_TOKEN?: string;
  ADMIN_TOKEN?: string;
  PUBLIC_ORIGIN?: string;
  HUB_ORIGIN?: string;
  ENVIRONMENT?: string;
  DEV_MODE?: string;
  DEV_AUTH_BYPASS?: string;
  FREE_PREVIEW_MODE?: string;
  APP_VERSION?: string;
}

const DEFAULT_PUBLIC_ORIGIN = 'https://qr.setandsignal.com';
const DEFAULT_HUB_ORIGIN = 'https://setandsignal.com';
const DEFAULT_APP_VERSION = '0.1.0';

const CONTRACT_CORS_HEADERS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, HEAD, OPTIONS',
  'access-control-allow-headers': 'content-type',
} as const;

function nonEmpty(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : undefined;
}

/** Extract a bearer token strictly from the Authorization header (no query fallback). */
export function extractBearerToken(request: Request): string | undefined {
  const authHeader = request.headers.get('Authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) return undefined;
  const token = authHeader.slice('Bearer '.length).trim();
  return token.length > 0 ? token : undefined;
}

/**
 * Constant-time-style byte comparison without early return on length mismatch.
 * Dependency-free so it runs identically in Cloudflare Workers and plain Node.
 */
export function timingSafeEqualStr(a: string, b: string): boolean {
  const encoder = new TextEncoder();
  const bufA = encoder.encode(a);
  const bufB = encoder.encode(b);
  const maxLen = Math.max(bufA.length, bufB.length);
  let diff = bufA.length ^ bufB.length;
  for (let i = 0; i < maxLen; i++) {
    diff |= (bufA[i] ?? 0) ^ (bufB[i] ?? 0);
  }
  return diff === 0;
}

/**
 * Fail-closed Bearer gate for `GET /_platform/summary`.
 * Checks `PLATFORM_ADMIN_TOKEN || ADMIN_TOKEN` via Authorization header only.
 */
export function checkPlatformAdminAuth(
  request: Request,
  env: Pick<Env, 'PLATFORM_ADMIN_TOKEN' | 'ADMIN_TOKEN'>,
): boolean {
  const expected = nonEmpty(env.PLATFORM_ADMIN_TOKEN) ?? nonEmpty(env.ADMIN_TOKEN);
  if (!expected) return false;
  const presented = extractBearerToken(request);
  if (!presented) return false;
  return timingSafeEqualStr(presented, expected);
}

function jsonResponse(body: unknown, status: number, method: string, extraHeaders?: Record<string, string>): Response {
  const headers: Record<string, string> = {
    'content-type': 'application/json; charset=utf-8',
    'x-content-type-options': 'nosniff',
    ...extraHeaders,
  };
  return new Response(method === 'HEAD' ? null : JSON.stringify(body), { status, headers });
}

function rewriteAsset(request: Request, targetPath: string): Request {
  const url = new URL(request.url);
  url.pathname = targetPath;
  return new Request(url.toString(), {
    method: request.method,
    headers: request.headers,
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;
    const method = request.method.toUpperCase();

    if (pathname === '/health') {
      if (method !== 'GET' && method !== 'HEAD') {
        return jsonResponse({ error: 'method_not_allowed' }, 405, method);
      }
      return jsonResponse(
        {
          ok: true,
          app: 'qr-gen',
          status: 'ok',
          mode: 'static-zero-db',
          version: nonEmpty(env.APP_VERSION) ?? DEFAULT_APP_VERSION,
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
          name: 'QR-Gen',
          origin: nonEmpty(env.PUBLIC_ORIGIN) ?? DEFAULT_PUBLIC_ORIGIN,
          hubOrigin: nonEmpty(env.HUB_ORIGIN) ?? DEFAULT_HUB_ORIGIN,
          version: nonEmpty(env.APP_VERSION) ?? DEFAULT_APP_VERSION,
          freePreviewMode: env.FREE_PREVIEW_MODE === 'true',
          storage: 'none',
          endpoints: {
            health: '/health',
            contract: '/api/contract',
            platformSummary: '/_platform/summary',
            about: '/about',
          },
          capabilities: [
            'batch-qr-generation',
            'client-side-rendering',
            'print-ready-area-grids',
            'zero-database',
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
      if (!checkPlatformAdminAuth(request, env)) {
        return jsonResponse({ error: 'unauthorized' }, 401, method, {
          'cache-control': 'no-store',
        });
      }
      // Zero-DB client-side generator: intentionally omit uninstrumented counts
      // and metrics rather than reporting fake 0s.
      return jsonResponse(
        {
          app: 'qr-gen',
          version: nonEmpty(env.APP_VERSION) ?? DEFAULT_APP_VERSION,
          environment: nonEmpty(env.ENVIRONMENT) ?? 'production',
          counts: {},
          metrics: {},
        },
        200,
        method,
        { 'cache-control': 'no-store' },
      );
    }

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
