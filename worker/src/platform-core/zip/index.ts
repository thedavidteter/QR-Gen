/**
 * zip/index.ts — Unified zero-dependency STORE ZIP builder (streaming & in-memory) (MIT).
 *
 * Unifies Set & Signal / Together, Please streaming data-descriptor archives (`zipStream`,
 * bit 0x0808 + descriptor 0x08074b50 + byteCeiling/onTruncate) and Field Media / Darkroom
 * in-memory STORE archives (`buildZipStore`, path sanitization, case-insensitive dedupe,
 * entry/byte guards). Compatible with Cloudflare Workers, Node >= 22, and modern browsers.
 */

export * from './ss-zip-source.ts'

export const MAX_ZIP_ENTRIES = 250
export const MAX_ZIP_TOTAL_BYTES = 100 * 1024 * 1024 // 100 MiB safety ceiling
export const DEFAULT_STREAM_BYTE_CEILING = 3.5 * 1024 ** 3 // 3.5 GiB under 4 GiB non-ZIP64 cap

const CRC32_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
    t[i] = c >>> 0
  }
  return t
})()

const textEncoder = new TextEncoder()

export type ZipBinaryInput = Uint8Array | ArrayBuffer | ArrayBufferView

export interface ZipEntry {
  name: string
  data: ZipBinaryInput
  modifiedAt?: Date
}

export interface SanitizeZipNameOptions {
  preserveDirs?: boolean
}

export interface ZipBuildOptions {
  modifiedAt?: Date
  maxEntries?: number
  maxBytes?: number
  preserveDirs?: boolean
  dedupe?: boolean
}

export type ZipStreamPayload =
  | { name: string; data: ZipBinaryInput; modifiedAt?: Date }
  | { name: string; stream: ReadableStream<Uint8Array>; size?: number; modifiedAt?: Date }
  | { name: string; source: ReadableStream<Uint8Array> | ZipBinaryInput; size?: number; modifiedAt?: Date }

export type ZipStreamSource =
  | ZipStreamPayload
  | (() => Promise<ZipStreamPayload | null> | ZipStreamPayload | null)

export interface ZipTruncateInfo {
  writtenEntries: number
  totalBytes: number
}

export interface ZipStreamOptions {
  when?: Date
  modifiedAt?: Date
  byteCeiling?: number
  onTruncate?: (info: ZipTruncateInfo) => ZipStreamPayload | null | Promise<ZipStreamPayload | null>
  preserveDirs?: boolean
  dedupe?: boolean
}

/** Initialize an incremental IEEE 802.3 CRC-32 state. */
export function crc32Init(): number {
  return 0xffffffff
}

/** Fold a byte chunk into an incremental CRC-32 state. */
export function crc32Update(crc: number, bytes: Uint8Array): number {
  let c = crc
  for (let i = 0; i < bytes.length; i++) {
    c = CRC32_TABLE[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8)
  }
  return c
}

/** Finalize an incremental CRC-32 state into an unsigned 32-bit integer. */
export function crc32Final(crc: number): number {
  return (crc ^ 0xffffffff) >>> 0
}

function toBytes(data: ZipBinaryInput): Uint8Array {
  if (data instanceof Uint8Array) return data
  if (data instanceof ArrayBuffer) return new Uint8Array(data)
  if (ArrayBuffer.isView(data)) {
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
  }
  throw new TypeError('ZIP entry data must be a Uint8Array, ArrayBuffer, or ArrayBufferView.')
}

/** Compute standard IEEE 802.3 CRC-32 (unsigned 32-bit integer). Check value for "123456789" is 0xCBF43926. */
export function crc32(input: ZipBinaryInput | null | undefined): number {
  if (input === null || input === undefined) return 0
  const bytes = toBytes(input)
  return crc32Final(crc32Update(crc32Init(), bytes))
}

