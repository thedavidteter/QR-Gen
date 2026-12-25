import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../..');

test('QR-Gen exposes Brand Kit toolbar, calm ownership badge, and export/import hooks', () => {
  const indexHtml = readFileSync(resolve(ROOT, 'index.html'), 'utf8');
  const appJs = readFileSync(resolve(ROOT, 'app.js'), 'utf8');
  const qrCss = readFileSync(resolve(ROOT, 'qr.css'), 'utf8');

  // Calm ownership badge with exact copy
  assert.match(
    indexHtml,
    /Saved locally · Zero watermarks · Static codes never expire/,
    'Ownership badge copy must be present in index.html',
  );

  // Export and Import Brand Kit controls in designer toolbar
  assert.match(indexHtml, /id="exportBrandKitBtn"[^>]*>Export Brand Kit \(\.json\)</);
  assert.match(indexHtml, /id="importBrandKitBtn"[^>]*>Import Brand Kit</);
  assert.match(indexHtml, /id="importBrandKitFile"[^>]*accept="\.json,application\/json"/);
  assert.match(indexHtml, /id="brandKitStatus"/);

  // localStorage persistence & schema hooks
  assert.match(appJs, /BRAND_KIT_STORAGE_KEY\s*=\s*'qrgen-brand-kit-v1'/);
  assert.match(appJs, /BRAND_KIT_SCHEMA\s*=\s*'qrgen\.brand-kit\/1'/);
  assert.match(appJs, /window\.localStorage\.setItem\(BRAND_KIT_STORAGE_KEY/);
  assert.match(appJs, /window\.localStorage\.getItem\(BRAND_KIT_STORAGE_KEY\)/);

  // Required persisted fields
  for (const field of [
    'colorDark',
    'colorLight',
    'moduleStyle',
    'eyeStyle',
    'headerText',
    'caption',
    'subCaption',
    'contrastGuard',
    'logoBorder',
  ]) {
    assert.match(appJs, new RegExp(`\\b${field}\\b`), `Brand kit must persist ${field}`);
  }

  // Strict import validation & safe DOM updates (no innerHTML in brand kit code)
  const bkStart = appJs.indexOf('const BRAND_KIT_STORAGE_KEY');
  const bkEnd = appJs.indexOf('// ---- Color Palettes ----');
  assert.ok(bkStart > 0 && bkEnd > bkStart, 'Brand kit block must exist in app.js');
  const bkBlock = appJs.slice(bkStart, bkEnd);
  assert.doesNotMatch(bkBlock, /innerHTML/, 'Brand kit code must not use innerHTML');
  assert.match(bkBlock, /HEX_COLOR_RE/, 'Brand kit validation must validate hex colors');
  assert.match(bkBlock, /BRAND_KIT_MAX_BYTES/, 'Brand kit import must enforce file size bound');
  assert.match(bkBlock, /Blob\(\[JSON\.stringify\(payload, null, 2\)\]/, 'Brand kit export must use Blob download');
  assert.match(bkBlock, /qrgen-brand-kit\.json/, 'Brand kit export must name download qrgen-brand-kit.json');

  // Restores before applyUrlPrefill so explicit query params still win
  const bootRestore = appJs.indexOf('restoreBrandKit();');
  const bootPrefill = appJs.indexOf('applyUrlPrefill();');
  assert.ok(bootRestore > 0 && bootPrefill > bootRestore, 'restoreBrandKit must run before applyUrlPrefill');

  // Styling hooks present
  assert.match(qrCss, /\.brand-kit-bar\s*\{/);
  assert.match(qrCss, /\.ownership-badge\s*\{/);
});

test('QR-Gen index.html and brand kit flow contain zero dark patterns', () => {
  const indexHtml = readFileSync(resolve(ROOT, 'index.html'), 'utf8');
  const appJs = readFileSync(resolve(ROOT, 'app.js'), 'utf8');

  const darkPatterns = [
    /limited time offer/i,
    /hurry|act now|last chance|only \d+ left/i,
    /no thanks,?\s*i (hate|don't want)/i,
    /countdown|expires in \d+/i,
    /upgrade to (export|download|remove watermark)/i,
  ];
  for (const re of darkPatterns) {
    assert.doesNotMatch(indexHtml, re, `index.html must not contain dark pattern: ${re}`);
    assert.doesNotMatch(appJs, re, `app.js must not contain dark pattern: ${re}`);
  }
});
