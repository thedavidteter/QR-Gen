/**
 * integrations/wallet-pass.ts — Apple Wallet (eventTicket pass.json + SHA-1 manifest)
 * and Google Wallet (EventTicketObject + RS256 Save JWT) builders (MIT).
 * Zero dependencies, Web Crypto API only, ES2020-safe.
 */

export interface WalletTicketInput {
  serial: string
  eventTitle: string
  organizationName: string
  venueName?: string
  venueAddress?: string
  startIso: string
  doorsIso?: string
  holderName?: string
  tierName?: string
  seatLabel?: string
  qrPayload: string
  passUrl?: string
  passTypeIdentifier?: string
  teamIdentifier?: string
  backgroundColor?: string
  foregroundColor?: string
  labelColor?: string
  latitude?: number
  longitude?: number
}

function toHex(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf)
  let out = ''
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i]!.toString(16).padStart(2, '0')
  }
  return out
}

function base64UrlEncode(input: string | Uint8Array): string {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input
  let binary = ''
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]!)
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function pemToArrayBuffer(pem: string): ArrayBuffer {
  const clean = String(pem || '')
    .replace(/\\n/g, '\n')
    .replace(/-----BEGIN [^-]+-----/g, '')
    .replace(/-----END [^-]+-----/g, '')
    .replace(/\s+/g, '')
  const binary = atob(clean)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes.buffer
}

