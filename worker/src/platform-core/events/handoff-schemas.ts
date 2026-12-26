/**
 * handoff-schemas.ts — Canonical cross-app handoff event schemas (MIT).
 *
 * Defines the additive, versioned wire contract for events flowing across the
 * Set & Signal ecosystem flywheel:
 *
 *   Photobooth (Together, Please)
 *     → OpenStudio (templates, overlays, posters)
 *     → Clips (highlight reels, 9:16 cuts)
 *     → Social Engine (scheduled publishing, double opt-in newsletter)
 *     → OpenTix / CRM / Partners / Bench Ops (ticket conversion, retention, attribution)
 *
 * Zero dependencies; pure ES2022. Compatible with D1EventLogStore and SEP-3415.
 */

import type { ActionMetadata, EventLogInput, EventSeverity, EventTypeDescriptor } from './types.ts'

export const HANDOFF_SCHEMA_VERSION = '1.0.0'

export type EcosystemAppId =
  | 'photobooth'
  | 'studio'
  | 'clips'
  | 'social-engine'
  | 'ticketing'
  | 'crm'
  | 'comms-engine'
  | 'qr-gen'
  | 'partners'
  | 'darkroom'
  | 'song-appeal'
  | 'run-of-show'
  | 'dmx-god'
  | 'ss-toolbox'
  | 'box-office'
  | 'logistics'
  | 'bench-ops'
  | 'setandsignal'

export const HANDOFF_EVENT_TYPES = [
  'photobooth.session.captured',
  'photobooth.guest.opted_in',
  'studio.asset.rendered',
  'studio.template.exported',
  'clips.highlight.rendered',
  'social.post.published',
  'social.subscriber.confirmed',
  'opentix.order.completed',
  'opentix.checkin.scanned',
  'crm.contact.upserted',
  'qr.scan.attributed',
  'partner.referral.converted',
] as const

export type HandoffEventName = (typeof HANDOFF_EVENT_TYPES)[number]

/**
 * Directed flywheel edges documenting how each surface hands off artifacts and
 * attribution to downstream apps without coupling databases or creating lock-in.
 */
export interface HandoffFlywheelEdge {
  from: EcosystemAppId
  to: EcosystemAppId
  event: HandoffEventName
  artifact: string
  attributionCarryForward: readonly string[]
}

