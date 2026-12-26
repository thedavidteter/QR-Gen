/**
 * integrations/automation-manifest.ts — Contract-driven automation manifest for
 * n8n, Zapier, Make, and Home Assistant integrations (MIT). Zero deps, ES2020-safe.
 */

export interface AutomationTriggerSpec {
  id: string
  eventType: string
  label: string
  description: string
  samplePayload?: Record<string, unknown>
}

export interface AutomationActionSpec {
  id: string
  label: string
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  path: string
  description: string
  bodyFields?: ReadonlyArray<{ name: string; type: string; required?: boolean; description?: string }>
}

export interface AutomationManifestOptions {
  app: string
  displayName: string
  origin: string
  description?: string
  triggers: ReadonlyArray<AutomationTriggerSpec>
  actions: ReadonlyArray<AutomationActionSpec>
  openapiUrl?: string
  oembedUrl?: string
  calendarIcsUrl?: string
  mcpDiscoveryUrl?: string
  webhookSubscribePath?: string
}

export function buildAutomationManifest(opts: AutomationManifestOptions): Record<string, unknown> {
  const origin = String(opts.origin || '').trim().replace(/\/+$/, '')
  return {
    schemaVersion: '1.0',
    app: opts.app,
    displayName: opts.displayName,
    origin,
    description: opts.description || `${opts.displayName} automation triggers and REST actions.`,
    auth: [
      { type: 'bearer_api_key', header: 'Authorization', scheme: 'Bearer', prefix: 'sk_live_' },
      { type: 'oauth2_pkce', metadataUrl: `${origin}/.well-known/oauth-authorization-server` },
    ],
    webhookFormat: 'standard-webhooks/1',
    webhookHeaders: ['webhook-id', 'webhook-timestamp', 'webhook-signature'],
    webhookSubscribeUrl: opts.webhookSubscribePath ? `${origin}${opts.webhookSubscribePath}` : null,
    openapiUrl: opts.openapiUrl ?? `${origin}/openapi.json`,
    oembedUrl: opts.oembedUrl ?? `${origin}/api/oembed`,
    calendarIcsUrl: opts.calendarIcsUrl ?? null,
    mcpDiscoveryUrl: opts.mcpDiscoveryUrl ?? `${origin}/.well-known/mcp.json`,
    triggers: opts.triggers.map((t) => ({ ...t })),
    actions: opts.actions.map((a) => ({ ...a })),
  }
}

export function automationManifestResponse(manifest: Record<string, unknown>): Response {
  return new Response(JSON.stringify(manifest, null, 2), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'public, max-age=300',
    },
  })
}
