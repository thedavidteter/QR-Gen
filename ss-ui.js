/* ss-ui.js — Zero-dependency UI resilience & onboarding runtime (MIT).
 * Pure DOM node builder (createElement / textContent only). Safe for strict CSP & white-label consumers.
 * Exposes window.SSUI: setBusy, setProgress, setIndeterminate, showAlert, clearAlert, renderFtu,
 *                      isImeComposing, bindLightDismiss.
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

  global.SSUI = {
    setBusy: setBusy,
    setProgress: setProgress,
    setIndeterminate: setIndeterminate,
    showAlert: showAlert,
    clearAlert: clearAlert,
    renderFtu: renderFtu,
    isImeComposing: isImeComposing,
    bindLightDismiss: bindLightDismiss
  };
})(typeof window !== 'undefined' ? window : globalThis);