function cleanSegment(raw: string): string {
  return String(raw || '')
    .replace(/\.\.+/g, '.')
    .replace(/[\x00-\x1f\x7f<>:"|?*]/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-.]+|[-.\s]+$/g, '')
}

/**
 * Sanitize an entry name for safe ZIP inclusion (blocks path traversal and illegal filesystem characters).
 */
export function sanitizeZipEntryName(
  rawName: string | null | undefined,
  fallback = 'media-file.jpg',
  opts: SanitizeZipNameOptions = {},
): string {
  const fb = typeof fallback === 'string' && fallback ? fallback : 'media-file.jpg'
  const normalized = String(rawName || '').replace(/\\/g, '/')
  if (opts.preserveDirs) {
    const parts = normalized.split('/')
    const safeParts: string[] = []
    for (const seg of parts) {
      if (!seg || seg === '.' || seg === '..') continue
      const cleanedSeg = cleanSegment(seg).slice(0, 120)
      if (cleanedSeg) safeParts.push(cleanedSeg)
    }
    const joined = safeParts.join('/').slice(0, 240).replace(/\/+$/g, '')
    return joined || fb
  }
  const last = normalized.split('/').pop() || ''
  const clean = cleanSegment(last).slice(0, 120)
  return clean || fb
}

function dosDateTime(dateInput?: Date): { dosTime: number; dosDate: number } {
  const d = dateInput instanceof Date && !Number.isNaN(dateInput.getTime()) ? dateInput : new Date()
  const year = Math.max(1980, Math.min(2107, d.getUTCFullYear()))
  const dosTime =
    ((d.getUTCHours() & 0x1f) << 11) |
    ((d.getUTCMinutes() & 0x3f) << 5) |
    (Math.floor(d.getUTCSeconds() / 2) & 0x1f)
  const dosDate =
    (((year - 1980) & 0x7f) << 9) |
    (((d.getUTCMonth() + 1) & 0x0f) << 5) |
    (d.getUTCDate() & 0x1f)
  return { dosTime: dosTime & 0xffff, dosDate: dosDate & 0xffff }
}

function dedupeEntryName(name: string, seen: Set<string>): string {
  const lower = name.toLowerCase()
  if (!seen.has(lower)) {
    seen.add(lower)
    return name
  }
  const slash = name.lastIndexOf('/')
  const dir = slash >= 0 ? name.slice(0, slash + 1) : ''
  const base = slash >= 0 ? name.slice(slash + 1) : name
  const dot = base.lastIndexOf('.')
  const stem = dot > 0 ? base.slice(0, dot) : base
  const ext = dot > 0 ? base.slice(dot) : ''
  let idx = 2
  while (seen.has(`${dir}${stem}-${idx}${ext}`.toLowerCase())) idx++
  const unique = `${dir}${stem}-${idx}${ext}`
  seen.add(unique.toLowerCase())
  return unique
}

/**
 * Build a valid in-memory ZIP archive using STORE (compression method 0),
 * UTF-8 filename flag (0x0800), path sanitization, case-insensitive deduplication,
 * and configurable entry-count and byte-size guards.
 */
export function buildZipStore(
  entries: readonly ZipEntry[],
  opts?: ZipBuildOptions | Date,
): Uint8Array {
  if (!Array.isArray(entries)) throw new TypeError('entries must be an array.')
  const cfg: ZipBuildOptions = opts instanceof Date ? { modifiedAt: opts } : (opts || {})
  const requestedMaxEntries =
    typeof cfg.maxEntries === 'number' && Number.isFinite(cfg.maxEntries) && cfg.maxEntries >= 0
      ? Math.floor(cfg.maxEntries)
      : MAX_ZIP_ENTRIES
  const maxEntries = Math.min(requestedMaxEntries, 65535)
  const maxBytes =
    typeof cfg.maxBytes === 'number' && Number.isFinite(cfg.maxBytes) && cfg.maxBytes >= 0
      ? cfg.maxBytes
      : MAX_ZIP_TOTAL_BYTES
  const preserveDirs = Boolean(cfg.preserveDirs)
  const dedupe = cfg.dedupe !== false

  if (entries.length > maxEntries) {
    throw new RangeError(`ZIP archive exceeds max entry count (${maxEntries}).`)
  }

  const seenNames = new Set<string>()
  const prepared: Array<{
    nameBytes: Uint8Array
    dataBytes: Uint8Array
    checksum: number
    dosTime: number
    dosDate: number
  }> = []
  let totalDataBytes = 0
  let localSectionBytes = 0
  let centralSectionBytes = 0

  for (let i = 0; i < entries.length; i++) {
    const item = entries[i] || ({} as ZipEntry)
    const sanitized = sanitizeZipEntryName(item.name, `file-${i + 1}.bin`, { preserveDirs })
    const safeName = dedupe ? dedupeEntryName(sanitized, seenNames) : sanitized
    const nameBytes = textEncoder.encode(safeName)
    if (nameBytes.byteLength > 65535) {
      throw new RangeError('ZIP entry name exceeds 65535 bytes.')
    }
    const dataBytes = toBytes(item.data)
    totalDataBytes += dataBytes.byteLength
    if (totalDataBytes > maxBytes) {
      throw new RangeError(`ZIP archive exceeds max total size (${maxBytes} bytes).`)
    }
    const checksum = crc32(dataBytes)
    const { dosTime, dosDate } = dosDateTime(item.modifiedAt ?? cfg.modifiedAt)
    prepared.push({ nameBytes, dataBytes, checksum, dosTime, dosDate })
    localSectionBytes += 30 + nameBytes.byteLength + dataBytes.byteLength
    centralSectionBytes += 46 + nameBytes.byteLength
  }

  const totalSize = localSectionBytes + centralSectionBytes + 22
  if (totalSize > 0xffffffff) {
    throw new RangeError('ZIP archive exceeds 4 GiB non-ZIP64 format limit.')
  }

  const out = new Uint8Array(totalSize)
  const view = new DataView(out.buffer)
  let offset = 0
  const offsets: number[] = []

  for (let i = 0; i < prepared.length; i++) {
    const p = prepared[i]!
    offsets.push(offset)
    view.setUint32(offset + 0, 0x04034b50, true)
    view.setUint16(offset + 4, 20, true)
    view.setUint16(offset + 6, 0x0800, true)
    view.setUint16(offset + 8, 0, true)
    view.setUint16(offset + 10, p.dosTime, true)
    view.setUint16(offset + 12, p.dosDate, true)
    view.setUint32(offset + 14, p.checksum, true)
    view.setUint32(offset + 18, p.dataBytes.byteLength, true)
    view.setUint32(offset + 22, p.dataBytes.byteLength, true)
    view.setUint16(offset + 26, p.nameBytes.byteLength, true)
    view.setUint16(offset + 28, 0, true)
    out.set(p.nameBytes, offset + 30)
    offset += 30 + p.nameBytes.byteLength
    out.set(p.dataBytes, offset)
    offset += p.dataBytes.byteLength
  }

  const centralDirOffset = offset

  for (let i = 0; i < prepared.length; i++) {
    const p = prepared[i]!
    view.setUint32(offset + 0, 0x02014b50, true)
    view.setUint16(offset + 4, 20, true)
    view.setUint16(offset + 6, 20, true)
    view.setUint16(offset + 8, 0x0800, true)
    view.setUint16(offset + 10, 0, true)
    view.setUint16(offset + 12, p.dosTime, true)
    view.setUint16(offset + 14, p.dosDate, true)
    view.setUint32(offset + 16, p.checksum, true)
    view.setUint32(offset + 20, p.dataBytes.byteLength, true)
    view.setUint32(offset + 24, p.dataBytes.byteLength, true)
    view.setUint16(offset + 28, p.nameBytes.byteLength, true)
    view.setUint16(offset + 30, 0, true)
    view.setUint16(offset + 32, 0, true)
    view.setUint16(offset + 34, 0, true)
    view.setUint16(offset + 36, 0, true)
    view.setUint32(offset + 38, 0, true)
    view.setUint32(offset + 42, offsets[i]!, true)
    out.set(p.nameBytes, offset + 46)
    offset += 46 + p.nameBytes.byteLength
  }

  view.setUint32(offset + 0, 0x06054b50, true)
  view.setUint16(offset + 4, 0, true)
  view.setUint16(offset + 6, 0, true)
  view.setUint16(offset + 8, prepared.length, true)
  view.setUint16(offset + 10, prepared.length, true)
  view.setUint32(offset + 12, centralSectionBytes, true)
  view.setUint32(offset + 16, centralDirOffset, true)
  view.setUint16(offset + 20, 0, true)

  return out
}

function isReadableStream(v: unknown): v is ReadableStream<Uint8Array> {
  return Boolean(v && typeof (v as ReadableStream<Uint8Array>).getReader === 'function')
}

/**
 * Stream a STORE (method 0) ZIP archive as a ReadableStream<Uint8Array> using general-purpose
 * bit flag 0x0808 (UTF-8 filenames + deferred bit-3 data descriptor 0x08074b50).
 * Supports lazy source factories (returning null to skip), ReadableStream or binary entries,
 * path sanitization, case-insensitive deduplication, and `byteCeiling` / `onTruncate`.
 */
export function zipStream(
  sources: Iterable<ZipStreamSource> | AsyncIterable<ZipStreamSource>,
  opts?: ZipStreamOptions | Date,
): ReadableStream<Uint8Array> {
  const cfg: ZipStreamOptions = opts instanceof Date ? { when: opts } : (opts || {})
  const defaultStamp = cfg.when ?? cfg.modifiedAt ?? new Date()
  const byteCeiling =
    typeof cfg.byteCeiling === 'number' && Number.isFinite(cfg.byteCeiling) && cfg.byteCeiling >= 0
      ? cfg.byteCeiling
      : DEFAULT_STREAM_BYTE_CEILING
  const preserveDirs = cfg.preserveDirs !== false
  const dedupe = cfg.dedupe !== false

  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>()
  const w = writable.getWriter()

  ;(async () => {
    const central: Uint8Array[] = []
    const seenNames = new Set<string>()
    let offset = 0
    let totalBytes = 0
    let count = 0

    async function writePayload(got: ZipStreamPayload): Promise<void> {
      const sanitized = sanitizeZipEntryName(got.name, `file-${count + 1}.bin`, { preserveDirs })
      const safeName = dedupe ? dedupeEntryName(sanitized, seenNames) : sanitized
      const nameBytes = textEncoder.encode(safeName)
      if (nameBytes.byteLength > 65535) {
        throw new RangeError('ZIP entry name exceeds 65535 bytes.')
      }
      if (count >= 65535) {
        throw new RangeError('ZIP archive exceeds 65535 entry count limit.')
      }

      const { dosTime, dosDate } = dosDateTime(got.modifiedAt ?? defaultStamp)
      const localOffset = offset
      const flags = 0x0808 // bit 3 (data descriptor) + bit 11 (UTF-8 filename)

      const local = new Uint8Array(30 + nameBytes.byteLength)
      const lv = new DataView(local.buffer)
      lv.setUint32(0, 0x04034b50, true)
      lv.setUint16(4, 20, true)
      lv.setUint16(6, flags, true)
      lv.setUint16(8, 0, true) // STORE
      lv.setUint16(10, dosTime, true)
      lv.setUint16(12, dosDate, true)
      lv.setUint32(14, 0, true) // deferred to data descriptor
      lv.setUint32(18, 0, true)
      lv.setUint32(22, 0, true)
      lv.setUint16(26, nameBytes.byteLength, true)
      lv.setUint16(28, 0, true)
      local.set(nameBytes, 30)

      await w.write(local)
      offset += local.byteLength

      let crcState = crc32Init()
      let length = 0
      const expectedSize = 'size' in got && got.size !== undefined ? got.size : null
      if (expectedSize !== null && (!Number.isSafeInteger(expectedSize) || expectedSize < 0 || expectedSize > 0xffffffff)) {
        throw new RangeError('ZIP entry exceeds the size limit')
      }

      const rawSource = 'stream' in got ? got.stream : 'source' in got ? got.source : got.data
      if (isReadableStream(rawSource)) {
        const reader = rawSource.getReader()
        let finished = false
        try {
          for (;;) {
            const chunk = await reader.read()
            if (chunk.done) {
              finished = true
              break
            }
            const bytes = toBytes(chunk.value)
            length += bytes.byteLength
            if (length > 0xffffffff || offset + bytes.byteLength + 16 > 0xffffffff) {
              throw new RangeError('ZIP exceeds the 4 GiB size limit')
            }
            if (expectedSize !== null && length > expectedSize) {
              throw new Error('ZIP source changed size')
            }
            crcState = crc32Update(crcState, bytes)
            totalBytes += bytes.byteLength
            await w.write(bytes)
            offset += bytes.byteLength
          }
          if (expectedSize !== null && length !== expectedSize) {
            throw new Error('ZIP source was truncated')
          }
        } finally {
          if (!finished) await reader.cancel().catch(() => {})
          reader.releaseLock()
        }
      } else {
        const bytes = toBytes(rawSource)
        length = bytes.byteLength
        if (length > 0xffffffff || offset + length + 16 > 0xffffffff) {
          throw new RangeError('ZIP exceeds the 4 GiB size limit')
        }
        if (expectedSize !== null && length !== expectedSize) {
          throw new Error('ZIP source size mismatch')
        }
        crcState = crc32Update(crcState, bytes)
        totalBytes += length
        if (length > 0) {
          await w.write(bytes)
          offset += length
        }
      }

      const crc = crc32Final(crcState)
      const descriptor = new Uint8Array(16)
      const dv = new DataView(descriptor.buffer)
      dv.setUint32(0, 0x08074b50, true)
      dv.setUint32(4, crc, true)
      dv.setUint32(8, length >>> 0, true)
      dv.setUint32(12, length >>> 0, true)
      await w.write(descriptor)
      offset += 16

      const cen = new Uint8Array(46 + nameBytes.byteLength)
      const cv = new DataView(cen.buffer)
      cv.setUint32(0, 0x02014b50, true)
      cv.setUint16(4, 20, true)
      cv.setUint16(6, 20, true)
      cv.setUint16(8, flags, true)
      cv.setUint16(10, 0, true)
      cv.setUint16(12, dosTime, true)
      cv.setUint16(14, dosDate, true)
      cv.setUint32(16, crc, true)
      cv.setUint32(20, length >>> 0, true)
      cv.setUint32(24, length >>> 0, true)
      cv.setUint16(28, nameBytes.byteLength, true)
      cv.setUint16(30, 0, true)
      cv.setUint16(32, 0, true)
      cv.setUint16(34, 0, true)
      cv.setUint16(36, 0, true)
      cv.setUint32(38, 0, true)
      cv.setUint32(42, localOffset >>> 0, true)
      cen.set(nameBytes, 46)
      central.push(cen)
      count++
    }

    try {
      for await (const s of sources) {
        if (totalBytes >= byteCeiling) {
          if (typeof cfg.onTruncate === 'function') {
            const note = await cfg.onTruncate({ writtenEntries: count, totalBytes })
            if (note) await writePayload(note)
          }
          break
        }
        const got = typeof s === 'function' ? await s() : s
        if (!got) continue
        await writePayload(got)
      }

      const cdStart = offset
      let cdSize = 0
      for (const c of central) {
        await w.write(c)
        cdSize += c.byteLength
        offset += c.byteLength
      }
      const end = new Uint8Array(22)
      const ev = new DataView(end.buffer)
      ev.setUint32(0, 0x06054b50, true)
      ev.setUint16(4, 0, true)
      ev.setUint16(6, 0, true)
      ev.setUint16(8, count, true)
      ev.setUint16(10, count, true)
      ev.setUint32(12, cdSize >>> 0, true)
      ev.setUint32(16, cdStart >>> 0, true)
      ev.setUint16(20, 0, true)
      await w.write(end)
      await w.close()
    } catch (e) {
      await w.abort(e)
    }
  })()

  return readable
}

/** Infer a clean file extension from a stored media Content-Type header. */
export function imageExt(contentType: string | undefined): string {
  const t = String(contentType || '').toLowerCase()
  return t.includes('png')
    ? 'png'
    : t.includes('webp')
      ? 'webp'
      : t.includes('gif')
        ? 'gif'
        : t.includes('heic')
          ? 'heic'
          : t.includes('svg')
            ? 'svg'
            : t.includes('pdf')
              ? 'pdf'
              : t.includes('mp4')
                ? 'mp4'
                : 'jpg'
}
