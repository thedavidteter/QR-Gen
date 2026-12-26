/**
 * d1-store.ts — Shared zero-dependency append-only D1 event log, cursor poller, and
 * SEP-3415 subscription / retry store (MIT).
 */

import type { D1DatabaseLike } from '../env-types.ts'
import {
  MAX_EVENT_PAYLOAD_BYTES,
  capItemsByByteSize,
  decodeCursor,
  encodeCursor,
  normalizeActionMetadata,
  normalizeSeverity,
  sanitizeSummary,
  severityAtLeast,
} from './cursor.ts'
import { clampSubscriptionTtl, deliverStandardWebhook, matchesEventFilter, verifyWebhookEndpoint } from './sep3415.ts'
import { MAX_WEBHOOK_ATTEMPTS, nextRetryAtIso } from './ssrf.ts'
import { newDeliveryWebhookId, parseWhsecSecret } from './standard-webhooks.ts'
import type {
  ActionMetadata,
  EventActionState,
  EventLogInput,
  EventLogRow,
  EventSeverity,
  McpEvent,
  McpEventSubscription,
  McpEventSubscriptionPublic,
  PollEventsParams,
  PollEventsResult,
} from './types.ts'

const TABLE_INIT_CACHE = new WeakMap<D1DatabaseLike, Set<string>>()

function safePrefix(prefix: string): string {
  const cleaned = String(prefix || 'ss').toLowerCase().replace(/[^a-z0-9_]/g, '')
  if (!cleaned || !/^[a-z]/.test(cleaned)) throw new Error('Invalid event table prefix: ' + prefix)
  return cleaned
}

function randomId(prefix: string): string {
  const buf = new Uint8Array(10)
  crypto.getRandomValues(buf)
  return prefix + Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('')
}