export const HANDOFF_FLYWHEEL_EDGES: readonly HandoffFlywheelEdge[] = Object.freeze([
  {
    from: 'photobooth',
    to: 'studio',
    event: 'photobooth.session.captured',
    artifact: 'Captured frame / strip media URL & session metadata',
    attributionCarryForward: ['org_slug', 'event_id', 'session_id'],
  },
  {
    from: 'photobooth',
    to: 'clips',
    event: 'photobooth.session.captured',
    artifact: 'Boomerang / 360 / video capture URL for recap reel assembly',
    attributionCarryForward: ['org_slug', 'event_id', 'session_id'],
  },
  {
    from: 'photobooth',
    to: 'crm',
    event: 'photobooth.guest.opted_in',
    artifact: 'Explicitly consented email/SMS contact with source event tag',
    attributionCarryForward: ['org_slug', 'event_id', 'consent_source'],
  },
  {
    from: 'studio',
    to: 'photobooth',
    event: 'studio.template.exported',
    artifact: '2x6 strip or 4x6 frame blueprint & overlay asset URL',
    attributionCarryForward: ['org_slug', 'template_id', 'format'],
  },
  {
    from: 'studio',
    to: 'social-engine',
    event: 'studio.asset.rendered',
    artifact: 'Print/social PNG/SVG asset URL & approval reference',
    attributionCarryForward: ['org_slug', 'event_id', 'asset_id', 'template_id'],
  },
  {
    from: 'clips',
    to: 'social-engine',
    event: 'clips.highlight.rendered',
    artifact: '9:16 vertical clip URL, caption preset, and duration metadata',
    attributionCarryForward: ['org_slug', 'event_id', 'clip_id', 'preset'],
  },
  {
    from: 'social-engine',
    to: 'ticketing',
    event: 'social.post.published',
    artifact: 'Published permalink & UTM campaign tag for ticket attribution',
    attributionCarryForward: ['org_slug', 'event_id', 'post_id', 'utm_campaign'],
  },
  {
    from: 'social-engine',
    to: 'crm',
    event: 'social.subscriber.confirmed',
    artifact: 'Double opt-in confirmed subscriber with origin source',
    attributionCarryForward: ['org_slug', 'source', 'utm_campaign'],
  },
  {
    from: 'qr-gen',
    to: 'ticketing',
    event: 'qr.scan.attributed',
    artifact: 'Tracked QR scan attribution payload carrying event/surface tag',
    attributionCarryForward: ['org_slug', 'event_id', 'qr_id', 'utm_campaign'],
  },
  {
    from: 'ticketing',
    to: 'crm',
    event: 'opentix.order.completed',
    artifact: 'Completed order, ticket count, buyer hash, and channel attribution',
    attributionCarryForward: ['org_slug', 'event_id', 'order_id', 'utm_source', 'utm_campaign', 'partner_code'],
  },
  {
    from: 'ticketing',
    to: 'partners',
    event: 'partner.referral.converted',
    artifact: 'Attributed referral order revenue & commission basis',
    attributionCarryForward: ['org_slug', 'event_id', 'order_id', 'partner_code'],
  },
  {
    from: 'ticketing',
    to: 'bench-ops',
    event: 'opentix.order.completed',
    artifact: 'Realized ticket revenue & fill-velocity signal for operator P&L',
    attributionCarryForward: ['org_slug', 'event_id', 'order_id', 'channel'],
  },
  {
    from: 'crm',
    to: 'comms-engine',
    event: 'crm.contact.upserted',
    artifact: 'Normalized opted-in contact record for lifecycle follow-ups',
    attributionCarryForward: ['org_slug', 'contact_id', 'source_app'],
  },
])

/**
 * Static allowlist of `suggested_next_tool` names for cross-app handoffs.
 * Never accept arbitrary tool names from untrusted webhook or guest payloads.
 */
export const HANDOFF_SUGGESTED_TOOLS = Object.freeze([
  'list_events_since',
  'action_queue',
  'build_poster',
  'render_clip',
  'send_post',
  'send_newsletter',
  'fleet_summary',
] as const)

export type HandoffSuggestedTool = (typeof HANDOFF_SUGGESTED_TOOLS)[number]

export interface HandoffFieldRule {
  type: 'string' | 'number' | 'boolean' | 'array' | 'object'
  required?: boolean
  enum?: readonly string[]
  minLength?: number
  min?: number
  max?: number
  description: string
}

export interface HandoffEventDescriptor extends EventTypeDescriptor {
  name: HandoffEventName
  schemaVersion: string
  entityType: string
  sourceApp: EcosystemAppId
  targetApps: readonly EcosystemAppId[]
  defaultSeverity: EventSeverity
  suggestedNextTool: HandoffSuggestedTool | null
  safeToAutoRun: boolean
  fields: Readonly<Record<string, HandoffFieldRule>>
}

function toJsonSchema(fields: Readonly<Record<string, HandoffFieldRule>>): Record<string, unknown> {
  const properties: Record<string, unknown> = {}
  const required: string[] = []
  for (const [key, rule] of Object.entries(fields)) {
    const prop: Record<string, unknown> = { type: rule.type, description: rule.description }
    if (rule.enum) prop.enum = [...rule.enum]
    if (rule.minLength !== undefined) prop.minLength = rule.minLength
    if (rule.min !== undefined) prop.minimum = rule.min
    if (rule.max !== undefined) prop.maximum = rule.max
    properties[key] = prop
    if (rule.required) required.push(key)
  }
  return {
    type: 'object',
    properties,
    required,
    additionalProperties: true,
  }
}

function defineDescriptor(
  spec: Omit<HandoffEventDescriptor, 'schemaVersion' | 'inputSchema' | 'payloadSchema'>,
): HandoffEventDescriptor {
  const schema = toJsonSchema(spec.fields)
  return Object.freeze({
    ...spec,
    schemaVersion: HANDOFF_SCHEMA_VERSION,
    inputSchema: schema,
    payloadSchema: schema,
  })
}

