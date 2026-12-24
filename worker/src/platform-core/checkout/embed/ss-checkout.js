/* ss-checkout.js — Zero-dependency <ss-checkout> Web Component (MIT).
 * Supports both single-SKU Buy Button and multi-SKU Local-Pickup Cart Drawer.
 * POSTs selected items to the host Worker's `/api/checkout` endpoint and redirects
 * to the returned Stripe/Square hosted checkout URL (https: or localhost only).
 */
(function (global) {
  'use strict';

  var LOCAL_HOSTS = { localhost: true, '127.0.0.1': true, '::1': true, '[::1]': true };

  function safeUrl(raw) {
    if (typeof raw !== 'string') return '';
    var trimmed = raw.trim();
    if (!trimmed) return '';
    try {
      var u = new URL(trimmed, typeof global.location === 'object' ? global.location.href : 'https://localhost');
      var proto = u.protocol.toLowerCase();
      if (proto === 'https:') return u.toString();
      if (proto === 'http:' && LOCAL_HOSTS[String(u.hostname || '').toLowerCase()]) return u.toString();
      return '';
    } catch (e) {
      return '';
    }
  }

  function formatMoney(cents, currency) {
    var val = (Number(cents) || 0) / 100;
    try {
      return new Intl.NumberFormat(undefined, { style: 'currency', currency: String(currency || 'USD').toUpperCase() }).format(val);
    } catch (e) {
      return '$' + val.toFixed(2);
    }
  }

  function parseItems(raw) {
    if (!raw) return [];
    try {
      var parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter(function (x) { return x && x.name && Number(x.unitAmountCents) > 0; }) : [];
    } catch (e) {
      return [];
    }
  }

  function makeEl(tag, text, cls) {
    var el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text != null) el.textContent = String(text);
    return el;
  }

  class SsCheckout extends (global.HTMLElement || Object) {
    constructor() {
      super();
      this._qty = {};
      this._busy = false;
      this._error = '';
      this._open = false;
      if (this.attachShadow) this._root = this.attachShadow({ mode: 'open' });
    }

    static get observedAttributes() {
      return ['mode', 'endpoint', 'items', 'label', 'pickup-note', 'pickup-location', 'accent', 'currency'];
    }

    connectedCallback() {
      this._items = parseItems(this.getAttribute('items'));
      var mode = this._mode();
      this._items.forEach((it, idx) => {
        var key = it.sku || String(idx);
        if (this._qty[key] === undefined) this._qty[key] = mode === 'button' ? Math.max(1, Number(it.quantity) || 1) : 0;
      });
      this._render();
    }

    attributeChangedCallback() {
      if (this.isConnected) {
        this._items = parseItems(this.getAttribute('items'));
        this._render();
      }
    }

    _mode() {
      return String(this.getAttribute('mode') || 'button').toLowerCase() === 'drawer' ? 'drawer' : 'button';
    }

    _selected() {
      var out = [];
      for (var i = 0; i < this._items.length; i++) {
        var it = this._items[i];
        var key = it.sku || String(i);
        var q = Number(this._qty[key]) || 0;
        if (q > 0) {
          out.push({
            sku: it.sku || undefined,
            name: String(it.name),
            description: it.description ? String(it.description) : undefined,
            unitAmountCents: Math.round(Number(it.unitAmountCents)),
            quantity: Math.round(q),
          });
        }
      }
      return out;
    }

    _totalCents(selected) {
      return selected.reduce(function (sum, it) { return sum + it.unitAmountCents * it.quantity; }, 0);
    }

    async _submit() {
      if (this._busy) return;
      var endpoint = safeUrl(this.getAttribute('endpoint') || '/api/checkout');
      var selected = this._selected();
      if (!endpoint) {
        this._error = 'Checkout endpoint must use https:// (or localhost for dev).';
        this._render();
        return;
      }
      if (!selected.length) {
        this._error = 'Select at least one item first.';
        this._render();
        return;
      }
      this._busy = true;
      this._error = '';
      this._render();
      try {
        var res = await global.fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            items: selected,
            currency: this.getAttribute('currency') || 'usd',
            fulfillment: {
              mode: 'local_pickup',
              pickupLocation: this.getAttribute('pickup-location') || undefined,
              pickupNote: this.getAttribute('pickup-note') || undefined,
            },
          }),
        });
        var data = await res.json().catch(function () { return {}; });
        var target = safeUrl(data && data.url);
        if (!res.ok || !target) {
          throw new Error((data && data.error) || 'Could not start checkout.');
        }
        global.location.assign(target);
      } catch (err) {
        this._busy = false;
        this._error = String((err && err.message) || 'Checkout failed.');
        this._render();
      }
    }

    _render() {
      if (!this._root) return;
      while (this._root.firstChild) this._root.removeChild(this._root.firstChild);

      var accent = String(this.getAttribute('accent') || '#111827');
      var currency = this.getAttribute('currency') || 'USD';
      var selected = this._selected();
      var total = this._totalCents(selected);
      var style = makeEl('style', [
        ':host{display:inline-block;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;color:#111827}',
        '.btn{background:' + accent + ';color:#fff;border:0;border-radius:10px;padding:12px 18px;font-weight:600;font-size:14px;cursor:pointer}',
        '.btn:disabled{opacity:.55;cursor:not-allowed}',
        '.panel{margin-top:10px;border:1px solid #e5e7eb;border-radius:12px;background:#fff;padding:14px;min-width:260px;max-width:380px;box-shadow:0 8px 24px rgba(0,0,0,.08)}',
        '.row{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:8px 0;border-bottom:1px solid #f3f4f6}',
        '.qty{display:flex;align-items:center;gap:6px}',
        '.qbtn{width:26px;height:26px;border-radius:6px;border:1px solid #d1d5db;background:#fff;cursor:pointer;font-weight:600}',
        '.err{color:#b91c1c;font-size:12px;margin-top:8px}',
        '.note{color:#4b5563;font-size:12px;margin-top:8px}',
        '.foot{display:flex;justify-content:space-between;align-items:center;margin-top:12px;gap:10px}',
      ].join(''));
      this._root.appendChild(style);

      var label = this.getAttribute('label') || (this._mode() === 'drawer' ? 'Local Pickup Cart' : 'Buy Now');
      var trigger = makeEl('button', this._busy ? 'Redirecting…' : (this._mode() === 'drawer' ? label + (selected.length ? ' (' + selected.reduce(function (s, i) { return s + i.quantity; }, 0) + ')' : '') : label), 'btn');
      trigger.type = 'button';
      trigger.disabled = this._busy;
      trigger.addEventListener('click', () => {
        if (this._mode() === 'drawer') {
          this._open = !this._open;
          this._render();
        } else {
          this._submit();
        }
      });
      this._root.appendChild(trigger);

      if (this._mode() === 'drawer' && this._open) {
        var panel = makeEl('div', null, 'panel');
        this._items.forEach((it, idx) => {
          var key = it.sku || String(idx);
          var row = makeEl('div', null, 'row');
          var info = makeEl('div');
          info.appendChild(makeEl('div', it.name));
          info.appendChild(makeEl('div', formatMoney(it.unitAmountCents, currency), 'note'));
          var qtyBox = makeEl('div', null, 'qty');
          var dec = makeEl('button', '−', 'qbtn');
          dec.type = 'button';
          dec.addEventListener('click', () => { this._qty[key] = Math.max(0, (Number(this._qty[key]) || 0) - 1); this._render(); });
          var count = makeEl('span', String(Number(this._qty[key]) || 0));
          var inc = makeEl('button', '+', 'qbtn');
          inc.type = 'button';
          inc.addEventListener('click', () => { this._qty[key] = (Number(this._qty[key]) || 0) + 1; this._render(); });
          qtyBox.appendChild(dec);
          qtyBox.appendChild(count);
          qtyBox.appendChild(inc);
          row.appendChild(info);
          row.appendChild(qtyBox);
          panel.appendChild(row);
        });
        var pickupNote = this.getAttribute('pickup-note');
        if (pickupNote) panel.appendChild(makeEl('div', pickupNote, 'note'));
        var foot = makeEl('div', null, 'foot');
        foot.appendChild(makeEl('strong', formatMoney(total, currency)));
        var payBtn = makeEl('button', this._busy ? 'Starting…' : 'Checkout', 'btn');
        payBtn.type = 'button';
        payBtn.disabled = this._busy || selected.length === 0;
        payBtn.addEventListener('click', () => this._submit());
        foot.appendChild(payBtn);
        panel.appendChild(foot);
        this._root.appendChild(panel);
      }

      if (this._error) this._root.appendChild(makeEl('div', this._error, 'err'));
    }
  }

  if (global.customElements && !global.customElements.get('ss-checkout')) {
    global.customElements.define('ss-checkout', SsCheckout);
  }
  global.SsCheckoutElement = SsCheckout;
})(typeof window !== 'undefined' ? window : globalThis);
