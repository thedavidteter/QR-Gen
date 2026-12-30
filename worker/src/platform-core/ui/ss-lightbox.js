/* ss-lightbox.js — Zero-dependency fullscreen gallery lightbox runtime (MIT).
 * Pure DOM node builder (createElement / textContent only, strict-CSP safe).
 * Uses native <dialog closedby="any"> + SSUI.bindLightDismiss fallback.
 * Exposes window.SSLightbox: { open, create, bind, LIGHTBOX_CSS, injectStyles }.
 */
(function (global) {
  'use strict';

  var STYLE_ID = 'ss-lightbox-css';
  var LIGHTBOX_CSS = [
    'dialog.ss-lb{position:fixed;inset:0;width:100vw;height:100dvh;max-width:none;max-height:none;margin:0;padding:0;border:0;background:rgba(10,9,7,0.95);color:#f4f1ea;display:none;flex-direction:column;overflow:hidden;z-index:1000;opacity:0;transition:opacity .18s ease,overlay .18s,display .18s;transition-behavior:allow-discrete;touch-action:pan-y;}',
    'dialog.ss-lb[open],dialog.ss-lb:open{display:flex;opacity:1;}',
    '@starting-style{dialog.ss-lb[open],dialog.ss-lb:open{opacity:0;}}',
    'dialog.ss-lb:modal{overscroll-behavior:contain;}',
    'dialog.ss-lb::backdrop{overflow:hidden;overscroll-behavior:contain;background:rgba(10,9,7,0.92);}',
    '.ss-lb__top{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px 14px;padding:12px 16px;background:linear-gradient(rgba(10,9,7,0.92),rgba(10,9,7,0.45));z-index:4;flex-shrink:0;}',
    '.ss-lb__meta{display:flex;flex-wrap:wrap;align-items:center;gap:8px 10px;min-width:0;flex:1 1 220px;}',
    '.ss-lb__count{font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:12px;font-weight:700;font-variant-numeric:tabular-nums;color:#f4f1ea;background:rgba(255,255,255,0.12);padding:4px 9px;border-radius:999px;white-space:nowrap;}',
    '.ss-lb__room{font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#ffb074;background:rgba(255,102,0,0.18);border:1px solid rgba(255,102,0,0.42);padding:4px 9px;border-radius:999px;white-space:nowrap;}',
    '.ss-lb__cap{font-size:14px;font-weight:600;color:#f4f1ea;overflow-wrap:anywhere;min-width:0;}',
    '.ss-lb__submeta{font-size:12px;color:#c9c3b6;overflow-wrap:anywhere;min-width:0;}',
    '.ss-lb__actions{display:flex;flex-wrap:wrap;align-items:center;gap:8px;}',
    '.ss-lb__btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:44px;min-width:44px;padding:0 13px;border-radius:999px;border:1px solid rgba(244,241,234,0.24);background:rgba(27,25,21,0.9);color:#f4f1ea;font:600 13px/1 system-ui,-apple-system,sans-serif;text-decoration:none;cursor:pointer;white-space:nowrap;}',
    '.ss-lb__btn:hover{border-color:#ff6600;background:rgba(40,36,30,0.95);}',
    '.ss-lb__btn:focus-visible{outline:2.5px solid #60a5fa;outline-offset:2px;}',
    '.ss-lb__btn.is-active{border-color:#ff6600;background:#ff6600;color:#12110e;}',
    '.ss-lb__btn--save{border-color:#ff6600;background:#ff6600;color:#12110e;}',
    '.ss-lb__btn--save:hover{background:#ff7a1f;border-color:#ff7a1f;}',
    '.ss-lb__btn--close{font-size:22px;padding:0;width:44px;}',
    '.ss-lb__btn[hidden]{display:none;}',
    '.ss-lb__stage{position:relative;flex:1 1 auto;min-height:0;display:flex;align-items:center;justify-content:center;padding:12px 64px;overflow:hidden;touch-action:pan-y;user-select:none;}',
    '.ss-lb.is-zoomed .ss-lb__stage,.ss-lb.is-comparing .ss-lb__stage{touch-action:none;}',
    '.ss-lb__viewport{position:relative;display:flex;align-items:center;justify-content:center;max-width:100%;max-height:100%;transform-origin:center center;transition:transform .16s ease;}',
    '.ss-lb.is-panning .ss-lb__viewport{transition:none;}',
    '.ss-lb__img{display:block;max-width:min(90vw,1400px);max-height:calc(100dvh - 140px);width:auto;height:auto;object-fit:contain;border-radius:4px;background:#000;pointer-events:auto;}',
    '.ss-lb__compare{position:relative;display:none;max-width:min(90vw,1200px);max-height:calc(100dvh - 180px);overflow:hidden;border-radius:6px;border:1px solid rgba(244,241,234,0.22);background:#000;--ss-lb-split:50%;}',
    '.ss-lb.is-comparing .ss-lb__compare{display:block;}',
    '.ss-lb.is-comparing .ss-lb__single{display:none;}',
    '.ss-lb__cmp-before{display:block;max-width:min(90vw,1200px);max-height:calc(100dvh - 180px);width:auto;height:auto;object-fit:contain;}',
    '.ss-lb__cmp-after-wrap{position:absolute;inset:0;clip-path:inset(0 calc(100% - var(--ss-lb-split,50%)) 0 0);}',
    '.ss-lb__cmp-after{display:block;width:100%;height:100%;object-fit:contain;}',
    '.ss-lb__cmp-divider{position:absolute;top:0;bottom:0;left:var(--ss-lb-split,50%);width:2px;background:#ff6600;box-shadow:0 0 0 1px rgba(10,9,7,0.85);pointer-events:none;transform:translateX(-1px);}',
    '.ss-lb__cmp-tag{position:absolute;bottom:10px;padding:3px 8px;border-radius:4px;font:700 11px/1.2 ui-monospace,SFMono-Regular,Menlo,monospace;text-transform:uppercase;letter-spacing:.05em;background:rgba(10,9,7,0.82);color:#f4f1ea;border:1px solid rgba(244,241,234,0.22);pointer-events:none;}',
    '.ss-lb__cmp-tag--before{right:10px;}',
    '.ss-lb__cmp-tag--after{left:10px;border-color:#ff6600;color:#ffb074;}',
    '.ss-lb__cmp-bar{display:none;align-items:center;justify-content:center;gap:12px;padding:8px 16px 14px;background:rgba(10,9,7,0.88);z-index:4;flex-shrink:0;}',
    '.ss-lb.is-comparing .ss-lb__cmp-bar{display:flex;}',
    '.ss-lb__cmp-slider{width:min(360px,62vw);min-height:44px;accent-color:#ff6600;cursor:ew-resize;}',
    '.ss-lb__cmp-pct{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;font-variant-numeric:tabular-nums;min-width:4ch;text-align:right;color:#f4f1ea;}',
    '.ss-lb__nav{position:absolute;top:50%;transform:translateY(-50%);width:46px;height:46px;border-radius:999px;border:1px solid rgba(244,241,234,0.24);background:rgba(27,25,21,0.86);color:#f4f1ea;font:400 28px/1 system-ui,sans-serif;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;z-index:4;}',
    '.ss-lb__nav:hover{border-color:#ff6600;}',
    '.ss-lb__nav:focus-visible{outline:2.5px solid #60a5fa;outline-offset:2px;}',
    '.ss-lb__nav--prev{left:14px;}',
    '.ss-lb__nav--next{right:14px;}',
    '.ss-lb__nav[hidden]{display:none;}',
    '@media (max-width:640px){.ss-lb__stage{padding:8px 12px;}.ss-lb__nav{width:44px;height:44px;font-size:24px;}.ss-lb__nav--prev{left:8px;}.ss-lb__nav--next{right:8px;}}',
    '@media (prefers-reduced-motion:reduce){dialog.ss-lb,.ss-lb__viewport{transition:none;}}'
  ].join('\n');

  function makeEl(tag, className, text) {
    var el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined && text !== null) el.textContent = String(text);
    return el;
  }

  function sanitizeUrl(raw) {
    if (!raw || typeof raw !== 'string') return '';
    var trimmed = raw.trim();
    if (!trimmed || /[\r\n\\\u0000-\u001f]/.test(trimmed)) return '';
    if (trimmed.charAt(0) === '/') {
      return trimmed.charAt(1) === '/' ? '' : trimmed;
    }
    if (/^blob:/i.test(trimmed)) return trimmed;
    var m = /^https?:\/\/([^/?#\s]+)(?:[/?#][^\s]*)?$/i.exec(trimmed);
    if (!m || !m[1] || m[1].indexOf('@') !== -1) return '';
    return trimmed;
  }

  function isImeComposing(event) {
    if (!event) return false;
    var native = event.nativeEvent || event;
    return Boolean(event.isComposing || native.isComposing || event.keyCode === 229 || native.keyCode === 229);
  }

  function isTextInputActive(target) {
    var cur = target;
    while (cur) {
      var tag = cur.tagName ? String(cur.tagName).toUpperCase() : '';
      if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
      if (tag === 'INPUT') {
        return String(cur.type || '').toLowerCase() !== 'range';
      }
      if (cur.isContentEditable === true) return true;
      if (typeof cur.getAttribute === 'function') {
        var ce = cur.getAttribute('contenteditable');
        if (ce !== null && ce !== 'false') return true;
      }
      cur = cur.parentNode || null;
    }
    return false;
  }

  function injectStyles(doc) {
    var d = doc || (typeof document !== 'undefined' ? document : null);
    if (!d || !d.head || typeof d.createElement !== 'function') return null;
    if (typeof d.getElementById === 'function' && d.getElementById(STYLE_ID)) {
      return d.getElementById(STYLE_ID);
    }
    var style = d.createElement('style');
    style.id = STYLE_ID;
    style.textContent = LIGHTBOX_CSS;
    d.head.appendChild(style);
    return style;
  }

  function bindLightDismissWithFallback(dialog) {
    if (global.SSUI && typeof global.SSUI.bindLightDismiss === 'function') {
      return global.SSUI.bindLightDismiss(dialog);
    }
    if (!dialog || typeof dialog.addEventListener !== 'function') return function () {};
    if (typeof HTMLDialogElement !== 'undefined' && 'closedBy' in HTMLDialogElement.prototype) {
      return function () {};
    }
    var pressedOutside = false;
    function isOutside(e) {
      if (typeof dialog.getBoundingClientRect !== 'function') return false;
      var r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    }
    function onDown(e) { pressedOutside = dialog.open && isOutside(e); }
    function onUp(e) {
      if (pressedOutside && dialog.open && isOutside(e) && typeof dialog.close === 'function') {
        dialog.close();
      }
      pressedOutside = false;
    }
    dialog.addEventListener('pointerdown', onDown);
    dialog.addEventListener('pointerup', onUp);
    return function () {
      if (typeof dialog.removeEventListener === 'function') {
        dialog.removeEventListener('pointerdown', onDown);
        dialog.removeEventListener('pointerup', onUp);
      }
    };
  }

  function normalizeItem(raw, idx) {
    var it = raw && typeof raw === 'object' ? raw : {};
    var src = sanitizeUrl(it.src || it.url || '');
    var fullSrc = sanitizeUrl(it.fullSrc || '');
    var thumbSrc = sanitizeUrl(it.thumbSrc || '');
    var afterSrc = sanitizeUrl(it.afterSrc || '');
    var displaySrc = src || fullSrc || thumbSrc;
    var downloadUrl = it.downloadUrl === false ? '' : sanitizeUrl(it.downloadUrl || fullSrc || src);
    var floorplanUrl = sanitizeUrl(it.floorplanUrl || '');
    return {
      id: it.id !== undefined && it.id !== null ? String(it.id) : String(idx),
      src: src,
      fullSrc: fullSrc,
      thumbSrc: thumbSrc,
      displaySrc: displaySrc,
      afterSrc: afterSrc,
      beforeLabel: it.beforeLabel ? String(it.beforeLabel) : 'Before',
      afterLabel: it.afterLabel ? String(it.afterLabel) : 'After',
      alt: String(it.alt || it.caption || it.title || it.room || ('Photo ' + (idx + 1))),
      caption: it.caption ? String(it.caption) : '',
      title: it.title ? String(it.title) : '',
      room: it.room ? String(it.room) : '',
      meta: it.meta ? String(it.meta) : '',
      isPortrait: Boolean(it.isPortrait),
      downloadUrl: downloadUrl,
      downloadName: it.downloadName ? String(it.downloadName) : '',
      favorite: it.favorite === undefined ? undefined : Boolean(it.favorite),
      floorplanUrl: floorplanUrl,
      data: it.data,
      raw: it
    };
  }

  function create(options) {
    if (typeof document === 'undefined' || !document || typeof document.createElement !== 'function') {
      return null;
    }
    var opts = options || {};
    if (opts.injectCss !== false) {
      injectStyles(document);
    }

    var hooks = opts.hooks || {};
    var items = Array.isArray(opts.items) ? opts.items.map(normalizeItem) : [];
    var currentIndex = 0;
    var isOpen = false;
    var comparing = false;
    var autoCompare = Boolean(opts.startCompare);
    var splitPct = 50;
    var zoom = 1;
    var panX = 0;
    var panY = 0;
    var previousFocus = null;
    var cleanupDismiss = function () {};
    var destroyed = false;

    var touchStartX = null;
    var touchStartY = null;
    var touchMoved = false;
    var pinchStartDist = null;
    var pinchStartZoom = 1;
    var lastTapTime = 0;
    var lastTapX = 0;
    var lastTapY = 0;
    var panStartX = null;
    var panStartY = null;
    var panOriginX = 0;
    var panOriginY = 0;
    var suppressBackdropClick = false;

    var dialog = makeEl('dialog', 'ss-lb');
    dialog.setAttribute('closedby', 'any');
    dialog.setAttribute('aria-label', opts.ariaLabel ? String(opts.ariaLabel) : 'Photo viewer');

    var topBar = makeEl('div', 'ss-lb__top');
    var metaWrap = makeEl('div', 'ss-lb__meta');
    var countEl = makeEl('span', 'ss-lb__count ss-tabular', '0 / 0');
    var roomEl = makeEl('span', 'ss-lb__room');
    roomEl.hidden = true;
    var capEl = makeEl('span', 'ss-lb__cap');
    capEl.hidden = true;
    var subMetaEl = makeEl('span', 'ss-lb__submeta');
    subMetaEl.hidden = true;
    metaWrap.appendChild(countEl);
    metaWrap.appendChild(roomEl);
    metaWrap.appendChild(capEl);
    metaWrap.appendChild(subMetaEl);

    var actionsWrap = makeEl('div', 'ss-lb__actions');

    var zoomOutBtn = makeEl('button', 'ss-lb__btn ss-lb__btn--zoom-out', '\u2212');
    zoomOutBtn.type = 'button';
    zoomOutBtn.setAttribute('aria-label', 'Zoom out');

    var zoomResetBtn = makeEl('button', 'ss-lb__btn ss-lb__btn--zoom-reset ss-tabular', '100%');
    zoomResetBtn.type = 'button';
    zoomResetBtn.setAttribute('aria-label', 'Reset zoom');

    var zoomInBtn = makeEl('button', 'ss-lb__btn ss-lb__btn--zoom-in', '+');
    zoomInBtn.type = 'button';
    zoomInBtn.setAttribute('aria-label', 'Zoom in');

    var compareBtn = makeEl('button', 'ss-lb__btn ss-lb__btn--compare', 'Compare');
    compareBtn.type = 'button';
    compareBtn.setAttribute('aria-pressed', 'false');
    compareBtn.hidden = true;

    var favBtn = makeEl('button', 'ss-lb__btn ss-lb__btn--fav', '\u2661 Favorite');
    favBtn.type = 'button';
    favBtn.setAttribute('aria-pressed', 'false');
    favBtn.hidden = true;

    var editBtn = makeEl('button', 'ss-lb__btn ss-lb__btn--edit', 'Request Edit');
    editBtn.type = 'button';
    editBtn.hidden = true;

    var fpBtn = makeEl('button', 'ss-lb__btn ss-lb__btn--floorplan', 'Floorplan');
    fpBtn.type = 'button';
    fpBtn.hidden = true;

    var origBtn = makeEl('button', 'ss-lb__btn ss-lb__btn--original', 'Open Original');
    origBtn.type = 'button';
    origBtn.hidden = true;

    var saveLink = makeEl('a', 'ss-lb__btn ss-lb__btn--save', 'Save');
    saveLink.setAttribute('download', '');
    saveLink.hidden = true;

    var closeBtn = makeEl('button', 'ss-lb__btn ss-lb__btn--close', '\u00d7');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', 'Close viewer');

    actionsWrap.appendChild(zoomOutBtn);
    actionsWrap.appendChild(zoomResetBtn);
    actionsWrap.appendChild(zoomInBtn);
    actionsWrap.appendChild(compareBtn);
    actionsWrap.appendChild(favBtn);
    actionsWrap.appendChild(editBtn);
    actionsWrap.appendChild(fpBtn);
    actionsWrap.appendChild(origBtn);
    actionsWrap.appendChild(saveLink);
    actionsWrap.appendChild(closeBtn);

    topBar.appendChild(metaWrap);
    topBar.appendChild(actionsWrap);

    var stage = makeEl('div', 'ss-lb__stage');
    var prevBtn = makeEl('button', 'ss-lb__nav ss-lb__nav--prev', '\u2039');
    prevBtn.type = 'button';
    prevBtn.setAttribute('aria-label', 'Previous photo');

    var viewport = makeEl('div', 'ss-lb__viewport');
    var singleImg = makeEl('img', 'ss-lb__img ss-lb__single');
    singleImg.alt = '';

    var compareWrap = makeEl('div', 'ss-lb__compare');
    var beforeImg = makeEl('img', 'ss-lb__cmp-before');
    beforeImg.alt = '';
    var afterLayer = makeEl('div', 'ss-lb__cmp-after-wrap');
    var afterImg = makeEl('img', 'ss-lb__cmp-after');
    afterImg.alt = '';
    afterLayer.appendChild(afterImg);
    var dividerEl = makeEl('div', 'ss-lb__cmp-divider');
    dividerEl.setAttribute('aria-hidden', 'true');
    var afterTag = makeEl('span', 'ss-lb__cmp-tag ss-lb__cmp-tag--after', 'After');
    var beforeTag = makeEl('span', 'ss-lb__cmp-tag ss-lb__cmp-tag--before', 'Before');
    compareWrap.appendChild(beforeImg);
    compareWrap.appendChild(afterLayer);
    compareWrap.appendChild(dividerEl);
    compareWrap.appendChild(afterTag);
    compareWrap.appendChild(beforeTag);

    viewport.appendChild(singleImg);
    viewport.appendChild(compareWrap);

    var nextBtn = makeEl('button', 'ss-lb__nav ss-lb__nav--next', '\u203a');
    nextBtn.type = 'button';
    nextBtn.setAttribute('aria-label', 'Next photo');

    stage.appendChild(prevBtn);
    stage.appendChild(viewport);
    stage.appendChild(nextBtn);

    var cmpBar = makeEl('div', 'ss-lb__cmp-bar');
    var cmpSlider = document.createElement('input');
    cmpSlider.className = 'ss-lb__cmp-slider';
    cmpSlider.type = 'range';
    cmpSlider.min = '0';
    cmpSlider.max = '100';
    cmpSlider.value = '50';
    cmpSlider.setAttribute('aria-label', 'Before and after split position');
    var cmpPct = makeEl('span', 'ss-lb__cmp-pct ss-tabular', '50%');
    cmpBar.appendChild(cmpSlider);
    cmpBar.appendChild(cmpPct);

    dialog.appendChild(topBar);
    dialog.appendChild(stage);
    dialog.appendChild(cmpBar);

    function clampZoom(z) {
      var num = Number(z);
      if (!Number.isFinite(num)) return 1;
      return Math.max(1, Math.min(4, Math.round(num * 100) / 100));
    }

    function applyTransform() {
      if (zoom <= 1) {
        zoom = 1;
        panX = 0;
        panY = 0;
      } else {
        var maxPan = Math.round((zoom - 1) * 480);
        panX = Math.max(-maxPan, Math.min(maxPan, panX));
        panY = Math.max(-maxPan, Math.min(maxPan, panY));
      }
      if (dialog.classList) dialog.classList.toggle('is-zoomed', zoom > 1);
      if (viewport.style) {
        viewport.style.transform = zoom === 1 && panX === 0 && panY === 0
          ? ''
          : 'translate3d(' + panX + 'px,' + panY + 'px,0) scale(' + zoom + ')';
      }
      zoomResetBtn.textContent = Math.round(zoom * 100) + '%';
    }

    function setZoom(nextZoom) {
      zoom = clampZoom(nextZoom);
      applyTransform();
      return zoom;
    }

    function resetZoom() {
      zoom = 1;
      panX = 0;
      panY = 0;
      applyTransform();
    }

    function setCompareSplit(pct) {
      var clamped = Math.max(0, Math.min(100, Math.round(Number(pct) || 0)));
      splitPct = clamped;
      cmpSlider.value = String(clamped);
      cmpPct.textContent = clamped + '%';
      if (compareWrap.style && typeof compareWrap.style.setProperty === 'function') {
        compareWrap.style.setProperty('--ss-lb-split', clamped + '%');
      } else if (compareWrap.style) {
        compareWrap.style['--ss-lb-split'] = clamped + '%';
      }
    }

    function setCompare(active) {
      var item = items[currentIndex] || null;
      var next = Boolean(active) && Boolean(item && item.afterSrc);
      comparing = next;
      if (dialog.classList) dialog.classList.toggle('is-comparing', next);
      compareBtn.classList.toggle('is-active', next);
      compareBtn.setAttribute('aria-pressed', next ? 'true' : 'false');
      if (next) {
        resetZoom();
        setCompareSplit(splitPct);
      }
    }

    function syncFavButton(item) {
      var showFav = Boolean(
        typeof hooks.onFavorite === 'function' ||
        opts.showFavorite === true ||
        (item && item.favorite !== undefined)
      );
      favBtn.hidden = !showFav;
      if (!showFav) return;
      var on = Boolean(item && item.favorite);
      favBtn.classList.toggle('is-active', on);
      favBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
      favBtn.textContent = on ? '\u2665 Favorited' : '\u2661 Favorite';
    }

    function renderCurrent() {
      if (!items.length) {
        countEl.textContent = '0 / 0';
        roomEl.hidden = true;
        capEl.hidden = true;
        subMetaEl.hidden = true;
        singleImg.src = '';
        singleImg.alt = '';
        prevBtn.hidden = true;
        nextBtn.hidden = true;
        compareBtn.hidden = true;
        favBtn.hidden = true;
        editBtn.hidden = true;
        fpBtn.hidden = true;
        origBtn.hidden = true;
        saveLink.hidden = true;
        setCompare(false);
        return;
      }

      if (currentIndex < 0) currentIndex = items.length - 1;
      if (currentIndex >= items.length) currentIndex = 0;

      var item = items[currentIndex];
      countEl.textContent = (currentIndex + 1) + ' / ' + items.length;

      if (item.room) {
        roomEl.textContent = item.room;
        roomEl.hidden = false;
      } else {
        roomEl.textContent = '';
        roomEl.hidden = true;
      }

      var captionText = item.title && item.caption && item.title !== item.caption
        ? item.title + ' \u2014 ' + item.caption
        : (item.caption || item.title || '');
      if (captionText) {
        capEl.textContent = captionText;
        capEl.hidden = false;
      } else {
        capEl.textContent = '';
        capEl.hidden = true;
      }

      if (item.meta) {
        subMetaEl.textContent = item.meta;
        subMetaEl.hidden = false;
      } else {
        subMetaEl.textContent = '';
        subMetaEl.hidden = true;
      }

      singleImg.src = item.displaySrc;
      singleImg.alt = item.alt;
      if (dialog.classList) dialog.classList.toggle('is-portrait', Boolean(item.isPortrait));

      if (item.afterSrc) {
        beforeImg.src = item.src || item.displaySrc;
        beforeImg.alt = item.alt;
        afterImg.src = item.afterSrc;
        afterImg.alt = item.alt + ' (after)';
        beforeTag.textContent = item.beforeLabel;
        afterTag.textContent = item.afterLabel;
        compareBtn.hidden = false;
        setCompare(comparing || autoCompare);
      } else {
        compareBtn.hidden = true;
        setCompare(false);
      }

      syncFavButton(item);
      editBtn.hidden = typeof hooks.onEditRequest !== 'function';

      var fpHref = item.floorplanUrl || sanitizeUrl(opts.floorplanUrl || '');
      fpBtn.hidden = !(typeof hooks.onFloorplanJump === 'function' || fpHref);

      var origSrc = item.fullSrc && item.fullSrc !== item.displaySrc ? item.fullSrc : (item.fullSrc || '');
      origBtn.hidden = !(
        typeof hooks.onOpenOriginal === 'function' ||
        (origSrc && opts.showOriginal !== false && item.fullSrc && item.fullSrc !== item.src)
      );

      if (item.downloadUrl && opts.showSave !== false) {
        saveLink.href = item.downloadUrl;
        saveLink.setAttribute('href', item.downloadUrl);
        if (item.downloadName) {
          saveLink.setAttribute('download', item.downloadName);
        } else {
          saveLink.setAttribute('download', '');
        }
        saveLink.hidden = false;
      } else {
        saveLink.removeAttribute('href');
        saveLink.hidden = true;
      }

      var multi = items.length > 1;
      prevBtn.hidden = !multi;
      nextBtn.hidden = !multi;
    }

    function goTo(index) {
      if (!items.length) return;
      var len = items.length;
      currentIndex = ((Number(index) || 0) % len + len) % len;
      resetZoom();
      comparing = Boolean(autoCompare && items[currentIndex] && items[currentIndex].afterSrc);
      renderCurrent();
      if (typeof hooks.onChange === 'function') {
        hooks.onChange(items[currentIndex], currentIndex, controller);
      }
    }

    function next() { goTo(currentIndex + 1); }
    function prev() { goTo(currentIndex - 1); }

    function toggleFavorite() {
      var item = items[currentIndex];
      if (!item) return;
      var prevFav = Boolean(item.favorite);
      var nextFav = !prevFav;
      item.favorite = nextFav;
      syncFavButton(item);
      if (typeof hooks.onFavorite === 'function') {
        try {
          var res = hooks.onFavorite(item, currentIndex, nextFav, controller);
          if (res && typeof res.then === 'function') {
            res.then(function (confirmed) {
              if (confirmed === false) {
                item.favorite = prevFav;
                syncFavButton(item);
              }
            }).catch(function () {
              item.favorite = prevFav;
              syncFavButton(item);
            });
          } else if (res === false) {
            item.favorite = prevFav;
            syncFavButton(item);
          }
        } catch (err) {
          item.favorite = prevFav;
          syncFavButton(item);
        }
      }
    }

    function open(startIndexOrOpts) {
      if (destroyed) return controller;
      if (startIndexOrOpts && typeof startIndexOrOpts === 'object') {
        if (Array.isArray(startIndexOrOpts.items)) {
          items = startIndexOrOpts.items.map(normalizeItem);
        }
        if (startIndexOrOpts.hooks && typeof startIndexOrOpts.hooks === 'object') {
          hooks = startIndexOrOpts.hooks;
        }
        if (startIndexOrOpts.startIndex !== undefined) {
          currentIndex = Number(startIndexOrOpts.startIndex) || 0;
        }
        if (startIndexOrOpts.startCompare !== undefined) {
          autoCompare = Boolean(startIndexOrOpts.startCompare);
        }
        comparing = Boolean(autoCompare);
      } else if (startIndexOrOpts !== undefined) {
        currentIndex = Number(startIndexOrOpts) || 0;
        comparing = Boolean(autoCompare);
      }

      if (!items.length) return controller;

      resetZoom();
      renderCurrent();

      if (!dialog.parentNode && document.body && typeof document.body.appendChild === 'function') {
        document.body.appendChild(dialog);
      }

      if (!isOpen) {
        previousFocus = document.activeElement || null;
        isOpen = true;
        cleanupDismiss = bindLightDismissWithFallback(dialog);
        if (typeof document.addEventListener === 'function') {
          document.addEventListener('keydown', onKeyDown);
        }
        if (typeof dialog.showModal === 'function') {
          if (!dialog.open) dialog.showModal();
        } else {
          dialog.open = true;
          dialog.setAttribute('open', '');
        }
        if (typeof closeBtn.focus === 'function') {
          try { closeBtn.focus(); } catch (e) {}
        }
        if (typeof hooks.onOpen === 'function') {
          hooks.onOpen(items[currentIndex], currentIndex, controller);
        }
      }
      return controller;
    }

    function finishClose() {
      if (!isOpen) return;
      isOpen = false;
      cleanupDismiss();
      cleanupDismiss = function () {};
      if (typeof document.removeEventListener === 'function') {
        document.removeEventListener('keydown', onKeyDown);
      }
      resetZoom();
      setCompare(false);
      if (dialog.parentNode && typeof dialog.parentNode.removeChild === 'function') {
        dialog.parentNode.removeChild(dialog);
      }
      try {
        if (previousFocus && typeof previousFocus.focus === 'function') {
          previousFocus.focus();
        }
      } catch (e) {}
      previousFocus = null;
      if (typeof hooks.onClose === 'function') {
        hooks.onClose(controller);
      }
    }

    function close() {
      if (!isOpen) return controller;
      if (typeof dialog.close === 'function' && dialog.open) {
        dialog.close();
      } else {
        dialog.open = false;
        dialog.removeAttribute('open');
      }
      finishClose();
      return controller;
    }

    function onKeyDown(e) {
      if (!isOpen || !e || isImeComposing(e)) return;
      if (e.key === 'Escape' || e.key === 'Esc') {
        if (typeof e.preventDefault === 'function') e.preventDefault();
        close();
        return;
      }
      if (isTextInputActive(e.target)) return;
      var inRange = e.target && String(e.target.tagName || '').toUpperCase() === 'INPUT' &&
        String(e.target.type || '').toLowerCase() === 'range';
      if (e.key === 'ArrowLeft' && !inRange) {
        if (typeof e.preventDefault === 'function') e.preventDefault();
        prev();
      } else if (e.key === 'ArrowRight' && !inRange) {
        if (typeof e.preventDefault === 'function') e.preventDefault();
        next();
      } else if (e.key === '+' || e.key === '=') {
        if (typeof e.preventDefault === 'function') e.preventDefault();
        setZoom(zoom + 0.5);
      } else if (e.key === '-' || e.key === '_') {
        if (typeof e.preventDefault === 'function') e.preventDefault();
        setZoom(zoom - 0.5);
      } else if (e.key === '0') {
        if (typeof e.preventDefault === 'function') e.preventDefault();
        resetZoom();
      }
    }

    singleImg.addEventListener('load', function () {
      var item = items[currentIndex];
      if (!item) return;
      if (singleImg.naturalHeight > singleImg.naturalWidth) {
        item.isPortrait = true;
        if (dialog.classList) dialog.classList.add('is-portrait');
      }
    });

    closeBtn.addEventListener('click', close);
    prevBtn.addEventListener('click', function (e) { if (e && e.stopPropagation) e.stopPropagation(); prev(); });
    nextBtn.addEventListener('click', function (e) { if (e && e.stopPropagation) e.stopPropagation(); next(); });
    zoomInBtn.addEventListener('click', function () { setZoom(zoom + 0.5); });
    zoomOutBtn.addEventListener('click', function () { setZoom(zoom - 0.5); });
    zoomResetBtn.addEventListener('click', resetZoom);
    compareBtn.addEventListener('click', function () { setCompare(!comparing); });
    favBtn.addEventListener('click', toggleFavorite);

    editBtn.addEventListener('click', function () {
      if (typeof hooks.onEditRequest === 'function' && items[currentIndex]) {
        hooks.onEditRequest(items[currentIndex], currentIndex, controller);
      }
    });
    fpBtn.addEventListener('click', function () {
      var item = items[currentIndex];
      if (!item) return;
      if (typeof hooks.onFloorplanJump === 'function') {
        hooks.onFloorplanJump(item, currentIndex, controller);
        return;
      }
      var fpHref = item.floorplanUrl || sanitizeUrl(opts.floorplanUrl || '');
      if (fpHref && typeof global.open === 'function') {
        global.open(fpHref, '_blank', 'noopener,noreferrer');
      }
    });
    origBtn.addEventListener('click', function () {
      var item = items[currentIndex];
      if (!item) return;
      if (typeof hooks.onOpenOriginal === 'function') {
        hooks.onOpenOriginal(item, currentIndex, controller);
        return;
      }
      var href = item.fullSrc || item.displaySrc;
      if (href && typeof global.open === 'function') {
        global.open(href, '_blank', 'noopener,noreferrer');
      }
    });

    cmpSlider.addEventListener('input', function () {
      setCompareSplit(cmpSlider.value);
    });

    stage.addEventListener('click', function (e) {
      if (suppressBackdropClick) {
        suppressBackdropClick = false;
        return;
      }
      if (!e) return;
      if (e.target === stage || e.target === dialog) {
        close();
      }
    });

    stage.addEventListener('dblclick', function (e) {
      if (comparing) return;
      if (e && (e.target === singleImg || e.target === viewport)) {
        if (zoom > 1) resetZoom();
        else setZoom(2);
      }
    });

    stage.addEventListener('wheel', function (e) {
      if (!isOpen || comparing || !e) return;
      if (opts.wheelZoom === false) return;
      var dy = Number(e.deltaY || 0);
      if (!dy) return;
      if (typeof e.preventDefault === 'function') e.preventDefault();
      setZoom(zoom + (dy < 0 ? 0.25 : -0.25));
    }, { passive: false });

    stage.addEventListener('pointerdown', function (e) {
      if (!e || e.pointerType === 'touch') return;
      if (zoom <= 1 || comparing) return;
      if (e.target !== singleImg && e.target !== viewport) return;
      panStartX = e.clientX;
      panStartY = e.clientY;
      panOriginX = panX;
      panOriginY = panY;
      if (dialog.classList) dialog.classList.add('is-panning');
    });

    stage.addEventListener('pointermove', function (e) {
      if (!e || panStartX === null || panStartY === null) return;
      var dx = e.clientX - panStartX;
      var dy = e.clientY - panStartY;
      if (Math.abs(dx) > 4 || Math.abs(dy) > 4) suppressBackdropClick = true;
      panX = panOriginX + dx;
      panY = panOriginY + dy;
      applyTransform();
    });

    function stopMousePan() {
      panStartX = null;
      panStartY = null;
      if (dialog.classList) dialog.classList.remove('is-panning');
    }
    stage.addEventListener('pointerup', stopMousePan);
    stage.addEventListener('pointercancel', stopMousePan);

    stage.addEventListener('touchstart', function (e) {
      if (!e || !e.touches) return;
      touchMoved = false;
      if (e.touches.length === 2) {
        pinchStartDist = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY
        );
        pinchStartZoom = zoom;
        touchStartX = null;
        touchStartY = null;
      } else if (e.touches.length === 1) {
        pinchStartDist = null;
        touchStartX = e.touches[0].clientX;
        touchStartY = e.touches[0].clientY;
        panOriginX = panX;
        panOriginY = panY;
      }
    }, { passive: true });

    stage.addEventListener('touchmove', function (e) {
      if (!e || !e.touches) return;
      if (e.touches.length === 2 && pinchStartDist && !comparing) {
        touchMoved = true;
        var dist = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY
        );
        if (pinchStartDist > 0) {
          setZoom(pinchStartZoom * (dist / pinchStartDist));
        }
      } else if (e.touches.length === 1 && touchStartX !== null && zoom > 1 && !comparing) {
        touchMoved = true;
        panX = panOriginX + (e.touches[0].clientX - touchStartX);
        panY = panOriginY + (e.touches[0].clientY - touchStartY);
        applyTransform();
      }
    }, { passive: true });

    stage.addEventListener('touchend', function (e) {
      if (!e) return;
      if (pinchStartDist !== null && (!e.touches || e.touches.length < 2)) {
        pinchStartDist = null;
      }
      if (touchStartX === null || !e.changedTouches || !e.changedTouches.length) return;
      var endX = e.changedTouches[0].clientX;
      var endY = e.changedTouches[0].clientY;
      var dx = endX - touchStartX;
      var dy = endY - (touchStartY !== null ? touchStartY : endY);
      touchStartX = null;
      touchStartY = null;

      if (zoom <= 1 && !comparing && Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) {
        if (dx < 0) next();
        else prev();
        return;
      }

      if (!touchMoved && Math.abs(dx) < 16 && Math.abs(dy) < 16 && !comparing) {
        var now = Date.now();
        if (now - lastTapTime <= 300 && Math.hypot(endX - lastTapX, endY - lastTapY) <= 28) {
          lastTapTime = 0;
          if (zoom > 1) resetZoom();
          else setZoom(2);
        } else {
          lastTapTime = now;
          lastTapX = endX;
          lastTapY = endY;
        }
      }
    }, { passive: true });

    dialog.addEventListener('cancel', function (e) {
      if (e && typeof e.preventDefault === 'function') e.preventDefault();
      close();
    });
    dialog.addEventListener('close', function () {
      finishClose();
    });

    var controller = {
      dialog: dialog,
      open: open,
      close: close,
      next: next,
      prev: prev,
      goTo: goTo,
      setItems: function (nextItems, nextIndex) {
        items = Array.isArray(nextItems) ? nextItems.map(normalizeItem) : [];
        if (nextIndex !== undefined) currentIndex = Number(nextIndex) || 0;
        renderCurrent();
      },
      setZoom: setZoom,
      resetZoom: resetZoom,
      setCompare: setCompare,
      setCompareSplit: setCompareSplit,
      toggleFavorite: toggleFavorite,
      getState: function () {
        return {
          open: isOpen,
          index: currentIndex,
          total: items.length,
          zoom: zoom,
          panX: panX,
          panY: panY,
          comparing: comparing,
          splitPct: splitPct,
          item: items[currentIndex] || null
        };
      },
      destroy: function () {
        close();
        destroyed = true;
      }
    };

    return controller;
  }

  function open(options) {
    var cfg = options || {};
    var ctrl = create(cfg);
    if (!ctrl) return null;
    ctrl.open(cfg.startIndex !== undefined ? cfg.startIndex : 0);
    return ctrl;
  }

  function isElementHidden(el) {
    var cur = el;
    while (cur && cur.nodeType !== 9) {
      if (cur.hidden === true) return true;
      if (typeof cur.getAttribute === 'function') {
        if (cur.getAttribute('hidden') !== null) return true;
        if (cur.getAttribute('data-ss-hidden') === 'true') return true;
      }
      if (cur.style && cur.style.display === 'none') return true;
      cur = cur.parentNode || null;
    }
    return false;
  }

  function findAttr(node, names) {
    for (var i = 0; i < names.length; i++) {
      if (node && typeof node.getAttribute === 'function') {
        var val = node.getAttribute(names[i]);
        if (val !== null && val !== '') return val;
      }
    }
    return '';
  }

  function extractDomItem(img, idx) {
    var card = img && typeof img.closest === 'function'
      ? img.closest('[data-ss-card], figure, .card, .ph-card, .vault-item, .ss-gal-card')
      : null;
    var host = card || img;
    var link = img && typeof img.closest === 'function' ? img.closest('a[href]') : null;
    var capNode = card && typeof card.querySelector === 'function'
      ? card.querySelector('.cap, .ss-gal-card__cap, figcaption .ss-gal-cap, [data-ss-caption]')
      : null;

    var src = findAttr(host, ['data-src', 'data-view']) ||
      findAttr(img, ['data-src', 'data-view']) ||
      (img && (img.currentSrc || img.src)) ||
      (link && link.getAttribute ? link.getAttribute('href') : '') ||
      '';
    var fullSrc = findAttr(host, ['data-full-src']) || findAttr(img, ['data-full-src']) || '';
    var afterSrc = findAttr(host, ['data-after-src']) || findAttr(img, ['data-after-src']) || '';
    var dlUrl = findAttr(host, ['data-download-url', 'data-dl']) || findAttr(img, ['data-download-url', 'data-dl']) || '';
    var dlName = findAttr(host, ['data-download-name']) || findAttr(img, ['data-download-name']) || '';
    var room = findAttr(host, ['data-room', 'data-label', 'data-sec', 'data-category']) || '';
    var caption = findAttr(host, ['data-caption', 'data-cap']) || (capNode ? capNode.textContent : '') || (img && img.alt) || '';
    var title = findAttr(host, ['data-title']) || '';
    var meta = findAttr(host, ['data-meta']) || '';
    var idAttr = findAttr(host, ['data-id', 'data-idx']) || String(idx);
    var favRaw = findAttr(host, ['data-favorite']);
    var hasFav = favRaw === 'true' || Boolean(host && host.classList && (host.classList.contains('is-selected') || host.classList.contains('starred')));
    var portrait = Boolean(
      (host && host.classList && host.classList.contains('is-portrait')) ||
      (img && img.naturalHeight > img.naturalWidth)
    );

    return {
      id: idAttr,
      src: src,
      fullSrc: fullSrc,
      thumbSrc: (img && img.src) || '',
      afterSrc: afterSrc,
      alt: (img && img.alt) || caption || title || room || ('Photo ' + (idx + 1)),
      caption: caption,
      title: title,
      room: room,
      meta: meta,
      isPortrait: portrait,
      downloadUrl: dlUrl || fullSrc || src,
      downloadName: dlName,
      favorite: favRaw !== '' || (host && host.classList && (host.classList.contains('is-selected') || host.classList.contains('starred'))) ? hasFav : undefined,
      floorplanUrl: findAttr(host, ['data-floorplan-url']) || '',
      data: { element: host, img: img }
    };
  }

  function collectContainerItems(container) {
    if (!container || typeof container.querySelectorAll !== 'function') return [];
    var imgs = container.querySelectorAll('img');
    var items = [];
    for (var i = 0; i < imgs.length; i++) {
      var img = imgs[i];
      var card = typeof img.closest === 'function'
        ? img.closest('[data-ss-card], figure, .card, .ph-card, .vault-item, .ss-gal-card')
        : null;
      if (isElementHidden(card || img)) continue;
      items.push(extractDomItem(img, items.length));
    }
    return items;
  }

  function bind(rootOrOptions, maybeOptions) {
    var root = null;
    var opts = {};
    if (rootOrOptions && typeof rootOrOptions === 'object' && rootOrOptions.nodeType === undefined && !rootOrOptions.querySelectorAll) {
      opts = rootOrOptions;
      root = typeof opts.root === 'string'
        ? (document.querySelector ? document.querySelector(opts.root) : null)
        : (opts.root || (typeof document !== 'undefined' ? document : null));
    } else {
      opts = maybeOptions || {};
      if (typeof rootOrOptions === 'string') {
        root = typeof document !== 'undefined' && document.querySelector ? document.querySelector(rootOrOptions) : null;
      } else {
        root = rootOrOptions || (typeof document !== 'undefined' ? document : null);
      }
    }
    if (!root || typeof root.addEventListener !== 'function') return function () {};

    var ctrl = null;

    function resolveScopeContainer(trigger) {
      if (trigger && typeof trigger.closest === 'function') {
        var direct = trigger.closest('[data-ss-lightbox]');
        if (direct) return direct;
      }
      if (root && typeof root.querySelector === 'function') {
        var first = root.querySelector('[data-ss-lightbox]');
        if (first) return first;
      }
      return root;
    }

    function openItems(items, startIndex) {
      if (!items.length) return;
      if (!ctrl) {
        ctrl = create({
          items: items,
          hooks: opts.hooks || {},
          ariaLabel: opts.ariaLabel,
          floorplanUrl: opts.floorplanUrl,
          showFavorite: opts.showFavorite,
          showOriginal: opts.showOriginal,
          showSave: opts.showSave,
          wheelZoom: opts.wheelZoom,
          injectCss: opts.injectCss
        });
      }
      if (ctrl) ctrl.open({ items: items, startIndex: startIndex, hooks: opts.hooks || {} });
    }

    function onClick(e) {
      if (!e || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      var target = e.target;
      if (!target || typeof target.closest !== 'function') return;
      if (target.closest('[data-ss-lb-ignore]')) return;

      var openTrigger = target.closest('[data-open-lb]');
      if (openTrigger) {
        if (typeof e.preventDefault === 'function') e.preventDefault();
        var container = resolveScopeContainer(openTrigger);
        var list = collectContainerItems(container);
        if (!list.length) return;
        var token = openTrigger.getAttribute('data-open-lb') || '';
        var idx = 0;
        if (/^\d+$/.test(token)) {
          idx = Number(token);
        } else if (token) {
          for (var i = 0; i < list.length; i++) {
            if (list[i].id === token) { idx = i; break; }
          }
        }
        openItems(list, idx);
        return;
      }

      var img = null;
      if (target.closest('[data-ss-lightbox]')) {
        if (target.tagName === 'IMG') {
          img = target;
        } else {
          var anchor = target.closest('a');
          if (anchor && anchor.closest('[data-ss-lightbox]') && !anchor.hasAttribute('download') && typeof anchor.querySelector === 'function') {
            img = anchor.querySelector('img');
          }
        }
      }
      if (img) {
        if (typeof e.preventDefault === 'function') e.preventDefault();
        var scope = img.closest('[data-ss-lightbox]');
        var scopedItems = collectContainerItems(scope);
        var startIdx = 0;
        for (var j = 0; j < scopedItems.length; j++) {
          if (scopedItems[j].data && scopedItems[j].data.img === img) {
            startIdx = j;
            break;
          }
        }
        openItems(scopedItems, startIdx);
      }
    }

    root.addEventListener('click', onClick);
    return function unbind() {
      if (typeof root.removeEventListener === 'function') {
        root.removeEventListener('click', onClick);
      }
      if (ctrl) {
        ctrl.destroy();
        ctrl = null;
      }
    };
  }

  var autoBound = false;
  function maybeAutoBind() {
    if (autoBound || typeof document === 'undefined' || !document || typeof document.querySelector !== 'function') return;
    if (document.querySelector('[data-ss-lightbox], [data-open-lb]')) {
      autoBound = true;
      bind(document);
    }
  }

  if (typeof document !== 'undefined' && document && typeof document.addEventListener === 'function') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', maybeAutoBind);
    } else {
      maybeAutoBind();
    }
  }

  var api = {
    LIGHTBOX_CSS: LIGHTBOX_CSS,
    injectStyles: injectStyles,
    create: create,
    open: open,
    bind: bind
  };

  if (typeof module === 'object' && module && module.exports) {
    module.exports = api;
  }
  global.SSLightbox = api;
})(typeof window !== 'undefined' ? window : globalThis);
