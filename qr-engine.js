/* qr-engine.js — Standalone, zero-dependency vector QR designer & export engine.
 *
 * Adapted from Set & Signal's brand/qr-render.js (MIT qrcode-generator encoder)
 * for community-first use: custom logos, brand colors, gradients, module & eye
 * shapes, automatic WCAG contrast checking, Level-H logo area budgeting, and
 * self-contained 1-up / 8-up print sheets.
 */
(function (root) {
  'use strict';

  var CONTRAST_FLOOR = 4.5;
  var MAX_COVER = 0.16;
  var HEX_RE = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
  var SAFE_DATA_IMG_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
  var VALID_MODULE_STYLES = { square: 1, rounded: 1, dots: 1, 'soft-square': 1, 'diamond-dots': 1 };
  var VALID_EYE_STYLES = { square: 1, rounded: 1, pill: 1 };
  var VALID_LOGO_SHAPES = { diamond: 1, circle: 1, rounded: 1 };
  var VALID_LEVELS = { L: 1, M: 1, Q: 1, H: 1 };
  var uidCounter = 0;

  function escapeXml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function normalizeHex(val, fallback) {
    var s = String(val || '').trim();
    if (!HEX_RE.test(s)) return fallback;
    if (s.length === 4) {
      return '#' + s[1] + s[1] + s[2] + s[2] + s[3] + s[3];
    }
    return s.toLowerCase();
  }

  function hexToRgb(hex) {
    var n = normalizeHex(hex, '#000000').slice(1);
    return [
      parseInt(n.slice(0, 2), 16),
      parseInt(n.slice(2, 4), 16),
      parseInt(n.slice(4, 6), 16),
    ];
  }

  function linearChan(v) {
    var x = v / 255;
    return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
  }

  function luminance(hex) {
    var c = hexToRgb(hex);
    return 0.2126 * linearChan(c[0]) + 0.7152 * linearChan(c[1]) + 0.0722 * linearChan(c[2]);
  }

  function contrastRatio(a, b) {
    var l1 = luminance(a);
    var l2 = luminance(b);
    return l1 > l2 ? (l1 + 0.05) / (l2 + 0.05) : (l2 + 0.05) / (l1 + 0.05);
  }

  function toHex2(n) {
    var clamped = Math.max(0, Math.min(255, Math.round(n)));
    return (clamped < 16 ? '0' : '') + clamped.toString(16);
  }

  function mixHex(a, b, t) {
    var A = hexToRgb(a);
    var B = hexToRgb(b);
    return '#' + toHex2(A[0] + (B[0] - A[0]) * t) + toHex2(A[1] + (B[1] - A[1]) * t) + toHex2(A[2] + (B[2] - A[2]) * t);
  }

  function safeTint(ink, accent, t, stock, floor) {
    var targetFloor = typeof floor === 'number' && floor > 0 ? floor : CONTRAST_FLOOR;
    var k = Math.max(0, Math.min(1, Number(t) || 0));
    if (k <= 0.001) return normalizeHex(ink, '#16181a');
    for (; k > 0.001; k -= 0.05) {
      var candidate = mixHex(ink, accent, k);
      if (contrastRatio(candidate, stock) >= targetFloor) return candidate;
    }
    return normalizeHex(ink, '#16181a');
  }

  function escapeWifi(val) {
    return String(val || '').replace(/([\\;,:""])/g, '\\$1');
  }

  function buildPayload(type, fields) {
    var f = fields || {};
    switch (type) {
      case 'wifi': {
        var ssid = String(f.ssid || '').trim();
        if (!ssid) return '';
        var enc = ['WPA', 'WEP', 'nopass'].indexOf(f.encryption) >= 0 ? f.encryption : 'WPA';
        var pass = enc === 'nopass' ? '' : String(f.password || '');
        var hidden = f.hidden ? 'true' : '';
        return 'WIFI:T:' + enc + ';S:' + escapeWifi(ssid) + ';P:' + escapeWifi(pass) + ';H:' + hidden + ';;';
      }
      case 'text':
        return String(f.text || '').trim();
      case 'email': {
        var addr = String(f.email || '').trim();
        if (!addr) return '';
        var params = [];
        if (String(f.subject || '').trim()) params.push('subject=' + encodeURIComponent(String(f.subject).trim()));
        if (String(f.body || '').trim()) params.push('body=' + encodeURIComponent(String(f.body).trim()));
        return 'mailto:' + addr + (params.length ? '?' + params.join('&') : '');
      }
      case 'phone': {
        var tel = String(f.phone || '').replace(/[^+\d]/g, '');
        return tel ? 'tel:' + tel : '';
      }
      case 'sms': {
        var smsNum = String(f.smsPhone || '').replace(/[^+\d]/g, '');
        if (!smsNum) return '';
        var smsBody = String(f.smsBody || '');
        return 'smsto:' + smsNum + (smsBody ? ':' + smsBody : '');
      }
      case 'url':
      default:
        return String(f.url || '').trim();
    }
  }

  function fmt(n) {
    return String(Math.round(n * 1000) / 1000);
  }

  function roundedRectPath(x, y, s, r) {
    var rad = Math.max(0, Math.min(s / 2, r));
    if (rad <= 0.001) {
      return 'M' + fmt(x) + ' ' + fmt(y) + 'h' + fmt(s) + 'v' + fmt(s) + 'h-' + fmt(s) + 'Z';
    }
    var a = function (ex, ey) {
      return 'A' + fmt(rad) + ' ' + fmt(rad) + ' 0 0 1 ' + fmt(ex) + ' ' + fmt(ey);
    };
    return 'M' + fmt(x + rad) + ' ' + fmt(y)
      + 'L' + fmt(x + s - rad) + ' ' + fmt(y) + a(x + s, y + rad)
      + 'L' + fmt(x + s) + ' ' + fmt(y + s - rad) + a(x + s - rad, y + s)
      + 'L' + fmt(x + rad) + ' ' + fmt(y + s) + a(x, y + s - rad)
      + 'L' + fmt(x) + ' ' + fmt(y + rad) + a(x + rad, y)
      + 'Z';
  }

  function fusedModPath(x, y, corners) {
    var tl = corners[0], tr = corners[1], br = corners[2], bl = corners[3];
    var a = function (rx, ex, ey) {
      return rx ? 'A' + fmt(rx) + ' ' + fmt(rx) + ' 0 0 1 ' + fmt(ex) + ' ' + fmt(ey) : 'L' + fmt(ex) + ' ' + fmt(ey);
    };
    return 'M' + fmt(x + tl) + ' ' + fmt(y)
      + 'L' + fmt(x + 1 - tr) + ' ' + fmt(y) + a(tr, x + 1, y + tr)
      + 'L' + fmt(x + 1) + ' ' + fmt(y + 1 - br) + a(br, x + 1 - br, y + 1)
      + 'L' + fmt(x + bl) + ' ' + fmt(y + 1) + a(bl, x, y + 1 - bl)
      + 'L' + fmt(x) + ' ' + fmt(y + tl) + a(tl, x + tl, y)
      + 'Z';
  }

  function diamondPath(cx, cy, d) {
    return 'M' + fmt(cx) + ' ' + fmt(cy - d)
      + 'L' + fmt(cx + d) + ' ' + fmt(cy)
      + 'L' + fmt(cx) + ' ' + fmt(cy + d)
      + 'L' + fmt(cx - d) + ' ' + fmt(cy) + 'Z';
  }

  function circlePath(cx, cy, r) {
    return 'M' + fmt(cx - r) + ' ' + fmt(cy)
      + 'A' + fmt(r) + ' ' + fmt(r) + ' 0 1 0 ' + fmt(cx + r) + ' ' + fmt(cy)
      + 'A' + fmt(r) + ' ' + fmt(r) + ' 0 1 0 ' + fmt(cx - r) + ' ' + fmt(cy) + 'Z';
  }

  function logoShapePath(shape, cx, cy, d) {
    if (shape === 'circle') return circlePath(cx, cy, d);
    if (shape === 'rounded') return roundedRectPath(cx - d, cy - d, d * 2, d * 0.28);
    return diamondPath(cx, cy, d);
  }

  function eyePositions(n) {
    return [[0, 0], [0, n - 7], [n - 7, 0]];
  }

  function inEye(n, r, c) {
    var pos = eyePositions(n);
    for (var i = 0; i < pos.length; i++) {
      var er = pos[i][0], ec = pos[i][1];
      if (r >= er && r < er + 7 && c >= ec && c < ec + 7) return true;
    }
    return false;
  }

  function qrMatrix(text, level) {
    var enc = root.qrcode || (typeof window !== 'undefined' ? window.qrcode : null);
    if (!enc) return null;
    try {
      var q = enc(0, level);
      q.addData(String(text));
      q.make();
      var n = q.getModuleCount();
      var g = [];
      for (var r = 0; r < n; r++) {
        var row = [];
        for (var c = 0; c < n; c++) row.push(Boolean(q.isDark(r, c)));
        g.push(row);
      }
      return {
        n: n,
        level: level,
        g: g,
        dark: function (rr, cc) {
          return rr >= 0 && cc >= 0 && rr < n && cc < n && g[rr][cc];
        },
      };
    } catch (e) {
      return null;
    }
  }

  function renderQrSvg(text, rawOpts) {
    var opts = rawOpts || {};
    var payload = String(text || '');
    if (!payload) return { ok: false, reason: 'empty text', svg: '' };

    var colorDark = normalizeHex(opts.colorDark || opts.ink, '#16181a');
    var colorAccent = normalizeHex(opts.colorAccent || opts.accent, '#1b4f8c');
    var colorLight = normalizeHex(opts.colorLight || opts.paper, '#ffffff');
    var accentMix = Math.max(0, Math.min(1, Number(opts.accentMix) || 0));
    var transparentBg = Boolean(opts.transparentBg);
    var contrastGuard = opts.contrastGuard !== false;
    var quiet = typeof opts.quiet === 'number' && opts.quiet >= 0 && opts.quiet <= 12 ? Math.round(opts.quiet) : 4;
    var moduleStyle = VALID_MODULE_STYLES[opts.moduleStyle] ? opts.moduleStyle : 'rounded';
    var eyeStyle = VALID_EYE_STYLES[opts.eyeStyle] ? opts.eyeStyle : 'rounded';
    var eyeAccent = Boolean(opts.eyeAccent);
    var logoShape = VALID_LOGO_SHAPES[opts.logoShape] ? opts.logoShape : 'diamond';
    var logoBorder = opts.logoBorder !== false;
    var logoText = String(opts.logoText || '').trim().slice(0, 6);
    var rawImg = String(opts.logoImageDataUrl || '').trim();
    var safeLogoImg = SAFE_DATA_IMG_RE.test(rawImg) ? rawImg : '';
    var requestedMode = opts.logoMode === 'image' || opts.logoMode === 'text' ? opts.logoMode : 'none';
    var logoMode =
      requestedMode === 'image' && safeLogoImg
        ? 'image'
        : requestedMode === 'text' && logoText
          ? 'text'
          : 'none';
    var hasLogo = logoMode !== 'none';
    var level = hasLogo ? 'H' : (VALID_LEVELS[opts.level] ? opts.level : 'H');
    var maxCover = typeof opts.maxCover === 'number' && opts.maxCover > 0 ? Math.min(0.24, opts.maxCover) : MAX_COVER;
    var floor = typeof opts.floor === 'number' && opts.floor > 0 ? opts.floor : CONTRAST_FLOOR;
    var requestedScale = typeof opts.logoScale === 'number' ? Math.max(0.15, Math.min(0.95, opts.logoScale)) : 0.30;
    var logoScale = Math.min(0.34, requestedScale);
    var sizePx = typeof opts.sizePx === 'number' && opts.sizePx >= 64 && opts.sizePx <= 4096 ? Math.round(opts.sizePx) : 512;

    var m = qrMatrix(payload, level);
    if (!m) return { ok: false, reason: 'no encoder', svg: '' };

    var n = m.n;
    var span = n + quiet * 2;
    var off = quiet;
    var cx = off + n / 2;
    var cy = off + n / 2;

    // Color & contrast computation
    var ground = colorLight;
    var c0 = contrastGuard ? safeTint(colorDark, colorDark, 0, ground, floor) : colorDark;
    var c1 = accentMix > 0
      ? (contrastGuard ? safeTint(colorDark, colorAccent, accentMix, ground, floor) : mixHex(colorDark, colorAccent, accentMix))
      : c0;
    var eyeInk = c0;
    var eyeCore = eyeAccent && accentMix > 0 ? c1 : c0;
    var minContrast = Math.min(contrastRatio(c0, ground), contrastRatio(c1, ground));
    var scannable = minContrast >= floor;

    // Logo knockout budget (Level H area cap)
    var d = hasLogo ? (logoScale * n) / 2 : 0;
    function isCovered(r, c) {
      if (d <= 0) return false;
      var mx = off + c + 0.5;
      var my = off + r + 0.5;
      var dx = Math.abs(mx - cx);
      var dy = Math.abs(my - cy);
      if (logoShape === 'circle') return dx * dx + dy * dy <= d * d;
      if (logoShape === 'rounded') return dx <= d && dy <= d;
      return dx + dy <= d;
    }

    var hidden = 0;
    var lost = 0;
    if (hasLogo) {
      for (;;) {
        hidden = 0;
        lost = 0;
        if (d <= 0) break;
        for (var r0 = 0; r0 < n; r0++) {
          for (var cIdx = 0; cIdx < n; cIdx++) {
            if (!isCovered(r0, cIdx)) continue;
            hidden++;
            if (m.g[r0][cIdx]) lost++;
          }
        }
        if (hidden / (n * n) <= maxCover) break;
        d -= 0.5;
      }
      if (d < 0) d = 0;
    }

    var cover = n > 0 ? hidden / (n * n) : 0;
    var effectiveLogoActive = hasLogo && d > 0.6;

    // Build data module path
    var gridParts = [];
    for (var r = 0; r < n; r++) {
      for (var c = 0; c < n; c++) {
        if (!m.g[r][c] || inEye(n, r, c)) continue;
        if (effectiveLogoActive && isCovered(r, c)) continue;
        var x = off + c;
        var y = off + r;
        if (moduleStyle === 'dots') {
          gridParts.push(circlePath(x + 0.5, y + 0.5, 0.45));
        } else if (moduleStyle === 'diamond-dots') {
          gridParts.push(diamondPath(x + 0.5, y + 0.5, 0.48));
        } else if (moduleStyle === 'soft-square') {
          gridParts.push(roundedRectPath(x + 0.04, y + 0.04, 0.92, 0.22));
        } else if (moduleStyle === 'square') {
          gridParts.push(roundedRectPath(x, y, 1, 0));
        } else {
          var rad = 0.42;
          var up = m.dark(r - 1, c);
          var down = m.dark(r + 1, c);
          var left = m.dark(r, c - 1);
          var right = m.dark(r, c + 1);
          gridParts.push(fusedModPath(x, y, [
            !up && !left ? rad : 0,
            !up && !right ? rad : 0,
            !down && !right ? rad : 0,
            !down && !left ? rad : 0,
          ]));
        }
      }
    }

    // Build 3 finder eyes (always square or pill/circular — never diamond cores)
    var outerR = eyeStyle === 'square' ? 0 : eyeStyle === 'pill' ? 3.2 : 1.6;
    var holeR = eyeStyle === 'square' ? 0 : eyeStyle === 'pill' ? 2.2 : 1.1;
    var coreR = eyeStyle === 'square' ? 0 : eyeStyle === 'pill' ? 1.2 : 0.6;
    var rings = [];
    var cores = [];
    var eps = eyePositions(n);
    for (var ei = 0; ei < eps.length; ei++) {
      var ex = off + eps[ei][1];
      var ey = off + eps[ei][0];
      rings.push(roundedRectPath(ex, ey, 7, outerR));
      rings.push(roundedRectPath(ex + 1, ey + 1, 5, holeR));
      cores.push(roundedRectPath(ex + 2, ey + 2, 3, coreR));
    }

    var uid = 'qrs' + (++uidCounter);
    var defs = [];
    var bodyFill = c0;
    if (accentMix > 0 && c1 !== c0) {
      defs.push(
        '<linearGradient id="' + uid + '-g" x1="0" y1="0" x2="1" y2="1">'
        + '<stop offset="0" stop-color="' + c0 + '"/>'
        + '<stop offset="1" stop-color="' + c1 + '"/>'
        + '</linearGradient>',
      );
      bodyFill = 'url(#' + uid + '-g)';
    }

    var clipInnerD = Math.max(0.4, d - (logoBorder ? 0.38 : 0.12));
    if (effectiveLogoActive && logoMode === 'image') {
      defs.push(
        '<clipPath id="' + uid + '-c"><path d="' + logoShapePath(logoShape, cx, cy, clipInnerD) + '"/></clipPath>',
      );
    }

    var parts = [];
    parts.push(
      '<svg xmlns="http://www.w3.org/2000/svg" width="' + sizePx + '" height="' + sizePx
      + '" viewBox="0 0 ' + span + ' ' + span + '" role="img" aria-label="QR code">',
    );
    if (defs.length) parts.push('<defs>' + defs.join('') + '</defs>');
    if (!transparentBg) parts.push('<rect width="' + span + '" height="' + span + '" fill="' + colorLight + '"/>');
    if (gridParts.length) parts.push('<path fill="' + bodyFill + '" d="' + gridParts.join('') + '"/>');
    parts.push('<path fill="' + eyeInk + '" fill-rule="evenodd" d="' + rings.join('') + '"/>');
    parts.push('<path fill="' + eyeCore + '" d="' + cores.join('') + '"/>');

    if (effectiveLogoActive) {
      if (!transparentBg) {
        parts.push('<path fill="' + colorLight + '" d="' + logoShapePath(logoShape, cx, cy, d) + '"/>');
      }
      if (logoBorder) {
        parts.push(
          '<path fill="none" stroke="' + (accentMix > 0 ? c1 : eyeInk)
          + '" stroke-width="0.32" d="' + logoShapePath(logoShape, cx, cy, d - 0.16) + '"/>',
        );
      }
      if (logoMode === 'image') {
        var imgSpan = clipInnerD * (logoShape === 'diamond' ? 1.48 : 1.9);
        parts.push(
          '<image href="' + safeLogoImg + '" x="' + fmt(cx - imgSpan / 2) + '" y="' + fmt(cy - imgSpan / 2)
          + '" width="' + fmt(imgSpan) + '" height="' + fmt(imgSpan)
          + '" preserveAspectRatio="xMidYMid meet" clip-path="url(#' + uid + '-c)"/>',
        );
      } else if (logoMode === 'text') {
        var len = logoText.length;
        var baseFactor = logoShape === 'diamond' ? 0.66 : 0.86;
        var lenScale = len <= 2 ? 1 : len <= 4 ? 0.78 : 0.62;
        var fontSize = d * baseFactor * lenScale;
        parts.push(
          '<text x="' + fmt(cx) + '" y="' + fmt(cy + fontSize * 0.35)
          + '" text-anchor="middle" font-family="ui-sans-serif, system-ui, -apple-system, sans-serif"'
          + ' font-weight="800" font-size="' + fmt(fontSize) + '" fill="' + eyeInk + '">'
          + escapeXml(logoText)
          + '</text>',
        );
      }
    }

    parts.push('</svg>');

    return {
      ok: true,
      svg: parts.join(''),
      n: n,
      level: level,
      quiet: quiet,
      span: span,
      cover: cover,
      coverPct: Math.round(cover * 1000) / 10,
      hidden: hidden,
      lost: lost,
      minContrast: Math.round(minContrast * 10) / 10,
      floor: floor,
      scannable: scannable,
      effectiveDark: c0,
      effectiveAccent: c1,
      logoActive: effectiveLogoActive,
    };
  }

  function renderCardSvg(text, rawOpts) {
    var opts = rawOpts || {};
    var qrRes = renderQrSvg(text, Object.assign({}, opts, { sizePx: 512 }));
    if (!qrRes.ok) return qrRes;

    var headerText = String(opts.headerText || '').trim().slice(0, 60);
    var caption = String(opts.caption || '').trim().slice(0, 80);
    var subCaption = String(opts.subCaption || '').trim().slice(0, 80);
    var paper = normalizeHex(opts.colorLight || opts.paper, '#ffffff');
    var ink = normalizeHex(opts.colorDark || opts.ink, '#16181a');
    var width = 600;
    var pad = 44;
    var qrSize = width - pad * 2;
    var headerH = headerText ? 48 : 0;
    var capH = caption ? 42 : 0;
    var subH = subCaption ? 28 : 0;
    var height = pad + headerH + qrSize + (capH || subH ? 18 : 0) + capH + subH + pad;

    var innerSvg = qrRes.svg
      .replace(/^<svg[^>]*>/, '')
      .replace(/<\/svg>$/, '');
    var y = pad;
    var out = [
      '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + height + '" viewBox="0 0 ' + width + ' ' + height + '">',
      '<rect width="' + width + '" height="' + height + '" rx="16" fill="' + paper + '"/>',
    ];
    if (headerText) {
      out.push(
        '<text x="' + (width / 2) + '" y="' + (y + 24)
        + '" text-anchor="middle" font-family="ui-sans-serif, system-ui, -apple-system, sans-serif"'
        + ' font-size="20" font-weight="700" letter-spacing="1.2" fill="' + ink + '">'
        + escapeXml(headerText.toUpperCase())
        + '</text>',
      );
      y += headerH;
    }
    out.push(
      '<svg x="' + pad + '" y="' + y + '" width="' + qrSize + '" height="' + qrSize + '" viewBox="0 0 ' + qrRes.span + ' ' + qrRes.span + '">'
      + innerSvg + '</svg>',
    );
    y += qrSize;
    if (caption || subCaption) y += 22;
    if (caption) {
      out.push(
        '<text x="' + (width / 2) + '" y="' + (y + 24)
        + '" text-anchor="middle" font-family="ui-sans-serif, system-ui, -apple-system, sans-serif"'
        + ' font-size="26" font-weight="800" fill="' + ink + '">'
        + escapeXml(caption)
        + '</text>',
      );
      y += capH;
    }
    if (subCaption) {
      out.push(
        '<text x="' + (width / 2) + '" y="' + (y + 18)
        + '" text-anchor="middle" font-family="ui-monospace, SFMono-Regular, Menlo, monospace"'
        + ' font-size="16" fill="#575b60">'
        + escapeXml(subCaption)
        + '</text>',
      );
    }
    out.push('</svg>');
    return Object.assign({}, qrRes, { svg: out.join('') });
  }

  function svgToPngDataUrl(svgString, sizePx) {
    var px = typeof sizePx === 'number' && sizePx >= 128 ? Math.round(sizePx) : 1024;
    return new Promise(function (resolve, reject) {
      if (typeof Image === 'undefined' || typeof document === 'undefined') {
        reject(new Error('PNG export requires a browser canvas'));
        return;
      }
      var img = new Image();
      img.onload = function () {
        try {
          var canvas = document.createElement('canvas');
          canvas.width = px;
          canvas.height = px;
          var ctx = canvas.getContext('2d');
          ctx.clearRect(0, 0, px, px);
          ctx.drawImage(img, 0, 0, px, px);
          resolve(canvas.toDataURL('image/png'));
        } catch (err) {
          reject(err);
        }
      };
      img.onerror = function () {
        reject(new Error('Could not rasterize SVG to PNG'));
      };
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgString);
    });
  }

  function normalizeUploadedLogo(file) {
    return new Promise(function (resolve, reject) {
      if (!file) {
        reject(new Error('No file selected'));
        return;
      }
      if (file.size > 5 * 1024 * 1024) {
        reject(new Error('Logo file must be under 5 MB.'));
        return;
      }
      var type = String(file.type || '').toLowerCase();
      var allowed = ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'];
      if (allowed.indexOf(type) < 0) {
        reject(new Error('Upload a PNG, JPG, WebP, or SVG image.'));
        return;
      }
      var reader = new FileReader();
      reader.onerror = function () { reject(new Error('Could not read logo file.')); };
      reader.onload = function () {
        var img = new Image();
        img.onerror = function () { reject(new Error('Could not decode uploaded logo.')); };
        img.onload = function () {
          try {
            var maxSide = 256;
            var w = img.naturalWidth || img.width || maxSide;
            var h = img.naturalHeight || img.height || maxSide;
            var scale = Math.min(1, maxSide / Math.max(w, h));
            var cw = Math.max(1, Math.round(w * scale));
            var ch = Math.max(1, Math.round(h * scale));
            var canvas = document.createElement('canvas');
            canvas.width = maxSide;
            canvas.height = maxSide;
            var ctx = canvas.getContext('2d');
            ctx.clearRect(0, 0, maxSide, maxSide);
            ctx.drawImage(img, Math.round((maxSide - cw) / 2), Math.round((maxSide - ch) / 2), cw, ch);
            resolve(canvas.toDataURL('image/png'));
          } catch (err) {
            reject(err);
          }
        };
        img.src = String(reader.result || '');
      };
      reader.readAsDataURL(file);
    });
  }

  function buildPrintDocumentHtml(opts) {
    var o = opts || {};
    var title = escapeXml(o.title || 'QR Code Print Sheet');
    var headerText = escapeXml(String(o.headerText || '').trim());
    var caption = escapeXml(String(o.caption || '').trim());
    var subCaption = escapeXml(String(o.subCaption || '').trim());
    var svg = String(o.svg || '');
    var sheetOf8 = Boolean(o.sheetOf8);
    var sizeIn = typeof o.sizeInches === 'number' && o.sizeInches >= 1.5 && o.sizeInches <= 8 ? o.sizeInches : 3;
    var cardSize = sheetOf8 ? 1.9 : sizeIn;

    var cardHtml = '<div class="qcard">'
      + (headerText ? '<div class="qhead">' + headerText + '</div>' : '')
      + '<div class="qbox" style="width:' + cardSize + 'in;height:' + cardSize + 'in">' + svg + '</div>'
      + (caption ? '<div class="qcap">' + caption + '</div>' : '')
      + (subCaption ? '<div class="qsub">' + subCaption + '</div>' : '')
      + '</div>';

    var pageRule = sheetOf8
      ? '@page { size: letter portrait; margin: 0.35in; }'
      : '@page { size: ' + (sizeIn + 0.8) + 'in ' + (sizeIn + 1.4) + 'in; margin: 0; }';

    var gridCss = sheetOf8
      ? '.qsheet { display: grid; grid-template-columns: repeat(2, 1fr); gap: 0.14in; }'
        + '.qcard { border: 1px dashed #bdbdbd; border-radius: 6px; padding: 0.18in; }'
      : '.qsheet { display: flex; justify-content: center; align-items: center; min-height: 100vh; }'
        + '.qcard { padding: 0.3in; }';

    var body = sheetOf8 ? new Array(8).fill(cardHtml).join('') : cardHtml;

    return '<!doctype html><html lang="en"><head><meta charset="utf-8">'
      + '<title>' + title + '</title>'
      + '<style>'
      + pageRule
      + '*{box-sizing:border-box}html,body{margin:0;padding:0;background:#fff;color:#16181a;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif}'
      + gridCss
      + '.qcard{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:0.08in;text-align:center;break-inside:avoid}'
      + '.qhead{font-size:10pt;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#16181a}'
      + '.qbox svg{width:100%;height:100%;display:block}'
      + '.qcap{font-size:12pt;font-weight:800;letter-spacing:0.02em;color:#16181a}'
      + '.qsub{font-size:8.5pt;color:#575b60;font-family:ui-monospace,SFMono-Regular,Menlo,monospace}'
      + '</style></head><body>'
      + '<div class="qsheet">' + body + '</div>'
      + '<script>window.addEventListener("load",function(){setTimeout(function(){window.print();},120);});</script>'
      + '</body></html>';
  }

  function pdfEsc(str) {
    return String(str == null ? '' : str)
      .replace(/[^\x20-\x7e]/g, ' ')
      .replace(/\\/g, '\\\\')
      .replace(/\(/g, '\\(')
      .replace(/\)/g, '\\)');
  }

  function hexToPdfRgb(hex) {
    var rgb = hexToRgb(normalizeHex(hex, '#16181a'));
    return (rgb[0] / 255).toFixed(3) + ' ' + (rgb[1] / 255).toFixed(3) + ' ' + (rgb[2] / 255).toFixed(3);
  }

  function buildPrintPdfString(text, opts) {
    var o = opts || {};
    var payload = String(text || '').trim();
    if (!payload) return '';
    var level = VALID_LEVELS[o.errorLevel] ? o.errorLevel : 'H';
    var mat = qrMatrix(payload, level);
    if (!mat) return '';
    var count = mat.n;
    var quiet = typeof o.quietZone === 'number' && o.quietZone >= 2 ? o.quietZone : 4;
    var sizeIn = Math.max(1.5, Math.min(8, Number(o.sizeIn) || 3));
    var qrPt = sizeIn * 72;
    var padPt = 36;
    var headPt = o.headerText ? 26 : 0;
    var capPt = (o.caption || o.subCaption) ? 44 : 0;
    var pageW = qrPt + padPt * 2;
    var pageH = qrPt + padPt * 2 + headPt + capPt;
    var totalMods = count + quiet * 2;
    var cell = qrPt / totalMods;
    var ox = padPt;
    var oy = padPt + capPt;

    var cmds = [];
    cmds.push(hexToPdfRgb(o.colorLight || '#ffffff') + ' rg');
    cmds.push('0 0 ' + pageW.toFixed(2) + ' ' + pageH.toFixed(2) + ' re f');

    if (o.headerText) {
      cmds.push('0.086 0.094 0.102 rg');
      cmds.push('BT /F2 11 Tf ' + (padPt).toFixed(2) + ' ' + (pageH - padPt - 8).toFixed(2) + ' Td (' + pdfEsc(String(o.headerText).slice(0, 60)) + ') Tj ET');
    }

    cmds.push(hexToPdfRgb(o.colorDark || '#16181a') + ' rg');
    for (var r = 0; r < count; r++) {
      for (var c = 0; c < count; c++) {
        if (!mat.dark(r, c)) continue;
        var x = ox + (c + quiet) * cell;
        var y = oy + (totalMods - 1 - (r + quiet)) * cell;
        cmds.push(x.toFixed(2) + ' ' + y.toFixed(2) + ' ' + (cell + 0.05).toFixed(2) + ' ' + (cell + 0.05).toFixed(2) + ' re f');
      }
    }

    if (o.caption) {
      cmds.push('0.086 0.094 0.102 rg');
      cmds.push('BT /F2 12 Tf ' + padPt.toFixed(2) + ' ' + (padPt + 22).toFixed(2) + ' Td (' + pdfEsc(String(o.caption).slice(0, 80)) + ') Tj ET');
    }
    if (o.subCaption) {
      cmds.push('0.341 0.357 0.376 rg');
      cmds.push('BT /F1 9 Tf ' + padPt.toFixed(2) + ' ' + (padPt + 8).toFixed(2) + ' Td (' + pdfEsc(String(o.subCaption).slice(0, 80)) + ') Tj ET');
    }

    var stream = cmds.join('\n') + '\n';
    var objs = [
      '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
      '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
      '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + pageW.toFixed(2) + ' ' + pageH.toFixed(2) + '] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>\nendobj\n',
      '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
      '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n',
      '6 0 obj\n<< /Length ' + stream.length + ' >>\nstream\n' + stream + 'endstream\nendobj\n',
    ];
    var pdf = '%PDF-1.4\n';
    var offsets = [0];
    for (var i = 0; i < objs.length; i++) {
      offsets.push(pdf.length);
      pdf += objs[i];
    }
    var xrefPos = pdf.length;
    pdf += 'xref\n0 ' + (objs.length + 1) + '\n';
    pdf += '0000000000 65535 f \n';
    for (var j = 1; j < offsets.length; j++) {
      pdf += String(offsets[j]).padStart(10, '0') + ' 00000 n \n';
    }
    pdf += 'trailer\n<< /Size ' + (objs.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + xrefPos + '\n%%EOF\n';
    return pdf;
  }

  function parseCsvRow(line) {
    var out = [];
    var cur = '';
    var inQ = false;
    for (var i = 0; i < line.length; i++) {
      var ch = line[i];
      if (ch === '"') {
        if (inQ && line[i + 1] === '"') { cur += '"'; i++; }
        else inQ = !inQ;
      } else if (ch === ',' && !inQ) {
        out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  }

  function parseBatchCsv(csvText, maxRows) {
    var cap = typeof maxRows === 'number' && maxRows > 0 ? maxRows : 200;
    var lines = String(csvText || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n').filter(function (l) { return l.trim().length > 0; });
    if (!lines.length) return [];
    var first = parseCsvRow(lines[0]).map(function (h) { return h.toLowerCase(); });
    var hasHeader = first.some(function (h) { return h === 'label' || h === 'url' || h === 'payload' || h === 'zone' || h === 'title'; });
    var start = hasHeader ? 1 : 0;
    var iLabel = hasHeader ? Math.max(0, first.indexOf('label') >= 0 ? first.indexOf('label') : first.indexOf('title')) : 0;
    var iUrl = hasHeader ? (first.indexOf('url') >= 0 ? first.indexOf('url') : (first.indexOf('payload') >= 0 ? first.indexOf('payload') : 1)) : 1;
    var iZone = hasHeader ? first.indexOf('zone') : 2;
    var rows = [];
    for (var i = start; i < lines.length && rows.length < cap; i++) {
      var cols = parseCsvRow(lines[i]);
      var label = String(cols[iLabel] || '').trim();
      var payload = String(cols[iUrl] || '').trim();
      var zone = String(iZone >= 0 ? (cols[iZone] || '') : '').trim() || 'CSV Batch';
      if (!payload && !label) continue;
      rows.push({
        label: label || ('Item ' + (rows.length + 1)),
        payload: payload || label,
        areaName: zone,
        sub: payload.slice(0, 48),
      });
    }
    return rows;
  }

  root.QREngine = {
    CONTRAST_FLOOR: CONTRAST_FLOOR,
    MAX_COVER: MAX_COVER,
    contrastRatio: contrastRatio,
    safeTint: safeTint,
    buildPayload: buildPayload,
    renderQrSvg: renderQrSvg,
    renderCardSvg: renderCardSvg,
    svgToPngDataUrl: svgToPngDataUrl,
    normalizeUploadedLogo: normalizeUploadedLogo,
    buildPrintDocumentHtml: buildPrintDocumentHtml,
    buildPrintPdfString: buildPrintPdfString,
    parseBatchCsv: parseBatchCsv,
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
