/**
 * Strictly read-only Set & Signal Hub data integration (`HUB_DB` SELECT queries
 * and `SETANDSIGNAL` public events API).
 */
import type { Env, HubEvent, HubReflink } from './types.ts';
import { DEFAULT_HUB_ORIGIN, nonEmpty, slugifyPart } from './security.ts';

function computeEventSuggestedUrl(raw: Record<string, unknown>, hubOrigin: string): string {
  const ticketUrl = nonEmpty(typeof raw.ticketUrl === 'string' ? raw.ticketUrl : null);
  if (ticketUrl && /^https?:\/\//i.test(ticketUrl)) return ticketUrl;

  const externalUrl = nonEmpty(typeof raw.externalUrl === 'string' ? raw.externalUrl : null);
  if (externalUrl && /^https?:\/\//i.test(externalUrl)) return externalUrl;

  const series = typeof raw.series === 'string' ? raw.series.trim() : '';
  const date = typeof raw.date === 'string' ? raw.date.trim() : '';
  const id = String(raw.id ?? '').trim();

  if (series && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
    const seriesSlug = slugifyPart(series, 'event', 64);
    return `${hubOrigin}/${seriesSlug}/${date}`;
  }
  if (id) {
    return `${hubOrigin}/?event=${encodeURIComponent(id)}`;
  }
  return hubOrigin;
}

function normalizeEventList(rawValue: unknown): Record<string, unknown>[] {
  if (Array.isArray(rawValue)) {
    return rawValue.filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === 'object');
  }
  if (rawValue && typeof rawValue === 'object') {
    const obj = rawValue as Record<string, unknown>;
    if (Array.isArray(obj.events)) {
      return obj.events.filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === 'object');
    }
    return Object.values(obj).filter(
      (x): x is Record<string, unknown> => Boolean(x) && typeof x === 'object',
    );
  }
  return [];
}

function mapRawEvent(raw: Record<string, unknown>, hubOrigin: string): HubEvent {
  const id = String(raw.id ?? '').trim();
  const code = String(raw.code ?? '').trim();
  const name = String(raw.name ?? raw.title ?? id).trim();
  const date = String(raw.date ?? '').trim();
  const time = String(raw.time ?? '').trim();
  const venue = String(raw.venue ?? '').trim();
  const series = String(raw.series ?? '').trim();
  const live = Boolean(raw.live);
  const draft = Boolean(raw.draft);
  const archived = Boolean(raw.archived);
  const over = Boolean(raw.over);
  return {
    id,
    code,
    name,
    date,
    time,
    venue,
    series,
    live,
    draft,
    archived,
    over,
    suggestedUrl: computeEventSuggestedUrl(raw, hubOrigin),
  };
}

function sortEvents(events: HubEvent[]): HubEvent[] {
  const today = new Date().toISOString().slice(0, 10);
  return [...events].sort((a, b) => {
    const aUpcoming = a.date >= today && !a.over;
    const bUpcoming = b.date >= today && !b.over;
    if (aUpcoming !== bUpcoming) return aUpcoming ? -1 : 1;
    if (aUpcoming) {
      return a.date.localeCompare(b.date);
    }
    return b.date.localeCompare(a.date);
  });
}

export async function fetchHubEvents(
  env: Env,
  opts: { isOperator: boolean; q?: string; includeArchived?: boolean },
): Promise<{ events: HubEvent[]; source: 'hub_db' | 'public_api' }> {
  const hubOrigin = (nonEmpty(env.HUB_ORIGIN) ?? DEFAULT_HUB_ORIGIN).replace(/\/+$/, '');
  const queryText = (opts.q || '').trim().toLowerCase();
  let mapped: HubEvent[] = [];
  let source: 'hub_db' | 'public_api' = 'public_api';

  // Prefer full Hub event catalog for operators via read-only SELECT on HUB_DB
  if (opts.isOperator && env.HUB_DB) {
    try {
      const row = await env.HUB_DB
        .prepare("SELECT value FROM state_kv WHERE key = 'ss_events' LIMIT 1")
        .first<{ value: string }>();
      if (row?.value) {
        const parsed = JSON.parse(row.value) as unknown;
        mapped = normalizeEventList(parsed).map((r) => mapRawEvent(r, hubOrigin));
        source = 'hub_db';
      }
    } catch {
      mapped = [];
    }
  }

  // Fallback to Set & Signal public events API (via Service Binding when available)
  if (!mapped.length) {
    const fetcher =
      env.SETANDSIGNAL && typeof env.SETANDSIGNAL.fetch === 'function'
        ? env.SETANDSIGNAL
        : { fetch: (i: RequestInfo | URL, init?: RequestInit) => fetch(i, init) };
    const res = await fetcher.fetch(`${hubOrigin}/api/v1/public/events`, {
      headers: { accept: 'application/json' },
    });
    if (res.ok) {
      const body = (await res.json().catch(() => ({}))) as { events?: unknown };
      mapped = normalizeEventList(body.events).map((r) => mapRawEvent(r, hubOrigin));
      source = 'public_api';
    }
  }

  const filtered = mapped.filter((e) => {
    if (!e.id) return false;
    if (!opts.includeArchived && e.archived) return false;
    if (!queryText) return true;
    const hay = `${e.name} ${e.venue} ${e.code} ${e.series} ${e.date} ${e.id}`.toLowerCase();
    return hay.includes(queryText);
  });

  return { events: sortEvents(filtered), source };
}

