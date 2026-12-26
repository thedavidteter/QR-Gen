/* ss-ui.js — Zero-dependency UI resilience & onboarding runtime (MIT).
 * Pure DOM node builder (createElement / textContent only). Safe for strict CSP & white-label consumers.
 * Exposes window.SSUI: setBusy, setProgress, setIndeterminate, showAlert, clearAlert, renderFtu,
 *                      isImeComposing, bindLightDismiss, ssConfirm, ssShortcuts, createSuiteActionBar,
 *                      draftStore, renderGoalGradient, renderOwnershipBar.
 * Also attaches window.ssConfirm, window.ssShortcuts, window.createSuiteActionBar.
 */
(function (global) {
  'use strict';

  function clearChildren(node) {
    if (!node) return;
    if (typeof node.replaceChildren === 'function') {
      node.replaceChildren();
      return;
    }
    while (node.firstChild) {
      node.removeChild(node.firstChild);
    }
  }

  function makeEl(tag, className, text) {
    var el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined && text !== null) el.textContent = String(text);
    return el;
  }

  /** Guard custom Enter-to-submit handlers against active IME composition (incl. Safari keyCode 229). */
  function isImeComposing(event) {
    if (!event) return false;
    var native = event.nativeEvent || event;
    return Boolean(event.isComposing || native.isComposing || event.keyCode === 229 || native.keyCode === 229);
  }

  /**
   * Light-dismiss fallback for native <dialog closedby="any"> in browsers lacking closedBy.
   * Uses pointerdown+pointerup bounding-box checks (never e.target === dialog).
   */
  function bindLightDismiss(dialog) {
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
    function onDown(e) {
      pressedOutside = dialog.open && isOutside(e);
    }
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

  function setBusy(el, busy, label) {
    if (!el) return;
    var isBusy = Boolean(busy);
    if (isBusy) {
      el.setAttribute('aria-busy', 'true');
      if (el.classList) el.classList.add('ss-is-busy');
      if (label) el.setAttribute('data-ss-busy-label', String(label));
    } else {
      el.removeAttribute('aria-busy');
      if (el.classList) el.classList.remove('ss-is-busy');
      el.removeAttribute('data-ss-busy-label');
    }
    var statusEl = el.querySelector ? el.querySelector('[data-ss-busy-text]') : null;
    if (statusEl && label !== undefined) {
      statusEl.textContent = isBusy ? String(label) : '';
    }
  }

  function findBar(el) {
    if (!el) return null;
    if (el.tagName === 'PROGRESS' || el.getAttribute('role') === 'progressbar') return el;
    return el.querySelector ? el.querySelector('progress, [role="progressbar"]') : null;
  }

  function updateLabel(el, label, suffix) {
    if (!el || !el.querySelector) return;
    var labelEl = el.querySelector('.ss-progress-label-text');
    if (labelEl && label !== undefined && label !== null) {
      labelEl.textContent = String(label);
    }
    var valEl = el.querySelector('.ss-progress-value');
    if (valEl && suffix !== undefined) {
      valEl.textContent = String(suffix);
    }
  }

  function setProgress(el, done, total, label) {
    var bar = findBar(el);
    if (!bar) return;
    var maxVal = Number(total);
    if (!isFinite(maxVal) || maxVal <= 0) maxVal = 100;
    var curVal = Number(done);
    if (!isFinite(curVal) || curVal < 0) curVal = 0;
    if (curVal > maxVal) curVal = maxVal;
    var pct = Math.round((curVal / maxVal) * 100);

    bar.removeAttribute('data-indeterminate');
    bar.setAttribute('aria-valuemin', '0');
    bar.setAttribute('aria-valuemax', String(maxVal));
    bar.setAttribute('aria-valuenow', String(curVal));
    if (label) bar.setAttribute('aria-label', String(label));

    if (bar.tagName === 'PROGRESS') {
      bar.max = maxVal;
      bar.value = curVal;
    } else {
      var fill = bar.querySelector ? bar.querySelector('.ss-progress-fill') : null;
      if (fill) fill.style.width = pct + '%';
    }
    updateLabel(el, label, pct + '% (' + curVal + '/' + maxVal + ')');
  }

  function setIndeterminate(el, active, label) {
    var bar = findBar(el);
    if (!bar) return;
    var on = active !== false;
    if (on) {
      bar.setAttribute('data-indeterminate', 'true');
      bar.removeAttribute('aria-valuenow');
      bar.setAttribute('aria-valuemin', '0');
      bar.setAttribute('aria-valuemax', '100');
      if (label) bar.setAttribute('aria-label', String(label));
      if (bar.tagName === 'PROGRESS') {
        bar.removeAttribute('value');
      } else {
        var fill = bar.querySelector ? bar.querySelector('.ss-progress-fill') : null;
        if (fill) fill.style.width = '';
      }
      updateLabel(el, label, 'Loading...');
    } else {
      bar.removeAttribute('data-indeterminate');
      setProgress(el, 100, 100, label);
    }
  }

  function ensureAlertRegion(container) {
    if (!container || typeof container.setAttribute !== 'function') return;
    if (!container.getAttribute('role')) {
      container.setAttribute('role', 'alert');
    }
    if (!container.getAttribute('aria-live')) {
      container.setAttribute('aria-live', 'assertive');
    }
  }

  function clearAlert(container) {
    if (!container) return;
    ensureAlertRegion(container);
    clearChildren(container);
  }

  function showAlert(container, opts) {
    if (!container) return null;
    var cfg = opts || {};
    ensureAlertRegion(container);
    clearChildren(container);

    var banner = makeEl('div', 'ss-alert');
    banner.setAttribute('role', 'alert');

    var body = makeEl('div', 'ss-alert-body ss-min-0');
    if (cfg.title) {
      body.appendChild(makeEl('strong', 'ss-alert-title ss-wrap-anywhere', cfg.title));
    }
    body.appendChild(
      makeEl('p', 'ss-alert-message ss-wrap-anywhere', cfg.message || 'Unable to load data right now.')
    );
    banner.appendChild(body);

    var actions = makeEl('div', 'ss-alert-actions');
    if (typeof cfg.onRetry === 'function') {
      var retryBtn = makeEl('button', 'ss-alert-retry', cfg.retryLabel || 'Retry');
      retryBtn.type = 'button';
      retryBtn.addEventListener('click', function () {
        cfg.onRetry();
      });
      actions.appendChild(retryBtn);
    }

    var helpHref = cfg.helpHref || '/help';
    var helpLink = makeEl('a', 'ss-alert-support', 'Help');
    helpLink.href = helpHref;
    actions.appendChild(helpLink);

    var email = cfg.supportEmail || 'hello@setandsignal.com';
    var mailLink = makeEl('a', 'ss-alert-support', 'Contact support');
    mailLink.href = 'mailto:' + email;
    actions.appendChild(mailLink);

    banner.appendChild(actions);
    container.appendChild(banner);
    return banner;
  }

  function renderFtu(container, opts) {
    if (!container) return null;
    var cfg = opts || {};
    clearChildren(container);

    var card = makeEl('section', 'ss-ftu-card');
    card.setAttribute('aria-label', cfg.title || 'Getting started');

    if (cfg.eyebrow) {
      card.appendChild(makeEl('p', 'ss-ftu-eyebrow', cfg.eyebrow));
    }
    card.appendChild(makeEl('h2', 'ss-ftu-title ss-wrap-anywhere', cfg.title || 'Get started in 3 steps'));
    if (cfg.subtitle) {
      card.appendChild(makeEl('p', 'ss-ftu-subtitle ss-wrap-anywhere', cfg.subtitle));
    }

    var steps = Array.isArray(cfg.steps) ? cfg.steps.slice(0, 3) : [];
    var list = makeEl('ol', 'ss-ftu-steps');
    for (var i = 0; i < steps.length; i++) {
      var st = steps[i] || {};
      var li = makeEl('li', 'ss-ftu-step ss-min-0');
      var num = makeEl('span', 'ss-ftu-num', String(i + 1));
      num.setAttribute('aria-hidden', 'true');
      li.appendChild(num);
      var txt = makeEl('div', 'ss-ftu-step-body ss-min-0');
      txt.appendChild(makeEl('h3', 'ss-ftu-step-title ss-wrap-anywhere', st.title || ('Step ' + (i + 1))));
      if (st.desc) {
        txt.appendChild(makeEl('p', 'ss-ftu-step-desc ss-wrap-anywhere', st.desc));
      }
      li.appendChild(txt);
      list.appendChild(li);
    }
    card.appendChild(list);

    if (cfg.ctaLabel) {
      var actions = makeEl('div', 'ss-ftu-actions');
      if (cfg.ctaHref) {
        var link = makeEl('a', 'ss-ftu-cta', cfg.ctaLabel);
        link.href = cfg.ctaHref;
        actions.appendChild(link);
      } else {
        var btn = makeEl('button', 'ss-ftu-cta', cfg.ctaLabel);
        btn.type = 'button';
        if (typeof cfg.onCta === 'function') {
          btn.addEventListener('click', function () {
            cfg.onCta();
          });
        }
        actions.appendChild(btn);
      }
      card.appendChild(actions);
    }

    container.appendChild(card);
    return card;
  }

  var dialogSeq = 0;

  function sanitizeHref(raw) {
    if (!raw) return null;
    var trimmed = String(raw).trim();
    if (!trimmed || /[\r\n\\\u0000-\u001f]/.test(trimmed)) return null;
    if (trimmed.charAt(0) === '/' && trimmed.charAt(1) !== '/') {
      return trimmed;
    }
    var match = /^https?:\/\/([^/?#\s]+)(?:[/?#][^\s]*)?$/i.exec(trimmed);
    if (!match) return null;
    var host = match[1];
    if (!host || host.indexOf('@') !== -1) return null;
    return trimmed;
  }

  function isEditableTarget(target) {
    var cur = target;
    while (cur) {
      var tag = cur.tagName ? String(cur.tagName).toUpperCase() : '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
      if (cur.isContentEditable === true) return true;
      if (typeof cur.getAttribute === 'function') {
        var ce = cur.getAttribute('contenteditable');
        if (ce !== null && ce !== 'false') return true;
      }
      cur = cur.parentNode || null;
    }
    return false;
  }

  function ssConfirm(opts) {
    var cfg = opts || {};
    if (typeof document === 'undefined' || !document || typeof document.createElement !== 'function') {
      return Promise.resolve(false);
    }

    var isDanger = cfg.tone === 'danger';
    var titleText = cfg.title ? String(cfg.title) : 'Are you sure?';
    var messageText = cfg.message ? String(cfg.message) : '';
    var confirmLabel = cfg.confirmLabel ? String(cfg.confirmLabel) : 'Confirm';
    var cancelLabel = cfg.cancelLabel ? String(cfg.cancelLabel) : 'Cancel';

    dialogSeq += 1;
    var titleId = 'ss-confirm-title-' + dialogSeq;
    var descId = 'ss-confirm-desc-' + dialogSeq;

    var dialog = makeEl('dialog', isDanger ? 'ss-dialog ss-confirm-dialog ss-confirm-dialog--danger' : 'ss-dialog ss-confirm-dialog');
    dialog.setAttribute('closedby', 'any');
    dialog.setAttribute('aria-labelledby', titleId);
    if (messageText) {
      dialog.setAttribute('aria-describedby', descId);
    }

    var titleEl = makeEl('h2', 'ss-confirm-dialog__title', titleText);
    titleEl.id = titleId;
    dialog.appendChild(titleEl);

    if (messageText) {
      var msgEl = makeEl('p', 'ss-confirm-dialog__message', messageText);
      msgEl.id = descId;
      dialog.appendChild(msgEl);
    }

    var actions = makeEl('div', 'ss-confirm-dialog__actions');
    var cancelBtn = makeEl('button', 'ss-btn-ghost ss-touch ss-confirm-dialog__btn ss-confirm-dialog__btn--cancel', cancelLabel);
    cancelBtn.type = 'button';

    var confirmCls = isDanger
      ? 'ss-touch ss-confirm-dialog__btn ss-confirm-dialog__btn--confirm ss-confirm-dialog__btn--danger'
      : 'ss-btn-primary-solid ss-touch ss-confirm-dialog__btn ss-confirm-dialog__btn--confirm';
    var confirmBtn = makeEl('button', confirmCls, confirmLabel);
    confirmBtn.type = 'button';

    actions.appendChild(cancelBtn);
    actions.appendChild(confirmBtn);
    dialog.appendChild(actions);

    var prevFocus = document.activeElement || null;

    return new Promise(function (resolve) {
      var settled = false;
      var cleanupDismiss = bindLightDismiss(dialog);

      function finish(result) {
        if (settled) return;
        settled = true;
        cleanupDismiss();
        if (typeof dialog.removeEventListener === 'function') {
          dialog.removeEventListener('cancel', onCancel);
          dialog.removeEventListener('close', onClose);
          dialog.removeEventListener('keydown', onKeyDown);
        }
        if (dialog.parentNode && typeof dialog.parentNode.removeChild === 'function') {
          dialog.parentNode.removeChild(dialog);
        }
        try {
          if (prevFocus && typeof prevFocus.focus === 'function') {
            prevFocus.focus();
          }
        } catch (err) {
          /* ignore focus restore failures */
        }
        resolve(Boolean(result));
      }

      function onCancel(e) {
        if (e && typeof e.preventDefault === 'function') e.preventDefault();
        if (typeof dialog.close === 'function') dialog.close('cancel');
        finish(false);
      }

      function onClose() {
        finish(dialog.returnValue === 'confirm');
      }

      function onKeyDown(e) {
        if (e && (e.key === 'Escape' || e.key === 'Esc')) {
          if (typeof e.preventDefault === 'function') e.preventDefault();
          if (typeof dialog.close === 'function') dialog.close('cancel');
          finish(false);
        }
      }

      cancelBtn.addEventListener('click', function () {
        if (typeof dialog.close === 'function') dialog.close('cancel');
        finish(false);
      });

      confirmBtn.addEventListener('click', function () {
        dialog.returnValue = 'confirm';
        if (typeof dialog.close === 'function') dialog.close('confirm');
        finish(true);
      });

      if (typeof dialog.addEventListener === 'function') {
        dialog.addEventListener('cancel', onCancel);
        dialog.addEventListener('close', onClose);
        dialog.addEventListener('keydown', onKeyDown);
      }

      if (document.body && typeof document.body.appendChild === 'function') {
        document.body.appendChild(dialog);
      }

      if (typeof dialog.showModal === 'function') {
        dialog.showModal();
      } else {
        dialog.setAttribute('open', '');
      }

      var initialFocus = isDanger ? cancelBtn : confirmBtn;
      if (typeof initialFocus.focus === 'function') {
        try {
          initialFocus.focus();
        } catch (err) {
          /* ignore focus failures */
        }
      }
    });
  }

  var shortcutItems = [];
  var quickJumpCallback = null;
  var shortcutsBound = false;
  var shortcutDialog = null;

  function normalizeShortcutList(list) {
    var out = [];
    if (!Array.isArray(list)) return out;
    for (var i = 0; i < list.length; i++) {
      var raw = list[i];
      if (!raw) continue;
      var keys = Array.isArray(raw.keys) ? raw.keys.join(' + ') : String(raw.keys || raw.key || '').trim();
      var label = String(raw.label || raw.description || '').trim();
      if (!keys || !label) continue;
      out.push({
        keys: keys,
        label: label,
        group: raw.group ? String(raw.group).trim() : ''
      });
    }
    return out;
  }

  function onShortcutKeyDown(e) {
    if (!e || isImeComposing(e)) return;
    var key = e.key;
    if ((e.metaKey || e.ctrlKey) && !e.altKey && (key === 'k' || key === 'K')) {
      if (typeof quickJumpCallback === 'function') {
        if (typeof e.preventDefault === 'function') e.preventDefault();
        quickJumpCallback(e);
      }
      return;
    }
    if (key === '?' && !e.metaKey && !e.ctrlKey && !e.altKey) {
      if (isEditableTarget(e.target)) return;
      if (typeof e.preventDefault === 'function') e.preventDefault();
      openShortcutsDialog();
    }
  }

  function ensureShortcutListener() {
    if (shortcutsBound) return;
    if (typeof document !== 'undefined' && document && typeof document.addEventListener === 'function') {
      document.addEventListener('keydown', onShortcutKeyDown);
      shortcutsBound = true;
    }
  }

  function closeShortcutsDialog() {
    if (!shortcutDialog) return;
    var dlg = shortcutDialog;
    shortcutDialog = null;
    if (typeof dlg.close === 'function' && dlg.open) {
      dlg.close();
    }
    if (dlg.parentNode && typeof dlg.parentNode.removeChild === 'function') {
      dlg.parentNode.removeChild(dlg);
    }
  }

  function openShortcutsDialog() {
    if (shortcutDialog && shortcutDialog.open) return shortcutDialog;
    if (typeof document === 'undefined' || !document || typeof document.createElement !== 'function') {
      return null;
    }

    dialogSeq += 1;
    var titleId = 'ss-shortcut-title-' + dialogSeq;

    var dialog = makeEl('dialog', 'ss-dialog ss-shortcut-dialog');
    dialog.setAttribute('closedby', 'any');
    dialog.setAttribute('aria-labelledby', titleId);

    var header = makeEl('div', 'ss-shortcut-dialog__header');
    var titleEl = makeEl('h2', 'ss-shortcut-dialog__title', 'Keyboard shortcuts');
    titleEl.id = titleId;
    var closeBtn = makeEl('button', 'ss-btn-ghost ss-touch ss-shortcut-dialog__close', '\u00d7');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', 'Close keyboard shortcuts');
    header.appendChild(titleEl);
    header.appendChild(closeBtn);
    dialog.appendChild(header);

    var rows = shortcutItems.slice();
    var hasHelpKey = false;
    var hasQuickJump = false;
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].keys === '?') hasHelpKey = true;
      if (rows[i].keys.toLowerCase().indexOf('k') !== -1 && (rows[i].keys.indexOf('Ctrl') !== -1 || rows[i].keys.indexOf('\u2318') !== -1 || rows[i].keys.indexOf('Cmd') !== -1)) {
        hasQuickJump = true;
      }
    }
    if (typeof quickJumpCallback === 'function' && !hasQuickJump) {
      rows.unshift({ keys: '\u2318K / Ctrl+K', label: 'Quick jump', group: '' });
    }
    if (!hasHelpKey) {
      rows.push({ keys: '?', label: 'Show keyboard shortcuts', group: '' });
    }

    var listEl = makeEl('ul', 'ss-shortcut-dialog__list');
    for (var j = 0; j < rows.length; j++) {
      var item = rows[j];
      var li = makeEl('li', 'ss-shortcut-dialog__item');
      li.appendChild(makeEl('span', 'ss-shortcut-dialog__desc', item.label));
      li.appendChild(makeEl('kbd', 'ss-shortcut-dialog__kbd ss-tabular', item.keys));
      listEl.appendChild(li);
    }
    dialog.appendChild(listEl);

    var cleanupDismiss = bindLightDismiss(dialog);

    function handleClose() {
      cleanupDismiss();
      if (shortcutDialog === dialog) {
        shortcutDialog = null;
      }
      if (dialog.parentNode && typeof dialog.parentNode.removeChild === 'function') {
        dialog.parentNode.removeChild(dialog);
      }
    }

    closeBtn.addEventListener('click', function () {
      if (typeof dialog.close === 'function') dialog.close();
      handleClose();
    });

    if (typeof dialog.addEventListener === 'function') {
      dialog.addEventListener('close', handleClose);
      dialog.addEventListener('cancel', function (e) {
        if (e && typeof e.preventDefault === 'function') e.preventDefault();
        if (typeof dialog.close === 'function') dialog.close();
        handleClose();
      });
    }

    if (document.body && typeof document.body.appendChild === 'function') {
      document.body.appendChild(dialog);
    }

    shortcutDialog = dialog;
    if (typeof dialog.showModal === 'function') {
      dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
    return dialog;
  }

  var ssShortcuts = {
    register: function (list, opts) {
      var normalized = normalizeShortcutList(list);
      if (opts && opts.append) {
        shortcutItems = shortcutItems.concat(normalized);
      } else {
        shortcutItems = normalized;
      }
      if (opts && typeof opts.onQuickJump === 'function') {
        quickJumpCallback = opts.onQuickJump;
      }
      ensureShortcutListener();
      return ssShortcuts;
    },
    setQuickJump: function (cb) {
      quickJumpCallback = typeof cb === 'function' ? cb : null;
      ensureShortcutListener();
      return ssShortcuts;
    },
    open: openShortcutsDialog,
    close: closeShortcutsDialog,
    list: function () {
      return shortcutItems.slice();
    }
  };

  function createSuiteActionBar(items, opts) {
    var cfg = opts || {};
    var nav = makeEl('nav', cfg.className ? 'ss-suite-bar ' + String(cfg.className).trim() : 'ss-suite-bar');
    if (cfg.id) nav.id = String(cfg.id);
    nav.setAttribute('aria-label', cfg.ariaLabel ? String(cfg.ariaLabel) : 'Suite quick actions');

    var ctxLabel = cfg.contextLabel ? String(cfg.contextLabel).trim() : '';
    var ctxValue = cfg.contextValue ? String(cfg.contextValue).trim() : '';
    var ctxSlug = cfg.slug ? String(cfg.slug).trim() : '';

    if (ctxLabel || ctxValue || ctxSlug) {
      var ctxEl = makeEl('div', 'ss-suite-bar__context');
      if (ctxLabel) {
        ctxEl.appendChild(makeEl('span', 'ss-suite-bar__context-label', ctxLabel));
      }
      if (ctxValue) {
        ctxEl.appendChild(makeEl('span', 'ss-suite-bar__context-value ss-tabular', ctxValue));
      }
      if (ctxSlug && ctxSlug !== ctxValue) {
        ctxEl.appendChild(makeEl('span', 'ss-suite-bar__slug ss-tabular', ctxSlug));
      }
      nav.appendChild(ctxEl);
    }

    var actionsEl = makeEl('div', 'ss-suite-bar__actions');
    var list = Array.isArray(items) ? items : [];
    for (var i = 0; i < list.length; i++) {
      var item = list[i];
      if (!item) continue;
      var safeHref = sanitizeHref(item.href);
      var label = item.label !== undefined && item.label !== null ? String(item.label).trim() : '';
      if (!safeHref || !label) continue;

      var link = makeEl('a', item.active ? 'ss-suite-bar__item is-active' : 'ss-suite-bar__item');
      link.href = safeHref;
      link.setAttribute('href', safeHref);
      if (item.active) link.setAttribute('aria-current', 'page');
      if (item.ariaLabel) link.setAttribute('aria-label', String(item.ariaLabel));
      if (item.external) {
        link.setAttribute('target', '_blank');
        link.setAttribute('rel', 'noopener noreferrer');
      }
      if (item.icon) {
        var iconEl = makeEl('span', 'ss-suite-bar__icon', String(item.icon));
        iconEl.setAttribute('aria-hidden', 'true');
        link.appendChild(iconEl);
      }
      link.appendChild(makeEl('span', 'ss-suite-bar__label', label));
      var badgeStr = item.badge !== undefined && item.badge !== null ? String(item.badge).trim() : '';
      if (badgeStr) {
        link.appendChild(makeEl('span', 'ss-suite-bar__badge ss-tabular', badgeStr));
      }
      actionsEl.appendChild(link);
    }
    nav.appendChild(actionsEl);
    return nav;
  }

  var memoryDrafts = {};

  function cloneShallow(obj) {
    var out = {};
    if (!obj || typeof obj !== 'object') return out;
    for (var k in obj) {
      if (Object.prototype.hasOwnProperty.call(obj, k)) {
        out[k] = obj[k];
      }
    }
    return out;
  }

  function getSafeLocalStorage() {
    try {
      if (typeof global !== 'undefined' && global && global.localStorage) {
        return global.localStorage;
      }
      if (typeof localStorage !== 'undefined' && localStorage) {
        return localStorage;
      }
    } catch (err) {
      return null;
    }
    return null;
  }

  /**
   * Local-first draft persistence helper (localStorage with safe in-memory fallback).
   * Returns { key, load, save, patch, clear, bindForm }.
   */
  function draftStore(key, defaults) {
    var storageKey = String(key || 'ss-draft');
    var baseDefaults = cloneShallow(defaults);

    function readRaw() {
      var ls = getSafeLocalStorage();
      if (ls) {
        try {
          var raw = ls.getItem(storageKey);
          if (raw) {
            var parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object') return parsed;
          }
        } catch (err) {
          /* fall back to memory */
        }
      }
      if (Object.prototype.hasOwnProperty.call(memoryDrafts, storageKey)) {
        try {
          var memParsed = JSON.parse(memoryDrafts[storageKey]);
          if (memParsed && typeof memParsed === 'object') return memParsed;
        } catch (err2) {
          return null;
        }
      }
      return null;
    }

    function writeRaw(data) {
      var serialized = JSON.stringify(data);
      memoryDrafts[storageKey] = serialized;
      var ls = getSafeLocalStorage();
      if (ls) {
        try {
          ls.setItem(storageKey, serialized);
        } catch (err) {
          /* ignore quota/security failures */
        }
      }
    }

    function load() {
      var merged = cloneShallow(baseDefaults);
      var stored = readRaw();
      if (stored) {
        for (var k in stored) {
          if (Object.prototype.hasOwnProperty.call(stored, k)) {
            merged[k] = stored[k];
          }
        }
      }
      return merged;
    }

    function save(data) {
      var next = cloneShallow(baseDefaults);
      if (data && typeof data === 'object') {
        for (var k in data) {
          if (Object.prototype.hasOwnProperty.call(data, k)) {
            next[k] = data[k];
          }
        }
      }
      writeRaw(next);
      return next;
    }

    function patch(partial) {
      var cur = load();
      if (partial && typeof partial === 'object') {
        for (var k in partial) {
          if (Object.prototype.hasOwnProperty.call(partial, k)) {
            cur[k] = partial[k];
          }
        }
      }
      writeRaw(cur);
      return cur;
    }

    function clear() {
      delete memoryDrafts[storageKey];
      var ls = getSafeLocalStorage();
      if (ls) {
        try {
          ls.removeItem(storageKey);
        } catch (err) {
          /* ignore storage failures */
        }
      }
      return cloneShallow(baseDefaults);
    }

    function bindForm(form, opts) {
      if (!form || typeof form.querySelectorAll !== 'function') {
        return function () {};
      }
      var cfg = opts || {};
      var current = load();
      var fields = form.querySelectorAll('input, select, textarea');
      var i;
      for (i = 0; i < fields.length; i++) {
        var f = fields[i];
        var fk = f.name || f.id;
        if (!fk || !Object.prototype.hasOwnProperty.call(current, fk)) continue;
        if (f.type === 'checkbox') {
          f.checked = Boolean(current[fk]);
        } else if (f.type !== 'password' && f.type !== 'file') {
          f.value = current[fk] === null || current[fk] === undefined ? '' : String(current[fk]);
        }
      }
      function onFieldEvent(ev) {
        var target = ev && ev.target ? ev.target : null;
        if (!target) return;
        var tk = target.name || target.id;
        if (!tk) return;
        if (target.type === 'password' || target.type === 'file') return;
        var update = {};
        update[tk] = target.type === 'checkbox' ? Boolean(target.checked) : target.value;
        var nextState = patch(update);
        if (typeof cfg.onChange === 'function') {
          cfg.onChange(nextState, tk);
        }
      }
      if (typeof form.addEventListener === 'function') {
        form.addEventListener('input', onFieldEvent);
        form.addEventListener('change', onFieldEvent);
      }
      return function () {
        if (typeof form.removeEventListener === 'function') {
          form.removeEventListener('input', onFieldEvent);
          form.removeEventListener('change', onFieldEvent);
        }
      };
    }

    return {
      key: storageKey,
      load: load,
      save: save,
      patch: patch,
      clear: clear,
      bindForm: bindForm
    };
  }

  /**
   * Render an endowed-progress / goal-gradient card using pure DOM nodes.
   */
  function renderGoalGradient(container, opts) {
    if (!container) return null;
    var cfg = opts || {};
    clearChildren(container);

    var steps = Array.isArray(cfg.steps) ? cfg.steps : [];
    var total = steps.length;
    var doneCount = 0;
    var nextStep = null;
    var i;
    for (i = 0; i < steps.length; i++) {
      var s = steps[i] || {};
      if (s.done) doneCount += 1;
      else if (!nextStep) nextStep = s;
    }
    var pct = total > 0 ? Math.round((doneCount / total) * 100) : 0;
    var titleText = cfg.title ? String(cfg.title) : 'Checklist';
    var summaryText = total > 0 ? (doneCount + ' of ' + total + ' ready \u2014 ' + pct + '% there') : '0 of 0 ready';

    var card = makeEl('section', 'ss-goal-card');
    if (cfg.id) card.id = String(cfg.id);
    card.setAttribute('aria-label', titleText);

    var header = makeEl('div', 'ss-goal-header');
    var heading = makeEl('div', 'ss-goal-heading');
    heading.appendChild(makeEl('h2', 'ss-goal-title', titleText));
    if (cfg.subtitle) {
      heading.appendChild(makeEl('p', 'ss-goal-subtitle', cfg.subtitle));
    }
    header.appendChild(heading);

    var dismissBtn = makeEl('button', 'ss-goal-dismiss', cfg.dismissLabel || 'Hide checklist');
    dismissBtn.type = 'button';
    if (cfg.dismissId) dismissBtn.id = String(cfg.dismissId);
    dismissBtn.setAttribute('data-ss-goal-dismiss', 'true');
    dismissBtn.addEventListener('click', function () {
      if (cfg.autoHide !== false) {
        card.hidden = true;
        card.setAttribute('hidden', '');
      }
      if (typeof cfg.onDismiss === 'function') {
        cfg.onDismiss(card);
      }
    });
    header.appendChild(dismissBtn);
    card.appendChild(header);

    var meta = makeEl('div', 'ss-goal-meta');
    meta.appendChild(makeEl('p', 'ss-goal-summary', summaryText));
    card.appendChild(meta);

    var bar = makeEl('div', 'ss-goal-bar');
    bar.setAttribute('role', 'progressbar');
    bar.setAttribute('aria-label', titleText);
    bar.setAttribute('aria-valuemin', '0');
    bar.setAttribute('aria-valuemax', String(total));
    bar.setAttribute('aria-valuenow', String(doneCount));
    var fill = makeEl('div', 'ss-goal-bar-fill');
    fill.style.width = pct + '%';
    bar.appendChild(fill);
    card.appendChild(bar);

    var list = makeEl('ol', 'ss-goal-steps');
    for (i = 0; i < steps.length; i++) {
      var st = steps[i] || {};
      var li = makeEl('li', 'ss-goal-step');
      li.setAttribute('data-step-id', String(st.id || ('step-' + (i + 1))));
      li.setAttribute('data-done', st.done ? 'true' : 'false');
      if (st.endowed) li.setAttribute('data-endowed', 'true');

      var mark = makeEl('span', 'ss-goal-step-mark', st.done ? '\u2713' : '\u2022');
      mark.setAttribute('aria-hidden', 'true');
      li.appendChild(mark);
      li.appendChild(makeEl('span', 'ss-goal-step-label', st.label || ('Step ' + (i + 1))));
      if (st.done && st.endowed) {
        li.appendChild(makeEl('span', 'ss-goal-step-badge', 'Starter ready'));
      }
      list.appendChild(li);
    }
    card.appendChild(list);

    if (nextStep) {
      var footer = makeEl('div', 'ss-goal-footer');
      var nextHref = sanitizeHref(nextStep.href);
      var nextLabel = 'Next: ' + String(nextStep.label || 'Continue');
      var ctaEl;
      if (nextHref) {
        ctaEl = makeEl('a', 'ss-goal-cta', nextLabel);
        ctaEl.href = nextHref;
        ctaEl.setAttribute('href', nextHref);
      } else {
        ctaEl = makeEl('button', 'ss-goal-cta', nextLabel);
        ctaEl.type = 'button';
        ctaEl.addEventListener('click', function () {
          if (typeof cfg.onAction === 'function') {
            cfg.onAction(nextStep);
          } else if (typeof nextStep.onAction === 'function') {
            nextStep.onAction(nextStep);
          }
        });
      }
      if (nextStep.actionId) ctaEl.id = String(nextStep.actionId);
      ctaEl.setAttribute('data-ss-goal-action', String(nextStep.id || ''));
      footer.appendChild(ctaEl);
      card.appendChild(footer);
    }

    container.appendChild(card);
    return card;
  }

  /**
   * Render a "Your Work Is Yours" zero-hostage reciprocity bar using pure DOM nodes.
   */
  function renderOwnershipBar(container, opts) {
    if (!container) return null;
    var cfg = opts || {};
    clearChildren(container);

    var statementText = cfg.statement ? String(cfg.statement) : 'Your Work Is Yours';
    var bar = makeEl('section', 'ss-own-bar');
    if (cfg.id) bar.id = String(cfg.id);
    bar.setAttribute('aria-label', statementText);

    var copy = makeEl('div', 'ss-own-copy');
    var titleRow = makeEl('div', 'ss-own-title-row');
    titleRow.appendChild(makeEl('strong', 'ss-own-statement', statementText));
    if (cfg.savedLocallyLabel) {
      titleRow.appendChild(makeEl('span', 'ss-own-saved', cfg.savedLocallyLabel));
    }
    copy.appendChild(titleRow);
    if (cfg.exitNote) {
      copy.appendChild(makeEl('p', 'ss-own-exit', cfg.exitNote));
    }
    bar.appendChild(copy);

    var exportsList = Array.isArray(cfg.exports) ? cfg.exports : [];
    if (exportsList.length > 0) {
      var exportsWrap = makeEl('div', 'ss-own-exports');
      for (var i = 0; i < exportsList.length; i++) {
        var item = exportsList[i] || {};
        var safeHref = sanitizeHref(item.href);
        var expLabel = item.label ? String(item.label) : 'Export';
        var el;
        if (safeHref) {
          el = makeEl('a', 'ss-own-export-btn', expLabel);
          el.href = safeHref;
          el.setAttribute('href', safeHref);
        } else {
          el = makeEl('button', 'ss-own-export-btn', expLabel);
          el.type = 'button';
          (function (exportItem) {
            el.addEventListener('click', function () {
              if (typeof exportItem.onExport === 'function') {
                exportItem.onExport(exportItem);
              } else if (typeof cfg.onExport === 'function') {
                cfg.onExport(exportItem);
              }
            });
          })(item);
        }
        if (item.id) el.id = String(item.id);
        el.setAttribute('data-ss-own-export', 'true');
        exportsWrap.appendChild(el);
      }
      bar.appendChild(exportsWrap);
    }

    container.appendChild(bar);
    return bar;
  }

  /**
   * Wire a dismissible, re-openable First-Time User guide element (localStorage + Esc + ARIA).
   */
  function initFtuGuide(rootOrSelector) {
    var root = typeof rootOrSelector === 'string'
      ? (document && document.querySelector ? document.querySelector(rootOrSelector) : null)
      : rootOrSelector;
    if (!root || !root.querySelector) return null;
    var appId = root.getAttribute('data-ss-ftu-guide') || 'app';
    var key = root.getAttribute('data-ss-ftu-key') || ('ss_ftu_v1:' + appId);
    var toggle = root.querySelector('[data-ss-ftu-toggle]');
    var panel = root.querySelector('.ss-ftu-guide-panel');
    var dismiss = root.querySelector('[data-ss-ftu-dismiss]');
    if (!toggle || !panel) return null;

    function readDismissed() {
      try { return global.localStorage && global.localStorage.getItem(key) === '1'; } catch (e) { return false; }
    }
    function writeDismissed(val) {
      try {
        if (!global.localStorage) return;
        if (val) global.localStorage.setItem(key, '1');
        else global.localStorage.removeItem(key);
      } catch (e) {}
    }
    function setOpen(open) {
      panel.hidden = !open;
      if (open) panel.removeAttribute('hidden');
      else panel.setAttribute('hidden', '');
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    }

    setOpen(!readDismissed());

    toggle.addEventListener('click', function () {
      var nextOpen = Boolean(panel.hidden);
      setOpen(nextOpen);
      if (nextOpen) writeDismissed(false);
    });
    if (dismiss) {
      dismiss.addEventListener('click', function () {
        setOpen(false);
        writeDismissed(true);
        if (toggle.focus) toggle.focus();
      });
    }
    panel.addEventListener('keydown', function (ev) {
      if (ev && ev.key === 'Escape') {
        setOpen(false);
        writeDismissed(true);
        if (toggle.focus) toggle.focus();
      }
    });

    return { setOpen: setOpen, key: key };
  }

  global.SSUI = {
    setBusy: setBusy,
    setProgress: setProgress,
    setIndeterminate: setIndeterminate,
    showAlert: showAlert,
    clearAlert: clearAlert,
    renderFtu: renderFtu,
    initFtuGuide: initFtuGuide,
    isImeComposing: isImeComposing,
    bindLightDismiss: bindLightDismiss,
    ssConfirm: ssConfirm,
    ssShortcuts: ssShortcuts,
    createSuiteActionBar: createSuiteActionBar,
    draftStore: draftStore,
    renderGoalGradient: renderGoalGradient,
    renderOwnershipBar: renderOwnershipBar
  };
  global.ssConfirm = ssConfirm;
  global.ssShortcuts = ssShortcuts;
  global.createSuiteActionBar = createSuiteActionBar;
})(typeof window !== 'undefined' ? window : globalThis);
