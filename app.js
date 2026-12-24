(function () {
  const state = {
    authenticated: false,
    user: null,
    activeTab: 'create',
    hubTab: 'events',
    events: [],
    eventsSource: '',
    reflinks: [],
    links: [],
    analyticsDays: 30,
    lastCreatedLink: null,
    activeDetailId: null,
    batchPreset: 'event',
    batchMode: 'tracked',
    rowSeq: 10,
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
        { name: 'Merch & Bar', code: 'BAR' },
      ],
      count: 2,
    },
    inventory: {
      areaGroupTitle: 'Storage Racks or Kits',
      areaAddLabel: '+ Add rack',
      areaHint: 'Each rack or flight-case group prints on its own sheet ready to laminate.',
      countLabel: 'Labels per rack',
      density: 'compact',
      areas: [
        { name: 'Audio Rack A', code: 'AUD' },
        { name: 'Lighting Cases', code: 'LGT' },
      ],
      count: 6,
    },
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
      btn.textContent = 'Copied!';
      setTimeout(() => {
        btn.textContent = orig;
      }, 1500);
    }).catch(() => showNotice('Copy failed — select and copy manually.'));
  }

  function safeRenderQr(container, text, size, colorDark) {
    container.innerHTML = '';
    if (typeof QRCode === 'undefined' || !text) return;
    new QRCode(container, {
      text,
      width: size,
      height: size,
      colorDark: colorDark || '#16181a',
      colorLight: '#ffffff',
      correctLevel: QRCode.CorrectLevel.H,
    });
  }

  function downloadQrPng(text, filename, colorDark) {
    if (typeof QRCode === 'undefined') return;
    const holder = document.createElement('div');
    holder.style.position = 'fixed';
    holder.style.left = '-9999px';
    document.body.appendChild(holder);
    new QRCode(holder, {
      text,
      width: 512,
      height: 512,
      colorDark: colorDark || '#16181a',
      colorLight: '#ffffff',
      correctLevel: QRCode.CorrectLevel.H,
      quietZone: 24,
      quietZoneColor: '#ffffff',
    });
    setTimeout(() => {
      const canvas = holder.querySelector('canvas');
      if (canvas) {
        const a = document.createElement('a');
        a.href = canvas.toDataURL('image/png');
        a.download = filename;
        a.click();
      }
      holder.remove();
    }, 60);
  }

  function downloadQrSvg(text, filename, colorDark) {
    if (typeof QRCode === 'undefined') return;
    const holder = document.createElement('div');
    holder.style.position = 'fixed';
    holder.style.left = '-9999px';
    document.body.appendChild(holder);
    new QRCode(holder, {
      text,
      width: 512,
      height: 512,
      colorDark: colorDark || '#16181a',
      colorLight: '#ffffff',
      correctLevel: QRCode.CorrectLevel.H,
      drawer: 'svg',
      quietZone: 24,
      quietZoneColor: '#ffffff',
    });
    setTimeout(() => {
      const svg = holder.querySelector('svg');
      if (svg) {
        const blob = new Blob([svg.outerHTML], { type: 'image/svg+xml;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      } else {
        downloadQrPng(text, filename.replace(/\.svg$/, '.png'), colorDark);
      }
      holder.remove();
    }, 60);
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
    if (name === 'analytics' && state.authenticated) {
      loadAnalyticsOverview();
      loadLinks();
    }
  }

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  // ---- Auth ----
  async function loadSession() {
    const params = new URLSearchParams(window.location.search);
    const signinErr = params.get('signin');
    if (signinErr) {
      showNotice(`Sign-in did not complete (${signinErr}). Please try again.`);
      window.history.replaceState({}, '', window.location.pathname);
    }

    try {
      const data = await apiFetch('/api/me');
      state.authenticated = Boolean(data.authenticated && data.user);
      state.user = data.user || null;
    } catch {
      state.authenticated = false;
      state.user = null;
    }
    renderAuthState();
  }

  function renderAuthState() {
    const slot = $('authSlot');
    slot.innerHTML = '';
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
        el('a', { href: '/auth/hub?next=/', className: 'btn-primary btn-sm' }, 'Sign in with Set & Signal'),
      );
    }

    $('createAuthBanner').hidden = state.authenticated;
    $('hubEventPickerWrap').hidden = !state.authenticated;
    $('createModeBadge').textContent = state.authenticated ? 'Dynamic · Tracked' : 'Offline · Static QR';
    $('createSubmitBtn').textContent = state.authenticated
      ? 'Create Tracked Shortlink & QR'
      : 'Render Static QR';

    $('hubSignInGate').hidden = state.authenticated;
    $('hubWorkspace').hidden = !state.authenticated;
    $('reflinksTabBtn').hidden = !(state.authenticated && state.user?.isOperator);

    $('analyticsSignInGate').hidden = state.authenticated;
    $('analyticsWorkspace').hidden = !state.authenticated;

    setBatchMode(state.authenticated ? state.batchMode : 'offline');

    if (state.authenticated) {
      loadHubEvents();
    }
    updateCreatePreview();
  }

  // ---- Tab 1: Create & Shorten ----
  function updateCreatePreview() {
    const dest = $('destUrl').value.trim() || 'https://setandsignal.com';
    const title = $('linkTitle').value.trim();
    const color = $('qrColor').value || '#16181a';
    const caption = $('qrCaption').value.trim();
    $('qrColorHex').textContent = color;

    const qrTarget = state.lastCreatedLink?.qrUrl || dest;
    safeRenderQr($('createQrBox'), qrTarget, 152, color);
    $('createPreviewHead').textContent = title || 'Set & Signal QR';
    $('createPreviewCode').textContent = state.lastCreatedLink
      ? state.lastCreatedLink.qrUrl.replace(/^https?:\/\//, '')
      : dest.replace(/^https?:\/\//, '').slice(0, 42);
    $('createPreviewMeta').textContent = caption || (state.lastCreatedLink ? 'Tracked dynamic QR · Level H' : 'Static preview · Level H');
  }

  $('createForm').addEventListener('input', (e) => {
    if (e.target.id === 'destUrl' || e.target.id === 'customSlug') {
      state.lastCreatedLink = null;
      $('createdResultBox').hidden = true;
    }
    updateCreatePreview();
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
    const status = $('createStatus');
    const dest = $('destUrl').value.trim();
    if (!state.authenticated) {
      updateCreatePreview();
      status.textContent = 'Rendered static QR code! Use Download PNG or SVG, or sign in to save a dynamic shortlink.';
      return;
    }

    const btn = $('createSubmitBtn');
    btn.disabled = true;
    status.textContent = 'Creating tracked shortlink…';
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
        qrStyle: {
          colorDark: $('qrColor').value || '#16181a',
          caption: $('qrCaption').value.trim() || undefined,
        },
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
  $('downloadPngBtn').addEventListener('click', () => {
    const target = state.lastCreatedLink?.qrUrl || $('destUrl').value.trim() || 'https://setandsignal.com';
    const name = state.lastCreatedLink ? `qr-${state.lastCreatedLink.code}.png` : 'qr-code.png';
    downloadQrPng(target, name, $('qrColor').value);
  });
  $('downloadSvgBtn').addEventListener('click', () => {
    const target = state.lastCreatedLink?.qrUrl || $('destUrl').value.trim() || 'https://setandsignal.com';
    const name = state.lastCreatedLink ? `qr-${state.lastCreatedLink.code}.svg` : 'qr-code.svg';
    downloadQrSvg(target, name, $('qrColor').value);
  });

  // ---- Tab 2: Set & Signal Codes ----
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
    select.innerHTML = '';
    select.appendChild(el('option', { value: '' }, '— Custom URL (or choose a show) —'));
    state.events.slice(0, 120).forEach((ev) => {
      const label = [ev.date, ev.name, ev.venue].filter(Boolean).join(' · ');
      select.appendChild(el('option', { value: ev.id }, label));
    });
    select.value = prev;

    const refSel = $('hubRefEventFilter');
    const prevRef = refSel.value;
    refSel.innerHTML = '';
    refSel.appendChild(el('option', { value: '' }, 'All events'));
    state.events.slice(0, 120).forEach((ev) => {
      refSel.appendChild(el('option', { value: ev.id }, `${ev.date ? ev.date + ' · ' : ''}${ev.name}`));
    });
    refSel.value = prevRef;
    $('syncEventReflinksBtn').disabled = !refSel.value;
  }

  function renderHubEvents() {
    const list = $('hubEventsList');
    list.innerHTML = '';
    if (!state.events.length) {
      list.appendChild(el('div', { className: 'empty-card' }, 'No matching Set & Signal events found.'));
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
        $('batchPrefix').value = (ev.code || ev.id).toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 10) || 'show';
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
      $('hubRefStatus').textContent = `${state.reflinks.length} promo reflinks loaded from Set & Signal.`;
      renderHubReflinks();
    } catch (err) {
      $('hubRefStatus').textContent = err.message;
    }
  }

  function renderHubReflinks() {
    const list = $('hubReflinksList');
    list.innerHTML = '';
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

  // ---- Tab 3: Links & Analytics ----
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
    container.innerHTML = '';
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
    container.innerHTML = '';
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
    try {
      const data = await apiFetch(`/api/analytics/overview?days=${state.analyticsDays}`);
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
    }
  }

  async function loadLinks() {
    if (!state.authenticated) return;
    const q = encodeURIComponent($('linksSearch').value.trim());
    const src = encodeURIComponent($('linksSourceFilter').value);
    try {
      const data = await apiFetch(`/api/links?q=${q}&source_kind=${src}&limit=150`);
      state.links = data.links || [];
      renderLinksTable();
    } catch (err) {
      showNotice(err.message);
    }
  }

  function renderLinksTable() {
    const tbody = $('linksTableBody');
    tbody.innerHTML = '';
    if (!state.links.length) {
      const tr = el('tr');
      const td = el('td', { colspan: '7', style: 'text-align:center;color:#575b60;padding:24px;' }, 'No links yet — create one in Create & Shorten or sync from Set & Signal.');
      tr.appendChild(td);
      tbody.appendChild(tr);
      return;
    }

    state.links.forEach((link) => {
      const tr = el('tr');
      const nameTd = el('td');
      nameTd.appendChild(el('strong', null, link.title));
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
      const dlBtn = el('button', { type: 'button', className: 'btn-ghost btn-sm' }, 'PNG');
      dlBtn.addEventListener('click', () => downloadQrPng(link.qrUrl, `qr-${link.code}.png`, link.qrStyle?.colorDark));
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
      cluster.append(copyBtn, dlBtn, statsBtn, editBtn, delBtn);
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
      tbody.innerHTML = '';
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

  // ---- Tab 4: Batch Print Sheets ----
  function setBatchMode(mode) {
    state.batchMode = mode === 'tracked' && state.authenticated ? 'tracked' : 'offline';
    $('batchModeTracked').classList.toggle('active', state.batchMode === 'tracked');
    $('batchModeOffline').classList.toggle('active', state.batchMode === 'offline');
    $('batchTrackedFields').hidden = state.batchMode !== 'tracked';
    $('batchModeTracked').disabled = !state.authenticated;
    $('batchSubmitBtn').textContent =
      state.batchMode === 'tracked'
        ? 'Mint Tracked QR Sheets'
        : 'Generate Offline Print Sheets';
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

  $('addArea').addEventListener('click', () => addAreaRow('', '', true));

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
    $('areaInputs').innerHTML = '';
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

  function updateBatchPreview() {
    const areas = readBatchAreas();
    const count = Math.max(0, Math.min(100, parseInt($('labelsPerZone').value, 10) || 0));
    const total = areas.length * count;
    $('batchCount').textContent = `${total} label${total === 1 ? '' : 's'} · ${areas.length} sheet${areas.length === 1 ? '' : 's'}`;

    const first = areas[0] || { name: 'Main Floor', code: 'MF' };
    const evName = $('batchEventName').value.trim() || 'Set & Signal Batch';
    const prefix = ($('batchPrefix').value.trim() || 'sat').toLowerCase().replace(/[^a-z0-9]+/g, '');
    $('previewSheetHead').textContent = `${first.name} · ${evName}`;
    $('previewLabelCode').textContent = `${first.code}-001 · ${evName}`;
    const sampleText =
      state.batchMode === 'tracked'
        ? `${window.location.origin}/q/${prefix}-${first.code.toLowerCase()}-001`
        : JSON.stringify({ zone: first.code, num: '001', batch: evName });
    $('previewLabelMeta').textContent =
      state.batchMode === 'tracked' ? `Tracked /q/${prefix}-${first.code.toLowerCase()}-001` : 'Offline JSON label';
    safeRenderQr($('sampleQr'), sampleText, 116, '#16181a');
  }

  $('batchForm').addEventListener('input', updateBatchPreview);
  $('labelSize').addEventListener('change', () => {
    applyDensityClass();
    updateBatchPreview();
  });

  function renderPrintableLinksSheet(items, headingFallback) {
    const container = $('qrCodes');
    container.innerHTML = '';
    applyDensityClass();
    const size = qrPixelSize();

    const groups = new Map();
    items.forEach((item) => {
      const key = item.areaName || headingFallback || 'Labels';
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(item);
    });

    let sheets = 0;
    groups.forEach((groupItems, groupName) => {
      sheets += 1;
      const section = el('section', { className: 'location-container' });
      const head = el('div', { className: 'location-header' });
      head.appendChild(el('span', { className: 'location-header-title' }, groupName));
      head.appendChild(el('span', { className: 'location-header-sub' }, `${groupItems.length} QR card${groupItems.length === 1 ? '' : 's'}`));
      section.appendChild(head);

      groupItems.forEach((item) => {
        const card = el('div', { className: 'qrCode' });
        const qrHolder = el('div');
        safeRenderQr(qrHolder, item.qrUrl || item.payload, size, '#16181a');
        card.appendChild(qrHolder);
        card.appendChild(el('p', { className: 'qr-label-main' }, item.title || item.label));
        card.appendChild(el('p', { className: 'qr-label-sub' }, item.code ? `/q/${item.code}` : item.sub || ''));
        section.appendChild(card);
      });

      container.appendChild(section);
    });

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
      btn.disabled = true;
      status.textContent = `Minting ${areas.length * count} tracked dynamic QR links…`;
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
        renderPrintableLinksSheet(res.links, $('batchEventName').value.trim() || 'Tracked Event Sheet');
        status.textContent = `Minted ${res.count} tracked QR shortlinks! Scroll down to review or press Print Sheets.`;
        $('outputBar').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      } catch (err) {
        status.textContent = err.message;
      } finally {
        btn.disabled = false;
      }
      return;
    }

    // Offline static print labels
    const items = [];
    const batchName = $('batchEventName').value.trim() || 'Production Labels';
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
    renderPrintableLinksSheet(items, batchName);
    status.textContent = `Generated ${items.length} offline print labels.`;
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
    $('qrCodes').innerHTML = '';
    $('outputBar').hidden = true;
    $('batchStatus').textContent = 'Sheets cleared.';
  });

  // Boot
  applyBatchPreset('event');
  loadSession();
})();
