// Photorealistic vector front-panel definitions for all non-UniFi catalog devices
// and built-in rack equipment. Layered onto window.RACK_FACES after faces.js & catalog_extra.js
// so 2D Front/Rear, 3D WebGL, Print, and Equipment Library previews all render real hardware.
(function () {
  'use strict';
  var F = window.RACK_FACES;
  var C = window.RACK_CATALOG;
  if (!F || !C || !Array.isArray(C.items)) return;

  var MMU = 44.45;
  var r2 = function (v) { return Math.round(v * 100) / 100; };

  function shortModel(it) {
    var s = String(it.sku || it.name || '').replace(/-HW$/i, '').replace(/-K9$/i, '').replace(/-NGFW$/i, '');
    if (s.length > 22) s = s.slice(0, 21) + '…';
    return s;
  }

  function isPoeGroup(g, it) {
    if (g.poe) return true;
    if (Array.isArray(g.pc) && g.pc.some(function (row) { return !!row[3]; })) return true;
    if ((it.poe || 0) > 0 && g.t === 'rj' && !/mgmt|wan|con|ha|rp/i.test(g.n || '')) return true;
    return false;
  }

  function portPoe(g, idxInGroup, it) {
    if (Array.isArray(g.pc)) {
      var p1 = idxInGroup + 1;
      for (var k = 0; k < g.pc.length; k++) {
        var row = g.pc[k];
        if (p1 >= row[0] && p1 <= row[1]) return !!row[3];
      }
    }
    return isPoeGroup(g, it);
  }

  // Flatten catalog groups into sequential port records {i, kind, con, poe, rear, at, grp, n}
  function flattenGroups(it) {
    var gs = Array.isArray(it.groups) ? it.groups : [];
    var out = [], idx = 0;
    for (var gi = 0; gi < gs.length; gi++) {
      var g = gs[gi];
      var cnt = Math.max(0, parseInt(g.c, 10) || 0);
      var at = g.at || 'fr';
      var rear = at[0] === 'r';
      var kind = g.t === 'sfp' ? (/qsfp/i.test((g.n || '') + ' ' + (g.cap || '')) ? 'qsfp' : 'sfp')
        : g.t === 'usb' ? 'usb'
        : g.t === 'mini' ? 'mini'
        : 'rj';
      var isCon = g.t === 'con';
      for (var k = 0; k < cnt; k++) {
        out.push({
          i: idx++,
          kind: kind,
          con: isCon,
          poe: !rear && kind === 'rj' && !isCon && portPoe(g, k, it),
          rear: rear,
          side: at[1] === 'l' ? 'l' : 'r',
          grp: gi,
          gName: g.n || ''
        });
      }
    }
    return out;
  }

  // Place sequential port groups neatly into [xMin, xMax] x [yMin, yMax], returning {els, usedLeft, usedRight}
  function layoutPorts(ports, box, opts) {
    opts = opts || {};
    var els = [];
    var front = ports.filter(function (p) { return !p.rear; });
    var rear = ports.filter(function (p) { return p.rear; });

    // Place rear ports as hidden back-panel elements (rendered in Rear view & 3D rear panel)
    if (rear.length) {
      var rw = 13.8, rh = 12.2, rgap = 2.0;
      var rx = Math.max(8, box.fw - 14 - rear.length * (rw + rgap));
      var ry = Math.max(4, (box.fh - rh) / 2);
      for (var ri = 0; ri < rear.length; ri++) {
        var rp = rear[ri];
        els.push({
          k: 'port', i: rp.i, kind: rp.kind, tab: rp.kind === 'rj' ? 'up' : 'down',
          rear: 1, x: r2(rx + ri * (rw + rgap)), y: r2(ry), w: rp.kind === 'usb' ? 11 : rw, h: rp.kind === 'usb' ? 5.5 : rh
        });
      }
    }

    if (!front.length) return { els: els, xStart: box.x1, xEnd: box.x1 };

    // Partition front ports into contiguous visual blocks by group & kind (and sub-blocks of 8 or 12 for large switch banks)
    var blocks = [];
    var cur = null;
    for (var fi = 0; fi < front.length; fi++) {
      var p = front[fi];
      if (!cur || cur.grp !== p.grp || cur.kind !== p.kind || cur.side !== p.side) {
        cur = { grp: p.grp, kind: p.kind, side: p.side, gName: p.gName, ports: [] };
        blocks.push(cur);
      }
      cur.ports.push(p);
    }

    var availW = box.x1 - box.x0;
    var availH = box.y1 - box.y0;
    var twoRowCapable = availH >= 24.5;
    var totalFront = front.length;

    // Decide 1 row vs 2 rows based on width required at realistic jack widths
    var estW1 = 0;
    for (var bi = 0; bi < blocks.length; bi++) {
      var b = blocks[bi];
      var pw = b.kind === 'qsfp' ? 18.5 : b.kind === 'sfp' ? 14.5 : b.kind === 'usb' ? 11.5 : b.kind === 'mini' ? 8.5 : 14.2;
      estW1 += b.ports.length * pw + (bi ? 5.0 : 0);
    }
    var use2 = twoRowCapable && (estW1 > availW * 0.96 || (totalFront >= 20 && opts.prefer2Row !== false));

    // Split big blocks (24 or 48 ports) into neat visual banks of 12 (for 2-row) or 8 (for 1-row)
    var vBlocks = [];
    for (var bi2 = 0; bi2 < blocks.length; bi2++) {
      var bl = blocks[bi2];
      var subRows = use2 && bl.ports.length >= 4 && bl.kind !== 'usb' && bl.kind !== 'mini' ? 2 : 1;
      var bankSize = subRows === 2 ? (bl.ports.length >= 24 ? 12 : 8) : (bl.ports.length >= 16 ? 8 : bl.ports.length);
      if (bl.ports.length > bankSize && bl.kind === 'rj') {
        for (var s = 0; s < bl.ports.length; s += bankSize) {
          vBlocks.push({
            kind: bl.kind, side: bl.side, gName: s === 0 ? bl.gName : '',
            rows: subRows, ports: bl.ports.slice(s, s + bankSize), tightGap: s > 0
          });
        }
      } else {
        vBlocks.push({
          kind: bl.kind, side: bl.side, gName: bl.gName,
          rows: subRows, ports: bl.ports, tightGap: false
        });
      }
    }

    // Measure natural widths and scale down gently if needed to guarantee zero overflow
    var basePitch = function (k) {
      if (k === 'qsfp') return 19.2;
      if (k === 'sfp') return 14.8;
      if (k === 'usb') return 12.2;
      if (k === 'mini') return 9.0;
      return 14.1;
    };
    var totalNat = 0;
    for (var vi = 0; vi < vBlocks.length; vi++) {
      var vb = vBlocks[vi];
      vb.cols = Math.ceil(vb.ports.length / vb.rows);
      vb.pitch = basePitch(vb.kind);
      vb.gapBefore = vi === 0 ? 0 : (vb.tightGap ? 3.2 : 6.0);
      totalNat += vb.gapBefore + vb.cols * vb.pitch + 1.8;
    }
    var sc = totalNat > availW ? (availW / totalNat) : 1;

    var blockWidth = function (vb) { return vb.cols * vb.pitch * sc + 1.6 * sc; };
    var leftBlocks = vBlocks.filter(function (v) { return v.side === 'l'; });
    var rightBlocks = vBlocks.filter(function (v) { return v.side !== 'l'; });

    function drawGroupList(list, startX) {
      var x = startX;
      for (var li = 0; li < list.length; li++) {
        var vb = list[li];
        if (li > 0) x += vb.gapBefore * sc;
        var bw = blockWidth(vb);
        var pW = vb.pitch * sc;
        var rows = vb.rows;
        var midY = (box.y0 + box.y1) / 2;

        // Determine jack height and vertical band
        var jH, rowGap = 2.0, frameY, frameH;
        if (rows === 2) {
          jH = Math.min(12.2, (availH - rowGap - 2.4) / 2);
          if (vb.kind === 'sfp' || vb.kind === 'qsfp') jH = Math.min(9.8, jH);
          frameH = rows * jH + rowGap + 2.0;
          frameY = midY - frameH / 2;
        } else {
          jH = vb.kind === 'usb' ? Math.min(5.8, availH * 0.42)
            : vb.kind === 'mini' ? Math.min(4.6, availH * 0.36)
            : vb.kind === 'sfp' || vb.kind === 'qsfp' ? Math.min(10.4, availH * 0.56)
            : Math.min(13.2, availH * 0.66);
          frameH = jH + 2.2;
          frameY = midY - frameH / 2;
        }

        // Draw recessed dark bezel frame around port block (unless single usb/mini)
        if (vb.ports.length >= 2 || vb.kind === 'rj' || vb.kind === 'sfp' || vb.kind === 'qsfp') {
          els.push({ k: 'frame', x: r2(x), y: r2(frameY), w: r2(bw), h: r2(frameH), kind: vb.kind });
        }

        // Subtle group label above frame if space allows
        if (vb.gName && opts.showLabels !== false && frameY + frameH + 3.2 <= box.fh - 1.2) {
          els.push({
            k: 'text', s: vb.gName.slice(0, 10), a: 'middle',
            x: r2(x), y: r2(frameY + frameH + 0.7), w: r2(bw), h: 2.3,
            col: opts.labelCol, op: 0.72
          });
        }

        var padX = 0.8 * sc;
        var jW = Math.max(4.5, pW - 0.7 * sc);
        for (var pi = 0; pi < vb.ports.length; pi++) {
          var pr = vb.ports[pi];
          var col = Math.floor(pi / rows);
          var row = pi % rows; // 0 = top row, 1 = bottom row
          var px = x + padX + col * pW + (pW - jW) / 2;
          var py = rows === 2
            ? (row === 0 ? frameY + frameH - 1.0 - jH : frameY + 1.0)
            : (midY - jH / 2);
          var tab = rows === 2
            ? (pr.kind === 'rj' ? (row === 0 ? 'up' : 'down') : (row === 0 ? 'down' : 'up'))
            : (pr.kind === 'rj' ? 'up' : 'down');
          var el = {
            k: 'port', i: pr.i, kind: pr.kind, tab: tab,
            x: r2(px), y: r2(py), w: r2(jW), h: r2(jH)
          };
          if (pr.kind === 'rj') { el.led = opts.portLeds != null ? opts.portLeds : 2; if (pr.poe) el.poe = 1; if (pr.con) el.con = 1; }
          if (pr.kind === 'usb') el.col = opts.usbCol || 'blue';
          els.push(el);
        }
        x += bw;
      }
      return x;
    }

    var xStart = box.x1, xEnd = box.x0;
    if (leftBlocks.length) {
      xStart = box.x0;
      xEnd = drawGroupList(leftBlocks, box.x0);
    }
    if (rightBlocks.length) {
      var rightW = 0;
      for (var ri2 = 0; ri2 < rightBlocks.length; ri2++) {
        if (ri2 > 0) rightW += rightBlocks[ri2].gapBefore * sc;
        rightW += blockWidth(rightBlocks[ri2]);
      }
      var rx0 = opts.center ? (box.x0 + (availW - rightW) / 2) : (box.x1 - rightW);
      if (leftBlocks.length && rx0 < xEnd + 4) rx0 = xEnd + 4;
      xStart = Math.min(xStart, rx0);
      xEnd = drawGroupList(rightBlocks, rx0);
    }

    return { els: els, xStart: xStart, xEnd: xEnd };
  }

  // =========================================================================
  // 1. BESPOKE HANDCRAFTED FACES FOR ICONIC HARDWARE
  // =========================================================================

  // --- Dell OptiPlex Micro 7020 (182 x 36 mm) ---
  F['gn-dell-optiplex-7020-micro'] = {
    fw: 182, fh: 36, ear: 0, finish: 'black', np: 1,
    lab: { x: 4, y: 2, w: 46, h: 6 },
    els: [
      { k: 'vent', x: 3.5, y: 27.4, w: 80.5, h: 6.4, pat: 'diag', pitch: 3.6, bw: 1.55, slope: 0.72 },
      { k: 'frame', x: 3.5, y: 3.5, w: 80.5, h: 23.4 },
      { k: 'button', x: 8.5, y: 11.4, w: 7.4, h: 7.4, shape: 'round' },
      { k: 'led', x: 23.5, y: 21.0, w: 1.7, h: 1.7, col: 'white' },
      { k: 'button', x: 31.5, y: 12.8, w: 4.4, h: 4.4, shape: 'audio' },
      { k: 'button', x: 41.0, y: 12.8, w: 4.4, h: 4.4, shape: 'audio' },
      // USB-C 3.2 Gen 2 (7020 Micro signature)
      { k: 'usb', x: 51.0, y: 13.4, w: 8.8, h: 3.4 },
      { k: 'text', s: 'SS', a: 'middle', x: 65.5, y: 19.8, w: 13.0, h: 2.3, col: '#b8c2cc', op: 0.78 },
      { k: 'usb', col: 'blue', x: 65.5, y: 12.2, w: 13.0, h: 5.8 },
      { k: 'frame', x: 84.8, y: 3.5, w: 6.2, h: 30.3 },
      { k: 'text', s: 'OptiPlex 7020', a: 'middle', x: 87.6, y: 18.4, w: 2.8, h: 2.6, col: '#cdd4dc', op: 0.88, rot: -90 },
      { k: 'vent', x: 92.0, y: 3.5, w: 86.5, h: 30.3, pat: 'diag', pitch: 3.6, bw: 1.55, slope: 0.72 },
      { k: 'logo', brand: 'dell', x: 125.6, y: 8.6, w: 19.6, h: 19.6 },
      { k: 'port', i: 0, kind: 'rj', tab: 'up', rear: 1, x: 150, y: 11.2, w: 14.5, h: 13.5 }
    ]
  };

  // --- Apple Mac mini M4 (127 x 50 mm) ---
  F['gn-apple-mac-mini-m4'] = {
    fw: 127, fh: 50, ear: 0, finish: 'silverlight', np: 1,
    lab: { x: 8, y: 34, w: 60, h: 7 },
    els: [
      // Recessed black thermal pedestal base
      { k: 'bar', x: 12, y: 0, w: 103, h: 5.0, col: '#1a1d21', r: 1.0 },
      // Subtle top/side bevel sheen
      { k: 'bar', x: 2, y: 47.5, w: 123, h: 1.0, col: 'rgba(255,255,255,.65)', r: 0.5 },
      // Two front USB-C ports (left-center)
      { k: 'usb', x: 16, y: 13.5, w: 9.2, h: 3.5 },
      { k: 'usb', x: 29, y: 13.5, w: 9.2, h: 3.5 },
      // 3.5mm headphone jack
      { k: 'button', x: 43, y: 13.1, w: 4.3, h: 4.3, shape: 'audio' },
      // Iconic pinpoint white power LED on bottom right
      { k: 'led', x: 112.5, y: 14.5, w: 1.6, h: 1.6, col: 'white' },
      // Rear Gigabit/10GbE Ethernet port
      { k: 'port', i: 0, kind: 'rj', tab: 'up', rear: 1, x: 96, y: 16, w: 14.5, h: 13.5 }
    ]
  };

  // --- Lenovo ThinkCentre M70q Gen 5 Tiny (179 x 36 mm) ---
  F['gn-lenovo-m70q-gen-5'] = {
    fw: 179, fh: 36, ear: 0, finish: 'charcoal', np: 1,
    lab: { x: 6, y: 27, w: 56, h: 6 },
    els: [
      // Iconic ThinkCentre bold Lenovo red vertical/horizontal trim bar on left
      { k: 'bar', x: 0.6, y: 1.5, w: 2.2, h: 33.0, col: '#e2231a', r: 0.4 },
      // Left-center honeycomb intake grille
      { k: 'vent', x: 5.5, y: 4.5, w: 72, h: 27.0, pat: 'hex', pitch: 2.7 },
      // Red Lenovo badge + ThinkCentre wordmark
      { k: 'logo', brand: 'lenovo', x: 8.5, y: 19.5, w: 20, h: 6.2 },
      { k: 'text', s: 'ThinkCentre', a: 'start', x: 8.5, y: 8.5, w: 34, h: 3.4, col: '#d4dbe2', op: 0.88 },
      // Right matte control bay: power button with red ring, headset jack, USB-C, 2x USB 3.2 (blue + yellow Always-On)
      { k: 'frame', x: 81, y: 4.5, w: 94.5, h: 27.0 },
      { k: 'button', x: 86, y: 14.0, w: 7.4, h: 7.4, shape: 'ring', col: '#e2231a' },
      { k: 'led', x: 97.5, y: 16.8, w: 1.8, h: 1.8, col: 'white' },
      { k: 'button', x: 105, y: 15.5, w: 4.4, h: 4.4, shape: 'audio' },
      { k: 'usb', x: 115, y: 16.0, w: 9.0, h: 3.4 },
      { k: 'usb', col: 'blue', x: 129.5, y: 14.8, w: 13.0, h: 5.8 },
      { k: 'usb', col: 'yellow', x: 147.5, y: 14.8, w: 13.0, h: 5.8 },
      { k: 'bar', x: 166.5, y: 7.5, w: 5.5, h: 21.0, col: '#e2231a', r: 0.5, op: 0.85 },
      { k: 'port', i: 0, kind: 'rj', tab: 'up', rear: 1, x: 148, y: 11, w: 14.5, h: 13.5 }
    ]
  };

  // --- HP Pro Mini 400 G9 (177 x 34 mm) ---
  F['gn-hp-pro-mini-400-g9'] = {
    fw: 177, fh: 34, ear: 0, finish: 'charcoal', np: 1,
    lab: { x: 4, y: 2, w: 50, h: 5.5 },
    els: [
      // Full-width upper horizontal louver grille (signature HP Pro Mini design)
      { k: 'vent', x: 3.5, y: 18.5, w: 170, h: 12.2, pat: 'slots', pitch: 2.3, bw: 1.0 },
      // Lower glossy-dark bezel bar
      { k: 'frame', x: 3.5, y: 3.0, w: 170, h: 14.2 },
      // Circular silver/blue HP emblem on left
      { k: 'logo', brand: 'hp', x: 8.5, y: 5.4, w: 9.4, h: 9.4 },
      { k: 'text', s: 'PRO MINI', a: 'start', x: 21.5, y: 8.2, w: 30, h: 3.2, col: '#bcc4ce', op: 0.85 },
      // Front power button, headset jack, 2x blue USB-A, USB-C
      { k: 'button', x: 76, y: 6.7, w: 6.6, h: 6.6, shape: 'round' },
      { k: 'led', x: 85.5, y: 9.2, w: 1.6, h: 1.6, col: 'white' },
      { k: 'button', x: 94, y: 7.9, w: 4.3, h: 4.3, shape: 'audio' },
      { k: 'usb', col: 'blue', x: 106, y: 7.2, w: 13.0, h: 5.8 },
      { k: 'usb', col: 'blue', x: 124, y: 7.2, w: 13.0, h: 5.8 },
      { k: 'usb', x: 143, y: 8.4, w: 9.0, h: 3.4 },
      { k: 'port', i: 0, kind: 'rj', tab: 'up', rear: 1, x: 148, y: 10, w: 14.5, h: 13.5 }
    ]
  };

  // --- ASUS NUC 14 Pro Slim (117 x 37 mm) & Tall (117 x 54 mm) ---
  function makeNuc(fh) {
    var mid = fh * 0.44;
    return {
      fw: 117, fh: fh, ear: 0, finish: 'charcoal', np: 1,
      lab: { x: 6, y: fh - 10, w: 50, h: 6 },
      els: [
        { k: 'frame', x: 4, y: 4, w: 109, h: fh - 8 },
        { k: 'logo', brand: 'asus', x: 9, y: fh - 12.5, w: 32, h: 5.2 },
        { k: 'bar', x: 8, y: fh - 14.5, w: 101, h: 0.45, col: '#4a5360' },
        { k: 'button', x: 10, y: r2(mid - 3.6), w: 7.2, h: 7.2, shape: 'ring', col: '#69b8ff' },
        { k: 'led', x: 21, y: r2(mid - 0.9), w: 1.8, h: 1.8, col: 'white' },
        { k: 'usb', x: 30, y: r2(mid - 1.7), w: 9.2, h: 3.4 },
        { k: 'usb', col: 'blue', x: 45, y: r2(mid - 2.9), w: 13.0, h: 5.8 },
        { k: 'usb', col: 'blue', x: 63, y: r2(mid - 2.9), w: 13.0, h: 5.8 },
        { k: 'vent', x: 83, y: 6.5, w: 26, h: fh - 23, pat: 'hex', pitch: 2.6 },
        { k: 'port', i: 0, kind: 'rj', tab: 'up', rear: 1, x: 88, y: r2(mid - 6.5), w: 14.5, h: 13.5 }
      ]
    };
  }
  F['gn-asus-nuc14rv-slim'] = makeNuc(37);
  F['gn-asus-nuc14rv-tall'] = makeNuc(54);

  // --- Raspberry Pi 5 (99 x 33 mm) ---
  F['gn-raspberry-pi-rpi5'] = {
    fw: 99, fh: 33, ear: 0, finish: 'charcoal', np: 1,
    lab: { x: 4, y: 24, w: 34, h: 5.5 },
    els: [
      // Raspberry Pi crimson top trim accent
      { k: 'bar', x: 1, y: 29.8, w: 97, h: 2.4, col: '#c51a4a', r: 0.5 },
      { k: 'logo', brand: 'rpi', x: 5.5, y: 12.0, w: 10, h: 10 },
      { k: 'text', s: 'Pi 5', a: 'start', x: 16.5, y: 15.2, w: 14, h: 3.8, col: '#dde4ec', op: 0.9 },
      { k: 'led', x: 8.5, y: 6.0, w: 1.8, h: 1.8, col: 'green' },
      { k: 'led', x: 12.5, y: 6.0, w: 1.8, h: 1.8, col: 'red', off: 1 },
      // Iconic front I/O cluster: 2x stacked USB 2.0 + 2x stacked blue USB 3.0 + Gigabit RJ45
      { k: 'frame', x: 32, y: 4.5, w: 63, h: 22.0 },
      { k: 'usb', x: 34.5, y: 16.5, w: 12.5, h: 5.2 },
      { k: 'usb', x: 34.5, y: 9.5, w: 12.5, h: 5.2 },
      { k: 'usb', col: 'blue', x: 50.5, y: 16.5, w: 12.5, h: 5.2 },
      { k: 'usb', col: 'blue', x: 50.5, y: 9.5, w: 12.5, h: 5.2 },
      { k: 'port', i: 0, kind: 'rj', tab: 'up', led: 2, x: 76.5, y: 8.8, w: 14.8, h: 13.5 }
    ]
  };

  // --- Synology DiskStation DS225+ (2-bay, 108 x 165 mm) & DS925+ (4-bay, 199 x 166 mm) ---
  function makeSynologyTower(fw, fh, bays, model) {
    var els = [];
    var rightW = 24, padL = 7, padTop = 14, padBot = 14, gap = 3.5;
    var bayAreaW = fw - rightW - padL - 6;
    var bw = (bayAreaW - (bays - 1) * gap) / bays;
    var bh = fh - padTop - padBot;
    for (var i = 0; i < bays; i++) {
      els.push({ k: 'bay', style: 'synology', x: r2(padL + i * (bw + gap)), y: padBot, w: r2(bw), h: r2(bh) });
    }
    // Glossy black right control strip
    var rx = fw - rightW;
    els.push({ k: 'frame', x: r2(rx), y: 4, w: rightW - 3, h: fh - 8 });
    els.push({ k: 'text', s: model, a: 'middle', x: r2(rx), y: fh - 16, w: rightW - 3, h: 3.4, col: '#d4dce4', op: 0.9 });
    // Vertical LED status column (STATUS, LAN1, LAN2, DISK1..N)
    var leds = ['green', 'green', 'green', 'green'];
    for (var li = 0; li < leds.length; li++) {
      els.push({ k: 'led', x: r2(rx + (rightW - 3) / 2 - 1.2), y: r2(fh - 30 - li * 8.5), w: 2.4, h: 2.4, col: leds[li] });
    }
    // Front USB 3.2 blue port & blue-ring power button
    els.push({ k: 'usb', col: 'blue', x: r2(rx + 4.5), y: 36, w: 12, h: 5.5 });
    els.push({ k: 'button', x: r2(rx + (rightW - 3) / 2 - 4), y: 18, w: 8, h: 8, shape: 'ring', col: '#3898ff' });
    els.push({ k: 'logo', brand: 'synology', x: 7, y: 4.5, w: 36, h: 5.5 });
    // Rear dual GbE/2.5GbE ports
    els.push({ k: 'port', i: 0, kind: 'rj', tab: 'up', rear: 1, x: r2(fw * 0.25), y: 18, w: 14.5, h: 13.5 });
    els.push({ k: 'port', i: 1, kind: 'rj', tab: 'up', rear: 1, x: r2(fw * 0.55), y: 18, w: 14.5, h: 13.5 });
    return { fw: fw, fh: fh, ear: 0, finish: 'charcoal', np: 2, els: els };
  }
  F['gn-synology-ds225'] = makeSynologyTower(108, 165, 2, 'DS225+');
  F['gn-synology-ds925'] = makeSynologyTower(199, 166, 4, 'DS925+');

  // --- Synology RackStation RS1221RP+ (2U 8-bay) & RS2423RP+ (2U 12-bay) ---
  function makeSynologyRack(cols, rows, model) {
    var fw = 442.4, fh = 87.4, els = [];
    // Left control ear panel
    els.push({ k: 'frame', x: 4, y: 5, w: 30, h: fh - 10 });
    els.push({ k: 'text', s: model, a: 'middle', x: 4, y: fh - 14, w: 30, h: 3.1, col: '#d4dce4', op: 0.9 });
    els.push({ k: 'led', x: 11, y: 56, w: 2.5, h: 2.5, col: 'green' });
    els.push({ k: 'led', x: 17, y: 56, w: 2.5, h: 2.5, col: 'amber', off: 1 });
    els.push({ k: 'led', x: 23, y: 56, w: 2.5, h: 2.5, col: 'blue' });
    els.push({ k: 'button', x: 14, y: 18, w: 9, h: 9, shape: 'ring', col: '#3898ff' });
    var bx0 = 38, bwTot = fw - bx0 - 6, gapX = 3.2, gapY = 3.2;
    var bw = (bwTot - (cols - 1) * gapX) / cols;
    var bh = (fh - 10 - (rows - 1) * gapY) / rows;
    for (var r = 0; r < rows; r++) {
      for (var c = 0; c < cols; c++) {
        els.push({
          k: 'bay', style: 'synology',
          x: r2(bx0 + c * (bw + gapX)),
          y: r2(5 + r * (bh + gapY)),
          w: r2(bw), h: r2(bh)
        });
      }
    }
    return { fw: fw, fh: fh, ear: 20, finish: 'charcoal', els: els };
  }
  F['ext-syn-rs1221'] = makeSynologyRack(4, 2, 'RS1221RP+');
  F['ext-syn-rs2423'] = makeSynologyRack(4, 3, 'RS2423RP+');

  // --- Dell PowerEdge R650 (1U 10x 2.5") & R750 (2U 16x 2.5") ---
  function makePowerEdge(u, cols, rows, model) {
    var fw = 442.4, fh = u * MMU - 0.75, els = [];
    // Left iDRAC control ear
    els.push({ k: 'frame', x: 3, y: 4, w: 26, h: fh - 8 });
    els.push({ k: 'logo', brand: 'dell', x: 9, y: r2(fh - 18), w: 14, h: 14 });
    els.push({ k: 'led', x: 9, y: 12, w: 2.2, h: 2.2, col: 'blue' });
    els.push({ k: 'led', x: 14, y: 12, w: 2.2, h: 2.2, col: 'green' });
    els.push({ k: 'usb', col: 'blue', x: 10, y: 5.5, w: 11, h: 4.5 });
    // Right power/VGA ear
    els.push({ k: 'frame', x: fw - 29, y: 4, w: 26, h: fh - 8 });
    els.push({ k: 'button', x: fw - 20, y: r2(fh / 2 - 4), w: 8, h: 8, shape: 'ring', col: '#38e882' });
    els.push({ k: 'text', s: model, a: 'middle', x: fw - 29, y: 6, w: 26, h: 2.9, col: '#cfd7e0', op: 0.85 });
    // Drive bays
    var x0 = 33, x1 = fw - 33, gx = 2.0, gy = 2.4;
    var bw = (x1 - x0 - (cols - 1) * gx) / cols;
    var bh = (fh - 8 - (rows - 1) * gy) / rows;
    for (var r = 0; r < rows; r++) {
      for (var c = 0; c < cols; c++) {
        els.push({ k: 'bay', style: 'dell', x: r2(x0 + c * (bw + gx)), y: r2(4 + r * (bh + gy)), w: r2(bw), h: r2(bh) });
      }
    }
    return { fw: fw, fh: r2(fh), ear: 20, finish: 'charcoal', els: els };
  }
  F['ext-dell-r650'] = makePowerEdge(1, 10, 1, 'R650');
  F['ext-dell-r750'] = makePowerEdge(2, 8, 2, 'R750');

  // --- HPE ProLiant DL360 Gen11 (1U 8x SFF with HPE green bar & SmartDrive rings) ---
  F['ext-hpe-dl360'] = (function () {
    var fw = 442.4, fh = 43.7, els = [];
    els.push({ k: 'bar', x: 3, y: 38.5, w: 436.4, h: 1.6, col: '#01a982', r: 0.4 });
    els.push({ k: 'logo', brand: 'hpe', x: 6, y: 18, w: 22, h: 12 });
    els.push({ k: 'text', s: 'DL360 Gen11', a: 'start', x: 6, y: 6, w: 32, h: 2.8, col: '#c6cfd8', op: 0.85 });
    var cols = 8, x0 = 42, x1 = 398, gx = 2.4, bw = (x1 - x0 - (cols - 1) * gx) / cols;
    for (var c = 0; c < cols; c++) {
      els.push({ k: 'bay', style: 'hpe', x: r2(x0 + c * (bw + gx)), y: 5, w: r2(bw), h: 31 });
    }
    els.push({ k: 'frame', x: 403, y: 5, w: 35, h: 31 });
    els.push({ k: 'button', x: 408, y: 16, w: 7.5, h: 7.5, shape: 'ring', col: '#01a982' });
    els.push({ k: 'led', x: 420, y: 24, w: 2.6, h: 2.6, col: 'blue' });
    els.push({ k: 'led', x: 426, y: 24, w: 2.6, h: 2.6, col: 'green' });
    els.push({ k: 'usb', col: 'blue', x: 420, y: 9, w: 12, h: 5 });
    return { fw: fw, fh: fh, ear: 20, finish: 'charcoal', els: els };
  })();

  // --- Cisco UCS C220 M7 (1U) & C240 M7 (2U) (draw: 'net', np: 3 rear) ---
  function makeCiscoUcs(u, cols, rows, model) {
    var fw = 442.4, fh = u * MMU - 0.75, els = [];
    els.push({ k: 'bar', x: 3, y: r2(fh - 3.0), w: 436.4, h: 1.4, col: '#00a5c8', r: 0.3 });
    els.push({ k: 'frame', x: 4, y: 4, w: 32, h: r2(fh - 9) });
    els.push({ k: 'logo', brand: 'cisco', x: 8, y: r2(fh - 19), w: 24, h: 11 });
    els.push({ k: 'text', s: model, a: 'middle', x: 4, y: 6.5, w: 32, h: 2.8, col: '#cfd7e0', op: 0.85 });
    els.push({ k: 'button', x: 16, y: r2(fh * 0.34), w: 7.5, h: 7.5, shape: 'ring', col: '#00bceb' });
    var x0 = 40, x1 = fw - 8, gx = 2.0, gy = 2.4;
    var bw = (x1 - x0 - (cols - 1) * gx) / cols;
    var bh = (fh - 10 - (rows - 1) * gy) / rows;
    for (var r = 0; r < rows; r++) {
      for (var c = 0; c < cols; c++) {
        els.push({ k: 'bay', style: 'cisco', x: r2(x0 + c * (bw + gx)), y: r2(4.5 + r * (bh + gy)), w: r2(bw), h: r2(bh) });
      }
    }
    // 3 rear RJ45 ports (2x LAN + 1x CIMC MGMT)
    for (var p = 0; p < 3; p++) {
      els.push({ k: 'port', i: p, kind: 'rj', tab: 'up', rear: 1, x: r2(360 + p * 18), y: 12, w: 14.5, h: 13.2 });
    }
    return { fw: fw, fh: r2(fh), ear: 20, finish: 'slate', np: 3, els: els };
  }
  F['cs-ucsc-c220-m7s'] = makeCiscoUcs(1, 10, 1, 'C220 M7');
  F['cs-ucsc-c240-m7sx'] = makeCiscoUcs(2, 12, 2, 'C240 M7');

  // --- Built-in generic 1U & 2U Servers ---
  F['server1'] = makePowerEdge(1, 4, 1, 'SERVER 1U');
  F['server1'].els = F['server1'].els.filter(function (e) { return e.k !== 'logo'; });
  F['server2'] = makePowerEdge(2, 4, 2, 'SERVER 2U');
  F['server2'].els = F['server2'].els.filter(function (e) { return e.k !== 'logo'; });

  // --- APC Smart-UPS 2U (SMT1500, SMT3000, SMC1500, built-in ups2) & SRT 3U & Back-UPS Tower ---
  function makeApcRackUps(u, model, sub, hasNetPort) {
    var fw = 442.4, fh = u * MMU - 0.75, els = [];
    // Iconic APC Smart-UPS sculpted perforated side grilles
    els.push({ k: 'vent', x: 6, y: 6, w: 138, h: r2(fh - 12), pat: 'perf' });
    els.push({ k: 'vent', x: 298, y: 6, w: 138, h: r2(fh - 12), pat: 'perf' });
    // Center smooth sculpted control fascia
    els.push({ k: 'frame', x: 148, y: 4, w: 146, h: r2(fh - 8) });
    els.push({ k: 'bar', x: 148, y: r2(fh - 6), w: 146, h: 1.2, col: '#505862' });
    // Red APC wordmark + Smart-UPS subtitle
    els.push({ k: 'logo', brand: 'apc', x: 156, y: r2(fh - 21), w: 32, h: 11 });
    els.push({ k: 'text', s: model, a: 'start', x: 156, y: 10, w: 68, h: 3.4, col: '#aeb6bf', op: 0.85 });
    // Backlit APC blue-green LCD screen
    els.push({ k: 'screen', shape: 'ups', s: '230V', sub: sub || 'ONLINE 100%', x: 204, y: r2(fh * 0.25), w: 58, h: r2(fh * 0.56) });
    // Navigation & power buttons right of LCD
    els.push({ k: 'button', x: 270, y: r2(fh * 0.58), w: 8, h: 8, shape: 'ring', col: '#2ee579' });
    els.push({ k: 'button', x: 270, y: r2(fh * 0.34), w: 6, h: 5, shape: 'rect' });
    els.push({ k: 'button', x: 278, y: r2(fh * 0.34), w: 6, h: 5, shape: 'rect' });
    els.push({ k: 'led', x: 162, y: r2(fh * 0.44), w: 2.8, h: 2.8, col: 'green' });
    els.push({ k: 'led', x: 170, y: r2(fh * 0.44), w: 2.8, h: 2.8, col: 'amber', off: 1 });
    els.push({ k: 'led', x: 178, y: r2(fh * 0.44), w: 2.8, h: 2.8, col: 'red', off: 1 });
    var spec = { fw: fw, fh: r2(fh), ear: 20, finish: 'charcoal', els: els };
    if (hasNetPort) {
      spec.np = 1;
      els.push({ k: 'port', i: 0, kind: 'rj', tab: 'up', rear: 1, x: 380, y: 24, w: 14.5, h: 13.5 });
    }
    return spec;
  }
  F['gn-apc-smt1500rmi2uc'] = makeApcRackUps(2, 'Smart-UPS 1500', 'LOAD 24%', true);
  F['gn-apc-smc1500i-2uc'] = makeApcRackUps(2, 'Smart-UPS C 1500', 'ONLINE 100%', true);
  F['ext-apc-smt1500rmi2uc'] = makeApcRackUps(2, 'Smart-UPS 1500', 'LOAD 28%', false);
  F['ext-apc-smt3000rmi2uc'] = makeApcRackUps(2, 'Smart-UPS 3000', 'LOAD 35%', false);
  F['ups2'] = makeApcRackUps(2, 'Smart-UPS 2U', 'ONLINE 100%', false);

  // APC Smart-UPS SRT 3U External Battery Pack
  F['gn-apc-srt192rmbp'] = {
    fw: 442.4, fh: r2(3 * MMU - 0.75), ear: 20, finish: 'charcoal',
    els: [
      { k: 'vent', x: 8, y: 8, w: 426.4, h: 116, pat: 'perf' },
      { k: 'frame', x: 162, y: 36, w: 118, h: 60 },
      { k: 'logo', brand: 'apc', x: 196, y: 66, w: 50, h: 16 },
      { k: 'text', s: 'Smart-UPS SRT 192V', a: 'middle', x: 162, y: 46, w: 118, h: 4.5, col: '#b8c1cb', op: 0.88 }
    ]
  };

  // APC Back-UPS 950VA Tower (120 x 160 mm)
  F['gn-apc-bx950mi'] = {
    fw: 120, fh: 160, ear: 0, finish: 'charcoal',
    els: [
      { k: 'frame', x: 10, y: 8, w: 100, h: 144 },
      { k: 'vent', x: 14, y: 16, w: 20, h: 126, pat: 'slots', pitch: 3.4, bw: 1.4 },
      { k: 'vent', x: 86, y: 16, w: 20, h: 126, pat: 'slots', pitch: 3.4, bw: 1.4 },
      { k: 'button', x: 50, y: 108, w: 20, h: 20, shape: 'ring', col: '#2ee579' },
      { k: 'ledbar', x: 46, y: 98, w: 28, h: 2.4, col: '#2ee579' },
      { k: 'logo', brand: 'apc', x: 44, y: 24, w: 32, h: 12 },
      { k: 'text', s: 'Back-UPS 950', a: 'middle', x: 20, y: 13, w: 80, h: 3.6, col: '#9aa4af', op: 0.82 }
    ]
  };

  // --- UK FTTP Openreach & ISP ONTs ---
  function makeWallOnt(fw, fh, brandTxt) {
    return {
      fw: fw, fh: fh, ear: 0, finish: 'white', np: 1,
      els: [
        { k: 'frame', x: 5, y: 5, w: fw - 10, h: fh - 10, fill: { stops: ['#f6f7f8', '#e5e7ea'] }, stroke: '#b8bec6' },
        { k: 'text', s: brandTxt, a: 'middle', x: 6, y: fh - 18, w: fw - 12, h: 4.5, col: '#3a4552', op: 0.85 },
        // Status LED row: POWER, PON, LOS, LAN
        { k: 'led', x: fw * 0.22, y: fh * 0.54, w: 2.6, h: 2.6, col: 'green' },
        { k: 'led', x: fw * 0.39, y: fh * 0.54, w: 2.6, h: 2.6, col: 'green' },
        { k: 'led', x: fw * 0.56, y: fh * 0.54, w: 2.6, h: 2.6, col: 'red', off: 1 },
        { k: 'led', x: fw * 0.73, y: fh * 0.54, w: 2.6, h: 2.6, col: 'green' },
        { k: 'text', s: 'PWR   PON   LOS   LAN', a: 'middle', x: 6, y: fh * 0.44, w: fw - 12, h: 2.4, col: '#69727c', op: 0.8 },
        { k: 'vent', x: 14, y: 12, w: fw - 28, h: 14, pat: 'slots', pitch: 2.6, bw: 1.0 },
        { k: 'port', i: 0, kind: 'rj', tab: 'up', led: 2, x: r2(fw / 2 - 7.5), y: 24, w: 15, h: 13.5 }
      ]
    };
  }
  F['gn-huawei-hg8010h'] = makeWallOnt(82, 90, 'openreach');
  F['gn-nokia-g-010g-q'] = makeWallOnt(82, 89, 'openreach');

  function makeSlimOnt(fw, fh, labelTxt, finish) {
    var darkF = finish === 'black' || finish === 'charcoal';
    return {
      fw: fw, fh: fh, ear: 0, finish: finish, np: 1,
      els: [
        { k: 'text', s: labelTxt, a: 'start', x: 7, y: r2(fh * 0.56), w: 54, h: 3.4, col: darkF ? '#d6dde5' : '#39424d', op: 0.88 },
        { k: 'led', x: 8, y: 7.5, w: 2.2, h: 2.2, col: 'green' },
        { k: 'led', x: 14, y: 7.5, w: 2.2, h: 2.2, col: 'green' },
        { k: 'led', x: 20, y: 7.5, w: 2.2, h: 2.2, col: 'red', off: 1 },
        { k: 'led', x: 26, y: 7.5, w: 2.2, h: 2.2, col: 'green' },
        { k: 'lc', col: 'green', x: r2(fw - 36), y: r2((fh - 10) / 2), w: 11, h: 10 },
        { k: 'port', i: 0, kind: 'rj', tab: 'up', led: 2, x: r2(fw - 21), y: r2((fh - 13.2) / 2), w: 14.5, h: 13.2 }
      ]
    };
  }
  F['gn-nokia-xs-010x-q'] = makeSlimOnt(135, 30, 'NOKIA XGS-PON', 'white');
  F['gn-zyxel-pm5313-00'] = makeSlimOnt(124, 33, 'ZYXEL 2.5G ONT', 'white');
  F['gn-generic-ont'] = makeSlimOnt(120, 30, 'FIBRE ONT', 'white');

  F['ext-isp-ont'] = {
    fw: 145, fh: 32, ear: 0, finish: 'white', np: 2,
    els: [
      { k: 'text', s: 'XGS-PON 10G', a: 'start', x: 7, y: 18, w: 56, h: 3.4, col: '#353e48', op: 0.88 },
      { k: 'led', x: 8, y: 8, w: 2.2, h: 2.2, col: 'green' },
      { k: 'led', x: 14, y: 8, w: 2.2, h: 2.2, col: 'green' },
      { k: 'led', x: 20, y: 8, w: 2.2, h: 2.2, col: 'blue' },
      { k: 'frame', x: 95, y: 7.5, w: 43, h: 17.5 },
      { k: 'port', i: 0, kind: 'sfp', tab: 'down', x: 98, y: 11, w: 14.5, h: 10.5 },
      { k: 'port', i: 1, kind: 'rj', tab: 'up', led: 2, x: 119, y: 9.5, w: 15, h: 13.5 }
    ]
  };

  // --- Teltonika Industrial Cellular Routers (RUT241, RUTM50, RUTX50) ---
  function makeTeltonika(fw, fh, nPorts, model, nSma) {
    var els = [
      // Black ruggedized side end-caps
      { k: 'bar', x: 0.5, y: 0.5, w: 3.5, h: fh - 1, col: '#181b1f', r: 0.5 },
      { k: 'bar', x: fw - 4.0, y: 0.5, w: 3.5, h: fh - 1, col: '#181b1f', r: 0.5 },
      { k: 'logo', brand: 'teltonika', x: 7, y: r2(fh - 8.5), w: 34, h: 5.5 },
      { k: 'text', s: model, a: 'end', x: fw - 7, y: r2(fh - 7.5), w: 26, h: 3.0, col: '#cfd7e0', op: 0.85 }
    ];
    // Knurled brass SMA connectors on left
    var smaR = fh < 30 ? 5.2 : 6.4;
    for (var s = 0; s < nSma; s++) {
      var sx = 7 + (s % 2) * (smaR + 2.5);
      var sy = fh < 30 ? 4.5 : (s < 2 ? 18.5 : 7.5);
      els.push({ k: 'sma', x: r2(sx), y: r2(sy), w: smaR, h: smaR });
    }
    // Signal strength LED bar
    for (var l = 0; l < 4; l++) {
      els.push({ k: 'led', x: r2(7 + nSma * 2.4 + l * 3.0), y: 4.5, w: 1.7, h: 1.7, col: 'green' });
    }
    // WAN + LAN RJ45 ports
    var jw = fh < 30 ? 13.0 : 14.2, jh = fh < 30 ? 11.2 : 13.2;
    var px0 = fw - 7 - nPorts * (jw + 1.2);
    els.push({ k: 'frame', x: r2(px0 - 1.2), y: r2(fh * 0.44 - jh / 2 - 1), w: r2(nPorts * (jw + 1.2) + 1.4), h: r2(jh + 2) });
    for (var p = 0; p < nPorts; p++) {
      els.push({ k: 'port', i: p, kind: 'rj', tab: 'up', led: 2, x: r2(px0 + p * (jw + 1.2)), y: r2(fh * 0.44 - jh / 2), w: jw, h: jh });
    }
    return { fw: fw, fh: fh, ear: 0, finish: 'teltonika', np: nPorts, els: els };
  }
  F['gn-teltonika-rut241'] = makeTeltonika(83, 25, 2, 'RUT241', 2);
  F['gn-teltonika-rutm50'] = makeTeltonika(132, 44, 5, 'RUTM50 5G', 4);
  F['gn-teltonika-rutx50'] = makeTeltonika(132, 44, 5, 'RUTX50 5G', 4);

  // --- DrayTek Vigor Routers (2865, 2866, 2927, 2962) ---
  function makeDrayTek(it) {
    var rack = !it.shelf;
    var fw = rack ? 442.4 : it.shelf.w;
    var fh = rack ? 43.7 : it.shelf.h;
    var ports = flattenGroups(it);
    var els = [
      { k: 'bar', x: 1, y: r2(fh - 2.6), w: r2(fw - 2), h: 1.2, col: '#1f6feb', r: 0.3 },
      { k: 'logo', brand: 'draytek', x: 8, y: r2(fh - 14), w: 36, h: 7.5 },
      { k: 'text', s: it.name.replace(/^DrayTek\s+/i, ''), a: 'start', x: 8, y: 12, w: 60, h: 3.5, col: '#cfd7e0', op: 0.88 }
    ];
    for (var i = 0; i < 6; i++) {
      els.push({ k: 'led', x: r2(10 + i * 5.2), y: 5.5, w: 2.0, h: 2.0, col: i < 4 ? 'green' : 'amber' });
    }
    var laid = layoutPorts(ports, { x0: rack ? 130 : 72, x1: fw - 10, y0: 5, y1: fh - 6, fw: fw, fh: fh }, { prefer2Row: false, labelCol: '#b7c2cd' });
    els = els.concat(laid.els);
    if (rack) els.push({ k: 'vent', x: 96, y: 8, w: Math.max(20, laid.xStart - 108), h: 26, pat: 'slots', dir: 'v', pitch: 3.2, bw: 1.3 });
    return { fw: fw, fh: fh, ear: rack ? 20 : 0, finish: 'charcoal', np: ports.length, els: els };
  }
  ['gn-draytek-v2865', 'gn-draytek-v2866', 'gn-draytek-v2927', 'gn-draytek-v2962'].forEach(function (id) {
    var it = C.items.find(function (x) { return x.id === id; });
    if (it) F[id] = makeDrayTek(it);
  });

  // --- Fortinet FortiGate 100F & 60F ---
  function makeFortiGate(it) {
    var rack = !it.shelf;
    var fw = rack ? 442.4 : it.shelf.w;
    var fh = rack ? 43.7 : it.shelf.h;
    var ports = flattenGroups(it);
    var els = [
      // Signature Fortinet red bottom hairline accent
      { k: 'bar', x: 2, y: 1.6, w: r2(fw - 4), h: 1.2, col: '#da291c', r: 0.3 },
      { k: 'logo', brand: 'fortinet', x: 7, y: r2(fh - 14), w: 50, h: 8.5 },
      { k: 'text', s: it.sku || 'FortiGate', a: 'start', x: 8, y: 13.5, w: 46, h: 3.3, col: '#2c323a', op: 0.9 }
    ];
    for (var l = 0; l < 5; l++) els.push({ k: 'led', x: r2(9 + l * 4.5), y: 6.2, w: 2.0, h: 2.0, col: l === 2 ? 'amber' : 'green' });
    if (rack) {
      els.push({ k: 'console', x: 72, y: 14.5, w: 14, h: 13 });
      els.push({ k: 'usb', col: 'blue', x: 90, y: 18, w: 12, h: 5.5 });
    }
    var laid = layoutPorts(ports, { x0: rack ? 114 : 62, x1: fw - 8, y0: 5, y1: fh - 5, fw: fw, fh: fh }, { prefer2Row: rack, labelCol: '#384048' });
    els = els.concat(laid.els);
    return { fw: fw, fh: fh, ear: rack ? 20 : 0, finish: 'white', np: ports.length, els: els };
  }
  ['ext-fg-100f', 'ext-fg-60f'].forEach(function (id) {
    var it = C.items.find(function (x) { return x.id === id; });
    if (it) F[id] = makeFortiGate(it);
  });

  // --- Palo Alto PA-440 ---
  (function () {
    var it = C.items.find(function (x) { return x.id === 'ext-pa-440'; });
    if (!it) return;
    var fw = it.shelf.w, fh = it.shelf.h, ports = flattenGroups(it);
    var els = [
      { k: 'bar', x: 1, y: r2(fh - 2.6), w: r2(fw - 2), h: 1.5, col: '#fa582d', r: 0.3 },
      { k: 'logo', brand: 'paloalto', x: 6, y: 27, w: 46, h: 8 },
      { k: 'text', s: 'PA-440', a: 'start', x: 7, y: 18, w: 28, h: 3.3, col: '#d4dce4', op: 0.9 },
      { k: 'led', x: 8, y: 9, w: 2.0, h: 2.0, col: 'green' },
      { k: 'led', x: 13, y: 9, w: 2.0, h: 2.0, col: 'green' },
      { k: 'led', x: 18, y: 9, w: 2.0, h: 2.0, col: 'amber', off: 1 },
      { k: 'usb', x: 26, y: 8.5, w: 8.5, h: 3.4 }
    ];
    var laid = layoutPorts(ports, { x0: 48, x1: fw - 6, y0: 5, y1: fh - 6, fw: fw, fh: fh }, { prefer2Row: true, labelCol: '#b7c2cd' });
    els = els.concat(laid.els);
    F['ext-pa-440'] = { fw: fw, fh: fh, ear: 0, finish: 'charcoal', np: ports.length, els: els };
  })();

  // --- MikroTik RB5009 & CRS326 ---
  (function () {
    var rb = C.items.find(function (x) { return x.id === 'ext-mt-rb5009'; });
    if (rb) {
      var fw = 220, fh = 22, ports = flattenGroups(rb);
      var els = [
        { k: 'logo', brand: 'mikrotik', x: 6, y: 12.5, w: 30, h: 5.5 },
        { k: 'text', s: 'RB5009', a: 'start', x: 6, y: 4.5, w: 26, h: 3.0, col: '#aab4bf', op: 0.85 },
        { k: 'power', shape: 'dc', x: 38, y: 7.5, w: 7, h: 7 },
        { k: 'usb', col: 'blue', x: 48, y: 8.5, w: 10.5, h: 4.8 }
      ];
      var laid = layoutPorts(ports, { x0: 63, x1: fw - 6, y0: 3, y1: fh - 3, fw: fw, fh: fh }, { prefer2Row: false, showLabels: false });
      els = els.concat(laid.els);
      F['ext-mt-rb5009'] = { fw: fw, fh: fh, ear: 0, finish: 'charcoal', np: ports.length, els: els };
    }
    var crs = C.items.find(function (x) { return x.id === 'ext-mt-crs326'; });
    if (crs) {
      var fw2 = 442.4, fh2 = 43.7, ports2 = flattenGroups(crs);
      var els2 = [
        { k: 'logo', brand: 'mikrotik', x: 10, y: 24, w: 38, h: 7 },
        { k: 'text', s: 'CRS326-24G-2S+', a: 'start', x: 10, y: 13, w: 56, h: 3.2, col: '#4a525c', op: 0.88 },
        { k: 'led', x: 12, y: 6, w: 2.2, h: 2.2, col: 'blue' },
        { k: 'led', x: 18, y: 6, w: 2.2, h: 2.2, col: 'green' },
        { k: 'console', x: 74, y: 15, w: 14, h: 13 }
      ];
      var laid2 = layoutPorts(ports2, { x0: 102, x1: fw2 - 12, y0: 5, y1: fh2 - 5, fw: fw2, fh: fh2 }, { prefer2Row: true, labelCol: '#454d56' });
      els2 = els2.concat(laid2.els);
      F['ext-mt-crs326'] = { fw: fw2, fh: fh2, ear: 20, finish: 'white', np: ports2.length, els: els2 };
    }
  })();

  // --- Aruba Instant On 1930 24G & 48G ---
  ['ext-aruba-1930-24p', 'ext-aruba-1930-48p'].forEach(function (id) {
    var it = C.items.find(function (x) { return x.id === id; });
    if (!it) return;
    var fw = 442.4, fh = 43.7, ports = flattenGroups(it);
    var els = [
      { k: 'bar', x: 3, y: 39.2, w: 436.4, h: 1.5, col: '#ff8300', r: 0.3 },
      { k: 'logo', brand: 'aruba', x: 8, y: 22, w: 34, h: 8 },
      { k: 'text', s: id.includes('48') ? '1930 48G' : '1930 24G', a: 'start', x: 9, y: 12, w: 36, h: 3.1, col: '#454c54', op: 0.88 },
      { k: 'led', x: 10, y: 6, w: 2.0, h: 2.0, col: 'green' },
      { k: 'led', x: 16, y: 6, w: 2.0, h: 2.0, col: 'amber', off: 1 }
    ];
    var laid = layoutPorts(ports, { x0: 56, x1: fw - 10, y0: 5, y1: fh - 6, fw: fw, fh: fh }, { prefer2Row: ports.length > 30, labelCol: '#454d56' });
    els = els.concat(laid.els);
    F[id] = { fw: fw, fh: fh, ear: 20, finish: 'white', np: ports.length, els: els };
  });

  // --- Special 1U/2U/3U DeskPi / Delock / KVM / Fan / Fibre Enclosures ---
  // 1U Sliding LCD KVM Console
  F['ext-kvm-1u'] = {
    fw: 442.4, fh: 43.7, ear: 20, finish: 'charcoal',
    els: [
      { k: 'frame', x: 10, y: 5, w: 422.4, h: 33.7 },
      // Left & right release latches
      { k: 'button', x: 20, y: 15, w: 14, h: 14, shape: 'rect' },
      { k: 'button', x: 408, y: 15, w: 14, h: 14, shape: 'rect' },
      // Brushed recessed drawer pull handle across center
      { k: 'bay', handle: 1, x: 120, y: 7, w: 202, h: 30 },
      { k: 'text', s: 'LCD KVM 17"', a: 'start', x: 44, y: 19, w: 60, h: 4.0, col: '#cfd7e0', op: 0.88 },
      { k: 'led', x: 46, y: 11, w: 2.2, h: 2.2, col: 'green' },
      { k: 'led', x: 52, y: 11, w: 2.2, h: 2.2, col: 'blue' },
      { k: 'usb', col: 'blue', x: 374, y: 19, w: 12, h: 5.5 }
    ]
  };

  // DeskPi 10" 2U Lockable Drawer
  F['gn-deskpi-dp-0058'] = {
    fw: 236, fh: r2(2 * MMU - 0.75), ear: 0, finish: 'charcoal',
    els: [
      { k: 'bay', handle: 1, x: 10, y: 6, w: 216, h: 75 },
      // Chrome barrel keylock centered near top
      { k: 'button', x: 112, y: 64, w: 12, h: 12, shape: 'round' },
      { k: 'slot', x: 117.1, y: 67.5, w: 1.8, h: 5.0 }
    ]
  };

  // DeskPi 10" 3U 7-inch LCD Panel
  F['gn-deskpi-dp-0057'] = {
    fw: 236, fh: r2(3 * MMU - 0.75), ear: 0, finish: 'charcoal',
    els: [
      { k: 'frame', x: 18, y: 14, w: 200, h: 104 },
      { k: 'screen', shape: 'lcm', x: 24, y: 20, w: 188, h: 92 },
      { k: 'led', x: 210, y: 7, w: 2.2, h: 2.2, col: 'green' },
      { k: 'text', s: '7" LCD MONITOR', a: 'start', x: 20, y: 6, w: 60, h: 3.2, col: '#a8b2bd', op: 0.8 }
    ]
  };

  // DeskPi 10" 1U Raspberry Pi 5 + NVMe Mount
  F['gn-deskpi-dp-0039'] = {
    fw: 236, fh: 43.7, ear: 0, finish: 'charcoal',
    els: [
      { k: 'bar', x: 6, y: 38.5, w: 224, h: 1.2, col: '#c51a4a', r: 0.3 },
      { k: 'logo', brand: 'rpi', x: 12, y: 16, w: 11, h: 11 },
      { k: 'text', s: 'RPi 5 NVMe', a: 'start', x: 26, y: 19, w: 46, h: 3.6, col: '#d4dce4', op: 0.9 },
      { k: 'button', x: 16, y: 6, w: 6, h: 6, shape: 'ring', col: '#2ee579' },
      { k: 'frame', x: 82, y: 7, w: 86, h: 28 },
      { k: 'jack', x: 88, y: 14, w: 15, h: 13.5 },
      { k: 'usb', col: 'blue', x: 109, y: 22, w: 12.5, h: 5.2 },
      { k: 'usb', col: 'blue', x: 109, y: 14, w: 12.5, h: 5.2 },
      { k: 'usb', x: 126, y: 22, w: 12.5, h: 5.2 },
      { k: 'usb', x: 126, y: 14, w: 12.5, h: 5.2 },
      { k: 'slot', x: 145, y: 19, w: 16, h: 4.5 },
      { k: 'vent', x: 174, y: 8, w: 54, h: 26, pat: 'hex', pitch: 2.8 }
    ]
  };

  // Delock 10" 1U DIN Rail Mount Panel
  F['gn-delock-66897'] = {
    fw: 236, fh: 43.7, ear: 0, finish: 'charcoal',
    els: [
      { k: 'frame', x: 12, y: 7, w: 212, h: 29.7 },
      // Brushed galvanized top-hat 35mm DIN rail profile
      { k: 'bar', x: 18, y: 13, w: 200, h: 17.7, col: '#8c949e', r: 0.4 },
      { k: 'bar', x: 18, y: 17, w: 200, h: 9.7, col: '#b5bdc6' },
      { k: 'vent', x: 26, y: 19.5, w: 184, h: 4.6, pat: 'slots', dir: 'v', pitch: 12, bw: 5.5 }
    ]
  };

  // Cooling Fan Trays (19" 3-fan, 10" 4x40mm, 10" 2x80mm, Generic 10" 1U fan tray)
  function makeFanPanel(fw, fh, nFans, fanD, labelTxt) {
    var els = [];
    var margin = fw > 300 ? 34 : 16;
    var span = fw - margin * 2;
    var step = span / nFans;
    for (var i = 0; i < nFans; i++) {
      var cx = margin + (i + 0.5) * step;
      els.push({ k: 'fan', x: r2(cx - fanD / 2), y: r2((fh - fanD) / 2), w: fanD, h: fanD });
    }
    els.push({ k: 'led', x: 8, y: r2(fh / 2 - 1.3), w: 2.6, h: 2.6, col: 'green' });
    if (fw > 300) {
      els.push({ k: 'rocker', x: fw - 24, y: r2(fh / 2 - 9), w: 12, h: 18 });
      els.push({ k: 'text', s: labelTxt, a: 'start', x: 14, y: 4, w: 50, h: 3.0, col: '#9aa4af', op: 0.8 });
    }
    return { fw: fw, fh: r2(fh), ear: fw > 300 ? 20 : 0, finish: 'charcoal', els: els };
  }
  F['ext-fan-1u'] = makeFanPanel(442.4, 43.7, 3, 35, 'EXHAUST 3X');
  F['gn-deskpi-dr-0007'] = makeFanPanel(236, 43.7, 4, 34, '4x40MM');
  F['gn-deskpi-dr-0006'] = makeFanPanel(236, r2(2 * MMU - 0.75), 2, 72, '2x80MM');
  F['gn-generic-10in-fan-1u'] = makeFanPanel(236, 43.7, 2, 35, 'FAN 1U');

  // Fibre Optic Patch Panels (19" & 10")
  function makeFibrePanel(fw, fh, nCouplers, col, labelTxt) {
    var els = [
      { k: 'frame', x: fw > 300 ? 64 : 18, y: 9, w: fw > 300 ? fw - 78 : fw - 36, h: fh - 18 },
      { k: 'button', x: 6, y: r2(fh / 2 - 4), w: 7, h: 8, shape: 'rect' },
      { k: 'button', x: r2(fw - 13), y: r2(fh / 2 - 4), w: 7, h: 8, shape: 'rect' }
    ];
    if (fw > 300) {
      els.push({ k: 'text', s: labelTxt, a: 'start', x: 17, y: r2(fh / 2 - 1.8), w: 44, h: 3.4, col: '#c4cdd6', op: 0.88 });
    }
    var x0 = fw > 300 ? 72 : 23, x1 = fw > 300 ? fw - 22 : fw - 23;
    var avail = x1 - x0;
    var cw = Math.min(13.5, (avail / nCouplers) * 0.82);
    var gap = nCouplers > 1 ? (avail - nCouplers * cw) / (nCouplers - 1) : 0;
    for (var i = 0; i < nCouplers; i++) {
      els.push({ k: 'lc', col: col, x: r2(x0 + i * (cw + gap)), y: r2(fh / 2 - 5.2), w: r2(cw), h: 10.4 });
    }
    return { fw: fw, fh: r2(fh), ear: fw > 300 ? 20 : 0, finish: 'charcoal', els: els };
  }
  F['ext-fibre-1u-24'] = makeFibrePanel(442.4, 43.7, 24, 'aqua', '24x LC OM4');
  F['gn-fs-fhd-1ufce'] = makeFibrePanel(442.4, 43.7, 18, 'blue', 'FS FHD 1U');
  F['fibre'] = makeFibrePanel(442.4, 43.7, 12, 'aqua', 'FIBRE 12x');
  F['gn-delock-66801'] = makeFibrePanel(236, 43.7, 12, 'aqua', '12x LC');
  F['gn-delock-66765'] = makeFibrePanel(236, 43.7, 12, 'blue', '12x LC SM');
  F['gn-delock-66774'] = makeFibrePanel(236, 43.7, 12, 'aqua', '12x SC');

  // --- Built-in Meraki MS150-48LP-4G (draw: 'switch', 52 ports: 0..47 RJ45 + 48..51 SFP) ---
  F['ms150'] = (function () {
    // Drawn from the real front: three banks of 16 RJ45 (8 x 2, port 1 top, 2 below),
    // the 4 SFP uplinks in one row bottom right, Cisco Meraki logo above them.
    var fw = 442.4, fh = 43.7, els = [], pitch = 13.4, bank = 8 * pitch + 1.6, x0 = 23;
    for (var b = 0; b < 3; b++) {
      var bx = x0 + b * (bank + 4);
      els.push({ k: 'frame', x: r2(bx), y: 7.4, w: r2(bank), h: 28.4, kind: 'rj' });
      for (var c = 0; c < 8; c++) {
        var px = r2(bx + 0.8 + c * pitch), n = b * 16 + c * 2;
        els.push({ k: 'port', i: n, kind: 'rj', tab: 'up', x: px, y: 22, w: 12.7, h: 12.8, led: 2, poe: 1 });
        els.push({ k: 'port', i: n + 1, kind: 'rj', tab: 'down', x: px, y: 8.4, w: 12.7, h: 12.8, led: 2, poe: 1 });
      }
    }
    var sx = r2(x0 + 3 * bank + 2 * 4 + 6);
    els.push({ k: 'frame', x: sx, y: 7.4, w: 58.4, h: 12.2, kind: 'sfp' });
    for (var j = 0; j < 4; j++) els.push({ k: 'port', i: 48 + j, kind: 'sfp', tab: 'up', x: r2(sx + 0.8 + j * 14.2), y: 8.6, w: 13.4, h: 9.8 });
    els.push({ k: 'logo', brand: 'meraki', x: r2(sx + 14), y: 24, w: 30, h: 11 });
    els.push({ k: 'led', x: r2(sx + 52), y: 28, w: 2.4, h: 2.4, col: 'green' });
    return { fw: fw, fh: fh, ear: 20, finish: 'meraki', np: 52, els: els };
  })();

  // --- Built-in Meraki MX85 (draw: 'net', 16 ports matching T.mx85 groups exactly!) ---
  F['mx85'] = (function () {
    // Measured from a straight-on photo of the real front (mm from the left edge, y up from the bottom).
    // Port i keeps the T.mx85 group order so saved leads still match:
    // LAN rj 0-7 (ports 5-12, odd on top), LAN SFP 8-9 (13-14), USB 10, MGMT 11, WAN SFP 12-13 (1-2), WAN rj 14-15 (3-4).
    var fw = 442.4, fh = 43.7, ink = '#5d656e', els = [];
    function t(s, x, y, w, h, a) { els.push({ k: 'text', s: s, a: a || 'middle', x: x, y: y, w: w, h: h || 2.2, col: ink, op: 0.85 }); }
    function rj(i, x, y, tab, poe) { var e = { k: 'port', i: i, kind: 'rj', tab: tab, x: x, y: y, w: 12.6, h: 10.6, led: 2 }; if (poe) e.poe = 1; els.push(e); }
    function sfp(i, x, y, tab) { els.push({ k: 'port', i: i, kind: 'sfp', tab: tab, x: x, y: y, w: 13.6, h: 10.2 }); }
    // status LEDs with their labels above
    var ledL = ['PWR', 'HA', 'NET'];
    for (var l = 0; l < 3; l++) { els.push({ k: 'led', x: r2(36.6 + l * 7.4), y: 11.8, w: 1.6, h: 1.6, col: l ? 'white' : 'green' }); t(ledL[l], r2(34.4 + l * 7.4), 15.2, 6, 1.8); }
    // USB and MGMT, each with a link dot below
    els.push({ k: 'port', i: 10, kind: 'usb', tab: 'up', x: 144.6, y: 6.9, w: 12.8, h: 5.4, col: 'black' });
    t('USB', 144.6, 13.4, 12.8, 1.8);
    els.push({ k: 'frame', x: 164.4, y: 6.8, w: 18, h: 14.2, kind: 'rj' });
    rj(11, 165.1, 7.6, 'up'); t('MGMT', 164.4, 22, 18, 1.8);
    // WAN: SFP 1-2, GbE 3-4 (4 is PoE+)
    els.push({ k: 'frame', x: 186.6, y: 7.2, w: 15.4, h: 26.4, kind: 'sfp' });
    sfp(12, 187.5, 22, 'down'); sfp(13, 187.5, 8, 'up');
    els.push({ k: 'frame', x: 205.8, y: 7.2, w: 14.4, h: 26.4, kind: 'rj' });
    rj(14, 206.7, 21.8, 'up'); rj(15, 206.7, 8.7, 'down', 1);
    t('SFP', 186.6, 35, 15.4); t('GbE', 205.8, 35, 14.4); t('WAN', 186.6, 39, 33.6);
    // LAN: GbE 5-12, SFP 13-14
    els.push({ k: 'frame', x: 229.4, y: 7.2, w: 56.6, h: 26.4, kind: 'rj' });
    for (var c = 0; c < 4; c++) { var cx = r2(230.3 + c * 13.7); rj(c * 2, cx, 21.8, 'up'); rj(c * 2 + 1, cx, 8.7, 'down'); }
    els.push({ k: 'frame', x: 289.2, y: 7.2, w: 15.4, h: 26.4, kind: 'sfp' });
    sfp(8, 290.1, 22, 'down'); sfp(9, 290.1, 8, 'up');
    t('GbE', 229.4, 35, 56.6); t('SFP', 289.2, 35, 15.4); t('LAN', 229.4, 39, 75.2);
    // port numbers under the columns, as printed
    var nums = [[1, 190.5], [2, 198], [3, 210], [4, 217.5]];
    for (var n = 0; n < 8; n++) nums.push([5 + n, r2(233.2 + n * 6.85)]);
    nums.push([13, 293.2], [14, 300.6]);
    for (var k = 0; k < nums.length; k++) t(String(nums[k][0]), r2(nums[k][1] - 2.5), 1.6, 5, 1.8);
    els.push({ k: 'logo', brand: 'cisco', x: 402.7, y: 14.9, w: 19.8, h: 10 });
    return { fw: fw, fh: fh, ear: 20, finish: 'meraki', np: 16, lab: { x: 64, y: 16, w: 74, h: 12 }, els: els };
  })();

  // --- Built-in 10" Switch (sw10: 8 RJ45 + 2 SFP) ---
  F['sw10'] = (function () {
    var fw = 236, fh = 43.7, els = [
      { k: 'text', s: '10" SWITCH', a: 'start', x: 7, y: 24, w: 42, h: 3.3, col: '#cfd7e0', op: 0.88 },
      { k: 'led', x: 8, y: 14, w: 2.2, h: 2.2, col: 'green' },
      { k: 'led', x: 14, y: 14, w: 2.2, h: 2.2, col: 'blue' }
    ];
    var ports = flattenGroups({ groups: [{ n: '', c: 8, t: 'rj' }, { n: 'SFP', c: 2, t: 'sfp' }] });
    var laid = layoutPorts(ports, { x0: 50, x1: fw - 8, y0: 5, y1: fh - 5, fw: fw, fh: fh }, { prefer2Row: false, labelCol: '#9aa4af' });
    return { fw: fw, fh: fh, ear: 0, finish: 'charcoal', np: 10, els: els.concat(laid.els) };
  })();

  // =========================================================================
  // 2. BRAND-AUTHENTIC PROCEDURAL FACEPLATES FOR EVERY REMAINING CATALOG UNIT
  // =========================================================================

  function makeMerakiDevice(it) {
    var m0 = (it.mounts && it.mounts[0]) || null;
    var desktop = !!it.shelf && (!m0 || m0.how !== 'ears');
    var fw = desktop ? it.shelf.w : (m0 && m0.std === 10 ? 236 : 442.4);
    var u = m0 ? m0.h : 1;
    var fh = desktop ? it.shelf.h : r2(u * MMU - 0.75);
    var ports = flattenGroups(it);
    var isWhiteDesk = desktop && (it.cat === 'cellular' || it.cat === 'gateway' || /mx67|mx68|mx75|z4|mg/i.test(it.id));
    var finish = isWhiteDesk ? 'white' : 'meraki';
    var inkCol = '#47505a';
    var els = [];

    // Signature Meraki emerald green accent hairline at top of rack units
    if (!desktop) {
      els.push({ k: 'bar', x: 3, y: r2(fh - 2.6), w: r2(fw - 6), h: 1.0, col: '#78be20', r: 0.3 });
      els.push({ k: 'vent', x: 52, y: r2(fh - 5.2), w: r2(fw - 64), h: 1.3 });
    }
    var compact = fw < 280;
    var logoW = compact ? Math.min(26, fw * 0.16) : 30;
    var logoH = Math.min(12, fh * 0.36);
    els.push({ k: 'logo', brand: 'meraki', x: compact ? 6 : 8, y: r2(fh - logoH - (compact ? 4 : 7)), w: r2(logoW), h: r2(logoH) });
    if (fh >= 32) {
      els.push({ k: 'text', s: shortModel(it), a: 'start', x: compact ? 6 : 8, y: compact ? 7.5 : 11, w: compact ? 42 : 52, h: compact ? 2.6 : 2.9, col: inkCol, op: 0.85 });
    }
    // Iconic Meraki status LED + pinhole reset
    els.push({ k: 'led', x: compact ? 7 : 10, y: compact ? 3.5 : 5.5, w: 2.3, h: 2.3, col: 'green' });
    els.push({ k: 'button', x: compact ? 13 : 16, y: compact ? 3.7 : 5.7, w: 1.8, h: 1.8, shape: 'pin' });

    // Cellular antenna SMA studs on MG/MX-C/Z4C models
    if (it.cat === 'cellular' || /c-hw|cw-hw|z4c/i.test(it.id)) {
      els.push({ k: 'sma', x: r2(fw - 11), y: r2(fh - 9), w: 5.5, h: 5.5 });
      els.push({ k: 'sma', x: r2(fw - 19), y: r2(fh - 9), w: 5.5, h: 5.5 });
    }

    var x0 = compact ? Math.min(fw * 0.28, 52) : (ports.length > 36 ? 48 : 56);
    var laid = layoutPorts(ports, { x0: x0, x1: fw - (compact ? 6 : 8), y0: compact ? 3.2 : 4.5, y1: fh - (compact ? 4.2 : 6.2), fw: fw, fh: fh }, {
      prefer2Row: ports.length >= 20, showLabels: fh >= 34 && ports.length <= 28, labelCol: inkCol
    });
    els = els.concat(laid.els);
    return { fw: fw, fh: fh, ear: desktop ? 0 : 20, finish: finish, np: ports.length, els: els };
  }

  function makeCiscoDevice(it) {
    var m0 = (it.mounts && it.mounts[0]) || null;
    var desktop = !!it.shelf && (!m0 || m0.how !== 'ears');
    var fw = desktop ? it.shelf.w : (m0 && m0.std === 10 ? 236 : 442.4);
    var u = m0 ? m0.h : 1;
    var fh = desktop ? it.shelf.h : r2(u * MMU - 0.75);
    var ports = flattenGroups(it);
    var isFw = it.cat === 'firewall';
    var isRouter = it.cat === 'router';
    var isWlc = it.cat === 'wireless-controller';
    var finish = isFw ? 'charcoal' : 'slate';
    var accent = isFw ? '#00a5c8' : isWlc ? '#22c55e' : '#00bceb';
    var compact = fw < 300;
    var els = [];

    // Signature Cisco cyan/teal brand stripe along top or left edge
    els.push({ k: 'bar', x: 2, y: r2(fh - 2.6), w: r2(fw - 4), h: 1.4, col: accent, r: 0.3 });
    if (!compact) els.push({ k: 'bar', x: 2, y: 3, w: 1.6, h: r2(fh - 6), col: accent, r: 0.3 });

    var logoW = compact ? 22 : 28, logoH = Math.min(11.5, fh * 0.36);
    els.push({ k: 'logo', brand: 'cisco', x: compact ? 6 : 8, y: r2(fh - logoH - (compact ? 4.2 : 6.2)), w: logoW, h: r2(logoH) });
    if (fh >= 32) {
      els.push({ k: 'text', s: shortModel(it), a: 'start', x: compact ? 6 : 8, y: compact ? 7.5 : 10.5, w: compact ? 44 : 58, h: 2.7, col: '#cdd6e0', op: 0.86 });
    }
    // Cisco Mode button + SYST/STAT/POE LED cluster
    els.push({ k: 'button', x: compact ? 7 : 9, y: compact ? 3.2 : 4.8, w: 3.4, h: 3.4, shape: 'round' });
    for (var l = 0; l < 4; l++) {
      els.push({ k: 'led', x: r2((compact ? 13 : 16) + l * 3.8), y: compact ? 4.0 : 5.6, w: 1.8, h: 1.8, col: l < 3 ? 'green' : 'amber', off: l === 3 ? 1 : 0 });
    }

    // Console + USB on non-compact switches/routers/firewalls when not already in catalog groups
    var hasCon = ports.some(function (p) { return p.con; });
    var extraLeft = 0;
    if (!compact && ports.length <= 36) {
      if (!hasCon) { els.push({ k: 'console', x: 56, y: r2(fh / 2 - 6.2), w: 13.5, h: 12.4 }); extraLeft = 18; }
      els.push({ k: 'usb', col: 'blue', x: r2(56 + extraLeft), y: r2(fh / 2 - 2.6), w: 11.5, h: 5.2 });
      extraLeft += 16;
    }

    var x0 = compact ? Math.min(fw * 0.25, 50) : (ports.length > 36 ? 46 : 58 + extraLeft);
    var laid = layoutPorts(ports, { x0: x0, x1: fw - (compact ? 6 : 8), y0: compact ? 3.2 : 4.5, y1: fh - (compact ? 4.4 : 6.2), fw: fw, fh: fh }, {
      prefer2Row: ports.length >= 20, showLabels: fh >= 34 && ports.length <= 28, labelCol: '#b7c2cd'
    });
    els = els.concat(laid.els);

    // Honeycomb ventilation grille or NIM module bay outline in clear space on firewalls, routers & WLCs
    var freeSpan = laid.xStart - (x0 + 6);
    if (!compact && freeSpan > 36) {
      if (isRouter) {
        // NIM modular expansion slot outline with captive thumbscrews
        var mw = Math.min(freeSpan - 8, 120);
        els.push({ k: 'frame', x: r2(x0 + 4), y: 7, w: r2(mw), h: r2(fh - 14) });
        els.push({ k: 'vent', x: r2(x0 + 12), y: 11, w: r2(mw - 24), h: r2(fh - 22), pat: 'hex', pitch: 2.8 });
        els.push({ k: 'button', x: r2(x0 + 6.5), y: r2(fh / 2 - 2), w: 4, h: 4, shape: 'round' });
        els.push({ k: 'button', x: r2(x0 + mw - 2.5), y: r2(fh / 2 - 2), w: 4, h: 4, shape: 'round' });
      } else if (isFw || isWlc) {
        els.push({ k: 'vent', x: r2(x0 + 4), y: 7, w: r2(freeSpan - 8), h: r2(fh - 14), pat: 'hex', pitch: 2.8 });
      }
    }

    return { fw: fw, fh: fh, ear: desktop ? 0 : 20, finish: finish, np: ports.length, els: els };
  }

  function makeGenericNet(it) {
    var m0 = (it.mounts && it.mounts[0]) || null;
    var desktop = !!it.shelf && (!m0 || m0.how !== 'ears');
    var fw = desktop ? it.shelf.w : (m0 && m0.std === 10 ? 236 : 442.4);
    var u = m0 ? m0.h : 1;
    var fh = desktop ? it.shelf.h : r2(u * MMU - 0.75);
    var ports = flattenGroups(it);
    var compact = fw < 280;
    var els = [
      { k: 'text', s: shortModel(it), a: 'start', x: 7, y: r2(fh - 10), w: 48, h: 3.0, col: '#cfd7e0', op: 0.85 },
      { k: 'led', x: 8, y: 6, w: 2.1, h: 2.1, col: 'green' },
      { k: 'led', x: 14, y: 6, w: 2.1, h: 2.1, col: 'blue' }
    ];
    var laid = layoutPorts(ports, { x0: compact ? 38 : 64, x1: fw - 6, y0: 4, y1: fh - 5, fw: fw, fh: fh }, { prefer2Row: ports.length >= 16, showLabels: fh >= 34 });
    return { fw: fw, fh: fh, ear: desktop ? 0 : (fw > 300 ? 20 : 0), finish: 'charcoal', np: ports.length, els: els.concat(laid.els) };
  }

  function makeBrush(fw, fh, finish) {
    var padX = fw > 300 ? 22 : 16;
    var by = fh < 30 ? 3.2 : Math.min(10, fh * 0.22);
    return {
      fw: fw, fh: r2(fh), ear: fw > 300 ? 20 : 0, finish: finish || 'charcoal',
      lab: { x: 4, y: r2(fh / 2 - 4), w: padX - 6, h: 8 },
      els: [{ k: 'brush', x: padX, y: r2(by), w: r2(fw - padX * 2), h: r2(fh - by * 2) }]
    };
  }

  function makeBlankOrVent(fw, fh, vented) {
    var els = [];
    if (vented) {
      els.push({ k: 'vent', x: fw > 300 ? 14 : 10, y: 6.5, w: r2(fw - (fw > 300 ? 28 : 20)), h: r2(fh - 13), pat: 'hex', pitch: 2.8 });
    } else {
      // Subtle machined perimeter chamfer on blanking plate
      els.push({ k: 'frame', x: 6, y: 4.5, w: r2(fw - 12), h: r2(fh - 9), fill: { stops: ['#25292f', '#1a1d22'] }, stroke: '#383e46' });
    }
    return { fw: fw, fh: r2(fh), ear: fw > 300 ? 20 : 0, finish: 'charcoal', lab: vented ? undefined : { x: 12, y: r2(fh / 2 - 4.5), w: r2(fw - 24), h: 9 }, els: els };
  }

  function makeCableMgr(fw, fh, isHook, nHooks) {
    var els = [];
    if (isHook) {
      var n = nHooks || (fw > 300 ? 5 : 3);
      var pad = fw > 300 ? 18 : 12;
      var step = (fw - pad * 2) / n;
      var rw = Math.min(34, step * 0.56);
      var rh = Math.min(fh - 6, 36);
      // Horizontal brushed steel backing bar with cable pass-through slots between D-rings
      els.push({ k: 'bar', x: 4, y: r2(fh * 0.34), w: r2(fw - 8), h: r2(fh * 0.32), col: '#2c3138', r: 0.6 });
      for (var i = 0; i < n; i++) {
        var cx = pad + (i + 0.5) * step;
        els.push({ k: 'dring', x: r2(cx - rw / 2), y: r2((fh - rh) / 2), w: r2(rw), h: r2(rh) });
      }
    } else {
      els.push({ k: 'finger', x: fw > 300 ? 12 : 8, y: 4.5, w: r2(fw - (fw > 300 ? 24 : 16)), h: r2(fh - 9) });
    }
    return { fw: fw, fh: r2(fh), ear: fw > 300 ? 20 : 0, finish: 'charcoal', els: els };
  }

  // Built-in passive rack accessories
  F['brush'] = makeBrush(442.4, 43.7, 'charcoal');
  F['vent'] = makeBlankOrVent(442.4, 43.7, true);
  F['blank1'] = makeBlankOrVent(442.4, 43.7, false);
  F['blank2'] = makeBlankOrVent(442.4, 2 * MMU - 0.75, false);
  F['blank10'] = makeBlankOrVent(236, 43.7, false);
  F['cablemgr'] = makeCableMgr(442.4, 43.7, false);
  F['cablemgr2'] = makeCableMgr(442.4, 2 * MMU - 0.75, false);
  F['mgr10'] = makeCableMgr(236, 43.7, false);
  F['hook1'] = makeCableMgr(442.4, 43.7, true, 5);
  F['hook2'] = makeCableMgr(442.4, 2 * MMU - 0.75, true, 5);
  F['hook10'] = makeCableMgr(236, 43.7, true, 3);

  // Fill every remaining catalog item that doesn't already have a bespoke/UniFi face
  // (patch panels & PDUs get auto-generated by RACK_FACE.make; shelves remain open so kit sits on them)
  for (var idx = 0; idx < C.items.length; idx++) {
    var it = C.items[idx];
    if (!it || !it.id || F[it.id]) continue;
    if (it.draw === 'patch' || it.draw === 'pdu' || it.draw === 'shelf') continue;

    var m0 = (it.mounts && it.mounts[0]) || null;
    var is10 = m0 && m0.std === 10 && (!it.mounts || it.mounts.every(function (m) { return m.std === 10; }));
    var fw = is10 ? 236 : 442.4;
    var fh = (m0 ? m0.h : 1) * MMU - 0.75;

    if (it.draw === 'net') {
      if (it.b === 'meraki') F[it.id] = makeMerakiDevice(it);
      else if (it.b === 'cisco') F[it.id] = makeCiscoDevice(it);
      else F[it.id] = makeGenericNet(it);
    } else if (it.draw === 'brush') {
      F[it.id] = makeBrush(fw, fh, /silver|white/i.test(it.name || '') ? 'silver' : 'charcoal');
    } else if (it.draw === 'vent') {
      F[it.id] = makeBlankOrVent(fw, fh, true);
    } else if (it.draw === 'blank') {
      F[it.id] = makeBlankOrVent(fw, fh, false);
    } else if (it.draw === 'mgr') {
      F[it.id] = makeCableMgr(fw, fh, /ring|bracket/i.test(it.name || ''), is10 ? 3 : 5);
    } else if (it.draw === 'hook') {
      F[it.id] = makeCableMgr(fw, fh, true, +it.hooks || (is10 ? 3 : 5));
    } else if (it.draw === 'fibre') {
      F[it.id] = makeFibrePanel(fw, fh, is10 ? 12 : 24, 'aqua', shortModel(it));
    } else if (it.draw === 'ups') {
      F[it.id] = makeApcRackUps(m0 ? m0.h : 2, shortModel(it), 'ONLINE', false);
    } else if (it.draw === 'server') {
      F[it.id] = makePowerEdge(m0 ? m0.h : 1, 4, m0 ? m0.h : 1, shortModel(it));
    }
  }

  // ---- Photorealistic redraw & chassis-shape upgrade for ALL Ubiquiti UniFi devices ----
  (function enhanceUnifiFaces() {
    var byId = {};
    for (var ci = 0; ci < C.items.length; ci++) {
      if (C.items[ci] && C.items[ci].id) byId[C.items[ci].id] = C.items[ci];
    }

    function hits(a, b, pad) {
      pad = pad || 0.8;
      return a.x < b.x + b.w + pad && b.x < a.x + a.w + pad && a.y < b.y + b.h + pad && b.y < a.y + a.h + pad;
    }

    function isClear(spec, box, pad) {
      if (box.x < 1.5 || box.y < 1.5 || box.x + box.w > spec.fw - 1.5 || box.y + box.h > spec.fh - 1.5) return false;
      for (var i = 0; i < spec.els.length; i++) {
        var e = spec.els[i];
        if (e.rear) continue;
        if (e.k === 'vent' && !e.pat && e.h < 2.6) continue;
        if (hits(box, e, pad)) return false;
      }
      return true;
    }

    function screenLabel(id, name) {
      if (/udm-pro-max/.test(id)) return 'UDM MAX';
      if (/udm-pro/.test(id)) return 'UDM PRO';
      if (/udm-se/.test(id)) return 'UDM SE';
      if (/udm-beast/.test(id)) return 'BEAST';
      if (/^ui-efg/.test(id)) return 'EFG';
      if (/^ui-ef-core/.test(id)) return 'EF CORE';
      if (/uxg-enterprise/.test(id)) return 'UXG ENT';
      if (/uxg-pro/.test(id)) return 'UXG PRO';
      if (/unas-pro-8/.test(id)) return 'UNAS 8';
      if (/unas-pro-4/.test(id)) return 'UNAS 4';
      if (/unas-pro/.test(id)) return 'UNAS PRO';
      if (/unas-2/.test(id)) return 'UNAS 2';
      if (/unas-4/.test(id)) return 'UNAS 4';
      if (/unvr-pro|unvr-g2-pro/.test(id)) return 'UNVR PRO';
      if (/unvr/.test(id)) return 'UNVR';
      if (/usp-pdu/.test(id)) return 'PDU PRO';
      if (/usp-rps/.test(id)) return 'USP RPS';
      if (/ups-2u-pro/.test(id)) return 'UPS PRO';
      if (/pro-xg/.test(id)) return 'PRO XG';
      if (/pro-hd/.test(id)) return 'PRO HD';
      if (/pro-max/.test(id)) return 'PRO MAX';
      if (/enterprise|ecs-|eav-/.test(id)) return 'ENT';
      if (/aggregation/.test(id)) return 'AGG';
      if (/mission-critical/.test(id)) return 'USW MC';
      if (/usw-wan/.test(id)) return 'WAN SW';
      if (/usw-pro/.test(id)) return 'USW PRO';
      if (/usw/.test(id)) return 'USW';
      return String(name || 'UniFi').replace(/^UniFi\s+/i, '').slice(0, 8).toUpperCase();
    }

    function shortUiName(id, name) {
      var s = String(name || id).replace(/^UniFi\s+/i, '').replace(/Network Video Recorder/i, 'UNVR').replace(/Cloud Gateway/i, 'UCG').replace(/Dream Machine/i, 'UDM').replace(/Dream Router/i, 'UDR').replace(/Enterprise Campus/i, 'ECS').replace(/Enterprise Audio\/Video/i, 'EAV').replace(/Special Edition/i, 'SE');
      if (s.length > 20) s = s.slice(0, 19) + '…';
      return s;
    }

    // 1. Cylindrical Round UniFi Dream Router Towers (UDR7, UDR, UDR 5G Max)
    var cylSpecs = {
      'ui-udr7': {
        screen: { k: 'screen', x: 45, y: 151, w: 20, h: 20, shape: 'round', s: 'UDR7', sub: 'WiFi 7' },
        channel: { k: 'frame', x: 43, y: 10, w: 24, h: 133, fill: { stops: ['#e2e7ed', '#d4dbe3'] }, stroke: '#aeb6c0' },
        logo: { k: 'logo', x: 51.2, y: 26.5, w: 7.6, h: 9.2 },
        badge: { k: 'text', x: 30, y: 145, w: 50, h: 3.3, s: 'DREAM ROUTER 7', a: 'middle', col: '#5a636e', op: 0.85 }
      },
      'ui-udr': {
        screen: { k: 'screen', x: 46, y: 158, w: 18, h: 18, shape: 'round', s: 'UDR', sub: 'WiFi 6' },
        channel: { k: 'frame', x: 43, y: 10, w: 24, h: 145, fill: { stops: ['#e2e7ed', '#d4dbe3'] }, stroke: '#aeb6c0' },
        logo: { k: 'logo', x: 51.2, y: 25, w: 7.6, h: 9.2 },
        badge: { k: 'text', x: 30, y: 141.5, w: 50, h: 3.2, s: 'DREAM ROUTER', a: 'middle', col: '#5a636e', op: 0.85 }
      },
      'ui-udr-5g-max': {
        screen: { k: 'screen', x: 43, y: 198, w: 24, h: 24, shape: 'round', s: '5G MAX', sub: 'UDR' },
        channel: { k: 'frame', x: 40, y: 26, w: 30, h: 160, fill: { stops: ['#e2e7ed', '#d4dbe3'] }, stroke: '#aeb6c0' },
        logo: { k: 'logo', x: 51.2, y: 12, w: 7.6, h: 9.2 },
        badge: { k: 'text', x: 30, y: 189.5, w: 50, h: 3.5, s: 'UDR 5G MAX', a: 'middle', col: '#5a636e', op: 0.85 }
      }
    };

    Object.keys(cylSpecs).forEach(function (id) {
      var sp = F[id], cfg = cylSpecs[id];
      if (!sp) return;
      sp.shape = 'cylinder';
      // Filter out any flat bottom edge ledbar that would extend beyond the curved cylinder base
      var baseEls = sp.els.filter(function (e) { return !(e.k === 'ledbar' && e.y <= 1 && e.w >= sp.fw - 2); });
      sp.els = [cfg.channel].concat(baseEls, [cfg.screen, cfg.logo, cfg.badge]);
      // Keep label cleanly in the open left/right cylinder flank
      sp.lab = { x: 8, y: r2(sp.fh * 0.48), w: 31, h: 8.5 };
    });

    // 2. Desktop UniFi NAS Towers (UNAS 2 & UNAS 4): sculpted rounded white towers with vertical bays + glossy LCM strip
    if (F['ui-unas-2']) {
      var u2 = F['ui-unas-2'];
      u2.shape = 'rounded'; u2.r = 9;
      var u2Rear = u2.els.filter(function (e) { return e.rear; });
      u2.els = [
        { k: 'frame', x: 46, y: 152, w: 43, h: 52, fill: { stops: ['#171c22', '#0b0e12'] }, stroke: '#9aa3ad' },
        { k: 'screen', x: 56.5, y: 160, w: 22, h: 36, shape: 'lcm', s: 'UNAS 2' },
        { k: 'ledbar', x: 52, y: 145, w: 31, h: 2.2 },
        { k: 'bay', x: 12, y: 16, w: 53, h: 122, style: 'unifi-vert' },
        { k: 'bay', x: 70, y: 16, w: 53, h: 122, style: 'unifi-vert' },
        { k: 'logo', x: 63.5, y: 4.5, w: 8, h: 8.5 },
        { k: 'text', x: 67.5, y: 207, w: 60, h: 4.4, s: 'UNAS 2', a: 'middle', col: '#5a636e', op: 0.85 }
      ].concat(u2Rear);
      u2.lab = { x: 14, y: 142, w: 32, h: 8 };
    }
    if (F['ui-unas-4']) {
      var u4 = F['ui-unas-4'];
      u4.shape = 'rounded'; u4.r = 9;
      var u4Rear = u4.els.filter(function (e) { return e.rear; });
      var u4Bays = [];
      for (var bi = 0; bi < 4; bi++) {
        u4Bays.push({ k: 'bay', x: r2(12 + bi * 56.5), y: 16, w: 52.5, h: 122, style: 'unifi-vert' });
      }
      u4.els = [
        { k: 'frame', x: 96, y: 152, w: 54, h: 52, fill: { stops: ['#171c22', '#0b0e12'] }, stroke: '#9aa3ad' },
        { k: 'screen', x: 111, y: 160, w: 24, h: 36, shape: 'lcm', s: 'UNAS 4' },
        { k: 'ledbar', x: 102, y: 145, w: 42, h: 2.2 }
      ].concat(u4Bays, [
        { k: 'logo', x: 119, y: 4.5, w: 8, h: 8.5 },
        { k: 'text', x: 123, y: 207, w: 80, h: 4.6, s: 'UNAS 4', a: 'middle', col: '#5a636e', op: 0.85 }
      ], u4Rear);
      u4.lab = { x: 14, y: 142, w: 72, h: 8 };
    }

    // 3. UniFi UPS Tower: rounded white tower with backlit display, glowing power ring, and lower louvers
    if (F['ui-ups-tower']) {
      var ut = F['ui-ups-tower'];
      ut.shape = 'rounded'; ut.r = 9;
      var utKeep = ut.els.filter(function (e) { return e.rear || e.k === 'button' || e.k === 'led'; });
      ut.els = [
        { k: 'vent', x: 14, y: 16, w: 71, h: 102, pat: 'slots', pitch: 4.5, bw: 1.6 },
        { k: 'screen', x: 20, y: 138, w: 59, h: 44, shape: 'ups', s: '230V', sub: 'UNIFI UPS' },
        { k: 'ledbar', x: 22, y: 268, w: 55, h: 2.4 },
        { k: 'logo', x: 45.5, y: 254, w: 8, h: 9.2 }
      ].concat(utKeep);
      ut.lab = { x: 14, y: 122, w: 71, h: 8 };
    }

    // 4. Sculpted Desktop White UniFi Gateways with signature LCM status displays & glowing blue accents
    var gwScreens = {
      'ui-ux7': { r: 8, scr: { k: 'screen', x: 84, y: 11.5, w: 23, h: 19, shape: 'lcm', s: 'UX7' }, led: { k: 'ledbar', x: 18, y: 38.4, w: 81, h: 1.8 }, logo: { k: 'logo', x: 4.5, y: 17.5, w: 6, h: 7.2 } },
      'ui-ux': { r: 6.5, scr: { k: 'screen', x: 76.5, y: 6.8, w: 16.5, h: 16.4, shape: 'lcm', s: 'UX' }, led: { k: 'ledbar', x: 16, y: 26.8, w: 66, h: 1.5 } },
      'ui-ucg-fiber': { r: 6, scr: { k: 'screen', x: 180, y: 6.2, w: 25, h: 17.6, shape: 'lcm', s: 'FIBER' }, led: { k: 'ledbar', x: 48, y: 26.8, w: 116, h: 1.5 }, logo: { k: 'logo', x: 32, y: 11, w: 6.8, h: 8 } },
      'ui-ucg-max': { r: 6, scr: { k: 'screen', x: 122, y: 6.8, w: 15.5, h: 16.4, shape: 'lcm', s: 'MAX' }, led: { k: 'ledbar', x: 30, y: 26.8, w: 82, h: 1.5 } },
      'ui-ucg-ultra': { r: 6, scr: { k: 'screen', x: 122, y: 6.8, w: 15.5, h: 16.4, shape: 'lcm', s: 'ULTRA' }, led: { k: 'ledbar', x: 30, y: 26.8, w: 82, h: 1.5 } },
      'ui-uxg-fiber': { r: 6, led: { k: 'ledbar', x: 48, y: 26.8, w: 116, h: 1.5 }, logo: { k: 'logo', x: 32, y: 11, w: 6.8, h: 8 } },
      'ui-uxg-max': { r: 6, led: { k: 'ledbar', x: 30, y: 26.8, w: 82, h: 1.5 } },
      'ui-uxg-lite': { r: 6, led: { k: 'ledbar', x: 16, y: 26.8, w: 66, h: 1.5 } },
      'ui-uck-g2-plus': { r: 5, scr: { k: 'screen', x: 87, y: 5.5, w: 32, h: 16, shape: 'lcm', s: 'CK+ G2' }, led: { k: 'ledbar', x: 122, y: 11.5, w: 4.8, h: 4 } },
      'ui-uck-g2-ssd': { r: 5, scr: { k: 'screen', x: 87, y: 5.5, w: 32, h: 16, shape: 'lcm', s: 'CK+ SSD' }, led: { k: 'ledbar', x: 122, y: 11.5, w: 4.8, h: 4 } },
      'ui-ai-key': { r: 5, led: { k: 'ledbar', x: 96, y: 14.5, w: 28, h: 2.2 }, logo: { k: 'logo', x: 14, y: 12.5, w: 7.2, h: 8.6 } }
    };

    Object.keys(gwScreens).forEach(function (id) {
      var sp = F[id], g = gwScreens[id];
      if (!sp) return;
      sp.shape = 'rounded';
      sp.r = g.r;
      if (g.led) sp.els.push(g.led);
      if (g.scr) sp.els.push(g.scr);
      if (g.logo && isClear(sp, g.logo, 0.5)) sp.els.push(g.logo);
    });

    // 5. Walk EVERY UniFi face in window.RACK_FACES for cohesive photorealistic polish
    Object.keys(F).forEach(function (id) {
      if (id.indexOf('ui-') !== 0) return;
      var sp = F[id];
      if (!sp || !Array.isArray(sp.els)) return;
      var it = byId[id] || {};

      // Desktop polycarbonate / compact UniFi housings get sculpted rounded corners + blue status bar
      if (sp.ear === 0 && !sp.shape) {
        sp.shape = 'rounded';
        sp.r = sp.fh >= 40 ? 5.5 : 4.2;
        if (sp.finish === 'white' && sp.fw >= 90 && sp.fh >= 20) {
          var lb = { k: 'ledbar', x: r2(sp.fw * 0.25), y: r2(sp.fh - 2.6), w: r2(Math.min(48, sp.fw * 0.50)), h: 1.35 };
          if (isClear(sp, lb, 0.2)) sp.els.push(lb);
        }
      }

      // Upgrade silver UniFi hot-swap drive bays (UNVR, UNAS Pro, ENAS, ENVR) to machined silver UniFi trays
      if (sp.finish === 'silver') {
        for (var i = 0; i < sp.els.length; i++) {
          var e = sp.els[i];
          if (e.k === 'bay' && !e.door && !e.style && !e.handle) {
            e.style = 'unifi';
          }
          if (e.k === 'screen' && !e.s && (e.shape === 'touch' || e.shape === 'lcm')) {
            e.s = screenLabel(id, it.name);
          }
        }
      }

      // Add a crisp laser-etched Ubiquiti U emblem in guaranteed collision-free whitespace if none exists yet
      var hasLogo = sp.els.some(function (e) { return e.k === 'logo'; });
      if (!hasLogo && sp.fh >= 26) {
        var lw = sp.fh >= 80 ? 8.5 : 6.4, lh = lw * 1.15;
        var candidates = [
          { x: r2(sp.fw - lw - 5.5), y: r2(sp.fh / 2 - lh / 2), w: lw, h: lh },
          { x: 7.5, y: r2(sp.fh / 2 - lh / 2), w: lw, h: lh },
          { x: r2(sp.fw - lw - 6), y: r2(sp.fh - lh - 4), w: lw, h: lh },
          { x: 34, y: r2(sp.fh / 2 - lh / 2), w: lw, h: lh }
        ];
        for (var ci2 = 0; ci2 < candidates.length; ci2++) {
          var cand = candidates[ci2];
          if (isClear(sp, cand, 1.2)) {
            sp.els.push({ k: 'logo', x: cand.x, y: cand.y, w: cand.w, h: cand.h });
            break;
          }
        }
      }

      // Add crisp subtle model silkscreen on spacious rackmount faces (e.g. UDM Pro, EFG, UXG Pro, USW Aggregation, etc.)
      var hasText = sp.els.some(function (e) { return e.k === 'text'; });
      if (!hasText && sp.ear > 0 && sp.fh >= 40 && sp.lab && sp.lab.w >= 72) {
        var mod = shortUiName(id, it.name);
        var th = 4.2, tw = Math.min(sp.lab.w - 6, mod.length * 2.5);
        var tb = { x: r2(sp.lab.x + 2), y: 4.5, w: r2(tw), h: th };
        if (isClear(sp, tb, 1.0)) {
          sp.els.push({ k: 'text', x: tb.x, y: tb.y, w: tb.w, h: tb.h, s: mod, a: 'start', col: sp.finish === 'black' ? '#b8c3ce' : '#58626e', op: 0.72 });
        }
      }
    });
  })();

  // ---- Photorealistic redraw & authentic branding for Cisco SF300-24P, SG350-28P, D-Link DGS-3100-24, Meraki MX84 & Catalyst 2960-S ----
  (function enhanceLegacyBrandedFaces() {
    function portsOf(spec) {
      return spec.els.filter(function (e) { return e.k === 'port'; });
    }
    function framesOf(spec) {
      return spec.els.filter(function (e) { return e.k === 'frame'; });
    }
    function addPortNums(els, ports, opts) {
      opts = opts || {};
      var col = opts.col || '#b9c4d0';
      var topY = opts.topY != null ? opts.topY : 35.6;
      var botY = opts.botY != null ? opts.botY : 4.3;
      var h = opts.h || 2.5;
      for (var i = 0; i < ports.length; i++) {
        var p = ports[i];
        if (p.rear) continue;
        var num = opts.labelFn ? opts.labelFn(p) : String(p.i + 1);
        if (!num) continue;
        var isTop = p.y >= 18;
        els.push({ k: 'text', s: num, a: 'middle', x: p.x, y: isTop ? topY : botY, w: p.w, h: h, col: col, op: 0.82 });
      }
    }

    // 1. Cisco Small Business SF300-24P (SRW224G4P-K9)
    if (F['cs-srw224g4p-k9']) {
      var sf = F['cs-srw224g4p-k9'];
      var sfPorts = portsOf(sf), sfFrames = framesOf(sf);
      var sfEls = [
        // Signature Cisco Small Business metallic silver-grey top/bottom trim + Cisco cyan hairline
        { k: 'bar', x: 2, y: 40.9, w: 436, h: 1.5, col: '#7b8794', r: 0.3 },
        { k: 'bar', x: 2, y: 39.8, w: 436, h: 0.85, col: '#00bceb', r: 0.2 },
        { k: 'bar', x: 2, y: 1.3, w: 436, h: 0.85, col: '#56606b', r: 0.2 },
        // Left recessed charcoal-slate branding & status bezel
        { k: 'frame', x: 4, y: 4.5, w: 155, h: 33.4, fill: { stops: ['#2b3139', '#1e2228'] }, stroke: '#454e58' },
        // System LED + Reset pinhole column
        { k: 'text', s: 'SYS', a: 'middle', x: 6, y: 31.8, w: 9, h: 2.3, col: '#9aa8b8', op: 0.85 },
        { k: 'led', x: 9.3, y: 27.6, w: 2.4, h: 2.4, col: 'green' },
        { k: 'button', x: 9.4, y: 15.2, w: 2.2, h: 2.2, shape: 'pin' },
        { k: 'text', s: 'RST', a: 'middle', x: 6, y: 10.6, w: 9, h: 2.3, col: '#9aa8b8', op: 0.85 },
        { k: 'bar', x: 18.5, y: 7.5, w: 0.6, h: 27.5, col: '#404852' },
        // Cisco 9-bar Golden Gate emblem + Small Business SF300-24P branding
        { k: 'logo', brand: 'cisco', x: 24, y: 21.8, w: 29, h: 12.6 },
        { k: 'text', s: 'Small Business', a: 'start', x: 56, y: 26.8, w: 54, h: 3.1, col: '#b4c2d0', op: 0.9 },
        { k: 'text', s: 'SF300-24P', a: 'start', x: 24, y: 13.8, w: 52, h: 4.0, col: '#eef4fa', op: 0.96 },
        { k: 'text', s: '24-Port 10/100 PoE', a: 'start', x: 24, y: 8.2, w: 62, h: 2.6, col: '#00bceb', op: 0.92 },
        // Subtle PoE accent bar over ports 1-24 and Gigabit uplink divider
        { k: 'bar', x: 165.5, y: 38.4, w: 175.5, h: 0.8, col: '#f59e0b', r: 0.2 },
        { k: 'text', s: 'PoE', a: 'middle', x: 166, y: 35.7, w: 13.5, h: 2.2, col: '#f59e0b', op: 0.9 },
        { k: 'text', s: 'G1-G4', a: 'middle', x: 351, y: 35.8, w: 41.3, h: 2.4, col: '#00bceb', op: 0.9 },
        { k: 'text', s: 'SFP', a: 'middle', x: 404, y: 35.8, w: 16, h: 2.4, col: '#00bceb', op: 0.9 }
      ].concat(sfFrames, sfPorts);
      addPortNums(sfEls, sfPorts.filter(function (p) { return p.i < 24; }), {
        topY: 35.7, botY: 4.2, h: 2.3, col: '#c2cdd8',
        labelFn: function (p) { return p.i === 0 ? '' : String(p.i + 1); }
      });
      addPortNums(sfEls, sfPorts.filter(function (p) { return p.i >= 24 && p.i < 28; }), {
        topY: 35.7, botY: 4.2, h: 2.3, col: '#9ad8f0',
        labelFn: function (p) { return (p.i === 24 || p.i === 26) ? '' : 'G' + (p.i - 23); }
      });
      sfEls.push({ k: 'text', s: 'G3', a: 'middle', x: 405, y: 4.2, w: 14, h: 2.3, col: '#9ad8f0', op: 0.85 });
      sf.finish = 'charcoal';
      sf.lab = { x: 86, y: 15, w: 69, h: 9 };
      sf.els = sfEls;
    }

    // 2. Cisco Small Business SG350-28P (SG350-28P-K9)
    if (F['cs-sg350-28p-k9']) {
      var sg = F['cs-sg350-28p-k9'];
      var sgPorts = portsOf(sg), sgFrames = framesOf(sg);
      var sgEls = [
        { k: 'bar', x: 2, y: 41.4, w: 436, h: 1.5, col: '#7b8794', r: 0.3 },
        { k: 'bar', x: 2, y: 40.3, w: 436, h: 0.85, col: '#00bceb', r: 0.2 },
        { k: 'bar', x: 2, y: 1.3, w: 436, h: 0.85, col: '#56606b', r: 0.2 },
        { k: 'frame', x: 4, y: 4.5, w: 194, h: 33.8, fill: { stops: ['#2b3139', '#1e2228'] }, stroke: '#454e58' },
        { k: 'text', s: 'SYS', a: 'middle', x: 7, y: 31.8, w: 10, h: 2.3, col: '#9aa8b8', op: 0.85 },
        { k: 'led', x: 10.8, y: 27.6, w: 2.4, h: 2.4, col: 'green' },
        { k: 'button', x: 10.9, y: 14.2, w: 2.2, h: 2.2, shape: 'pin' },
        { k: 'text', s: 'RST', a: 'middle', x: 7, y: 9.8, w: 10, h: 2.3, col: '#9aa8b8', op: 0.85 },
        { k: 'text', s: 'USB', a: 'middle', x: 22.5, y: 26.2, w: 11, h: 2.2, col: '#9aa8b8', op: 0.85 },
        { k: 'logo', brand: 'cisco', x: 40, y: 22.2, w: 29, h: 12.6 },
        { k: 'text', s: 'Small Business', a: 'start', x: 73, y: 27.2, w: 54, h: 3.1, col: '#b4c2d0', op: 0.9 },
        { k: 'text', s: 'SG350-28P', a: 'start', x: 40, y: 14.2, w: 52, h: 4.0, col: '#eef4fa', op: 0.96 },
        { k: 'text', s: '28-Port Gigabit PoE+', a: 'start', x: 40, y: 8.6, w: 68, h: 2.6, col: '#00bceb', op: 0.92 },
        { k: 'bar', x: 204.5, y: 38.8, w: 174.2, h: 0.8, col: '#f59e0b', r: 0.2 },
        { k: 'text', s: 'G25-26', a: 'middle', x: 383, y: 36.2, w: 16, h: 2.2, col: '#00bceb', op: 0.9 },
        { k: 'text', s: 'SFP 25-28', a: 'middle', x: 402, y: 36.2, w: 33, h: 2.2, col: '#00bceb', op: 0.9 }
      ].concat(sgFrames, sgPorts);
      addPortNums(sgEls, sgPorts.filter(function (p) { return p.i < 24; }), { topY: 36.1, botY: 4.4, h: 2.3, col: '#c2cdd8' });
      sg.finish = 'charcoal';
      sg.lab = { x: 118, y: 15, w: 76, h: 9 };
      sg.els = sgEls;
    }

    // 3. D-Link xStack DGS-3100-24 (gn-d-link-dgs-3100-24)
    if (F['gn-d-link-dgs-3100-24']) {
      var dl = F['gn-d-link-dgs-3100-24'];
      var dlPorts = portsOf(dl), dlFrames = framesOf(dl);
      var dlEls = [
        // D-Link xStack top turquoise & orange signature stripe + brushed metallic edge trim
        { k: 'bar', x: 2, y: 40.9, w: 310, h: 1.4, col: '#00a5b5', r: 0.3 },
        { k: 'bar', x: 314, y: 40.9, w: 125, h: 1.4, col: '#f37021', r: 0.3 },
        { k: 'bar', x: 2, y: 1.3, w: 437, h: 0.9, col: '#606b76', r: 0.2 },
        // Recessed left branding, LED cluster & 7-segment Stack ID console
        { k: 'frame', x: 4.5, y: 4.6, w: 138, h: 34.2, fill: { stops: ['#272d35', '#1a1e24'] }, stroke: '#46505b' },
        { k: 'logo', brand: 'dlink', x: 9, y: 22.8, w: 36, h: 13 },
        { k: 'text', s: 'xStack', a: 'start', x: 47, y: 27.6, w: 24, h: 3.5, col: '#f37021', op: 0.95 },
        { k: 'text', s: 'DGS-3100-24', a: 'start', x: 9, y: 14.0, w: 58, h: 3.9, col: '#f0f5fa', op: 0.96 },
        { k: 'text', s: 'Gigabit L2 Stackable', a: 'start', x: 9, y: 8.2, w: 62, h: 2.5, col: '#2cd4e2', op: 0.9 },
        { k: 'bar', x: 72, y: 7.5, w: 0.6, h: 28, col: '#3e4752' },
        // Status LEDs (PWR, CON, RPS, FAN | MSTR, SIO1, SIO2) per hardware manual
        { k: 'led', x: 76, y: 31.2, w: 2.1, h: 2.1, col: 'green' },
        { k: 'text', s: 'PWR', a: 'start', x: 79.4, y: 31.0, w: 14, h: 2.3, col: '#b8c4d0', op: 0.85 },
        { k: 'led', x: 76, y: 25.0, w: 2.1, h: 2.1, col: 'green', off: 1 },
        { k: 'text', s: 'CON', a: 'start', x: 79.4, y: 24.8, w: 14, h: 2.3, col: '#b8c4d0', op: 0.85 },
        { k: 'led', x: 76, y: 18.8, w: 2.1, h: 2.1, col: 'green' },
        { k: 'text', s: 'RPS', a: 'start', x: 79.4, y: 18.6, w: 14, h: 2.3, col: '#b8c4d0', op: 0.85 },
        { k: 'led', x: 76, y: 12.6, w: 2.1, h: 2.1, col: 'amber', off: 1 },
        { k: 'text', s: 'FAN', a: 'start', x: 79.4, y: 12.4, w: 14, h: 2.3, col: '#b8c4d0', op: 0.85 },
        { k: 'led', x: 96, y: 31.2, w: 2.1, h: 2.1, col: 'green' },
        { k: 'text', s: 'MSTR', a: 'start', x: 99.4, y: 31.0, w: 16, h: 2.3, col: '#b8c4d0', op: 0.85 },
        { k: 'led', x: 96, y: 25.0, w: 2.1, h: 2.1, col: 'green' },
        { k: 'text', s: 'SIO1', a: 'start', x: 99.4, y: 24.8, w: 16, h: 2.3, col: '#b8c4d0', op: 0.85 },
        { k: 'led', x: 96, y: 18.8, w: 2.1, h: 2.1, col: 'amber' },
        { k: 'text', s: 'SIO2', a: 'start', x: 99.4, y: 18.6, w: 16, h: 2.3, col: '#b8c4d0', op: 0.85 },
        { k: 'button', x: 96, y: 12.6, w: 2.2, h: 2.2, shape: 'pin' },
        { k: 'text', s: 'RST', a: 'start', x: 99.4, y: 12.4, w: 14, h: 2.3, col: '#b8c4d0', op: 0.85 },
        // Iconic 7-segment Stack Unit ID display
        { k: 'text', s: 'UNIT ID', a: 'middle', x: 118, y: 32.4, w: 20, h: 2.2, col: '#9aa8b8', op: 0.9 },
        { k: 'screen', shape: 'seg7', x: 121, y: 10.5, w: 14.5, h: 20.2, s: '1', col: '#34ff8a' },
        // Combo ports 21-24 turquoise highlight & SFP labels
        { k: 'bar', x: 300.5, y: 38.6, w: 29.5, h: 0.8, col: '#00a5b5', r: 0.2 },
        { k: 'bar', x: 344, y: 38.6, w: 32, h: 0.8, col: '#f37021', r: 0.2 },
        { k: 'text', s: 'COMBO SFP', a: 'middle', x: 344, y: 35.8, w: 32, h: 2.2, col: '#f37021', op: 0.92 },
        { k: 'text', s: '21F-24F', a: 'middle', x: 344, y: 4.4, w: 32, h: 2.3, col: '#c2cdd8', op: 0.85 },
        // Right accent panel with 1000M speed LED
        { k: 'led', x: 382, y: 10.5, w: 2.2, h: 2.2, col: 'green' },
        { k: 'text', s: '1000M', a: 'start', x: 386, y: 10.3, w: 24, h: 2.3, col: '#9aa8b8', op: 0.85 }
      ].concat(dlFrames, dlPorts);
      addPortNums(dlEls, dlPorts.filter(function (p) { return p.i < 24; }), { topY: 35.8, botY: 4.4, h: 2.3, col: '#c4cfd9' });
      dl.finish = 'charcoal';
      dl.lab = { x: 383.7, y: 18.5, w: 54.3, h: 9 };
      dl.els = dlEls;
    }

    // 4. Cisco Meraki MX84 (mr-mx84-hw)
    if (F['mr-mx84-hw']) {
      var mx = F['mr-mx84-hw'];
      var mxPorts = portsOf(mx), mxFrames = framesOf(mx);
      var mxInk = '#404a54';
      var mxEls = [
        // Signature Meraki emerald green accent hairline + sleek front intake vents
        { k: 'bar', x: 3, y: 40.6, w: 434, h: 1.1, col: '#78be20', r: 0.3 },
        { k: 'vent', x: 54, y: 37.8, w: 66, h: 1.4 },
        { k: 'vent', x: 322, y: 37.8, w: 108, h: 1.4 },
        // Cisco Meraki logo + MX84 model silkscreen
        { k: 'logo', brand: 'meraki', x: 9, y: 20.5, w: 32, h: 13 },
        { k: 'text', s: 'MX84', a: 'start', x: 9, y: 11.2, w: 28, h: 4.0, col: '#2b343e', op: 0.94 },
        { k: 'led', x: 10.5, y: 5.2, w: 2.4, h: 2.4, col: 'green' },
        { k: 'button', x: 17, y: 5.4, w: 1.9, h: 1.9, shape: 'pin' },
        // Subtle status LED strip (PWR / INT / VPN)
        { k: 'led', x: 58, y: 22.5, w: 2.2, h: 2.2, col: 'green' },
        { k: 'text', s: 'PWR', a: 'middle', x: 53.5, y: 17.5, w: 11, h: 2.2, col: mxInk, op: 0.8 },
        { k: 'led', x: 74, y: 22.5, w: 2.2, h: 2.2, col: 'green' },
        { k: 'text', s: 'INT', a: 'middle', x: 69.5, y: 17.5, w: 11, h: 2.2, col: mxInk, op: 0.8 },
        { k: 'led', x: 90, y: 22.5, w: 2.2, h: 2.2, col: 'blue' },
        { k: 'text', s: 'VPN', a: 'middle', x: 85.5, y: 17.5, w: 11, h: 2.2, col: mxInk, op: 0.8 },
        { k: 'bar', x: 121, y: 7, w: 0.6, h: 29, col: '#adb6c0' },
        // Port group markers matching exact MX84 front ports (USB, MGMT, WAN 1-2, LAN 3-10, SFP 11-12)
        { k: 'text', s: 'USB', a: 'middle', x: 130, y: 21.5, w: 15, h: 2.5, col: mxInk, op: 0.88 },
        { k: 'text', s: 'MGMT', a: 'middle', x: 156, y: 27.5, w: 20, h: 2.4, col: mxInk, op: 0.88 },
        { k: 'frame', x: 158.2, y: 11.2, w: 16.1, h: 15.1, fill: 'none', stroke: '#6c7a88' },
        { k: 'bar', x: 178.1, y: 6.7, w: 16.8, h: 0.75, col: '#78be20', r: 0.2 },
        { k: 'text', s: 'WAN', a: 'middle', x: 177.5, y: 37.3, w: 18, h: 2.3, col: '#4a7a14', op: 0.95 },
        { k: 'text', s: '1 / 2', a: 'middle', x: 177.5, y: 3.6, w: 18, h: 2.3, col: mxInk, op: 0.85 },
        { k: 'bar', x: 203.1, y: 6.7, w: 91.2, h: 0.6, col: '#8d98a4', r: 0.2 },
        { k: 'text', s: 'LAN', a: 'middle', x: 204, y: 1.4, w: 89.4, h: 2.1, col: mxInk, op: 0.78 },
        { k: 'text', s: 'SFP', a: 'middle', x: 296.5, y: 37.3, w: 17, h: 2.3, col: mxInk, op: 0.88 },
        { k: 'text', s: '11 / 12', a: 'middle', x: 296.5, y: 3.6, w: 17, h: 2.3, col: mxInk, op: 0.85 }
      ].concat(mxFrames, mxPorts);
      addPortNums(mxEls, mxPorts.filter(function (p) { return p.i >= 4 && p.i <= 11; }), {
        topY: 37.3, botY: 3.8, h: 2.2, col: mxInk,
        labelFn: function (p) { return String(p.i - 1); }
      });
      mx.finish = 'meraki';
      mx.lab = { x: 322, y: 16.5, w: 110, h: 9.5 };
      mx.els = mxEls;
    }

    // 5. Cisco Catalyst 2960S-24PS-L (cs-ws-c2960s-24ps-l)
    if (F['cs-ws-c2960s-24ps-l']) {
      var c24 = F['cs-ws-c2960s-24ps-l'];
      var c24Ports = portsOf(c24), c24Frames = framesOf(c24);
      var c24Els = [
        // Signature Cisco Catalyst cyan top & left accent stripe
        { k: 'bar', x: 2, y: 41.3, w: 441, h: 1.4, col: '#00bceb', r: 0.3 },
        { k: 'bar', x: 2, y: 2.6, w: 1.5, h: 39, col: '#00bceb', r: 0.3 },
        { k: 'bar', x: 2, y: 1.2, w: 441, h: 0.8, col: '#5a6674', r: 0.2 },
        // Left Catalyst Mode button + 2x4 SYST/STAT/PoE LED matrix
        { k: 'button', x: 5.5, y: 8, w: 5.5, h: 5.5, shape: 'round' },
        { k: 'text', s: 'MODE', a: 'middle', x: 4, y: 4.0, w: 9, h: 2.1, col: '#b8c5d2', op: 0.85 },
        { k: 'led', x: 5.2, y: 33.4, w: 2.1, h: 2.1, col: 'green' },
        { k: 'led', x: 9.6, y: 33.4, w: 2.1, h: 2.1, col: 'green' },
        { k: 'led', x: 5.2, y: 28.8, w: 2.1, h: 2.1, col: 'green' },
        { k: 'led', x: 9.6, y: 28.8, w: 2.1, h: 2.1, col: 'green', off: 1 },
        { k: 'led', x: 5.2, y: 24.2, w: 2.1, h: 2.1, col: 'green' },
        { k: 'led', x: 9.6, y: 24.2, w: 2.1, h: 2.1, col: 'amber', off: 1 },
        { k: 'led', x: 5.2, y: 19.6, w: 2.1, h: 2.1, col: 'green' },
        { k: 'led', x: 9.6, y: 19.6, w: 2.1, h: 2.1, col: 'green' },
        // Center Cisco Catalyst 2960-S branding bay (between port 24 at x=181 and SFP bay at x=351)
        { k: 'frame', x: 188, y: 6.2, w: 156, h: 31.4, fill: { stops: ['#3c454f', '#2c333b'] }, stroke: '#586472' },
        { k: 'logo', brand: 'cisco', x: 195, y: 19.5, w: 30, h: 13.2 },
        { k: 'text', s: 'Catalyst 2960-S', a: 'start', x: 230, y: 25.0, w: 80, h: 4.1, col: '#f0f5fa', op: 0.96 },
        { k: 'text', s: 'WS-C2960S-24PS-L · PoE+', a: 'start', x: 230, y: 19.4, w: 86, h: 2.6, col: '#00bceb', op: 0.92 },
        { k: 'bar', x: 195, y: 17.6, w: 142, h: 0.6, col: '#4e5966' },
        // PoE indicator bar over ports 1-24
        { k: 'bar', x: 16.5, y: 38.6, w: 164.5, h: 0.85, col: '#f59e0b', r: 0.2 },
        // Cisco signature sky-blue console border around RJ45 Console port (i: 30)
        { k: 'frame', x: 385.2, y: 20.2, w: 15.6, h: 14.2, fill: 'none', stroke: '#00bceb' },
        { k: 'text', s: 'USB', a: 'middle', x: 356, y: 35.4, w: 25, h: 2.2, col: '#b8c5d2', op: 0.88 },
        { k: 'text', s: 'CON', a: 'middle', x: 386, y: 35.4, w: 14, h: 2.2, col: '#00bceb', op: 0.95 },
        { k: 'text', s: 'MGMT', a: 'middle', x: 403, y: 35.4, w: 16, h: 2.2, col: '#b8c5d2', op: 0.88 },
        { k: 'text', s: '1G SFP  1 - 4', a: 'middle', x: 351, y: 3.4, w: 65.5, h: 2.3, col: '#9dddf5', op: 0.9 },
        // Right flank accent badge
        { k: 'text', s: '2960-S', a: 'middle', x: 421, y: 22, w: 22, h: 2.8, col: '#cbd6e2', op: 0.85 },
        { k: 'text', s: '24PS-L', a: 'middle', x: 421, y: 17, w: 22, h: 2.3, col: '#00bceb', op: 0.88 }
      ].concat(c24Frames, c24Ports);
      addPortNums(c24Els, c24Ports.filter(function (p) { return p.i < 24; }), { topY: 35.6, botY: 4.1, h: 2.2, col: '#c8d3de' });
      c24.finish = 'slate';
      c24.lab = { x: 196, y: 8.0, w: 140, h: 8.5 };
      c24.els = c24Els;
    }

    // 6. Cisco Catalyst 2960S-48FPS-L (cs-ws-c2960s-48fps-l)
    if (F['cs-ws-c2960s-48fps-l']) {
      var c48 = F['cs-ws-c2960s-48fps-l'];
      var c48Ports = portsOf(c48), c48Frames = framesOf(c48);
      var c48Els = [
        // Signature Cisco Catalyst cyan top & left accent stripe
        { k: 'bar', x: 2, y: 41.6, w: 441, h: 1.3, col: '#00bceb', r: 0.3 },
        { k: 'bar', x: 2, y: 2.6, w: 1.5, h: 39.2, col: '#00bceb', r: 0.3 },
        { k: 'bar', x: 2, y: 1.1, w: 441, h: 0.8, col: '#5a6674', r: 0.2 },
        // Top Catalyst branding header cleanly above all 56 front ports (y: 35.6..41.0)
        { k: 'bar', x: 16.5, y: 35.6, w: 330, h: 5.3, col: '#2d343d', r: 0.3 },
        { k: 'text', s: 'CISCO', a: 'start', x: 19, y: 36.7, w: 24, h: 3.4, col: '#ffffff', op: 0.96 },
        { k: 'text', s: 'Catalyst 2960-S', a: 'start', x: 46, y: 36.8, w: 58, h: 3.2, col: '#dbe6f2', op: 0.94 },
        { k: 'text', s: '48FPS-L · PoE+ 740W', a: 'start', x: 108, y: 37.0, w: 66, h: 2.6, col: '#00bceb', op: 0.92 },
        { k: 'text', s: '25-36', a: 'middle', x: 182, y: 37.0, w: 81.8, h: 2.5, col: '#a9b8c7', op: 0.88 },
        { k: 'text', s: '37-48', a: 'middle', x: 265, y: 37.0, w: 81.8, h: 2.5, col: '#a9b8c7', op: 0.88 },
        // Left Catalyst Mode button + 2x4 LED matrix
        { k: 'button', x: 5.5, y: 8, w: 5.5, h: 5.5, shape: 'round' },
        { k: 'text', s: 'MODE', a: 'middle', x: 4, y: 4.0, w: 9, h: 2.1, col: '#b8c5d2', op: 0.85 },
        { k: 'led', x: 5.2, y: 33.4, w: 2.1, h: 2.1, col: 'green' },
        { k: 'led', x: 9.6, y: 33.4, w: 2.1, h: 2.1, col: 'green' },
        { k: 'led', x: 5.2, y: 28.8, w: 2.1, h: 2.1, col: 'green' },
        { k: 'led', x: 9.6, y: 28.8, w: 2.1, h: 2.1, col: 'green', off: 1 },
        { k: 'led', x: 5.2, y: 24.2, w: 2.1, h: 2.1, col: 'green' },
        { k: 'led', x: 9.6, y: 24.2, w: 2.1, h: 2.1, col: 'amber', off: 1 },
        { k: 'led', x: 5.2, y: 19.6, w: 2.1, h: 2.1, col: 'green' },
        { k: 'led', x: 9.6, y: 19.6, w: 2.1, h: 2.1, col: 'green' },
        // Bottom port-block index markers
        { k: 'text', s: '1 - 12', a: 'middle', x: 16.5, y: 3.6, w: 81.4, h: 2.4, col: '#c2cdd8', op: 0.85 },
        { k: 'text', s: '13 - 24', a: 'middle', x: 99.5, y: 3.6, w: 81.4, h: 2.4, col: '#c2cdd8', op: 0.85 },
        { k: 'text', s: '25 - 36', a: 'middle', x: 182.5, y: 3.6, w: 81.4, h: 2.4, col: '#c2cdd8', op: 0.85 },
        { k: 'text', s: '37 - 48', a: 'middle', x: 265.5, y: 3.6, w: 81.4, h: 2.4, col: '#c2cdd8', op: 0.85 },
        // Cisco sky-blue console border around RJ45 Console port (i: 54)
        { k: 'frame', x: 385.2, y: 20.2, w: 15.6, h: 14.2, fill: 'none', stroke: '#00bceb' },
        { k: 'text', s: 'USB', a: 'middle', x: 356, y: 35.8, w: 25, h: 2.2, col: '#b8c5d2', op: 0.88 },
        { k: 'text', s: 'CON', a: 'middle', x: 386, y: 35.8, w: 14, h: 2.2, col: '#00bceb', op: 0.95 },
        { k: 'text', s: 'MGMT', a: 'middle', x: 403, y: 35.8, w: 16, h: 2.2, col: '#b8c5d2', op: 0.88 },
        { k: 'text', s: '1G SFP  1 - 4', a: 'middle', x: 351, y: 3.4, w: 65.5, h: 2.3, col: '#9dddf5', op: 0.9 },
        // Far-right dedicated Cisco 9-bar Golden Gate emblem plate (x: 420.5..443)
        { k: 'frame', x: 420.5, y: 5.0, w: 22.5, h: 35.4, fill: { stops: ['#3c454f', '#2b323a'] }, stroke: '#586472' },
        { k: 'logo', brand: 'cisco', x: 421.8, y: 25.0, w: 20.0, h: 11.4 },
        { k: 'text', s: '2960-S', a: 'middle', x: 421, y: 17.5, w: 21.5, h: 2.9, col: '#eef4fa', op: 0.94 },
        { k: 'text', s: '48FPS-L', a: 'middle', x: 421, y: 12.6, w: 21.5, h: 2.3, col: '#00bceb', op: 0.92 },
        { k: 'text', s: 'PoE+', a: 'middle', x: 421, y: 7.8, w: 21.5, h: 2.3, col: '#f59e0b', op: 0.92 }
      ].concat(c48Frames, c48Ports);
      c48.finish = 'slate';
      c48.els = c48Els;
    }
  })();
})();
