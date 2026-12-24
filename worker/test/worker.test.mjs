import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import worker, { checkPlatformAdminAuth } from '../src/index.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../..');

function makeEnv(overrides = {}) {
  const requested = [];
  return {
    requested,
    env: {
      ASSETS: {
        async fetch(input) {
          const url = typeof input === 'string' ? new URL(input) : input instanceof URL ? input : new URL(input.url);
          requested.push(url.pathname);
          if (url.pathname === '/about.html') {
            return new Response(readFileSync(resolve(ROOT, 'about.html'), 'utf8'), {
              status: 200,
              headers: { 'content-type': 'text/html; charset=utf-8' },
            });
          }
          if (url.pathname === '/index.html') {
            return new Response(readFileSync(resolve(ROOT, 'index.html'), 'utf8'), {
              status: 200,
              headers: { 'content-type': 'text/html; charset=utf-8' },
            });
          }
          return new Response('asset:' + url.pathname, { status: 200 });
        },
      },
      PUBLIC_ORIGIN: 'https://qr.setandsignal.com',
      HUB_ORIGIN: 'https://setandsignal.com',
      ENVIRONMENT: 'production',
      DEV_MODE: 'false',
      DEV_AUTH_BYPASS: 'false',
      FREE_PREVIEW_MODE: 'true',
      APP_VERSION: '0.1.0',
      ...overrides,
    },
  };
}

test('GET and HEAD /health report zero-db static ok status', async () => {
  const { env } = makeEnv();
  const res = await worker.fetch(new Request('https://qr.setandsignal.com/health'), env);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.app, 'qr-gen');
  assert.equal(body.mode, 'static-zero-db');

  const head = await worker.fetch(new Request('https://qr.setandsignal.com/health', { method: 'HEAD' }), env);
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
});

test('GET /api/contract returns v0.1 contract with CORS and OPTIONS preflight', async () => {
  const { env } = makeEnv();
  const res = await worker.fetch(new Request('https://qr.setandsignal.com/api/contract'), env);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('access-control-allow-origin'), '*');
  const body = await res.json();
  assert.equal(body.contractVersion, '0.1');
  assert.equal(body.app, 'qr-gen');
  assert.equal(body.storage, 'none');
  assert.equal(body.freePreviewMode, true);
  assert.equal(body.origin, 'https://qr.setandsignal.com');
  assert.equal(body.hubOrigin, 'https://setandsignal.com');
  assert.equal(body.endpoints.about, '/about');

  const options = await worker.fetch(new Request('https://qr.setandsignal.com/api/contract', { method: 'OPTIONS' }), env);
  assert.equal(options.status, 204);
});

test('GET /_platform/summary fails closed (401) when unset, missing, wrong, length-mismatched, or via query param', async () => {
  const unset = makeEnv();
  const rUnset = await worker.fetch(
    new Request('https://qr.setandsignal.com/_platform/summary', { headers: { Authorization: 'Bearer nope' } }),
    unset.env,
  );
  assert.equal(rUnset.status, 401);
  assert.equal(rUnset.headers.get('cache-control'), 'no-store');

  const { env } = makeEnv({ PLATFORM_ADMIN_TOKEN: 'qr-secret-12345' });
  assert.equal((await worker.fetch(new Request('https://qr.setandsignal.com/_platform/summary'), env)).status, 401);
  assert.equal(
    (
      await worker.fetch(
        new Request('https://qr.setandsignal.com/_platform/summary', { headers: { Authorization: 'Bearer qr-secret-99999' } }),
        env,
      )
    ).status,
    401,
  );
  assert.equal(
    (
      await worker.fetch(
        new Request('https://qr.setandsignal.com/_platform/summary', { headers: { Authorization: 'Bearer short' } }),
        env,
      )
    ).status,
    401,
  );
  assert.equal(
    (await worker.fetch(new Request('https://qr.setandsignal.com/_platform/summary?token=qr-secret-12345'), env)).status,
    401,
  );
});

