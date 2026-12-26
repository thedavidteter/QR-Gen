/**
 * types.ts — Shared MCP Event Log, Action Metadata, and SEP-3415 types (MIT).
 * Zero dependencies; pure ES2022 + Web APIs (Cloudflare Workers & Node 22+).
 */

export type EventSeverity = 'critical' | 'error' | 'warn' | 'info'

export type EventActionState = 'open' | 'acked' | 'resolved' | 'auto_handled' | 'info'

export type ActionQueueUrgency = 'critical' | 'high' | 'normal' | 'low'

/**
 * Normalized action metadata attached to events, alerts, digests, and action_queue items.
 * `suggested_next_tool` MUST come from a static server-side allowlist — never from untrusted
 * webhook, email, SMS, or external text payloads.
 */
export interface ActionMetadata {
  deep_link: string
  approval_id: string | null
  required_fields_missing: string[]
  deadline_iso: string | null
  suggested_next_tool: string | null
  safe_to_auto_run: boolean
  dedupe_key: string
}

export interface EventLogInput {
  event_id: string
  type: string
  entity_type: string
  entity_id?: string
  severity?: EventSeverity
  action_state?: EventActionState
  summary: string
  dedupe_key?: string
  action?: Partial<ActionMetadata>
  data?: Record<string, unknown>
  source?: string
  created_at?: string
}

export interface EventLogRow {
  seq: number
  id: string
  event_id: string
  tenant: string
  type: string
  entity_type: string
  entity_id: string
  severity: EventSeverity
  action_state: EventActionState
  summary: string
  dedupe_key: string
  action: ActionMetadata
  data: Record<string, unknown>
  source: string
  created_at: string
}

/**
 * Wire event shape shared by Layer 1 (`list_events_since`) and Layer 2 (SEP-3415 `events/poll`
 * and webhook deliveries).
 */
export interface McpEvent {
  eventId: string
  name: string
  timestamp: string
  data: Record<string, unknown>
  cursor: string
  entity_type: string
  entity_id: string
  severity: EventSeverity
  action_state: EventActionState
  summary: string
  action: ActionMetadata
}

export interface PollEventsParams {
  cursor?: string | null
  types?: readonly string[]
  severity?: EventSeverity | '' | null
  entity_type?: string | null
  limit?: number
}

export interface PollEventsResult {
  events: McpEvent[]
  next_cursor: string
  has_more: boolean
  truncated: boolean
}

export interface ActionQueueItem {
  id: string
  urgency: ActionQueueUrgency
  category: string
  title: string
  summary: string
  entity_type: string
  entity_id: string
  source: string
  created_at: string
  action: ActionMetadata
}

export interface ActionQueueCounts {
  critical: number
  high: number
  normal: number
  low: number
  total: number
}

export interface ActionQueueResult {
  generated_at: string
  counts: ActionQueueCounts
  items: ActionQueueItem[]
}

export interface EventTypeDescriptor {
  name: string
  description: string
  inputSchema: Record<string, unknown>
  payloadSchema: Record<string, unknown>
}

export interface Sep3415Modes {
  poll: boolean
  stream: boolean
  webhook: boolean
}

export interface McpEventSubscription {
  id: string
  tenant: string
  url: string
  secret: string
  prev_secret: string | null
  prev_secret_expires_at: string | null
  events: string[]
  filter: Record<string, unknown>
  active: boolean
  verified_at: string | null
  expires_at: string
  refresh_before: string
  created_at: string
  updated_at: string
  last_error: string | null
}

export interface McpEventSubscriptionPublic {
  subscriptionId: string
  url: string
  events: string[]
  filter: Record<string, unknown>
  active: boolean
  verifiedAt: string | null
  expiresAt: string
  refreshBefore: string
  createdAt: string
  lastError: string | null
}