const COMMON_FIELDS: Readonly<Record<string, HandoffFieldRule>> = {
  org_slug: { type: 'string', required: true, minLength: 1, description: 'Tenant/org slug (e.g. "setandsignal").' },
  event_id: { type: 'string', required: false, description: 'Optional event/night identifier carried across apps.' },
  utm_source: { type: 'string', required: false, description: 'First-touch or campaign UTM source.' },
  utm_medium: { type: 'string', required: false, description: 'Campaign UTM medium.' },
  utm_campaign: { type: 'string', required: false, description: 'Campaign UTM identifier.' },
}

export const HANDOFF_EVENT_DESCRIPTORS: Readonly<Record<HandoffEventName, HandoffEventDescriptor>> = Object.freeze({
  'photobooth.session.captured': defineDescriptor({
    name: 'photobooth.session.captured',
    description: 'Emitted when Together, Please completes a photo, strip, boomerang, or 360 capture session.',
    entityType: 'photobooth_session',
    sourceApp: 'photobooth',
    targetApps: ['studio', 'clips', 'social-engine', 'crm'],
    defaultSeverity: 'info',
    suggestedNextTool: 'render_clip',
    safeToAutoRun: false,
    fields: {
      ...COMMON_FIELDS,
      session_id: { type: 'string', required: true, minLength: 1, description: 'Photobooth session ID.' },
      capture_mode: {
        type: 'string',
        required: true,
        enum: ['photo', 'strip', 'boomerang', 'video', '360', 'roam', 'mosaic'],
        description: 'Capture mode used at the booth.',
      },
      media_url: { type: 'string', required: true, minLength: 1, description: 'HTTPS or signed R2 URL to the primary capture.' },
      template_id: { type: 'string', required: false, description: 'OpenStudio template ID used to frame the capture.' },
      gallery_url: { type: 'string', required: false, description: 'Public or access-gated event gallery URL.' },
      opt_in_count: { type: 'number', required: false, min: 0, description: 'Number of consented guest opt-ins in this session.' },
    },
  }),

  'photobooth.guest.opted_in': defineDescriptor({
    name: 'photobooth.guest.opted_in',
    description: 'Emitted when a booth guest explicitly consents to email or SMS follow-up.',
    entityType: 'guest_contact',
    sourceApp: 'photobooth',
    targetApps: ['social-engine', 'crm', 'comms-engine'],
    defaultSeverity: 'info',
    suggestedNextTool: null,
    safeToAutoRun: false,
    fields: {
      ...COMMON_FIELDS,
      session_id: { type: 'string', required: true, minLength: 1, description: 'Source photobooth session ID.' },
      channel: {
        type: 'string',
        required: true,
        enum: ['email', 'sms', 'both'],
        description: 'Consented delivery channel(s).',
      },
      consent_source: { type: 'string', required: true, minLength: 1, description: 'Explicit opt-in surface (e.g. "kiosk_share", "roam_qr").' },
      contact_hash: { type: 'string', required: true, minLength: 8, description: 'SHA-256 hash of normalized email/phone for privacy-safe dedupe.' },
      consented_at: { type: 'string', required: true, minLength: 1, description: 'ISO-8601 timestamp of guest consent.' },
    },
  }),

  'studio.asset.rendered': defineDescriptor({
    name: 'studio.asset.rendered',
    description: 'Emitted when OpenStudio renders a poster, social card, or event graphic.',
    entityType: 'studio_asset',
    sourceApp: 'studio',
    targetApps: ['social-engine', 'ticketing', 'photobooth'],
    defaultSeverity: 'info',
    suggestedNextTool: 'send_post',
    safeToAutoRun: false,
    fields: {
      ...COMMON_FIELDS,
      asset_id: { type: 'string', required: true, minLength: 1, description: 'Unique rendered asset ID.' },
      asset_url: { type: 'string', required: true, minLength: 1, description: 'HTTPS URL to the rendered PNG/SVG asset.' },
      format: {
        type: 'string',
        required: true,
        enum: ['square', 'portrait', 'story', 'landscape', 'print', 'strip_2x6', 'frame_4x6', 'svg'],
        description: 'Rendered canvas format.',
      },
      template_id: { type: 'string', required: false, description: 'Reusable OpenStudio template ID.' },
      approved: { type: 'boolean', required: false, description: 'Whether the asset cleared approval before downstream publishing.' },
    },
  }),

  'studio.template.exported': defineDescriptor({
    name: 'studio.template.exported',
    description: 'Emitted when OpenStudio exports a reusable 2x6 strip or 4x6 frame package for Together, Please.',
    entityType: 'studio_template',
    sourceApp: 'studio',
    targetApps: ['photobooth'],
    defaultSeverity: 'info',
    suggestedNextTool: null,
    safeToAutoRun: true,
    fields: {
      ...COMMON_FIELDS,
      template_id: { type: 'string', required: true, minLength: 1, description: 'OpenStudio template ID.' },
      format: {
        type: 'string',
        required: true,
        enum: ['strip_2x6', 'frame_4x6', 'square_overlay', 'mosaic_mask'],
        description: 'Photobooth export format.',
      },
      overlay_url: { type: 'string', required: true, minLength: 1, description: 'Transparent PNG/SVG overlay URL.' },
      schema_version: { type: 'string', required: true, minLength: 1, description: 'Template export contract version.' },
      slot_count: { type: 'number', required: true, min: 1, max: 12, description: 'Number of photo slots inside the layout.' },
    },
  }),

  'clips.highlight.rendered': defineDescriptor({
    name: 'clips.highlight.rendered',
    description: 'Emitted when Clips completes a vertical highlight or recap reel render.',
    entityType: 'clip',
    sourceApp: 'clips',
    targetApps: ['social-engine', 'ticketing', 'studio'],
    defaultSeverity: 'info',
    suggestedNextTool: 'send_post',
    safeToAutoRun: false,
    fields: {
      ...COMMON_FIELDS,
      clip_id: { type: 'string', required: true, minLength: 1, description: 'Rendered clip identifier.' },
      video_url: { type: 'string', required: true, minLength: 1, description: 'HTTPS URL to the rendered MP4 clip.' },
      duration_sec: { type: 'number', required: true, min: 1, max: 600, description: 'Clip duration in seconds.' },
      aspect_ratio: {
        type: 'string',
        required: true,
        enum: ['9:16', '1:1', '4:5', '16:9'],
        description: 'Output aspect ratio.',
      },
      preset: {
        type: 'string',
        required: false,
        enum: ['comedy-club', 'music-stage', 'clean-natural'],
        description: 'Highlight visual/audio preset applied during render.',
      },
      source_session_id: { type: 'string', required: false, description: 'Optional originating photobooth or capture session ID.' },
    },
  }),

  'social.post.published': defineDescriptor({
    name: 'social.post.published',
    description: 'Emitted when Social Engine publishes a post, Reel, Story, or carousel to an external channel.',
    entityType: 'social_post',
    sourceApp: 'social-engine',
    targetApps: ['ticketing', 'bench-ops', 'setandsignal'],
    defaultSeverity: 'info',
    suggestedNextTool: null,
    safeToAutoRun: false,
    fields: {
      ...COMMON_FIELDS,
      post_id: { type: 'string', required: true, minLength: 1, description: 'Internal social post row ID.' },
      channel: {
        type: 'string',
        required: true,
        enum: ['ig', 'fb', 'yt', 'tiktok', 'email', 'sms'],
        description: 'External destination channel.',
      },
      permalink: { type: 'string', required: false, description: 'Live external URL returned by the platform.' },
      post_type: {
        type: 'string',
        required: false,
        enum: ['feed', 'reel', 'story', 'carousel', 'video', 'link'],
        description: 'Published post format.',
      },
      published_at: { type: 'string', required: true, minLength: 1, description: 'ISO-8601 publish timestamp.' },
      evergreen: { type: 'boolean', required: false, description: 'Whether the post is eligible for evergreen recycling.' },
    },
  }),

  'social.subscriber.confirmed': defineDescriptor({
    name: 'social.subscriber.confirmed',
    description: 'Emitted after a subscriber completes double opt-in confirmation.',
    entityType: 'subscriber',
    sourceApp: 'social-engine',
    targetApps: ['crm', 'ticketing', 'comms-engine'],
    defaultSeverity: 'info',
    suggestedNextTool: null,
    safeToAutoRun: false,
    fields: {
      ...COMMON_FIELDS,
      subscriber_id: { type: 'string', required: true, minLength: 1, description: 'Subscriber ID.' },
      channel: {
        type: 'string',
        required: true,
        enum: ['email', 'sms'],
        description: 'Confirmed messaging channel.',
      },
      contact_hash: { type: 'string', required: true, minLength: 8, description: 'SHA-256 hash of normalized contact identifier.' },
      source: { type: 'string', required: true, minLength: 1, description: 'Capture source (e.g. "photobooth", "qr_poster", "newsletter").' },
      confirmed_at: { type: 'string', required: true, minLength: 1, description: 'ISO-8601 confirmation timestamp.' },
    },
  }),

  'opentix.order.completed': defineDescriptor({
    name: 'opentix.order.completed',
    description: 'Emitted when OpenTix settles a paid or comp ticket order.',
    entityType: 'ticket_order',
    sourceApp: 'ticketing',
    targetApps: ['crm', 'social-engine', 'partners', 'bench-ops', 'setandsignal'],
    defaultSeverity: 'info',
    suggestedNextTool: 'fleet_summary',
    safeToAutoRun: false,
    fields: {
      ...COMMON_FIELDS,
      order_id: { type: 'string', required: true, minLength: 1, description: 'OpenTix order ID.' },
      ticket_count: { type: 'number', required: true, min: 1, description: 'Number of tickets in the order.' },
      total_cents: { type: 'number', required: true, min: 0, description: 'Total settled order value in USD cents.' },
      currency: { type: 'string', required: false, description: 'ISO 4217 currency code (default "USD").' },
      channel: {
        type: 'string',
        required: false,
        enum: ['direct', 'email', 'sms', 'social', 'qr', 'partner', 'box_office', 'paid_ad'],
        description: 'Attributed purchase channel.',
      },
      partner_code: { type: 'string', required: false, description: 'Optional affiliate/promoter referral code.' },
      buyer_hash: { type: 'string', required: false, description: 'Privacy-safe SHA-256 buyer key for repeat-buyer tracking.' },
      hours_before_event: { type: 'number', required: false, min: 0, description: 'Lead time before doors for sell-out velocity calculation.' },
    },
  }),

  'opentix.checkin.scanned': defineDescriptor({
    name: 'opentix.checkin.scanned',
    description: 'Emitted when a ticket QR is validated at the door.',
    entityType: 'ticket_checkin',
    sourceApp: 'ticketing',
    targetApps: ['crm', 'photobooth', 'ss-toolbox', 'bench-ops'],
    defaultSeverity: 'info',
    suggestedNextTool: null,
    safeToAutoRun: true,
    fields: {
      ...COMMON_FIELDS,
      ticket_id: { type: 'string', required: true, minLength: 1, description: 'Scanned ticket ID.' },
      order_id: { type: 'string', required: true, minLength: 1, description: 'Parent order ID.' },
      scanned_at: { type: 'string', required: true, minLength: 1, description: 'ISO-8601 check-in timestamp.' },
      gate_label: { type: 'string', required: false, description: 'Door or scanner station label.' },
    },
  }),

  'crm.contact.upserted': defineDescriptor({
    name: 'crm.contact.upserted',
    description: 'Emitted when a consented audience or talent contact is created or updated in CRM.',
    entityType: 'crm_contact',
    sourceApp: 'crm',
    targetApps: ['comms-engine', 'social-engine', 'ticketing'],
    defaultSeverity: 'info',
    suggestedNextTool: null,
    safeToAutoRun: false,
    fields: {
      ...COMMON_FIELDS,
      contact_id: { type: 'string', required: true, minLength: 1, description: 'Canonical CRM contact ID.' },
      contact_hash: { type: 'string', required: true, minLength: 8, description: 'SHA-256 hash of normalized primary identifier.' },
      source_app: { type: 'string', required: true, minLength: 1, description: 'Originating ecosystem app slug.' },
      opted_in_email: { type: 'boolean', required: false, description: 'Explicit email consent flag.' },
      opted_in_sms: { type: 'boolean', required: false, description: 'Explicit SMS consent flag.' },
    },
  }),

  'qr.scan.attributed': defineDescriptor({
    name: 'qr.scan.attributed',
    description: 'Emitted when a tracked QR-Gen code is scanned and forwarded to a destination surface.',
    entityType: 'qr_scan',
    sourceApp: 'qr-gen',
    targetApps: ['ticketing', 'social-engine', 'photobooth', 'bench-ops'],
    defaultSeverity: 'info',
    suggestedNextTool: null,
    safeToAutoRun: true,
    fields: {
      ...COMMON_FIELDS,
      qr_id: { type: 'string', required: true, minLength: 1, description: 'QR code identifier.' },
      destination_url: { type: 'string', required: true, minLength: 1, description: 'Resolved HTTPS destination URL.' },
      placement: { type: 'string', required: false, description: 'Physical placement label (e.g. "poster", "table_tent", "booth_screen").' },
      scanned_at: { type: 'string', required: true, minLength: 1, description: 'ISO-8601 scan timestamp.' },
    },
  }),

  'partner.referral.converted': defineDescriptor({
    name: 'partner.referral.converted',
    description: 'Emitted when an affiliate, venue, or promoter code generates a settled conversion.',
    entityType: 'partner_referral',
    sourceApp: 'partners',
    targetApps: ['ticketing', 'bench-ops', 'crm'],
    defaultSeverity: 'info',
    suggestedNextTool: 'fleet_summary',
    safeToAutoRun: false,
    fields: {
      ...COMMON_FIELDS,
      partner_code: { type: 'string', required: true, minLength: 1, description: 'Tracked affiliate/promoter code.' },
      order_id: { type: 'string', required: true, minLength: 1, description: 'Converted order ID.' },
      gross_revenue_cents: { type: 'number', required: true, min: 0, description: 'Attributed gross revenue in USD cents.' },
      commission_cents: { type: 'number', required: true, min: 0, description: 'Calculated partner commission in USD cents.' },
      converted_at: { type: 'string', required: true, minLength: 1, description: 'ISO-8601 conversion timestamp.' },
    },
  }),
})

