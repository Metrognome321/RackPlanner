// Extended enterprise & homelab equipment catalog layered cleanly onto window.RACK_CATALOG.
// Keeps the original catalog.js untouched so scripts/check_catalog.mjs continues to pass cleanly.
(function () {
  const C = window.RACK_CATALOG;
  if (!C || !Array.isArray(C.items)) return;

  const extra = [
    // Enterprise Servers & Compute
    {
      id: 'ext-dell-r650',
      b: 'dell',
      cat: 'server',
      fam: 'Dell PowerEdge',
      name: 'Dell PowerEdge R650 (1U)',
      sku: 'PE-R650',
      h: 1,
      w: 19,
      dep: 755,
      watts: 550,
      draw: 'server',
      mounts: [{ std: 19, h: 1, how: 'ears' }],
      pw: { t: 'c14', n: 2 },
      note: '1U dual-socket rack server, 10× 2.5" NVMe/SAS bays, dual hot-swap PSUs'
    },
    {
      id: 'ext-dell-r750',
      b: 'dell',
      cat: 'server',
      fam: 'Dell PowerEdge',
      name: 'Dell PowerEdge R750 (2U)',
      sku: 'PE-R750',
      h: 2,
      w: 19,
      dep: 772,
      watts: 800,
      draw: 'server',
      mounts: [{ std: 19, h: 2, how: 'ears' }],
      pw: { t: 'c14', n: 2 },
      note: '2U flagship rack server, 16× 2.5" bays, dual redundant PSUs'
    },
    {
      id: 'ext-hpe-dl360',
      b: 'hpe',
      cat: 'server',
      fam: 'HPE ProLiant',
      name: 'HPE ProLiant DL360 Gen11 (1U)',
      sku: 'P52499-B21',
      h: 1,
      w: 19,
      dep: 742,
      watts: 500,
      draw: 'server',
      mounts: [{ std: 19, h: 1, how: 'ears' }],
      pw: { t: 'c14', n: 2 },
      note: '1U enterprise compute node with dual redundant 800W Flex Slot PSUs'
    },
    {
      id: 'ext-syn-rs1221',
      b: 'synology',
      cat: 'nas',
      fam: 'Synology RackStation',
      name: 'Synology RackStation RS1221RP+',
      sku: 'RS1221RP+',
      h: 2,
      w: 19,
      dep: 407,
      watts: 85,
      draw: 'server',
      mounts: [{ std: 19, h: 2, how: 'ears' }],
      pw: { t: 'c14', n: 2 },
      note: 'Short-depth 2U 8-bay NAS with redundant dual power supplies'
    },
    {
      id: 'ext-syn-rs2423',
      b: 'synology',
      cat: 'nas',
      fam: 'Synology RackStation',
      name: 'Synology RackStation RS2423RP+',
      sku: 'RS2423RP+',
      h: 2,
      w: 19,
      dep: 552,
      watts: 115,
      draw: 'server',
      mounts: [{ std: 19, h: 2, how: 'ears' }],
      pw: { t: 'c14', n: 2 },
      note: '2U 12-bay enterprise storage NAS with dual redundant PSUs'
    },

    // Firewalls & Routers (Fortinet, Palo Alto, MikroTik)
    {
      id: 'ext-fg-100f',
      b: 'fortinet',
      cat: 'firewall',
      fam: 'Fortinet FortiGate',
      name: 'FortiGate 100F NGFW',
      sku: 'FG-100F',
      h: 1,
      w: 19,
      dep: 254,
      watts: 36,
      draw: 'net',
      ports: 22,
      groups: [
        { n: 'MGMT/HA', c: 4, t: 'rj' },
        { n: 'WAN', c: 2, t: 'rj' },
        { n: 'LAN', c: 12, t: 'rj' },
        { n: 'SFP+', c: 4, t: 'sfp' }
      ],
      mounts: [{ std: 19, h: 1, how: 'ears' }],
      pw: { t: 'c14', n: 2 },
      note: '1U enterprise next-gen firewall with dual integrated power supplies'
    },
    {
      id: 'ext-fg-60f',
      b: 'fortinet',
      cat: 'firewall',
      fam: 'Fortinet FortiGate',
      name: 'FortiGate 60F Desktop NGFW',
      sku: 'FG-60F',
      h: 1,
      w: 19,
      dep: 160,
      watts: 19,
      draw: 'net',
      ports: 10,
      groups: [
        { n: 'WAN', c: 2, t: 'rj' },
        { n: 'DMZ/A', c: 3, t: 'rj' },
        { n: 'INT', c: 5, t: 'rj' }
      ],
      mounts: [{ std: 19, h: 1, how: 'kit', kit: 'RM-FR-T10' }],
      shelf: { w: 216, h: 38.5 },
      pw: { t: 'dc', n: 1 },
      note: 'Compact SD-WAN firewall; fits on a shelf or 19" rackmount kit'
    },
    {
      id: 'ext-pa-440',
      b: 'paloalto',
      cat: 'firewall',
      fam: 'Palo Alto Networks',
      name: 'Palo Alto PA-440 Firewall',
      sku: 'PAN-PA-440',
      h: 1,
      w: 19,
      dep: 225,
      watts: 33,
      draw: 'net',
      ports: 9,
      groups: [
        { n: 'MGMT', c: 1, t: 'rj' },
        { n: 'ETH', c: 8, t: 'rj' }
      ],
      mounts: [{ std: 19, h: 1, how: 'kit', kit: 'PAN-PA-400-RACKTRAY' }],
      shelf: { w: 205, h: 44 },
      pw: { t: 'dc', n: 2 },
      note: 'ML-powered branch NGFW with dual DC adapter inputs'
    },
    {
      id: 'ext-mt-rb5009',
      b: 'mikrotik',
      cat: 'router',
      fam: 'MikroTik',
      name: 'MikroTik RB5009UPr+S+IN',
      sku: 'RB5009UPr+S+IN',
      h: 1,
      w: 10,
      dep: 125,
      watts: 150,
      poe: 130,
      poeN: 8,
      draw: 'net',
      ports: 9,
      groups: [
        { n: '2.5G', c: 1, t: 'rj' },
        { n: 'GbE PoE', c: 7, t: 'rj' },
        { n: 'SFP+', c: 1, t: 'sfp' }
      ],
      mounts: [
        { std: 10, h: 1, how: 'ears' },
        { std: 19, h: 1, how: 'kit', kit: 'K-79' }
      ],
      shelf: { w: 220, h: 22 },
      pw: { t: 'dc', n: 1 },
      note: 'Compact 10"/19" heavy-duty PoE-out router with 10G SFP+'
    },
    {
      id: 'ext-mt-crs326',
      b: 'mikrotik',
      cat: 'switch',
      fam: 'MikroTik',
      name: 'MikroTik CRS326-24G-2S+RM',
      sku: 'CRS326-24G-2S+RM',
      h: 1,
      w: 19,
      dep: 144,
      watts: 24,
      draw: 'net',
      ports: 26,
      groups: [
        { n: 'GbE', c: 24, t: 'rj' },
        { n: 'SFP+', c: 2, t: 'sfp' }
      ],
      mounts: [{ std: 19, h: 1, how: 'ears' }],
      pw: { t: 'dc', n: 1 },
      note: 'Fanless 24-port Gigabit + dual 10G SFP+ managed switch'
    },
    {
      id: 'ext-aruba-1930-24p',
      b: 'aruba',
      cat: 'switch',
      fam: 'HPE Aruba Instant On',
      name: 'Aruba Instant On 1930 24G 4SFP+ 370W',
      sku: 'JL684A',
      h: 1,
      w: 19,
      dep: 265,
      watts: 439,
      poe: 370,
      poeN: 24,
      draw: 'net',
      ports: 28,
      groups: [
        { n: 'PoE+', c: 24, t: 'rj' },
        { n: 'SFP+', c: 4, t: 'sfp' }
      ],
      mounts: [{ std: 19, h: 1, how: 'ears' }],
      pw: { t: 'c14', n: 1 },
      note: '24-port Class 4 PoE+ switch with 370W budget and 4× 10G SFP+'
    },
    {
      id: 'ext-aruba-1930-48p',
      b: 'aruba',
      cat: 'switch',
      fam: 'HPE Aruba Instant On',
      name: 'Aruba Instant On 1930 48G 4SFP+ 370W',
      sku: 'JL686A',
      h: 1,
      w: 19,
      dep: 322,
      watts: 460,
      poe: 370,
      poeN: 48,
      draw: 'net',
      ports: 52,
      groups: [
        { n: 'PoE+', c: 48, t: 'rj' },
        { n: 'SFP+', c: 4, t: 'sfp' }
      ],
      mounts: [{ std: 19, h: 1, how: 'ears' }],
      pw: { t: 'c14', n: 1 },
      note: '48-port PoE+ access switch with 370W budget and 4× 10G SFP+'
    },

    // PDUs, UPS & Rack Infrastructure
    {
      id: 'ext-apc-ap7920b',
      b: 'apc',
      cat: 'pdu',
      fam: 'APC Switched Rack PDU',
      name: 'APC Switched 1U Rack PDU (8× C13)',
      sku: 'AP7920B',
      h: 1,
      w: 19,
      dep: 108,
      watts: 12,
      draw: 'pdu',
      so: 8,
      sock: 'c13',
      mounts: [{ std: 19, h: 1, how: 'ears' }],
      pw: { t: 'c14', n: 1 },
      note: 'Network-managed 1U switched PDU with 8× IEC C13 outlets (10A / 2300W)'
    },
    {
      id: 'ext-apc-ap7921b',
      b: 'apc',
      cat: 'pdu',
      fam: 'APC Switched Rack PDU',
      name: 'APC Switched 1U Rack PDU (8× C13, 16A)',
      sku: 'AP7921B',
      h: 1,
      w: 19,
      dep: 108,
      watts: 15,
      draw: 'pdu',
      so: 8,
      sock: 'c13',
      c19: 2,
      mounts: [{ std: 19, h: 1, how: 'ears' }],
      pw: { t: 'c20', n: 1 },
      note: 'High-capacity 16A (3680W) switched PDU with 6× C13 + 2× C19 outlets'
    },
    {
      id: 'ext-apc-smt1500rmi2uc',
      b: 'apc',
      cat: 'ups',
      fam: 'APC Smart-UPS',
      name: 'APC Smart-UPS 1500VA RM 2U (4× C13)',
      sku: 'SMT1500RMI2UC',
      h: 2,
      w: 19,
      dep: 457,
      watts: 1000,
      draw: 'ups',
      so: 4,
      bso: { n: 4, sock: 'c13' },
      mounts: [{ std: 19, h: 2, how: 'ears' }],
      pw: { t: 'c14', n: 1 },
      note: '1500VA / 1000W line-interactive 2U rack UPS with 4× IEC C13 outlets'
    },
    {
      id: 'ext-apc-smt3000rmi2uc',
      b: 'apc',
      cat: 'ups',
      fam: 'APC Smart-UPS',
      name: 'APC Smart-UPS 3000VA RM 2U (8× C13 + 1× C19)',
      sku: 'SMT3000RMI2UC',
      h: 2,
      w: 19,
      dep: 683,
      watts: 2700,
      draw: 'ups',
      so: 9,
      c19: 1,
      bso: { n: 9, sock: 'c13', c19: 1 },
      mounts: [{ std: 19, h: 2, how: 'ears' }],
      pw: { t: 'c20', n: 1 },
      note: '3000VA / 2700W 2U rack UPS with 8× C13 + 1× C19 rear outlets'
    },
    {
      id: 'ext-kvm-1u',
      b: 'general',
      cat: 'other',
      fam: 'Rack Consoles',
      name: '1U Sliding LCD KVM Console (17")',
      sku: 'KVM-1U-17',
      h: 1,
      w: 19,
      dep: 640,
      watts: 28,
      draw: 'blank',
      mounts: [{ std: 19, h: 1, how: 'ears' }],
      pw: { t: 'c14', n: 1 },
      note: '1U rackmount fold-out display, keyboard and touchpad console'
    },
    {
      id: 'ext-fan-1u',
      b: 'general',
      cat: 'blanking',
      fam: 'Cooling & Airflow',
      name: '1U Active 3-Fan Exhaust Tray',
      sku: 'FAN-1U-3X',
      h: 1,
      w: 19,
      dep: 180,
      watts: 24,
      draw: 'vent',
      mounts: [{ std: 19, h: 1, how: 'ears' }],
      pw: { t: 'c14', n: 1 },
      note: 'Active front-to-back thermal exhaust unit (~180 CFM)'
    },
    {
      id: 'ext-fibre-1u-24',
      b: 'general',
      cat: 'patch-panel',
      fam: 'Fibre Enclosures',
      name: '1U 24-Port LC Duplex Fibre Patch Panel',
      sku: 'FPP-1U-24LC',
      h: 1,
      w: 19,
      dep: 210,
      watts: 0,
      draw: 'fibre',
      ports: 24,
      mounts: [{ std: 19, h: 1, how: 'ears' }],
      pw: { t: 'none' },
      note: 'Sliding 1U OM4/OS2 LC duplex fibre optic patch enclosure'
    },
    {
      id: 'ext-isp-ont',
      b: 'general',
      cat: 'ont-modem',
      fam: 'ISP Fibre Termination',
      name: 'ISP Fibre ONT (10G / 2.5G)',
      sku: 'ONT-XGS-PON',
      h: 1,
      w: 19,
      dep: 110,
      watts: 12,
      draw: 'net',
      ports: 2,
      groups: [
        { n: 'PON', c: 1, t: 'sfp' },
        { n: 'ETH', c: 1, t: 'rj' }
      ],
      mounts: [],
      shelf: { w: 145, h: 32 },
      pw: { t: 'dc', n: 1 },
      note: 'Desktop fibre optical network terminal; sits on a shelf'
    },

    // Mini PCs & Half-U Brush Panels
    {
      id: 'ext-dell-optiplex-3000-micro',
      b: 'dell',
      cat: 'mini-pc',
      fam: 'Dell OptiPlex Micro',
      name: 'Dell OptiPlex 3000 Micro',
      sku: 'OptiPlex 3000 Micro',
      pre: 'PC-',
      role: 'server',
      draw: 'net',
      dep: 178,
      watts: 65,
      ports: 2,
      groups: [
        { id: 'g0', n: 'USB', c: 1, t: 'usb', cap: '1x USB 3.2 Gen 1 Type-A (front)' },
        { id: 'g1', n: 'LAN', c: 1, t: 'rj', at: 'rr', cap: '1x 1 GbE RJ45 (rear)' }
      ],
      mounts: [],
      shelf: { w: 182, h: 36 },
      pw: { t: 'dc', n: 1, a: 'external 65W barrel adapter' },
      note: 'Ultra-compact Dell OptiPlex 3000 Micro mini PC (182 × 36 × 178 mm). Lies flat on a 10" or 19" shelf.'
    },
    {
      id: 'ext-brush-10-05u-white',
      b: 'general',
      cat: 'brush-panel',
      fam: '10in rack accessories',
      name: '10" Half-U Brush Panel (0.5U, White)',
      sku: 'BRUSH-10-05U-W',
      pre: 'Brush ',
      draw: 'brush',
      dep: 12,
      mounts: [{ std: 10, h: 0.5, how: 'ears' }],
      pw: { t: 'none' },
      note: 'Half-U (0.5U) white-framed 10" cable entry brush strip with dense black nylon bristles.'
    },
    {
      id: 'ext-brush-05u',
      b: 'general',
      cat: 'brush-panel',
      fam: 'Rack Brush Panels',
      name: 'Half-U Brush Panel (0.5U, 10"/19")',
      sku: 'BRUSH-05U',
      pre: 'Brush ',
      draw: 'brush',
      dep: 12,
      mounts: [
        { std: 10, h: 0.5, how: 'ears' },
        { std: 19, h: 0.5, how: 'ears' }
      ],
      pw: { t: 'none' },
      note: 'True half-U (0.5U) black cable pass-through brush panel for 10" or 19" racks.'
    }
  ];

  const existingIds = new Set(C.items.map(i => i.id));
  for (const item of extra) {
    if (!existingIds.has(item.id)) {
      C.items.push(item);
    }
  }

  // Drawn front panels for extended hardware (registered onto window.RACK_FACES for 2D, 3D and print)
  if (window.RACK_FACES) {
    // Dell OptiPlex 3000 Micro (182 x 36 mm): left matte control island (power button, HDD LED,
    // dual 3.5mm audio jacks, knockout cap, blue SuperSpeed USB-A), vertical OptiPlex 3000 divider,
    // continuous top & right angled diagonal louver grille, and centered circular DELL medallion.
    window.RACK_FACES['ext-dell-optiplex-3000-micro'] = {
      fw: 182,
      fh: 36,
      ear: 0,
      finish: 'black',
      np: 2,
      lab: { x: 4, y: 2, w: 46, h: 6.5 },
      els: [
        // Top angled louver strip running above the left control panel
        { k: 'vent', x: 3.5, y: 27.4, w: 80.5, h: 6.4, pat: 'diag', pitch: 3.6, bw: 1.55, slope: 0.72 },
        // Left matte smooth control island recess
        { k: 'frame', x: 3.5, y: 3.5, w: 80.5, h: 23.4, kind: 'ctl' },
        // Round power button on far left
        { k: 'button', x: 8.5, y: 11.4, w: 7.4, h: 7.4, shape: 'round' },
        // Tiny white HDD activity LED
        { k: 'led', x: 24.5, y: 21.0, w: 1.7, h: 1.7 },
        // Two 3.5mm circular audio jacks (universal headset + line-out) with subtle icon dots above
        { k: 'text', s: '○', a: 'middle', x: 32.5, y: 20.0, w: 4.4, h: 2.3, col: '#9aa3ad', op: 0.65 },
        { k: 'button', x: 32.5, y: 12.8, w: 4.4, h: 4.4, shape: 'audio' },
        { k: 'text', s: '○', a: 'middle', x: 42.5, y: 20.0, w: 4.4, h: 2.3, col: '#9aa3ad', op: 0.65 },
        { k: 'button', x: 42.5, y: 12.8, w: 4.4, h: 4.4, shape: 'audio' },
        // Flush blank rectangular cap (where optional USB-C sits on 5000/7000 models)
        { k: 'slot', x: 52.5, y: 12.2, w: 9.2, h: 5.8 },
        // SuperSpeed label & blue USB 3.2 Gen 1 Type-A port (catalogue port 0)
        { k: 'text', s: 'SS', a: 'middle', x: 66.5, y: 19.8, w: 13.0, h: 2.3, col: '#b8c2cc', op: 0.78 },
        { k: 'port', i: 0, kind: 'usb', tab: 'down', col: 'blue', x: 66.5, y: 12.2, w: 13.0, h: 5.8 },
        // Vertical matte divider strip + vertical "OptiPlex 3000" badge (bottom-to-top)
        { k: 'frame', x: 84.8, y: 3.5, w: 6.2, h: 30.3, kind: 'div' },
        { k: 'text', s: 'OptiPlex 3000', a: 'middle', x: 87.6, y: 18.4, w: 2.8, h: 2.75, col: '#cdd4dc', op: 0.88, rot: -90 },
        // Right full-height angled diagonal slatted intake grille
        { k: 'vent', x: 92.0, y: 3.5, w: 86.5, h: 30.3, pat: 'diag', pitch: 3.6, bw: 1.55, slope: 0.72 },
        // Iconic circular white/silver DELL medallion centered on the diagonal grille
        { k: 'logo', brand: 'dell', x: 125.6, y: 8.6, w: 19.6, h: 19.6 },
        // Rear Gigabit Ethernet RJ45 jack (catalogue port 1, shown on Rear view & 3D back panel)
        { k: 'port', i: 1, kind: 'rj', tab: 'up', rear: 1, x: 150, y: 11.2, w: 14.5, h: 13.5 }
      ]
    };

    // White-framed 0.5U 10" Brush Panel (236 x 21.5 mm) matching real DeskPi/white 10" brush strip
    window.RACK_FACES['ext-brush-10-05u-white'] = {
      fw: 236,
      fh: 21.48,
      ear: 0,
      finish: 'white',
      lab: { x: 4, y: 6.2, w: 20, h: 9 },
      els: [
        { k: 'brush', x: 26, y: 3.2, w: 184, h: 15.0 }
      ]
    };
  }
})();

