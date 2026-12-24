/**
 * Shared TypeScript contracts for qr-gen (Set & Signal QR & Shortlink Studio).
 */

export interface Env {
  ASSETS: Fetcher;
  DB?: D1Database;
  /** Strictly read-only binding to Set & Signal Hub D1 (`setandsignal_db`). */
  HUB_DB?: D1Database;
  LINKS_KV?: KVNamespace;
  SETANDSIGNAL?: Fetcher;

  PLATFORM_ADMIN_TOKEN?: string;
  PLATFORM_ADMIN_TOKEN_STORE?: { get(): Promise<string> };
  ADMIN_TOKEN?: string;
  JWT_SECRET?: string;

  PUBLIC_ORIGIN?: string;
  HUB_ORIGIN?: string;
  OPERATOR_EMAILS?: string;
  ENVIRONMENT?: string;
  DEV_MODE?: string;
  DEV_AUTH_BYPASS?: string;
  FREE_PREVIEW_MODE?: string;
  APP_VERSION?: string;

  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  SQUARE_ACCESS_TOKEN?: string;
  SQUARE_LOCATION_ID?: string;
  SQUARE_WEBHOOK_SIGNATURE_KEY?: string;
  SQUARE_WEBHOOK_URL?: string;
  SQUARE_ENV?: string;
}

export type QrSourceKind = 'custom' | 'ss_event' | 'ss_reflink' | 'batch_station';
export type QrEntityType = 'event' | 'reflink' | 'talent' | 'campaign' | 'station' | 'custom';
export type ScanChannel = 'qr' | 'link';

export interface QrAccount {
  id: string;
  hub_sub: string | null;
  email: string;
  name: string;
  role: string;
  org_slug: string;
  last_login_at: string | null;
  created_at: string;
}

export interface QrLink {
  id: string;
  code: string;
  owner_id: string;
  org_slug: string;
  title: string;
  destination_url: string;
  source_kind: string;
  source_id: string | null;
  entity_type: string;
  entity_id: string | null;
  event_id: string | null;
  event_name: string | null;
  promoter: string | null;
  surface: string | null;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  utm_content: string | null;
  tags_json: string;
  qr_style_json: string;
  batch_id: string | null;
  active: number;
  expires_at: string | null;
  scans_total: number;
  human_scans: number;
  bot_previews: number;
  qr_scans: number;
  link_clicks: number;
  first_scan_at: string | null;
  last_scan_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface CachedLink {
  id: string;
  code: string;
  destination_url: string;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  utm_content: string | null;
  active: number;
  expires_at: string | null;
}

export interface QrScanEvent {
  id: string;
  link_id: string;
  code: string;
  scanned_at: string;
  day_key: string;
  channel: string;
  is_bot: number;
  bot_name: string | null;
  visitor_hash: string;
  device_type: string;
  os: string;
  browser: string;
  country: string;
  region: string;
  city: string;
  referrer_host: string;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
}

export interface SessionUser {
  id: string;
  hubSub?: string;
  email: string;
  name: string;
  role: string;
  hubRole?: string;
  orgSlug: string;
  isOperator: boolean;
  isOrgAdmin?: boolean;
  via: 'cookie' | 'bearer';
}

export interface HubEvent {
  id: string;
  code: string;
  name: string;
  date: string;
  time: string;
  venue: string;
  series: string;
  live: boolean;
  draft: boolean;
  archived: boolean;
  over: boolean;
  suggestedUrl: string;
}

export interface HubReflink {
  code: string;
  event: string;
  eventName: string;
  eventDate: string;
  venue: string;
  src: string;
  surface: string;
  promoter: string;
  note: string;
  created: string;
  destinationUrl: string;
  syncedLinkId: string | null;
  syncedCode: string | null;
}

export interface LinkDto extends QrLink {
  shortUrl: string;
  qrUrl: string;
  tags: string[];
  qrStyle: Record<string, unknown>;
}