export function isHandoffEventType(name: string): name is HandoffEventName {
  return Object.prototype.hasOwnProperty.call(HANDOFF_EVENT_DESCRIPTORS, name)
}

export function getHandoffDescriptor(name: HandoffEventName): HandoffEventDescriptor {
  return HANDOFF_EVENT_DESCRIPTORS[name]
}

export function listHandoffDescriptorsForApp(
  appId: EcosystemAppId,
  role: 'source' | 'target' | 'any' = 'any',
): HandoffEventDescriptor[] {
  return Object.values(HANDOFF_EVENT_DESCRIPTORS).filter((desc) => {
    if (role === 'source') return desc.sourceApp === appId
    if (role === 'target') return desc.targetApps.includes(appId)
    return desc.sourceApp === appId || desc.targetApps.includes(appId)
  })
}

export type HandoffValidationResult<T extends Record<string, unknown> = Record<string, unknown>> =
  | { ok: true; payload: T }
  | { ok: false; errors: string[] }

function matchesType(value: unknown, expected: HandoffFieldRule['type']): boolean {
  if (expected === 'array') return Array.isArray(value)
  if (expected === 'object') return value !== null && typeof value === 'object' && !Array.isArray(value)
  if (expected === 'number') return typeof value === 'number' && Number.isFinite(value)
  return typeof value === expected
}

