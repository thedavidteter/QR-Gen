/**
 * integrations/mcp-discovery.ts — Canonical `/.well-known/mcp.json` discovery manifest (MIT).
 * Zero dependencies, ES2020-safe, no DOM globals.
 */

export interface McpFleetEntry {
  id: string
  name: string
  origin: string
  mcpUrl?: string
  oembedUrl?: string
  automationManifestUrl?: string
  calendarIcsUrl?: string
}

export interface McpDiscoveryOptions {
  name: string
  origin: string
  description?: string
  streamableHttpUrl?: string | null
  liteHttpUrl?: string | null
  platformHttpUrl?: string | null
  oauthMetadataUrl?: string | null
  eventsCapability?: boolean
  openapiUrl?: string | null
  automationManifestUrl?: string | null
  oembedUrl?: string | null
  fleet?: ReadonlyArray<McpFleetEntry>
}

export function buildMcpDiscoveryManifest(opts: McpDiscoveryOptions): Record<string, unknown> {
  const origin = String(opts.origin || '').trim().replace(/\/+$/, '')
  const transports: Record<string, unknown> = {}
  if (opts.streamableHttpUrl !== null) {
    transports.streamableHttp = opts.streamableHttpUrl || `${origin}/mcp`
  }
  if (opts.liteHttpUrl) transports.liteHttp = opts.liteHttpUrl
  if (opts.platformHttpUrl) transports.platformHttp = opts.platformHttpUrl

  return {
    schemaVersion: '1.0',
    name: opts.name,
    origin,
    description: opts.description || `${opts.name} MCP & ecosystem discovery.`,
    transports,
    oauthMetadataUrl: opts.oauthMetadataUrl === undefined
      ? `${origin}/.well-known/oauth-authorization-server`
      : opts.oauthMetadataUrl,
    eventsCapability: opts.eventsCapability ? 'io.modelcontextprotocol/events' : null,
    openapiUrl: opts.openapiUrl === undefined ? `${origin}/openapi.json` : opts.openapiUrl,
    automationManifestUrl: opts.automationManifestUrl === undefined
      ? `${origin}/api/automation/manifest`
      : opts.automationManifestUrl,
    oembedUrl: opts.oembedUrl === undefined ? `${origin}/api/oembed` : opts.oembedUrl,
    ...(opts.fleet && opts.fleet.length > 0 ? { fleet: opts.fleet.map((f) => ({ ...f })) } : {}),
  }
}

export function mcpDiscoveryResponse(manifest: Record<string, unknown>): Response {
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
