(function () {
  const PALETTES = {
    classic: { label: 'Classic Ink', dark: '#16181a', accent: '#1b4f8c', mix: 0 },
    cobalt: { label: 'Cobalt', dark: '#123a68', accent: '#2b77c9', mix: 55 },
    forest: { label: 'Forest', dark: '#164634', accent: '#2c8a66', mix: 55 },
    espresso: { label: 'Warm Espresso', dark: '#4a2e1f', accent: '#8c5a3c', mix: 55 },
    ember: { label: 'Signal Ember', dark: '#6d2506', accent: '#d9480f', mix: 55 },
    berry: { label: 'Berry', dark: '#5e173f', accent: '#a83372', mix: 55 },
    slate: { label: 'Slate', dark: '#1e293b', accent: '#475569', mix: 45 },
  };

  const BATCH_PRESETS = {
    event: {
      areaGroupTitle: 'Zones or Rooms',
      areaAddLabel: '+ Add zone',
      areaHint: 'Each zone prints on its own sheet for door hosts, floor staff, and volunteers.',
      countLabel: 'Tables or doors per zone',
      density: 'standard',
      areas: [
        { name: 'Main Floor', code: 'MF' },
        { name: 'Front Check-In', code: 'DOOR' },
      ],
      count: 4,
    },
    signage: {
      areaGroupTitle: 'Entrances & Signage Points',
      areaAddLabel: '+ Add point',
      areaHint: 'Large high-contrast QR signs built for quick phone scans in busy lobbies.',
      countLabel: 'Signs per point',
      density: 'large',
      areas: [
        { name: 'Lobby Entrance', code: 'LBY' },
        { name: 'Counter & Bar', code: 'BAR' },
      ],
      count: 2,
    },
    inventory: {
      areaGroupTitle: 'Storage Racks or Kits',
      areaAddLabel: '+ Add rack',
      areaHint: 'Each rack or storage group prints on its own sheet ready to laminate.',
      countLabel: 'Labels per rack',
      density: 'compact',
      areas: [
        { name: 'Supply Rack A', code: 'SUP' },
        { name: 'Equipment Cases', code: 'EQP' },
      ],
      count: 6,
    },
  };

  const state = {
    authenticated: false,
    user: null,
    activeTab: 'create',
    createMode: 'static',
    payloadType: 'url',
    logoImageDataUrl: '',
    lastRender: null,
    hubTab: 'events',
    events: [],
    eventsSource: '',
    reflinks: [],
    links: [],
    analyticsDays: 30,
    lastCreatedLink: null,
    activeDetailId: null,
    batchPreset: 'event',
    batchMode: 'offline',
    rowSeq: 10,
  };

  const $ = (id) => document.getElementById(id);

  function el(tag, attrs, text) {
    const node = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v === undefined || v === null) continue;
        if (k === 'className') node.className = v;
        else node.setAttribute(k, String(v));
      }
    }
    if (text !== undefined && text !== null) {
      node.textContent = String(text);
    }
    return node;
  }

  function showNotice(msg) {
    const bar = $('globalNotice');
    if (!msg) {
      bar.hidden = true;
      return;
    }
    bar.textContent = msg;
    bar.hidden = false;
    setTimeout(() => {
      if (bar.textContent === msg) bar.hidden = true;
    }, 5000);
  }

  function copyText(text, btn) {
    if (!navigator.clipboard) {
      showNotice(text);
      return;
    }
    navigator.clipboard.writeText(text).then(() => {
      const orig = btn.textContent;
      btn.textContent = 'Copied';
      setTimeout(() => {
        btn.textContent = orig;
      }, 1500);
    }).catch(() => showNotice('Copy failed — select and copy manually.'));
  }

  function currentDesignStyle(includeImage) {
    const mixPct = Number($('qrAccentMix').value) || 0;
    const scalePct = Number($('qrLogoScale').value) || 28;
    const logoMode = $('qrLogoMode').value;
    const style = {
      colorDark: $('qrColor').value || '#16181a',
      colorAccent: $('qrAccent').value || '#1b4f8c',
      accentMix: Math.round(mixPct) / 100,
      colorLight: $('qrBgColor').value || '#ffffff',
      transparentBg: $('qrTransparentBg').checked,
      contrastGuard: $('qrContrastGuard').checked,
      moduleStyle: $('qrModuleStyle').value || 'rounded',
      eyeStyle: $('qrEyeStyle').value || 'rounded',
      eyeAccent: $('qrEyeAccent').checked,
      logoMode: logoMode === 'image' ? (includeImage ? 'image' : 'none') : logoMode,
      logoShape: $('qrLogoShape').value || 'diamond',
      logoScale: Math.round(scalePct) / 100,
      logoBorder: $('qrLogoBorder').checked,
      logoText: $('qrLogoText').value.trim().slice(0, 6),
      headerText: $('qrHeaderText').value.trim().slice(0, 60),
      caption: $('qrCaption').value.trim().slice(0, 80),
      subCaption: $('qrSubCaption').value.trim().slice(0, 80),
    };
    if (includeImage && logoMode === 'image' && state.logoImageDataUrl) {
      style.logoImageDataUrl = state.logoImageDataUrl;
    }
    return style;
  }

  function currentPayload() {
    if (state.createMode === 'dynamic') {
      if (state.lastCreatedLink?.qrUrl) return state.lastCreatedLink.qrUrl;
      return $('destUrl').value.trim() || 'https://yourwebsite.com';
    }
    if (state.payloadType === 'url') {
      return $('destUrl').value.trim() || 'https://yourwebsite.com';
    }
    return window.QREngine.buildPayload(state.payloadType, {
      url: $('destUrl').value,
      ssid: $('wifiSsid').value,
      encryption: $('wifiEnc').value,
      password: $('wifiPass').value,
      hidden: $('wifiHidden').checked,
      text: $('plainText').value,
      email: $('emailAddr').value,
      subject: $('emailSubject').value,
      body: $('emailBody').value,
      phone: $('phoneNum').value,
      smsPhone: $('smsNum').value,
      smsBody: $('smsBody').value,
    });
  }

  function renderSvgInto(container, text, styleOpts, sizePx) {
    container.replaceChildren();
    if (!window.QREngine || !text) return null;
    const res = window.QREngine.renderQrSvg(text, { ...styleOpts, sizePx: sizePx || 512 });
    if (res && res.ok) {
      container.innerHTML = res.svg;
    }
    return res;
  }

  function triggerDownload(url, filename) {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  function downloadSvgString(svg, filename) {
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    triggerDownload(url, filename);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function downloadPngFromSvg(svg, filename, sizePx) {
    try {
      const dataUrl = await window.QREngine.svgToPngDataUrl(svg, sizePx || 1024);
      triggerDownload(dataUrl, filename);
    } catch (err) {
      showNotice(err.message || 'PNG export failed.');
    }
  }

  function openPrintCardWindow(sheetOf8) {
    const payload = currentPayload();
    if (!payload) {
      showNotice('Enter a link or content first.');
      return;
    }
    const style = currentDesignStyle(true);
    const res = window.QREngine.renderQrSvg(payload, { ...style, sizePx: 640 });
    if (!res.ok) {
      showNotice('Could not generate print card yet.');
      return;
    }
    const sizeInches = Number($('qrPrintSize').value) || 3;
    const html = window.QREngine.buildPrintDocumentHtml({
      title: style.caption || style.headerText || 'QR Studio Print Card',
      svg: res.svg,
      headerText: style.headerText,
      caption: style.caption,
      subCaption: style.subCaption,
      sizeInches,
      sheetOf8: Boolean(sheetOf8),
    });
    const win = window.open('', '_blank', 'width=860,height=720');
    if (!win) {
      showNotice('Pop-up blocked — allow pop-ups to open the print sheet.');
      return;
    }
    win.document.open();
    win.document.write(html);
    win.document.close();
  }

  async function apiFetch(path, opts) {
    const res = await fetch(path, opts);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Request failed (HTTP ${res.status})`);
    }
    return data;
  }

  // ---- Tabs ----
  function switchTab(name) {
    state.activeTab = name;
    document.querySelectorAll('.tab-btn').forEach((b) => {
      const active = b.dataset.tab === name;
      b.classList.toggle('active', active);
      b.setAttribute('aria-selected', String(active));
    });
    document.querySelectorAll('.tab-panel').forEach((p) => {
      const active = p.id === `tab-${name}`;
      p.classList.toggle('active', active);
      p.hidden = !active;
    });
    if (name === 'hub' && state.authenticated) {
      loadHubEvents();
      if (state.user?.isOperator && state.hubTab === 'reflinks') loadHubReflinks();
    }
    if (name === 'analytics') {
      if (state.authenticated) {
        loadAnalyticsOverview();
        loadLinks();
      } else {
        renderAnalyticsFtu();
        loadSession();
      }
    }
  }

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  // ---- Mode & Content Type ----
  function setCreateMode(mode) {
    state.createMode = mode === 'dynamic' ? 'dynamic' : 'static';
    $('modeStaticBtn').classList.toggle('active', state.createMode === 'static');
    $('modeDynamicBtn').classList.toggle('active', state.createMode === 'dynamic');

    const isDynamic = state.createMode === 'dynamic';
    $('staticContentWrap').hidden = isDynamic;
    $('urlFieldWrap').hidden = !isDynamic && state.payloadType !== 'url';
    $('dynamicUpsellCallout').hidden = !(isDynamic && !state.authenticated);
    $('dynamicFieldsWrap').hidden = !(isDynamic && state.authenticated);
    $('dynamicSaveRow').hidden = !(isDynamic && state.authenticated);
    $('hubEventPickerWrap').hidden = !(isDynamic && state.authenticated);
    updateCreatePreview();
  }

  $('modeStaticBtn').addEventListener('click', () => setCreateMode('static'));
  $('modeDynamicBtn').addEventListener('click', () => setCreateMode('dynamic'));

  function setPayloadType(type) {
    state.payloadType = type;
    document.querySelectorAll('[data-payloadtype]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.payloadtype === type);
    });
    document.querySelectorAll('.payload-pane').forEach((pane) => {
      pane.hidden = pane.dataset.pane !== type;
    });
    $('urlFieldWrap').hidden = state.createMode === 'static' && type !== 'url';
    updateCreatePreview();
  }

  document.querySelectorAll('[data-payloadtype]').forEach((btn) => {
    btn.addEventListener('click', () => setPayloadType(btn.dataset.payloadtype));
  });

  const BRAND_KIT_STORAGE_KEY = 'qrgen-brand-kit-v1';
  const BRAND_KIT_SCHEMA = 'qrgen.brand-kit/1';
  const BRAND_KIT_MAX_BYTES = 65536;
  const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
  const ALLOWED_MODULE_STYLES = new Set(['rounded', 'square', 'dots', 'soft-square', 'diamond-dots']);
  const ALLOWED_EYE_STYLES = new Set(['rounded', 'square', 'pill']);
  const ALLOWED_LOGO_SHAPES = new Set(['diamond', 'circle', 'rounded']);
  const ALLOWED_LOGO_MODES = new Set(['none', 'text']);
  const ALLOWED_PRINT_SIZES = new Set(['2', '3', '4', '6']);

  let brandKitStatusTimer = null;
  function setBrandKitStatus(msg) {
    const node = $('brandKitStatus');
    if (!node) return;
    if (brandKitStatusTimer) {
      clearTimeout(brandKitStatusTimer);
      brandKitStatusTimer = null;
    }
    if (!msg) {
      node.textContent = '';
      node.hidden = true;
      return;
    }
    node.textContent = String(msg);
    node.hidden = false;
    brandKitStatusTimer = setTimeout(() => {
      if (node.textContent === msg) {
        node.hidden = true;
      }
    }, 5000);
  }

  function cleanText(val, maxLen) {
    if (typeof val !== 'string') return '';
    return val.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, maxLen);
  }

  function collectBrandKit() {
    const logoModeRaw = $('qrLogoMode').value;
    return {
      colorDark: ($('qrColor').value || '#16181a').toLowerCase(),
      colorAccent: ($('qrAccent').value || '#1b4f8c').toLowerCase(),
      accentMix: Math.max(0, Math.min(100, Math.round(Number($('qrAccentMix').value) || 0))),
      colorLight: ($('qrBgColor').value || '#ffffff').toLowerCase(),
      transparentBg: Boolean($('qrTransparentBg').checked),
      contrastGuard: Boolean($('qrContrastGuard').checked),
      moduleStyle: ALLOWED_MODULE_STYLES.has($('qrModuleStyle').value) ? $('qrModuleStyle').value : 'rounded',
      eyeStyle: ALLOWED_EYE_STYLES.has($('qrEyeStyle').value) ? $('qrEyeStyle').value : 'rounded',
      eyeAccent: Boolean($('qrEyeAccent').checked),
      logoMode: ALLOWED_LOGO_MODES.has(logoModeRaw) ? logoModeRaw : 'none',
      logoShape: ALLOWED_LOGO_SHAPES.has($('qrLogoShape').value) ? $('qrLogoShape').value : 'diamond',
      logoText: cleanText($('qrLogoText').value, 6),
      logoScale: Math.max(15, Math.min(34, Math.round(Number($('qrLogoScale').value) || 28))),
      logoBorder: Boolean($('qrLogoBorder').checked),
      headerText: cleanText($('qrHeaderText').value, 60),
      caption: cleanText($('qrCaption').value, 80),
      subCaption: cleanText($('qrSubCaption').value, 80),
      printSize: ALLOWED_PRINT_SIZES.has($('qrPrintSize').value) ? $('qrPrintSize').value : '3',
    };
  }

  function validateBrandKit(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return { ok: false, error: 'Brand kit must be a JSON object.' };
    }
    if (raw.schema !== undefined && raw.schema !== BRAND_KIT_SCHEMA) {
      return { ok: false, error: 'Unsupported brand kit schema version.' };
    }
    const src = raw.kit && typeof raw.kit === 'object' && !Array.isArray(raw.kit) ? raw.kit : raw;
    const out = {};
    let recognized = 0;

    if (typeof src.colorDark === 'string' && HEX_COLOR_RE.test(src.colorDark)) {
      out.colorDark = src.colorDark.toLowerCase();
      recognized += 1;
    }
    if (typeof src.colorAccent === 'string' && HEX_COLOR_RE.test(src.colorAccent)) {
      out.colorAccent = src.colorAccent.toLowerCase();
      recognized += 1;
    }
    if (typeof src.colorLight === 'string' && HEX_COLOR_RE.test(src.colorLight)) {
      out.colorLight = src.colorLight.toLowerCase();
      recognized += 1;
    }
    if (typeof src.accentMix === 'number' && Number.isFinite(src.accentMix)) {
      out.accentMix = Math.max(0, Math.min(100, Math.round(src.accentMix)));
      recognized += 1;
    }
    if (typeof src.logoScale === 'number' && Number.isFinite(src.logoScale)) {
      out.logoScale = Math.max(15, Math.min(34, Math.round(src.logoScale)));
      recognized += 1;
    }
    if (typeof src.transparentBg === 'boolean') {
      out.transparentBg = src.transparentBg;
      recognized += 1;
    }
    if (typeof src.contrastGuard === 'boolean') {
      out.contrastGuard = src.contrastGuard;
      recognized += 1;
    }
    if (typeof src.eyeAccent === 'boolean') {
      out.eyeAccent = src.eyeAccent;
      recognized += 1;
    }
    if (typeof src.logoBorder === 'boolean') {
      out.logoBorder = src.logoBorder;
      recognized += 1;
    }
    if (typeof src.moduleStyle === 'string' && ALLOWED_MODULE_STYLES.has(src.moduleStyle)) {
      out.moduleStyle = src.moduleStyle;
      recognized += 1;
    }
    if (typeof src.eyeStyle === 'string' && ALLOWED_EYE_STYLES.has(src.eyeStyle)) {
      out.eyeStyle = src.eyeStyle;
      recognized += 1;
    }
    if (typeof src.logoShape === 'string' && ALLOWED_LOGO_SHAPES.has(src.logoShape)) {
      out.logoShape = src.logoShape;
      recognized += 1;
    }
    if (typeof src.logoMode === 'string' && ALLOWED_LOGO_MODES.has(src.logoMode)) {
      out.logoMode = src.logoMode;
      recognized += 1;
    }
    if (typeof src.logoText === 'string') {
      out.logoText = cleanText(src.logoText, 6);
      recognized += 1;
    }
    if (typeof src.headerText === 'string') {
      out.headerText = cleanText(src.headerText, 60);
      recognized += 1;
    }
    if (typeof src.caption === 'string') {
      out.caption = cleanText(src.caption, 80);
      recognized += 1;
    }
    if (typeof src.subCaption === 'string') {
      out.subCaption = cleanText(src.subCaption, 80);
      recognized += 1;
    }
    if (src.printSize !== undefined && ALLOWED_PRINT_SIZES.has(String(src.printSize))) {
      out.printSize = String(src.printSize);
      recognized += 1;
    }

    if (recognized === 0) {
      return { ok: false, error: 'No valid brand kit settings found in JSON.' };
    }
    return { ok: true, kit: out };
  }

  function syncPaletteSwatch() {
    const dark = ($('qrColor').value || '').toLowerCase();
    const accent = ($('qrAccent').value || '').toLowerCase();
    const mix = Math.round(Number($('qrAccentMix').value) || 0);
    let matchedKey = '';
    for (const [key, p] of Object.entries(PALETTES)) {
      if (p.dark.toLowerCase() === dark && p.accent.toLowerCase() === accent && p.mix === mix) {
        matchedKey = key;
        break;
      }
    }
    document.querySelectorAll('[data-palette]').forEach((b) => {
      b.classList.toggle('active', b.dataset.palette === matchedKey);
    });
    $('paletteLabel').textContent = matchedKey ? PALETTES[matchedKey].label : 'Custom';
  }

  function applyBrandKit(kit) {
    if (!kit || typeof kit !== 'object') return;
    if (kit.colorDark !== undefined) $('qrColor').value = kit.colorDark;
    if (kit.colorAccent !== undefined) $('qrAccent').value = kit.colorAccent;
    if (kit.colorLight !== undefined) $('qrBgColor').value = kit.colorLight;
    if (kit.accentMix !== undefined) $('qrAccentMix').value = String(kit.accentMix);
    if (kit.transparentBg !== undefined) $('qrTransparentBg').checked = kit.transparentBg;
    if (kit.contrastGuard !== undefined) $('qrContrastGuard').checked = kit.contrastGuard;
    if (kit.moduleStyle !== undefined) $('qrModuleStyle').value = kit.moduleStyle;
    if (kit.eyeStyle !== undefined) $('qrEyeStyle').value = kit.eyeStyle;
    if (kit.eyeAccent !== undefined) $('qrEyeAccent').checked = kit.eyeAccent;
    if (kit.logoMode !== undefined) $('qrLogoMode').value = kit.logoMode;
    if (kit.logoShape !== undefined) $('qrLogoShape').value = kit.logoShape;
    if (kit.logoText !== undefined) $('qrLogoText').value = kit.logoText;
    if (kit.logoScale !== undefined) $('qrLogoScale').value = String(kit.logoScale);
    if (kit.logoBorder !== undefined) $('qrLogoBorder').checked = kit.logoBorder;
    if (kit.headerText !== undefined) $('qrHeaderText').value = kit.headerText;
    if (kit.caption !== undefined) $('qrCaption').value = kit.caption;
    if (kit.subCaption !== undefined) $('qrSubCaption').value = kit.subCaption;
    if (kit.printSize !== undefined) $('qrPrintSize').value = kit.printSize;
    syncLogoControls();
    syncPaletteSwatch();
    updateCreatePreview();
    if ($('batchApplyStyle').checked) updateBatchPreview();
  }

  function persistBrandKit() {
    try {
      const payload = {
        schema: BRAND_KIT_SCHEMA,
        savedAt: new Date().toISOString(),
        kit: collectBrandKit(),
      };
      window.localStorage.setItem(BRAND_KIT_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota or private-mode errors silently.
    }
  }

  function restoreBrandKit() {
    try {
      const rawStr = window.localStorage.getItem(BRAND_KIT_STORAGE_KEY);
      if (!rawStr) return false;
      const parsed = JSON.parse(rawStr);
      const checked = validateBrandKit(parsed);
      if (!checked.ok) return false;
      applyBrandKit(checked.kit);
      return true;
    } catch {
      return false;
    }
  }

  const BRAND_KIT_FIELD_IDS = new Set([
    'qrColor', 'qrAccent', 'qrAccentMix', 'qrBgColor',
    'qrTransparentBg', 'qrContrastGuard', 'qrModuleStyle', 'qrEyeStyle',
    'qrEyeAccent', 'qrLogoMode', 'qrLogoShape', 'qrLogoText',
    'qrLogoScale', 'qrLogoBorder', 'qrHeaderText', 'qrCaption',
    'qrSubCaption', 'qrPrintSize',
  ]);

  function exportBrandKit() {
    const kit = collectBrandKit();
    const payload = {
      schema: BRAND_KIT_SCHEMA,
      exportedAt: new Date().toISOString(),
      kit,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    triggerDownload(url, 'qrgen-brand-kit.json');
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setBrandKitStatus('Exported Brand Kit (qrgen-brand-kit.json).');
    showNotice('Exported Brand Kit (qrgen-brand-kit.json).');
  }

  const exportBrandKitBtn = $('exportBrandKitBtn');
  if (exportBrandKitBtn) {
    exportBrandKitBtn.addEventListener('click', exportBrandKit);
  }
  const importBrandKitBtn = $('importBrandKitBtn');
  const importBrandKitFile = $('importBrandKitFile');
  if (importBrandKitBtn && importBrandKitFile) {
    importBrandKitBtn.addEventListener('click', () => {
      importBrandKitFile.value = '';
      importBrandKitFile.click();
    });
    importBrandKitFile.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      if (file.size > BRAND_KIT_MAX_BYTES) {
        const msg = 'Brand kit file is too large (max 64 KB).';
        setBrandKitStatus(msg);
        showNotice(msg);
        return;
      }
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        const checked = validateBrandKit(parsed);
        if (!checked.ok) {
          setBrandKitStatus(checked.error);
          showNotice(checked.error);
          return;
        }
        applyBrandKit(checked.kit);
        persistBrandKit();
        const okMsg = `Imported Brand Kit from ${cleanText(file.name, 60) || 'JSON file'}.`;
        setBrandKitStatus(okMsg);
        showNotice(okMsg);
      } catch {
        const errMsg = 'Could not import Brand Kit — file is not valid JSON.';
        setBrandKitStatus(errMsg);
        showNotice(errMsg);
      }
    });
  }

  // ---- Color Palettes ----
  document.querySelectorAll('[data-palette]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.palette;
      const p = PALETTES[key];
      if (!p) return;
      document.querySelectorAll('[data-palette]').forEach((b) => {
        b.classList.toggle('active', b.dataset.palette === key);
      });
      $('qrColor').value = p.dark;
      $('qrAccent').value = p.accent;
      $('qrAccentMix').value = String(p.mix);
      $('paletteLabel').textContent = p.label;
      persistBrandKit();
      updateCreatePreview();
      if ($('batchApplyStyle').checked) updateBatchPreview();
    });
  });

  // ---- Logo Mode ----
  function syncLogoControls() {
    const mode = $('qrLogoMode').value;
    $('logoUploadWrap').hidden = mode !== 'image';
    $('logoTextWrap').hidden = mode !== 'text';
    $('logoOptionsWrap').hidden = mode === 'none';
  }

  $('qrLogoMode').addEventListener('change', () => {
    syncLogoControls();
    persistBrandKit();
    updateCreatePreview();
    if ($('batchApplyStyle').checked) updateBatchPreview();
  });

  $('qrLogoFile').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    $('logoFileStatus').textContent = 'Processing logo…';
    try {
      const dataUrl = await window.QREngine.normalizeUploadedLogo(file);
      state.logoImageDataUrl = dataUrl;
      $('logoFileStatus').textContent = `Loaded ${file.name} (256px max, local only).`;
      updateCreatePreview();
      if ($('batchApplyStyle').checked) updateBatchPreview();
    } catch (err) {
      state.logoImageDataUrl = '';
      $('logoFileStatus').textContent = err.message;
    }
  });

  $('clearLogoBtn').addEventListener('click', () => {
    state.logoImageDataUrl = '';
    $('qrLogoFile').value = '';
    $('logoFileStatus').textContent = '';
    updateCreatePreview();
    if ($('batchApplyStyle').checked) updateBatchPreview();
  });

  // ---- Auth ----
  function renderAnalyticsFtu() {
    const ftuWrap = $('analyticsFtuWrap');
    if (!ftuWrap) return;
    ftuWrap.hidden = false;
    if (window.SSUI) {
      window.SSUI.renderFtu(ftuWrap, {
        eyebrow: 'First dynamic link',
        title: 'Create your first tracked QR link in 3 steps',
        subtitle: 'Editable shortlinks let you change the destination after printing and separate QR scans from shared clicks.',
        steps: [
          { title: 'Pick Dynamic Link mode', desc: 'Open Design QR Code and switch the mode toggle to Dynamic Link.' },
          { title: 'Set destination & branding', desc: 'Paste your target URL and style colors, shapes, or center logo.' },
          { title: 'Save & download', desc: 'Mint /q/code and track bot-filtered scans right here.' },
        ],
        ctaLabel: 'Create first dynamic link',
        onCta: () => {
          switchTab('create');
          setCreateMode('dynamic');
        },
      });
    }
  }

  async function loadSession() {
    const params = new URLSearchParams(window.location.search);
    const signinErr = params.get('signin');
    if (signinErr) {
      showNotice(`Sign-in did not complete (${signinErr}). Please try again.`);
      window.history.replaceState({}, '', window.location.pathname);
    }

    const sessionLoadingWrap = $('sessionLoadingWrap');
    const sessionAlertBox = $('sessionAlertBox');
    const analyticsLoadingWrap = $('analyticsLoadingWrap');
    const analyticsAlertBox = $('analyticsAlertBox');
    const analyticsPanel = $('tab-analytics');

    if (window.SSUI) {
      if (sessionAlertBox) window.SSUI.clearAlert(sessionAlertBox);
      if (analyticsAlertBox) window.SSUI.clearAlert(analyticsAlertBox);
    }
    if (sessionLoadingWrap) {
      sessionLoadingWrap.hidden = false;
      if (window.SSUI) {
        window.SSUI.setBusy(sessionLoadingWrap, true);
        window.SSUI.setIndeterminate(sessionLoadingWrap, true, 'Checking QR Studio workspace…');
      }
    }
    if (state.activeTab === 'analytics' && analyticsLoadingWrap) {
      analyticsLoadingWrap.hidden = false;
      if (analyticsPanel) analyticsPanel.setAttribute('aria-busy', 'true');
      if (window.SSUI) window.SSUI.setIndeterminate(analyticsLoadingWrap, true, 'Checking links & scan workspace…');
    }

    try {
      const data = await apiFetch('/api/me');
      state.authenticated = Boolean(data.authenticated && data.user);
      state.user = data.user || null;
      if (window.SSUI) {
        if (sessionAlertBox) window.SSUI.clearAlert(sessionAlertBox);
        if (analyticsAlertBox) window.SSUI.clearAlert(analyticsAlertBox);
      }
    } catch (err) {
      state.authenticated = false;
      state.user = null;
      const msg = (err && err.message) || 'Could not reach QR Studio API. Offline static QR designer still works.';
      if (window.SSUI && sessionAlertBox) {
        window.SSUI.showAlert(sessionAlertBox, {
          title: 'Workspace sync unavailable',
          message: msg,
          onRetry: loadSession,
          helpHref: '/help',
          supportEmail: 'hello@setandsignal.com',
        });
      }
      if (state.activeTab === 'analytics' && window.SSUI && analyticsAlertBox) {
        window.SSUI.showAlert(analyticsAlertBox, {
          title: 'Could not check your links workspace',
          message: msg,
          onRetry: loadSession,
          helpHref: '/help',
          supportEmail: 'hello@setandsignal.com',
        });
      }
    } finally {
      if (sessionLoadingWrap) {
        if (window.SSUI) window.SSUI.setBusy(sessionLoadingWrap, false);
        sessionLoadingWrap.hidden = true;
      }
      if (state.activeTab === 'analytics' && !state.authenticated && analyticsLoadingWrap) {
        if (analyticsPanel) analyticsPanel.removeAttribute('aria-busy');
        analyticsLoadingWrap.hidden = true;
      }
    }
    renderAuthState();
  }

  function syncRibbonAccountAndMode() {
    const ribbon = window.SSToolboxRibbon;
    if (!ribbon) return;
    if (state.authenticated && state.user) {
      if (typeof ribbon.setAccount === 'function') {
        ribbon.setAccount({
          tier: state.user.plan || state.user.tier || (state.user.isOperator ? 'house' : ''),
          enabledApps: Array.isArray(state.user.enabledApps) ? state.user.enabledApps : null,
          features: state.user.features && typeof state.user.features === 'object' ? state.user.features : null,
          syncConnected: Boolean(state.user.orgSlug && state.user.orgSlug !== 'default'),
          isHouseOperator: Boolean(state.user.isOperator === true),
        });
      }
      if (typeof ribbon.setDataMode === 'function') {
        ribbon.setDataMode('live');
      }
    } else {
      if (typeof ribbon.clearAccount === 'function') {
        ribbon.clearAccount();
      }
      if (typeof ribbon.setDataMode === 'function') {
        ribbon.setDataMode('local');
      }
    }
  }

  function ensureRibbonLoadedForAuth() {
    window.__ssAuthed = Boolean(state.authenticated && state.user);
    if (!window.__ssAuthed) {
      // Bare `/` stays ribbon-free for anonymous visitors; only update when already mounted (hub-linked).
      syncRibbonAccountAndMode();
      return;
    }
    if (window.SSToolboxRibbon && typeof window.SSToolboxRibbon.refresh === 'function') {
      syncRibbonAccountAndMode();
      return;
    }
    if (document.getElementById('ss-toolbox-ribbon-auth-loader')) return;
    const s = document.createElement('script');
    s.id = 'ss-toolbox-ribbon-auth-loader';
    s.src = '/ss-toolbox-ribbon.js?v=20261225e';
    s.setAttribute('data-ss-app', 'qr-studio');
    s.setAttribute('data-ss-conditional', 'hub-or-auth');
    s.addEventListener('load', syncRibbonAccountAndMode);
    document.body.appendChild(s);
  }

  function renderAuthState() {
    ensureRibbonLoadedForAuth();
    const slot = $('authSlot');
    slot.replaceChildren();
    if (state.authenticated && state.user) {
      const pill = el('span', { className: 'user-pill' });
      pill.appendChild(el('span', null, state.user.name || state.user.email));
      if (state.user.isOperator) {
        pill.appendChild(el('span', { className: 'badge badge-neutral' }, 'Operator'));
      }
      const outForm = el('form', { method: 'post', action: '/logout', style: 'display:inline;margin:0;' });
      const outBtn = el('button', { type: 'submit' }, 'Sign out');
      outForm.appendChild(outBtn);
      pill.appendChild(outForm);
      slot.appendChild(pill);
    } else {
      slot.appendChild(
        el('a', { href: '/auth/hub?next=/', className: 'btn-secondary btn-sm' }, 'Free Dynamic Links'),
      );
    }

    // Keep Events & Reflinks hidden when logged out
    $('hubTabBtn').hidden = !state.authenticated;
    if (!state.authenticated && state.activeTab === 'hub') switchTab('create');

    $('hubSignInGate').hidden = state.authenticated;
    $('hubWorkspace').hidden = !state.authenticated;
    $('reflinksTabBtn').hidden = !(state.authenticated && state.user?.isOperator);

    $('analyticsSignInGate').hidden = state.authenticated;
    $('analyticsWorkspace').hidden = !state.authenticated;
    $('referralBox').hidden = state.authenticated;

    setCreateMode(state.authenticated ? state.createMode : 'static');
    setBatchMode(state.authenticated ? state.batchMode : 'offline');

    if (state.authenticated) {
      loadHubEvents();
      if (state.activeTab === 'analytics') {
        loadAnalyticsOverview();
        loadLinks();
      }
    } else if (state.activeTab === 'analytics') {
      renderAnalyticsFtu();
    }
    updateCreatePreview();
  }

  // ---- Tab 1 Preview & Save ----
  function updateCreatePreview() {
    const style = currentDesignStyle(true);
    $('qrColorHex').textContent = style.colorDark;
    $('qrAccentHex').textContent = style.colorAccent;
    $('qrBgColorHex').textContent = style.colorLight;
    $('qrAccentMixVal').textContent = `${Math.round(style.accentMix * 100)}%`;
    $('qrLogoScaleVal').textContent = `${Math.round(style.logoScale * 100)}%`;

    const payload = currentPayload();
    const box = $('createQrBox');
    box.classList.toggle('is-transparent', style.transparentBg);

    const headEl = $('createPreviewHead');
    headEl.textContent = style.headerText;
    headEl.hidden = !style.headerText;

    const codeEl = $('createPreviewCode');
    codeEl.textContent = style.caption;
    codeEl.hidden = !style.caption;

    const metaEl = $('createPreviewMeta');
    metaEl.textContent = style.subCaption;
    metaEl.hidden = !style.subCaption;

    const res = renderSvgInto(box, payload, style, 220);
    state.lastRender = res;

    const contrastPill = $('pillContrast');
    const levelPill = $('pillLevel');
    const logoPill = $('pillLogo');

    if (!res || !res.ok) {
      contrastPill.textContent = payload ? 'Encoder loading' : 'Enter content to preview';
      contrastPill.className = 'safety-pill is-warn';
      logoPill.hidden = true;
      return;
    }

    if (res.scannable) {
      contrastPill.textContent = `${res.minContrast}:1 · Scan-safe`;
      contrastPill.className = 'safety-pill';
    } else {
      contrastPill.textContent = `${res.minContrast}:1 · Low contrast`;
      contrastPill.className = 'safety-pill is-warn';
    }
    levelPill.textContent = `Level ${res.level}`;
    if (res.logoActive) {
      logoPill.hidden = false;
      logoPill.textContent = `Logo: ${res.coverPct}% · Safe`;
      logoPill.className = 'safety-pill';
    } else {
      logoPill.hidden = true;
    }
  }

  $('createForm').addEventListener('input', (e) => {
    if (e.target.id === 'destUrl' || e.target.id === 'customSlug') {
      state.lastCreatedLink = null;
      $('createdResultBox').hidden = true;
      if (e.target.id === 'destUrl') {
        const prefillNotice = $('prefillNotice');
        if (prefillNotice) prefillNotice.hidden = true;
      }
    }
    if (e.target.id === 'qrColor' || e.target.id === 'qrAccent' || e.target.id === 'qrAccentMix') {
      $('paletteLabel').textContent = 'Custom';
      document.querySelectorAll('[data-palette]').forEach((b) => b.classList.remove('active'));
    }
    if (BRAND_KIT_FIELD_IDS.has(e.target.id)) {
      persistBrandKit();
    }
    updateCreatePreview();
    if ($('batchApplyStyle').checked) updateBatchPreview();
  });

  $('createForm').addEventListener('change', (e) => {
    if (BRAND_KIT_FIELD_IDS.has(e.target.id)) {
      persistBrandKit();
    }
    updateCreatePreview();
    if ($('batchApplyStyle').checked) updateBatchPreview();
  });

  $('hubEventSelect').addEventListener('change', () => {
    const evId = $('hubEventSelect').value;
    const ev = state.events.find((item) => item.id === evId);
    if (!ev) return;
    $('destUrl').value = ev.suggestedUrl;
    $('linkTitle').value = ev.name;
    $('utmCampaign').value = ev.code || ev.id;
    $('utmSource').value = $('utmSource').value || 'qr_studio';
    $('utmMedium').value = $('utmMedium').value || 'qr';
    state.lastCreatedLink = null;
    $('createdResultBox').hidden = true;
    updateCreatePreview();
  });

  $('createForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (state.createMode !== 'dynamic' || !state.authenticated) {
      updateCreatePreview();
      return;
    }
    const status = $('createStatus');
    const dest = $('destUrl').value.trim();
    const btn = $('createSubmitBtn');
    btn.disabled = true;
    status.textContent = 'Saving dynamic shortlink…';
    try {
      const evId = $('hubEventSelect').value;
      const ev = state.events.find((x) => x.id === evId);
      const expiresRaw = $('linkExpires').value;
      const payload = {
        destinationUrl: dest,
        title: $('linkTitle').value.trim() || undefined,
        slug: $('customSlug').value.trim() || undefined,
        sourceKind: ev ? 'ss_event' : 'custom',
        sourceId: ev ? ev.id : undefined,
        entityType: ev ? 'event' : 'custom',
        entityId: ev ? ev.id : undefined,
        eventId: ev ? ev.id : undefined,
        eventName: ev ? ev.name : undefined,
        utmSource: $('utmSource').value.trim() || undefined,
        utmMedium: $('utmMedium').value.trim() || undefined,
        utmCampaign: $('utmCampaign').value.trim() || undefined,
        utmContent: $('utmContent').value.trim() || undefined,
        expiresAt: expiresRaw ? new Date(expiresRaw).toISOString() : undefined,
        tags: $('linkTags').value.trim() || undefined,
        qrStyle: currentDesignStyle(false),
      };
      const data = await apiFetch('/api/links', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });
      state.lastCreatedLink = data.link;
      $('resShortUrl').textContent = data.link.shortUrl;
      $('resQrUrl').textContent = data.link.qrUrl;
      $('createdResultBox').hidden = false;
      status.textContent = `Saved! Shortlink /r/${data.link.code} and QR /q/${data.link.code} are live.`;
      updateCreatePreview();
    } catch (err) {
      status.textContent = err.message;
    } finally {
      btn.disabled = false;
    }
  });

  $('copyShortBtn').addEventListener('click', () => {
    if (state.lastCreatedLink) copyText(state.lastCreatedLink.shortUrl, $('copyShortBtn'));
  });
  $('copyQrBtn').addEventListener('click', () => {
    if (state.lastCreatedLink) copyText(state.lastCreatedLink.qrUrl, $('copyQrBtn'));
  });

  $('downloadSvgBtn').addEventListener('click', () => {
    const payload = currentPayload();
    if (!payload) {
      showNotice('Enter a link or content first.');
      return;
    }
    const style = currentDesignStyle(true);
    const res = window.QREngine.renderQrSvg(payload, { ...style, sizePx: 512 });
    if (!res.ok) return;
    const name = state.lastCreatedLink ? `qr-${state.lastCreatedLink.code}.svg` : 'qr-studio-code.svg';
    downloadSvgString(res.svg, name);
  });

  $('downloadPngBtn').addEventListener('click', () => {
    const payload = currentPayload();
    if (!payload) {
      showNotice('Enter a link or content first.');
      return;
    }
    const style = currentDesignStyle(true);
    const res = window.QREngine.renderQrSvg(payload, { ...style, sizePx: 1024 });
    if (!res.ok) return;
    const name = state.lastCreatedLink ? `qr-${state.lastCreatedLink.code}.png` : 'qr-studio-code.png';
    downloadPngFromSvg(res.svg, name, 1024);
  });

  $('downloadPdfBtn').addEventListener('click', () => {
    const payload = currentPayload();
    if (!payload) {
      showNotice('Enter a link or content first.');
      return;
    }
    const style = currentDesignStyle(true);
    const pdfStr = window.QREngine.buildPrintPdfString(payload, {
      colorDark: style.colorDark,
      colorLight: style.colorLight,
      errorLevel: style.errorLevel || 'H',
      headerText: $('qrHeaderText').value.trim(),
      caption: $('qrCaption').value.trim(),
      subCaption: $('qrSubCaption').value.trim(),
      sizeIn: Number($('qrPrintSize').value) || 3,
    });
    if (!pdfStr) return;
    const blob = new Blob([pdfStr], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = state.lastCreatedLink ? `qr-${state.lastCreatedLink.code}.pdf` : 'qr-studio-code.pdf';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showNotice('Downloaded print-ready vector PDF.');
  });

  $('printCardBtn').addEventListener('click', () => openPrintCardWindow(false));
  $('printSheet8Btn').addEventListener('click', () => openPrintCardWindow(true));

  // ---- Tab 4: Events & Reflinks (Signed in) ----
  document.querySelectorAll('[data-hubtab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.hubTab = btn.dataset.hubtab;
      document.querySelectorAll('[data-hubtab]').forEach((b) => {
        b.classList.toggle('active', b.dataset.hubtab === state.hubTab);
      });
      $('hubEventsPane').hidden = state.hubTab !== 'events';
      $('hubReflinksPane').hidden = state.hubTab !== 'reflinks';
      if (state.hubTab === 'reflinks') loadHubReflinks();
    });
  });

  async function loadHubEvents() {
    if (!state.authenticated) return;
    const q = encodeURIComponent($('hubEventSearch').value.trim());
    const archived = $('hubShowArchived').checked ? '1' : '0';
    try {
      const data = await apiFetch(`/api/hub/events?q=${q}&archived=${archived}`);
      state.events = data.events || [];
      state.eventsSource = data.source || '';
      $('hubSourcePill').textContent = `${state.events.length} events (${state.eventsSource === 'hub_db' ? 'Hub D1' : 'Public API'})`;
      populateEventSelects();
      renderHubEvents();
    } catch (err) {
      $('hubSourcePill').textContent = err.message;
    }
  }

  function populateEventSelects() {
    const select = $('hubEventSelect');
    const prev = select.value;
    select.replaceChildren();
    select.appendChild(el('option', { value: '' }, '— Custom URL (or choose an event) —'));
    state.events.slice(0, 120).forEach((ev) => {
      const label = [ev.date, ev.name, ev.venue].filter(Boolean).join(' · ');
      select.appendChild(el('option', { value: ev.id }, label));
    });
    select.value = prev;

    const refSel = $('hubRefEventFilter');
    const prevRef = refSel.value;
    refSel.replaceChildren();
    refSel.appendChild(el('option', { value: '' }, 'All events'));
    state.events.slice(0, 120).forEach((ev) => {
      refSel.appendChild(el('option', { value: ev.id }, `${ev.date ? ev.date + ' · ' : ''}${ev.name}`));
    });
    refSel.value = prevRef;
    $('syncEventReflinksBtn').disabled = !refSel.value;
  }

  function renderHubEvents() {
    const list = $('hubEventsList');
    list.replaceChildren();
    if (!state.events.length) {
      list.appendChild(el('div', { className: 'empty-card' }, 'No matching events found.'));
      return;
    }
    state.events.slice(0, 80).forEach((ev) => {
      const card = el('div', { className: 'hub-item' });
      const main = el('div', { className: 'hub-item-main' });
      const titleRow = el('div', { className: 'hub-item-title' }, ev.name);
      if (ev.live) titleRow.appendChild(el('span', { className: 'badge badge-ok' }, 'Live'));
      if (ev.draft) titleRow.appendChild(el('span', { className: 'badge badge-warn' }, 'Draft'));
      if (ev.archived) titleRow.appendChild(el('span', { className: 'badge badge-neutral' }, 'Archived'));
      main.appendChild(titleRow);
      main.appendChild(
        el('div', { className: 'hub-item-meta' }, [ev.date, ev.time, ev.venue, ev.code].filter(Boolean).join(' · ')),
      );
      main.appendChild(el('div', { className: 'mono-sm', style: 'margin-top:2px;' }, ev.suggestedUrl));

      const actions = el('div', { className: 'action-cluster' });
      const createBtn = el('button', { type: 'button', className: 'btn-primary btn-sm' }, 'Create QR');
      createBtn.addEventListener('click', () => {
        setCreateMode('dynamic');
        $('hubEventSelect').value = ev.id;
        $('destUrl').value = ev.suggestedUrl;
        $('linkTitle').value = ev.name;
        $('utmCampaign').value = ev.code || ev.id;
        $('utmSource').value = 'ss_event';
        $('utmMedium').value = 'qr';
        state.lastCreatedLink = null;
        $('createdResultBox').hidden = true;
        switchTab('create');
        updateCreatePreview();
      });
      const printBtn = el('button', { type: 'button', className: 'btn-secondary btn-sm' }, 'Print Sheet');
      printBtn.addEventListener('click', () => {
        $('batchDestUrl').value = ev.suggestedUrl;
        $('batchEventName').value = ev.name;
        $('batchEventId').value = ev.id;
        $('batchPrefix').value = (ev.code || ev.id).toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 10) || 'ev';
        setBatchMode(state.authenticated ? 'tracked' : 'offline');
        switchTab('batch');
        updateBatchPreview();
      });
      actions.appendChild(createBtn);
      actions.appendChild(printBtn);
      card.appendChild(main);
      card.appendChild(actions);
      list.appendChild(card);
    });
  }

  let evTimer;
  $('hubEventSearch').addEventListener('input', () => {
    clearTimeout(evTimer);
    evTimer = setTimeout(loadHubEvents, 220);
  });
  $('hubShowArchived').addEventListener('change', loadHubEvents);
  $('hubRefreshEventsBtn').addEventListener('click', loadHubEvents);

  async function loadHubReflinks() {
    if (!state.authenticated || !state.user?.isOperator) return;
    const q = encodeURIComponent($('hubRefSearch').value.trim());
    const ev = encodeURIComponent($('hubRefEventFilter').value);
    $('syncEventReflinksBtn').disabled = !$('hubRefEventFilter').value;
    try {
      const data = await apiFetch(`/api/hub/reflinks?q=${q}&event=${ev}`);
      state.reflinks = data.reflinks || [];
      $('hubRefStatus').textContent = `${state.reflinks.length} promo reflinks loaded.`;
      renderHubReflinks();
    } catch (err) {
      $('hubRefStatus').textContent = err.message;
    }
  }

  function renderHubReflinks() {
    const list = $('hubReflinksList');
    list.replaceChildren();
    if (!state.reflinks.length) {
      list.appendChild(el('div', { className: 'empty-card' }, 'No matching promo reflinks found.'));
      return;
    }
    state.reflinks.slice(0, 100).forEach((r) => {
      const card = el('div', { className: 'hub-item' });
      const main = el('div', { className: 'hub-item-main' });
      const title = el('div', { className: 'hub-item-title' });
      title.appendChild(el('code', null, r.code));
      title.appendChild(el('span', null, r.eventName || r.event || 'Reflink'));
      if (r.syncedCode) {
        title.appendChild(el('span', { className: 'badge badge-ok' }, `Synced: /q/${r.syncedCode}`));
      }
      main.appendChild(title);
      main.appendChild(
        el(
          'div',
          { className: 'hub-item-meta' },
          [r.eventDate, r.venue, r.src ? `src: ${r.src}` : '', r.surface ? `surface: ${r.surface}` : '', r.promoter ? `promoter: ${r.promoter}` : '']
            .filter(Boolean)
            .join(' · '),
        ),
      );

      const actions = el('div', { className: 'action-cluster' });
      if (r.syncedLinkId) {
        const viewBtn = el('button', { type: 'button', className: 'btn-secondary btn-sm' }, 'Analytics');
        viewBtn.addEventListener('click', () => {
          switchTab('analytics');
          openLinkDetail(r.syncedLinkId);
        });
        actions.appendChild(viewBtn);
      } else {
        const mintBtn = el('button', { type: 'button', className: 'btn-primary btn-sm' }, 'Mint QR');
        mintBtn.addEventListener('click', async () => {
          mintBtn.disabled = true;
          try {
            const res = await apiFetch('/api/links/sync-reflinks', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ codes: [r.code] }),
            });
            showNotice(`Minted tracked QR & shortlink for reflink ${r.code} (${res.created} created).`);
            await loadHubReflinks();
          } catch (err) {
            showNotice(err.message);
            mintBtn.disabled = false;
          }
        });
        actions.appendChild(mintBtn);
      }
      card.appendChild(main);
      card.appendChild(actions);
      list.appendChild(card);
    });
  }

  let refTimer;
  $('hubRefSearch').addEventListener('input', () => {
    clearTimeout(refTimer);
    refTimer = setTimeout(loadHubReflinks, 220);
  });
  $('hubRefEventFilter').addEventListener('change', loadHubReflinks);
  $('hubRefreshReflinksBtn').addEventListener('click', loadHubReflinks);

  $('syncEventReflinksBtn').addEventListener('click', async () => {
    const eventId = $('hubRefEventFilter').value;
    if (!eventId) return;
    const btn = $('syncEventReflinksBtn');
    btn.disabled = true;
    try {
      const res = await apiFetch('/api/links/sync-reflinks', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ eventId }),
      });
      $('hubRefStatus').textContent = `Synced ${res.created} new reflinks (${res.skipped} already synced).`;
      await loadHubReflinks();
      if (res.links?.length) {
        renderPrintableLinksSheet(
          res.links.map((l) => ({
            ...l,
            areaName: l.event_name || 'Promoter Reflinks',
            areaCode: l.promoter || l.utm_source || 'REF',
            sequence: l.code,
          })),
          'Promoter Reflink Cards',
        );
        switchTab('batch');
      }
    } catch (err) {
      $('hubRefStatus').textContent = err.message;
    } finally {
      btn.disabled = false;
    }
  });

  // ---- Tab 3: My Links & Scans ----
  document.querySelectorAll('[data-days]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.analyticsDays = Number(btn.dataset.days) || 30;
      document.querySelectorAll('[data-days]').forEach((b) => {
        b.classList.toggle('active', Number(b.dataset.days) === state.analyticsDays);
      });
      loadAnalyticsOverview();
      if (state.activeDetailId) openLinkDetail(state.activeDetailId);
    });
  });

  $('refreshAnalyticsBtn').addEventListener('click', () => {
    loadAnalyticsOverview();
    loadLinks();
    if (state.activeDetailId) openLinkDetail(state.activeDetailId);
  });

  function renderSvgTrendChart(container, series) {
    container.replaceChildren();
    if (!series?.length) {
      container.appendChild(el('p', { className: 'hint' }, 'No scan data in this date range yet.'));
      return;
    }
    const maxVal = Math.max(1, ...series.map((d) => (d.qrHits || 0) + (d.linkHits || 0)));
    const w = 680;
    const h = 150;
    const padX = 24;
    const padTop = 10;
    const padBot = 24;
    const plotW = w - padX * 2;
    const plotH = h - padTop - padBot;
    const barW = Math.max(3, Math.floor(plotW / series.length) - 2);
    const step = plotW / series.length;

    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'Daily QR and shortlink scan trend');

    const axis = document.createElementNS(svgNS, 'line');
    axis.setAttribute('x1', String(padX));
    axis.setAttribute('x2', String(w - padX));
    axis.setAttribute('y1', String(h - padBot));
    axis.setAttribute('y2', String(h - padBot));
    axis.setAttribute('stroke', '#bfb7a7');
    svg.appendChild(axis);

    series.forEach((d, idx) => {
      const qr = d.qrHits || 0;
      const lk = d.linkHits || 0;
      const qrH = Math.round((qr / maxVal) * plotH);
      const lkH = Math.round((lk / maxVal) * plotH);
      const x = padX + idx * step + (step - barW) / 2;

      const g = document.createElementNS(svgNS, 'g');
      const title = document.createElementNS(svgNS, 'title');
      title.textContent = `${d.day}: ${qr} QR, ${lk} link, ${d.botHits || 0} bots`;
      g.appendChild(title);

      if (qrH > 0) {
        const rQr = document.createElementNS(svgNS, 'rect');
        rQr.setAttribute('x', String(x));
        rQr.setAttribute('y', String(h - padBot - qrH));
        rQr.setAttribute('width', String(barW));
        rQr.setAttribute('height', String(qrH));
        rQr.setAttribute('fill', '#1b4f8c');
        rQr.setAttribute('rx', '1');
        g.appendChild(rQr);
      }
      if (lkH > 0) {
        const rLk = document.createElementNS(svgNS, 'rect');
        rLk.setAttribute('x', String(x));
        rLk.setAttribute('y', String(h - padBot - qrH - lkH));
        rLk.setAttribute('width', String(barW));
        rLk.setAttribute('height', String(lkH));
        rLk.setAttribute('fill', '#2a7f62');
        rLk.setAttribute('rx', '1');
        g.appendChild(rLk);
      }
      svg.appendChild(g);

      if (idx === 0 || idx === series.length - 1 || idx === Math.floor(series.length / 2)) {
        const lbl = document.createElementNS(svgNS, 'text');
        lbl.setAttribute('x', String(x + barW / 2));
        lbl.setAttribute('y', String(h - 6));
        lbl.setAttribute('text-anchor', 'middle');
        lbl.setAttribute('font-size', '10');
        lbl.setAttribute('fill', '#575b60');
        lbl.textContent = d.day.slice(5);
        svg.appendChild(lbl);
      }
    });

    container.appendChild(svg);
  }

  function renderBreakdownBars(container, items) {
    container.replaceChildren();
    if (!items?.length) {
      container.appendChild(el('span', { className: 'hint' }, 'No data yet'));
      return;
    }
    const max = Math.max(1, ...items.map((x) => x.count || 0));
    items.forEach((item) => {
      const row = el('div', { className: 'bar-row' });
      row.appendChild(el('span', null, item.label || 'Unknown'));
      row.appendChild(el('strong', null, String(item.count || 0)));
      const track = el('div', { className: 'bar-track' });
      track.appendChild(el('div', { className: 'bar-fill', style: `width:${Math.round(((item.count || 0) / max) * 100)}%` }));
      row.appendChild(track);
      container.appendChild(row);
    });
  }

  async function loadAnalyticsOverview() {
    if (!state.authenticated) return;
    const loadingWrap = $('analyticsLoadingWrap');
    const alertBox = $('analyticsAlertBox');
    if (loadingWrap) {
      loadingWrap.hidden = false;
      if (window.SSUI) window.SSUI.setIndeterminate(loadingWrap, true, 'Loading scan analytics…');
    }
    $('tab-analytics').setAttribute('aria-busy', 'true');
    try {
      const data = await apiFetch(`/api/analytics/overview?days=${state.analyticsDays}`);
      if (window.SSUI && alertBox) window.SSUI.clearAlert(alertBox);
      const s = data.summary || {};
      $('kpiActiveLinks').textContent = String(s.activeLinks || 0);
      $('kpiTotalLinks').textContent = `${s.totalLinks || 0} total`;
      $('kpiHumanScans').textContent = String(s.humanScans || 0);
      $('kpiUniqueDaily').textContent = `${s.uniqueDailyEst || 0} unique daily est.`;
      $('kpiBotPreviews').textContent = String(s.botPreviews || 0);
      const totalChannel = (s.qrScans || 0) + (s.linkClicks || 0);
      const qrPct = totalChannel ? Math.round(((s.qrScans || 0) / totalChannel) * 100) : 0;
      const linkPct = totalChannel ? 100 - qrPct : 0;
      $('kpiSplitRatio').textContent = `${qrPct}% / ${linkPct}%`;
      $('kpiSplitBarQr').style.width = `${qrPct}%`;
      renderSvgTrendChart($('overviewChart'), data.dailySeries || []);
    } catch (err) {
      showNotice(err.message);
      if (window.SSUI && alertBox) {
        window.SSUI.showAlert(alertBox, {
          title: 'Could not load scan analytics',
          message: err.message || 'Network error loading analytics.',
          onRetry: () => {
            loadAnalyticsOverview();
            loadLinks();
          },
          helpHref: '/help',
          supportEmail: 'hello@setandsignal.com',
        });
      }
    } finally {
      $('tab-analytics').removeAttribute('aria-busy');
      if (loadingWrap) loadingWrap.hidden = true;
    }
  }

  async function loadLinks() {
    if (!state.authenticated) return;
    const loadingWrap = $('analyticsLoadingWrap');
    const alertBox = $('analyticsAlertBox');
    if (loadingWrap) {
      loadingWrap.hidden = false;
      if (window.SSUI) window.SSUI.setIndeterminate(loadingWrap, true, 'Loading saved links…');
    }
    $('tab-analytics').setAttribute('aria-busy', 'true');
    const q = encodeURIComponent($('linksSearch').value.trim());
    const src = encodeURIComponent($('linksSourceFilter').value);
    try {
      const data = await apiFetch(`/api/links?q=${q}&source_kind=${src}&limit=150`);
      if (window.SSUI && alertBox) window.SSUI.clearAlert(alertBox);
      state.links = data.links || [];
      renderLinksTable();
    } catch (err) {
      showNotice(err.message);
      if (window.SSUI && alertBox) {
        window.SSUI.showAlert(alertBox, {
          title: 'Could not load your dynamic links',
          message: err.message || 'Network error loading links.',
          onRetry: loadLinks,
          helpHref: '/help',
          supportEmail: 'hello@setandsignal.com',
        });
      }
    } finally {
      $('tab-analytics').removeAttribute('aria-busy');
      if (loadingWrap) loadingWrap.hidden = true;
    }
  }

  function renderLinksTable() {
    const tbody = $('linksTableBody');
    const ftuWrap = $('analyticsFtuWrap');
    tbody.replaceChildren();
    if (!state.links.length) {
      renderAnalyticsFtu();
      const tr = el('tr');
      const td = el('td', { colspan: '7', className: 'table-empty' }, 'No links yet — switch to Dynamic Link in Design QR Code to save your first tracked link.');
      tr.appendChild(td);
      tbody.appendChild(tr);
      return;
    }
    if (ftuWrap) ftuWrap.hidden = true;

    state.links.forEach((link) => {
      const tr = el('tr');
      const nameTd = el('td', { className: 'ss-wrap-anywhere' });
      nameTd.appendChild(el('strong', { className: 'ss-wrap-anywhere' }, link.title));
      nameTd.appendChild(el('div', { className: 'mono-sm' }, `/r/${link.code}`));
      tr.appendChild(nameTd);

      const destTd = el('td', { className: 'dest-cell', title: link.destination_url }, link.destination_url);
      tr.appendChild(destTd);

      const srcTd = el('td');
      srcTd.appendChild(el('span', { className: 'badge badge-neutral' }, link.source_kind));
      tr.appendChild(srcTd);

      tr.appendChild(el('td', { className: 'num' }, String(link.human_scans || 0)));
      tr.appendChild(el('td', { className: 'num' }, `${link.qr_scans || 0} / ${link.link_clicks || 0}`));

      const stTd = el('td');
      stTd.appendChild(
        el('span', { className: `badge ${link.active ? 'badge-ok' : 'badge-warn'}` }, link.active ? 'Active' : 'Paused'),
      );
      tr.appendChild(stTd);

      const actTd = el('td');
      const cluster = el('div', { className: 'action-cluster' });
      const copyBtn = el('button', { type: 'button', className: 'btn-ghost btn-sm' }, 'Copy');
      copyBtn.addEventListener('click', () => copyText(link.shortUrl, copyBtn));
      const svgBtn = el('button', { type: 'button', className: 'btn-ghost btn-sm' }, 'SVG');
      svgBtn.addEventListener('click', () => {
        const res = window.QREngine.renderQrSvg(link.qrUrl, { ...(link.qrStyle || {}), sizePx: 512 });
        if (res.ok) downloadSvgString(res.svg, `qr-${link.code}.svg`);
      });
      const dlBtn = el('button', { type: 'button', className: 'btn-ghost btn-sm' }, 'PNG');
      dlBtn.addEventListener('click', () => {
        const res = window.QREngine.renderQrSvg(link.qrUrl, { ...(link.qrStyle || {}), sizePx: 1024 });
        if (res.ok) downloadPngFromSvg(res.svg, `qr-${link.code}.png`, 1024);
      });
      const statsBtn = el('button', { type: 'button', className: 'btn-ghost btn-sm' }, 'Stats');
      statsBtn.addEventListener('click', () => openLinkDetail(link.id));
      const editBtn = el('button', { type: 'button', className: 'btn-ghost btn-sm' }, 'Edit');
      editBtn.addEventListener('click', () => openEditModal(link));
      const delBtn = el('button', { type: 'button', className: 'btn-remove btn-sm' }, 'Del');
      delBtn.addEventListener('click', async () => {
        if (!window.confirm(`Delete /r/${link.code} and its scan history?`)) return;
        try {
          await apiFetch(`/api/links/${encodeURIComponent(link.id)}`, { method: 'DELETE' });
          if (state.activeDetailId === link.id) $('linkDetailPanel').hidden = true;
          await Promise.all([loadLinks(), loadAnalyticsOverview()]);
        } catch (err) {
          showNotice(err.message);
        }
      });
      cluster.append(copyBtn, svgBtn, dlBtn, statsBtn, editBtn, delBtn);
      actTd.appendChild(cluster);
      tr.appendChild(actTd);
      tbody.appendChild(tr);
    });
  }

  let lkTimer;
  $('linksSearch').addEventListener('input', () => {
    clearTimeout(lkTimer);
    lkTimer = setTimeout(loadLinks, 220);
  });
  $('linksSourceFilter').addEventListener('change', loadLinks);

  async function openLinkDetail(id) {
    state.activeDetailId = id;
    const panel = $('linkDetailPanel');
    panel.hidden = false;
    try {
      const data = await apiFetch(`/api/links/${encodeURIComponent(id)}?days=${state.analyticsDays}`);
      const l = data.link;
      const s = data.summary || {};
      $('detailTitle').textContent = l.title;
      $('detailCodeUrl').textContent = `${l.shortUrl}  →  ${l.destination_url}`;
      $('detailCsvLink').href = `/api/links/${encodeURIComponent(l.id)}/export.csv`;
      $('detHuman').textContent = String(s.humanScans || 0);
      $('detUnique').textContent = String(s.uniqueDailyEst || 0);
      $('detQrLink').textContent = `${s.qrScans || 0} / ${s.linkClicks || 0}`;
      $('detBots').textContent = String(s.botPreviews || 0);
      renderSvgTrendChart($('detailChart'), data.dailySeries || []);
      renderBreakdownBars($('detDevices'), data.devices || []);
      renderBreakdownBars($('detOs'), data.os || []);
      renderBreakdownBars($('detCountries'), data.countries || []);
      renderBreakdownBars($('detCities'), data.cities || []);
      renderBreakdownBars($('detReferrers'), data.referrers || []);

      const tbody = $('detRecentBody');
      tbody.replaceChildren();
      if (!data.recentScans?.length) {
        const tr = el('tr');
        tr.appendChild(el('td', { colspan: '6', style: 'text-align:center;color:#575b60;padding:14px;' }, 'No scans recorded yet.'));
        tbody.appendChild(tr);
      } else {
        data.recentScans.forEach((sc) => {
          const tr = el('tr');
          tr.appendChild(el('td', null, sc.scanned_at.replace('T', ' ').slice(0, 19)));
          tr.appendChild(el('td', null, sc.channel.toUpperCase()));
          tr.appendChild(el('td', null, sc.is_bot ? `Bot (${sc.bot_name || 'preview'})` : 'Human'));
          tr.appendChild(el('td', null, `${sc.device_type} · ${sc.os} · ${sc.browser}`));
          tr.appendChild(el('td', null, [sc.city, sc.country].filter(Boolean).join(', ') || '—'));
          tr.appendChild(el('td', null, sc.referrer_host || 'Direct / QR'));
          tbody.appendChild(tr);
        });
      }
      panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } catch (err) {
      showNotice(err.message);
    }
  }
  $('closeDetailBtn').addEventListener('click', () => {
    state.activeDetailId = null;
    $('linkDetailPanel').hidden = true;
  });

  // ---- Edit Modal ----
  function openEditModal(link) {
    $('editLinkId').value = link.id;
    $('editTitle').value = link.title;
    $('editDestUrl').value = link.destination_url;
    $('editUtmSource').value = link.utm_source || '';
    $('editUtmMedium').value = link.utm_medium || '';
    $('editUtmCampaign').value = link.utm_campaign || '';
    $('editActive').value = link.active ? '1' : '0';
    $('editStatus').textContent = '';
    $('editModal').hidden = false;
  }
  function closeEditModal() {
    $('editModal').hidden = true;
  }
  $('closeEditModal').addEventListener('click', closeEditModal);
  $('cancelEditBtn').addEventListener('click', closeEditModal);
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('editModal').hidden) closeEditModal();
  });

  $('editForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = $('editLinkId').value;
    $('editStatus').textContent = 'Saving…';
    try {
      await apiFetch(`/api/links/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          title: $('editTitle').value.trim(),
          destinationUrl: $('editDestUrl').value.trim(),
          utmSource: $('editUtmSource').value.trim() || null,
          utmMedium: $('editUtmMedium').value.trim() || null,
          utmCampaign: $('editUtmCampaign').value.trim() || null,
          active: $('editActive').value === '1',
        }),
      });
      closeEditModal();
      showNotice('Updated! Printed QR codes now point to the new destination.');
      await Promise.all([loadLinks(), loadAnalyticsOverview()]);
      if (state.activeDetailId === id) openLinkDetail(id);
    } catch (err) {
      $('editStatus').textContent = err.message;
    }
  });

  // ---- Tab 2: Batch Print Sheets ----
  function setBatchMode(mode) {
    state.batchMode = mode === 'tracked' && state.authenticated ? 'tracked' : 'offline';
    $('batchModeTracked').classList.toggle('active', state.batchMode === 'tracked');
    $('batchModeOffline').classList.toggle('active', state.batchMode === 'offline');
    $('batchTrackedFields').hidden = state.batchMode !== 'tracked';
    $('batchOfflineNameWrap').hidden = state.batchMode === 'tracked';
    $('batchModeTracked').disabled = !state.authenticated;
    $('batchSubmitBtn').textContent =
      state.batchMode === 'tracked'
        ? 'Mint Tracked QR Sheets'
        : 'Generate Printable Sheets';
    updateBatchPreview();
  }

  $('batchModeTracked').addEventListener('click', () => setBatchMode('tracked'));
  $('batchModeOffline').addEventListener('click', () => setBatchMode('offline'));

  function addAreaRow(name, code, allowRemove) {
    const idx = state.rowSeq++;
    const row = el('div', { className: 'item-row area-row' });

    const f1 = el('div', { className: 'field' });
    f1.appendChild(el('label', { for: `areaName-${idx}` }, 'Zone / Rack name'));
    f1.appendChild(el('input', { id: `areaName-${idx}`, type: 'text', className: 'areaName', value: name, placeholder: 'e.g. Main Floor', required: '' }));

    const f2 = el('div', { className: 'field field-code' });
    f2.appendChild(el('label', { for: `locationCode-${idx}` }, 'Short code'));
    f2.appendChild(el('input', { id: `locationCode-${idx}`, type: 'text', className: 'locationCode', value: code, placeholder: 'e.g. MF', required: '' }));

    row.appendChild(f1);
    row.appendChild(f2);
    if (allowRemove) {
      const rm = el('button', { type: 'button', className: 'btn-remove removeArea' }, 'Remove');
      rm.addEventListener('click', () => {
        row.remove();
        updateBatchPreview();
      });
      row.appendChild(rm);
    }
    $('areaInputs').appendChild(row);
    updateBatchPreview();
  }

  const jumpBatchBtn = $('jumpBatchBtn');
  if (jumpBatchBtn) jumpBatchBtn.addEventListener('click', () => switchTab('batch'));
  $('addArea').addEventListener('click', () => addAreaRow('', '', true));

  const csvFileInput = $('batchCsvFile');
  if (csvFileInput) {
    csvFileInput.addEventListener('change', (ev) => {
      const f = ev.target.files && ev.target.files[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = () => { $('batchCsvInput').value = String(reader.result || ''); };
      reader.readAsText(f);
    });
  }
  const sampleCsvBtn = $('downloadSampleCsvBtn');
  if (sampleCsvBtn) {
    sampleCsvBtn.addEventListener('click', () => {
      const sample = 'label,url,zone\nTable 1,https://example.com/menu?t=1,Main Floor\nTable 2,https://example.com/menu?t=2,Main Floor\nDoor Check-In,https://example.com/checkin,Entrance\n';
      const blob = new Blob([sample], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'qr-batch-sample.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  }
  const genCsvBtn = $('generateCsvSheetsBtn');
  if (genCsvBtn) {
    genCsvBtn.addEventListener('click', async () => {
      const rows = window.QREngine.parseBatchCsv($('batchCsvInput').value, 200);
      if (!rows.length) {
        $('batchStatus').textContent = 'Paste or upload at least one CSV row (label,url,zone).';
        return;
      }
      await renderPrintableLinksSheet(rows, 'CSV Import');
      $('batchStatus').textContent = `Generated ${rows.length} QR card${rows.length === 1 ? '' : 's'} from CSV (offline, zero uploads).`;
    });
  }

  function applyBatchPreset(key) {
    const p = BATCH_PRESETS[key];
    if (!p) return;
    state.batchPreset = key;
    document.querySelectorAll('.preset-card').forEach((card) => {
      card.classList.toggle('active', card.dataset.preset === key);
    });
    $('areaGroupTitle').textContent = p.areaGroupTitle;
    $('addArea').textContent = p.areaAddLabel;
    $('areaHint').textContent = p.areaHint;
    $('countLabel').textContent = p.countLabel;
    $('labelSize').value = p.density;
    $('labelsPerZone').value = String(p.count);
    $('areaInputs').replaceChildren();
    p.areas.forEach((a, i) => addAreaRow(a.name, a.code, i > 0));
    applyDensityClass();
    updateBatchPreview();
  }

  document.querySelectorAll('.preset-card').forEach((card) => {
    card.addEventListener('click', () => applyBatchPreset(card.dataset.preset));
  });

  function readBatchAreas() {
    return Array.from($('areaInputs').querySelectorAll('.area-row'))
      .map((row) => ({
        name: row.querySelector('.areaName').value.trim(),
        code: row.querySelector('.locationCode').value.trim(),
      }))
      .filter((a) => a.name || a.code)
      .map((a) => ({ name: a.name || a.code, code: (a.code || a.name).toUpperCase() }));
  }

  function applyDensityClass() {
    const c = $('qrCodes');
    c.classList.remove('size-standard', 'size-compact', 'size-large');
    c.classList.add(`size-${$('labelSize').value}`);
  }

  function qrPixelSize() {
    const d = $('labelSize').value;
    if (d === 'compact') return 104;
    if (d === 'large') return 172;
    return 132;
  }

  function batchRenderStyle() {
    if ($('batchApplyStyle').checked) {
      return currentDesignStyle(true);
    }
    return {
      colorDark: '#16181a',
      colorLight: '#ffffff',
      accentMix: 0,
      moduleStyle: 'square',
      eyeStyle: 'square',
      logoMode: 'none',
    };
  }

  function batchNameValue() {
    if (state.batchMode === 'tracked') {
      return $('batchEventName').value.trim() || 'Front Lobby';
    }
    return $('batchOfflineName').value.trim() || 'Front Lobby';
  }

  function updateBatchPreview() {
    const areas = readBatchAreas();
    const count = Math.max(0, Math.min(100, parseInt($('labelsPerZone').value, 10) || 0));
    const total = areas.length * count;
    $('batchCount').textContent = `${total} label${total === 1 ? '' : 's'} · ${areas.length} sheet${areas.length === 1 ? '' : 's'}`;

    const first = areas[0] || { name: 'Main Floor', code: 'MF' };
    const bName = batchNameValue();
    const prefix = ($('batchPrefix').value.trim() || 'lobby').toLowerCase().replace(/[^a-z0-9]+/g, '');
    $('previewSheetHead').textContent = `${first.name} · ${bName}`;
    $('previewLabelCode').textContent = `${first.code}-001 · ${bName}`;
    const sampleText =
      state.batchMode === 'tracked'
        ? `${window.location.origin}/q/${prefix}-${first.code.toLowerCase()}-001`
        : JSON.stringify({ zone: first.code, num: '001', batch: bName });
    $('previewLabelMeta').textContent =
      state.batchMode === 'tracked' ? `Tracked /q/${prefix}-${first.code.toLowerCase()}-001` : 'Offline JSON label';
    renderSvgInto($('sampleQr'), sampleText, batchRenderStyle(), 148);
  }

  $('batchForm').addEventListener('input', updateBatchPreview);
  $('batchForm').addEventListener('change', updateBatchPreview);
  $('labelSize').addEventListener('change', () => {
    applyDensityClass();
    updateBatchPreview();
  });

  async function renderPrintableLinksSheet(items, headingFallback) {
    const container = $('qrCodes');
    const progWrap = $('batchProgressWrap');
    container.replaceChildren();
    applyDensityClass();
    const size = qrPixelSize();
    const style = batchRenderStyle();

    const groups = new Map();
    items.forEach((item) => {
      const key = item.areaName || headingFallback || 'Labels';
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(item);
    });

    const total = items.length || 1;
    let done = 0;
    if (progWrap) {
      progWrap.hidden = false;
      if (window.SSUI) window.SSUI.setProgress(progWrap, 0, total, 'Generating printable QR labels…');
    }

    let sheets = 0;
    for (const [groupName, groupItems] of groups.entries()) {
      sheets += 1;
      const section = el('section', { className: 'location-container' });
      const head = el('div', { className: 'location-header' });
      head.appendChild(el('span', { className: 'location-header-title ss-wrap-anywhere' }, groupName));
      head.appendChild(el('span', { className: 'location-header-sub' }, `${groupItems.length} QR card${groupItems.length === 1 ? '' : 's'}`));
      section.appendChild(head);

      for (const item of groupItems) {
        const card = el('div', { className: 'qrCode' });
        const qrHolder = el('div');
        renderSvgInto(qrHolder, item.qrUrl || item.payload, style, size);
        card.appendChild(qrHolder);
        card.appendChild(el('p', { className: 'qr-label-main ss-wrap-anywhere' }, item.title || item.label));
        card.appendChild(el('p', { className: 'qr-label-sub ss-wrap-anywhere' }, item.code ? `/q/${item.code}` : item.sub || ''));
        section.appendChild(card);

        done += 1;
        if (progWrap && window.SSUI && (done % 4 === 0 || done === total)) {
          window.SSUI.setProgress(progWrap, done, total, `Generating printable QR labels (${done}/${total})…`);
          await new Promise((r) => setTimeout(r, 0));
        }
      }

      container.appendChild(section);
    }

    if (progWrap && window.SSUI) {
      window.SSUI.setProgress(progWrap, items.length, total, `Generated ${items.length} printable labels`);
    }

    $('outputSummary').textContent = `Ready to print: ${items.length} label${items.length === 1 ? '' : 's'} across ${sheets} sheet${sheets === 1 ? '' : 's'}.`;
    $('outputBar').hidden = false;
  }

  $('batchForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const areas = readBatchAreas();
    const count = Math.max(1, Math.min(100, parseInt($('labelsPerZone').value, 10) || 1));
    const status = $('batchStatus');
    if (!areas.length) {
      status.textContent = 'Add at least one zone or rack.';
      return;
    }

    if (state.batchMode === 'tracked' && state.authenticated) {
      const btn = $('batchSubmitBtn');
      const total = areas.length * count;
      btn.disabled = true;
      $('batchForm').setAttribute('aria-busy', 'true');
      const progWrap = $('batchProgressWrap');
      if (progWrap) {
        progWrap.hidden = false;
        if (window.SSUI) window.SSUI.setIndeterminate(progWrap, true, `Minting ${total} tracked dynamic QR links…`);
      }
      status.textContent = `Minting ${total} tracked dynamic QR links…`;
      try {
        const res = await apiFetch('/api/links/batch', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            destinationUrl: $('batchDestUrl').value.trim(),
            eventId: $('batchEventId').value.trim() || undefined,
            eventName: $('batchEventName').value.trim() || undefined,
            prefix: $('batchPrefix').value.trim() || undefined,
            areas,
            count,
          }),
        });
        await renderPrintableLinksSheet(res.links, $('batchEventName').value.trim() || 'Tracked Sheet');
        status.textContent = `Minted ${res.count} tracked QR shortlinks. Scroll down to review or press Print Sheets.`;
        $('outputBar').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      } catch (err) {
        status.textContent = err.message;
      } finally {
        $('batchForm').removeAttribute('aria-busy');
        btn.disabled = false;
      }
      return;
    }

    const items = [];
    const batchName = batchNameValue();
    areas.forEach((a) => {
      for (let i = 1; i <= count; i++) {
        const seq = String(i).padStart(3, '0');
        items.push({
          areaName: `${a.name} — ${batchName}`,
          payload: JSON.stringify({ zone: a.code, label: `${a.code}-${seq}`, batch: batchName }),
          title: `${a.code}-${seq}`,
          sub: batchName,
        });
      }
    });
    await renderPrintableLinksSheet(items, batchName);
    status.textContent = `Generated ${items.length} printable labels.`;
    $('outputBar').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  });

  function printSheets() {
    if (!$('qrCodes').children.length) {
      showNotice('Generate a sheet first before printing.');
      return;
    }
    window.print();
  }
  $('printSheetsBtn').addEventListener('click', printSheets);
  $('printTopBtn').addEventListener('click', printSheets);
  $('clearSheetsBtn').addEventListener('click', () => {
    $('qrCodes').replaceChildren();
    $('outputBar').hidden = true;
    const progWrap = $('batchProgressWrap');
    if (progWrap) progWrap.hidden = true;
    $('batchStatus').textContent = 'Sheets cleared.';
  });

  function applyUrlPrefill() {
    let params;
    try {
      params = new URLSearchParams(window.location.search);
    } catch {
      return false;
    }
    const eventId = String(params.get('event') || params.get('eventId') || '').trim().slice(0, 120);
    const rawUrl = params.get('url');
    const rawTitle = params.get('title') || params.get('label') || '';
    const rawDate = String(params.get('date') || '').trim().slice(0, 80);
    const rawVenue = String(params.get('venue') || '').trim().slice(0, 120);

    let resolvedUrl = '';
    if (rawUrl) {
      try {
        const parsed = new URL(rawUrl.trim());
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          resolvedUrl = '';
        } else {
          resolvedUrl = parsed.href;
        }
      } catch {}
    } else if (eventId) {
      resolvedUrl = `https://setandsignal.com/n/${encodeURIComponent(eventId)}`;
    }

    const cleanLabel = rawTitle.trim().slice(0, 140);
    if (!resolvedUrl && !cleanLabel && !eventId && !rawDate && !rawVenue) return false;

    if (resolvedUrl) {
      state.payloadType = 'url';
      document.querySelectorAll('[data-payloadtype]').forEach((b) => {
        b.classList.toggle('active', b.dataset.payloadtype === 'url');
      });
      document.querySelectorAll('.payload-pane').forEach((pane) => {
        pane.hidden = true;
      });
      const urlWrap = $('urlFieldWrap');
      if (urlWrap) urlWrap.hidden = false;
      const destInput = $('destUrl');
      if (destInput) destInput.value = resolvedUrl;
    }

    if (cleanLabel) {
      const titleInput = $('linkTitle');
      if (titleInput) titleInput.value = cleanLabel;
      const captionInput = $('qrCaption');
      if (captionInput) captionInput.value = cleanLabel.slice(0, 80);
    }

    if (rawDate || rawVenue) {
      const subInput = $('qrSubCaption');
      if (subInput && !subInput.value.trim()) {
        subInput.value = [rawDate, rawVenue].filter(Boolean).join(' · ').slice(0, 80);
      }
    }

    if (window.SSToolboxRibbon && typeof window.SSToolboxRibbon.setContext === 'function') {
      if (eventId || cleanLabel || rawDate || rawVenue) {
        window.SSToolboxRibbon.setContext({
          id: eventId,
          title: cleanLabel,
          date: rawDate,
          venue: rawVenue,
          eventUrl: resolvedUrl,
        });
      }
    }

    const notice = $('prefillNotice');
    if (notice && (resolvedUrl || cleanLabel)) {
      notice.textContent = 'Pre-filled link ready to download or customize';
      notice.hidden = false;
    }
    updateCreatePreview();
    return true;
  }

  const FTU_STORAGE_KEY = 'ss_ftu_v1:qr-gen';

  function initFtuGuide() {
    const panel = $('ftuGuidePanel');
    const toggleBtn = $('ftuToggleBtn');
    const dismissBtn = $('ftuDismissBtn');
    if (!panel || !toggleBtn) return;

    function isDismissed() {
      try {
        return window.localStorage.getItem(FTU_STORAGE_KEY) === '1';
      } catch {
        return false;
      }
    }

    function setOpen(open, opts) {
      const shouldPersist = Boolean(opts && opts.persist);
      const restoreFocus = Boolean(opts && opts.restoreFocus);
      panel.hidden = !open;
      toggleBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (!open && shouldPersist) {
        try {
          window.localStorage.setItem(FTU_STORAGE_KEY, '1');
        } catch {}
      }
      if (!open && restoreFocus) {
        toggleBtn.focus();
      }
    }

    setOpen(!isDismissed());

    toggleBtn.addEventListener('click', () => {
      setOpen(panel.hidden);
    });

    if (dismissBtn) {
      dismissBtn.addEventListener('click', () => {
        setOpen(false, { persist: true, restoreFocus: true });
      });
    }

    document.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Escape' || panel.hidden) return;
      if (document.querySelector('dialog[open]')) return;
      const focusInside = panel.contains(document.activeElement);
      setOpen(false, { persist: true, restoreFocus: focusInside });
    });
  }

  // Boot
  syncLogoControls();
  applyBatchPreset('event');
  restoreBrandKit();
  applyUrlPrefill();
  initFtuGuide();
  loadSession();
})();