function hexToRgbCss(hex: string | undefined, fallback: string): string {
  const m = /^#?([0-9a-fA-F]{6})$/.exec(String(hex || '').trim())
  if (!m) return fallback
  const n = parseInt(m[1]!, 16)
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`
}

/** Build an Apple Wallet `eventTicket` `pass.json` document (ready for PKCS#7 .pkpass signing). */
export function buildAppleEventPassJson(ticket: WalletTicketInput): Record<string, unknown> {
  const secondaryFields: Array<Record<string, string>> = []
  if (ticket.venueName) {
    secondaryFields.push({ key: 'venue', label: 'VENUE', value: ticket.venueName })
  }
  if (ticket.tierName) {
    secondaryFields.push({ key: 'tier', label: 'ADMISSION', value: ticket.tierName })
  }

  const auxiliaryFields: Array<Record<string, string>> = []
  if (ticket.seatLabel) {
    auxiliaryFields.push({ key: 'seat', label: 'SEAT', value: ticket.seatLabel })
  }
  if (ticket.doorsIso) {
    auxiliaryFields.push({ key: 'doors', label: 'DOORS', value: ticket.doorsIso })
  }
  if (ticket.holderName) {
    auxiliaryFields.push({ key: 'holder', label: 'GUEST', value: ticket.holderName })
  }

  const backFields: Array<Record<string, string>> = [
    { key: 'serial', label: 'Ticket Code', value: ticket.serial },
  ]
  if (ticket.venueAddress) {
    backFields.push({ key: 'address', label: 'Address', value: ticket.venueAddress })
  }
  if (ticket.passUrl) {
    backFields.push({ key: 'pass_url', label: 'Manage Ticket', value: ticket.passUrl })
  }

  const pass: Record<string, unknown> = {
    formatVersion: 1,
    passTypeIdentifier: ticket.passTypeIdentifier || 'pass.com.setandsignal.ticket',
    serialNumber: ticket.serial,
    teamIdentifier: ticket.teamIdentifier || 'UNCONFIGURED',
    organizationName: ticket.organizationName,
    description: `${ticket.eventTitle} — Ticket`,
    relevantDate: ticket.startIso,
    backgroundColor: hexToRgbCss(ticket.backgroundColor, 'rgb(18, 18, 18)'),
    foregroundColor: hexToRgbCss(ticket.foregroundColor, 'rgb(245, 241, 234)'),
    labelColor: hexToRgbCss(ticket.labelColor, 'rgb(255, 102, 0)'),
    barcodes: [
      {
        message: ticket.qrPayload,
        format: 'PKBarcodeFormatQR',
        messageEncoding: 'iso-8859-1',
        altText: ticket.serial,
      },
    ],
    eventTicket: {
      primaryFields: [
        { key: 'event', label: 'EVENT', value: ticket.eventTitle },
      ],
      secondaryFields,
      auxiliaryFields,
      backFields,
    },
  }

  if (
    typeof ticket.latitude === 'number' &&
    typeof ticket.longitude === 'number' &&
    Number.isFinite(ticket.latitude) &&
    Number.isFinite(ticket.longitude)
  ) {
    pass.locations = [
      {
        latitude: ticket.latitude,
        longitude: ticket.longitude,
        relevantText: `Welcome to ${ticket.eventTitle}`,
      },
    ]
  }

  return pass
}

/** Build Apple Wallet `manifest.json` (SHA-1 hex hash per file byte array). */
export async function buildApplePassManifest(
  files: Record<string, Uint8Array | string>,
): Promise<Record<string, string>> {
  const manifest: Record<string, string> = {}
  const encoder = new TextEncoder()
  const keys = Object.keys(files).sort()
  for (let i = 0; i < keys.length; i++) {
    const name = keys[i]!
    const raw = files[name]!
    const bytes = typeof raw === 'string' ? encoder.encode(raw) : raw
    const digest = await crypto.subtle.digest('SHA-1', bytes.slice().buffer as ArrayBuffer)
    manifest[name] = toHex(digest)
  }
  return manifest
}

/** Build a Google Wallet `eventTicketObject` payload. */
export function buildGoogleWalletEventPassObject(
  ticket: WalletTicketInput,
  issuerId: string,
  classSuffix = 'event-default',
): Record<string, unknown> {
  const safeIssuer = String(issuerId || '').trim()
  const safeSerial = String(ticket.serial || '').replace(/[^a-zA-Z0-9._-]/g, '_')
  const obj: Record<string, unknown> = {
    id: `${safeIssuer}.${safeSerial}`,
    classId: `${safeIssuer}.${classSuffix}`,
    state: 'ACTIVE',
    ticketNumber: ticket.serial,
    ticketHolderName: ticket.holderName || 'Guest',
    eventName: { defaultValue: { language: 'en-US', value: ticket.eventTitle } },
    barcode: {
      type: 'QR_CODE',
      value: ticket.qrPayload,
      alternateText: ticket.serial,
    },
    hexBackgroundColor: /^#[0-9a-fA-F]{6}$/.test(ticket.backgroundColor || '')
      ? ticket.backgroundColor
      : '#121212',
  }
  if (ticket.venueName) {
    obj.venue = {
      name: { defaultValue: { language: 'en-US', value: ticket.venueName } },
      ...(ticket.venueAddress
        ? { address: { defaultValue: { language: 'en-US', value: ticket.venueAddress } } }
        : {}),
    }
  }
  if (ticket.seatLabel || ticket.tierName) {
    obj.seatInfo = {
      ...(ticket.seatLabel ? { seat: { defaultValue: { language: 'en-US', value: ticket.seatLabel } } } : {}),
      ...(ticket.tierName ? { section: { defaultValue: { language: 'en-US', value: ticket.tierName } } } : {}),
    }
  }
  if (ticket.startIso) {
    obj.dateTime = { start: ticket.startIso }
  }
  return obj
}

/** Build a Google Wallet `eventTicketClass` payload (one per event/night). */
export function buildGoogleWalletEventPassClass(
  ticket: WalletTicketInput,
  issuerId: string,
  classSuffix = 'event-default',
): Record<string, unknown> {
  const safeIssuer = String(issuerId || '').trim()
  const safeSuffix = String(classSuffix || 'event-default').replace(/[^a-zA-Z0-9._-]/g, '_')
  const cls: Record<string, unknown> = {
    id: `${safeIssuer}.${safeSuffix}`,
    issuerName: ticket.organizationName,
    reviewStatus: 'UNDER_REVIEW',
    eventName: { defaultValue: { language: 'en-US', value: ticket.eventTitle } },
    hexBackgroundColor: /^#[0-9a-fA-F]{6}$/.test(ticket.backgroundColor || '')
      ? ticket.backgroundColor
      : '#121212',
  }
  if (ticket.venueName) {
    cls.venue = {
      name: { defaultValue: { language: 'en-US', value: ticket.venueName } },
      ...(ticket.venueAddress
        ? { address: { defaultValue: { language: 'en-US', value: ticket.venueAddress } } }
        : {}),
    }
  }
  if (ticket.startIso || ticket.doorsIso) {
    cls.dateTime = {
      ...(ticket.doorsIso ? { doorsOpen: ticket.doorsIso } : {}),
      ...(ticket.startIso ? { start: ticket.startIso } : {}),
    }
  }
  if (ticket.passUrl) {
    cls.homepageUri = { uri: ticket.passUrl, description: ticket.eventTitle }
  }
  return cls
}

/**
 * Resolve Google Wallet credentials from either:
 *  - unified whole-JSON key (`GOOGLE_WALLET_ISSUER_ID` + `GOOGLE_WALLET_SERVICE_ACCOUNT`), matching `setandsignal`, OR
 *  - split fields (`GOOGLE_WALLET_ISSUER_ID` + `GOOGLE_WALLET_SA_EMAIL` + `GOOGLE_WALLET_SA_KEY`).
 * Returns `null` when missing or invalid JSON.
 */
export function resolveGoogleWalletCredentials(env: {
  GOOGLE_WALLET_ISSUER_ID?: string
  GOOGLE_WALLET_SERVICE_ACCOUNT?: string
  GOOGLE_WALLET_SA_EMAIL?: string
  GOOGLE_WALLET_SA_KEY?: string
}): { issuerId: string; serviceAccountEmail: string; privateKeyPem: string } | null {
  const issuerId = String(env?.GOOGLE_WALLET_ISSUER_ID || '').trim()
  if (!issuerId) return null

  const rawJson = String(env?.GOOGLE_WALLET_SERVICE_ACCOUNT || '').trim()
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson) as { client_email?: unknown; private_key?: unknown }
      const email = String(parsed?.client_email || '').trim()
      const pem = String(parsed?.private_key || '').trim()
      if (email && pem) {
        return { issuerId, serviceAccountEmail: email, privateKeyPem: pem }
      }
    } catch {
      return null
    }
  }

  const email = String(env?.GOOGLE_WALLET_SA_EMAIL || '').trim()
  const pem = String(env?.GOOGLE_WALLET_SA_KEY || '').trim()
  if (email && pem) {
    return { issuerId, serviceAccountEmail: email, privateKeyPem: pem }
  }
  return null
}

/**
 * Sign a Google Wallet `savetowallet` JWT with RS256 using Web Crypto.
 * Accepts either explicit `serviceAccountEmail` + `privateKeyPem` or whole `serviceAccountJson`.
 * When `eventTicketClass` is supplied, embeds `eventTicketClasses` alongside `eventTicketObjects`
 * so passes work without pre-creating the class manually.
 * Returns `{ ok: false, reason: 'not_configured' }` cleanly when credentials are missing.
 */
export async function signGoogleWalletSaveUrl(
  eventTicketObject: Record<string, unknown>,
  creds: {
    serviceAccountEmail?: string
    privateKeyPem?: string
    serviceAccountJson?: string
    eventTicketClass?: Record<string, unknown>
    origins?: ReadonlyArray<string>
  },
): Promise<{ ok: true; url: string; jwt: string } | { ok: false; reason: 'not_configured' | 'invalid_key'; message: string }> {
  let email = String(creds.serviceAccountEmail || '').trim()
  let pem = String(creds.privateKeyPem || '').trim()
  if ((!email || !pem) && creds.serviceAccountJson) {
    try {
      const parsed = JSON.parse(String(creds.serviceAccountJson)) as { client_email?: unknown; private_key?: unknown }
      if (!email) email = String(parsed?.client_email || '').trim()
      if (!pem) pem = String(parsed?.private_key || '').trim()
    } catch {
      return {
        ok: false,
        reason: 'invalid_key',
        message: 'Invalid GOOGLE_WALLET_SERVICE_ACCOUNT JSON.',
      }
    }
  }
  if (!email || !pem) {
    return {
      ok: false,
      reason: 'not_configured',
      message: 'Set GOOGLE_WALLET_ISSUER_ID and GOOGLE_WALLET_SERVICE_ACCOUNT (or GOOGLE_WALLET_SA_EMAIL + GOOGLE_WALLET_SA_KEY) to enable live Google Wallet passes.',
    }
  }
  let key: CryptoKey
  try {
    key = await crypto.subtle.importKey(
      'pkcs8',
      pemToArrayBuffer(pem),
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['sign'],
    )
  } catch (err) {
    return {
      ok: false,
      reason: 'invalid_key',
      message: `Invalid PKCS#8 Google Wallet signing key: ${String((err as Error)?.message || err)}`,
    }
  }

  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const payload: Record<string, unknown> = {
    eventTicketObjects: [eventTicketObject],
  }
  if (creds.eventTicketClass) {
    payload.eventTicketClasses = [creds.eventTicketClass]
  }
  const claims = {
    iss: email,
    aud: 'google',
    origins: creds.origins ? [...creds.origins] : [],
    typ: 'savetowallet',
    iat: Math.floor(Date.now() / 1000),
    payload,
  }
  const body = base64UrlEncode(JSON.stringify(claims))
  const signingInput = new TextEncoder().encode(`${header}.${body}`)
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, signingInput)
  const jwt = `${header}.${body}.${base64UrlEncode(new Uint8Array(sig))}`
  return {
    ok: true,
    jwt,
    url: `https://pay.google.com/gp/v/save/${jwt}`,
  }
}