/**
 * Validate a cross-app handoff event payload against its canonical descriptor.
 * Additive extra properties are allowed so downstream consumers remain forward-compatible.
 */
export function validateHandoffPayload(
  type: HandoffEventName,
  payload: unknown,
): HandoffValidationResult {
  const descriptor = HANDOFF_EVENT_DESCRIPTORS[type]
  if (!descriptor) {
    return { ok: false, errors: [`Unknown handoff event type: ${String(type)}`] }
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { ok: false, errors: ['Payload must be a non-null JSON object.'] }
  }
  const obj = payload as Record<string, unknown>
  const errors: string[] = []

  for (const [field, rule] of Object.entries(descriptor.fields)) {
    const val = obj[field]
    if (val === undefined || val === null) {
      if (rule.required) errors.push(`Missing required field "${field}".`)
      continue
    }
    if (!matchesType(val, rule.type)) {
      errors.push(`Field "${field}" must be type "${rule.type}".`)
      continue
    }
    if (rule.type === 'string') {
      const str = val as string
      if (rule.minLength !== undefined && str.trim().length < rule.minLength) {
        errors.push(`Field "${field}" must have length >= ${rule.minLength}.`)
      }
      if (rule.enum && !rule.enum.includes(str)) {
        errors.push(`Field "${field}" must be one of: ${rule.enum.join(', ')}.`)
      }
    }
    if (rule.type === 'number') {
      const num = val as number
      if (rule.min !== undefined && num < rule.min) {
        errors.push(`Field "${field}" must be >= ${rule.min}.`)
      }
      if (rule.max !== undefined && num > rule.max) {
        errors.push(`Field "${field}" must be <= ${rule.max}.`)
      }
    }
  }

  return errors.length > 0 ? { ok: false, errors } : { ok: true, payload: { ...obj } }
}

