/**
 * Security, validation, URL construction, and escaping helpers for qr-gen.
 */

export const DEFAULT_PUBLIC_ORIGIN = 'https://qr.setandsignal.com';
export const DEFAULT_HUB_ORIGIN = 'https://setandsignal.com';
export const DEFAULT_APP_VERSION = '1.0.0';

const RESERVED_SLUGS = new Set([
  'api',
  'auth',
  'about',
  'admin',
  'login',
  'logout',
  'signin',
  'health',
  'r',
  'q',
  's',
  'static',
  'assets',
  '_platform',
  '.well-known',
  'favicon.ico',
  'robots.txt',
  'app.js',
  'qr.css',
  'easy.qrcode.min.js',
  'index.html',
  'about.html',
]);

const SLUG_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{1,47}$/;
const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz';

export function nonEmpty(value: string | undefined | null): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function extractBearerToken(request: Request): string | null {
  const auth = request.headers.get('authorization');
  if (!auth) return null;
  const match = auth.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  return nonEmpty(match[1]);
}

/** Constant-time UTF-8 string comparison using XOR accumulator. */
export function timingSafeEqualStr(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const bufA = enc.encode(a);
  const bufB = enc.encode(b);
  const maxLen = Math.max(bufA.length, bufB.length);
  let diff = bufA.length ^ bufB.length;
  for (let i = 0; i < maxLen; i++) {
    diff |= (bufA[i] ?? 0) ^ (bufB[i] ?? 0);
  }
  return diff === 0;
}

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeCsvCell(value: unknown): string {
  const raw = String(value ?? '');
  const trimmedLeading = raw.replace(/^[\t\r\n ]+/, '');
  const safe = /^[=+\-@\t\r]/.test(trimmedLeading) || /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function sanitizeNextPath(raw: string | null | undefined, fallback = '/'): string {
  const v = String(raw ?? '').trim();
  if (!v || !v.startsWith('/') || v.startsWith('//') || /[\r\n\\]/.test(v)) {
    return fallback;
  }
  return v;
}

export function isPrivateOrBlockedHost(hostname: string): boolean {
  const h = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (!h) return true;
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) {
    return true;
  }
  if (h === '::1' || h === '0:0:0:0:0:0:0:1' || h === '::') return true;

  // IPv6 private/link-local/ULA check
  if (h.includes(':')) {
    if (/^(fc|fd|fe8|fe9|fea|feb)/i.test(h)) return true;
    // IPv4-mapped IPv6 (dotted-quad and canonical hex forms)
    const mapped = h.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
    if (mapped) return isPrivateOrBlockedHost(mapped[1]);
    const mappedHex = h.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i);
    if (mappedHex) {
      const hi = parseInt(mappedHex[1], 16);
      const lo = parseInt(mappedHex[2], 16);
      return isPrivateOrBlockedHost(`${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`);
    }
  }

  // IPv4 checks
  const ipv4 = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const a = Number(ipv4[1]);
    const b = Number(ipv4[2]);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }

  // Numeric/decimal IP bypass guard (e.g., http://2130706433 or http://0x7f000001)
  if (/^\d+$/.test(h) || /^0x[0-9a-f]+$/i.test(h)) return true;

  return false;
}

export function validateDestinationUrl(
  rawUrl: unknown,
  publicOrigin = DEFAULT_PUBLIC_ORIGIN,
): { ok: true; url: string } | { ok: false; error: string } {
  if (typeof rawUrl !== 'string') {
    return { ok: false, error: 'Destination URL is required.' };
  }
  if (/[\u0000-\u001f\u007f]/.test(rawUrl)) {
    return { ok: false, error: 'Destination URL must not contain control characters.' };
  }
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) {
    return { ok: false, error: 'Destination URL must be between 1 and 2048 characters.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Enter a valid http:// or https:// URL.' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, error: 'Only http:// and https:// URLs are allowed.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Destination URLs must not contain embedded credentials.' };
  }
  if (isPrivateOrBlockedHost(parsed.hostname)) {
    return { ok: false, error: 'Private, loopback, and internal hosts are not allowed.' };
  }

  // Block self-redirect loops back into qr-gen shortlinks
  try {
    const pub = new URL(publicOrigin);
    if (
      parsed.hostname.toLowerCase() === pub.hostname.toLowerCase() &&
      /^\/(r|q)(\/|$)/i.test(parsed.pathname)
    ) {
      return { ok: false, error: 'Destination URL cannot redirect back to a qr-gen shortlink.' };
    }
  } catch {
    /* ignore invalid publicOrigin */
  }

  return { ok: true, url: parsed.toString() };
}

