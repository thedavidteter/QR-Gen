/* ss-zip.js — Zero-dependency browser/Worker STORE ZIP builder (MIT).
 * Uses STORE (method 0), UTF-8 filename flag (0x0800), IEEE 802.3 CRC-32,
 * path-traversal sanitization, case-insensitive deduplication, and size/count guards.
 * Exposes window.SSZip: { crc32, sanitizeZipEntryName, buildZipStore, zipBlob,
 *                         MAX_ZIP_ENTRIES, MAX_ZIP_TOTAL_BYTES }.
 */
(function (global) {
  'use strict';

  var MAX_ZIP_ENTRIES = 250;
  var MAX_ZIP_TOTAL_BYTES = 100 * 1024 * 1024; // 100 MiB safety ceiling

  var CRC32_TABLE = new Uint32Array(256);
  for (var i = 0; i < 256; i++) {
    var c = i;
    for (var k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    CRC32_TABLE[i] = c >>> 0;
  }

  var textEncoder = new TextEncoder();

  function toBytes(data) {
    if (data instanceof Uint8Array) return data;
    if (data instanceof ArrayBuffer) return new Uint8Array(data);
    if (ArrayBuffer.isView(data)) {
      return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    }
    throw new TypeError('ZIP entry data must be a Uint8Array, ArrayBuffer, or ArrayBufferView.');
  }

  /**
   * Standard IEEE 802.3 CRC-32 (unsigned 32-bit integer).
   */
  function crc32(input) {
    if (input === null || input === undefined) return 0;
    var bytes = (input instanceof Uint8Array || input instanceof ArrayBuffer || ArrayBuffer.isView(input))
      ? toBytes(input)
      : new Uint8Array(0);
    var crc = 0xffffffff;
    for (var idx = 0; idx < bytes.length; idx++) {
      crc = CRC32_TABLE[(crc ^ bytes[idx]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  function cleanSegment(raw) {
    return String(raw || '')
      .replace(/\.\.+/g, '.')
      .replace(/[\x00-\x1f\x7f<>:"|?*]/g, '-')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^[-.]+|[-.\s]+$/g, '');
  }

  /**
   * Sanitize an entry name for safe ZIP inclusion (blocks path traversal and illegal chars).
   */
  function sanitizeZipEntryName(rawName, fallback, opts) {
    var fb = typeof fallback === 'string' && fallback ? fallback : 'media-file.jpg';
    var preserveDirs = Boolean(opts && opts.preserveDirs);
    var normalized = String(rawName || '').replace(/\\/g, '/');
    if (preserveDirs) {
      var parts = normalized.split('/');
      var safeParts = [];
      for (var p = 0; p < parts.length; p++) {
        var seg = parts[p];
        if (!seg || seg === '.' || seg === '..') continue;
        var cleanedSeg = cleanSegment(seg).slice(0, 120);
        if (cleanedSeg) safeParts.push(cleanedSeg);
      }
      var joined = safeParts.join('/').slice(0, 240).replace(/\/+$/g, '');
      return joined || fb;
    }
    var last = normalized.split('/').pop();
    var clean = cleanSegment(last).slice(0, 120);
    return clean || fb;
  }

  function dosDateTime(dateInput) {
    var d = dateInput instanceof Date && !Number.isNaN(dateInput.getTime()) ? dateInput : new Date();
    var year = Math.max(1980, Math.min(2107, d.getUTCFullYear()));
    var dosTime =
      ((d.getUTCHours() & 0x1f) << 11) |
      ((d.getUTCMinutes() & 0x3f) << 5) |
      (Math.floor(d.getUTCSeconds() / 2) & 0x1f);
    var dosDate =
      (((year - 1980) & 0x7f) << 9) |
      (((d.getUTCMonth() + 1) & 0x0f) << 5) |
      (d.getUTCDate() & 0x1f);
    return { dosTime: dosTime & 0xffff, dosDate: dosDate & 0xffff };
  }

  function dedupeEntryName(name, seen) {
    var lower = name.toLowerCase();
    if (!seen.has(lower)) {
      seen.add(lower);
      return name;
    }
    var slash = name.lastIndexOf('/');
    var dir = slash >= 0 ? name.slice(0, slash + 1) : '';
    var base = slash >= 0 ? name.slice(slash + 1) : name;
    var dot = base.lastIndexOf('.');
    var stem = dot > 0 ? base.slice(0, dot) : base;
    var ext = dot > 0 ? base.slice(dot) : '';
    var n = 2;
    while (seen.has((dir + stem + '-' + n + ext).toLowerCase())) n++;
    var unique = dir + stem + '-' + n + ext;
    seen.add(unique.toLowerCase());
    return unique;
  }

  /**
   * Build a valid ZIP archive using STORE (compression method 0) and IEEE 802.3 CRC-32.
   */
  function buildZipStore(entries, opts) {
    if (!Array.isArray(entries)) throw new TypeError('entries must be an array.');
    var cfg = opts instanceof Date ? { modifiedAt: opts } : (opts || {});
    var requestedMaxEntries = typeof cfg.maxEntries === 'number' && Number.isFinite(cfg.maxEntries) && cfg.maxEntries >= 0
      ? Math.floor(cfg.maxEntries)
      : MAX_ZIP_ENTRIES;
    var maxEntries = Math.min(requestedMaxEntries, 65535);
    var maxBytes = typeof cfg.maxBytes === 'number' && Number.isFinite(cfg.maxBytes) && cfg.maxBytes >= 0
      ? cfg.maxBytes
      : MAX_ZIP_TOTAL_BYTES;
    var preserveDirs = Boolean(cfg.preserveDirs);
    var dedupe = cfg.dedupe !== false;

    if (entries.length > maxEntries) {
      throw new RangeError('ZIP archive exceeds max entry count (' + maxEntries + ').');
    }

    var seenNames = new Set();
    var prepared = [];
    var totalDataBytes = 0;
    var localSectionBytes = 0;
    var centralSectionBytes = 0;

    for (var idx = 0; idx < entries.length; idx++) {
      var item = entries[idx] || {};
      var sanitized = sanitizeZipEntryName(item.name, 'file-' + (idx + 1) + '.bin', { preserveDirs: preserveDirs });
      var safeName = dedupe ? dedupeEntryName(sanitized, seenNames) : sanitized;
      var nameBytes = textEncoder.encode(safeName);
      if (nameBytes.byteLength > 65535) {
        throw new RangeError('ZIP entry name exceeds 65535 bytes.');
      }
      var rawData = item.data !== undefined ? item.data : item.bytes;
      var dataBytes = toBytes(rawData);
      totalDataBytes += dataBytes.byteLength;
      if (totalDataBytes > maxBytes) {
        throw new RangeError('ZIP archive exceeds max total size (' + maxBytes + ' bytes).');
      }
      var checksum = crc32(dataBytes);
      var stamp = dosDateTime(item.modifiedAt || cfg.modifiedAt);
      prepared.push({
        nameBytes: nameBytes,
        dataBytes: dataBytes,
        checksum: checksum,
        dosTime: stamp.dosTime,
        dosDate: stamp.dosDate
      });
      localSectionBytes += 30 + nameBytes.byteLength + dataBytes.byteLength;
      centralSectionBytes += 46 + nameBytes.byteLength;
    }

    var totalSize = localSectionBytes + centralSectionBytes + 22;
    if (totalSize > 0xffffffff) {
      throw new RangeError('ZIP archive exceeds 4 GiB non-ZIP64 format limit.');
    }

    var out = new Uint8Array(totalSize);
    var view = new DataView(out.buffer);
    var offset = 0;
    var offsets = [];

    for (var pIdx = 0; pIdx < prepared.length; pIdx++) {
      var p = prepared[pIdx];
      offsets.push(offset);
      view.setUint32(offset + 0, 0x04034b50, true);
      view.setUint16(offset + 4, 20, true);
      view.setUint16(offset + 6, 0x0800, true);
      view.setUint16(offset + 8, 0, true);
      view.setUint16(offset + 10, p.dosTime, true);
      view.setUint16(offset + 12, p.dosDate, true);
      view.setUint32(offset + 14, p.checksum, true);
      view.setUint32(offset + 18, p.dataBytes.byteLength, true);
      view.setUint32(offset + 22, p.dataBytes.byteLength, true);
      view.setUint16(offset + 26, p.nameBytes.byteLength, true);
      view.setUint16(offset + 28, 0, true);
      out.set(p.nameBytes, offset + 30);
      offset += 30 + p.nameBytes.byteLength;
      out.set(p.dataBytes, offset);
      offset += p.dataBytes.byteLength;
    }

    var centralDirOffset = offset;

    for (var cIdx = 0; cIdx < prepared.length; cIdx++) {
      var cp = prepared[cIdx];
      view.setUint32(offset + 0, 0x02014b50, true);
      view.setUint16(offset + 4, 20, true);
      view.setUint16(offset + 6, 20, true);
      view.setUint16(offset + 8, 0x0800, true);
      view.setUint16(offset + 10, 0, true);
      view.setUint16(offset + 12, cp.dosTime, true);
      view.setUint16(offset + 14, cp.dosDate, true);
      view.setUint32(offset + 16, cp.checksum, true);
      view.setUint32(offset + 20, cp.dataBytes.byteLength, true);
      view.setUint32(offset + 24, cp.dataBytes.byteLength, true);
      view.setUint16(offset + 28, cp.nameBytes.byteLength, true);
      view.setUint16(offset + 30, 0, true);
      view.setUint16(offset + 32, 0, true);
      view.setUint16(offset + 34, 0, true);
      view.setUint16(offset + 36, 0, true);
      view.setUint32(offset + 38, 0, true);
      view.setUint32(offset + 42, offsets[cIdx], true);
      out.set(cp.nameBytes, offset + 46);
      offset += 46 + cp.nameBytes.byteLength;
    }

    view.setUint32(offset + 0, 0x06054b50, true);
    view.setUint16(offset + 4, 0, true);
    view.setUint16(offset + 6, 0, true);
    view.setUint16(offset + 8, prepared.length, true);
    view.setUint16(offset + 10, prepared.length, true);
    view.setUint32(offset + 12, centralSectionBytes, true);
    view.setUint32(offset + 16, centralDirOffset, true);
    view.setUint16(offset + 20, 0, true);

    return out;
  }

  /**
   * Build an application/zip Blob in browsers/runtimes with Blob support.
   */
  function zipBlob(entries, opts) {
    if (typeof Blob !== 'function') {
      throw new Error('Blob is not available in this runtime.');
    }
    var bytes = buildZipStore(entries, opts);
    return new Blob([bytes], { type: 'application/zip' });
  }

  var api = {
    MAX_ZIP_ENTRIES: MAX_ZIP_ENTRIES,
    MAX_ZIP_TOTAL_BYTES: MAX_ZIP_TOTAL_BYTES,
    crc32: crc32,
    sanitizeZipEntryName: sanitizeZipEntryName,
    buildZipStore: buildZipStore,
    zipBlob: zipBlob
  };

  if (typeof module === 'object' && module && module.exports) {
    module.exports = api;
  }
  global.SSZip = api;
})(typeof window !== 'undefined' ? window : globalThis);
