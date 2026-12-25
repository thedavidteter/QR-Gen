import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import worker from '../src/index.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../..');

function makeEnv(overrides = {}) {
  return {
    PUBLIC_ORIGIN: 'https://qr.setandsignal.com',
    ASSETS: {
      async fetch() {
        return new Response('asset-fallback', { status: 404 });
      },
    },
    ...overrides,
  };
}

test('GET/HEAD/OPTIONS /.well-known/mcp.json returns canonical manifest with CORS *', async () => {
  const env = makeEnv();

  const opt = await worker.fetch(
    new Request('https://qr.setandsignal.com/.well-known/mcp.json', { method: 'OPTIONS' }),
    env,
  );
  assert.equal(opt.status, 204);
  assert.equal(opt.headers.get('access-control-allow-origin'), '*');

  const get = await worker.fetch(
    new Request('https://qr.setandsignal.com/.well-known/mcp.json'),
    env,
  );
  assert.equal(get.status, 200);
  assert.match(get.headers.get('content-type') || '', /application\/json/);
  assert.equal(get.headers.get('access-control-allow-origin'), '*');
  const body = await get.json();
  assert.equal(body.schemaVersion, '1.0');
  assert.equal(body.name, 'QR Studio');
  assert.equal(body.origin, 'https://qr.setandsignal.com');
  assert.equal(body.automationManifestUrl, 'https://qr.setandsignal.com/api/automation/manifest');
  assert.equal(body.oembedUrl, 'https://qr.setandsignal.com/api/oembed');
  assert.deepEqual(body.transports, {});

  const head = await worker.fetch(
    new Request('https://qr.setandsignal.com/.well-known/mcp.json', { method: 'HEAD' }),
    env,
  );
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');

  const bad = await worker.fetch(
    new Request('https://qr.setandsignal.com/.well-known/mcp.json', { method: 'POST' }),
    env,
  );
  assert.equal(bad.status, 405);
  assert.equal(bad.headers.get('access-control-allow-origin'), '*');
});

test('GET/HEAD/OPTIONS /api/automation/manifest returns canonical triggers and actions', async () => {
  const env = makeEnv();

  const opt = await worker.fetch(
    new Request('https://qr.setandsignal.com/api/automation/manifest', { method: 'OPTIONS' }),
    env,
  );
  assert.equal(opt.status, 204);
  assert.equal(opt.headers.get('access-control-allow-origin'), '*');

  const get = await worker.fetch(
    new Request('https://qr.setandsignal.com/api/automation/manifest'),
    env,
  );
  assert.equal(get.status, 200);
  assert.match(get.headers.get('content-type') || '', /application\/json/);
  assert.equal(get.headers.get('access-control-allow-origin'), '*');
  const body = await get.json();
  assert.equal(body.schemaVersion, '1.0');
  assert.equal(body.app, 'qr-gen');
  assert.equal(body.displayName, 'QR Studio');
  assert.equal(body.webhookFormat, 'standard-webhooks/1');
  assert.equal(body.mcpDiscoveryUrl, 'https://qr.setandsignal.com/.well-known/mcp.json');
  assert.equal(body.oembedUrl, 'https://qr.setandsignal.com/api/oembed');
  assert.ok(Array.isArray(body.triggers) && body.triggers.length >= 1);
  assert.ok(Array.isArray(body.actions) && body.actions.length >= 1);

  const head = await worker.fetch(
    new Request('https://qr.setandsignal.com/api/automation/manifest', { method: 'HEAD' }),
    env,
  );
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
});

