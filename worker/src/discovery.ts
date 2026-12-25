/**
 * Discovery parity endpoints for QR Studio (`/.well-known/mcp.json`,
 * `/api/automation/manifest`, `/api/oembed`).
 * Matches the canonical `platform-core/integrations` response shapes (MIT, zero deps).
 */

export const DISCOVERY_CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

function normalizeOrigin(raw: string): string {
  return String(raw || '').trim().replace(/\/+$/, '').toLowerCase();
}

function safeHttpsOrHttp(raw: string): URL | null {
  try {
    const parsed = new URL(String(raw || '').trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    return parsed;
  } catch {
    return null;
  }
}

function escapeAttr(value: string): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function clampDim(raw: string | null, fallback: number, min: number, max: number): number {
  if (!raw) return fallback;
  const n = Math.floor(Number(raw));
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.max(min, Math.min(max, n));
}

function jsonCorsResponse(
  body: Record<string, unknown>,
  status: number,
  method: string,
  cacheControl = status === 200 ? 'public, max-age=300' : 'no-store',
  pretty = false,
): Response {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': cacheControl,
  };
  if (method === 'HEAD') {
    return new Response(null, { status, headers });
  }
  return new Response(pretty ? JSON.stringify(body, null, 2) : JSON.stringify(body), {
    status,
    headers,
  });
}

function optionsResponse(): Response {
  return new Response(null, { status: 204, headers: DISCOVERY_CORS_HEADERS });
}

export function handleMcpDiscovery(request: Request, publicOrigin: string): Response {
  const method = request.method.toUpperCase();
  if (method === 'OPTIONS') return optionsResponse();
  if (method !== 'GET' && method !== 'HEAD') {
    return jsonCorsResponse({ error: 'Method not allowed' }, 405, method);
  }
  const origin = String(publicOrigin || '').trim().replace(/\/+$/, '');
  const manifest: Record<string, unknown> = {
    schemaVersion: '1.0',
    name: 'QR Studio',
    origin,
    description: 'QR Studio MCP & ecosystem discovery — free community QR designer and dynamic shortlinks.',
    transports: {},
    oauthMetadataUrl: null,
    eventsCapability: null,
    openapiUrl: null,
    automationManifestUrl: `${origin}/api/automation/manifest`,
    oembedUrl: `${origin}/api/oembed`,
  };
  return jsonCorsResponse(manifest, 200, method, 'public, max-age=300', true);
}

export function handleAutomationManifest(request: Request, publicOrigin: string): Response {
  const method = request.method.toUpperCase();
  if (method === 'OPTIONS') return optionsResponse();
  if (method !== 'GET' && method !== 'HEAD') {
    return jsonCorsResponse({ error: 'Method not allowed' }, 405, method);
  }
  const origin = String(publicOrigin || '').trim().replace(/\/+$/, '');
  const manifest: Record<string, unknown> = {
    schemaVersion: '1.0',
    app: 'qr-gen',
    displayName: 'QR Studio',
    origin,
    description: 'QR Studio free QR code designer and dynamic shortlink automation triggers and REST actions.',
    auth: [
      { type: 'bearer_api_key', header: 'Authorization', scheme: 'Bearer', prefix: 'sk_live_' },
      { type: 'oauth2_pkce', metadataUrl: `${origin}/.well-known/oauth-authorization-server` },
    ],
    webhookFormat: 'standard-webhooks/1',
    webhookHeaders: ['webhook-id', 'webhook-timestamp', 'webhook-signature'],
    webhookSubscribeUrl: null,
    openapiUrl: null,
    oembedUrl: `${origin}/api/oembed`,
    calendarIcsUrl: null,
    mcpDiscoveryUrl: `${origin}/.well-known/mcp.json`,
    triggers: [
      {
        id: 'qr_scanned',
        eventType: 'qr.scanned',
        label: 'QR Scanned',
        description: 'Fired when a printed dynamic QR code receives a human scan.',
      },
      {
        id: 'link_created',
        eventType: 'link.created',
        label: 'Shortlink Created',
        description: 'Fired when a new dynamic QR shortlink is created.',
      },
      {
        id: 'link_updated',
        eventType: 'link.updated',
        label: 'Shortlink Updated',
        description: 'Fired when a dynamic shortlink destination or status changes.',
      },
    ],
    actions: [
      {
        id: 'list_links',
        label: 'List Shortlinks',
        method: 'GET',
        path: '/api/links',
        description: 'List tracked QR shortlinks and scan counts for the signed-in workspace.',
      },
      {
        id: 'create_link',
        label: 'Create Shortlink',
        method: 'POST',
        path: '/api/links',
        description: 'Create a tracked dynamic QR shortlink.',
        bodyFields: [
          { name: 'destinationUrl', type: 'string', required: true, description: 'Target http(s) URL.' },
          { name: 'title', type: 'string', required: false, description: 'Link label or title.' },
          { name: 'slug', type: 'string', required: false, description: 'Optional custom short slug.' },
        ],
      },
      {
        id: 'create_batch_links',
        label: 'Create Batch Shortlinks',
        method: 'POST',
        path: '/api/links/batch',
        description: 'Mint tracked dynamic QR shortlinks for printable sheets.',
      },
      {
        id: 'analytics_overview',
        label: 'Get Analytics Overview',
        method: 'GET',
        path: '/api/analytics/overview',
        description: 'Fetch aggregate human scans, QR/link split, and bot preview counts.',
      },
    ],
  };
  return jsonCorsResponse(manifest, 200, method, 'public, max-age=300', true);
}