// ── Apple Wallet .pkpass PKCS#7 / CMS Detached Signing & STORE ZIP (MIT) ─────

export interface AppleSigningCredentials {
  passTypeIdentifier?: string
  teamIdentifier?: string
  certPem?: string
  keyPem?: string
  wwdrCertPem?: string
}

const APPLE_PEM_CERT_RE = /-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/
const APPLE_PEM_KEY_RE = /-----BEGIN (RSA )?PRIVATE KEY-----[\s\S]+?-----END (RSA )?PRIVATE KEY-----/
const APPLE_SAFE_IMAGE_RE = /^[a-z]+(@[23]x)?\.png$/

export function appleSigningReady(creds: AppleSigningCredentials | null | undefined): boolean {
  const c = (creds || {}) as AppleSigningCredentials
  return /^pass\.[A-Za-z0-9.-]+$/.test(String(c.passTypeIdentifier || '').trim())
    && /^[A-Z0-9]{10}$/.test(String(c.teamIdentifier || '').trim())
    && APPLE_PEM_CERT_RE.test(String(c.certPem || ''))
    && APPLE_PEM_CERT_RE.test(String(c.wwdrCertPem || ''))
    && APPLE_PEM_KEY_RE.test(String(c.keyPem || ''))
}

function derCat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let offset = 0
  for (const p of parts) {
    out.set(p, offset)
    offset += p.length
  }
  return out
}

