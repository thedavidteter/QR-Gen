/**
 * webauthn.ts — Zero-dependency WebAuthn Passkeys verifier (MIT).
 * Pure Web Crypto: ES256 (-7, phones/macOS) and RS256 (-257, Windows Hello).
 * Includes CBOR decoding, authenticatorData parsing, origin/rpId checks,
 * clone-counter protection, and D1 schema rendering.
 */

export function b64urlEncode(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i])
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function b64urlDecode(str: string): Uint8Array<ArrayBuffer> {
  const s = String(str || '').replace(/-/g, '+').replace(/_/g, '/')
  const pad = s.length % 4 ? '='.repeat(4 - (s.length % 4)) : ''
  const bin = atob(s + pad)
  const out = new Uint8Array(new ArrayBuffer(bin.length))
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

type Cbor = number | bigint | string | Uint8Array | Cbor[] | Map<Cbor, Cbor> | boolean | null | undefined

/** Decode one CBOR item (strict subset used by WebAuthn attestation & COSE keys). */
export function cborDecode(buf: Uint8Array): { value: Cbor; end: number } {
  let p = 0
  const need = (n: number) => {
    if (p + n > buf.length) throw new Error('cbor: short')
  }
  const len = (info: number): number => {
    if (info < 24) return info
    if (info === 24) { need(1); return buf[p++] }
    if (info === 25) { need(2); const v = (buf[p] << 8) | buf[p + 1]; p += 2; return v }
    if (info === 26) {
      need(4)
      const v = ((buf[p] << 24) >>> 0) + (buf[p + 1] << 16) + (buf[p + 2] << 8) + buf[p + 3]
      p += 4
      return v
    }
    throw new Error('cbor: length too large')
  }
  const item = (depth: number): Cbor => {
    if (depth > 16) throw new Error('cbor: too deep')
    need(1)
    const ib = buf[p++]
    const major = ib >> 5
    const info = ib & 31
    switch (major) {
      case 0: return len(info)
      case 1: return -1 - len(info)
      case 2: { const n = len(info); need(n); const v = buf.slice(p, p + n); p += n; return v }
      case 3: { const n = len(info); need(n); const v = new TextDecoder().decode(buf.slice(p, p + n)); p += n; return v }
      case 4: { const n = len(info); const a: Cbor[] = []; for (let i = 0; i < n; i++) a.push(item(depth + 1)); return a }
      case 5: {
        const n = len(info)
        const m = new Map<Cbor, Cbor>()
        for (let i = 0; i < n; i++) {
          const k = item(depth + 1)
          m.set(k, item(depth + 1))
        }
        return m
      }
      case 7:
        if (info === 20) return false
        if (info === 21) return true
        if (info === 22) return null
        if (info === 23) return undefined
        throw new Error('cbor: unsupported simple value')
      default: throw new Error('cbor: unsupported major type')
    }
  }
  const value = item(0)
  return { value, end: p }
}

export interface AuthData {
  rpIdHash: Uint8Array
  flags: number
  up: boolean
  uv: boolean
  signCount: number
  credentialId?: Uint8Array
  cose?: Map<Cbor, Cbor>
}

export function parseAuthData(a: Uint8Array): AuthData {
  if (a.length < 37) throw new Error('authData too short')
  const flags = a[32]
  const signCount = ((a[33] << 24) >>> 0) + (a[34] << 16) + (a[35] << 8) + a[36]
  const out: AuthData = { rpIdHash: a.slice(0, 32), flags, up: !!(flags & 0x01), uv: !!(flags & 0x04), signCount }
  if (flags & 0x40) {
    let p = 37 + 16
    if (a.length < p + 2) throw new Error('authData: no credential')
    const n = (a[p] << 8) | a[p + 1]
    p += 2
    if (n < 1 || n > 1023 || a.length < p + n) throw new Error('authData: bad credential id')
    out.credentialId = a.slice(p, p + n)
    p += n
    const { value } = cborDecode(a.slice(p))
    if (!(value instanceof Map)) throw new Error('authData: bad public key')
    out.cose = value
  }
  return out
}

export interface StoredPasskey {
  alg: -7 | -257
  jwk: JsonWebKey
}

export function coseToKey(cose: Map<Cbor, Cbor>): StoredPasskey {
  const kty = cose.get(1)
  const alg = cose.get(3)
  if (kty === 2 && alg === -7) {
    const crv = cose.get(-1)
    const x = cose.get(-2)
    const y = cose.get(-3)
    if (crv !== 1 || !(x instanceof Uint8Array) || !(y instanceof Uint8Array) || x.length !== 32 || y.length !== 32) {
      throw new Error('unsupported EC key')
    }
    return { alg: -7, jwk: { kty: 'EC', crv: 'P-256', x: b64urlEncode(x), y: b64urlEncode(y), ext: true } }
  }
  if (kty === 3 && alg === -257) {
    const n = cose.get(-1)
    const e = cose.get(-2)
    if (!(n instanceof Uint8Array) || !(e instanceof Uint8Array) || n.length < 256) {
      throw new Error('unsupported RSA key')
    }
    return { alg: -257, jwk: { kty: 'RSA', n: b64urlEncode(n), e: b64urlEncode(e), alg: 'RS256', ext: true } }
  }
  throw new Error('unsupported key type')
}

/** Convert DER-encoded ECDSA signature to raw IEEE P1363 (r || s, 64 bytes) for Web Crypto. */
export function derToRaw(der: Uint8Array): Uint8Array<ArrayBuffer> {
  if (der[0] !== 0x30) throw new Error('bad signature')
  let p = 2
  if (der[1] & 0x80) p = 2 + (der[1] & 0x7f)
  const readInt = () => {
    if (der[p] !== 0x02) throw new Error('bad signature')
    const n = der[p + 1]
    let v = der.slice(p + 2, p + 2 + n)
    p += 2 + n
    while (v.length > 32 && v[0] === 0) v = v.slice(1)
    if (v.length > 32) throw new Error('bad signature')
    const out = new Uint8Array(new ArrayBuffer(32))
    out.set(v, 32 - v.length)
    return out
  }
  const r = readInt()
  const s = readInt()
  const raw = new Uint8Array(new ArrayBuffer(64))
  raw.set(r, 0)
  raw.set(s, 32)
  return raw
}

function toArrayBufferBytes(input: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(new ArrayBuffer(input.byteLength))
  out.set(input)
  return out
}

const sha256 = async (b: Uint8Array) =>
  new Uint8Array(await crypto.subtle.digest('SHA-256', toArrayBufferBytes(b)))

const eq = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i])

