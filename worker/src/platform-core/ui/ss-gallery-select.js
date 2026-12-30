/* ss-gallery-select.js — Zero-dependency gallery orientation, filter chips, selects & dock (MIT).
 * Pure DOM node builder (createElement / textContent only, strict-CSP safe).
 * Features:
 *   - Automatic portrait detection (naturalHeight > naturalWidth -> .is-portrait, 4/3 vs 4/5)
 *   - Room / category filter chips with counts & accessible aria-pressed states
 *   - Favorite / hero-select set management (localStorage + optimistic async callback rollback)
 *   - Sticky selection dock (live count, 1-click filename copy, "Download Selected (.zip)" hook)
 *   - Off-screen content-visibility: auto helper skipping initial above-the-fold cards
 * Exposes window.SSGallerySelect.
 */
(function (global) {
  'use strict';

  var STYLE_ID = 'ss-gallery-select-css';
  var GALLERY_SELECT_CSS = [
    '.ss-gal-chips{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:0 0 16px;}',
    '.ss-gal-chips[hidden]{display:none;}',
    '.ss-gal-chip{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:44px;padding:0 14px;border-radius:999px;border:1px solid var(--ss-ui-border,rgba(23,21,15,0.2));background:var(--ss-ui-surface,#ffffff);color:var(--ss-ui-ink,#17150f);font:600 13px/1 system-ui,-apple-system,sans-serif;cursor:pointer;white-space:nowrap;}',
    '.ss-gal-chip:hover{border-color:var(--ss-ui-accent,#ff6600);}',
    '.ss-gal-chip.is-active{border-color:var(--ss-ui-accent,#ff6600);background:var(--ss-ui-accent,#ff6600);color:var(--ss-ui-accent-ink,#ffffff);}',
    '.ss-gal-chip:focus-visible{outline:2.5px solid var(--ss-ui-focus,#2563eb);outline-offset:2px;}',
    '.ss-gal-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:14px;align-items:start;}',
    '.ss-gal-card,[data-ss-gallery] [data-ss-card]{margin:0;border-radius:10px;border:1px solid var(--ss-ui-border,rgba(23,21,15,0.16));background:var(--ss-ui-surface,#ffffff);overflow:hidden;display:flex;flex-direction:column;min-width:0;}',
    '.ss-gal-card.is-selected,[data-ss-gallery] .is-selected{border-color:var(--ss-ui-accent,#ff6600);box-shadow:0 0 0 1px var(--ss-ui-accent,#ff6600);}',
    '.ss-gal-card img,[data-ss-gallery] img{width:100%;aspect-ratio:4 / 3;object-fit:cover;object-position:50% 18%;display:block;background:var(--ss-ui-surface-alt,#f3f1ec);}',
    '.ss-gal-card.is-portrait img,[data-ss-gallery] .is-portrait img{aspect-ratio:4 / 5;object-position:50% 16%;}',
    '.ss-gal-card__foot{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;padding:10px 12px;font-size:13px;min-width:0;}',
    '.ss-gal-card__meta{display:flex;flex-direction:column;gap:2px;min-width:0;flex:1 1 120px;}',
    '.ss-gal-card__room{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--ss-ui-accent,#ff6600);}',
    '.ss-gal-card__cap{font-weight:600;color:var(--ss-ui-ink,#17150f);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
    '.ss-gal-card__file{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11.5px;color:var(--ss-ui-muted,#57534a);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
    '.ss-gal-select-btn{display:inline-flex;align-items:center;justify-content:center;gap:5px;min-height:44px;min-width:44px;padding:0 12px;border-radius:8px;border:1px solid var(--ss-ui-border,rgba(23,21,15,0.2));background:var(--ss-ui-surface-alt,#f3f1ec);color:var(--ss-ui-ink,#17150f);font:600 13px/1 system-ui,-apple-system,sans-serif;cursor:pointer;white-space:nowrap;}',
    '.ss-gal-select-btn.is-selected{background:var(--ss-ui-accent,#ff6600);border-color:var(--ss-ui-accent,#ff6600);color:var(--ss-ui-accent-ink,#ffffff);}',
    '.ss-gal-select-btn:focus-visible{outline:2.5px solid var(--ss-ui-focus,#2563eb);outline-offset:2px;}',
    '.ss-gal-cv-auto,.ss-cv-auto{content-visibility:auto;contain-intrinsic-size:auto none auto 340px;}',
    '.ss-gal-dock{position:sticky;bottom:12px;z-index:40;margin-top:18px;padding:12px 16px;border-radius:12px;border:1px solid var(--ss-ui-border,rgba(23,21,15,0.2));background:var(--ss-ui-surface,#ffffff);color:var(--ss-ui-ink,#17150f);box-shadow:0 10px 28px rgba(0,0,0,0.16);display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px 14px;}',
    '.ss-gal-dock__info{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;min-width:0;}',
    '.ss-gal-dock__count{font-weight:700;font-size:14px;font-variant-numeric:tabular-nums;}',
    '.ss-gal-dock__status{font-size:13px;color:var(--ss-ui-muted,#57534a);overflow-wrap:anywhere;}',
    '.ss-gal-dock__actions{display:flex;flex-wrap:wrap;align-items:center;gap:8px;}',
    '.ss-gal-dock__btn{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:0 14px;border-radius:8px;border:1px solid var(--ss-ui-border,rgba(23,21,15,0.22));background:var(--ss-ui-surface-alt,#f3f1ec);color:var(--ss-ui-ink,#17150f);font:600 13px/1 system-ui,-apple-system,sans-serif;cursor:pointer;white-space:nowrap;}',
    '.ss-gal-dock__btn--primary{background:var(--ss-ui-accent,#ff6600);border-color:var(--ss-ui-accent,#ff6600);color:var(--ss-ui-accent-ink,#ffffff);}',
    '.ss-gal-dock__btn:disabled{opacity:.48;cursor:not-allowed;}',
    '.ss-gal-dock__btn:focus-visible{outline:2.5px solid var(--ss-ui-focus,#2563eb);outline-offset:2px;}',
    '@media (max-width:640px){.ss-gal-grid{grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:10px;}.ss-gal-dock{bottom:8px;padding:10px 12px;}}'
  ].join('\n');

  var boundLoadImages = typeof WeakSet === 'function' ? new WeakSet() : null;
  var memoryStore = {};

  function makeEl(tag, className, text) {
    var el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined && text !== null) el.textContent = String(text);
    return el;
  }

  function clearChildren(node) {
    if (!node) return;
    if (typeof node.replaceChildren === 'function') {
      node.replaceChildren();
      return;
    }
    while (node.firstChild) node.removeChild(node.firstChild);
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

  function getSafeLocalStorage() {
    try {
      if (typeof global !== 'undefined' && global && global.localStorage) return global.localStorage;
      if (typeof localStorage !== 'undefined' && localStorage) return localStorage;
    } catch (err) {
      return null;
    }
    return null;
  }

  function readStorageArray(key) {
    if (!key) return null;
    var ls = getSafeLocalStorage();
    if (ls) {
      try {
        var raw = ls.getItem(key);
        if (raw === null || raw === undefined) return null;
        var parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : null;
      } catch (e) {
        /* fall back to memoryStore only when localStorage throws */
      }
    }
    if (Object.prototype.hasOwnProperty.call(memoryStore, key)) {
      try {
        var memParsed = JSON.parse(memoryStore[key]);
        return Array.isArray(memParsed) ? memParsed : null;
      } catch (e2) {
        return null;
      }
    }
    return null;
  }

  function writeStorageArray(key, arr) {
    if (!key) return;
    var serialized = JSON.stringify(arr);
    memoryStore[key] = serialized;
    var ls = getSafeLocalStorage();
    if (ls) {
      try { ls.setItem(key, serialized); } catch (e) {}
    }
  }

  function injectStyles(doc) {
    var d = doc || (typeof document !== 'undefined' ? document : null);
    if (!d || !d.head || typeof d.createElement !== 'function') return null;
    if (typeof d.getElementById === 'function' && d.getElementById(STYLE_ID)) {
      return d.getElementById(STYLE_ID);
    }
    var style = d.createElement('style');
    style.id = STYLE_ID;
    style.textContent = GALLERY_SELECT_CSS;
    d.head.appendChild(style);
    return style;
  }

  function resolveContainer(target) {
    if (!target) return null;
    if (typeof target === 'string') {
      return typeof document !== 'undefined' && document.querySelector ? document.querySelector(target) : null;
    }
    return target;
  }

  function getAttributeOr(node, names) {
    if (!node || typeof node.getAttribute !== 'function') return '';
    for (var i = 0; i < names.length; i++) {
      var v = node.getAttribute(names[i]);
      if (v !== null && v !== '') return v;
    }
    return '';
  }

  /**
   * Detect portrait orientation (naturalHeight > naturalWidth -> .is-portrait).
   * Applies immediately for loaded/dimension-tagged images and binds load listener for pending ones.
   */
  function tagOrientation(targetOrImgs, opts) {
    var cfg = opts || {};
    var cardSelector = cfg.cardSelector || '.ss-gal-card, [data-ss-card], figure, .card, .ph-card, .vault-item';
    var imgs = [];

    if (Array.isArray(targetOrImgs)) {
      imgs = targetOrImgs;
    } else {
      var node = resolveContainer(targetOrImgs);
      if (!node) return [];
      if (node.tagName === 'IMG') {
        imgs = [node];
      } else if (typeof node.querySelectorAll === 'function') {
        var found = node.querySelectorAll('img');
        for (var i = 0; i < found.length; i++) imgs.push(found[i]);
      }
    }

    var tagged = [];

    function applyForImg(img) {
      if (!img) return;
      var card = typeof img.closest === 'function' ? img.closest(cardSelector) : null;
      var target = card || img;
      var w = Number(img.naturalWidth || getAttributeOr(img, ['data-w', 'width']) || 0);
      var h = Number(img.naturalHeight || getAttributeOr(img, ['data-h', 'height']) || 0);
      if (w > 0 && h > 0) {
        var isPortrait = h > w;
        if (target.classList) {
          if (isPortrait) target.classList.add('is-portrait');
          else target.classList.remove('is-portrait');
        }
        if (typeof target.setAttribute === 'function') {
          target.setAttribute('data-orientation', isPortrait ? 'portrait' : 'landscape');
        }
      }
      tagged.push(target);
    }

    for (var j = 0; j < imgs.length; j++) {
      var img = imgs[j];
      if (!img) continue;
      var hasNat = Boolean(img.complete && Number(img.naturalWidth) > 0 && Number(img.naturalHeight) > 0);
      var hasHint = Boolean(
        Number(getAttributeOr(img, ['data-w', 'width']) || 0) > 0 &&
        Number(getAttributeOr(img, ['data-h', 'height']) || 0) > 0
      );
      if (hasNat || hasHint) {
        applyForImg(img);
      }
      if (!hasNat && typeof img.addEventListener === 'function') {
        var alreadyBound = boundLoadImages ? boundLoadImages.has(img) : Boolean(img.__ssOrientBound);
        if (!alreadyBound) {
          if (boundLoadImages) boundLoadImages.add(img);
          else img.__ssOrientBound = true;
          (function (boundImg) {
            boundImg.addEventListener('load', function () { applyForImg(boundImg); });
          })(img);
        }
      }
    }

    return tagged;
  }

  /**
   * Apply content-visibility: auto + contain-intrinsic-size to off-screen gallery cards
   * beyond the initial above-the-fold `skipFirst` items (default 8).
   */
  function applyContentVisibility(targetOrCards, opts) {
    var cfg = opts || {};
    var skipFirst = typeof cfg.skipFirst === 'number' && Number.isFinite(cfg.skipFirst) && cfg.skipFirst >= 0
      ? Math.floor(cfg.skipFirst)
      : 8;
    var intrinsicSize = cfg.intrinsicSize ? String(cfg.intrinsicSize) : 'auto none auto 340px';
    var cardSelector = cfg.cardSelector || '.ss-gal-card, [data-ss-card], figure, .card, .vault-item';
    var cards = [];

    if (Array.isArray(targetOrCards)) {
      cards = targetOrCards;
    } else {
      var container = resolveContainer(targetOrCards);
      if (!container) return [];
      if (typeof container.querySelectorAll === 'function') {
        var found = container.querySelectorAll(cardSelector);
        for (var i = 0; i < found.length; i++) cards.push(found[i]);
      }
    }

    var deferred = [];
    for (var j = 0; j < cards.length; j++) {
      var card = cards[j];
      if (!card) continue;
      if (j < skipFirst) {
        if (card.classList) card.classList.remove('ss-gal-cv-auto');
        continue;
      }
      if (card.classList) card.classList.add('ss-gal-cv-auto');
      if (cfg.inlineFallback && card.style) {
        card.style.contentVisibility = 'auto';
        card.style.containIntrinsicSize = intrinsicSize;
      }
      deferred.push(card);
    }
    return deferred;
  }

  function normRoomKey(raw) {
    return String(raw || '').trim().toLowerCase();
  }

  function create(options) {
    var cfg = options || {};
    if (cfg.injectCss !== false && typeof document !== 'undefined') {
      injectStyles(document);
    }

    var grid = resolveContainer(cfg.container || cfg.grid);
    var chipsHost = resolveContainer(cfg.filtersContainer || cfg.chipsContainer);
    var dockHost = resolveContainer(cfg.dockContainer);
    var storageKey = cfg.storageKey ? String(cfg.storageKey) : '';
    var maxSelects = typeof cfg.maxSelects === 'number' && Number.isFinite(cfg.maxSelects) && cfg.maxSelects > 0
      ? Math.floor(cfg.maxSelects)
      : 0;
    var onSelectionChange = typeof cfg.onSelectionChange === 'function'
      ? cfg.onSelectionChange
      : (typeof cfg.onFavoriteChange === 'function' ? cfg.onFavoriteChange : null);
    var onDownloadZip = typeof cfg.onDownloadZip === 'function' ? cfg.onDownloadZip : null;
    var onCopyFilenames = typeof cfg.onCopyFilenames === 'function' ? cfg.onCopyFilenames : null;
    var onFilterChange = typeof cfg.onFilterChange === 'function' ? cfg.onFilterChange : null;

    var records = [];
    var recordById = {};
    var selectedSet = new Set();
    var selectedOrder = [];
    var activeFilter = cfg.initialFilter ? String(cfg.initialFilter) : 'all';
    var dockEl = null;
    var chipsEl = null;
    var countEl = null;
    var statusEl = null;
    var copyBtn = null;
    var clearBtn = null;
    var zipBtn = null;
    var listeners = [];

    function addSelectId(id) {
      if (!id || selectedSet.has(id)) return false;
      if (maxSelects > 0 && selectedOrder.length >= maxSelects) return false;
      selectedSet.add(id);
      selectedOrder.push(id);
      return true;
    }

    function removeSelectId(id) {
      if (!selectedSet.has(id)) return false;
      selectedSet.delete(id);
      selectedOrder = selectedOrder.filter(function (x) { return x !== id; });
      return true;
    }

    function replaceSelection(ids) {
      selectedSet.clear();
      selectedOrder = [];
      if (Array.isArray(ids)) {
        for (var i = 0; i < ids.length; i++) {
          var id = String(ids[i] || '').trim();
          if (id) addSelectId(id);
        }
      }
    }

    function loadInitialSelection() {
      if (Array.isArray(cfg.selectedIds)) {
        replaceSelection(cfg.selectedIds);
        return;
      }
      var stored = readStorageArray(storageKey);
      if (stored) {
        replaceSelection(stored);
        return;
      }
      for (var i = 0; i < records.length; i++) {
        if (records[i].favorite) addSelectId(records[i].id);
      }
    }

    function buildRecordsFromDom() {
      if (!grid || typeof grid.querySelectorAll !== 'function') return;
      var cardSel = cfg.cardSelector || '.ss-gal-card, [data-ss-card], figure, .card, .vault-item';
      var cardNodes = grid.querySelectorAll(cardSel);
      records = [];
      recordById = {};
      for (var i = 0; i < cardNodes.length; i++) {
        var card = cardNodes[i];
        var id = getAttributeOr(card, ['data-id', 'data-ss-id', 'data-idx']) || ('item-' + (i + 1));
        var roomLabel = getAttributeOr(card, ['data-room', 'data-category', 'data-sec', 'data-label']);
        var filename = getAttributeOr(card, ['data-filename', 'data-download-name']) || id;
        var capNode = typeof card.querySelector === 'function'
          ? card.querySelector('.cap, .ss-gal-card__cap, [data-ss-caption]')
          : null;
        var fileNode = typeof card.querySelector === 'function'
          ? card.querySelector('.vault-fname, .ss-gal-card__file')
          : null;
        if (fileNode && fileNode.textContent && !getAttributeOr(card, ['data-filename', 'data-download-name'])) {
          filename = fileNode.textContent.trim() || filename;
        }
        var selectBtn = typeof card.querySelector === 'function'
          ? card.querySelector('[data-ss-select], .ss-gal-select-btn, .star-btn, .fav-btn')
          : null;
        var fav = getAttributeOr(card, ['data-favorite']) === 'true' ||
          Boolean(card.classList && (card.classList.contains('is-selected') || card.classList.contains('starred')));
        var img = typeof card.querySelector === 'function' ? card.querySelector('img') : null;
        var rec = {
          id: id,
          room: roomLabel || '',
          roomKey: normRoomKey(roomLabel),
          filename: filename,
          caption: getAttributeOr(card, ['data-caption', 'data-cap']) || (capNode ? capNode.textContent : ''),
          src: getAttributeOr(card, ['data-src', 'data-view']) || (img ? img.src : ''),
          downloadUrl: getAttributeOr(card, ['data-download-url', 'data-dl']) || '',
          favorite: fav,
          card: card,
          selectBtn: selectBtn,
          data: null
        };
        records.push(rec);
        recordById[id] = rec;
      }
    }

    function renderItemsIntoGrid(items) {
      if (!grid || typeof document === 'undefined') return;
      clearChildren(grid);
      if (grid.classList) grid.classList.add('ss-gal-grid');
      if (typeof grid.setAttribute === 'function') {
        grid.setAttribute('data-ss-gallery', 'true');
        if (cfg.lightbox !== false) grid.setAttribute('data-ss-lightbox', 'true');
      }
      records = [];
      recordById = {};

      for (var i = 0; i < items.length; i++) {
        var raw = items[i] || {};
        var id = raw.id !== undefined && raw.id !== null ? String(raw.id) : ('item-' + (i + 1));
        var roomLabel = raw.room || raw.category || '';
        var filename = raw.filename || raw.downloadName || raw.label || id;
        var caption = raw.caption || raw.label || raw.title || '';
        var src = sanitizeUrl(raw.thumbSrc || raw.src || raw.url || '');
        var fullSrc = sanitizeUrl(raw.fullSrc || raw.src || '');
        var dlUrl = sanitizeUrl(raw.downloadUrl || fullSrc || src);

        var card = makeEl('figure', 'ss-gal-card' + (raw.isPortrait ? ' is-portrait' : ''));
        card.setAttribute('data-ss-card', 'true');
        card.setAttribute('data-id', id);
        if (roomLabel) card.setAttribute('data-room', roomLabel);
        if (filename) card.setAttribute('data-filename', filename);
        if (fullSrc || src) card.setAttribute('data-src', fullSrc || src);
        if (raw.afterSrc && sanitizeUrl(raw.afterSrc)) card.setAttribute('data-after-src', sanitizeUrl(raw.afterSrc));
        if (dlUrl) card.setAttribute('data-download-url', dlUrl);
        if (caption) card.setAttribute('data-caption', caption);

        if (src) {
          var img = document.createElement('img');
          img.src = src;
          img.alt = raw.alt || caption || roomLabel || ('Photo ' + (i + 1));
          img.loading = i < 8 ? 'eager' : 'lazy';
          if (raw.w) img.setAttribute('data-w', String(raw.w));
          if (raw.h) img.setAttribute('data-h', String(raw.h));
          card.appendChild(img);
        }

        var foot = makeEl('figcaption', 'ss-gal-card__foot');
        var meta = makeEl('div', 'ss-gal-card__meta');
        if (roomLabel) meta.appendChild(makeEl('span', 'ss-gal-card__room', roomLabel));
        if (caption) meta.appendChild(makeEl('span', 'ss-gal-card__cap', caption));
        if (filename) meta.appendChild(makeEl('span', 'ss-gal-card__file', filename));
        foot.appendChild(meta);

        var btn = makeEl('button', 'ss-gal-select-btn', '\u2661 Select');
        btn.type = 'button';
        btn.setAttribute('data-ss-select', id);
        btn.setAttribute('data-ss-lb-ignore', 'true');
        btn.setAttribute('aria-pressed', 'false');
        foot.appendChild(btn);

        card.appendChild(foot);
        grid.appendChild(card);

        var rec = {
          id: id,
          room: roomLabel,
          roomKey: normRoomKey(roomLabel),
          filename: filename,
          caption: caption,
          src: fullSrc || src,
          downloadUrl: dlUrl,
          favorite: Boolean(raw.favorite),
          card: card,
          selectBtn: btn,
          data: raw
        };
        records.push(rec);
        recordById[id] = rec;
      }
    }

    function bindCardSelectButtons() {
      for (var i = 0; i < records.length; i++) {
        (function (rec) {
          if (!rec.selectBtn || typeof rec.selectBtn.addEventListener !== 'function') return;
          function onBtnClick(e) {
            if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
            toggleSelect(rec.id);
          }
          rec.selectBtn.addEventListener('click', onBtnClick);
          listeners.push(function () {
            if (typeof rec.selectBtn.removeEventListener === 'function') {
              rec.selectBtn.removeEventListener('click', onBtnClick);
            }
          });
        })(records[i]);
      }
    }

    function computeFilterBuckets() {
      var counts = {};
      var labels = {};
      var keys = [];
      for (var i = 0; i < records.length; i++) {
        var r = records[i];
        if (!r.roomKey) continue;
        if (!Object.prototype.hasOwnProperty.call(counts, r.roomKey)) {
          counts[r.roomKey] = 0;
          labels[r.roomKey] = r.room;
          keys.push(r.roomKey);
        }
        counts[r.roomKey] += 1;
      }
      return { keys: keys, counts: counts, labels: labels };
    }

    function containsNode(parent, child) {
      if (!parent || !child) return false;
      if (typeof parent.contains === 'function') return parent.contains(child);
      var cur = child;
      while (cur) {
        if (cur === parent) return true;
        cur = cur.parentNode || null;
      }
      return false;
    }

    function renderChips() {
      if (cfg.showFilters === false || !records.length) return;
      var buckets = computeFilterBuckets();
      var collapseAfter = typeof cfg.collapseSingletonsOver === 'number' && Number.isFinite(cfg.collapseSingletonsOver) && cfg.collapseSingletonsOver >= 0
        ? Math.floor(cfg.collapseSingletonsOver)
        : null;
      var explicitMin = typeof cfg.minFilterCount === 'number' && Number.isFinite(cfg.minFilterCount) && cfg.minFilterCount > 1
        ? Math.floor(cfg.minFilterCount)
        : 1;
      var minFilterCount = collapseAfter !== null
        ? (buckets.keys.length > collapseAfter ? Math.max(2, explicitMin) : explicitMin)
        : explicitMin;
      var visibleKeys = [];
      for (var kIdx = 0; kIdx < buckets.keys.length; kIdx++) {
        var bucketKey = buckets.keys[kIdx];
        if (buckets.counts[bucketKey] >= minFilterCount) visibleKeys.push(bucketKey);
      }
      if (visibleKeys.length === 0 && cfg.showFavoritesFilter === false) {
        if (chipsEl) {
          clearChildren(chipsEl);
          chipsEl.hidden = true;
          if (chipsEl.style) chipsEl.style.display = 'none';
          if (typeof chipsEl.setAttribute === 'function') chipsEl.setAttribute('hidden', '');
        }
        return;
      }

      if (!chipsEl) {
        if (chipsHost) {
          chipsEl = makeEl('div', 'ss-gal-chips');
          chipsEl.setAttribute('role', 'group');
          chipsEl.setAttribute('aria-label', cfg.filtersAriaLabel || 'Filter photos by room');
          chipsHost.appendChild(chipsEl);
        } else if (grid && grid.parentNode && typeof grid.parentNode.insertBefore === 'function') {
          chipsEl = makeEl('div', 'ss-gal-chips');
          chipsEl.setAttribute('role', 'group');
          chipsEl.setAttribute('aria-label', cfg.filtersAriaLabel || 'Filter photos by room');
          grid.parentNode.insertBefore(chipsEl, grid);
        }
      }
      if (!chipsEl) return;
      chipsEl.hidden = false;
      if (chipsEl.style) chipsEl.style.display = '';
      if (typeof chipsEl.removeAttribute === 'function') chipsEl.removeAttribute('hidden');

      var restoreFilterFocus = null;
      if (typeof document !== 'undefined' && document.activeElement &&
          containsNode(chipsEl, document.activeElement) &&
          typeof document.activeElement.getAttribute === 'function') {
        restoreFilterFocus = document.activeElement.getAttribute('data-ss-filter');
      }

      clearChildren(chipsEl);
      var defs = [{ key: 'all', label: 'All (' + records.length + ')' }];
      for (var i = 0; i < visibleKeys.length; i++) {
        var k = visibleKeys[i];
        defs.push({ key: k, label: buckets.labels[k] + ' (' + buckets.counts[k] + ')' });
      }
      if (cfg.showFavoritesFilter !== false) {
        defs.push({ key: '__selected__', label: (cfg.selectedFilterLabel || 'Selected') + ' (' + selectedOrder.length + ')' });
      }

      var focusTarget = null;
      for (var j = 0; j < defs.length; j++) {
        (function (def) {
          var isAct = normRoomKey(activeFilter) === def.key;
          var chip = makeEl('button', 'ss-gal-chip' + (isAct ? ' is-active' : ''), def.label);
          chip.type = 'button';
          chip.setAttribute('data-ss-filter', def.key);
          chip.setAttribute('aria-pressed', isAct ? 'true' : 'false');
          chip.addEventListener('click', function () {
            setFilter(def.key);
          });
          chipsEl.appendChild(chip);
          if (restoreFilterFocus !== null && def.key === restoreFilterFocus) {
            focusTarget = chip;
          }
        })(defs[j]);
      }
      if (focusTarget && typeof focusTarget.focus === 'function') {
        try { focusTarget.focus({ preventScroll: true }); } catch (e) { focusTarget.focus(); }
      }
    }

    function applyFilterVisibility() {
      var want = normRoomKey(activeFilter) || 'all';
      var visible = [];
      for (var i = 0; i < records.length; i++) {
        var r = records[i];
        var match = want === 'all'
          ? true
          : (want === '__selected__' ? selectedSet.has(r.id) : r.roomKey === want);
        if (r.card) {
          r.card.hidden = !match;
          if (typeof r.card.setAttribute === 'function') {
            if (match) {
              r.card.removeAttribute('hidden');
              r.card.removeAttribute('data-ss-hidden');
            } else {
              r.card.setAttribute('hidden', '');
              r.card.setAttribute('data-ss-hidden', 'true');
            }
          }
          if (r.card.style) r.card.style.display = match ? '' : 'none';
        }
        if (match) visible.push(r);
      }
      return visible;
    }

    function setFilter(nextFilter) {
      activeFilter = nextFilter ? String(nextFilter) : 'all';
      var visible = applyFilterVisibility();
      renderChips();
      if (onFilterChange) {
        onFilterChange(activeFilter, visible, controller);
      }
      return visible;
    }

    function ensureDock() {
      if (cfg.createDock === false || dockEl) return dockEl;
      if (typeof document === 'undefined') return null;

      var host = dockHost || (grid && grid.parentNode ? grid.parentNode : null);
      if (!host || typeof host.appendChild !== 'function') return null;

      dockEl = makeEl('div', 'ss-gal-dock');
      dockEl.setAttribute('role', 'region');
      dockEl.setAttribute('aria-label', cfg.dockAriaLabel || 'Selected photos actions');

      var info = makeEl('div', 'ss-gal-dock__info');
      countEl = makeEl('span', 'ss-gal-dock__count ss-tabular', '0 selected');
      statusEl = makeEl('span', 'ss-gal-dock__status', '');
      statusEl.setAttribute('aria-live', 'polite');
      info.appendChild(countEl);
      info.appendChild(statusEl);

      var actions = makeEl('div', 'ss-gal-dock__actions');
      copyBtn = makeEl('button', 'ss-gal-dock__btn', cfg.copyLabel || 'Copy Filenames');
      copyBtn.type = 'button';
      copyBtn.setAttribute('data-ss-dock-copy', 'true');
      copyBtn.addEventListener('click', copyFilenames);

      clearBtn = makeEl('button', 'ss-gal-dock__btn', cfg.clearLabel || 'Clear');
      clearBtn.type = 'button';
      clearBtn.setAttribute('data-ss-dock-clear', 'true');
      clearBtn.addEventListener('click', function () { clearSelection(); });

      zipBtn = makeEl('button', 'ss-gal-dock__btn ss-gal-dock__btn--primary', cfg.zipLabel || 'Download Selected (.zip)');
      zipBtn.type = 'button';
      zipBtn.setAttribute('data-ss-dock-zip', 'true');
      zipBtn.addEventListener('click', downloadSelectedZip);

      actions.appendChild(copyBtn);
      actions.appendChild(clearBtn);
      actions.appendChild(zipBtn);

      dockEl.appendChild(info);
      dockEl.appendChild(actions);
      host.appendChild(dockEl);
      return dockEl;
    }

    function syncUi() {
      for (var i = 0; i < records.length; i++) {
        var r = records[i];
        var on = selectedSet.has(r.id);
        r.favorite = on;
        if (r.card && r.card.classList) {
          if (on) r.card.classList.add('is-selected');
          else r.card.classList.remove('is-selected');
        }
        if (r.selectBtn) {
          if (r.selectBtn.classList) {
            if (on) r.selectBtn.classList.add('is-selected');
            else r.selectBtn.classList.remove('is-selected');
          }
          if (typeof r.selectBtn.setAttribute === 'function') {
            r.selectBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
          }
          if (r.selectBtn.getAttribute && r.selectBtn.getAttribute('data-ss-select') !== null) {
            r.selectBtn.textContent = on ? '\u2665 Selected' : '\u2661 Select';
          }
        }
      }

      ensureDock();
      var count = selectedOrder.length;
      if (countEl) {
        countEl.textContent = maxSelects > 0
          ? (count + ' / ' + maxSelects + ' selected')
          : (count + ' selected');
      }
      if (copyBtn) copyBtn.disabled = count === 0;
      if (clearBtn) clearBtn.disabled = count === 0;
      if (zipBtn) {
        zipBtn.disabled = count === 0;
        zipBtn.setAttribute('aria-disabled', count === 0 ? 'true' : 'false');
      }
      if (normRoomKey(activeFilter) === '__selected__') {
        applyFilterVisibility();
      }
      renderChips();
    }

    function getSelectedIds() {
      return selectedOrder.slice();
    }

    function getSelectedItems() {
      var out = [];
      for (var i = 0; i < selectedOrder.length; i++) {
        var rec = recordById[selectedOrder[i]];
        if (rec) out.push(rec.data || rec);
      }
      return out;
    }

    function getSelectedFilenames() {
      var out = [];
      for (var i = 0; i < selectedOrder.length; i++) {
        var rec = recordById[selectedOrder[i]];
        out.push(rec ? rec.filename : selectedOrder[i]);
      }
      return out;
    }

    function commitSelectionChange(prevOrder, detail) {
      writeStorageArray(storageKey, selectedOrder);
      syncUi();
      if (!onSelectionChange) return Promise.resolve(selectedOrder.slice());
      try {
        var res = onSelectionChange(getSelectedIds(), getSelectedItems(), detail || {});
        if (res && typeof res.then === 'function') {
          if (statusEl) statusEl.textContent = 'Saving selection\u2026';
          return res.then(function (confirmed) {
            if (Array.isArray(confirmed)) {
              replaceSelection(confirmed);
              writeStorageArray(storageKey, selectedOrder);
              syncUi();
            }
            if (statusEl) statusEl.textContent = 'Saved ' + selectedOrder.length + ' selected.';
            return getSelectedIds();
          }).catch(function (err) {
            replaceSelection(prevOrder);
            writeStorageArray(storageKey, selectedOrder);
            syncUi();
            if (statusEl) statusEl.textContent = (err && err.message) ? err.message : 'Could not save selection.';
            return getSelectedIds();
          });
        }
        return Promise.resolve(getSelectedIds());
      } catch (err2) {
        replaceSelection(prevOrder);
        writeStorageArray(storageKey, selectedOrder);
        syncUi();
        if (statusEl) statusEl.textContent = (err2 && err2.message) ? err2.message : 'Could not save selection.';
        return Promise.resolve(getSelectedIds());
      }
    }

    function toggleSelect(id, forceState) {
      var key = String(id || '').trim();
      if (!key) return Promise.resolve(getSelectedIds());
      var prevOrder = selectedOrder.slice();
      var currently = selectedSet.has(key);
      var want = forceState === undefined ? !currently : Boolean(forceState);
      if (want === currently) return Promise.resolve(getSelectedIds());

      if (want) {
        if (!addSelectId(key)) {
          if (statusEl) statusEl.textContent = 'Maximum ' + maxSelects + ' selects reached.';
          if (typeof cfg.onLimitExceeded === 'function') cfg.onLimitExceeded(maxSelects, controller);
          return Promise.resolve(getSelectedIds());
        }
      } else {
        removeSelectId(key);
      }
      var rec = recordById[key] || null;
      return commitSelectionChange(prevOrder, { id: key, selected: want, item: rec ? (rec.data || rec) : null });
    }

    function clearSelection() {
      if (!selectedOrder.length) return Promise.resolve([]);
      var prevOrder = selectedOrder.slice();
      replaceSelection([]);
      return commitSelectionChange(prevOrder, { id: null, selected: false, cleared: true });
    }

    function copyFilenames() {
      var names = getSelectedFilenames();
      if (!names.length) {
        if (statusEl) statusEl.textContent = 'Select at least one photo first.';
        return Promise.resolve('');
      }
      var sep = cfg.filenameSeparator !== undefined ? String(cfg.filenameSeparator) : '\n';
      var text = names.join(sep);
      var nav = typeof navigator !== 'undefined' ? navigator : (global && global.navigator ? global.navigator : null);
      if (nav && nav.clipboard && typeof nav.clipboard.writeText === 'function') {
        return nav.clipboard.writeText(text).then(function () {
          if (statusEl) {
            statusEl.textContent = 'Copied ' + names.length + ' filename' + (names.length === 1 ? '' : 's') + '.';
          }
          if (onCopyFilenames) onCopyFilenames(names, text, controller);
          return text;
        }).catch(function () {
          if (statusEl) statusEl.textContent = 'Copy filenames: ' + text;
          if (onCopyFilenames) onCopyFilenames(names, text, controller);
          return text;
        });
      }
      if (statusEl) statusEl.textContent = 'Copy filenames: ' + text;
      if (onCopyFilenames) onCopyFilenames(names, text, controller);
      return Promise.resolve(text);
    }

    function downloadSelectedZip() {
      var ids = getSelectedIds();
      if (!ids.length) {
        if (statusEl) statusEl.textContent = 'Select at least one photo first.';
        return Promise.resolve(null);
      }
      var items = getSelectedItems();
      if (!onDownloadZip) return Promise.resolve(items);
      if (zipBtn && global.SSUI && typeof global.SSUI.setBusy === 'function') {
        global.SSUI.setBusy(zipBtn, true, 'Preparing ZIP\u2026');
      } else if (zipBtn) {
        zipBtn.disabled = true;
      }
      if (statusEl) statusEl.textContent = 'Preparing ZIP (' + ids.length + ')\u2026';

      var done = function (msg) {
        if (zipBtn && global.SSUI && typeof global.SSUI.setBusy === 'function') {
          global.SSUI.setBusy(zipBtn, false);
        }
        syncUi();
        if (statusEl && msg) statusEl.textContent = msg;
      };

      try {
        var result = onDownloadZip(items, ids, controller);
        if (result && typeof result.then === 'function') {
          return result.then(function (val) {
            done('ZIP ready (' + ids.length + ' file' + (ids.length === 1 ? '' : 's') + ').');
            return val;
          }).catch(function (err) {
            done((err && err.message) ? err.message : 'ZIP download failed.');
            throw err;
          });
        }
        done('ZIP ready.');
        return Promise.resolve(result);
      } catch (err2) {
        done((err2 && err2.message) ? err2.message : 'ZIP download failed.');
        return Promise.reject(err2);
      }
    }

    if (Array.isArray(cfg.items)) {
      renderItemsIntoGrid(cfg.items);
    } else if (grid) {
      buildRecordsFromDom();
    }

    loadInitialSelection();
    bindCardSelectButtons();
    if (grid && cfg.autoOrientation !== false) {
      tagOrientation(grid, { cardSelector: cfg.cardSelector });
    }
    if (grid && cfg.contentVisibility !== false) {
      applyContentVisibility(grid, {
        skipFirst: cfg.deferAfter !== undefined ? cfg.deferAfter : 8,
        intrinsicSize: cfg.intrinsicSize,
        cardSelector: cfg.cardSelector
      });
    }
    applyFilterVisibility();
    syncUi();

    var controller = {
      tagOrientation: function (customOpts) {
        return tagOrientation(grid, customOpts || { cardSelector: cfg.cardSelector });
      },
      applyContentVisibility: function (customOpts) {
        return applyContentVisibility(grid, customOpts || {
          skipFirst: cfg.deferAfter !== undefined ? cfg.deferAfter : 8,
          intrinsicSize: cfg.intrinsicSize,
          cardSelector: cfg.cardSelector
        });
      },
      setFilter: setFilter,
      getFilter: function () { return activeFilter; },
      toggleSelect: toggleSelect,
      select: function (id) { return toggleSelect(id, true); },
      deselect: function (id) { return toggleSelect(id, false); },
      clearSelection: clearSelection,
      getSelectedIds: getSelectedIds,
      getSelectedItems: getSelectedItems,
      getSelectedFilenames: getSelectedFilenames,
      copyFilenames: copyFilenames,
      downloadSelectedZip: downloadSelectedZip,
      syncUi: syncUi,
      getStatusText: function () { return statusEl ? statusEl.textContent : ''; },
      destroy: function () {
        for (var i = 0; i < listeners.length; i++) listeners[i]();
        listeners = [];
        if (chipsEl && chipsEl.parentNode) chipsEl.parentNode.removeChild(chipsEl);
        if (dockEl && dockEl.parentNode) dockEl.parentNode.removeChild(dockEl);
      }
    };

    return controller;
  }

  function buildAspectCss(opts) {
    var cfg = opts || {};
    var rawSelector = cfg.cardSelector ? String(cfg.cardSelector) : '.ss-gal-card, [data-ss-gallery] [data-ss-card]';
    var parts = rawSelector.split(',');
    var list = [];
    for (var i = 0; i < parts.length; i++) {
      var trimmed = parts[i].trim();
      if (trimmed) list.push(trimmed);
    }
    if (!list.length) list = ['.ss-gal-card', '[data-ss-gallery] [data-ss-card]'];
    var landscape = cfg.landscapeRatio ? String(cfg.landscapeRatio) : '4 / 3';
    var portrait = cfg.portraitRatio ? String(cfg.portraitRatio) : '4 / 5';
    var landscapeSel = list.map(function (s) { return s + ' img'; }).join(', ');
    var portraitSel = list.map(function (s) { return s + '.is-portrait img'; }).join(', ');
    return landscapeSel + '{width:100%;aspect-ratio:' + landscape + ';object-fit:cover;object-position:50% 18%;display:block;}\n' +
      portraitSel + '{aspect-ratio:' + portrait + ';object-position:50% 16%;}';
  }

  var api = {
    GALLERY_SELECT_CSS: GALLERY_SELECT_CSS,
    buildAspectCss: buildAspectCss,
    injectStyles: injectStyles,
    tagOrientation: tagOrientation,
    applyContentVisibility: applyContentVisibility,
    create: create,
    init: create
  };

  if (typeof module === 'object' && module && module.exports) {
    module.exports = api;
  }
  global.SSGallerySelect = api;
})(typeof window !== 'undefined' ? window : globalThis);
