// Validate src/static/catalog.js (made by scripts/build_catalog.py).
// Usage: node scripts/check_catalog.mjs      Exit code 1 on any failure.
// Also runs the app's own netLayout() from src/static/index.html on every mount and shelf
// to make sure each port fits on the drawn front panel.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const CATALOG = path.join(ROOT, 'src', 'static', 'catalog.js');
const INDEX = path.join(ROOT, 'src', 'static', 'index.html');
const IDS = path.join(HERE, 'catalog_ids.json');

const BUILTIN = ['patch24', 'patch48', 'cablemgr', 'cablemgr2', 'brush', 'vent', 'blank1', 'blank2', 'mx85',
  'ms150', 'fibre', 'shelf', 'pdu', 'ups2', 'server1', 'server2', 'patch12', 'sw10', 'mgr10', 'pdu10',
  'shelf10', 'blank10'];
const BRANDS = new Set(['unifi', 'meraki', 'cisco', 'general']);
const DRAWS = new Set(['net', 'patch', 'fibre', 'brush', 'mgr', 'hook', 'shelf', 'blank', 'vent', 'pdu', 'ups', 'server']);
const CATS = new Set(['switch', 'gateway', 'firewall', 'router', 'wireless-controller', 'cellular', 'nvr', 'nas',
  'server', 'mini-pc', 'ont-modem', 'patch-panel', 'brush-panel', 'cable-manager', 'shelf', 'blanking', 'other',
  'pdu', 'ups', 'power-supply']);
const ID_RE = /^(ui|mr|cs|gn)-[a-z0-9-]{1,48}$/;
const NARROW_SHELF = 110; // shelf frames narrower than this only warn about cramped ports

const fails = [];
const warns = [];
const fail = (id, msg) => fails.push(`${id}: ${msg}`);
const warn = (id, msg) => warns.push(`${id}: ${msg}`);

// ---- load the catalogue
const ctx = { window: {} };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(CATALOG, 'utf8'), ctx, { filename: 'catalog.js' });
const CAT = ctx.window.RACK_CATALOG;
if (!CAT || !Array.isArray(CAT.items)) {
  console.error('catalog.js did not set window.RACK_CATALOG.items');
  process.exit(1);
}

// ---- pull netLayout and its constants out of index.html
const html = fs.readFileSync(INDEX, 'utf8');
const num = (name) => {
  const m = html.match(new RegExp(`\\b${name}\\s*=\\s*([0-9.]+)`));
  if (!m) throw new Error(`constant ${name} not found in index.html`);
  return Number(m[1]);
};
const MMU = num('MMU'), WMM = num('WMM'), W10 = num('W10');
const start = html.indexOf('function netLayout');
if (start < 0) throw new Error('function netLayout not found in index.html');
let depth = 0, end = -1;
for (let i = html.indexOf('{', start); i < html.length; i++) {
  if (html[i] === '{') depth++;
  else if (html[i] === '}' && --depth === 0) { end = i + 1; break; }
}
// the small port types' drawn sizes (2.6)
const ks = html.match(/KSIZE=(\{[^}]*\})/);
if (!ks) throw new Error('KSIZE not found in index.html');
const lctx = { MMU, WMM, W10, KSIZE: Function('return ' + ks[1])() };
vm.createContext(lctx);
vm.runInContext(`${html.slice(start, end)}\nthis.netLayout = netLayout;`, lctx, { filename: 'netLayout' });
const netLayout = lctx.netLayout;

let layouts = 0;
function checkLayout(id, groups, h, fw, where, soft) {
  layouts++;
  const report = soft ? warn : fail;
  let L;
  try { L = netLayout(groups, h, fw); } catch (e) { fail(id, `${where}: netLayout threw ${e.message}`); return; }
  const H = h * MMU, eps = 1e-6;
  const total = groups.reduce((a, g) => a + g.c, 0);
  if (L.map.length !== total) fail(id, `${where}: layout has ${L.map.length} ports, groups say ${total}`);
  let out = 0;
  for (const p of L.map) {
    if (p.x < -eps || p.x + p.w > fw + eps || p.y0 < -eps || p.y1 > H + eps) out++;
  }
  if (out) report(id, `${where}: ${out} port(s) outside the ${Math.round(fw)} x ${H.toFixed(1)} mm face`);
  let pitch = Infinity;
  for (const g of groups) {
    const xs = [...new Set(L.map.filter((p) => p.gid === g.id).map((p) => +p.x.toFixed(4)))].sort((a, b) => a - b);
    for (let i = 1; i < xs.length; i++) pitch = Math.min(pitch, xs[i] - xs[i - 1]);
  }
  if (pitch < 6) report(id, `${where}: port pitch ${pitch.toFixed(2)} mm (< 6 mm)`);
}

