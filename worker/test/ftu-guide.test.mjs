import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../..');

test('QR-Gen exposes calm, dismissible, re-openable 3-step FTU guide', () => {
  const indexHtml = readFileSync(resolve(ROOT, 'index.html'), 'utf8');
  const appJs = readFileSync(resolve(ROOT, 'app.js'), 'utf8');

  assert.match(indexHtml, /id="ftuToggleBtn"[^>]*aria-expanded="false"[^>]*aria-controls="ftuGuidePanel"[^>]*>\? Quick guide</);
  assert.match(indexHtml, /id="ftuGuidePanel"[^>]*aria-labelledby="ftuGuideTitle"/);
  assert.match(indexHtml, /id="ftuDismissBtn"[^>]*>Got it</);

  assert.match(indexHtml, /Free in your browser — no account needed\./);
  assert.match(indexHtml, /Paste any link or text/);
  assert.match(indexHtml, /Pick colors, frame &amp; logo/);
  assert.match(indexHtml, /Download crisp vector SVG or PNG/);

  const ftuStart = appJs.indexOf('const FTU_STORAGE_KEY');
  const ftuEnd = appJs.indexOf('// Boot');
  assert.ok(ftuStart > 0 && ftuEnd > ftuStart, 'initFtuGuide block must exist in app.js');
  const ftuBlock = appJs.slice(ftuStart, ftuEnd);

  assert.match(ftuBlock, /ss_ftu_v1:qr-gen/);
  assert.match(ftuBlock, /ev\.key !== 'Escape'/);
  assert.doesNotMatch(ftuBlock, /innerHTML/);
});
