import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import worker, { checkPlatformAdminAuth } from '../src/index.ts';
import { signSession } from '../src/auth.ts';
import { FREE_PREVIEW_MAX_LINKS_PER_ORG, isHouseTenant } from '../src/links-api.ts';
import { buildRedirectUrl, validateDestinationUrl, validateSlug } from '../src/security.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../..');
const MIGRATION_0001 = readFileSync(resolve(HERE, '../migrations/0001_initial.sql'), 'utf8');
const MIGRATION_0002 = readFileSync(resolve(HERE, '../migrations/0002_billing_events.sql'), 'utf8');
const VENDORED_CHECKOUT_JS = readFileSync(
  resolve(HERE, '../src/platform-core/checkout/embed/ss-checkout.js'),
  'utf8',
);

function normalizeParam(v) {
  if (v === undefined || v === null) return null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  return v;
}

class MockPrepared {
  constructor(db, sql, params = []) {
    this.db = db;
    this.sql = sql;
    this.params = params;
  }
  bind(...values) {
    return new MockPrepared(this.db, this.sql, values.map(normalizeParam));
  }
  async first(col) {
    const row = this.db.prepare(this.sql).get(...this.params);
    if (!row) return null;
    if (col !== undefined) return row[col] ?? null;
    return { ...row };
  }
  async all() {
    const rows = this.db.prepare(this.sql).all(...this.params).map((r) => ({ ...r }));
    return { results: rows, success: true, meta: { changes: 0 } };
  }
  async run() {
    const trimmed = this.sql.replace(/--[^\n]*/g, ' ').trim().toUpperCase();
    if (trimmed.startsWith('SELECT') || trimmed.startsWith('PRAGMA')) {
      return this.all();
    }
    const info = this.db.prepare(this.sql).run(...this.params);
    return { results: [], success: true, meta: { changes: Number(info.changes ?? 0) } };
  }
  _execSync() {
    const trimmed = this.sql.replace(/--[^\n]*/g, ' ').trim().toUpperCase();
    if (trimmed.startsWith('SELECT') || trimmed.startsWith('PRAGMA')) {
      const rows = this.db.prepare(this.sql).all(...this.params).map((r) => ({ ...r }));
      return { results: rows, success: true, meta: { changes: 0 } };
    }
    const info = this.db.prepare(this.sql).run(...this.params);
    return { results: [], success: true, meta: { changes: Number(info.changes ?? 0) } };
  }
}

function makeMockD1(initSql = '') {
  const raw = new DatabaseSync(':memory:');
  raw.exec('PRAGMA foreign_keys = ON;');
  if (initSql) raw.exec(initSql);
  return {
    raw,
    prepare: (sql) => new MockPrepared(raw, sql),
    async batch(stmts) {
      raw.exec('BEGIN;');
      try {
        const out = stmts.map((s) => s._execSync());
        raw.exec('COMMIT;');
        return out;
      } catch (err) {
        raw.exec('ROLLBACK;');
        throw err;
      }
    },
    async exec(sql) {
      raw.exec(sql);
      return { count: 1, duration: 0 };
    },
  };
}

function makeMockKv() {
  const map = new Map();
  return {
    map,
    async get(key, type) {
      const val = map.get(key);
      if (val === undefined) return null;
      return type === 'json' ? JSON.parse(val) : val;
    },
    async put(key, value) {
      map.set(key, typeof value === 'string' ? value : JSON.stringify(value));
    },
    async delete(key) {
      map.delete(key);
    },
  };
}

function makeHubDb() {
  const db = makeMockD1(`
    CREATE TABLE state_kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  `);
  const events = [
    {
      id: 'ev-sat-showcase',
      code: 'SAT-101',
      name: 'Saturday Showcase',
      date: '2027-02-14',
      time: '20:00',
      venue: 'Rat Pak Venue',
      series: 'Saturday Showcase',
      live: true,
      draft: false,
      archived: false,
    },
    {
      id: 'ev-old-archived',
      code: 'OLD-1',
      name: 'Old Archived Show',
      date: '2025-01-01',
      time: '19:00',
      venue: 'Old Room',
      series: null,
      live: false,
      draft: false,
      archived: true,
    },
  ];
  const reflinks = {
    DBQU8: {
      event: 'ev-sat-showcase',
      src: 'talent',
      surface: 'socials',
      promoter: 'TAL-9MDY',
      note: 'Comic promo link',
      created: '2026-12-01T12:00:00.000Z',
    },
    ZVB5A: {
      event: 'ev-sat-showcase',
      src: 'reddit',
      surface: 'flyer',
      promoter: '',
      note: 'Downtown flyer',
      created: '2026-12-02T12:00:00.000Z',
    },
  };
  db.raw.prepare('INSERT INTO state_kv (key, value) VALUES (?, ?)').run('ss_events', JSON.stringify(events));
  db.raw.prepare('INSERT INTO state_kv (key, value) VALUES (?, ?)').run('ss_reflinks', JSON.stringify(reflinks));
  return db;
}