test('GET /_platform/summary accepts PLATFORM_ADMIN_TOKEN or ADMIN_TOKEN fallback and omits fake 0s', async () => {
  const primary = makeEnv({ PLATFORM_ADMIN_TOKEN: 'primary-tok', ADMIN_TOKEN: 'fallback-tok' });
  assert.equal(
    (
      await worker.fetch(
        new Request('https://qr.setandsignal.com/_platform/summary', { headers: { Authorization: 'Bearer fallback-tok' } }),
        primary.env,
      )
    ).status,
    401,
  );

  const ok = await worker.fetch(
    new Request('https://qr.setandsignal.com/_platform/summary', { headers: { Authorization: 'Bearer primary-tok' } }),
    primary.env,
  );
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('cache-control'), 'no-store');
  const body = await ok.json();
  assert.equal(body.app, 'qr-gen');
  assert.deepEqual(body.counts, {});
  assert.deepEqual(body.metrics, {});
  for (const key of ['orgs', 'activeOrgs', 'freeOrgs', 'paidOrgs', 'mrrCents', 'netNewMrrCents30d', 'churnedMrrCents30d', 'grossRevenue30dCents']) {
    assert.equal(key in body, false);
    assert.equal(key in body.counts, false);
    assert.equal(key in body.metrics, false);
  }

  const fallback = makeEnv({ ADMIN_TOKEN: 'fallback-only' });
  assert.equal(
    (
      await worker.fetch(
        new Request('https://qr.setandsignal.com/_platform/summary', { headers: { Authorization: 'Bearer fallback-only' } }),
        fallback.env,
      )
    ).status,
    200,
  );
  assert.equal(checkPlatformAdminAuth(new Request('https://qr.setandsignal.com/_platform/summary'), { PLATFORM_ADMIN_TOKEN: '  ' }), false);
});

test('/ rewrites to /index.html, /about and /about/ rewrite to script-free /about.html, unknown API paths return 404 JSON', async () => {
  const { env, requested } = makeEnv();

  const home = await worker.fetch(new Request('https://qr.setandsignal.com/'), env);
  assert.equal(home.status, 200);
  assert.equal(requested.at(-1), '/index.html');

  for (const path of ['/about', '/about/']) {
    const about = await worker.fetch(new Request(`https://qr.setandsignal.com${path}`), env);
    assert.equal(about.status, 200);
    assert.equal(requested.at(-1), '/about.html');
    const html = await about.text();
    assert.equal(/<script\b/i.test(html), false, 'about.html must be script-free');
    assert.equal(html.trim().endsWith('</html>'), true, 'about.html must end cleanly with </html>');
    assert.match(html, /Free Founding Preview/i);
    assert.match(html, /https:\/\/setandsignal\.com\/apps/);
  }

  const missingApi = await worker.fetch(new Request('https://qr.setandsignal.com/api/nonexistent'), env);
  assert.equal(missingApi.status, 404);
  const errBody = await missingApi.json();
  assert.equal(errBody.error, 'not_found');
});

test('worker/wrangler.jsonc configures qr.setandsignal.com, prod safety vars, and static asset flags', () => {
  const raw = readFileSync(resolve(HERE, '../wrangler.jsonc'), 'utf8');
  const cfg = JSON.parse(raw);
  assert.equal(cfg.routes[0].pattern, 'qr.setandsignal.com/*');
  assert.equal(cfg.routes[0].zone_name, 'setandsignal.com');
  assert.equal(cfg.vars.PUBLIC_ORIGIN, 'https://qr.setandsignal.com');
  assert.equal(cfg.vars.HUB_ORIGIN, 'https://setandsignal.com');
  assert.equal(cfg.vars.ENVIRONMENT, 'production');
  assert.equal(cfg.vars.DEV_MODE, 'false');
  assert.equal(cfg.vars.DEV_AUTH_BYPASS, 'false');
  assert.equal(cfg.vars.FREE_PREVIEW_MODE, 'true');
  assert.equal(cfg.assets.directory, '..');
  assert.equal(cfg.assets.html_handling, 'none');
  assert.equal(cfg.assets.run_worker_first, true);
});