test('GET/HEAD/OPTIONS /api/oembed handles rich payload, CORS, 400, 404, 405, and 501', async () => {
  const env = makeEnv();

  const opt = await worker.fetch(
    new Request('https://qr.setandsignal.com/api/oembed', { method: 'OPTIONS' }),
    env,
  );
  assert.equal(opt.status, 204);
  assert.equal(opt.headers.get('access-control-allow-origin'), '*');

  const ok = await worker.fetch(
    new Request(
      'https://qr.setandsignal.com/api/oembed?url=' +
        encodeURIComponent('https://qr.setandsignal.com/about') +
        '&maxwidth=640&maxheight=480',
    ),
    env,
  );
  assert.equal(ok.status, 200);
  assert.match(ok.headers.get('content-type') || '', /application\/json/);
  assert.equal(ok.headers.get('access-control-allow-origin'), '*');
  const payload = await ok.json();
  assert.equal(payload.version, '1.0');
  assert.equal(payload.type, 'rich');
  assert.equal(payload.provider_name, 'QR Studio');
  assert.equal(payload.width, 640);
  assert.equal(payload.height, 480);
  assert.match(payload.html, /<iframe src="https:\/\/qr\.setandsignal\.com\/about"/);
  assert.equal(payload.thumbnail_url, 'https://qr.setandsignal.com/og-card.png');

  const xml = await worker.fetch(
    new Request(
      'https://qr.setandsignal.com/api/oembed?url=' +
        encodeURIComponent('https://qr.setandsignal.com/') +
        '&format=xml',
    ),
    env,
  );
  assert.equal(xml.status, 501);
  assert.equal(xml.headers.get('access-control-allow-origin'), '*');

  const missing = await worker.fetch(
    new Request('https://qr.setandsignal.com/api/oembed'),
    env,
  );
  assert.equal(missing.status, 400);

  const badOrigin = await worker.fetch(
    new Request(
      'https://qr.setandsignal.com/api/oembed?url=' +
        encodeURIComponent('https://evil.example.com/'),
    ),
    env,
  );
  assert.equal(badOrigin.status, 400);
  assert.equal(badOrigin.headers.get('access-control-allow-origin'), '*');

  const jsScheme = await worker.fetch(
    new Request(
      'https://qr.setandsignal.com/api/oembed?url=' + encodeURIComponent('javascript:alert(1)'),
    ),
    env,
  );
  assert.equal(jsScheme.status, 400);

  const notFound = await worker.fetch(
    new Request(
      'https://qr.setandsignal.com/api/oembed?url=' +
        encodeURIComponent('https://qr.setandsignal.com/does-not-exist'),
    ),
    env,
  );
  assert.equal(notFound.status, 404);

  const methodBad = await worker.fetch(
    new Request('https://qr.setandsignal.com/api/oembed', { method: 'POST' }),
    env,
  );
  assert.equal(methodBad.status, 405);
});

test('/api/contract advertises discovery endpoints', async () => {
  const res = await worker.fetch(
    new Request('https://qr.setandsignal.com/api/contract'),
    makeEnv(),
  );
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.endpoints.mcpDiscovery, '/.well-known/mcp.json');
  assert.equal(body.endpoints.automationManifest, '/api/automation/manifest');
  assert.equal(body.endpoints.oembed, '/api/oembed');
});

test('QR-Gen prefill reads ?url&label safely without innerHTML and adds tabular-nums craft', () => {
  const indexHtml = readFileSync(resolve(ROOT, 'index.html'), 'utf8');
  const appJs = readFileSync(resolve(ROOT, 'app.js'), 'utf8');
  const qrCss = readFileSync(resolve(ROOT, 'qr.css'), 'utf8');

  assert.match(indexHtml, /id="prefillNotice"/);
  assert.match(appJs, /function applyUrlPrefill\(\)/);
  assert.match(appJs, /parsed\.protocol !== 'http:' && parsed\.protocol !== 'https:'/);
  assert.match(appJs, /Pre-filled link ready to download or customize/);

  const prefillMatch = appJs.match(/function applyUrlPrefill\(\) \{[\s\S]*?\n  \}/);
  assert.ok(prefillMatch, 'applyUrlPrefill function exists');
  assert.doesNotMatch(prefillMatch[0], /innerHTML/);

  assert.match(qrCss, /\.batch-count\s*\{[^}]*font-variant-numeric:\s*tabular-nums/);
  assert.match(qrCss, /\.kpi-value\s*\{[^}]*font-variant-numeric:\s*tabular-nums/);
  assert.match(qrCss, /\.data-table \.num\s*\{[^}]*font-variant-numeric:\s*tabular-nums/);
  assert.match(qrCss, /\.range-val\s*\{[^}]*font-variant-numeric:\s*tabular-nums/);
});