function makeEnv(overrides = {}, opts = {}) {
  const requested = [];
  const staticFiles = {
    '/index.html': readFileSync(resolve(ROOT, 'index.html'), 'utf8'),
    '/about.html': readFileSync(resolve(ROOT, 'about.html'), 'utf8'),
    '/pricing.html': readFileSync(resolve(ROOT, 'pricing.html'), 'utf8'),
  };
  const db = opts.withDb ? makeMockD1(`${MIGRATION_0001}\n${MIGRATION_0002}`) : undefined;
  const hubDb = opts.withHubDb ? makeHubDb() : undefined;
  const kv = opts.withKv ? makeMockKv() : undefined;
  const assets = {
    async fetch(req) {
      const p = new URL(req.url).pathname;
      requested.push(p);
      if (p in staticFiles) {
        return new Response(staticFiles[p], {
          status: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
        });
      }
      return new Response('Not Found', { status: 404 });
    },
  };
  const setandsignal = {
    async fetch(input, init) {
      const urlStr = typeof input === 'string' ? input : input.url;
      if (urlStr.endsWith('/api/v1/public/events')) {
        return new Response(
          JSON.stringify({
            events: [
              {
                id: 'pub-1',
                title: 'Public Comedy Night',
                date: '2027-03-01',
                time: '19:30',
                venue: 'Main Room',
                series: 'Comedy Night',
                live: true,
                over: false,
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (urlStr.endsWith('/api/v1/_oauth/register')) {
        return new Response(JSON.stringify({ client_id: 'ssc_test.sig123' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (urlStr.endsWith('/api/v1/_oauth/token')) {
        const bodyText = typeof init?.body === 'string' ? init.body : '';
        if (bodyText.includes('code=good-code')) {
          return new Response(
            JSON.stringify({
              scope: 'signin',
              user: {
                sub: 'hub_u1',
                kind: 'email',
                email: 'thedavidteter@gmail.com',
                email_verified: true,
                name: 'David Teter',
                role: 'exec',
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        return new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 });
      }
      return new Response('Not Found', { status: 404 });
    },
  };

  return {
    requested,
    db,
    hubDb,
    kv,
    env: {
      ASSETS: assets,
      DB: db,
      HUB_DB: hubDb,
      LINKS_KV: kv,
      SETANDSIGNAL: setandsignal,
      PUBLIC_ORIGIN: 'https://qr.setandsignal.com',
      HUB_ORIGIN: 'https://setandsignal.com',
      OPERATOR_EMAILS: 'thedavidteter@gmail.com',
      ENVIRONMENT: 'production',
      DEV_MODE: 'false',
      DEV_AUTH_BYPASS: 'false',
      FREE_PREVIEW_MODE: 'true',
      APP_VERSION: '1.0.0',
      JWT_SECRET: 'test-jwt-secret-key-0123456789abcdef',
      ...overrides,
    },
  };
}

test('GET /health and /api/contract reflect D1+KV studio mode', async () => {
  const { env } = makeEnv({}, { withDb: true, withKv: true, withHubDb: true });
  const h = await worker.fetch(new Request('https://qr.setandsignal.com/health'), env);
  assert.equal(h.status, 200);
  const hBody = await h.json();
  assert.equal(hBody.ok, true);
  assert.equal(hBody.mode, 'd1-kv-studio');
  assert.equal(hBody.version, '1.0.0');

  const c = await worker.fetch(new Request('https://qr.setandsignal.com/api/contract'), env);
  assert.equal(c.status, 200);
  assert.equal(c.headers.get('access-control-allow-origin'), '*');
  const cBody = await c.json();
  assert.equal(cBody.storage, 'd1+kv');
  assert.equal(cBody.endpoints.shortlink, '/r/:code');
  assert.equal(cBody.endpoints.qrRedirect, '/q/:code');
  assert.equal(cBody.endpoints.hubReflinks, '/api/hub/reflinks');
  assert.equal(cBody.name, 'QR Studio — Free QR Codes & Dynamic Shortlinks');
  assert.equal(cBody.capabilities.includes('styled-vector-qr'), true);
  assert.equal(cBody.capabilities.includes('custom-logo-qr'), true);
  assert.equal(cBody.capabilities.includes('contrast-guard'), true);
  assert.equal((await worker.fetch(new Request('https://qr.setandsignal.com/api/contract', { method: 'OPTIONS' }), env)).status, 204);
});

test('security validators block SSRF, self-redirect loops, reserved slugs, and preserve hash fragments', () => {
  assert.equal(validateDestinationUrl('https://setandsignal.com/shows').ok, true);
  assert.equal(validateDestinationUrl('javascript:alert(1)').ok, false);
  assert.equal(validateDestinationUrl('http://localhost:8787/test').ok, false);
  assert.equal(validateDestinationUrl('http://localhost./').ok, false);
  assert.equal(validateDestinationUrl('http://127.0.0.1/admin').ok, false);
  assert.equal(validateDestinationUrl('http://[::ffff:127.0.0.1]/').ok, false);
  assert.equal(validateDestinationUrl('http://[::ffff:7f00:1]/').ok, false);
  assert.equal(validateDestinationUrl('http://169.254.169.254/latest/meta-data').ok, false);
  assert.equal(validateDestinationUrl('https://user:pass@example.com/').ok, false);
  assert.equal(validateDestinationUrl('https://qr.setandsignal.com/r/abc', 'https://qr.setandsignal.com').ok, false);
  assert.equal(validateDestinationUrl('https://qr.setandsignal.com/q/abc', 'https://qr.setandsignal.com').ok, false);

  assert.equal(validateSlug('sat-flyer').ok, true);
  assert.equal(validateSlug('api').ok, false);
  assert.equal(validateSlug('r').ok, false);
  assert.equal(validateSlug('bad slug!').ok, false);

  const merged = buildRedirectUrl(
    'https://setandsignal.com/after-working-hours-comedy/2026-10-15?existing=1#src=talent&ref=r-dbqu8',
    { utm_source: 'talent', utm_medium: 'qr', utm_campaign: 'sat-show' },
    new URLSearchParams('m=qr&extra=ok'),
  );
  assert.match(merged, /#src=talent&ref=r-dbqu8$/);
  assert.match(merged, /existing=1/);
  assert.match(merged, /utm_source=talent/);
  assert.match(merged, /utm_medium=qr/);
  assert.match(merged, /extra=ok/);
  assert.equal(new URL(merged).searchParams.has('m'), false);
});

test('GET /_platform/summary and /_platform/orgs fail closed and report real D1 counts without fake financials', async () => {
  const { env } = makeEnv({ PLATFORM_ADMIN_TOKEN: 'fleet-tok-999' }, { withDb: true, withKv: true });
  assert.equal((await worker.fetch(new Request('https://qr.setandsignal.com/_platform/summary'), env)).status, 401);
  assert.equal((await worker.fetch(new Request('https://qr.setandsignal.com/_platform/summary?token=fleet-tok-999'), env)).status, 401);
  assert.equal((await worker.fetch(new Request('https://qr.setandsignal.com/_platform/orgs'), env)).status, 401);

  const sumRes = await worker.fetch(
    new Request('https://qr.setandsignal.com/_platform/summary', { headers: { Authorization: 'Bearer fleet-tok-999' } }),
    env,
  );
  assert.equal(sumRes.status, 200);
  const sum = await sumRes.json();
  assert.equal(sum.counts.orgs, 0);
  assert.equal(sum.counts.links, 0);
  assert.equal('mrrCents' in sum.metrics, false);
  assert.equal('paidOrgs' in sum.counts, false);

  assert.equal(checkPlatformAdminAuth(new Request('https://qr.setandsignal.com/_platform/summary'), {}), false);
});

test('Hub OAuth 2.1 SSO flow (/auth/hub -> /signin/callback -> /api/me -> /logout)', async () => {
  const { env } = makeEnv({}, { withDb: true, withKv: true });
  const start = await worker.fetch(new Request('https://qr.setandsignal.com/auth/hub?next=/'), env);
  assert.equal(start.status, 302);
  const loc = new URL(start.headers.get('location'));
  assert.equal(loc.pathname, '/api/v1/_oauth/authorize');
  const state = loc.searchParams.get('state');
  const setCookies = start.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');

  const cb = await worker.fetch(
    new Request(`https://qr.setandsignal.com/signin/callback?code=good-code&state=${encodeURIComponent(state)}`, {
      headers: { cookie: setCookies },
    }),
    env,
  );
  assert.equal(cb.status, 302);
  assert.equal(cb.headers.get('location'), '/');
  const sessionCookie = cb.headers.getSetCookie().find((c) => c.startsWith('qr_session=')).split(';')[0];

  const meRes = await worker.fetch(
    new Request('https://qr.setandsignal.com/api/me', { headers: { cookie: sessionCookie } }),
    env,
  );
  assert.equal(meRes.status, 200);
  const me = await meRes.json();
  assert.equal(me.authenticated, true);
  assert.equal(me.user.email, 'thedavidteter@gmail.com');
  assert.equal(me.user.isOperator, true);

  const outRes = await worker.fetch(
    new Request('https://qr.setandsignal.com/logout', { method: 'POST' }),
    env,
  );
  assert.equal(outRes.status, 303);
  assert.match(outRes.headers.get('set-cookie'), /Max-Age=0/);
});

test('Link CRUD, KV invalidation, /r vs /q redirects, bot filtering, analytics, and CSV export', async () => {
  const { env, kv } = makeEnv({ PLATFORM_ADMIN_TOKEN: 'op-token' }, { withDb: true, withKv: true });
  const auth = { Authorization: 'Bearer op-token', 'content-type': 'application/json' };

  // Unauthenticated /api/links returns 401
  assert.equal((await worker.fetch(new Request('https://qr.setandsignal.com/api/links'), env)).status, 401);

  // Create dynamic link
  const createRes = await worker.fetch(
    new Request('https://qr.setandsignal.com/api/links', {
      method: 'POST',
      headers: auth,
      body: JSON.stringify({
        title: 'Lobby Poster',
        slug: 'lobby1',
        destinationUrl: 'https://setandsignal.com/shows#top',
        utmSource: 'poster',
        utmMedium: 'qr',
        utmCampaign: 'feb-show',
      }),
    }),
    env,
  );
  assert.equal(createRes.status, 201);
  const { link } = await createRes.json();
  assert.equal(link.shortUrl, 'https://qr.setandsignal.com/r/lobby1');
  assert.equal(link.qrUrl, 'https://qr.setandsignal.com/q/lobby1');
  assert.equal(kv.map.has('link:lobby1'), true);

  // Duplicate slug -> 409
  const dupRes = await worker.fetch(
    new Request('https://qr.setandsignal.com/api/links', {
      method: 'POST',
      headers: auth,
      body: JSON.stringify({ slug: 'lobby1', destinationUrl: 'https://setandsignal.com/' }),
    }),
    env,
  );
  assert.equal(dupRes.status, 409);

  // Human QR scan on /q/lobby1
  const qrHit = await worker.fetch(
    new Request('https://qr.setandsignal.com/q/lobby1', {
      headers: {
        'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1',
        'cf-connecting-ip': '203.0.113.10',
      },
    }),
    env,
  );
  assert.equal(qrHit.status, 302);
  assert.match(qrHit.headers.get('location'), /^https:\/\/setandsignal\.com\/shows\?.*utm_source=poster.*#top$/);

  // Human shortlink click on /r/lobby1
  const linkHit = await worker.fetch(
    new Request('https://qr.setandsignal.com/r/lobby1', {
      headers: {
        'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0.0.0 Safari/537.36',
        referer: 'https://instagram.com/reel/abc',
        'cf-connecting-ip': '198.51.100.7',
      },
    }),
    env,
  );
  assert.equal(linkHit.status, 302);

  // Bot preview on /r/lobby1
  const botHit = await worker.fetch(
    new Request('https://qr.setandsignal.com/r/lobby1', {
      headers: { 'user-agent': 'Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)' },
    }),
    env,
  );
  assert.equal(botHit.status, 302);

  // Verify analytics detail
  const detRes = await worker.fetch(
    new Request(`https://qr.setandsignal.com/api/links/${link.id}?days=7`, { headers: auth }),
    env,
  );
  assert.equal(detRes.status, 200);
  const det = await detRes.json();
  assert.equal(det.summary.scansTotal, 3);
  assert.equal(det.summary.humanScans, 2);
  assert.equal(det.summary.botPreviews, 1);
  assert.equal(det.summary.qrScans, 1);
  assert.equal(det.summary.linkClicks, 1);
  assert.equal(det.summary.uniqueDailyEst, 2);
  assert.equal(det.dailySeries.length, 7);
  assert.equal(det.referrers.some((r) => r.label === 'instagram.com'), true);

  // Verify overview endpoint
  const ovRes = await worker.fetch(
    new Request('https://qr.setandsignal.com/api/analytics/overview?days=7', { headers: auth }),
    env,
  );
  assert.equal(ovRes.status, 200);
  const ov = await ovRes.json();
  assert.equal(ov.summary.humanScans, 2);

  // CSV export
  const csvRes = await worker.fetch(
    new Request(`https://qr.setandsignal.com/api/links/${link.id}/export.csv`, { headers: auth }),
    env,
  );
  assert.equal(csvRes.status, 200);
  assert.match(csvRes.headers.get('content-type'), /text\/csv/);
  const csvText = await csvRes.text();
  assert.match(csvText, /scanned_at,day_key,channel,is_bot/);
  assert.match(csvText, /"Slack"/);

  // PATCH destination updates KV immediately
  const patchRes = await worker.fetch(
    new Request(`https://qr.setandsignal.com/api/links/${link.id}`, {
      method: 'PATCH',
      headers: auth,
      body: JSON.stringify({ destinationUrl: 'https://tickets.setandsignal.com/new-url' }),
    }),
    env,
  );
  assert.equal(patchRes.status, 200);
  const movedHit = await worker.fetch(new Request('https://qr.setandsignal.com/q/lobby1'), env);
  assert.match(movedHit.headers.get('location'), /^https:\/\/tickets\.setandsignal\.com\/new-url/);

  // Pause -> 410
  await worker.fetch(
    new Request(`https://qr.setandsignal.com/api/links/${link.id}`, {
      method: 'PATCH',
      headers: auth,
      body: JSON.stringify({ active: false }),
    }),
    env,
  );
  assert.equal((await worker.fetch(new Request('https://qr.setandsignal.com/r/lobby1'), env)).status, 410);

  // Unknown -> 404
  assert.equal((await worker.fetch(new Request('https://qr.setandsignal.com/r/missing-slug'), env)).status, 404);

  // Delete -> removes from DB & KV
  assert.equal((await worker.fetch(new Request(`https://qr.setandsignal.com/api/links/${link.id}`, { method: 'DELETE', headers: auth }), env)).status, 200);
  assert.equal(kv.map.has('link:lobby1'), false);
});

test('Set & Signal Hub events/reflinks sync, operator gate, and batch tracked sheet minting', async () => {
  const { env } = makeEnv({ PLATFORM_ADMIN_TOKEN: 'op-tok' }, { withDb: true, withKv: true, withHubDb: true });
  const opHeaders = { Authorization: 'Bearer op-tok', 'content-type': 'application/json' };

  // Non-operator member JWT can read public events API fallback but gets 403 on reflinks
  const memberJwt = await signSession(env.JWT_SECRET, {
    sub: 'acc_member1',
    email: 'guest@example.com',
    name: 'Guest',
    role: 'member',
    orgSlug: 'default',
  });
  const memberEv = await worker.fetch(
    new Request('https://qr.setandsignal.com/api/hub/events', { headers: { cookie: `qr_session=${memberJwt}` } }),
    env,
  );
  assert.equal(memberEv.status, 200);
  const memberEvBody = await memberEv.json();
  assert.equal(memberEvBody.source, 'public_api');
  assert.equal(memberEvBody.events[0].id, 'pub-1');

  const memberRef = await worker.fetch(
    new Request('https://qr.setandsignal.com/api/hub/reflinks', { headers: { cookie: `qr_session=${memberJwt}` } }),
    env,
  );
  assert.equal(memberRef.status, 403);

  // Operator reads full HUB_DB events (excludes archived by default) and reflinks
  const opEv = await worker.fetch(new Request('https://qr.setandsignal.com/api/hub/events', { headers: opHeaders }), env);
  const opEvBody = await opEv.json();
  assert.equal(opEvBody.source, 'hub_db');
  assert.equal(opEvBody.count, 1);
  assert.equal(opEvBody.events[0].id, 'ev-sat-showcase');

  const opRef = await worker.fetch(new Request('https://qr.setandsignal.com/api/hub/reflinks', { headers: opHeaders }), env);
  const opRefBody = await opRef.json();
  assert.equal(opRefBody.count, 2);

  // Sync reflinks for event
  const syncRes = await worker.fetch(
    new Request('https://qr.setandsignal.com/api/links/sync-reflinks', {
      method: 'POST',
      headers: opHeaders,
      body: JSON.stringify({ eventId: 'ev-sat-showcase' }),
    }),
    env,
  );
  assert.equal(syncRes.status, 200);
  const syncBody = await syncRes.json();
  assert.equal(syncBody.created, 2);
  assert.equal(syncBody.skipped, 0);

  // Re-sync is idempotent
  const syncAgain = await worker.fetch(
    new Request('https://qr.setandsignal.com/api/links/sync-reflinks', {
      method: 'POST',
      headers: opHeaders,
      body: JSON.stringify({ eventId: 'ev-sat-showcase' }),
    }),
    env,
  );
  const syncAgainBody = await syncAgain.json();
  assert.equal(syncAgainBody.created, 0);
  assert.equal(syncAgainBody.skipped, 2);

  // Batch mint tracked station sheets
  const batchRes = await worker.fetch(
    new Request('https://qr.setandsignal.com/api/links/batch', {
      method: 'POST',
      headers: opHeaders,
      body: JSON.stringify({
        destinationUrl: 'https://setandsignal.com/saturday-showcase/2027-02-14',
        eventId: 'ev-sat-showcase',
        eventName: 'Saturday Showcase',
        prefix: 'sat',
        areas: [{ name: 'Main Floor', code: 'MF' }, { name: 'Door', code: 'DR' }],
        count: 2,
      }),
    }),
    env,
  );
  assert.equal(batchRes.status, 201);
  const batchBody = await batchRes.json();
  assert.equal(batchBody.count, 4);
  assert.equal(batchBody.links[0].qrUrl, 'https://qr.setandsignal.com/q/sat-mf-001');
});

test('Static / and script-free /about remove legacy estate-sale copy and wrangler.jsonc binds D1/KV/Hub', async () => {
  const { env, requested } = makeEnv();

  const home = await worker.fetch(new Request('https://qr.setandsignal.com/'), env);
  assert.equal(home.status, 200);
  assert.equal(requested.at(-1), '/index.html');
  const homeHtml = await home.text();
  assert.equal(/caring transitions|estate sale|oak street/i.test(homeHtml), false);

  for (const path of ['/about', '/about/']) {
    const about = await worker.fetch(new Request(`https://qr.setandsignal.com${path}`), env);
    assert.equal(about.status, 200);
    assert.equal(requested.at(-1), '/about.html');
    const html = await about.text();
    assert.equal(/<script\b/i.test(html.replace(/<script\s+type="application\/ld\+json">[\s\S]*?<\/script>/gi, '')), false, 'about.html must be script-free');
    assert.equal(/caring transitions|estate sale/i.test(html), false);
    assert.equal(html.trim().endsWith('</html>'), true);
    assert.match(html, /Free Founding Preview/i);
    assert.match(html, /https:\/\/setandsignal\.com\/apps/);
  }

  const cfg = JSON.parse(readFileSync(resolve(HERE, '../wrangler.jsonc'), 'utf8'));
  assert.equal(cfg.routes[0].pattern, 'qr.setandsignal.com/*');
  assert.equal(cfg.d1_databases.some((d) => d.binding === 'DB' && d.database_name === 'qr-gen-db'), true);
  assert.equal(cfg.d1_databases.some((d) => d.binding === 'HUB_DB' && d.database_name === 'setandsignal_db'), true);
  assert.equal(cfg.kv_namespaces.some((k) => k.binding === 'LINKS_KV'), true);
  assert.equal(cfg.services.some((s) => s.binding === 'SETANDSIGNAL' && s.service === 'setandsignal'), true);
  assert.equal(cfg.observability.enabled, true);
  assert.equal(cfg.observability.traces.enabled, true);
});

test('Secrets Store dual-read authenticates /_platform/summary and /api/links with graceful fallback', async () => {
  const { env } = makeEnv(
    {
      PLATFORM_ADMIN_TOKEN: 'legacy-tok',
      PLATFORM_ADMIN_TOKEN_STORE: { async get() { return 'store-tok-abc'; } },
    },
    { withDb: true, withKv: true },
  );

  // Store binding takes precedence over legacy token
  assert.equal(
    (await worker.fetch(new Request('https://qr.setandsignal.com/_platform/summary', { headers: { Authorization: 'Bearer legacy-tok' } }), env)).status,
    401,
  );
  assert.equal(
    (await worker.fetch(new Request('https://qr.setandsignal.com/_platform/summary', { headers: { Authorization: 'Bearer store-tok-abc' } }), env)).status,
    200,
  );
  assert.equal(
    (await worker.fetch(new Request('https://qr.setandsignal.com/api/links', { headers: { Authorization: 'Bearer store-tok-abc' } }), env)).status,
    200,
  );

  // If store .get() throws, falls back to legacy PLATFORM_ADMIN_TOKEN
  const fallbackEnv = {
    ...env,
    PLATFORM_ADMIN_TOKEN_STORE: { async get() { throw new Error('store hiccup'); } },
  };
  assert.equal(
    (await worker.fetch(new Request('https://qr.setandsignal.com/_platform/summary', { headers: { Authorization: 'Bearer legacy-tok' } }), fallbackEnv)).status,
    200,
  );
});

function loadQrEngine() {
  const ctx = vm.createContext({
    console,
    Math,
    Object,
    Array,
    String,
    Number,
    Boolean,
    RegExp,
    encodeURIComponent,
    decodeURIComponent,
    JSON,
  });
  ctx.globalThis = ctx;
  ctx.window = ctx;
  vm.runInContext(readFileSync(resolve(ROOT, 'qrcode-generator.js'), 'utf8'), ctx);
  vm.runInContext(readFileSync(resolve(ROOT, 'qr-engine.js'), 'utf8'), ctx);
  return ctx.QREngine;
}

test('qr-engine renders all module/eye shapes, guards contrast, caps logo area, escapes text, and validates images', () => {
  const QREngine = loadQrEngine();
  assert.ok(QREngine);

  // All 5 module styles x 3 eye styles render valid SVGs
  for (const moduleStyle of ['rounded', 'square', 'dots', 'soft-square', 'diamond-dots']) {
    for (const eyeStyle of ['rounded', 'square', 'pill']) {
      const res = QREngine.renderQrSvg('https://example.com/menu', {
        moduleStyle,
        eyeStyle,
        eyeAccent: true,
        colorDark: '#16181a',
        colorAccent: '#1b4f8c',
        accentMix: 0.6,
      });
      assert.equal(res.ok, true, `${moduleStyle}/${eyeStyle} should render`);
      assert.match(res.svg, /^<svg\b[\s\S]*<\/svg>$/);
      assert.equal(res.scannable, true);
    }
  }

  // Contrast guard clamps low-contrast gradient accent back toward ink (>= 4.5:1)
  const lowContrast = QREngine.renderQrSvg('https://example.com', {
    colorDark: '#16181a',
    colorAccent: '#eeeeee',
    colorLight: '#ffffff',
    accentMix: 1,
    contrastGuard: true,
  });
  assert.equal(lowContrast.ok, true);
  assert.equal(lowContrast.minContrast >= 4.5, true);
  assert.equal(lowContrast.scannable, true);
  assert.equal(QREngine.contrastRatio(lowContrast.effectiveAccent, '#ffffff') >= 4.5, true);

  // Logo area cap clamps cover <= 0.16 even when caller requests 0.9
  for (const logoShape of ['diamond', 'circle', 'rounded']) {
    const logoRes = QREngine.renderQrSvg('https://example.com/brand', {
      logoMode: 'text',
      logoText: 'CAFE',
      logoShape,
      logoScale: 0.9,
      level: 'L', // must upgrade to H automatically when logo is active
    });
    assert.equal(logoRes.ok, true);
    assert.equal(logoRes.level, 'H');
    assert.equal(logoRes.cover <= 0.16, true, `${logoShape} cover ${logoRes.cover} exceeds 0.16`);
  }

  // Text logo escapes XML characters
  const escaped = QREngine.renderQrSvg('https://example.com', {
    logoMode: 'text',
    logoText: '<A&B>',
  });
  assert.equal(escaped.ok, true);
  assert.equal(escaped.svg.includes('&lt;A&amp;B&gt;'), true);
  assert.equal(escaped.svg.includes('<A&B>'), false);

  // Image logo allows valid base64 data URI and rejects javascript:/https:// URLs
  const pngDataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const okImg = QREngine.renderQrSvg('https://example.com', {
    logoMode: 'image',
    logoImageDataUrl: pngDataUrl,
  });
  assert.equal(okImg.ok, true);
  assert.equal(okImg.logoActive, true);
  assert.equal(okImg.svg.includes('<image href="' + pngDataUrl + '"'), true);

  for (const badUrl of ['javascript:alert(1)', 'https://evil.example/x.png', 'data:image/svg+xml;base64,PHN2Zz4=']) {
    const badImg = QREngine.renderQrSvg('https://example.com', {
      logoMode: 'image',
      logoImageDataUrl: badUrl,
    });
    assert.equal(badImg.logoActive, false);
    assert.equal(badImg.svg.includes('<image'), false);
  }

  // Wi-Fi payload escaping
  const wifi = QREngine.buildPayload('wifi', {
    ssid: 'Cafe;Guest:1',
    encryption: 'WPA',
    password: 'p\\a,ss',
    hidden: true,
  });
  assert.equal(wifi, 'WIFI:T:WPA;S:Cafe\\;Guest\\:1;P:p\\\\a\\,ss;H:true;;');

  // Print documents (1-up and 8-up) omit forced Set & Signal lockup
  const oneUp = QREngine.buildPrintDocumentHtml({
    title: 'Guest Wi-Fi',
    svg: okImg.svg,
    headerText: 'GUEST WI-FI',
    caption: 'Scan to connect',
    sizeInches: 3,
    sheetOf8: false,
  });
  assert.equal(oneUp.includes('GUEST WI-FI'), true);
  assert.equal(/Set\s*&amp;\s*Signal/i.test(oneUp), false);
  const eightUp = QREngine.buildPrintDocumentHtml({
    title: 'Table Card',
    svg: okImg.svg,
    caption: 'Table Menu',
    sheetOf8: true,
  });
  assert.equal((eightUp.match(/class="qcard"/g) || []).length, 8);
});

test('POST /api/links and PATCH /api/links/:id persist expanded qrStyle and strip unsafe values', async () => {
  const { env } = makeEnv({ PLATFORM_ADMIN_TOKEN: 'op-tok' }, { withDb: true, withKv: true });
  const headers = { Authorization: 'Bearer op-tok', 'content-type': 'application/json' };

  const createRes = await worker.fetch(
    new Request('https://qr.setandsignal.com/api/links', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        destinationUrl: 'https://example.com/menu',
        title: 'Menu Flyer',
        slug: 'menu1',
        qrStyle: {
          colorDark: '#123A68',
          colorAccent: '#2B77C9',
          colorLight: 'not-a-hex',
          accentMix: 1.8,
          transparentBg: true,
          eyeAccent: true,
          logoBorder: false,
          contrastGuard: true,
          moduleStyle: 'dots',
          eyeStyle: 'pill',
          logoMode: 'image',
          logoImageDataUrl: 'data:image/png;base64,AAAA',
          logoShape: 'circle',
          logoText: 'MENU12345',
          logoScale: 0.9,
          headerText: '  OPEN DAILY  ',
          caption: 'Scan for menu',
          subCaption: 'example.com/menu',
        },
      }),
    }),
    env,
  );
  assert.equal(createRes.status, 201);
  const created = (await createRes.json()).link;
  assert.equal(created.qrStyle.colorDark, '#123a68');
  assert.equal(created.qrStyle.colorAccent, '#2b77c9');
  assert.equal(created.qrStyle.colorLight, undefined);
  assert.equal(created.qrStyle.accentMix, 1);
  assert.equal(created.qrStyle.transparentBg, true);
  assert.equal(created.qrStyle.eyeAccent, true);
  assert.equal(created.qrStyle.logoBorder, false);
  assert.equal(created.qrStyle.contrastGuard, true);
  assert.equal(created.qrStyle.moduleStyle, 'dots');
  assert.equal(created.qrStyle.eyeStyle, 'pill');
  assert.equal(created.qrStyle.logoMode, undefined);
  assert.equal(created.qrStyle.logoImageDataUrl, undefined);
  assert.equal(created.qrStyle.logoShape, 'circle');
  assert.equal(created.qrStyle.logoText, 'MENU12');
  assert.equal(created.qrStyle.logoScale, 0.34);
  assert.equal(created.qrStyle.headerText, 'OPEN DAILY');
  assert.equal(created.qrStyle.caption, 'Scan for menu');
  assert.equal(created.qrStyle.subCaption, 'example.com/menu');

  const patchRes = await worker.fetch(
    new Request(`https://qr.setandsignal.com/api/links/${created.id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({
        qrStyle: {
          colorDark: '#16181a',
          moduleStyle: 'rounded',
          eyeStyle: 'square',
          logoMode: 'text',
          logoText: 'HI',
        },
      }),
    }),
    env,
  );
  assert.equal(patchRes.status, 200);
  const patched = (await patchRes.json()).link;
  assert.equal(patched.qrStyle.moduleStyle, 'rounded');
  assert.equal(patched.qrStyle.eyeStyle, 'square');
  assert.equal(patched.qrStyle.logoMode, 'text');
  assert.equal(patched.qrStyle.logoText, 'HI');
});

test('Community-first index.html, script-free about.html and pricing.html avoid heavy hub branding', async () => {
  const { env } = makeEnv();
  const homeHtml = await (await worker.fetch(new Request('https://qr.setandsignal.com/'), env)).text();
  assert.match(homeHtml, /<title>QR Studio\b/);
  assert.equal(/<h1>[^<]*Set\s*&amp;\s*Signal/i.test(homeHtml), false);
  assert.equal(homeHtml.includes('qrcode-generator.js'), true);
  assert.equal(homeHtml.includes('qr-engine.js'), true);
  assert.equal(homeHtml.includes('easy.qrcode.min.js'), false);

  for (const path of ['/about', '/pricing']) {
    const res = await worker.fetch(new Request(`https://qr.setandsignal.com${path}`), env);
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.equal(/<script\b/i.test(html.replace(/<script\s+type="application\/ld\+json">[\s\S]*?<\/script>/gi, '')), false, `${path} must be script-free`);
    assert.equal(/caring transitions|estate sale|oak street/i.test(html), false);
    assert.match(html, /QR Studio/);
    assert.match(html, /https:\/\/setandsignal\.com\/apps/);
  }
});

test('QR Studio serves /robots.txt, /sitemap.xml, /og-card.png, /help, standardized /about SEO, and batch progress bar', async () => {
  const { env } = makeEnv();

  const robots = await worker.fetch(new Request('https://qr.setandsignal.com/robots.txt'), env);
  assert.equal(robots.status, 200);
  assert.match(await robots.text(), /Sitemap: https:\/\/qr\.setandsignal\.com\/sitemap\.xml/);

  const sitemap = await worker.fetch(new Request('https://qr.setandsignal.com/sitemap.xml'), env);
  assert.equal(sitemap.status, 200);
  assert.match(await sitemap.text(), /https:\/\/qr\.setandsignal\.com\/help/);

  const og = await worker.fetch(new Request('https://qr.setandsignal.com/og-card.png'), env);
  assert.equal(og.status, 200);
  assert.equal(og.headers.get('content-type'), 'image/png');
  const bytes = new Uint8Array(await og.arrayBuffer());
  assert.equal(bytes[0], 0x89);
  assert.equal(bytes[1], 0x50);

  const helpRes = await worker.fetch(new Request('https://qr.setandsignal.com/help'), env);
  assert.equal(helpRes.status, 200);
  const helpHtml = await helpRes.text();
  assert.match(helpHtml, /<header/);
  assert.match(helpHtml, /<main/);
  assert.match(helpHtml, /<details/);
  assert.match(helpHtml, /Provided free to the community by/);
  assert.match(helpHtml, /How this connects across the ecosystem/);
  assert.match(helpHtml, /hello@setandsignal\.com/);

  const aboutHtml = await (await worker.fetch(new Request('https://qr.setandsignal.com/about'), env)).text();
  assert.match(aboutHtml, /Who it's for/);
  assert.match(aboutHtml, /What it solves \/ replaces/);
  assert.match(aboutHtml, /Your first 3 minutes \(happy path\)/);
  assert.match(aboutHtml, /application\/ld\+json/);
  assert.match(aboutHtml, /hello@setandsignal\.com/);

  const homeHtml = await (await worker.fetch(new Request('https://qr.setandsignal.com/'), env)).text();
  assert.match(homeHtml, /<progress[^>]*id="batchProgressBar"/);
  assert.match(homeHtml, /ss-ui\.js/);
  assert.match(homeHtml, /hello@setandsignal\.com/);
});

test('Hub SSO resolves canonical orgSlug from plan.room (ignoring hubUser.site), enables co-member sharing, and isolates other orgs', async () => {
  const { env } = makeEnv({ PLATFORM_ADMIN_TOKEN: 'plat-tok-xyz' }, { withDb: true, withKv: true });

  // Mock Hub returning site="https://setandsignal.com" alongside plan.room="clownetownpresents"
  let activePersona = 'alice';
  env.SETANDSIGNAL = {
    async fetch(input, init) {
      const urlStr = typeof input === 'string' ? input : input.url;
      if (urlStr.endsWith('/api/v1/_oauth/register')) {
        return new Response(JSON.stringify({ client_id: 'ssc_qr.sig1' }), { status: 200 });
      }
      if (urlStr.endsWith('/api/v1/_oauth/token')) {
        const bodyText = typeof init?.body === 'string' ? init.body : '';
        if (!bodyText.includes('code=ok-code')) {
          return new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 });
        }
        if (activePersona === 'alice') {
          return new Response(JSON.stringify({
            scope: 'signin',
            user: {
              sub: 'hub_alice',
              kind: 'email',
              email: 'alice@clownetown.example',
              email_verified: true,
              name: 'Alice',
              role: 'operator',
              site: 'https://setandsignal.com',
              plan: { room: 'clownetownpresents', tier: 'pro' },
            },
          }), { status: 200 });
        }
        if (activePersona === 'bob') {
          return new Response(JSON.stringify({
            scope: 'signin',
            user: {
              sub: 'hub_bob',
              kind: 'email',
              email: 'bob@clownetown.example',
              email_verified: true,
              name: 'Bob',
              role: 'member',
              site: 'https://setandsignal.com',
              orgSlug: 'clownetownpresents',
              hubRoomSlug: 'clownetownpresents',
            },
          }), { status: 200 });
        }
        return new Response(JSON.stringify({
          scope: 'signin',
          user: {
            sub: 'hub_other',
            kind: 'email',
            email: 'carol@otherroom.example',
            email_verified: true,
            name: 'Carol',
            role: 'operator',
            site: 'https://setandsignal.com',
            plan: { room: 'other-venue', tier: 'free' },
          },
        }), { status: 200 });
      }
      return new Response('Not found', { status: 404 });
    },
  };

  async function ssoSignIn(persona) {
    activePersona = persona;
    const start = await worker.fetch(new Request('https://qr.setandsignal.com/auth/hub?next=/'), env);
    assert.equal(start.status, 302);
    const state = new URL(start.headers.get('location')).searchParams.get('state');
    const cookies = start.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
    const cb = await worker.fetch(
      new Request(`https://qr.setandsignal.com/signin/callback?code=ok-code&state=${encodeURIComponent(state)}`, {
        headers: { cookie: cookies },
      }),
      env,
    );
    assert.equal(cb.status, 302);
    return cb.headers.getSetCookie().find((c) => c.startsWith('qr_session=')).split(';')[0];
  }

  const aliceCookie = await ssoSignIn('alice');
  const bobCookie = await ssoSignIn('bob');
  const carolCookie = await ssoSignIn('carol');

  // Verify /api/me resolves canonical orgSlug, NOT https://setandsignal.com
  const aliceMe = await (await worker.fetch(new Request('https://qr.setandsignal.com/api/me', { headers: { cookie: aliceCookie } }), env)).json();
  assert.equal(aliceMe.user.orgSlug, 'clownetownpresents');
  assert.equal(aliceMe.user.isOperator, false); // Not a global fleet operator
  assert.equal(aliceMe.user.isOrgAdmin, true);

  const bobMe = await (await worker.fetch(new Request('https://qr.setandsignal.com/api/me', { headers: { cookie: bobCookie } }), env)).json();
  assert.equal(bobMe.user.orgSlug, 'clownetownpresents');

  // Alice creates an org-scoped link
  const createRes = await worker.fetch(
    new Request('https://qr.setandsignal.com/api/links', {
      method: 'POST',
      headers: { cookie: aliceCookie, 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'Clown Town Flyer', slug: 'clown1', destinationUrl: 'https://setandsignal.com/clownetownpresents' }),
    }),
    env,
  );
  assert.equal(createRes.status, 201);
  const { link: aliceLink } = await createRes.json();
  assert.equal(aliceLink.org_slug, 'clownetownpresents');

  // Alice cannot spoof orgSlug to another org
  const spoofRes = await worker.fetch(
    new Request('https://qr.setandsignal.com/api/links', {
      method: 'POST',
      headers: { cookie: aliceCookie, 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'Spoof', destinationUrl: 'https://setandsignal.com/', orgSlug: 'other-venue' }),
    }),
    env,
  );
  assert.equal(spoofRes.status, 403);

  // Co-member Bob sees and can update Alice's org-scoped link
  const bobLinks = await (await worker.fetch(new Request('https://qr.setandsignal.com/api/links', { headers: { cookie: bobCookie } }), env)).json();
  assert.equal(bobLinks.links.length, 1);
  assert.equal(bobLinks.links[0].id, aliceLink.id);

  const bobDetail = await worker.fetch(new Request(`https://qr.setandsignal.com/api/links/${aliceLink.id}`, { headers: { cookie: bobCookie } }), env);
  assert.equal(bobDetail.status, 200);

  const bobOv = await (await worker.fetch(new Request('https://qr.setandsignal.com/api/analytics/overview', { headers: { cookie: bobCookie } }), env)).json();
  assert.equal(bobOv.summary.totalLinks, 1);

  // Carol (other-venue) is strictly isolated (0 links in list, 403 on detail/patch/delete)
  const carolLinks = await (await worker.fetch(new Request('https://qr.setandsignal.com/api/links', { headers: { cookie: carolCookie } }), env)).json();
  assert.equal(carolLinks.links.length, 0);
  assert.equal((await worker.fetch(new Request(`https://qr.setandsignal.com/api/links/${aliceLink.id}`, { headers: { cookie: carolCookie } }), env)).status, 403);
  assert.equal((await worker.fetch(new Request(`https://qr.setandsignal.com/api/links/${aliceLink.id}`, { method: 'DELETE', headers: { cookie: carolCookie } }), env)).status, 403);

  // /_platform/summary & /_platform/orgs report real canonical org counts
  const fedHeaders = { Authorization: 'Bearer plat-tok-xyz' };
  const sum = await (await worker.fetch(new Request('https://qr.setandsignal.com/_platform/summary', { headers: fedHeaders }), env)).json();
  assert.equal(sum.counts.orgs, 2); // clownetownpresents + other-venue
  assert.equal(sum.counts.links, 1);

  const orgsBody = await (await worker.fetch(new Request('https://qr.setandsignal.com/_platform/orgs', { headers: fedHeaders }), env)).json();
  assert.equal(orgsBody.orgs.length, 3);
  assert.equal(orgsBody.orgs.some((o) => o.org_slug === 'clownetownpresents' && o.hubRoomSlug === 'clownetownpresents' && o.links_count === 1), true);
  assert.equal(orgsBody.orgs.some((o) => o.org_slug.includes('https://')), false);
});

test('QR Studio adopts prefers-color-scheme light/dark tokens, #E11D48/#9F1239 palette, and custom SVG logo', () => {
  const iconSvg = readFileSync(resolve(ROOT, 'icon.svg'), 'utf8');
  const qrCss = readFileSync(resolve(ROOT, 'qr.css'), 'utf8');
  const indexHtml = readFileSync(resolve(ROOT, 'index.html'), 'utf8');
  const aboutHtml = readFileSync(resolve(ROOT, 'about.html'), 'utf8');
  const pricingHtml = readFileSync(resolve(ROOT, 'pricing.html'), 'utf8');

  assert.match(iconSvg, /^<svg\b[^>]*xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.match(iconSvg, /#E11D48/i);
  assert.match(qrCss, /color-scheme:\s*light dark/);
  assert.match(qrCss, /@media\s*\(prefers-color-scheme:\s*dark\)/);
  assert.match(qrCss, /#9f1239/i);
  assert.match(qrCss, /#e11d48/i);

  for (const [name, html] of [['index.html', indexHtml], ['about.html', aboutHtml], ['pricing.html', pricingHtml]]) {
    assert.match(html, /href="\/icon\.svg"/, `${name} should reference /icon.svg`);
    assert.match(html, /prefers-color-scheme:\s*dark/, `${name} should include dark theme metadata/styles`);
    assert.match(html, /<svg\b[^>]*class="brand-logo"/, `${name} should render inline SVG logo`);
  }
});

test('Hub viewer co-member can read org links (200) but receives 403 on write/delete link mutations', async () => {
  const { env } = makeEnv({}, { withDb: true, withKv: true });

  let persona = 'admin';
  env.SETANDSIGNAL = {
    async fetch(input, init) {
      const urlStr = typeof input === 'string' ? input : input.url;
      if (urlStr.endsWith('/api/v1/_oauth/register')) {
        return new Response(JSON.stringify({ client_id: 'ssc_qr_rbac.sig' }), { status: 200 });
      }
      if (urlStr.endsWith('/api/v1/_oauth/token')) {
        const bodyText = typeof init?.body === 'string' ? init.body : '';
        if (!bodyText.includes('code=rbac-code')) {
          return new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 });
        }
        if (persona === 'admin') {
          return new Response(JSON.stringify({
            scope: 'signin',
            user: {
              sub: 'hub_admin_1',
              kind: 'email',
              email: 'admin@venue-rbac.example',
              email_verified: true,
              name: 'Admin',
              role: 'admin',
              orgSlug: 'venue-rbac',
              hubRoomSlug: 'venue-rbac',
            },
          }), { status: 200 });
        }
        return new Response(JSON.stringify({
          scope: 'signin',
          user: {
            sub: 'hub_viewer_1',
            kind: 'email',
            email: 'viewer@venue-rbac.example',
            email_verified: true,
            name: 'Viewer',
            role: 'viewer',
            orgSlug: 'venue-rbac',
            hubRoomSlug: 'venue-rbac',
          },
        }), { status: 200 });
      }
      return new Response('Not found', { status: 404 });
    },
  };

  async function ssoLogin(who) {
    persona = who;
    const start = await worker.fetch(new Request('https://qr.setandsignal.com/auth/hub?next=/'), env);
    assert.equal(start.status, 302);
    const state = new URL(start.headers.get('location')).searchParams.get('state');
    const cookies = start.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
    const cb = await worker.fetch(
      new Request(`https://qr.setandsignal.com/signin/callback?code=rbac-code&state=${encodeURIComponent(state)}`, {
        headers: { cookie: cookies },
      }),
      env,
    );
    assert.equal(cb.status, 302);
    return cb.headers.getSetCookie().find((c) => c.startsWith('qr_session=')).split(';')[0];
  }

  const adminCookie = await ssoLogin('admin');
  const viewerCookie = await ssoLogin('viewer');

  const viewerMe = await (await worker.fetch(
    new Request('https://qr.setandsignal.com/api/me', { headers: { cookie: viewerCookie } }),
    env,
  )).json();
  assert.equal(viewerMe.user.orgSlug, 'venue-rbac');
  assert.equal(viewerMe.user.isOrgAdmin, false);

  // Admin creates a link in venue-rbac
  const createdRes = await worker.fetch(
    new Request('https://qr.setandsignal.com/api/links', {
      method: 'POST',
      headers: { cookie: adminCookie, 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'RBAC Flyer', slug: 'rbac1', destinationUrl: 'https://setandsignal.com/venue-rbac' }),
    }),
    env,
  );
  assert.equal(createdRes.status, 201);
  const { link } = await createdRes.json();

  // Viewer co-member CAN read org links and analytics (200)
  assert.equal(
    (await worker.fetch(new Request('https://qr.setandsignal.com/api/links', { headers: { cookie: viewerCookie } }), env)).status,
    200,
  );
  assert.equal(
    (await worker.fetch(new Request(`https://qr.setandsignal.com/api/links/${link.id}`, { headers: { cookie: viewerCookie } }), env)).status,
    200,
  );
  assert.equal(
    (await worker.fetch(new Request('https://qr.setandsignal.com/api/analytics/overview', { headers: { cookie: viewerCookie } }), env)).status,
    200,
  );

  // Viewer co-member receives 403 Forbidden on write/delete link mutation routes
  assert.equal(
    (await worker.fetch(
      new Request('https://qr.setandsignal.com/api/links', {
        method: 'POST',
        headers: { cookie: viewerCookie, 'content-type': 'application/json' },
        body: JSON.stringify({ title: 'Viewer Attempt', destinationUrl: 'https://setandsignal.com/' }),
      }),
      env,
    )).status,
    403,
  );
  assert.equal(
    (await worker.fetch(
      new Request('https://qr.setandsignal.com/api/links/batch', {
        method: 'POST',
        headers: { cookie: viewerCookie, 'content-type': 'application/json' },
        body: JSON.stringify({ destinationUrl: 'https://setandsignal.com/', areas: [{ name: 'Door', code: 'DR' }], count: 1 }),
      }),
      env,
    )).status,
    403,
  );
  assert.equal(
    (await worker.fetch(
      new Request(`https://qr.setandsignal.com/api/links/${link.id}`, {
        method: 'PATCH',
        headers: { cookie: viewerCookie, 'content-type': 'application/json' },
        body: JSON.stringify({ title: 'Tampered' }),
      }),
      env,
    )).status,
    403,
  );
  assert.equal(
    (await worker.fetch(
      new Request(`https://qr.setandsignal.com/api/links/${link.id}`, {
        method: 'PUT',
        headers: { cookie: viewerCookie, 'content-type': 'application/json' },
        body: JSON.stringify({ title: 'Tampered' }),
      }),
      env,
    )).status,
    403,
  );
  assert.equal(
    (await worker.fetch(
      new Request(`https://qr.setandsignal.com/api/links/${link.id}`, {
        method: 'DELETE',
        headers: { cookie: viewerCookie },
      }),
      env,
    )).status,
    403,
  );
});

test('QR-Gen dormant checkout (503), [app:qr-gen] origin tags, fail-closed webhooks (401), idempotent upgrade, and 100-link 402 cap bypass', async () => {
  const { db, env: envDormant } = makeEnv(
    { PLATFORM_ADMIN_TOKEN: 'qr-plat-tok-888' },
    { withDb: true, withKv: true },
  );

  // 1. /embed/ss-checkout.js serves exact vendored platform-core JS
  const embedRes = await worker.fetch(new Request('https://qr.setandsignal.com/embed/ss-checkout.js'), envDormant);
  assert.equal(embedRes.status, 200);
  assert.match(embedRes.headers.get('content-type') || '', /javascript/);
  assert.equal(embedRes.headers.get('access-control-allow-origin'), '*');
  assert.equal(await embedRes.text(), VENDORED_CHECKOUT_JS);

  // 2. Unauth -> 401; non-admin viewer -> 403
  assert.equal(
    (
      await worker.fetch(
        new Request('https://qr.setandsignal.com/v1/billing/checkout', { method: 'POST', body: '{}' }),
        envDormant,
      )
    ).status,
    401,
  );
  const viewerJwt = await signSession(envDormant.JWT_SECRET, {
    sub: 'acc_viewer',
    email: 'viewer@club.org',
    name: 'Viewer',
    role: 'viewer',
    hubRole: 'viewer',
    orgSlug: 'org-qr-paid',
  });
  assert.equal(
    (
      await worker.fetch(
        new Request('https://qr.setandsignal.com/v1/billing/checkout', {
          method: 'POST',
          headers: { Authorization: `Bearer ${viewerJwt}`, 'content-type': 'application/json' },
          body: JSON.stringify({ plan: 'pro' }),
        }),
        envDormant,
      )
    ).status,
    403,
  );

  // 3. Admin session gets 503 billing_not_configured when secrets unset
  const adminJwt = await signSession(envDormant.JWT_SECRET, {
    sub: 'acc_admin',
    email: 'owner@club.org',
    name: 'Owner',
    role: 'owner',
    hubRole: 'owner',
    orgSlug: 'org-qr-paid',
  });
  const dormantCo = await worker.fetch(
    new Request('https://qr.setandsignal.com/v1/billing/checkout', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminJwt}`, 'content-type': 'application/json' },
      body: JSON.stringify({ plan: 'pro' }),
    }),
    envDormant,
  );
  assert.equal(dormantCo.status, 503);
  assert.deepEqual(await dormantCo.json(), { error: 'billing_not_configured' });

  // 4. Configured Stripe & Square checkouts stamp [app:qr-gen] and upsert orgs row
  const envActive = {
    ...envDormant,
    STRIPE_SECRET_KEY: 'sk_test_qr_mock',
    STRIPE_WEBHOOK_SECRET: 'whsec_qr_test',
    SQUARE_ACCESS_TOKEN: 'sq_test_qr_tok',
    SQUARE_LOCATION_ID: 'L0H1ZV96VH5N6',
    SQUARE_WEBHOOK_SIGNATURE_KEY: 'sq_wh_qr_key',
  };

  const origFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    const urlStr = String(url);
    calls.push({ url: urlStr, body: String(init?.body || '') });
    if (urlStr.includes('api.stripe.com')) {
      return new Response(JSON.stringify({ id: 'cs_qr_1', url: 'https://checkout.stripe.com/c/pay/cs_qr_1' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    return new Response(
      JSON.stringify({ payment_link: { id: 'pl_qr_1', url: 'https://square.link/u/qr_1', order_id: 'sqo_q1' } }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };

  try {
    const stripeRes = await worker.fetch(
      new Request('https://qr.setandsignal.com/v1/billing/checkout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminJwt}`, 'content-type': 'application/json' },
        body: JSON.stringify({ provider: 'stripe', plan: 'pro' }),
      }),
      envActive,
    );
    assert.equal(stripeRes.status, 200);
    const stripeBody = await stripeRes.json();
    assert.equal(stripeBody.originTag, '[app:qr-gen]');
    assert.match(calls[0].body, /metadata%5Bsource%5D=qr-gen/);
    assert.match(calls[0].body, /metadata%5Borigin_tag%5D=%5Bapp%3Aqr-gen%5D/);
    assert.match(calls[0].body, /metadata%5Baccount_id%5D=acc_admin/);

    const sqRes = await worker.fetch(
      new Request('https://qr.setandsignal.com/v1/billing/checkout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminJwt}`, 'content-type': 'application/json' },
        body: JSON.stringify({ provider: 'square', plan: 'pro' }),
      }),
      envActive,
    );
    assert.equal(sqRes.status, 200);
    const sqBody = await sqRes.json();
    assert.equal(sqBody.originTag, '[app:qr-gen]');
    const sqPayload = JSON.parse(calls[1].body);
    assert.match(sqPayload.payment_note, /\[app:qr-gen\] · ref /);
    assert.equal(sqPayload.order.metadata.origin_tag, '[app:qr-gen]');
  } finally {
    globalThis.fetch = origFetch;
  }

  assert.equal(db.raw.prepare('SELECT plan FROM orgs WHERE id = ?').get('org-qr-paid').plan, 'free');

  // 5. Webhooks fail closed (401)
  assert.equal(
    (
      await worker.fetch(
        new Request('https://qr.setandsignal.com/v1/webhooks/stripe', {
          method: 'POST',
          headers: { 'stripe-signature': 't=1,v1=bad' },
          body: JSON.stringify({ id: 'evt_bad', type: 'checkout.session.completed' }),
        }),
        envDormant,
      )
    ).status,
    401,
  );
  assert.equal(
    (
      await worker.fetch(
        new Request('https://qr.setandsignal.com/v1/webhooks/square', {
          method: 'POST',
          headers: { 'x-square-hmacsha256-signature': 'bad==' },
          body: JSON.stringify({ event_id: 'sq_bad', type: 'payment.updated' }),
        }),
        envActive,
      )
    ).status,
    401,
  );
  assert.equal(db.raw.prepare('SELECT COUNT(*) AS cnt FROM billing_events').get().cnt, 0);

  // 6. Seed 100 links for org-qr-paid -> 101st POST /api/links hits 402
  for (let i = 0; i < FREE_PREVIEW_MAX_LINKS_PER_ORG; i++) {
    db.raw
      .prepare(
        "INSERT INTO qr_links (id, code, owner_id, org_slug, title, destination_url) VALUES (?, ?, 'acc_admin', 'org-qr-paid', ?, 'https://setandsignal.com/')",
      )
      .run(`lnk_seed_${i}`, `cd${i}`, `Link ${i}`);
  }
  const blockedRes = await worker.fetch(
    new Request('https://qr.setandsignal.com/api/links', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminJwt}`, 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'Link 101', destinationUrl: 'https://setandsignal.com/events' }),
    }),
    envActive,
  );
  assert.equal(blockedRes.status, 402);
  const blockedBody = await blockedRes.json();
  assert.equal(blockedBody.error, 'Free Founding Preview limit reached');
  assert.equal(blockedBody.code, 'preview_limit_reached');

  // 7. Signed Stripe subscription webhook upgrades orgs.plan -> lifts 402 cap & dedupes replay
  const enc = new TextEncoder();
  const ts = Math.floor(Date.now() / 1000);
  const upgradePayload = JSON.stringify({
    id: 'evt_qr_sub_1',
    type: 'checkout.session.completed',
    created: ts,
    data: {
      object: {
        mode: 'payment',
        amount_total: 2900,
        metadata: {
          source: 'qr-gen',
          app: 'qr-gen',
          origin_tag: '[app:qr-gen]',
          org_id: 'org-qr-paid',
          plan: 'pro',
          plan_to: 'pro',
          billing_kind: 'subscription',
        },
      },
    },
  });
  const key = await webcrypto.subtle.importKey(
    'raw',
    enc.encode(envActive.STRIPE_WEBHOOK_SECRET),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const mac = new Uint8Array(await webcrypto.subtle.sign('HMAC', key, enc.encode(`${ts}.${upgradePayload}`)));
  const sigHex = Array.from(mac).map((b) => b.toString(16).padStart(2, '0')).join('');
  const stripeSig = `t=${ts},v1=${sigHex}`;

  const wh1 = await worker.fetch(
    new Request('https://qr.setandsignal.com/v1/webhooks/stripe', {
      method: 'POST',
      headers: { 'stripe-signature': stripeSig },
      body: upgradePayload,
    }),
    envActive,
  );
  assert.equal(wh1.status, 200);
  const wh1Body = await wh1.json();
  assert.equal(wh1Body.applied, true);
  assert.equal(wh1Body.planTo, 'pro');
  assert.equal(wh1Body.mrrDeltaCents, 2900);

  const wh2 = await worker.fetch(
    new Request('https://qr.setandsignal.com/v1/webhooks/stripe', {
      method: 'POST',
      headers: { 'stripe-signature': stripeSig },
      body: upgradePayload,
    }),
    envActive,
  );
  assert.equal(wh2.status, 200);
  assert.equal((await wh2.json()).deduped, true);
  assert.equal(db.raw.prepare('SELECT COUNT(*) AS cnt FROM billing_events').get().cnt, 1);

  // 8. Paid org now bypasses 100-link 402 cap!
  const unlockedRes = await worker.fetch(
    new Request('https://qr.setandsignal.com/api/links', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminJwt}`, 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'Link 101 Unlocked', destinationUrl: 'https://setandsignal.com/events' }),
    }),
    envActive,
  );
  assert.equal(unlockedRes.status, 201);

  const sumRes = await worker.fetch(
    new Request('https://qr.setandsignal.com/_platform/summary', {
      headers: { Authorization: `Bearer ${envActive.PLATFORM_ADMIN_TOKEN}` },
    }),
    envActive,
  );
  assert.equal(sumRes.status, 200);
  const sumBody = await sumRes.json();
  assert.equal(sumBody.counts.paidOrgs, 1);
  assert.equal(sumBody.metrics.mrrCents, 2900);
});

test('QREngine generates valid pure-JS PDF 1.4, parses batch CSV cleanly, and keeps community branding clean', async () => {
  const vm = await import('node:vm');
  const ctx = { globalThis: null };
  ctx.globalThis = ctx;
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(readFileSync(resolve(ROOT, 'qrcode-generator.js'), 'utf8'), ctx);
  vm.runInContext(readFileSync(resolve(ROOT, 'qr-engine.js'), 'utf8'), ctx);

  const pdf = ctx.QREngine.buildPrintPdfString('https://example.com/show', {
    headerText: 'DOORS OPEN',
    caption: 'Scan for Schedule',
    subCaption: 'example.com/show',
    sizeIn: 3,
  });
  assert.match(pdf, /^%PDF-1\.4\n/);
  assert.match(pdf, /%%EOF\n$/);
  assert.match(pdf, /re f/);
  assert.match(pdf, /DOORS OPEN/);

  const rows = ctx.QREngine.parseBatchCsv(
    'label,url,zone\n"Table, 1",https://example.com/1,Main Floor\nTable 2,https://example.com/2,Balcony\n\n',
    200,
  );
  assert.equal(rows.length, 2);
  assert.equal(rows[0].label, 'Table, 1');
  assert.equal(rows[0].areaName, 'Main Floor');
  assert.equal(rows[1].areaName, 'Balcony');

  const indexHtml = readFileSync(resolve(ROOT, 'index.html'), 'utf8');
  assert.match(indexHtml, /id="downloadPdfBtn"/);
  assert.match(indexHtml, /id="generateCsvSheetsBtn"/);
  assert.match(indexHtml, /Get Free Dynamic Links/);
  assert.doesNotMatch(indexHtml, /\b(donnie|taylor|houndsandhouses|teter)\b/i);
});

test('301-redirects .html URLs preserving query strings and keeps ribbon conditional v20261225e', async () => {
  const { env } = makeEnv();
  for (const [from, to] of [
    ['/index.html', '/'],
    ['/about.html', '/about'],
    ['/pricing.html', '/pricing'],
  ]) {
    for (const method of ['GET', 'HEAD']) {
      const res = await worker.fetch(
        new Request(`https://qr.setandsignal.com${from}?from=hub&theme=light`, { method }),
        env,
      );
      assert.equal(res.status, 301, `${method} ${from}`);
      assert.equal(res.headers.get('location'), `${to}?from=hub&theme=light`);
    }
  }
  const indexHtml = readFileSync(resolve(ROOT, 'index.html'), 'utf8');
  const appJs = readFileSync(resolve(ROOT, 'app.js'), 'utf8');
  assert.match(indexHtml, /\/ss-toolbox-ribbon\.js\?v=20261225e"[^>]*data-ss-conditional="hub-or-auth"/);
  assert.match(appJs, /\/ss-toolbox-ribbon\.js\?v=20261225e/);
  assert.match(appJs, /setAccount\(/);
  assert.match(appJs, /setDataMode\('live'\)/);
  assert.match(appJs, /setDataMode\('local'\)/);
});

test('unmatched browser route returns branded HTML 404 while /api/* returns JSON', async () => {
  const env = {
    ASSETS: { fetch: async () => new Response('Not Found', { status: 404 }) },
  };
  const htmlRes = await worker.fetch(
    new Request('https://qr.setandsignal.com/does-not-exist-error-page-check', {
      headers: { Accept: 'text/html,*/*' },
    }),
    env,
  );
  assert.equal(htmlRes.status, 404);
  assert.match(htmlRes.headers.get('content-type') || '', /^text\/html/);
  assert.equal(htmlRes.headers.get('x-robots-tag'), 'noindex, nofollow');
  assert.equal(htmlRes.headers.get('cache-control'), 'no-store');
  assert.match(await htmlRes.text(), /QR Studio/);

  const apiRes = await worker.fetch(
    new Request('https://qr.setandsignal.com/api/does-not-exist-error-page-check', {
      headers: { Accept: 'text/html,*/*' },
    }),
    env,
  );
  assert.ok(apiRes.status >= 400);
  assert.doesNotMatch(apiRes.headers.get('content-type') || '', /^text\/html/);
});

test('POST /v1/links/mint and GET /v1/links enforce dual-read auth, validate URLs, support idempotency/409, and redirect via /q and /r', async () => {
  const { env, kv } = makeEnv(
    {
      PLATFORM_ADMIN_TOKEN: 'legacy-fleet-tok',
      ADMIN_TOKEN: 'should-not-mint-tok',
      PLATFORM_ADMIN_TOKEN_STORE: { async get() { return 'store-fleet-tok'; } },
    },
    { withDb: true, withKv: true },
  );

  // Contract advertises fleet endpoints
  const contract = await (await worker.fetch(new Request('https://qr.setandsignal.com/api/contract'), env)).json();
  assert.equal(contract.endpoints.linksMint, '/v1/links/mint');
  assert.equal(contract.endpoints.v1Links, '/v1/links');

  // Wrong methods -> 405
  assert.equal(
    (await worker.fetch(new Request('https://qr.setandsignal.com/v1/links/mint', { method: 'GET' }), env)).status,
    405,
  );
  assert.equal(
    (await worker.fetch(new Request('https://qr.setandsignal.com/v1/links', { method: 'POST' }), env)).status,
    405,
  );

  // Fail-closed 401: missing token, wrong token, ADMIN_TOKEN, legacy token when store active, unconfigured env
  assert.equal(
    (await worker.fetch(new Request('https://qr.setandsignal.com/v1/links/mint', { method: 'POST', body: '{}' }), env)).status,
    401,
  );
  assert.equal(
    (await worker.fetch(new Request('https://qr.setandsignal.com/v1/links'), env)).status,
    401,
  );
  assert.equal(
    (
      await worker.fetch(
        new Request('https://qr.setandsignal.com/v1/links/mint', {
          method: 'POST',
          headers: { Authorization: 'Bearer should-not-mint-tok', 'content-type': 'application/json' },
          body: JSON.stringify({ targetUrl: 'https://setandsignal.com/events' }),
        }),
        env,
      )
    ).status,
    401,
  );
  assert.equal(
    (
      await worker.fetch(
        new Request('https://qr.setandsignal.com/v1/links/mint', {
          method: 'POST',
          headers: { Authorization: 'Bearer legacy-fleet-tok', 'content-type': 'application/json' },
          body: JSON.stringify({ targetUrl: 'https://setandsignal.com/events' }),
        }),
        env,
      )
    ).status,
    401,
  );
  const noSecretEnv = makeEnv({ PLATFORM_ADMIN_TOKEN: undefined, PLATFORM_ADMIN_TOKEN_STORE: undefined, ADMIN_TOKEN: 'only-admin' }, { withDb: true }).env;
  assert.equal(
    (
      await worker.fetch(
        new Request('https://qr.setandsignal.com/v1/links/mint', {
          method: 'POST',
          headers: { Authorization: 'Bearer only-admin', 'content-type': 'application/json' },
          body: JSON.stringify({ targetUrl: 'https://setandsignal.com/events' }),
        }),
        noSecretEnv,
      )
    ).status,
    401,
  );

  const storeAuth = { Authorization: 'Bearer store-fleet-tok', 'content-type': 'application/json' };

  // URL scheme & control character validation -> 400
  for (const badUrl of [
    '',
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'vbscript:msgbox(1)',
    'ftp://example.com/file',
    'https://example.com/a\r\nX-Injected: 1',
    'https://example.com/a\nb',
    'https://example.com/a\x00b',
    'https://example.com/a\tb',
    'http://127.0.0.1/secret',
    'http://localhost./',
    'http://[::ffff:127.0.0.1]/',
    'http://[::ffff:7f00:1]/',
    'https://qr.setandsignal.com/q/loop',
  ]) {
    const res = await worker.fetch(
      new Request('https://qr.setandsignal.com/v1/links/mint', {
        method: 'POST',
        headers: storeAuth,
        body: JSON.stringify({ targetUrl: badUrl }),
      }),
      env,
    );
    assert.equal(res.status, 400, `expected 400 for targetUrl=${JSON.stringify(badUrl)}`);
  }

  // Invalid code & orgId -> 400
  assert.equal(
    (
      await worker.fetch(
        new Request('https://qr.setandsignal.com/v1/links/mint', {
          method: 'POST',
          headers: storeAuth,
          body: JSON.stringify({ targetUrl: 'https://setandsignal.com/ok', code: 'health' }),
        }),
        env,
      )
    ).status,
    400,
  );
  assert.equal(
    (
      await worker.fetch(
        new Request('https://qr.setandsignal.com/v1/links/mint', {
          method: 'POST',
          headers: storeAuth,
          body: JSON.stringify({ targetUrl: 'https://setandsignal.com/ok', orgId: 'bad org!' }),
        }),
        env,
      )
    ).status,
    400,
  );

  // Successful mint (201) via Secrets Store token
  const mintRes = await worker.fetch(
    new Request('https://qr.setandsignal.com/v1/links/mint', {
      method: 'POST',
      headers: storeAuth,
      body: JSON.stringify({
        targetUrl: 'https://tickets.setandsignal.com/events/friday-show#tickets',
        code: 'fri-show',
        label: 'Friday Show Poster',
        tags: ['poster', 'studio'],
        eventId: 'ev_fri_1',
        orgId: 'setandsignal',
      }),
    }),
    env,
  );
  assert.equal(mintRes.status, 201);
  const minted = await mintRes.json();
  assert.equal(minted.ok, true);
  assert.equal(minted.code, 'fri-show');
  assert.equal(minted.shortUrl, 'https://qr.setandsignal.com/r/fri-show');
  assert.equal(minted.qrUrl, 'https://qr.setandsignal.com/q/fri-show');
  assert.equal(minted.targetUrl, 'https://tickets.setandsignal.com/events/friday-show#tickets');
  assert.equal(minted.created, true);
  assert.equal(minted.active, true);
  assert.equal(kv.map.has('link:fri-show'), true);

  // Existing /q/:code and /r/:code redirects continue to work seamlessly
  const qHit = await worker.fetch(new Request('https://qr.setandsignal.com/q/fri-show'), env);
  assert.equal(qHit.status, 302);
  assert.equal(qHit.headers.get('location'), 'https://tickets.setandsignal.com/events/friday-show#tickets');
  const rHit = await worker.fetch(new Request('https://qr.setandsignal.com/r/fri-show'), env);
  assert.equal(rHit.status, 302);
  assert.equal(rHit.headers.get('location'), 'https://tickets.setandsignal.com/events/friday-show#tickets');

  // Idempotent replay (200) with same code, org & target
  const replayRes = await worker.fetch(
    new Request('https://qr.setandsignal.com/v1/links/mint', {
      method: 'POST',
      headers: storeAuth,
      body: JSON.stringify({
        targetUrl: 'https://tickets.setandsignal.com/events/friday-show#tickets',
        code: 'fri-show',
      }),
    }),
    env,
  );
  assert.equal(replayRes.status, 200);
  const replayed = await replayRes.json();
  assert.equal(replayed.ok, true);
  assert.equal(replayed.code, 'fri-show');
  assert.equal(replayed.shortUrl, 'https://qr.setandsignal.com/r/fri-show');
  assert.equal(replayed.targetUrl, 'https://tickets.setandsignal.com/events/friday-show#tickets');
  assert.equal(replayed.created, false);
  assert.equal(replayed.active, true);

  // Inactive replayed shortlink reports active: false
  await worker.fetch(
    new Request(`https://qr.setandsignal.com/api/links/${minted.id}`, {
      method: 'PATCH',
      headers: storeAuth,
      body: JSON.stringify({ active: false }),
    }),
    env,
  );
  const inactiveReplayRes = await worker.fetch(
    new Request('https://qr.setandsignal.com/v1/links/mint', {
      method: 'POST',
      headers: storeAuth,
      body: JSON.stringify({
        targetUrl: 'https://tickets.setandsignal.com/events/friday-show#tickets',
        code: 'fri-show',
      }),
    }),
    env,
  );
  assert.equal(inactiveReplayRes.status, 200);
  const inactiveReplayed = await inactiveReplayRes.json();
  assert.equal(inactiveReplayed.created, false);
  assert.equal(inactiveReplayed.active, false);

  // Collision (409) with different target URL
  const diffTarget = await worker.fetch(
    new Request('https://qr.setandsignal.com/v1/links/mint', {
      method: 'POST',
      headers: storeAuth,
      body: JSON.stringify({
        targetUrl: 'https://tickets.setandsignal.com/events/other-show',
        code: 'fri-show',
        orgId: 'setandsignal',
      }),
    }),
    env,
  );
  assert.equal(diffTarget.status, 409);

  // Collision (409) with same target URL but different orgId
  const diffOrg = await worker.fetch(
    new Request('https://qr.setandsignal.com/v1/links/mint', {
      method: 'POST',
      headers: storeAuth,
      body: JSON.stringify({
        targetUrl: 'https://tickets.setandsignal.com/events/friday-show#tickets',
        code: 'fri-show',
        orgId: 'other-tenant',
      }),
    }),
    env,
  );
  assert.equal(diffOrg.status, 409);

  // Secrets Store fallback: store throws -> legacy PLATFORM_ADMIN_TOKEN works
  const fallbackEnv = {
    ...env,
    PLATFORM_ADMIN_TOKEN_STORE: { async get() { throw new Error('store temporarily unavailable'); } },
  };
  const autoMintRes = await worker.fetch(
    new Request('https://qr.setandsignal.com/v1/links/mint', {
      method: 'POST',
      headers: { Authorization: 'Bearer legacy-fleet-tok', 'content-type': 'application/json' },
      body: JSON.stringify({
        targetUrl: 'https://setandsignal.com',
        label: 'Auto Code Link',
        orgId: 'venue-alpha',
        eventId: 'ev_alpha_9',
        tags: 'flyer,door',
      }),
    }),
    fallbackEnv,
  );
  assert.equal(autoMintRes.status, 201);
  const autoMinted = await autoMintRes.json();
  assert.equal(autoMinted.ok, true);
  assert.equal(autoMinted.created, true);
  assert.equal(autoMinted.targetUrl, 'https://setandsignal.com/');
  assert.ok(autoMinted.code.length >= 6);

  // GET /v1/links listing & filters
  const listAll = await (
    await worker.fetch(new Request('https://qr.setandsignal.com/v1/links', { headers: storeAuth }), env)
  ).json();
  assert.equal(listAll.ok, true);
  assert.equal(listAll.count, 2);

  for (const qs of ['?limit=abc', '?limit=']) {
    const limRes = await worker.fetch(
      new Request(`https://qr.setandsignal.com/v1/links${qs}`, { headers: storeAuth }),
      env,
    );
    assert.equal(limRes.status, 200, `expected 200 for GET /v1/links${qs}`);
    assert.equal((await limRes.json()).count, 2);
  }

  const listByOrg = await (
    await worker.fetch(
      new Request('https://qr.setandsignal.com/v1/links?orgId=venue-alpha&eventId=ev_alpha_9', { headers: storeAuth }),
      env,
    )
  ).json();
  assert.equal(listByOrg.count, 1);
  assert.equal(listByOrg.links[0].code, autoMinted.code);
  assert.equal(listByOrg.links[0].targetUrl, 'https://setandsignal.com/');
  assert.deepEqual(listByOrg.links[0].tags, ['flyer', 'door']);

  const listBadOrg = await worker.fetch(
    new Request('https://qr.setandsignal.com/v1/links?orgId=invalid%20slug!', { headers: storeAuth }),
    env,
  );
  assert.equal(listBadOrg.status, 400);

  const headList = await worker.fetch(
    new Request('https://qr.setandsignal.com/v1/links', { method: 'HEAD', headers: storeAuth }),
    env,
  );
  assert.equal(headList.status, 200);
  assert.equal(await headList.text(), '');
});

test('Tenant #1 (setandsignal) bypasses 100-link Free Founding Preview cap on single and batch creates while other free orgs hit 402', async () => {
  assert.equal(isHouseTenant('setandsignal'), true);
  assert.equal(isHouseTenant('  SETANDSIGNAL '), true);
  assert.equal(isHouseTenant('other-org'), false);
  assert.equal(isHouseTenant(null), false);

  const { db, env } = makeEnv({ FREE_PREVIEW_MODE: 'true' }, { withDb: true, withKv: true });

  const houseJwt = await signSession(env.JWT_SECRET, {
    sub: 'acc_house_admin',
    email: 'ops@setandsignal.com',
    name: 'House Admin',
    role: 'admin',
    hubRole: 'admin',
    orgSlug: 'setandsignal',
  });
  const guestJwt = await signSession(env.JWT_SECRET, {
    sub: 'acc_guest_admin',
    email: 'owner@guest-venue.example',
    name: 'Guest Owner',
    role: 'admin',
    hubRole: 'admin',
    orgSlug: 'guest-venue',
  });

  // Seed 100 links for BOTH orgs with neither having a paid orgs row
  for (let i = 0; i < FREE_PREVIEW_MAX_LINKS_PER_ORG; i++) {
    db.raw
      .prepare(
        "INSERT INTO qr_links (id, code, owner_id, org_slug, title, destination_url) VALUES (?, ?, 'acc_house_admin', 'setandsignal', ?, 'https://setandsignal.com/')",
      )
      .run(`lnk_h_${i}`, `hs${i}`, `House ${i}`);
    db.raw
      .prepare(
        "INSERT INTO qr_links (id, code, owner_id, org_slug, title, destination_url) VALUES (?, ?, 'acc_guest_admin', 'guest-venue', ?, 'https://setandsignal.com/')",
      )
      .run(`lnk_g_${i}`, `gs${i}`, `Guest ${i}`);
  }

  // Non-house free org hits 402 on single & batch creates
  assert.equal(
    (
      await worker.fetch(
        new Request('https://qr.setandsignal.com/api/links', {
          method: 'POST',
          headers: { Authorization: `Bearer ${guestJwt}`, 'content-type': 'application/json' },
          body: JSON.stringify({ title: 'Blocked 101', destinationUrl: 'https://setandsignal.com/events' }),
        }),
        env,
      )
    ).status,
    402,
  );
  assert.equal(
    (
      await worker.fetch(
        new Request('https://qr.setandsignal.com/api/links/batch', {
          method: 'POST',
          headers: { Authorization: `Bearer ${guestJwt}`, 'content-type': 'application/json' },
          body: JSON.stringify({ destinationUrl: 'https://setandsignal.com/events', areas: [{ name: 'Door', code: 'DR' }], count: 1 }),
        }),
        env,
      )
    ).status,
    402,
  );

  // Tenant #1 (setandsignal) bypasses preview cap on both single & batch creates
  const houseSingle = await worker.fetch(
    new Request('https://qr.setandsignal.com/api/links', {
      method: 'POST',
      headers: { Authorization: `Bearer ${houseJwt}`, 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'House 101', destinationUrl: 'https://setandsignal.com/events' }),
    }),
    env,
  );
  assert.equal(houseSingle.status, 201);

  const houseBatch = await worker.fetch(
    new Request('https://qr.setandsignal.com/api/links/batch', {
      method: 'POST',
      headers: { Authorization: `Bearer ${houseJwt}`, 'content-type': 'application/json' },
      body: JSON.stringify({ destinationUrl: 'https://setandsignal.com/events', areas: [{ name: 'Lobby', code: 'LB' }], count: 2 }),
    }),
    env,
  );
  assert.equal(houseBatch.status, 201);
  assert.equal((await houseBatch.json()).count, 2);
});
