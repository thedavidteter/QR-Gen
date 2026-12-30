/**
 * Authenticated API handlers for dynamic QR/shortlinks, Set & Signal Hub sync,
 * batch tracked print sheets, analytics rollups, and CSV exports.
 */
import type {
  Env,
  LinkDto,
  QrEntityType,
  QrLink,
  QrScanEvent,
  QrSourceKind,
  SessionUser,
} from './types.ts';
import {
  DEFAULT_PUBLIC_ORIGIN,
  cleanOptionalText,
  extractBearerToken,
  generateShortCode,
  jsonResponse,
  nonEmpty,
  randomId,
  sanitizeCsvCell,
  slugifyPart,
  timingSafeEqualStr,
  validateDestinationUrl,
  validateSlug,
} from './security.ts';
import { resolveApiActor, resolvePlatformAdminToken } from './auth.ts';
import { fetchHubEvents, fetchHubReflinks } from './hub-sync.ts';
import { normalizeOrgSlug } from './platform-core/org/org-link.ts';
import type { D1DatabaseLike as CoreD1DatabaseLike } from './platform-core/env-types.ts';
import { isPaidOrg } from './billing.ts';
import { deleteLinkCache, warmLinkCache } from './redirect.ts';

export const FREE_PREVIEW_MAX_LINKS_PER_ORG = 100;
export const FREE_PREVIEW_LIMIT_MESSAGE = 'Free Founding Preview limit reached';
export const HOUSE_TENANT_SLUG = 'setandsignal';

export function isHouseTenant(orgSlug: string | null | undefined): boolean {
  return normalizeOrgSlug(orgSlug) === HOUSE_TENANT_SLUG;
}

function isFreePreviewMode(env: Env): boolean {
  return String(env.FREE_PREVIEW_MODE ?? '').trim().toLowerCase() === 'true';
}

const VALID_ENTITY_TYPES = new Set<QrEntityType>([
  'event',
  'reflink',
  'talent',
  'campaign',
  'station',
  'custom',
]);

const VALID_SOURCE_KINDS = new Set<QrSourceKind>([
  'custom',
  'ss_event',
  'ss_reflink',
  'batch_station',
]);

const NO_STORE = { 'cache-control': 'no-store' };

function publicOriginOf(env: Env): string {
  return (nonEmpty(env.PUBLIC_ORIGIN) ?? DEFAULT_PUBLIC_ORIGIN).replace(/\/+$/, '');
}

function toLinkDto(row: QrLink, publicOrigin: string): LinkDto {
  let tags: string[] = [];
  let qrStyle: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(row.tags_json || '[]');
    if (Array.isArray(parsed)) tags = parsed.map(String).filter(Boolean);
  } catch {
    tags = [];
  }
  try {
    const parsed = JSON.parse(row.qr_style_json || '{}');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      qrStyle = parsed as Record<string, unknown>;
    }
  } catch {
    qrStyle = {};
  }
  return {
    ...row,
    shortUrl: `${publicOrigin}/r/${encodeURIComponent(row.code)}`,
    qrUrl: `${publicOrigin}/q/${encodeURIComponent(row.code)}`,
    tags,
    qrStyle,
  };
}

function parseDays(raw: string | null, fallback = 30): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(1, Math.min(365, Math.round(n)));
}

function buildDayKeys(days: number): string[] {
  const keys: string[] = [];
  const now = new Date();
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - i));
    keys.push(d.toISOString().slice(0, 10));
  }
  return keys;
}