function parseJsonObject(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'string') return {}
  try {
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

function parseJsonArray(raw: unknown): string[] {
  if (!raw || typeof raw !== 'string') return []
  try {
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.map(String).filter(Boolean) : []
  } catch {
    return []
  }
}

export function eventLogMigrationSql(prefix = 'ss'): string {
  const p = safePrefix(prefix)
  return [
    `CREATE TABLE IF NOT EXISTS ${p}_event_log (
  seq          INTEGER PRIMARY KEY AUTOINCREMENT,
  id           TEXT NOT NULL UNIQUE,
  event_id     TEXT NOT NULL,
  tenant       TEXT NOT NULL DEFAULT '',
  type         TEXT NOT NULL,
  entity_type  TEXT NOT NULL,
  entity_id    TEXT NOT NULL DEFAULT '',
  severity     TEXT NOT NULL DEFAULT 'info',
  action_state TEXT NOT NULL DEFAULT 'open',
  summary      TEXT NOT NULL,
  dedupe_key   TEXT NOT NULL DEFAULT '',
  action_json  TEXT NOT NULL DEFAULT '{}',
  data_json    TEXT NOT NULL DEFAULT '{}',
  source       TEXT NOT NULL DEFAULT 'system',
  created_at   TEXT NOT NULL,
  UNIQUE (tenant, event_id)
);`,
    `CREATE INDEX IF NOT EXISTS idx_${p}_event_log_tenant_seq ON ${p}_event_log (tenant, seq);`,
    `CREATE INDEX IF NOT EXISTS idx_${p}_event_log_tenant_type_seq ON ${p}_event_log (tenant, type, seq);`,
    `CREATE INDEX IF NOT EXISTS idx_${p}_event_log_tenant_sev_seq ON ${p}_event_log (tenant, severity, seq);`,
    `CREATE INDEX IF NOT EXISTS idx_${p}_event_log_tenant_dedupe ON ${p}_event_log (tenant, dedupe_key, seq);`,
    `CREATE INDEX IF NOT EXISTS idx_${p}_event_log_tenant_state ON ${p}_event_log (tenant, action_state, seq);`,
    `CREATE TABLE IF NOT EXISTS ${p}_event_log_meta (
  tenant           TEXT PRIMARY KEY,
  min_retained_seq INTEGER NOT NULL DEFAULT 1,
  last_pruned_at   TEXT
);`,
    `CREATE TABLE IF NOT EXISTS mcp_event_subscriptions (
  id                     TEXT PRIMARY KEY,
  tenant                 TEXT NOT NULL DEFAULT '',
  url                    TEXT NOT NULL,
  secret                 TEXT NOT NULL,
  prev_secret            TEXT,
  prev_secret_expires_at TEXT,
  events_json            TEXT NOT NULL DEFAULT '["*"]',
  filter_json            TEXT NOT NULL DEFAULT '{}',
  active                 INTEGER NOT NULL DEFAULT 1,
  verified_at            TEXT,
  expires_at             TEXT NOT NULL,
  refresh_before         TEXT NOT NULL,
  last_error             TEXT,
  created_at             TEXT NOT NULL,
  updated_at             TEXT NOT NULL
);`,
    `CREATE INDEX IF NOT EXISTS idx_mcp_subs_tenant_active ON mcp_event_subscriptions (tenant, active, expires_at);`,
    `CREATE TABLE IF NOT EXISTS mcp_event_deliveries (
  id              TEXT PRIMARY KEY,
  subscription_id TEXT NOT NULL,
  tenant          TEXT NOT NULL DEFAULT '',
  event_id        TEXT NOT NULL,
  webhook_id      TEXT NOT NULL,
  payload_json    TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'pending',
  status_code     INTEGER,
  error           TEXT,
  attempts        INTEGER NOT NULL DEFAULT 0,
  terminal        INTEGER NOT NULL DEFAULT 0,
  next_retry_at   TEXT,
  delivered_at    TEXT,
  created_at      TEXT NOT NULL,
  UNIQUE (subscription_id, event_id)
);`,
    `CREATE INDEX IF NOT EXISTS idx_mcp_deliv_pending ON mcp_event_deliveries (status, next_retry_at);`,
  ].join('\n\n')
}

export interface D1EventLogStoreOptions {
  tablePrefix?: string
  getTenant?: () => string
  allowedTools?: ReadonlySet<string>
  nextToolByEvent?: Record<string, string>
  allowHttp?: boolean
  skipDnsCheck?: boolean
  webhookAllowlist?: readonly string[]
}

export class D1EventLogStore {
  readonly db: D1DatabaseLike
  readonly prefix: string
  readonly logTable: string
  readonly metaTable: string
  readonly getTenant: () => string
  readonly allowedTools?: ReadonlySet<string>
  readonly nextToolByEvent: Record<string, string>
  readonly allowHttp: boolean
  readonly skipDnsCheck: boolean
  readonly webhookAllowlist: readonly string[]

  constructor(db: D1DatabaseLike, opts: D1EventLogStoreOptions = {}) {
    this.db = db
    this.prefix = safePrefix(opts.tablePrefix || 'ss')
    this.logTable = `${this.prefix}_event_log`
    this.metaTable = `${this.prefix}_event_log_meta`
    this.getTenant = opts.getTenant || (() => '')
    this.allowedTools = opts.allowedTools
    this.nextToolByEvent = opts.nextToolByEvent || {}
    this.allowHttp = Boolean(opts.allowHttp)
    this.skipDnsCheck = Boolean(opts.skipDnsCheck)
    this.webhookAllowlist = opts.webhookAllowlist || []
  }

  private tenant(): string {
    return String(this.getTenant() || '')
  }

  async ensureTables(): Promise<void> {
    let seen = TABLE_INIT_CACHE.get(this.db)
    if (!seen) {
      seen = new Set<string>()
      TABLE_INIT_CACHE.set(this.db, seen)
    }
    if (seen.has(this.prefix)) return
    const statements = eventLogMigrationSql(this.prefix)
      .split(/;\s*\n/)
      .map((s) => s.trim())
      .filter(Boolean)
    for (const stmt of statements) {
      await this.db.prepare(stmt.endsWith(';') ? stmt : stmt + ';').run()
    }
    seen.add(this.prefix)
  }

  private rowToEvent(r: Record<string, unknown>): EventLogRow {
    const actionRaw = parseJsonObject(r.action_json) as Partial<ActionMetadata>
    return {
      seq: Number(r.seq) || 0,
      id: String(r.id || ''),
      event_id: String(r.event_id || ''),
      tenant: String(r.tenant ?? ''),
      type: String(r.type || ''),
      entity_type: String(r.entity_type || ''),
      entity_id: String(r.entity_id ?? ''),
      severity: normalizeSeverity(r.severity),
      action_state: (String(r.action_state || 'open') as EventActionState),
      summary: sanitizeSummary(r.summary || ''),
      dedupe_key: String(r.dedupe_key ?? ''),
      action: normalizeActionMetadata(actionRaw, {
        allowedTools: this.allowedTools,
        fallbackDedupeKey: String(r.dedupe_key ?? ''),
      }),
      data: parseJsonObject(r.data_json),
      source: String(r.source || 'system'),
      created_at: String(r.created_at || ''),
    }
  }

  private toMcpEvent(row: EventLogRow): McpEvent {
    return {
      eventId: row.event_id,
      name: row.type,
      timestamp: row.created_at,
      data: row.data,
      cursor: encodeCursor(row.seq),
      entity_type: row.entity_type,
      entity_id: row.entity_id,
      severity: row.severity,
      action_state: row.action_state,
      summary: row.summary,
      action: row.action,
    }
  }

  private subToPublic(s: McpEventSubscription): McpEventSubscriptionPublic {
    return {
      subscriptionId: s.id,
      url: s.url,
      events: s.events,
      filter: s.filter,
      active: s.active,
      verifiedAt: s.verified_at,
      expiresAt: s.expires_at,
      refreshBefore: s.refresh_before,
      createdAt: s.created_at,
      lastError: s.last_error,
    }
  }

  private rowToSub(r: Record<string, unknown>): McpEventSubscription {
    return {
      id: String(r.id),
      tenant: String(r.tenant ?? ''),
      url: String(r.url),
      secret: String(r.secret),
      prev_secret: r.prev_secret ? String(r.prev_secret) : null,
      prev_secret_expires_at: r.prev_secret_expires_at ? String(r.prev_secret_expires_at) : null,
      events: parseJsonArray(r.events_json),
      filter: parseJsonObject(r.filter_json),
      active: Number(r.active) !== 0,
      verified_at: r.verified_at ? String(r.verified_at) : null,
      expires_at: String(r.expires_at),
      refresh_before: String(r.refresh_before),
      created_at: String(r.created_at),
      updated_at: String(r.updated_at),
      last_error: r.last_error ? String(r.last_error) : null,
    }
  }

  async append(
    input: EventLogInput,
    opts: { tenant?: string; failSoft?: boolean } = {},
  ): Promise<{ inserted: boolean; row: EventLogRow | null; cursor: string | null }> {
    try {
      await this.ensureTables()
      const tenant = opts.tenant !== undefined ? String(opts.tenant) : this.tenant()
      const eventId = sanitizeSummary(input.event_id, 180)
      if (!eventId) throw new Error('event_id is required')
      const type = sanitizeSummary(input.type, 100)
      if (!type) throw new Error('event type is required')
      const entityType = sanitizeSummary(input.entity_type || 'event', 64)
      const entityId = sanitizeSummary(input.entity_id || '', 120)
      const severity = normalizeSeverity(input.severity)
      const actionState: EventActionState = input.action_state || (severity === 'info' ? 'info' : 'open')
      const summary = sanitizeSummary(input.summary, 280)
      const dedupeKey = sanitizeSummary(
        input.dedupe_key || input.action?.dedupe_key || `${type}:${entityType}:${entityId || eventId}`,
        180,
      )
      const action = normalizeActionMetadata(input.action, {
        allowedTools: this.allowedTools,
        fallbackNextTool: this.nextToolByEvent[type] || null,
        fallbackDedupeKey: dedupeKey,
      })
      const createdAt = input.created_at && Number.isFinite(Date.parse(input.created_at))
        ? new Date(input.created_at).toISOString()
        : new Date().toISOString()
      const dataObj = input.data && typeof input.data === 'object' && !Array.isArray(input.data) ? input.data : {}
      const dataJson = JSON.stringify(dataObj)
      if (dataJson.length > 32768) throw new Error('event data exceeds 32 KiB limit')

      const id = randomId('evt_')
      const res = await this.db
        .prepare(
          `INSERT OR IGNORE INTO ${this.logTable}
           (id, event_id, tenant, type, entity_type, entity_id, severity, action_state, summary, dedupe_key, action_json, data_json, source, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          id,
          eventId,
          tenant,
          type,
          entityType,
          entityId,
          severity,
          actionState,
          summary,
          dedupeKey,
          JSON.stringify(action),
          dataJson,
          sanitizeSummary(input.source || 'system', 40),
          createdAt,
        )
        .run()
      const inserted = Number(res.meta?.changes || 0) > 0
      const stored = await this.db
        .prepare(`SELECT * FROM ${this.logTable} WHERE tenant = ? AND event_id = ? LIMIT 1`)
        .bind(tenant, eventId)
        .first<Record<string, unknown>>()
      if (!stored) return { inserted: false, row: null, cursor: null }
      const row = this.rowToEvent(stored)
      return { inserted, row, cursor: encodeCursor(row.seq) }
    } catch (err) {
      if (opts.failSoft) return { inserted: false, row: null, cursor: null }
      throw err
    }
  }

  async poll(params: PollEventsParams = {}, opts: { tenant?: string } = {}): Promise<PollEventsResult> {
    await this.ensureTables()
    const tenant = opts.tenant !== undefined ? String(opts.tenant) : this.tenant()
    const decoded = decodeCursor(params.cursor)
    const limit = Math.max(1, Math.min(100, Math.floor(Number(params.limit) || 50)))

    const meta = await this.db
      .prepare(`SELECT min_retained_seq FROM ${this.metaTable} WHERE tenant = ? LIMIT 1`)
      .bind(tenant)
      .first<{ min_retained_seq?: number }>()
    const minRetainedSeq = Number(meta?.min_retained_seq) || 1

    const maxRow = await this.db
      .prepare(`SELECT MAX(seq) AS max_seq FROM ${this.logTable} WHERE tenant = ?`)
      .bind(tenant)
      .first<{ max_seq?: number | null }>()
    const maxSeq = Number(maxRow?.max_seq) || 0

    if (decoded === 'latest') {
      return { events: [], next_cursor: encodeCursor(maxSeq), has_more: false, truncated: false }
    }

    const afterSeq = decoded ? decoded.s : 0
    const truncated = Boolean(decoded && decoded.s < minRetainedSeq - 1)
    const effectiveAfter = truncated ? Math.max(0, minRetainedSeq - 1) : afterSeq

    const where = ['tenant = ?', 'seq > ?']
    const binds: unknown[] = [tenant, effectiveAfter]

    const types = Array.isArray(params.types) ? params.types.map((t) => String(t).trim()).filter(Boolean) : []
    if (types.length > 0 && !types.includes('*')) {
      where.push(`type IN (${types.map(() => '?').join(', ')})`)
      binds.push(...types)
    }
    if (params.entity_type && String(params.entity_type).trim()) {
      where.push('entity_type = ?')
      binds.push(String(params.entity_type).trim())
    }

    // Fetch slightly past limit to compute has_more accurately even with severity filtering.
    const fetchLimit = params.severity ? Math.min(500, limit * 5) : limit + 1
    const res = await this.db
      .prepare(`SELECT * FROM ${this.logTable} WHERE ${where.join(' AND ')} ORDER BY seq ASC LIMIT ?`)
      .bind(...binds, fetchLimit)
      .all<Record<string, unknown>>()

    const rawRows = (res.results || []).map((r) => this.rowToEvent(r))
    const filtered = params.severity
      ? rawRows.filter((row) => severityAtLeast(row.severity, params.severity))
      : rawRows

    if (!filtered.length) {
      // Quiet-check invariant: empty array, advance cursor only if the caller had no cursor yet
      // or if filtered rows advanced past effectiveAfter while keeping truncation honest.
      const keepCursor = decoded && !truncated ? String(params.cursor) : encodeCursor(maxSeq)
      return { events: [], next_cursor: keepCursor, has_more: false, truncated }
    }

    const sliced = filtered.slice(0, limit)
    const hasMoreByCount = filtered.length > limit || rawRows.length >= fetchLimit
    const wireEvents = sliced.map((r) => this.toMcpEvent(r))
    const capped = capItemsByByteSize(wireEvents, MAX_EVENT_PAYLOAD_BYTES)
    const outEvents = capped.items
    const lastCursor = outEvents.length
      ? outEvents[outEvents.length - 1].cursor
      : encodeCursor(effectiveAfter)

    return {
      events: outEvents,
      next_cursor: lastCursor,
      has_more: hasMoreByCount || capped.truncatedByBytes,
      truncated,
    }
  }

  async setActionState(params: {
    event_id?: string
    dedupe_key?: string
    action_state: EventActionState
    tenant?: string
  }): Promise<{ updated: number; state: EventActionState; target: string }> {
    await this.ensureTables()
    const tenant = params.tenant !== undefined ? String(params.tenant) : this.tenant()
    const state = params.action_state
    if (!['open', 'acked', 'resolved', 'auto_handled', 'info'].includes(state)) {
      throw new Error('Invalid action_state: ' + state)
    }
    if (params.event_id) {
      const id = String(params.event_id).trim()
      const res = await this.db
        .prepare(`UPDATE ${this.logTable} SET action_state = ? WHERE tenant = ? AND event_id = ?`)
        .bind(state, tenant, id)
        .run()
      return { updated: Number(res.meta?.changes || 0), state, target: id }
    }
    if (params.dedupe_key) {
      const key = String(params.dedupe_key).trim()
      const res = await this.db
        .prepare(`UPDATE ${this.logTable} SET action_state = ? WHERE tenant = ? AND dedupe_key = ?`)
        .bind(state, tenant, key)
        .run()
      return { updated: Number(res.meta?.changes || 0), state, target: key }
    }
    throw new Error('Pass event_id or dedupe_key.')
  }

  async listOpenEvents(opts: { tenant?: string; severity?: EventSeverity | ''; limit?: number } = {}): Promise<EventLogRow[]> {
    await this.ensureTables()
    const tenant = opts.tenant !== undefined ? String(opts.tenant) : this.tenant()
    const limit = Math.max(1, Math.min(200, Number(opts.limit) || 100))
    const res = await this.db
      .prepare(`SELECT * FROM ${this.logTable} WHERE tenant = ? AND action_state = 'open' ORDER BY seq DESC LIMIT ?`)
      .bind(tenant, limit * 3)
      .all<Record<string, unknown>>()
    const deduped = new Map<string, EventLogRow>()
    for (const r of res.results || []) {
      const row = this.rowToEvent(r)
      if (!severityAtLeast(row.severity, opts.severity)) continue
      const key = row.dedupe_key || row.event_id
      if (!deduped.has(key)) deduped.set(key, row)
      if (deduped.size >= limit) break
    }
    return [...deduped.values()]
  }

  async pruneOlderThan(keepDays = 90, opts: { tenant?: string; nowMs?: number } = {}): Promise<{ deleted: number; minRetainedSeq: number }> {
    await this.ensureTables()
    const tenant = opts.tenant !== undefined ? String(opts.tenant) : this.tenant()
    const cutoff = new Date((opts.nowMs ?? Date.now()) - Math.max(1, keepDays) * 86_400_000).toISOString()
    const del = await this.db
      .prepare(`DELETE FROM ${this.logTable} WHERE tenant = ? AND created_at < ?`)
      .bind(tenant, cutoff)
      .run()
    const minRow = await this.db
      .prepare(`SELECT MIN(seq) AS min_seq FROM ${this.logTable} WHERE tenant = ?`)
      .bind(tenant)
      .first<{ min_seq?: number | null }>()
    const maxRow = await this.db
      .prepare(`SELECT MAX(seq) AS max_seq FROM ${this.logTable} WHERE tenant = ?`)
      .bind(tenant)
      .first<{ max_seq?: number | null }>()
    const minRetainedSeq = minRow?.min_seq ? Number(minRow.min_seq) : (maxRow?.max_seq ? Number(maxRow.max_seq) + 1 : 1)
    const nowIso = new Date(opts.nowMs ?? Date.now()).toISOString()
    await this.db
      .prepare(
        `INSERT INTO ${this.metaTable} (tenant, min_retained_seq, last_pruned_at)
         VALUES (?, ?, ?)
         ON CONFLICT(tenant) DO UPDATE SET min_retained_seq = MAX(min_retained_seq, excluded.min_retained_seq), last_pruned_at = excluded.last_pruned_at`,
      )
      .bind(tenant, minRetainedSeq, nowIso)
      .run()
    return { deleted: Number(del.meta?.changes || 0), minRetainedSeq }
  }

  // ── SEP-3415 Subscriptions & Delivery Queue ─────────────────────────────────

  async createSubscription(params: {
    url: string
    secret: string
    events?: readonly string[]
    filter?: Record<string, unknown>
    ttlSeconds?: number
    tenant?: string
    fetcher?: typeof fetch
    skipVerification?: boolean
  }): Promise<{ ok: true; subscription: McpEventSubscriptionPublic; verificationMethod: string } | { ok: false; reason: string }> {
    await this.ensureTables()
    const tenant = params.tenant !== undefined ? String(params.tenant) : this.tenant()
    if (!parseWhsecSecret(params.secret)) {
      return { ok: false, reason: 'invalid_whsec_secret' }
    }
    const id = randomId('sub_')
    let verificationMethod = 'skipped'
    if (!params.skipVerification) {
      const check = await verifyWebhookEndpoint({
        url: params.url,
        secret: params.secret,
        subscriptionId: id,
        allowlist: this.webhookAllowlist,
        fetcher: params.fetcher,
        skipDnsCheck: this.skipDnsCheck,
        allowHttp: this.allowHttp,
      })
      if (!check.ok) return { ok: false, reason: 'reason' in check ? check.reason : 'Webhook endpoint verification failed.' }
      verificationMethod = check.method
    }
    const nowIso = new Date().toISOString()
    const ttl = clampSubscriptionTtl(params.ttlSeconds)
    const events = Array.isArray(params.events) && params.events.length
      ? [...new Set(params.events.map(String).filter(Boolean))]
      : ['*']
    const filter = params.filter && typeof params.filter === 'object' && !Array.isArray(params.filter) ? params.filter : {}
    await this.db
      .prepare(
        `INSERT INTO mcp_event_subscriptions
         (id, tenant, url, secret, events_json, filter_json, active, verified_at, expires_at, refresh_before, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?)`,
      )
      .bind(
        id,
        tenant,
        String(params.url).trim(),
        params.secret,
        JSON.stringify(events),
        JSON.stringify(filter),
        params.skipVerification ? null : nowIso,
        ttl.expiresAt,
        ttl.refreshBefore,
        nowIso,
        nowIso,
      )
      .run()
    return {
      ok: true,
      verificationMethod,
      subscription: {
        subscriptionId: id,
        url: String(params.url).trim(),
        events,
        filter,
        active: true,
        verifiedAt: params.skipVerification ? null : nowIso,
        expiresAt: ttl.expiresAt,
        refreshBefore: ttl.refreshBefore,
        createdAt: nowIso,
        lastError: null,
      },
    }
  }

  async listSubscriptions(opts: { tenant?: string } = {}): Promise<McpEventSubscriptionPublic[]> {
    await this.ensureTables()
    const tenant = opts.tenant !== undefined ? String(opts.tenant) : this.tenant()
    const res = await this.db
      .prepare(`SELECT * FROM mcp_event_subscriptions WHERE tenant = ? ORDER BY created_at DESC`)
      .bind(tenant)
      .all<Record<string, unknown>>()
    return (res.results || []).map((r) => this.subToPublic(this.rowToSub(r)))
  }

  async refreshSubscription(params: {
    subscriptionId: string
    ttlSeconds?: number
    newSecret?: string
    rotationWindowSec?: number
    tenant?: string
  }): Promise<McpEventSubscriptionPublic | null> {
    await this.ensureTables()
    const tenant = params.tenant !== undefined ? String(params.tenant) : this.tenant()
    const row = await this.db
      .prepare(`SELECT * FROM mcp_event_subscriptions WHERE id = ? AND tenant = ? LIMIT 1`)
      .bind(params.subscriptionId, tenant)
      .first<Record<string, unknown>>()
    if (!row) return null
    const sub = this.rowToSub(row)
    const now = Date.now()
    const ttl = clampSubscriptionTtl(params.ttlSeconds, now)
    let secret = sub.secret
    let prevSecret = sub.prev_secret
    let prevExpires = sub.prev_secret_expires_at
    if (params.newSecret) {
      if (!parseWhsecSecret(params.newSecret)) throw new Error('Invalid whsec_ secret.')
      prevSecret = sub.secret
      secret = params.newSecret
      prevExpires = new Date(now + Math.max(300, params.rotationWindowSec ?? 86400) * 1000).toISOString()
    }
    const nowIso = new Date(now).toISOString()
    await this.db
      .prepare(
        `UPDATE mcp_event_subscriptions
         SET secret = ?, prev_secret = ?, prev_secret_expires_at = ?, active = 1, expires_at = ?, refresh_before = ?, updated_at = ?
         WHERE id = ? AND tenant = ?`,
      )
      .bind(secret, prevSecret, prevExpires, ttl.expiresAt, ttl.refreshBefore, nowIso, sub.id, tenant)
      .run()
    return {
      ...this.subToPublic(sub),
      active: true,
      expiresAt: ttl.expiresAt,
      refreshBefore: ttl.refreshBefore,
    }
  }

  async deleteSubscription(subscriptionId: string, opts: { tenant?: string } = {}): Promise<boolean> {
    await this.ensureTables()
    const tenant = opts.tenant !== undefined ? String(opts.tenant) : this.tenant()
    const res = await this.db
      .prepare(`DELETE FROM mcp_event_subscriptions WHERE id = ? AND tenant = ?`)
      .bind(subscriptionId, tenant)
      .run()
    return Number(res.meta?.changes || 0) > 0
  }

  async enqueueDeliveriesForEvent(row: EventLogRow, opts: { nowIso?: string } = {}): Promise<number> {
    await this.ensureTables()
    const nowIso = opts.nowIso || new Date().toISOString()
    const subsRes = await this.db
      .prepare(`SELECT * FROM mcp_event_subscriptions WHERE tenant = ? AND active = 1 AND expires_at > ?`)
      .bind(row.tenant, nowIso)
      .all<Record<string, unknown>>()
    const event = this.toMcpEvent(row)
    const payloadJson = JSON.stringify(event)
    let queued = 0
    for (const r of subsRes.results || []) {
      const sub = this.rowToSub(r)
      if (!matchesEventFilter(row, sub.events, sub.filter)) continue
      const ins = await this.db
        .prepare(
          `INSERT OR IGNORE INTO mcp_event_deliveries
           (id, subscription_id, tenant, event_id, webhook_id, payload_json, status, attempts, terminal, next_retry_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?, 'pending', 0, 0, ?, ?)`,
        )
        .bind(randomId('del_'), sub.id, row.tenant, row.event_id, newDeliveryWebhookId('msg_'), payloadJson, nowIso, nowIso)
        .run()
      if (Number(ins.meta?.changes || 0) > 0) queued++
    }
    return queued
  }

  async processPendingDeliveries(opts: {
    fetcher?: typeof fetch
    nowMs?: number
    limit?: number
  } = {}): Promise<{ delivered: number; retried: number; stopped: number; expiredSubs: number }> {
    await this.ensureTables()
    const nowMs = opts.nowMs ?? Date.now()
    const nowIso = new Date(nowMs).toISOString()
    const expRes = await this.db
      .prepare(`UPDATE mcp_event_subscriptions SET active = 0, updated_at = ? WHERE active = 1 AND expires_at <= ?`)
      .bind(nowIso, nowIso)
      .run()
    const expiredSubs = Number(expRes.meta?.changes || 0)

    const limit = Math.max(1, Math.min(100, Number(opts.limit) || 25))
    const pendingRes = await this.db
      .prepare(
        `SELECT * FROM mcp_event_deliveries
         WHERE status = 'pending' AND terminal = 0 AND (next_retry_at IS NULL OR next_retry_at <= ?)
         ORDER BY created_at ASC LIMIT ?`,
      )
      .bind(nowIso, limit)
      .all<Record<string, unknown>>()

    let delivered = 0
    let retried = 0
    let stopped = 0

    for (const d of pendingRes.results || []) {
      const subRow = await this.db
        .prepare(`SELECT * FROM mcp_event_subscriptions WHERE id = ? AND tenant = ? LIMIT 1`)
        .bind(String(d.subscription_id), String(d.tenant ?? ''))
        .first<Record<string, unknown>>()
      if (!subRow || Number(subRow.active) === 0 || String(subRow.expires_at) <= nowIso) {
        await this.db
          .prepare(`UPDATE mcp_event_deliveries SET status = 'dropped', terminal = 1, error = 'subscription_inactive' WHERE id = ?`)
          .bind(String(d.id))
          .run()
        stopped++
        continue
      }
      const sub = this.rowToSub(subRow)
      const prevActive = sub.prev_secret && (!sub.prev_secret_expires_at || sub.prev_secret_expires_at > nowIso)
        ? sub.prev_secret
        : null
      const res = await deliverStandardWebhook({
        url: sub.url,
        secret: sub.secret,
        prevSecret: prevActive,
        subscriptionId: sub.id,
        event: parseJsonObject(d.payload_json),
        rawBodyOverride: String(d.payload_json),
        webhookId: String(d.webhook_id),
        timestampSec: Math.floor(nowMs / 1000),
        fetcher: opts.fetcher,
        skipDnsCheck: this.skipDnsCheck,
        allowHttp: this.allowHttp,
      })
      const attempts = (Number(d.attempts) || 0) + 1
      if (res.ok) {
        await this.db
          .prepare(`UPDATE mcp_event_deliveries SET status = 'delivered', status_code = ?, attempts = ?, error = NULL, delivered_at = ? WHERE id = ?`)
          .bind(res.status, attempts, nowIso, String(d.id))
          .run()
        delivered++
        continue
      }
      if (res.terminal) {
        await this.db
          .prepare(`UPDATE mcp_event_deliveries SET status = 'failed', status_code = ?, attempts = ?, terminal = 1, error = ? WHERE id = ?`)
          .bind(res.status, attempts, res.error, String(d.id))
          .run()
        if (res.status === 410) {
          await this.db
            .prepare(`UPDATE mcp_event_subscriptions SET active = 0, last_error = 'http_410_gone', updated_at = ? WHERE id = ?`)
            .bind(nowIso, sub.id)
            .run()
        } else {
          await this.db
            .prepare(`UPDATE mcp_event_subscriptions SET last_error = ?, updated_at = ? WHERE id = ?`)
            .bind(res.error, nowIso, sub.id)
            .run()
        }
        stopped++
        continue
      }
      const nextRetry = attempts < MAX_WEBHOOK_ATTEMPTS ? nextRetryAtIso(attempts, nowMs) : null
      if (nextRetry) {
        await this.db
          .prepare(`UPDATE mcp_event_deliveries SET status = 'pending', status_code = ?, attempts = ?, error = ?, next_retry_at = ? WHERE id = ?`)
          .bind(res.status, attempts, res.error, nextRetry, String(d.id))
          .run()
        retried++
      } else {
        await this.db
          .prepare(`UPDATE mcp_event_deliveries SET status = 'failed', status_code = ?, attempts = ?, terminal = 1, error = ? WHERE id = ?`)
          .bind(res.status, attempts, res.error || 'max_retries_exceeded', String(d.id))
          .run()
        await this.db
          .prepare(`UPDATE mcp_event_subscriptions SET last_error = ?, updated_at = ? WHERE id = ?`)
          .bind(res.error || 'max_retries_exceeded', nowIso, sub.id)
          .run()
        stopped++
      }
    }

    return { delivered, retried, stopped, expiredSubs }
  }
}
