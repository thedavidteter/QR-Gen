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
