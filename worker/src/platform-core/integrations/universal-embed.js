/* universal-embed.js — Zero-dependency <ss-widget> Web Component (MIT).
 * Pure DOM node builder (createElement / textContent only). Safe for strict CSP.
 * Works on plain HTML, Squarespace, Wix, Webflow, Shopify, Ghost, Carrd, and WordPress.
 */
(function (global) {
  'use strict';

  var DEFAULT_ORIGINS = {
    opentix: 'https://tickets.setandsignal.com',
    openstudio: 'https://studio.setandsignal.com',
    togetherplease: 'https://togetherplease.setandsignal.com',
    songappeal: 'https://songappeal.setandsignal.com',
    'social-engine': 'https://social.setandsignal.com',
    'field-media': 'https://fieldmedia.setandsignal.com',
    'run-of-show': 'https://runofshow.setandsignal.com',
    'box-office': 'https://boxoffice.setandsignal.com',
    layout: 'https://layout.setandsignal.com',
    setandsignal: 'https://setandsignal.com'
  };

  function safeOrigin(raw) {
    if (!raw) return null;
    try {
      var u = new URL(String(raw).trim());
      if (u.protocol === 'https:') return u.origin;
      if (u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1')) return u.origin;
      return null;
    } catch (e) {
      return null;
    }
  }

  function safePath(raw) {
    var p = String(raw || '').trim();
    if (!p) return '/';
    if (p.charAt(0) !== '/') return '/' + p;
    if (p.slice(0, 2) === '//') return '/';
    return p;
  }

  function resolveTheme(attr) {
    var mode = String(attr || 'auto').toLowerCase();
    if (mode === 'light' || mode === 'dark') return mode;
    try {
      if (global.matchMedia && global.matchMedia('(prefers-color-scheme: dark)').matches) return 'dark';
    } catch (e) {}
    return 'light';
  }

  function clampHeight(raw, fallback) {
    var n = parseInt(String(raw || ''), 10);
    if (!isFinite(n) || n < 160) return fallback || 560;
    return Math.min(n, 2400);
  }

  function buildWidgetUrl(attrs) {
    var app = String(attrs.app || '').toLowerCase();
    var origin = safeOrigin(attrs.origin) || DEFAULT_ORIGINS[app] || null;
    if (!origin) return null;
    var path = safePath(attrs.path || '/');
    var url = new URL(path, origin);
    url.searchParams.set('embed', '1');
    url.searchParams.set('theme', resolveTheme(attrs.theme));
    if (attrs.org) url.searchParams.set('org', String(attrs.org).slice(0, 80));
    return url.toString();
  }

  if (typeof global.HTMLElement !== 'function' || !global.customElements) {
    global.SSWidgetHelper = { DEFAULT_ORIGINS: DEFAULT_ORIGINS, buildWidgetUrl: buildWidgetUrl };
    return;
  }

  class SsWidget extends global.HTMLElement {
    static get observedAttributes() {
      return ['app', 'origin', 'org', 'path', 'theme', 'height', 'title'];
    }

    constructor() {
      super();
      this._root = this.attachShadow ? this.attachShadow({ mode: 'open' }) : this;
      this._iframe = null;
      this._allowedOrigin = null;
      this._onMessage = this._handleMessage.bind(this);
      this._onThemeChange = this._handleThemeChange.bind(this);
      this._mql = null;
    }

    connectedCallback() {
      this._render();
      global.addEventListener('message', this._onMessage);
      try {
        if (global.matchMedia) {
          this._mql = global.matchMedia('(prefers-color-scheme: dark)');
          if (this._mql.addEventListener) this._mql.addEventListener('change', this._onThemeChange);
        }
      } catch (e) {}
    }

    disconnectedCallback() {
      global.removeEventListener('message', this._onMessage);
      try {
        if (this._mql && this._mql.removeEventListener) this._mql.removeEventListener('change', this._onThemeChange);
      } catch (e) {}
    }

    attributeChangedCallback() {
      if (this.isConnected) this._render();
    }

    _handleThemeChange() {
      if (String(this.getAttribute('theme') || 'auto').toLowerCase() === 'auto') {
        this._render();
      }
    }

    _handleMessage(ev) {
      if (!ev || !this._allowedOrigin || ev.origin !== this._allowedOrigin) return;
      var d = ev.data;
      if (!d || d.type !== 'ss:embed:resize') return;
      if (this._iframe && typeof d.height === 'number' && isFinite(d.height)) {
        var next = Math.max(160, Math.min(2400, Math.round(d.height)));
        this._iframe.style.height = next + 'px';
      }
    }

    _render() {
      if (!this._root) return;
      if (typeof this._root.replaceChildren === 'function') this._root.replaceChildren();
      else while (this._root.firstChild) this._root.removeChild(this._root.firstChild);

      var href = buildWidgetUrl({
        app: this.getAttribute('app'),
        origin: this.getAttribute('origin'),
        org: this.getAttribute('org'),
        path: this.getAttribute('path'),
        theme: this.getAttribute('theme')
      });
      var title = String(this.getAttribute('title') || 'Embedded app');
      var height = clampHeight(this.getAttribute('height'), 560);

      var style = global.document.createElement('style');
      style.textContent =
        ':host{display:block;width:100%;max-width:100%;}' +
        'iframe{display:block;width:100%;border:0;border-radius:12px;background:transparent;}' +
        '.fb{display:block;padding:14px 16px;border:1px solid rgba(128,128,128,.3);border-radius:12px;' +
        'font:14px/1.45 system-ui,-apple-system,sans-serif;color:inherit;text-decoration:none;}';
      this._root.appendChild(style);

      if (!href) {
        this._allowedOrigin = null;
        this._iframe = null;
        var msg = global.document.createElement('div');
        msg.className = 'fb';
        msg.textContent = 'Invalid embed origin or app id. Pass a known app or https:// origin.';
        this._root.appendChild(msg);
        return;
      }

      this._allowedOrigin = new URL(href).origin;
      var iframe = global.document.createElement('iframe');
      iframe.src = href;
      iframe.title = title;
      iframe.loading = 'lazy';
      iframe.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
      iframe.setAttribute('allow', 'payment; clipboard-write; fullscreen');
      iframe.style.height = height + 'px';
      this._iframe = iframe;
      this._root.appendChild(iframe);

      var fallback = global.document.createElement('a');
      fallback.className = 'fb';
      fallback.href = href;
      fallback.target = '_blank';
      fallback.rel = 'noopener noreferrer';
      fallback.textContent = 'Open ' + title + ' in a new tab';
      fallback.style.marginTop = '8px';
      fallback.style.fontSize = '12px';
      fallback.style.opacity = '0.78';
      this._root.appendChild(fallback);
    }
  }

  if (!global.customElements.get('ss-widget')) {
    global.customElements.define('ss-widget', SsWidget);
  }
  global.SSWidgetHelper = { DEFAULT_ORIGINS: DEFAULT_ORIGINS, buildWidgetUrl: buildWidgetUrl };
})(typeof window !== 'undefined' ? window : globalThis);