export async function fetchHubReflinks(
  env: Env,
  opts: { q?: string; eventId?: string },
): Promise<HubReflink[]> {
  if (!env.HUB_DB) {
    return [];
  }
  const hubOrigin = (nonEmpty(env.HUB_ORIGIN) ?? DEFAULT_HUB_ORIGIN).replace(/\/+$/, '');
  const queryText = (opts.q || '').trim().toLowerCase();
  const eventFilter = (opts.eventId || '').trim();

  const kvRes = await env.HUB_DB
    .prepare("SELECT key, value FROM state_kv WHERE key IN ('ss_reflinks', 'ss_events')")
    .all<{ key: string; value: string }>();

  let rawReflinks: Record<string, Record<string, unknown>> = {};
  const eventsById = new Map<string, { name: string; date: string; venue: string }>();

  for (const row of kvRes.results ?? []) {
    if (row.key === 'ss_reflinks' && row.value) {
      try {
        const parsed = JSON.parse(row.value) as unknown;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          rawReflinks = parsed as Record<string, Record<string, unknown>>;
        }
      } catch {
        rawReflinks = {};
      }
    } else if (row.key === 'ss_events' && row.value) {
      try {
        const parsed = JSON.parse(row.value) as unknown;
        for (const ev of normalizeEventList(parsed)) {
          const id = String(ev.id ?? '').trim();
          if (id) {
            eventsById.set(id, {
              name: String(ev.name ?? ev.title ?? id).trim(),
              date: String(ev.date ?? '').trim(),
              venue: String(ev.venue ?? '').trim(),
            });
          }
        }
      } catch {
        /* ignore malformed ss_events */
      }
    }
  }

  // Join against already-synced qr_links rows
  const syncedBySource = new Map<string, { id: string; code: string }>();
  if (env.DB) {
    try {
      const synced = await env.DB
        .prepare(
          "SELECT id, code, source_id FROM qr_links WHERE source_kind = 'ss_reflink' AND source_id IS NOT NULL",
        )
        .all<{ id: string; code: string; source_id: string }>();
      for (const r of synced.results ?? []) {
        syncedBySource.set(r.source_id, { id: r.id, code: r.code });
      }
    } catch {
      /* ignore if DB table unavailable */
    }
  }

  const out: HubReflink[] = [];
  for (const [code, val] of Object.entries(rawReflinks)) {
    if (!val || typeof val !== 'object') continue;
    const event = String(val.event ?? '').trim();
    if (eventFilter && event !== eventFilter) continue;

    const meta = eventsById.get(event);
    const eventName = meta?.name || event;
    const eventDate = meta?.date || '';
    const venue = meta?.venue || '';
    const src = String(val.src ?? '').trim();
    const surface = String(val.surface ?? '').trim();
    const promoter = String(val.promoter ?? '').trim();
    const note = String(val.note ?? '').trim();
    const created = String(val.created ?? '').trim();

    if (queryText) {
      const hay = `${code} ${event} ${eventName} ${venue} ${src} ${surface} ${promoter} ${note}`.toLowerCase();
      if (!hay.includes(queryText)) continue;
    }

    const synced = syncedBySource.get(code);
    out.push({
      code,
      event,
      eventName,
      eventDate,
      venue,
      src,
      surface,
      promoter,
      note,
      created,
      destinationUrl: `${hubOrigin}/r/${encodeURIComponent(code)}`,
      syncedLinkId: synced?.id ?? null,
      syncedCode: synced?.code ?? null,
    });
  }

  out.sort((a, b) => b.created.localeCompare(a.created));
  return out;
}