function derTlv(tag: number, body: Uint8Array): Uint8Array {
  const n = body.length
  const len = n < 0x80
    ? [n]
    : n < 0x100
      ? [0x81, n]
      : n < 0x10000
        ? [0x82, n >> 8, n & 255]
        : [0x83, n >> 16, (n >> 8) & 255, n & 255]
  return derCat([new Uint8Array([tag, ...len]), body])
}

function derCmpBytes(a: Uint8Array, b: Uint8Array): number {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    if (a[i]! !== b[i]!) return a[i]! - b[i]!
  }
  return a.length - b.length
}

const derSeq = (...p: Uint8Array[]) => derTlv(0x30, derCat(p))
const derSet = (...p: Uint8Array[]) => derTlv(0x31, derCat([...p].sort(derCmpBytes)))
const derInt = (n: number) => derTlv(0x02, new Uint8Array([n]))
const derOctets = (b: Uint8Array) => derTlv(0x04, b)
const DER_NULL = new Uint8Array([0x05, 0x00])

function derOid(dotted: string): Uint8Array {
  const a = dotted.split('.').map(Number)
  const out = [a[0]! * 40 + a[1]!]
  for (const v of a.slice(2)) {
    const b = [v & 127]
    let x = Math.floor(v / 128)
    while (x > 0) {
      b.unshift((x & 127) | 128)
      x = Math.floor(x / 128)
    }
    out.push(...b)
  }
  return derTlv(0x06, new Uint8Array(out))
}

