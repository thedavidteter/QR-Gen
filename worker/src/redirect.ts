/**
 * Shortlink (`/r/:code`) and QR (`/q/:code`) redirect handler with KV cache,
 * bot/preview classification, zero-PII visitor hashing, and async D1 rollups.
 */
import type { CachedLink, Env, ScanChannel } from './types.ts';
import {
  DEFAULT_PUBLIC_ORIGIN,
  buildRedirectUrl,
  htmlResponse,
  nonEmpty,
  randomId,
  renderStatusHtml,
} from './security.ts';

const LINKS_KV_PREFIX = 'link:';
const LINKS_KV_TTL_SEC = 300;

const BOT_PATTERNS: Array<[RegExp, string]> = [
  [/slackbot/i, 'Slack'],
  [/discordbot/i, 'Discord'],
  [/twitterbot/i, 'Twitter/X'],
  [/facebookexternalhit|facebot/i, 'Meta'],
  [/whatsapp/i, 'WhatsApp'],
  [/linkedinbot/i, 'LinkedIn'],
  [/telegrambot/i, 'Telegram'],
  [/applebot/i, 'Applebot'],
  [/googlebot/i, 'Googlebot'],
  [/bingbot/i, 'Bingbot'],
  [/cfnetwork/i, 'Apple Preview'],
  [/headlesschrome|lighthouse/i, 'Headless'],
  [/uptime|monitor|pingdom|statuscake/i, 'Monitor'],
  [/curl|wget|python|httpx|go-http-client|okhttp|axios|fetch/i, 'HTTP Client'],
  [/bot|crawler|spider|preview/i, 'Bot'],
];

export interface ClientInfo {
  isBot: boolean;
  botName: string | null;
  deviceType: 'bot' | 'tablet' | 'mobile' | 'desktop';
  os: string;
  browser: string;
  country: string;
  region: string;
  city: string;
  referrerHost: string;
}