const OEMBED_PAGES: Record<string, { title: string; embedPath: string; width: number; height: number }> = {
  '/': {
    title: 'QR Studio — Free QR Code Designer & Dynamic Shortlinks',
    embedPath: '/',
    width: 800,
    height: 600,
  },
  '/about': {
    title: 'How QR Studio Works — Free QR Codes & Print Sheets',
    embedPath: '/about',
    width: 800,
    height: 600,
  },
  '/pricing': {
    title: 'QR Studio Pricing — Free Static QR Codes Forever',
    embedPath: '/pricing',
    width: 800,
    height: 600,
  },
  '/help': {
    title: 'QR Studio Help & Quickstart',
    embedPath: '/help',
    width: 800,
    height: 600,
  },
};

export function handleOEmbed(request: Request, publicOrigin: string): Response {
  const method = request.method.toUpperCase();
  if (method === 'OPTIONS') return optionsResponse();
  if (method !== 'GET' && method !== 'HEAD') {
    return jsonCorsResponse({ error: 'Method not allowed' }, 405, method);
  }

  const reqUrl = new URL(request.url);
  const format = String(reqUrl.searchParams.get('format') || 'json').toLowerCase();
  if (format !== 'json') {
    return jsonCorsResponse({ error: 'Only format=json is supported' }, 501, method);
  }

  const rawTarget = reqUrl.searchParams.get('url');
  if (!rawTarget) {
    return jsonCorsResponse({ error: 'Missing required url query parameter' }, 400, method);
  }

  const target = safeHttpsOrHttp(rawTarget);
  if (!target) {
    return jsonCorsResponse({ error: 'Invalid url parameter' }, 400, method);
  }

  const origin = String(publicOrigin || '').trim().replace(/\/+$/, '');
  const allowed = Array.from(new Set([normalizeOrigin(origin), normalizeOrigin(reqUrl.origin)]));
  if (!allowed.includes(normalizeOrigin(target.origin))) {
    return jsonCorsResponse({ error: 'Origin not allowed for oEmbed' }, 400, method);
  }

  const cleanPath = target.pathname.length > 1 ? target.pathname.replace(/\/+$/, '') : '/';
  const page = OEMBED_PAGES[cleanPath];
  if (!page) {
    return jsonCorsResponse({ error: 'Resource not found' }, 404, method);
  }

  const maxWidth = clampDim(reqUrl.searchParams.get('maxwidth'), 1920, 240, 1920);
  const maxHeight = clampDim(reqUrl.searchParams.get('maxheight'), 1400, 160, 1400);
  const width = Math.max(240, Math.min(maxWidth, page.width));
  const height = Math.max(160, Math.min(maxHeight, page.height));
  const embedUrl = `${target.origin}${page.embedPath}`;
  const html =
    `<iframe src="${escapeAttr(embedUrl)}" width="${width}" height="${height}" title="${escapeAttr(page.title)}" ` +
    `loading="lazy" referrerpolicy="strict-origin-when-cross-origin" ` +
    `style="border:0;width:100%;max-width:${width}px;height:${height}px;border-radius:12px;overflow:hidden;" ` +
    `allow="payment; clipboard-write" allowfullscreen></iframe>`;

  const payload: Record<string, unknown> = {
    version: '1.0',
    type: 'rich',
    title: page.title,
    provider_name: 'QR Studio',
    provider_url: origin,
    width,
    height,
    html,
    cache_age: 3600,
    thumbnail_url: `${target.origin}/og-card.png`,
    thumbnail_width: 1200,
    thumbnail_height: 630,
  };
  return jsonCorsResponse(payload, 200, method);
}