function derUtcTime(d: Date): Uint8Array {
  const pad = (n: number) => String(n).padStart(2, '0')
  const s = pad(d.getUTCFullYear() % 100) + pad(d.getUTCMonth() + 1) + pad(d.getUTCDate())
    + pad(d.getUTCHours()) + pad(d.getUTCMinutes()) + pad(d.getUTCSeconds()) + 'Z'
  return derTlv(0x17, new TextEncoder().encode(s))
}

function derRead(b: Uint8Array, at: number): { tag: number; body: number; end: number } {
  const tag = b[at]!
  let len = b[at + 1]!
  let body = at + 2
  if (len & 0x80) {
    const n = len & 0x7f
    len = 0
    for (let i = 0; i < n; i++) len = len * 256 + b[at + 2 + i]!
    body += n
  }
  return { tag, body, end: body + len }
}

/** Extract a DER certificate's issuer Name + serial INTEGER for CMS SignerInfo. */
export function issuerAndSerial(certDer: Uint8Array): Uint8Array {
  const cert = derRead(certDer, 0)
  const tbs = derRead(certDer, cert.body)
  let at = tbs.body
  let el = derRead(certDer, at)
  if (el.tag === 0xa0) {
    at = el.end
    el = derRead(certDer, at)
  }
  const serial = certDer.slice(at, el.end)
  const alg = derRead(certDer, el.end)
  const issuer = derRead(certDer, alg.end)
  return derSeq(certDer.slice(alg.end, issuer.end), serial)
}

function decodePemBody(pem: string, re: RegExp): Uint8Array {
  const m = re.exec(String(pem || '').replace(/\\n/g, '\n'))
  if (!m) throw new Error('apple-wallet: PEM missing')
  const b64 = m[0].replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

async function importAppleSigningKey(pem: string): Promise<CryptoKey> {
  let der = decodePemBody(pem, APPLE_PEM_KEY_RE)
  if (/BEGIN RSA PRIVATE KEY/.test(pem)) {
    der = derSeq(derInt(0), derSeq(derOid('1.2.840.113549.1.1.1'), DER_NULL), derOctets(der))
  }
  return crypto.subtle.importKey(
    'pkcs8',
    der.slice().buffer as ArrayBuffer,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign'],
  )
}

/** Sign manifest bytes as detached PKCS#7 / CMS SignedData (`openssl smime -sign -binary`). */
export async function signApplePassManifest(
  manifestBytes: Uint8Array,
  creds: AppleSigningCredentials,
  at = new Date(),
): Promise<Uint8Array> {
  const cert = decodePemBody(String(creds.certPem || ''), APPLE_PEM_CERT_RE)
  const chain = decodePemBody(String(creds.wwdrCertPem || ''), APPLE_PEM_CERT_RE)
  const sha256 = derSeq(derOid('2.16.840.1.101.3.4.2.1'), DER_NULL)
  const dataOid = derOid('1.2.840.113549.1.7.1')
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', manifestBytes.slice().buffer as ArrayBuffer))
  const attrs = [
    derSeq(derOid('1.2.840.113549.1.9.3'), derSet(dataOid)),
    derSeq(derOid('1.2.840.113549.1.9.5'), derSet(derUtcTime(at))),
    derSeq(derOid('1.2.840.113549.1.9.4'), derSet(derOctets(digest))),
  ]
  const signedSet = derSet(...attrs)
  const key = await importAppleSigningKey(String(creds.keyPem || ''))
  const sig = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, signedSet.slice().buffer as ArrayBuffer))
  const signedAttrs = derCat([new Uint8Array([0xa0]), signedSet.slice(1)])
  const signer = derSeq(derInt(1), issuerAndSerial(cert), sha256, signedAttrs, derSeq(derOid('1.2.840.113549.1.1.1'), DER_NULL), derOctets(sig))
  const signed = derSeq(derInt(1), derSet(sha256), derSeq(dataOid), derTlv(0xa0, derCat([cert, chain])), derSet(signer))
  return derSeq(derOid('1.2.840.113549.1.7.2'), derTlv(0xa0, signed))
}