export interface BuildHandoffEventParams {
  eventId: string
  entityId: string
  summary: string
  payload: Record<string, unknown>
  deepLink?: string
  dedupeKey?: string
  severity?: EventSeverity
  createdAt?: string
  action?: Partial<ActionMetadata>
}

/**
 * Construct a validated `EventLogInput` ready for `D1EventLogStore` and SEP-3415 delivery.
 * Throws if required canonical payload fields fail validation.
 */
export function buildHandoffEvent(
  type: HandoffEventName,
  params: BuildHandoffEventParams,
): EventLogInput {
  const descriptor = HANDOFF_EVENT_DESCRIPTORS[type]
  const validation = validateHandoffPayload(type, params.payload)
  if (!validation.ok) {
    const errs = 'errors' in validation ? validation.errors : []
    throw new Error(`Invalid ${type} handoff payload: ${errs.join(' ')}`)
  }
  const eventId = String(params.eventId || '').trim()
  const entityId = String(params.entityId || '').trim()
  const summary = String(params.summary || '').trim()
  if (!eventId) throw new Error('eventId is required.')
  if (!entityId) throw new Error('entityId is required.')
  if (!summary) throw new Error('summary is required.')

  const dedupeKey = String(params.dedupeKey || `${type}:${entityId}`).trim()
  const suggestedNextTool = params.action?.suggested_next_tool
    && (HANDOFF_SUGGESTED_TOOLS as readonly string[]).includes(params.action.suggested_next_tool)
    ? params.action.suggested_next_tool
    : descriptor.suggestedNextTool

  return {
    event_id: eventId,
    type,
    entity_type: descriptor.entityType,
    entity_id: entityId,
    severity: params.severity ?? descriptor.defaultSeverity,
    action_state: 'info',
    summary,
    dedupe_key: dedupeKey,
    source: descriptor.sourceApp,
    created_at: params.createdAt,
    action: {
      deep_link: params.deepLink ?? params.action?.deep_link ?? '',
      approval_id: params.action?.approval_id ?? null,
      required_fields_missing: params.action?.required_fields_missing ?? [],
      deadline_iso: params.action?.deadline_iso ?? null,
      suggested_next_tool: suggestedNextTool,
      safe_to_auto_run: descriptor.safeToAutoRun,
      dedupe_key: dedupeKey,
    },
    data: {
      ...validation.payload,
      schema_version: HANDOFF_SCHEMA_VERSION,
      source_app: descriptor.sourceApp,
      target_apps: [...descriptor.targetApps],
    },
  }
}