export function rpIdFor(host: string): string {
  return String(host || '').toLowerCase().replace(/:\d+$/, '').replace(/^www\./, '')
}

export function originOk(origin: string, rpId: string): boolean {
  try {
    const u = new URL(origin)
    const h = u.hostname.toLowerCase()
    if (h !== rpId && !h.endsWith('.' + rpId)) return false
    return u.protocol === 'https:' || h === 'localhost' || h === '127.0.0.1'
  } catch {
    return false
  }
}

function checkClientData(raw: Uint8Array, type: string, challenge: string, rpId: string): void {
  let cd: Record<string, unknown>
  try { cd = JSON.parse(new TextDecoder().decode(raw)) } catch { throw new Error('bad client data') }
  if (!cd || cd.type !== type) throw new Error('wrong ceremony')
  if (String(cd.challenge || '') !== challenge) throw new Error('challenge mismatch')
  if (!originOk(String(cd.origin || ''), rpId)) throw new Error('wrong origin')
}

export interface RegisteredPasskey {
  id: string
  key: StoredPasskey
  signCount: number
}

export async function verifyRegistration(
  input: { clientDataJSON: string; attestationObject: string },
  expect: { challenge: string; rpId: string },
): Promise<RegisteredPasskey> {
  const cdRaw = b64urlDecode(input.clientDataJSON)
  checkClientData(cdRaw, 'webauthn.create', expect.challenge, expect.rpId)
  const { value } = cborDecode(b64urlDecode(input.attestationObject))
  if (!(value instanceof Map)) throw new Error('bad attestation')
  const authRaw = value.get('authData')
  if (!(authRaw instanceof Uint8Array)) throw new Error('bad attestation')
  const ad = parseAuthData(authRaw)
  if (!eq(ad.rpIdHash, await sha256(new TextEncoder().encode(expect.rpId)))) throw new Error('wrong rp')
  if (!ad.up) throw new Error('user not present')
  if (!ad.credentialId || !ad.cose) throw new Error('no credential')
  return { id: b64urlEncode(ad.credentialId), key: coseToKey(ad.cose), signCount: ad.signCount }
}

export async function verifyAssertion(
  input: { clientDataJSON: string; authenticatorData: string; signature: string },
  stored: { key: StoredPasskey; signCount: number },
  expect: { challenge: string; rpId: string },
): Promise<{ signCount: number; uv: boolean }> {
  const cdRaw = b64urlDecode(input.clientDataJSON)
  checkClientData(cdRaw, 'webauthn.get', expect.challenge, expect.rpId)
  const authRaw = b64urlDecode(input.authenticatorData)
  const ad = parseAuthData(authRaw)
  if (!eq(ad.rpIdHash, await sha256(new TextEncoder().encode(expect.rpId)))) throw new Error('wrong rp')
  if (!ad.up) throw new Error('user not present')
  const signed = new Uint8Array(new ArrayBuffer(authRaw.length + 32))
  signed.set(authRaw, 0)
  signed.set(await sha256(cdRaw), authRaw.length)
  const sig = b64urlDecode(input.signature)
  let ok = false
  if (stored.key.alg === -7) {
    const k = await crypto.subtle.importKey('jwk', stored.key.jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'])
    const rawSig = sig.length === 64 ? sig : derToRaw(sig)
    ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, k, rawSig, signed)
  } else {
    const k = await crypto.subtle.importKey('jwk', stored.key.jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify'])
    ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', k, sig, signed)
  }
  if (!ok) throw new Error('bad signature')
  const prev = Number(stored.signCount) || 0
  if ((ad.signCount !== 0 || prev !== 0) && ad.signCount <= prev) throw new Error('counter went backwards')
  return { signCount: ad.signCount, uv: ad.uv }
}

export function newChallenge(): string {
  return b64urlEncode(crypto.getRandomValues(new Uint8Array(32)))
}

export async function userHandleFor(sub: string, namespace = 'pc-passkey:'): Promise<string> {
  return b64urlEncode((await sha256(new TextEncoder().encode(namespace + sub))).slice(0, 16))
}

export function renderPasskeysSchema(opts: { tablePrefix: string }): string {
  const p = opts.tablePrefix
  return [
    `CREATE TABLE IF NOT EXISTS ${p}passkeys (`,
    `  id TEXT PRIMARY KEY,`,
    `  account_id TEXT NOT NULL,`,
    `  alg INTEGER NOT NULL,`,
    `  public_key_jwk TEXT NOT NULL,`,
    `  sign_count INTEGER NOT NULL DEFAULT 0,`,
    `  label TEXT NOT NULL DEFAULT 'Passkey',`,
    `  created_at TEXT NOT NULL DEFAULT (datetime('now')),`,
    `  last_used_at TEXT`,
    `);`,
    `CREATE INDEX IF NOT EXISTS idx_${p}passkeys_account ON ${p}passkeys(account_id);`,
  ].join('\n') + '\n'
}