export function detectBotAndClient(request: Request, publicOrigin = DEFAULT_PUBLIC_ORIGIN): ClientInfo {
  const method = request.method.toUpperCase();
  const ua = request.headers.get('user-agent') || '';
  const purpose = (request.headers.get('purpose') || request.headers.get('sec-purpose') || '').toLowerCase();

  let isBot = method === 'HEAD' || purpose.includes('prefetch') || purpose.includes('preview');
  let botName: string | null = isBot ? (method === 'HEAD' ? 'HEAD Probe' : 'Prefetch') : null;

  for (const [re, name] of BOT_PATTERNS) {
    if (re.test(ua)) {
      isBot = true;
      botName = name;
      break;
    }
  }

  let deviceType: ClientInfo['deviceType'] = 'desktop';
  if (isBot) {
    deviceType = 'bot';
  } else if (/ipad|tablet|playbook|silk|(android(?!.*mobile))/i.test(ua)) {
    deviceType = 'tablet';
  } else if (/mobi|iphone|ipod|android|blackberry|iemobile|opera mini/i.test(ua)) {
    deviceType = 'mobile';
  }

  let os = 'Other';
  if (/iphone|ipad|ipod|ios/i.test(ua)) os = 'iOS';
  else if (/android/i.test(ua)) os = 'Android';
  else if (/cros/i.test(ua)) os = 'ChromeOS';
  else if (/mac os x|macintosh/i.test(ua)) os = 'macOS';
  else if (/windows/i.test(ua)) os = 'Windows';
  else if (/linux/i.test(ua)) os = 'Linux';

  let browser = 'Other';
  if (/fban|fbav|instagram|tiktok|snapchat|line\//i.test(ua)) browser = 'In-App';
  else if (/samsungbrowser/i.test(ua)) browser = 'Samsung';
  else if (/edg\//i.test(ua)) browser = 'Edge';
  else if (/firefox|fxios/i.test(ua)) browser = 'Firefox';
  else if (/chrome|crios/i.test(ua)) browser = 'Chrome';
  else if (/safari/i.test(ua)) browser = 'Safari';

  const cf = (request as Request & { cf?: Record<string, unknown> }).cf || {};
  const country = typeof cf.country === 'string' ? cf.country.slice(0, 8) : '';
  const region = typeof cf.region === 'string' ? cf.region.slice(0, 64) : '';
  const city = typeof cf.city === 'string' ? cf.city.slice(0, 64) : '';

  let referrerHost = '';
  const rawRef = request.headers.get('referer') || '';
  if (rawRef) {
    try {
      const refHost = new URL(rawRef).hostname.toLowerCase();
      const pubHost = new URL(publicOrigin).hostname.toLowerCase();
      if (refHost && refHost !== pubHost) {
        referrerHost = refHost.slice(0, 120);
      }
    } catch {
      referrerHost = '';
    }
  }

  return {
    isBot,
    botName,
    deviceType,
    os,
    browser,
    country,
    region,
    city,
    referrerHost,
  };
}

async function computeVisitorHash(request: Request, dayKey: string, env: Env): Promise<string> {
  const ip = request.headers.get('cf-connecting-ip') || '0.0.0.0';
  const ua = request.headers.get('user-agent') || '';
  const salt = nonEmpty(env.JWT_SECRET) ?? 'qr-gen-daily-salt';
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(`${dayKey}|${ip}|${ua}|${salt}`),
  );
  return Array.from(new Uint8Array(digest).slice(0, 8), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function warmLinkCache(env: Env, link: CachedLink): Promise<void> {
  if (!env.LINKS_KV) return;
  try {
    await env.LINKS_KV.put(`${LINKS_KV_PREFIX}${link.code}`, JSON.stringify(link), {
      expirationTtl: LINKS_KV_TTL_SEC,
    });
  } catch {
    /* fail open on KV write errors */
  }
}

export async function deleteLinkCache(env: Env, code: string): Promise<void> {
  if (!env.LINKS_KV) return;
  try {
    await env.LINKS_KV.delete(`${LINKS_KV_PREFIX}${code}`);
  } catch {
    /* fail open on KV delete errors */
  }
}

async function lookupCachedLink(env: Env, code: string): Promise<CachedLink | null> {
  if (env.LINKS_KV) {
    try {
      const hit = await env.LINKS_KV.get(`${LINKS_KV_PREFIX}${code}`, 'json');
      if (hit && typeof hit === 'object' && 'destination_url' in hit) {
        return hit as CachedLink;
      }
    } catch {
      /* fallback to D1 */
    }
  }

  if (!env.DB) return null;
  const row = await env.DB
    .prepare(
      `SELECT id, code, destination_url, utm_source, utm_medium, utm_campaign, utm_content, active, expires_at
       FROM qr_links WHERE code = ? LIMIT 1`,
    )
    .bind(code)
    .first<CachedLink>();

  if (row) {
    await warmLinkCache(env, row);
  }
  return row ?? null;
}

async function recordScan(
  env: Env,
  link: CachedLink,
  request: Request,
  channel: ScanChannel,
  publicOrigin: string,
): Promise<void> {
  if (!env.DB) return;
  const nowIso = new Date().toISOString();
  const dayKey = nowIso.slice(0, 10);
  const info = detectBotAndClient(request, publicOrigin);
  const visitorHash = await computeVisitorHash(request, dayKey, env);

  const isBotInt = info.isBot ? 1 : 0;
  const isHumanInt = info.isBot ? 0 : 1;
  const isQrInt = !info.isBot && channel === 'qr' ? 1 : 0;
  const isLinkInt = !info.isBot && channel === 'link' ? 1 : 0;

  try {
    await env.DB.batch([
      env.DB
        .prepare(
          `INSERT INTO qr_scan_events (
             id, link_id, code, scanned_at, day_key, channel, is_bot, bot_name,
             visitor_hash, device_type, os, browser, country, region, city,
             referrer_host, utm_source, utm_medium, utm_campaign
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          randomId('scn', 9),
          link.id,
          link.code,
          nowIso,
          dayKey,
          channel,
          isBotInt,
          info.botName,
          visitorHash,
          info.deviceType,
          info.os,
          info.browser,
          info.country,
          info.region,
          info.city,
          info.referrerHost,
          link.utm_source,
          link.utm_medium,
          link.utm_campaign,
        ),
      env.DB
        .prepare(
          `INSERT INTO qr_daily_stats (link_id, day_key, total_hits, human_hits, bot_hits, qr_hits, link_hits)
           VALUES (?, ?, 1, ?, ?, ?, ?)
           ON CONFLICT(link_id, day_key) DO UPDATE SET
             total_hits = total_hits + 1,
             human_hits = human_hits + excluded.human_hits,
             bot_hits = bot_hits + excluded.bot_hits,
             qr_hits = qr_hits + excluded.qr_hits,
             link_hits = link_hits + excluded.link_hits`,
        )
        .bind(link.id, dayKey, isHumanInt, isBotInt, isQrInt, isLinkInt),
      env.DB
        .prepare(
          `UPDATE qr_links
           SET scans_total = scans_total + 1,
               human_scans = human_scans + ?,
               bot_previews = bot_previews + ?,
               qr_scans = qr_scans + ?,
               link_clicks = link_clicks + ?,
               first_scan_at = COALESCE(first_scan_at, ?),
               last_scan_at = ?
           WHERE id = ?`,
        )
        .bind(isHumanInt, isBotInt, isQrInt, isLinkInt, nowIso, nowIso, link.id),
    ]);
  } catch (err) {
    console.error(JSON.stringify({ message: 'scan record failed', code: link.code, error: String(err) }));
  }
}

export async function handleRedirect(
  request: Request,
  env: Env,
  ctx: ExecutionContext | undefined,
  rawCode: string,
  baseChannel: ScanChannel,
): Promise<Response> {
  const url = new URL(request.url);
  const publicOrigin = nonEmpty(env.PUBLIC_ORIGIN) ?? DEFAULT_PUBLIC_ORIGIN;
  const code = decodeURIComponent(rawCode).trim();
  const channel: ScanChannel =
    baseChannel === 'qr' || url.searchParams.get('m')?.toLowerCase() === 'qr' ? 'qr' : 'link';

  if (!code || !/^[a-zA-Z0-9_-]{1,64}$/.test(code)) {
    return htmlResponse(
      renderStatusHtml({
        code: 404,
        title: 'Link not found',
        message: 'This shortlink or QR code does not exist.',
      }),
      404,
    );
  }

  const link = await lookupCachedLink(env, code);
  if (!link) {
    return htmlResponse(
      renderStatusHtml({
        code: 404,
        title: 'Link not found',
        message: `We could not find a shortlink or QR code for "${code}".`,
      }),
      404,
    );
  }

  if (link.active !== 1 || (link.expires_at && link.expires_at <= new Date().toISOString())) {
    return htmlResponse(
      renderStatusHtml({
        code: 410,
        title: 'Link inactive',
        message: 'This shortlink or QR code has been paused or expired by its owner.',
      }),
      410,
    );
  }

  const target = buildRedirectUrl(
    link.destination_url,
    {
      utm_source: link.utm_source,
      utm_medium: link.utm_medium,
      utm_campaign: link.utm_campaign,
      utm_content: link.utm_content,
    },
    url.searchParams,
  );

  const trackWork = recordScan(env, link, request, channel, publicOrigin);
  if (ctx && typeof ctx.waitUntil === 'function') {
    ctx.waitUntil(trackWork);
  } else {
    await trackWork;
  }

  return new Response(null, {
    status: 302,
    headers: {
      location: target,
      'cache-control': 'no-store',
      'referrer-policy': 'no-referrer-when-downgrade',
      'x-robots-tag': 'noindex',
    },
  });
}