export function validateSlug(rawSlug: unknown): { ok: true; slug: string } | { ok: false; error: string } {
  if (typeof rawSlug !== 'string') {
    return { ok: false, error: 'Invalid slug.' };
  }
  const slug = rawSlug.trim();
  if (!SLUG_RE.test(slug)) {
    return {
      ok: false,
      error: 'Slug must be 2-48 characters using letters, numbers, hyphens, or underscores.',
    };
  }
  if (RESERVED_SLUGS.has(slug.toLowerCase())) {
    return { ok: false, error: `Slug "${slug}" is reserved.` };
  }
  return { ok: true, slug };
}

export function slugifyPart(raw: string, fallback = 'item', maxLen = 20): string {
  const clean = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLen)
    .replace(/-+$/g, '');
  return clean || fallback;
}

export function generateShortCode(length = 6): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return out;
}

export function randomId(prefix: string, bytesLen = 10): string {
  const bytes = new Uint8Array(bytesLen);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}_${hex}`;
}

export interface UtmParams {
  utm_source?: string | null;
  utm_medium?: string | null;
  utm_campaign?: string | null;
  utm_content?: string | null;
}

/**
 * Merge UTM tags into a destination URL without clobbering existing query
 * parameters or `#hash` fragments (critical for Set & Signal `#src=...&ref=r-...` URLs).
 */
export function buildRedirectUrl(
  destinationUrl: string,
  utms: UtmParams,
  extraSearch?: URLSearchParams,
): string {
  const u = new URL(destinationUrl);
  const origHash = u.hash;

  const setIfMissing = (key: string, val: string | null | undefined) => {
    const clean = nonEmpty(val);
    if (clean && !u.searchParams.has(key)) {
      u.searchParams.set(key, clean);
    }
  };

  setIfMissing('utm_source', utms.utm_source);
  setIfMissing('utm_medium', utms.utm_medium);
  setIfMissing('utm_campaign', utms.utm_campaign);
  setIfMissing('utm_content', utms.utm_content);

  // Forward safe extra query params (strip `m` channel marker)
  if (extraSearch) {
    extraSearch.forEach((value, key) => {
      if (key.toLowerCase() === 'm') return;
      if (key.length > 64 || value.length > 256) return;
      if (!u.searchParams.has(key)) {
        u.searchParams.set(key, value);
      }
    });
  }

  u.hash = origHash;
  return u.toString();
}

export function cleanOptionalText(value: unknown, maxLen = 200): string | null {
  if (value === undefined || value === null) return null;
  const s = String(value).trim();
  return s ? s.slice(0, maxLen) : null;
}

export function jsonResponse(
  body: unknown,
  status: number,
  method: string,
  extraHeaders?: Record<string, string>,
): Response {
  const headers: Record<string, string> = {
    'content-type': 'application/json; charset=utf-8',
    'x-content-type-options': 'nosniff',
    ...extraHeaders,
  };
  return new Response(method === 'HEAD' ? null : JSON.stringify(body), { status, headers });
}

export function htmlResponse(html: string, status: number, extraHeaders?: Record<string, string>): Response {
  return new Response(html, {
    status,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'x-content-type-options': 'nosniff',
      'cache-control': 'no-store',
      ...extraHeaders,
    },
  });
}

export function renderStatusHtml(opts: {
  code: number;
  title: string;
  message: string;
  homeHref?: string;
}): string {
  const home = opts.homeHref || '/';
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(opts.title)} — Set &amp; Signal QR</title>
  <style>
    :root { --paper:#f5f2eb; --sheet:#ffffff; --ink:#16181a; --muted:#575b60; --rule:#dcd6c9; --accent:#1b4f8c; }
    * { box-sizing: border-box; }
    body { margin:0; min-height:100vh; display:grid; place-items:center; padding:24px; background:var(--paper); color:var(--ink); font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Inter,Roboto,sans-serif; }
    .card { max-width:460px; width:100%; background:var(--sheet); border:1px solid var(--rule); border-radius:12px; padding:32px; text-align:center; box-shadow:0 4px 18px rgba(22,24,26,.05); }
    .code { display:inline-block; padding:4px 10px; border-radius:999px; background:#e9f0f8; color:var(--accent); font-size:12px; font-weight:700; letter-spacing:.06em; margin-bottom:14px; }
    h1 { font-family:Georgia,serif; font-size:26px; margin:0 0 10px; }
    p { color:var(--muted); margin:0 0 22px; line-height:1.55; }
    a { display:inline-block; background:var(--accent); color:#fff; text-decoration:none; padding:10px 18px; border-radius:8px; font-weight:700; font-size:14px; }
  </style>
</head>
<body>
  <main class="card">
    <span class="code">HTTP ${escapeHtml(opts.code)}</span>
    <h1>${escapeHtml(opts.title)}</h1>
    <p>${escapeHtml(opts.message)}</p>
    <a href="${escapeHtml(home)}">Go to QR &amp; Shortlinks</a>
  </main>
</body>
</html>`;
}