// ---- item checks
let lock = {};
try { lock = JSON.parse(fs.readFileSync(IDS, 'utf8')); } catch { fail('catalog_ids.json', 'missing or unreadable'); }
const seenId = new Set(), seenName = new Set();
const byBrand = {}, byCat = {};
for (const it of CAT.items) {
  const id = it.id || '(no id)';
  if (seenId.has(id)) fail(id, 'duplicate id');
  seenId.add(id);
  if (!ID_RE.test(id)) fail(id, 'id does not match ' + ID_RE);
  if (BUILTIN.includes(id)) fail(id, 'id clashes with a built-in');
  if (/^c[a-z0-9]{1,20}$/.test(id)) fail(id, 'id looks like a custom-kit id');
  if (!BRANDS.has(it.b)) fail(id, `bad brand ${it.b}`);
  if (!DRAWS.has(it.draw)) fail(id, `bad draw ${it.draw}`);
  if (!CATS.has(it.cat)) fail(id, `bad cat ${it.cat}`);
  for (const f of ['name', 'sku', 'fam', 'pre']) if (typeof it[f] !== 'string' || !it[f]) fail(id, `missing ${f}`);
  if ((it.name || '').length > 48) fail(id, `name is ${it.name.length} chars (max 48)`);
  if (seenName.has((it.name || '').toLowerCase())) fail(id, `duplicate name ${it.name}`);
  seenName.add((it.name || '').toLowerCase());
  if ((it.pre || '').length > 13) fail(id, `pre "${it.pre}" too long`);
  if (it.note && it.note.length > 160) fail(id, `note is ${it.note.length} chars (max 160)`);
  if ('sourceUrl' in it) fail(id, 'sourceUrl must not be in catalog.js');

  // mounts
  if (!Array.isArray(it.mounts)) fail(id, 'mounts must be an array');
  const mounts = it.mounts || [];
  const stds = mounts.map((m) => m.std);
  if (new Set(stds).size !== stds.length) fail(id, 'mount std repeated');
  for (const m of mounts) {
    if (![10, 19].includes(m.std)) fail(id, `mount std ${m.std}`);
    if (!(m.h === 0.5 || (Number.isInteger(m.h) && m.h >= 1 && m.h <= 10))) fail(id, `mount h ${m.h}`);
    if (!['ears', 'kit', 'tp'].includes(m.how)) fail(id, `mount how ${m.how}`);
  }
  if (it.shelf) {
    const { w, h } = it.shelf;
    if (!(w >= 20 && w <= 440)) fail(id, `shelf w ${w}`);
    if (!(h >= 5 && h <= 400)) fail(id, `shelf h ${h}`);
  }
  if (!mounts.length && !it.shelf) fail(id, 'no mount and no shelf');

  // drawing
  if (it.draw === 'net') {
    const g = it.groups || [];
    if (g.length < 1 || g.length > 8) fail(id, `${g.length} port groups (1-8)`);
    const gids = new Set();
    let total = 0, copper = 0;
    for (const x of g) {
      if (!/^g[0-9a-z]{1,12}$/.test(x.id || '')) fail(id, `bad group id ${x.id}`);
      if (gids.has(x.id)) fail(id, `duplicate group id ${x.id}`);
      gids.add(x.id);
      if (!Number.isInteger(x.c) || x.c < 1) fail(id, `group ${x.id} count ${x.c}`);
      if (!['rj', 'sfp', 'usb', 'con', 'mini'].includes(x.t)) fail(id, `group ${x.id} type ${x.t}`);
      if (x.at != null && !['fl', 'rr', 'rl'].includes(x.at)) fail(id, `group ${x.id} place ${x.at}`);
      if (typeof x.n !== 'string' || x.n.length > 12) fail(id, `group ${x.id} name "${x.n}"`);
      total += x.c;
      if (x.t === 'rj') copper += x.c;
    }
    if (total > 96) fail(id, `${total} ports (max 96)`);
    if ((it.poeN || 0) > copper) fail(id, `poeN ${it.poeN} > ${copper} copper ports`);
    for (const m of mounts) checkLayout(id, g, m.h, m.std === 10 ? W10 : WMM, `${m.std}in ${m.h}U`, false);
    if (it.shelf) checkLayout(id, g, it.shelf.h / MMU, it.shelf.w, `shelf ${it.shelf.w}x${it.shelf.h}`,
      it.shelf.w < NARROW_SHELF);
  } else if (it.groups) fail(id, 'groups on a non-net item');
  if (it.draw === 'patch') {
    if (!Number.isInteger(it.ports) || it.ports < 1) fail(id, `patch ports ${it.ports}`);
    for (const m of mounts) if (it.ports > 24 * Math.max(1, m.h)) fail(id, `${it.ports} ports in ${m.h}U`);
    if (mounts.length && mounts.every((m) => m.std === 10) && it.ports > 12) fail(id, `${it.ports} ports on a 10in panel`);
  }
  if (it.draw === 'pdu' && !(it.so >= 1)) fail(id, 'pdu without so');
  if ((it.poeN || 0) && it.draw !== 'net') fail(id, 'poeN on a non-net item');

  byBrand[it.b] = (byBrand[it.b] || 0) + 1;
  byCat[it.cat] = (byCat[it.cat] || 0) + 1;
}
for (const [sku, id] of Object.entries(lock)) if (!seenId.has(id)) fail(id, `locked id (SKU ${sku}) missing from catalog.js`);
const bm = CAT.builtinMeta || {};
for (const k of ['mx85', 'ms150']) if (!bm[k] || !bm[k].sku) fail('builtinMeta', `${k} missing`);
if (bm.ms150 && (bm.ms150.poeN !== 48 || bm.ms150.poe !== 370)) fail('builtinMeta', 'ms150 must be poeN 48, poe 370');

// ---- report
const size = fs.statSync(CATALOG).size;
console.log(`catalog.js v${CAT.v}: ${CAT.items.length} items, ${(size / 1024).toFixed(1)} KB, ${layouts} port layouts checked`);
console.log('by brand:', Object.entries(byBrand).map(([k, v]) => `${k} ${v}`).join(', '));
console.log('by cat:  ', Object.entries(byCat).sort().map(([k, v]) => `${k} ${v}`).join(', '));
if (warns.length) console.log(`\n${warns.length} warning(s):\n  ` + warns.join('\n  '));
if (fails.length) {
  console.log(`\nFAILED: ${fails.length} problem(s):\n  ` + fails.join('\n  '));
  process.exit(1);
}
console.log('\nAll checks passed.');