const PKPASS_CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()

export function pkpassCrc32(bytes: Uint8Array): number {
  let c = 0xffffffff
  for (let i = 0; i < bytes.length; i++) c = PKPASS_CRC_TABLE[(c ^ bytes[i]!) & 255]! ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

const le16 = (n: number) => new Uint8Array([n & 255, (n >> 8) & 255])
const le32 = (n: number) => new Uint8Array([n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255])

/** Minimal zero-dependency STORE ZIP writer for `.pkpass` archives. */
export function zipStoreBytes(files: Array<[string, Uint8Array]>): Uint8Array {
  const enc = new TextEncoder()
  const local: Uint8Array[] = []
  const central: Uint8Array[] = []
  let offset = 0
  for (const [name, data] of files) {
    const n = enc.encode(name)
    const crc = pkpassCrc32(data)
    const head = derCat([
      le32(0x04034b50), le16(20), le16(0), le16(0), le16(0), le16(0x21),
      le32(crc), le32(data.length), le32(data.length), le16(n.length), le16(0), n,
    ])
    local.push(head, data)
    central.push(derCat([
      le32(0x02014b50), le16(20), le16(20), le16(0), le16(0), le16(0), le16(0x21),
      le32(crc), le32(data.length), le32(data.length), le16(n.length),
      le16(0), le16(0), le16(0), le16(0), le32(0), le32(offset), n,
    ]))
    offset += head.length + data.length
  }
  const dir = derCat(central)
  return derCat([
    ...local,
    dir,
    le32(0x06054b50), le16(0), le16(0), le16(files.length), le16(files.length),
    le32(dir.length), le32(offset), le16(0),
  ])
}

/** Build a signed `.pkpass` archive containing `pass.json`, validated PNG assets, `manifest.json`, and CMS `signature`. */
export async function buildSignedApplePkpass(
  passJson: Record<string, unknown>,
  images: Record<string, Uint8Array>,
  creds: AppleSigningCredentials,
  at = new Date(),
): Promise<Uint8Array> {
  if (!appleSigningReady(creds)) throw new Error('apple-wallet-not-configured')
  if (!images['icon.png'] || !images['icon.png'].length) throw new Error('apple-wallet: icon.png required')
  const passBytes = new TextEncoder().encode(JSON.stringify(passJson))
  const files: Array<[string, Uint8Array]> = [['pass.json', passBytes]]
  const fileMap: Record<string, Uint8Array> = { 'pass.json': passBytes }
  for (const [k, v] of Object.entries(images)) {
    if (APPLE_SAFE_IMAGE_RE.test(k) && v && v.length) {
      files.push([k, v])
      fileMap[k] = v
    }
  }
  const manifest = await buildApplePassManifest(fileMap)
  const manifestBytes = new TextEncoder().encode(JSON.stringify(manifest))
  const signature = await signApplePassManifest(manifestBytes, creds, at)
  return zipStoreBytes([...files, ['manifest.json', manifestBytes], ['signature', signature]])
}
