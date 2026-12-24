-- qr-gen initial schema (Cloudflare D1 / SQLite)
-- Set & Signal QR & Shortlink Studio

CREATE TABLE IF NOT EXISTS qr_accounts (
  id TEXT PRIMARY KEY,
  hub_sub TEXT UNIQUE,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT 'member',
  org_slug TEXT NOT NULL DEFAULT 'default',
  last_login_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS qr_links (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  owner_id TEXT NOT NULL,
  org_slug TEXT NOT NULL DEFAULT 'default',
  title TEXT NOT NULL,
  destination_url TEXT NOT NULL,
  source_kind TEXT NOT NULL DEFAULT 'custom',
  source_id TEXT,
  entity_type TEXT NOT NULL DEFAULT 'custom',
  entity_id TEXT,
  event_id TEXT,
  event_name TEXT,
  promoter TEXT,
  surface TEXT,
  utm_source TEXT,
  utm_medium TEXT,
  utm_campaign TEXT,
  utm_content TEXT,
  tags_json TEXT NOT NULL DEFAULT '[]',
  qr_style_json TEXT NOT NULL DEFAULT '{}',
  batch_id TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  expires_at TEXT,
  scans_total INTEGER NOT NULL DEFAULT 0,
  human_scans INTEGER NOT NULL DEFAULT 0,
  bot_previews INTEGER NOT NULL DEFAULT 0,
  qr_scans INTEGER NOT NULL DEFAULT 0,
  link_clicks INTEGER NOT NULL DEFAULT 0,
  first_scan_at TEXT,
  last_scan_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_qr_links_owner_created ON qr_links(owner_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_qr_links_source ON qr_links(source_kind, source_id);
CREATE INDEX IF NOT EXISTS idx_qr_links_event ON qr_links(event_id);
CREATE INDEX IF NOT EXISTS idx_qr_links_batch ON qr_links(batch_id);
CREATE INDEX IF NOT EXISTS idx_qr_links_entity ON qr_links(entity_type, entity_id);

CREATE TABLE IF NOT EXISTS qr_scan_events (
  id TEXT PRIMARY KEY,
  link_id TEXT NOT NULL,
  code TEXT NOT NULL,
  scanned_at TEXT NOT NULL,
  day_key TEXT NOT NULL,
  channel TEXT NOT NULL,
  is_bot INTEGER NOT NULL DEFAULT 0,
  bot_name TEXT,
  visitor_hash TEXT NOT NULL,
  device_type TEXT NOT NULL DEFAULT 'unknown',
  os TEXT NOT NULL DEFAULT 'Other',
  browser TEXT NOT NULL DEFAULT 'Other',
  country TEXT NOT NULL DEFAULT '',
  region TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  referrer_host TEXT NOT NULL DEFAULT '',
  utm_source TEXT,
  utm_medium TEXT,
  utm_campaign TEXT,
  FOREIGN KEY (link_id) REFERENCES qr_links(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_qr_scan_events_link_day ON qr_scan_events(link_id, day_key DESC);
CREATE INDEX IF NOT EXISTS idx_qr_scan_events_day ON qr_scan_events(day_key DESC);
CREATE INDEX IF NOT EXISTS idx_qr_scan_events_unique ON qr_scan_events(link_id, day_key, visitor_hash);

CREATE TABLE IF NOT EXISTS qr_daily_stats (
  link_id TEXT NOT NULL,
  day_key TEXT NOT NULL,
  total_hits INTEGER NOT NULL DEFAULT 0,
  human_hits INTEGER NOT NULL DEFAULT 0,
  bot_hits INTEGER NOT NULL DEFAULT 0,
  qr_hits INTEGER NOT NULL DEFAULT 0,
  link_hits INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (link_id, day_key),
  FOREIGN KEY (link_id) REFERENCES qr_links(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_qr_daily_stats_day ON qr_daily_stats(day_key DESC);