async function readJsonBody(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const parsed = await request.json();
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

async function allocateUniqueCode(db: D1Database, preferred?: string | null): Promise<string> {
  if (preferred) {
    const check = validateSlug(preferred);
    if (check.ok) {
      const exists = await db
        .prepare('SELECT 1 AS hit FROM qr_links WHERE code = ? LIMIT 1')
        .bind(check.slug)
        .first<{ hit: number }>();
      if (!exists) return check.slug;
    }
  }
  for (let i = 0; i < 10; i++) {
    const candidate = generateShortCode(i < 5 ? 6 : 8);
    const exists = await db
      .prepare('SELECT 1 AS hit FROM qr_links WHERE code = ? LIMIT 1')
      .bind(candidate)
      .first<{ hit: number }>();
    if (!exists) return candidate;
  }
  return `${generateShortCode(6)}${Date.now().toString(36).slice(-3)}`;
}

async function getLinkWithAccess(
  db: D1Database,
  idOrCode: string,
  actor: SessionUser,
): Promise<{ ok: true; link: QrLink } | { ok: false; status: number; error: string }> {
  const row = await db
    .prepare('SELECT * FROM qr_links WHERE id = ? OR code = ? LIMIT 1')
    .bind(idOrCode, idOrCode)
    .first<QrLink>();
  if (!row) return { ok: false, status: 404, error: 'not_found' };
  if (actor.isOperator) return { ok: true, link: row };
  if (actor.orgSlug && actor.orgSlug !== 'default') {
    if (row.org_slug === actor.orgSlug) return { ok: true, link: row };
    return { ok: false, status: 403, error: 'forbidden' };
  }
  if (row.owner_id !== actor.id || (row.org_slug && row.org_slug !== 'default')) {
    return { ok: false, status: 403, error: 'forbidden' };
  }
  return { ok: true, link: row };
}

function normalizeTagsJson(raw: unknown): string {
  if (Array.isArray(raw)) {
    const tags = raw
      .map((t) => String(t ?? '').trim().slice(0, 40))
      .filter(Boolean)
      .slice(0, 20);
    return JSON.stringify(tags);
  }
  if (typeof raw === 'string' && raw.trim()) {
    const tags = raw
      .split(',')
      .map((t) => t.trim().slice(0, 40))
      .filter(Boolean)
      .slice(0, 20);
    return JSON.stringify(tags);
  }
  return '[]';
}

function normalizeStyleJson(raw: unknown): string {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return '{}';
  const obj = raw as Record<string, unknown>;
  const out: Record<string, string | number | boolean> = {};
  const hexRe = /^#[0-9a-fA-F]{6}$/;
  for (const key of ['colorDark', 'colorLight', 'colorAccent'] as const) {
    if (typeof obj[key] === 'string' && hexRe.test(obj[key].trim())) {
      out[key] = obj[key].trim().toLowerCase();
    }
  }
  if (obj.accentMix !== undefined) {
    const mix = Number(obj.accentMix);
    if (Number.isFinite(mix)) {
      out.accentMix = Math.round(Math.max(0, Math.min(1, mix)) * 100) / 100;
    }
  }
  for (const key of ['transparentBg', 'eyeAccent', 'logoBorder', 'contrastGuard'] as const) {
    if (typeof obj[key] === 'boolean') {
      out[key] = obj[key];
    }
  }
  if (
    typeof obj.moduleStyle === 'string' &&
    ['square', 'rounded', 'dots', 'soft-square', 'diamond-dots'].includes(obj.moduleStyle)
  ) {
    out.moduleStyle = obj.moduleStyle;
  }
  if (typeof obj.eyeStyle === 'string' && ['square', 'rounded', 'pill'].includes(obj.eyeStyle)) {
    out.eyeStyle = obj.eyeStyle;
  }
  // Intentionally never persist raw base64 logo uploads in D1.
  if (typeof obj.logoMode === 'string' && ['none', 'text'].includes(obj.logoMode)) {
    out.logoMode = obj.logoMode;
  }
  if (typeof obj.logoShape === 'string' && ['diamond', 'circle', 'rounded'].includes(obj.logoShape)) {
    out.logoShape = obj.logoShape;
  }
  if (typeof obj.logoText === 'string' && obj.logoText.trim()) {
    out.logoText = obj.logoText.trim().slice(0, 6);
  }
  if (obj.logoScale !== undefined) {
    const scale = Number(obj.logoScale);
    if (Number.isFinite(scale)) {
      out.logoScale = Math.round(Math.max(0.15, Math.min(0.34, scale)) * 100) / 100;
    }
  }
  if (typeof obj.headerText === 'string' && obj.headerText.trim()) {
    out.headerText = obj.headerText.trim().slice(0, 60);
  }
  if (typeof obj.caption === 'string' && obj.caption.trim()) {
    out.caption = obj.caption.trim().slice(0, 80);
  }
  if (typeof obj.subCaption === 'string' && obj.subCaption.trim()) {
    out.subCaption = obj.subCaption.trim().slice(0, 80);
  }
  return JSON.stringify(out);
}

async function isFleetAdminAuthorized(request: Request, env: Env): Promise<boolean> {
  const expected = await resolvePlatformAdminToken(env);
  if (!expected) return false;
  const presented = extractBearerToken(request);
  if (!presented) return false;
  return timingSafeEqualStr(presented, expected);
}

function parseTagsJson(tagsJson: string): string[] {
  try {
    const parsed = JSON.parse(tagsJson || '[]');
    if (Array.isArray(parsed)) return parsed.map(String).filter(Boolean);
  } catch {
    /* ignore malformed tags */
  }
  return [];
}

function isUniqueConstraintError(err: unknown): boolean {
  return /UNIQUE constraint failed/i.test(String(err ?? ''));
}

/**
 * Fleet-authenticated shortlink mint & listing API (`POST /v1/links/mint`, `GET /v1/links`).
 * Strictly gated by dual-read `PLATFORM_ADMIN_TOKEN_STORE` / `PLATFORM_ADMIN_TOKEN`.
 */
export async function handleFleetLinksApi(
  request: Request,
  env: Env,
  pathname: string,
): Promise<Response | null> {
  if (pathname !== '/v1/links/mint' && pathname !== '/v1/links') return null;

  const method = request.method.toUpperCase();
  const url = new URL(request.url);
  const publicOrigin = publicOriginOf(env);

  if (pathname === '/v1/links/mint') {
    if (method !== 'POST') {
      return jsonResponse({ error: 'method_not_allowed' }, 405, method, NO_STORE);
    }
    if (!(await isFleetAdminAuthorized(request, env))) {
      return jsonResponse({ error: 'unauthorized' }, 401, method, NO_STORE);
    }
    if (!env.DB) {
      return jsonResponse({ error: 'database_unavailable' }, 503, method, NO_STORE);
    }
    const db = env.DB;

    const body = await readJsonBody(request);
    if (!body) {
      return jsonResponse({ error: 'Invalid JSON body.' }, 400, method, NO_STORE);
    }

    const rawTarget = body.targetUrl ?? body.destinationUrl ?? body.destination_url;
    const targetCheck = validateDestinationUrl(rawTarget, publicOrigin);
    if (!targetCheck.ok) {
      return jsonResponse({ error: targetCheck.error }, 400, method, NO_STORE);
    }

    const rawOrg = body.orgId ?? body.orgSlug ?? body.org_slug;
    let orgSlug = HOUSE_TENANT_SLUG;
    if (rawOrg !== undefined && rawOrg !== null && String(rawOrg).trim() !== '') {
      const normalized = normalizeOrgSlug(rawOrg);
      if (!normalized) {
        return jsonResponse({ error: 'Invalid orgId.' }, 400, method, NO_STORE);
      }
      orgSlug = normalized;
    }

    const rawCode = body.code ?? body.slug;
    let requestedCode: string | null = null;
    if (rawCode !== undefined && rawCode !== null && String(rawCode).trim() !== '') {
      const slugCheck = validateSlug(rawCode);
      if (!slugCheck.ok) {
        return jsonResponse({ error: slugCheck.error }, 400, method, NO_STORE);
      }
      requestedCode = slugCheck.slug;
    }

    const respondExisting = async (existing: QrLink): Promise<Response> => {
      if (existing.org_slug === orgSlug && existing.destination_url === targetCheck.url) {
        if (existing.active === 1) {
          await warmLinkCache(env, {
            id: existing.id,
            code: existing.code,
            destination_url: existing.destination_url,
            utm_source: existing.utm_source,
            utm_medium: existing.utm_medium,
            utm_campaign: existing.utm_campaign,
            utm_content: existing.utm_content,
            active: existing.active,
            expires_at: existing.expires_at,
          });
        }
        return jsonResponse(
          {
            ok: true,
            code: existing.code,
            shortUrl: `${publicOrigin}/r/${encodeURIComponent(existing.code)}`,
            qrUrl: `${publicOrigin}/q/${encodeURIComponent(existing.code)}`,
            targetUrl: existing.destination_url,
            created: false,
            active: existing.active === 1,
            id: existing.id,
            orgId: existing.org_slug,
            label: existing.title,
            eventId: existing.event_id,
            tags: parseTagsJson(existing.tags_json),
          },
          200,
          method,
          NO_STORE,
        );
      }
      return jsonResponse(
        {
          ok: false,
          error: 'Shortlink code already exists for a different target or organization.',
          code: existing.code,
        },
        409,
        method,
        NO_STORE,
      );
    };

    if (requestedCode) {
      const existing = await db
        .prepare('SELECT * FROM qr_links WHERE code = ? LIMIT 1')
        .bind(requestedCode)
        .first<QrLink>();
      if (existing) return respondExisting(existing);
    }

    const code = requestedCode ?? (await allocateUniqueCode(db));
    const id = randomId('lnk', 8);
    const nowIso = new Date().toISOString();
    const label = cleanOptionalText(body.label ?? body.title, 140) || new URL(targetCheck.url).hostname;
    const eventId = cleanOptionalText(body.eventId ?? body.event_id, 128);
    const tagsJson = normalizeTagsJson(body.tags);

    const row: QrLink = {
      id,
      code,
      owner_id: 'system:platform',
      org_slug: orgSlug,
      title: label,
      destination_url: targetCheck.url,
      source_kind: 'custom',
      source_id: null,
      entity_type: eventId ? 'event' : 'custom',
      entity_id: eventId,
      event_id: eventId,
      event_name: null,
      promoter: null,
      surface: null,
      utm_source: null,
      utm_medium: null,
      utm_campaign: null,
      utm_content: null,
      tags_json: tagsJson,
      qr_style_json: '{}',
      batch_id: null,
      active: 1,
      expires_at: null,
      scans_total: 0,
      human_scans: 0,
      bot_previews: 0,
      qr_scans: 0,
      link_clicks: 0,
      first_scan_at: null,
      last_scan_at: null,
      created_at: nowIso,
      updated_at: nowIso,
    };

    try {
      await db
        .prepare(
          `INSERT INTO qr_links (
             id, code, owner_id, org_slug, title, destination_url, source_kind, source_id,
             entity_type, entity_id, event_id, event_name, promoter, surface,
             utm_source, utm_medium, utm_campaign, utm_content, tags_json, qr_style_json,
             batch_id, active, expires_at, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, NULL, NULL, NULL, NULL, NULL, NULL, NULL, ?, '{}', NULL, 1, NULL, ?, ?)`,
        )
        .bind(
          row.id,
          row.code,
          row.owner_id,
          row.org_slug,
          row.title,
          row.destination_url,
          row.source_kind,
          row.entity_type,
          row.entity_id,
          row.event_id,
          row.tags_json,
          row.created_at,
          row.updated_at,
        )
        .run();
    } catch (err) {
      if (isUniqueConstraintError(err) && requestedCode) {
        const raced = await db
          .prepare('SELECT * FROM qr_links WHERE code = ? LIMIT 1')
          .bind(requestedCode)
          .first<QrLink>();
        if (raced) return respondExisting(raced);
      }
      throw err;
    }

    await warmLinkCache(env, {
      id: row.id,
      code: row.code,
      destination_url: row.destination_url,
      utm_source: row.utm_source,
      utm_medium: row.utm_medium,
      utm_campaign: row.utm_campaign,
      utm_content: row.utm_content,
      active: row.active,
      expires_at: row.expires_at,
    });

    return jsonResponse(
      {
        ok: true,
        code: row.code,
        shortUrl: `${publicOrigin}/r/${encodeURIComponent(row.code)}`,
        qrUrl: `${publicOrigin}/q/${encodeURIComponent(row.code)}`,
        targetUrl: row.destination_url,
        created: true,
        active: row.active === 1,
        id: row.id,
        orgId: row.org_slug,
        label: row.title,
        eventId: row.event_id,
        tags: parseTagsJson(row.tags_json),
      },
      201,
      method,
      NO_STORE,
    );
  }

  // GET / HEAD /v1/links
  if (method !== 'GET' && method !== 'HEAD') {
    return jsonResponse({ error: 'method_not_allowed' }, 405, method, NO_STORE);
  }
  if (!(await isFleetAdminAuthorized(request, env))) {
    return jsonResponse({ error: 'unauthorized' }, 401, method, NO_STORE);
  }
  if (!env.DB) {
    return jsonResponse({ error: 'database_unavailable' }, 503, method, NO_STORE);
  }
  const db = env.DB;

  const rawOrg = url.searchParams.get('orgId') ?? url.searchParams.get('orgSlug') ?? url.searchParams.get('org_slug');
  const clauses: string[] = [];
  const params: unknown[] = [];

  if (rawOrg !== null && rawOrg.trim() !== '') {
    const normalizedOrg = normalizeOrgSlug(rawOrg);
    if (!normalizedOrg) {
      return jsonResponse({ error: 'Invalid orgId.' }, 400, method, NO_STORE);
    }
    clauses.push('org_slug = ?');
    params.push(normalizedOrg);
  }

  const eventId = cleanOptionalText(url.searchParams.get('eventId') ?? url.searchParams.get('event_id'), 128);
  if (eventId) {
    clauses.push('event_id = ?');
    params.push(eventId);
  }

  const q = (url.searchParams.get('q') || '').trim().toLowerCase();
  if (q) {
    clauses.push(
      "(LOWER(code) LIKE ? OR LOWER(title) LIKE ? OR LOWER(destination_url) LIKE ? OR LOWER(COALESCE(event_id, '')) LIKE ? OR LOWER(COALESCE(event_name, '')) LIKE ? OR LOWER(tags_json) LIKE ?)",
    );
    const like = `%${q}%`;
    params.push(like, like, like, like, like, like);
  }

  const rawLimit = url.searchParams.get('limit');
  const parsedLimit = rawLimit !== null && rawLimit.trim() !== '' ? Number(rawLimit) : 100;
  const limit = Number.isFinite(parsedLimit) ? Math.max(1, Math.min(200, Math.round(parsedLimit))) : 100;
  const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = await db
    .prepare(`SELECT * FROM qr_links ${whereSql} ORDER BY created_at DESC LIMIT ?`)
    .bind(...params, limit)
    .all<QrLink>();

  const links = (rows.results ?? []).map((r) => {
    const dto = toLinkDto(r, publicOrigin);
    return {
      ...dto,
      targetUrl: dto.destination_url,
      label: dto.title,
      orgId: dto.org_slug,
      eventId: dto.event_id,
    };
  });

  return jsonResponse({ ok: true, count: links.length, links }, 200, method, NO_STORE);
}

export async function handleLinksAndHubApi(
  request: Request,
  env: Env,
  pathname: string,
): Promise<Response | null> {
  const method = request.method.toUpperCase();
  const url = new URL(request.url);
  const publicOrigin = publicOriginOf(env);

  const isTarget =
    pathname.startsWith('/api/hub/') ||
    pathname === '/api/links' ||
    pathname.startsWith('/api/links/') ||
    pathname.startsWith('/api/analytics/');
  if (!isTarget) return null;

  const actor = await resolveApiActor(request, env);
  if (!actor) {
    return jsonResponse({ error: 'unauthorized' }, 401, method, NO_STORE);
  }

  // ---- Set & Signal Hub read-only endpoints -------------------------------
  if (pathname === '/api/hub/events') {
    if (method !== 'GET' && method !== 'HEAD') {
      return jsonResponse({ error: 'method_not_allowed' }, 405, method, NO_STORE);
    }
    const q = url.searchParams.get('q') || '';
    const includeArchived = url.searchParams.get('archived') === '1' || url.searchParams.get('archived') === 'true';
    const { events, source } = await fetchHubEvents(env, {
      isOperator: actor.isOperator,
      q,
      includeArchived,
    });
    return jsonResponse({ source, count: events.length, events }, 200, method, NO_STORE);
  }

  if (pathname === '/api/hub/reflinks') {
    if (method !== 'GET' && method !== 'HEAD') {
      return jsonResponse({ error: 'method_not_allowed' }, 405, method, NO_STORE);
    }
    if (!actor.isOperator) {
      return jsonResponse({ error: 'forbidden' }, 403, method, NO_STORE);
    }
    const q = url.searchParams.get('q') || '';
    const eventId = url.searchParams.get('event') || '';
    const reflinks = await fetchHubReflinks(env, { q, eventId });
    return jsonResponse({ count: reflinks.length, reflinks }, 200, method, NO_STORE);
  }

  // All remaining routes require D1 (`DB`)
  if (!env.DB) {
    return jsonResponse({ error: 'database_unavailable' }, 503, method, NO_STORE);
  }
  const db = env.DB;

  // ---- GET /api/analytics/overview ----------------------------------------
  if (pathname === '/api/analytics/overview') {
    if (method !== 'GET' && method !== 'HEAD') {
      return jsonResponse({ error: 'method_not_allowed' }, 405, method, NO_STORE);
    }
    const days = parseDays(url.searchParams.get('days'), 30);
    const dayKeys = buildDayKeys(days);
    const sinceDay = dayKeys[0];

    const scopeWhere = actor.isOperator
      ? '1=1'
      : actor.orgSlug && actor.orgSlug !== 'default'
        ? 'l.org_slug = ?'
        : "l.owner_id = ? AND (l.org_slug = 'default' OR l.org_slug = '')";
    const scopeParams = actor.isOperator
      ? []
      : actor.orgSlug && actor.orgSlug !== 'default'
        ? [actor.orgSlug]
        : [actor.id];

    const [totalsRow, dailyRows, uniqueRow, topLinksRows, topEventsRows, devicesRows, osRows, countriesRows, refRows] =
      await Promise.all([
        db
          .prepare(
            `SELECT
               COUNT(*) AS total_links,
               SUM(CASE WHEN l.active = 1 THEN 1 ELSE 0 END) AS active_links,
               COALESCE(SUM(l.scans_total), 0) AS scans_total,
               COALESCE(SUM(l.human_scans), 0) AS human_scans,
               COALESCE(SUM(l.bot_previews), 0) AS bot_previews,
               COALESCE(SUM(l.qr_scans), 0) AS qr_scans,
               COALESCE(SUM(l.link_clicks), 0) AS link_clicks
             FROM qr_links l WHERE ${scopeWhere}`,
          )
          .bind(...scopeParams)
          .first<Record<string, number>>(),
        db
          .prepare(
            `SELECT
               d.day_key,
               SUM(d.total_hits) AS total_hits,
               SUM(d.human_hits) AS human_hits,
               SUM(d.bot_hits) AS bot_hits,
               SUM(d.qr_hits) AS qr_hits,
               SUM(d.link_hits) AS link_hits
             FROM qr_daily_stats d
             INNER JOIN qr_links l ON l.id = d.link_id
             WHERE ${scopeWhere} AND d.day_key >= ?
             GROUP BY d.day_key
             ORDER BY d.day_key ASC`,
          )
          .bind(...scopeParams, sinceDay)
          .all<{
            day_key: string;
            total_hits: number;
            human_hits: number;
            bot_hits: number;
            qr_hits: number;
            link_hits: number;
          }>(),
        db
          .prepare(
            `SELECT COUNT(DISTINCT s.day_key || ':' || s.visitor_hash) AS uniq_daily
             FROM qr_scan_events s
             INNER JOIN qr_links l ON l.id = s.link_id
             WHERE ${scopeWhere} AND s.day_key >= ? AND s.is_bot = 0`,
          )
          .bind(...scopeParams, sinceDay)
          .first<{ uniq_daily: number }>(),
        db
          .prepare(
            `SELECT l.* FROM qr_links l
             WHERE ${scopeWhere}
             ORDER BY l.human_scans DESC, l.scans_total DESC, l.created_at DESC
             LIMIT 10`,
          )
          .bind(...scopeParams)
          .all<QrLink>(),
        db
          .prepare(
            `SELECT
               l.event_id,
               COALESCE(MAX(l.event_name), l.event_id) AS event_name,
               COUNT(*) AS links_count,
               COALESCE(SUM(l.human_scans), 0) AS human_scans,
               COALESCE(SUM(l.qr_scans), 0) AS qr_scans,
               COALESCE(SUM(l.link_clicks), 0) AS link_clicks
             FROM qr_links l
             WHERE ${scopeWhere} AND l.event_id IS NOT NULL AND l.event_id != ''
             GROUP BY l.event_id
             ORDER BY human_scans DESC, links_count DESC
             LIMIT 10`,
          )
          .bind(...scopeParams)
          .all<Record<string, unknown>>(),
        db
          .prepare(
            `SELECT s.device_type AS label, COUNT(*) AS count
             FROM qr_scan_events s
             INNER JOIN qr_links l ON l.id = s.link_id
             WHERE ${scopeWhere} AND s.day_key >= ? AND s.is_bot = 0
             GROUP BY s.device_type ORDER BY count DESC LIMIT 8`,
          )
          .bind(...scopeParams, sinceDay)
          .all<{ label: string; count: number }>(),
        db
          .prepare(
            `SELECT s.os AS label, COUNT(*) AS count
             FROM qr_scan_events s
             INNER JOIN qr_links l ON l.id = s.link_id
             WHERE ${scopeWhere} AND s.day_key >= ? AND s.is_bot = 0
             GROUP BY s.os ORDER BY count DESC LIMIT 8`,
          )
          .bind(...scopeParams, sinceDay)
          .all<{ label: string; count: number }>(),
        db
          .prepare(
            `SELECT CASE WHEN s.country = '' THEN 'Unknown' ELSE s.country END AS label, COUNT(*) AS count
             FROM qr_scan_events s
             INNER JOIN qr_links l ON l.id = s.link_id
             WHERE ${scopeWhere} AND s.day_key >= ? AND s.is_bot = 0
             GROUP BY label ORDER BY count DESC LIMIT 10`,
          )
          .bind(...scopeParams, sinceDay)
          .all<{ label: string; count: number }>(),
        db
          .prepare(
            `SELECT CASE WHEN s.referrer_host = '' THEN 'Direct / QR' ELSE s.referrer_host END AS label, COUNT(*) AS count
             FROM qr_scan_events s
             INNER JOIN qr_links l ON l.id = s.link_id
             WHERE ${scopeWhere} AND s.day_key >= ? AND s.is_bot = 0
             GROUP BY label ORDER BY count DESC LIMIT 10`,
          )
          .bind(...scopeParams, sinceDay)
          .all<{ label: string; count: number }>(),
      ]);

    const dailyMap = new Map((dailyRows.results ?? []).map((r) => [r.day_key, r]));
    const dailySeries = dayKeys.map((day) => {
      const hit = dailyMap.get(day);
      return {
        day,
        totalHits: hit?.total_hits ?? 0,
        humanHits: hit?.human_hits ?? 0,
        botHits: hit?.bot_hits ?? 0,
        qrHits: hit?.qr_hits ?? 0,
        linkHits: hit?.link_hits ?? 0,
      };
    });

    return jsonResponse(
      {
        days,
        sinceDay,
        summary: {
          totalLinks: totalsRow?.total_links ?? 0,
          activeLinks: totalsRow?.active_links ?? 0,
          scansTotal: totalsRow?.scans_total ?? 0,
          humanScans: totalsRow?.human_scans ?? 0,
          botPreviews: totalsRow?.bot_previews ?? 0,
          qrScans: totalsRow?.qr_scans ?? 0,
          linkClicks: totalsRow?.link_clicks ?? 0,
          uniqueDailyEst: uniqueRow?.uniq_daily ?? 0,
        },
        dailySeries,
        topLinks: (topLinksRows.results ?? []).map((l) => toLinkDto(l, publicOrigin)),
        topEvents: topEventsRows.results ?? [],
        devices: devicesRows.results ?? [],
        os: osRows.results ?? [],
        countries: countriesRows.results ?? [],
        referrers: refRows.results ?? [],
      },
      200,
      method,
      NO_STORE,
    );
  }

  // ---- POST /api/links/sync-reflinks (operator only) ----------------------
  if (pathname === '/api/links/sync-reflinks') {
    if (method !== 'POST') {
      return jsonResponse({ error: 'method_not_allowed' }, 405, method, NO_STORE);
    }
    if (!actor.isOperator) {
      return jsonResponse({ error: 'forbidden' }, 403, method, NO_STORE);
    }
    const body = (await readJsonBody(request)) ?? {};
    const wantedCodes = Array.isArray(body.codes)
      ? new Set(body.codes.map((c) => String(c ?? '').trim()).filter(Boolean))
      : null;
    const eventId = cleanOptionalText(body.eventId, 128);

    if ((!wantedCodes || wantedCodes.size === 0) && !eventId) {
      return jsonResponse(
        { error: 'Provide either non-empty codes[] or eventId.' },
        400,
        method,
        NO_STORE,
      );
    }

    const reflinks = await fetchHubReflinks(env, { eventId: eventId ?? undefined });
    const targets = wantedCodes ? reflinks.filter((r) => wantedCodes.has(r.code)) : reflinks;
    if (targets.length === 0) {
      return jsonResponse({ created: 0, skipped: 0, links: [] }, 200, method, NO_STORE);
    }

    const capped = targets.slice(0, 100);
    let created = 0;
    let skipped = 0;
    const links: LinkDto[] = [];
    const nowIso = new Date().toISOString();

    for (const ref of capped) {
      const existing = await db
        .prepare(
          "SELECT * FROM qr_links WHERE source_kind = 'ss_reflink' AND source_id = ? LIMIT 1",
        )
        .bind(ref.code)
        .first<QrLink>();
      if (existing) {
        skipped++;
        links.push(toLinkDto(existing, publicOrigin));
        continue;
      }

      const preferredSlug = validateSlug(ref.code).ok ? ref.code : `rf-${slugifyPart(ref.code, 'ref', 16)}`;
      const code = await allocateUniqueCode(db, preferredSlug);
      const id = randomId('lnk', 8);
      const titleParts = [ref.eventName || ref.event || 'Reflink', ref.promoter || ref.src || ref.code].filter(Boolean);
      const title = titleParts.join(' · ').slice(0, 140);
      const destCheck = validateDestinationUrl(ref.destinationUrl, publicOrigin);
      if (!destCheck.ok) {
        skipped++;
        continue;
      }

      const row: QrLink = {
        id,
        code,
        owner_id: actor.id,
        org_slug: actor.orgSlug,
        title,
        destination_url: destCheck.url,
        source_kind: 'ss_reflink',
        source_id: ref.code,
        entity_type: 'reflink',
        entity_id: ref.code,
        event_id: ref.event || null,
        event_name: ref.eventName || null,
        promoter: ref.promoter || null,
        surface: ref.surface || null,
        utm_source: ref.src || null,
        utm_medium: ref.surface || 'qr',
        utm_campaign: ref.event || null,
        utm_content: ref.code,
        tags_json: JSON.stringify(['reflink', ref.src, ref.surface].filter(Boolean)),
        qr_style_json: '{}',
        batch_id: eventId ? `refsync_${slugifyPart(eventId, 'ev', 24)}` : null,
        active: 1,
        expires_at: null,
        scans_total: 0,
        human_scans: 0,
        bot_previews: 0,
        qr_scans: 0,
        link_clicks: 0,
        first_scan_at: null,
        last_scan_at: null,
        created_at: nowIso,
        updated_at: nowIso,
      };

      await db
        .prepare(
          `INSERT INTO qr_links (
             id, code, owner_id, org_slug, title, destination_url, source_kind, source_id,
             entity_type, entity_id, event_id, event_name, promoter, surface,
             utm_source, utm_medium, utm_campaign, utm_content, tags_json, qr_style_json,
             batch_id, active, expires_at, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, ?, ?)`,
        )
        .bind(
          row.id,
          row.code,
          row.owner_id,
          row.org_slug,
          row.title,
          row.destination_url,
          row.source_kind,
          row.source_id,
          row.entity_type,
          row.entity_id,
          row.event_id,
          row.event_name,
          row.promoter,
          row.surface,
          row.utm_source,
          row.utm_medium,
          row.utm_campaign,
          row.utm_content,
          row.tags_json,
          row.qr_style_json,
          row.batch_id,
          row.created_at,
          row.updated_at,
        )
        .run();

      await warmLinkCache(env, {
        id: row.id,
        code: row.code,
        destination_url: row.destination_url,
        utm_source: row.utm_source,
        utm_medium: row.utm_medium,
        utm_campaign: row.utm_campaign,
        utm_content: row.utm_content,
        active: row.active,
        expires_at: row.expires_at,
      });

      created++;
      links.push(toLinkDto(row, publicOrigin));
    }

    return jsonResponse({ created, skipped, links }, 200, method, NO_STORE);
  }

  // ---- POST /api/links/batch ----------------------------------------------
  if (pathname === '/api/links/batch') {
    if (method !== 'POST') {
      return jsonResponse({ error: 'method_not_allowed' }, 405, method, NO_STORE);
    }
    if (!actor.isOrgAdmin) {
      return jsonResponse({ error: 'forbidden' }, 403, method, NO_STORE);
    }
    const body = await readJsonBody(request);
    if (!body) {
      return jsonResponse({ error: 'Invalid JSON body.' }, 400, method, NO_STORE);
    }
    const destCheck = validateDestinationUrl(body.destinationUrl, publicOrigin);
    if (!destCheck.ok) {
      return jsonResponse({ error: destCheck.error }, 400, method, NO_STORE);
    }

    const rawAreas = Array.isArray(body.areas) ? body.areas : [];
    const areas = rawAreas
      .map((a) => {
        if (!a || typeof a !== 'object') return null;
        const obj = a as Record<string, unknown>;
        const name = cleanOptionalText(obj.name, 80);
        const code = cleanOptionalText(obj.code, 20);
        if (!name && !code) return null;
        return { name: name || code!, code: (code || name!).toUpperCase() };
      })
      .filter((x): x is { name: string; code: string } => Boolean(x));

    const count = Math.max(1, Math.min(100, Math.round(Number(body.count ?? 1))));
    if (!areas.length) {
      return jsonResponse({ error: 'Add at least one zone or area.' }, 400, method, NO_STORE);
    }
    if (areas.length * count > 100) {
      return jsonResponse(
        { error: `Batch exceeds 100 tracked links limit (${areas.length * count} requested). Use Offline Print mode or reduce count.` },
        400,
        method,
        NO_STORE,
      );
    }

    const batchOrgSlug = normalizeOrgSlug(actor.orgSlug) || 'default';
    if (
      isFreePreviewMode(env) &&
      !isHouseTenant(batchOrgSlug) &&
      !(await isPaidOrg(db as unknown as CoreD1DatabaseLike, batchOrgSlug))
    ) {
      const countRow = await db
        .prepare('SELECT COUNT(*) AS cnt FROM qr_links WHERE org_slug = ?')
        .bind(batchOrgSlug)
        .first<{ cnt: number }>();
      const current = Number(countRow?.cnt ?? 0);
      const requested = areas.length * count;
      if (current + requested > FREE_PREVIEW_MAX_LINKS_PER_ORG) {
        return jsonResponse(
          {
            error: FREE_PREVIEW_LIMIT_MESSAGE,
            code: 'preview_limit_reached',
            resource: 'links',
            limit: FREE_PREVIEW_MAX_LINKS_PER_ORG,
            current,
            requested,
          },
          402,
          method,
          NO_STORE,
        );
      }
    }

    const eventId = cleanOptionalText(body.eventId, 128);
    const eventName = cleanOptionalText(body.eventName, 140);
    const prefix = slugifyPart(String(body.prefix ?? eventName ?? 'batch'), 'qr', 12);
    const utmCampaign = cleanOptionalText(body.utmCampaign, 100) || eventId || prefix;
    const utmSource = cleanOptionalText(body.utmSource, 80) || 'print_sheet';
    const utmMedium = cleanOptionalText(body.utmMedium, 80) || 'qr';
    const batchId = randomId('bat', 6);
    const nowIso = new Date().toISOString();

    const createdLinks: Array<LinkDto & { areaName: string; areaCode: string; sequence: string }> = [];

    for (const area of areas) {
      const areaSlug = slugifyPart(area.code, 'zone', 10);
      for (let i = 1; i <= count; i++) {
        const seq = String(i).padStart(3, '0');
        const preferred = `${prefix}-${areaSlug}-${seq}`.slice(0, 44);
        const code = await allocateUniqueCode(db, preferred);
        const id = randomId('lnk', 8);
        const utmContent = `${areaSlug}-${seq}`;
        const title = `${eventName ? `${eventName} · ` : ''}${area.name} #${seq}`.slice(0, 140);

        const row: QrLink = {
          id,
          code,
          owner_id: actor.id,
          org_slug: actor.orgSlug,
          title,
          destination_url: destCheck.url,
          source_kind: 'batch_station',
          source_id: `${batchId}:${utmContent}`,
          entity_type: eventId ? 'event' : 'station',
          entity_id: eventId || `${batchId}:${utmContent}`,
          event_id: eventId,
          event_name: eventName,
          promoter: null,
          surface: area.name,
          utm_source: utmSource,
          utm_medium: utmMedium,
          utm_campaign: utmCampaign,
          utm_content: utmContent,
          tags_json: JSON.stringify(['batch', area.code]),
          qr_style_json: '{}',
          batch_id: batchId,
          active: 1,
          expires_at: null,
          scans_total: 0,
          human_scans: 0,
          bot_previews: 0,
          qr_scans: 0,
          link_clicks: 0,
          first_scan_at: null,
          last_scan_at: null,
          created_at: nowIso,
          updated_at: nowIso,
        };

        await db
          .prepare(
            `INSERT INTO qr_links (
               id, code, owner_id, org_slug, title, destination_url, source_kind, source_id,
               entity_type, entity_id, event_id, event_name, promoter, surface,
               utm_source, utm_medium, utm_campaign, utm_content, tags_json, qr_style_json,
               batch_id, active, expires_at, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, '{}', ?, 1, NULL, ?, ?)`,
          )
          .bind(
            row.id,
            row.code,
            row.owner_id,
            row.org_slug,
            row.title,
            row.destination_url,
            row.source_kind,
            row.source_id,
            row.entity_type,
            row.entity_id,
            row.event_id,
            row.event_name,
            row.surface,
            row.utm_source,
            row.utm_medium,
            row.utm_campaign,
            row.utm_content,
            row.tags_json,
            row.batch_id,
            row.created_at,
            row.updated_at,
          )
          .run();

        await warmLinkCache(env, {
          id: row.id,
          code: row.code,
          destination_url: row.destination_url,
          utm_source: row.utm_source,
          utm_medium: row.utm_medium,
          utm_campaign: row.utm_campaign,
          utm_content: row.utm_content,
          active: row.active,
          expires_at: row.expires_at,
        });

        createdLinks.push({
          ...toLinkDto(row, publicOrigin),
          areaName: area.name,
          areaCode: area.code,
          sequence: seq,
        });
      }
    }

    return jsonResponse({ batchId, count: createdLinks.length, links: createdLinks }, 201, method, NO_STORE);
  }

  // ---- GET / POST /api/links ----------------------------------------------
  if (pathname === '/api/links') {
    if (method === 'GET' || method === 'HEAD') {
      const q = (url.searchParams.get('q') || '').trim().toLowerCase();
      const sourceKind = cleanOptionalText(url.searchParams.get('source_kind'), 40);
      const eventId = cleanOptionalText(url.searchParams.get('event_id'), 128);
      const entityType = cleanOptionalText(url.searchParams.get('entity_type'), 40);
      const entityId = cleanOptionalText(url.searchParams.get('entity_id'), 128);
      const onlyMine = url.searchParams.get('mine') === '1';
      const rawLimit = url.searchParams.get('limit');
      const parsedLimit = rawLimit !== null && rawLimit.trim() !== '' ? Number(rawLimit) : 100;
      const limit = Number.isFinite(parsedLimit) ? Math.max(1, Math.min(200, Math.round(parsedLimit))) : 100;

      const clauses: string[] = [];
      const params: unknown[] = [];

      if (actor.isOperator) {
        if (onlyMine) {
          clauses.push('owner_id = ?');
          params.push(actor.id);
        } else {
          const filterOrg = normalizeOrgSlug(url.searchParams.get('orgSlug') ?? url.searchParams.get('org_slug'));
          if (filterOrg) {
            clauses.push('org_slug = ?');
            params.push(filterOrg);
          }
        }
      } else if (actor.orgSlug && actor.orgSlug !== 'default') {
        clauses.push('org_slug = ?');
        params.push(actor.orgSlug);
        if (onlyMine) {
          clauses.push('owner_id = ?');
          params.push(actor.id);
        }
      } else {
        clauses.push("owner_id = ? AND (org_slug = 'default' OR org_slug = '')");
        params.push(actor.id);
      }
      if (sourceKind) {
        clauses.push('source_kind = ?');
        params.push(sourceKind);
      }
      if (eventId) {
        clauses.push('event_id = ?');
        params.push(eventId);
      }
      if (entityType) {
        clauses.push('entity_type = ?');
        params.push(entityType);
      }
      if (entityId) {
        clauses.push('entity_id = ?');
        params.push(entityId);
      }
      if (q) {
        clauses.push('(LOWER(code) LIKE ? OR LOWER(title) LIKE ? OR LOWER(destination_url) LIKE ? OR LOWER(COALESCE(event_name, \'\')) LIKE ? OR LOWER(COALESCE(promoter, \'\')) LIKE ?)');
        const like = `%${q}%`;
        params.push(like, like, like, like, like);
      }

      const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
      const res = await db
        .prepare(`SELECT * FROM qr_links ${whereSql} ORDER BY created_at DESC LIMIT ?`)
        .bind(...params, limit)
        .all<QrLink>();

      const links = (res.results ?? []).map((r) => toLinkDto(r, publicOrigin));
      return jsonResponse({ count: links.length, links }, 200, method, NO_STORE);
    }

    if (method === 'POST') {
      if (!actor.isOrgAdmin) {
        return jsonResponse({ error: 'forbidden' }, 403, method, NO_STORE);
      }
      const body = await readJsonBody(request);
      if (!body) {
        return jsonResponse({ error: 'Invalid JSON body.' }, 400, method, NO_STORE);
      }
      const destCheck = validateDestinationUrl(body.destinationUrl ?? body.destination_url, publicOrigin);
      if (!destCheck.ok) {
        return jsonResponse({ error: destCheck.error }, 400, method, NO_STORE);
      }

      const requestedSlug = cleanOptionalText(body.slug ?? body.code, 48);
      let code: string;
      if (requestedSlug) {
        const slugCheck = validateSlug(requestedSlug);
        if (!slugCheck.ok) {
          return jsonResponse({ error: slugCheck.error }, 400, method, NO_STORE);
        }
        const exists = await db
          .prepare('SELECT 1 AS hit FROM qr_links WHERE code = ? LIMIT 1')
          .bind(slugCheck.slug)
          .first<{ hit: number }>();
        if (exists) {
          return jsonResponse({ error: `Shortlink slug "${slugCheck.slug}" is already taken.` }, 409, method, NO_STORE);
        }
        code = slugCheck.slug;
      } else {
        code = await allocateUniqueCode(db);
      }

      const rawSource = cleanOptionalText(body.sourceKind ?? body.source_kind, 40) as QrSourceKind | null;
      const sourceKind: QrSourceKind = rawSource && VALID_SOURCE_KINDS.has(rawSource) ? rawSource : 'custom';

      const rawEntity = cleanOptionalText(body.entityType ?? body.entity_type, 40) as QrEntityType | null;
      const entityType: QrEntityType = rawEntity && VALID_ENTITY_TYPES.has(rawEntity) ? rawEntity : 'custom';

      const expiresAtRaw = cleanOptionalText(body.expiresAt ?? body.expires_at, 64);
      let expiresAt: string | null = null;
      if (expiresAtRaw) {
        const d = new Date(expiresAtRaw);
        if (Number.isNaN(d.getTime())) {
          return jsonResponse({ error: 'expiresAt must be a valid ISO date/time.' }, 400, method, NO_STORE);
        }
        expiresAt = d.toISOString();
      }

      const id = randomId('lnk', 8);
      const nowIso = new Date().toISOString();
      const title =
        cleanOptionalText(body.title, 140) ||
        cleanOptionalText(body.eventName ?? body.event_name, 140) ||
        new URL(destCheck.url).hostname;

      const rawRequestedOrg = body.orgSlug ?? body.org_slug;
      let linkOrgSlug = actor.orgSlug;
      if (rawRequestedOrg !== undefined && rawRequestedOrg !== null && String(rawRequestedOrg).trim() !== '') {
        const normalizedReqOrg = normalizeOrgSlug(rawRequestedOrg);
        if (!normalizedReqOrg) {
          return jsonResponse({ error: 'Invalid orgSlug.' }, 400, method, NO_STORE);
        }
        if (!actor.isOperator && normalizedReqOrg !== actor.orgSlug) {
          return jsonResponse({ error: 'forbidden' }, 403, method, NO_STORE);
        }
        linkOrgSlug = normalizedReqOrg;
      }

      if (
        isFreePreviewMode(env) &&
        !isHouseTenant(linkOrgSlug) &&
        !(await isPaidOrg(db as unknown as CoreD1DatabaseLike, linkOrgSlug))
      ) {
        const countRow = await db
          .prepare('SELECT COUNT(*) AS cnt FROM qr_links WHERE org_slug = ?')
          .bind(linkOrgSlug)
          .first<{ cnt: number }>();
        const current = Number(countRow?.cnt ?? 0);
        if (current >= FREE_PREVIEW_MAX_LINKS_PER_ORG) {
          return jsonResponse(
            {
              error: FREE_PREVIEW_LIMIT_MESSAGE,
              code: 'preview_limit_reached',
              resource: 'links',
              limit: FREE_PREVIEW_MAX_LINKS_PER_ORG,
              current,
            },
            402,
            method,
            NO_STORE,
          );
        }
      }

      const row: QrLink = {
        id,
        code,
        owner_id: actor.id,
        org_slug: linkOrgSlug,
        title,
        destination_url: destCheck.url,
        source_kind: sourceKind,
        source_id: cleanOptionalText(body.sourceId ?? body.source_id, 128),
        entity_type: entityType,
        entity_id: cleanOptionalText(body.entityId ?? body.entity_id, 128),
        event_id: cleanOptionalText(body.eventId ?? body.event_id, 128),
        event_name: cleanOptionalText(body.eventName ?? body.event_name, 140),
        promoter: cleanOptionalText(body.promoter, 80),
        surface: cleanOptionalText(body.surface, 80),
        utm_source: cleanOptionalText(body.utmSource ?? body.utm_source, 80),
        utm_medium: cleanOptionalText(body.utmMedium ?? body.utm_medium, 80),
        utm_campaign: cleanOptionalText(body.utmCampaign ?? body.utm_campaign, 100),
        utm_content: cleanOptionalText(body.utmContent ?? body.utm_content, 100),
        tags_json: normalizeTagsJson(body.tags),
        qr_style_json: normalizeStyleJson(body.qrStyle ?? body.qr_style),
        batch_id: cleanOptionalText(body.batchId ?? body.batch_id, 80),
        active: 1,
        expires_at: expiresAt,
        scans_total: 0,
        human_scans: 0,
        bot_previews: 0,
        qr_scans: 0,
        link_clicks: 0,
        first_scan_at: null,
        last_scan_at: null,
        created_at: nowIso,
        updated_at: nowIso,
      };

      await db
        .prepare(
          `INSERT INTO qr_links (
             id, code, owner_id, org_slug, title, destination_url, source_kind, source_id,
             entity_type, entity_id, event_id, event_name, promoter, surface,
             utm_source, utm_medium, utm_campaign, utm_content, tags_json, qr_style_json,
             batch_id, active, expires_at, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
        )
        .bind(
          row.id,
          row.code,
          row.owner_id,
          row.org_slug,
          row.title,
          row.destination_url,
          row.source_kind,
          row.source_id,
          row.entity_type,
          row.entity_id,
          row.event_id,
          row.event_name,
          row.promoter,
          row.surface,
          row.utm_source,
          row.utm_medium,
          row.utm_campaign,
          row.utm_content,
          row.tags_json,
          row.qr_style_json,
          row.batch_id,
          row.expires_at,
          row.created_at,
          row.updated_at,
        )
        .run();

      await warmLinkCache(env, {
        id: row.id,
        code: row.code,
        destination_url: row.destination_url,
        utm_source: row.utm_source,
        utm_medium: row.utm_medium,
        utm_campaign: row.utm_campaign,
        utm_content: row.utm_content,
        active: row.active,
        expires_at: row.expires_at,
      });

      return jsonResponse({ link: toLinkDto(row, publicOrigin) }, 201, method, NO_STORE);
    }

    return jsonResponse({ error: 'method_not_allowed' }, 405, method, NO_STORE);
  }

  // ---- GET /api/links/:id/export.csv --------------------------------------
  const csvMatch = pathname.match(/^\/api\/links\/([^/]+)\/export\.csv$/);
  if (csvMatch) {
    if (method !== 'GET' && method !== 'HEAD') {
      return jsonResponse({ error: 'method_not_allowed' }, 405, method, NO_STORE);
    }
    const idOrCode = decodeURIComponent(csvMatch[1]);
    const lookup = await getLinkWithAccess(db, idOrCode, actor);
    if (!lookup.ok) {
      return jsonResponse({ error: lookup.error }, lookup.status, method, NO_STORE);
    }
    const rows = await db
      .prepare(
        `SELECT scanned_at, day_key, channel, is_bot, bot_name, device_type, os, browser,
                country, region, city, referrer_host, utm_source, utm_medium, utm_campaign
         FROM qr_scan_events
         WHERE link_id = ?
         ORDER BY scanned_at DESC
         LIMIT 5000`,
      )
      .bind(lookup.link.id)
      .all<Record<string, unknown>>();

    const header = [
      'scanned_at',
      'day_key',
      'channel',
      'is_bot',
      'bot_name',
      'device_type',
      'os',
      'browser',
      'country',
      'region',
      'city',
      'referrer_host',
      'utm_source',
      'utm_medium',
      'utm_campaign',
    ];
    const lines = [header.join(',')];
    for (const r of rows.results ?? []) {
      lines.push(header.map((col) => sanitizeCsvCell(r[col])).join(','));
    }
    const safeFilename = slugifyPart(lookup.link.code, 'link', 40);
    return new Response(method === 'HEAD' ? null : lines.join('\n'), {
      status: 200,
      headers: {
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': `attachment; filename="qr-${safeFilename}-scans.csv"`,
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
      },
    });
  }

  // ---- GET / PATCH / DELETE /api/links/:id --------------------------------
  const itemMatch = pathname.match(/^\/api\/links\/([^/]+)$/);
  if (itemMatch) {
    const idOrCode = decodeURIComponent(itemMatch[1]);
    const lookup = await getLinkWithAccess(db, idOrCode, actor);
    if (!lookup.ok) {
      return jsonResponse({ error: lookup.error }, lookup.status, method, NO_STORE);
    }
    const existing = lookup.link;

    if (method === 'GET' || method === 'HEAD') {
      const days = parseDays(url.searchParams.get('days'), 30);
      const dayKeys = buildDayKeys(days);
      const sinceDay = dayKeys[0];

      const [dailyRows, uniqueRow, devicesRows, osRows, countriesRows, citiesRows, refRows, recentRows] =
        await Promise.all([
          db
            .prepare(
              `SELECT day_key, total_hits, human_hits, bot_hits, qr_hits, link_hits
               FROM qr_daily_stats
               WHERE link_id = ? AND day_key >= ?
               ORDER BY day_key ASC`,
            )
            .bind(existing.id, sinceDay)
            .all<{
              day_key: string;
              total_hits: number;
              human_hits: number;
              bot_hits: number;
              qr_hits: number;
              link_hits: number;
            }>(),
          db
            .prepare(
              `SELECT COUNT(DISTINCT day_key || ':' || visitor_hash) AS uniq_daily
               FROM qr_scan_events
               WHERE link_id = ? AND day_key >= ? AND is_bot = 0`,
            )
            .bind(existing.id, sinceDay)
            .first<{ uniq_daily: number }>(),
          db
            .prepare(
              `SELECT device_type AS label, COUNT(*) AS count
               FROM qr_scan_events WHERE link_id = ? AND day_key >= ? AND is_bot = 0
               GROUP BY device_type ORDER BY count DESC LIMIT 8`,
            )
            .bind(existing.id, sinceDay)
            .all<{ label: string; count: number }>(),
          db
            .prepare(
              `SELECT os AS label, COUNT(*) AS count
               FROM qr_scan_events WHERE link_id = ? AND day_key >= ? AND is_bot = 0
               GROUP BY os ORDER BY count DESC LIMIT 8`,
            )
            .bind(existing.id, sinceDay)
            .all<{ label: string; count: number }>(),
          db
            .prepare(
              `SELECT CASE WHEN country = '' THEN 'Unknown' ELSE country END AS label, COUNT(*) AS count
               FROM qr_scan_events WHERE link_id = ? AND day_key >= ? AND is_bot = 0
               GROUP BY label ORDER BY count DESC LIMIT 10`,
            )
            .bind(existing.id, sinceDay)
            .all<{ label: string; count: number }>(),
          db
            .prepare(
              `SELECT CASE WHEN city = '' THEN 'Unknown' ELSE city || CASE WHEN country != '' THEN ', ' || country ELSE '' END END AS label, COUNT(*) AS count
               FROM qr_scan_events WHERE link_id = ? AND day_key >= ? AND is_bot = 0
               GROUP BY label ORDER BY count DESC LIMIT 10`,
            )
            .bind(existing.id, sinceDay)
            .all<{ label: string; count: number }>(),
          db
            .prepare(
              `SELECT CASE WHEN referrer_host = '' THEN 'Direct / QR' ELSE referrer_host END AS label, COUNT(*) AS count
               FROM qr_scan_events WHERE link_id = ? AND day_key >= ? AND is_bot = 0
               GROUP BY label ORDER BY count DESC LIMIT 10`,
            )
            .bind(existing.id, sinceDay)
            .all<{ label: string; count: number }>(),
          db
            .prepare(
              `SELECT id, scanned_at, day_key, channel, is_bot, bot_name, device_type, os, browser, country, region, city, referrer_host, utm_source, utm_medium, utm_campaign
               FROM qr_scan_events
               WHERE link_id = ?
               ORDER BY scanned_at DESC
               LIMIT 50`,
            )
            .bind(existing.id)
            .all<Omit<QrScanEvent, 'link_id' | 'code' | 'visitor_hash'>>(),
        ]);

      const dailyMap = new Map((dailyRows.results ?? []).map((r) => [r.day_key, r]));
      const dailySeries = dayKeys.map((day) => {
        const hit = dailyMap.get(day);
        return {
          day,
          totalHits: hit?.total_hits ?? 0,
          humanHits: hit?.human_hits ?? 0,
          botHits: hit?.bot_hits ?? 0,
          qrHits: hit?.qr_hits ?? 0,
          linkHits: hit?.link_hits ?? 0,
        };
      });

      return jsonResponse(
        {
          link: toLinkDto(existing, publicOrigin),
          days,
          summary: {
            scansTotal: existing.scans_total,
            humanScans: existing.human_scans,
            botPreviews: existing.bot_previews,
            qrScans: existing.qr_scans,
            linkClicks: existing.link_clicks,
            uniqueDailyEst: uniqueRow?.uniq_daily ?? 0,
          },
          dailySeries,
          devices: devicesRows.results ?? [],
          os: osRows.results ?? [],
          countries: countriesRows.results ?? [],
          cities: citiesRows.results ?? [],
          referrers: refRows.results ?? [],
          recentScans: recentRows.results ?? [],
        },
        200,
        method,
        NO_STORE,
      );
    }

    if (method === 'PATCH' || method === 'PUT' || method === 'DELETE') {
      if (!actor.isOrgAdmin) {
        return jsonResponse({ error: 'forbidden' }, 403, method, NO_STORE);
      }
    }

    if (method === 'PATCH' || method === 'PUT') {
      const body = await readJsonBody(request);
      if (!body) {
        return jsonResponse({ error: 'Invalid JSON body.' }, 400, method, NO_STORE);
      }

      let nextDest = existing.destination_url;
      if (body.destinationUrl !== undefined || body.destination_url !== undefined) {
        const destCheck = validateDestinationUrl(body.destinationUrl ?? body.destination_url, publicOrigin);
        if (!destCheck.ok) {
          return jsonResponse({ error: destCheck.error }, 400, method, NO_STORE);
        }
        nextDest = destCheck.url;
      }

      let nextExpires = existing.expires_at;
      if (body.expiresAt !== undefined || body.expires_at !== undefined) {
        const raw = body.expiresAt ?? body.expires_at;
        if (raw === null || raw === '') {
          nextExpires = null;
        } else {
          const d = new Date(String(raw));
          if (Number.isNaN(d.getTime())) {
            return jsonResponse({ error: 'expiresAt must be a valid ISO date/time.' }, 400, method, NO_STORE);
          }
          nextExpires = d.toISOString();
        }
      }

      const nextTitle =
        body.title !== undefined ? cleanOptionalText(body.title, 140) || existing.title : existing.title;
      const nextActive =
        body.active !== undefined ? (body.active === false || body.active === 0 ? 0 : 1) : existing.active;
      const nextUtmSource =
        body.utmSource !== undefined || body.utm_source !== undefined
          ? cleanOptionalText(body.utmSource ?? body.utm_source, 80)
          : existing.utm_source;
      const nextUtmMedium =
        body.utmMedium !== undefined || body.utm_medium !== undefined
          ? cleanOptionalText(body.utmMedium ?? body.utm_medium, 80)
          : existing.utm_medium;
      const nextUtmCampaign =
        body.utmCampaign !== undefined || body.utm_campaign !== undefined
          ? cleanOptionalText(body.utmCampaign ?? body.utm_campaign, 100)
          : existing.utm_campaign;
      const nextUtmContent =
        body.utmContent !== undefined || body.utm_content !== undefined
          ? cleanOptionalText(body.utmContent ?? body.utm_content, 100)
          : existing.utm_content;
      const nextTagsJson = body.tags !== undefined ? normalizeTagsJson(body.tags) : existing.tags_json;
      const nextStyleJson =
        body.qrStyle !== undefined || body.qr_style !== undefined
          ? normalizeStyleJson(body.qrStyle ?? body.qr_style)
          : existing.qr_style_json;
      const nowIso = new Date().toISOString();

      await db
        .prepare(
          `UPDATE qr_links
           SET title = ?,
               destination_url = ?,
               utm_source = ?,
               utm_medium = ?,
               utm_campaign = ?,
               utm_content = ?,
               tags_json = ?,
               qr_style_json = ?,
               active = ?,
               expires_at = ?,
               updated_at = ?
           WHERE id = ?`,
        )
        .bind(
          nextTitle,
          nextDest,
          nextUtmSource,
          nextUtmMedium,
          nextUtmCampaign,
          nextUtmContent,
          nextTagsJson,
          nextStyleJson,
          nextActive,
          nextExpires,
          nowIso,
          existing.id,
        )
        .run();

      const updated: QrLink = {
        ...existing,
        title: nextTitle,
        destination_url: nextDest,
        utm_source: nextUtmSource,
        utm_medium: nextUtmMedium,
        utm_campaign: nextUtmCampaign,
        utm_content: nextUtmContent,
        tags_json: nextTagsJson,
        qr_style_json: nextStyleJson,
        active: nextActive,
        expires_at: nextExpires,
        updated_at: nowIso,
      };

      await warmLinkCache(env, {
        id: updated.id,
        code: updated.code,
        destination_url: updated.destination_url,
        utm_source: updated.utm_source,
        utm_medium: updated.utm_medium,
        utm_campaign: updated.utm_campaign,
        utm_content: updated.utm_content,
        active: updated.active,
        expires_at: updated.expires_at,
      });

      return jsonResponse({ link: toLinkDto(updated, publicOrigin) }, 200, method, NO_STORE);
    }

    if (method === 'DELETE') {
      await db.batch([
        db.prepare('DELETE FROM qr_scan_events WHERE link_id = ?').bind(existing.id),
        db.prepare('DELETE FROM qr_daily_stats WHERE link_id = ?').bind(existing.id),
        db.prepare('DELETE FROM qr_links WHERE id = ?').bind(existing.id),
      ]);
      await deleteLinkCache(env, existing.code);
      return jsonResponse({ deleted: true, id: existing.id, code: existing.code }, 200, method, NO_STORE);
    }

    return jsonResponse({ error: 'method_not_allowed' }, 405, method, NO_STORE);
  }

  return jsonResponse({ error: 'not_found' }, 404, method, NO_STORE);
}
