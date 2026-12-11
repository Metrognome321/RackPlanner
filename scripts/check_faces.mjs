// Validate src/static/faces.js (made by scripts/build_faces.py) against src/static/catalog.js.
// Usage: node scripts/check_faces.mjs      Exit code 1 on any failure.
// For every face: the id is in the catalogue, each catalogue port index appears exactly once,
// every element sits inside the face, no two ports overlap, port kinds match the group type,
// ports are numbered in the research's order, port PoE flags agree with the catalogue, the label
// box covers nothing but thin slot vents, LEDs tied to a port name a real port, svg() returns
// sensible SVG and paint() runs on a stub canvas without throwing.
// Lists (does not fail) shelf items whose face has a different shape from their catalogue shelf box.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const CATALOG = path.join(ROOT, 'src', 'static', 'catalog.js');
const FACES = path.join(ROOT, 'src', 'static', 'faces.js');
const SOURCE = path.join(HERE, 'faces_source.json');

const KINDS = new Set(['port', 'screen', 'led', 'ledbar', 'logo', 'vent', 'bay', 'button', 'console', 'usb',
  'outlet', 'frame', 'text', 'jack', 'slot', 'power', 'brush', 'door', 'tag', 'rocker']);
const FINISHES = new Set(['silver', 'white', 'black', 'darkgrey', 'grey']);
const EPS = 1e-6;

const fails = [];
const warns = [];
const fail = (id, msg) => fails.push(`${id}: ${msg}`);
const warn = (id, msg) => warns.push(`${id}: ${msg}`);

// ---- load both files in one sandbox, as the browser would
const ctx = { window: {}, console };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(CATALOG, 'utf8'), ctx, { filename: 'catalog.js' });
vm.runInContext(fs.readFileSync(FACES, 'utf8'), ctx, { filename: 'faces.js' });
const CAT = ctx.window.RACK_CATALOG;
const FACESET = ctx.window.RACK_FACES;
const API = ctx.window.RACK_FACE;
if (!CAT || !Array.isArray(CAT.items)) { console.error('catalog.js did not set window.RACK_CATALOG.items'); process.exit(1); }
if (!FACESET || typeof FACESET !== 'object') { console.error('faces.js did not set window.RACK_FACES'); process.exit(1); }
if (!API || typeof API.svg !== 'function' || typeof API.paint !== 'function' || typeof API.ports !== 'function') {
  console.error('faces.js did not set window.RACK_FACE.{svg, paint, ports}');
  process.exit(1);
}
const items = new Map(CAT.items.map((it) => [it.id, it]));

// ---- a stub 2D context that records calls and rejects bad numbers
function stubCtx(id) {
  let calls = 0;
  const bad = (name, args) => {
    for (const a of args) if (typeof a === 'number' && !Number.isFinite(a)) throw new Error(`${name}(${args.join(',')}) has a bad number`);
  };
  const grad = { addColorStop: (o, c) => { if (!(o >= 0 && o <= 1)) throw new Error(`colour stop ${o}`); if (typeof c !== 'string') throw new Error('colour stop colour'); } };
  const target = {
    globalAlpha: 1, fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, font: '', textAlign: 'left',
    textBaseline: 'alphabetic', lineCap: 'butt', lineJoin: 'miter',
    createLinearGradient: (...a) => { bad('createLinearGradient', a); return grad; },
    createRadialGradient: (...a) => { bad('createRadialGradient', a); return grad; },
  };
  for (const name of ['save', 'restore', 'beginPath', 'closePath', 'moveTo', 'lineTo', 'arcTo', 'arc', 'ellipse', 'rect',
    'fill', 'stroke', 'fillText', 'setLineDash', 'fillRect', 'strokeRect', 'clip', 'translate', 'scale']) {
    target[name] = (...a) => { calls++; bad(name, a); };
  }
  target.calls = () => calls;
  return target;
}

const src = JSON.parse(fs.readFileSync(SOURCE, 'utf8'));
const researched = Object.keys(src.models || {});
const overlaps = (p, q) => p.x < q.x + q.w - EPS && q.x < p.x + p.w - EPS && p.y < q.y + q.h - EPS && q.y < p.y + p.h - EPS;

// The research's port layout entries for a model on the drawn face, merged the way build_faces.py does it.
function entries(id) {
  const m = src.models[id] || {};
  const f = (src.families || {})[m.family || ''] || {};
  let lay = (m.layout ?? f.layout ?? []).slice();
  for (const e of m.extraLayout || []) {
    if (e.group && ['ports', 'sfp'].includes(e.kind)) lay = lay.filter((x) => !(x.group === e.group && ['ports', 'sfp'].includes(x.kind)));
    lay.push(e);
  }
  const faceSide = String((m.face && m.face.faceSide) || (f.face && f.face.faceSide) || 'front').toLowerCase();
  return lay.filter((e) => ['ports', 'sfp'].includes(e.kind) && e.group && (!e.side || faceSide.startsWith(String(e.side).toLowerCase())));
}

// Port order inside each group: multi-row entries go down each column (top port first) with columns
// left to right; single rows go left to right. Entries the research marks 'row-major' are skipped.
function checkOrder(id, it, P) {
  const off = {};
  let o = 0;
  for (const g of it.groups || []) { off[g.id] = o; o += g.c; }
  for (const e of entries(id)) {
    const g = (it.groups || []).find((x) => x.id === e.group);
    if (!g) { fail(id, `research layout names group ${e.group}, not in the catalogue`); continue; }
    // a group with any row-major entry is skipped whole: the order is checked across the whole group
    if (entries(id).some((x) => x.group === e.group && String(x.numbering || '').toLowerCase().includes('row-major'))) continue;
    const rows = +e.rows || 1;
    const ps = [];
    for (let j = 0; j < g.c; j++) ps.push(P.get(off[g.id] + j));
    for (let j = 0; j + 1 < ps.length; j++) {
      const a = ps[j], b = ps[j + 1];
      if (!a || !b || a.rear || b.rear) continue;
      if (rows > 1) {
        if (Math.floor(j / rows) === Math.floor((j + 1) / rows)) {
          if (!(a.y > b.y + 1) || Math.abs(a.x - b.x) > 1) fail(id, `${g.id} port ${j + 2} is not under port ${j + 1}`);
        } else if (!(b.x > a.x + 1)) fail(id, `${g.id} port ${j + 2} does not start the next column to the right`);
      } else if (!(b.x > a.x + 1)) fail(id, `${g.id} port ${j + 2} is not right of port ${j + 1}`);
    }
  }
}

// Which catalogue ports give PoE: the pc row's 4th item, else the group's poe flag (copper only).
function catPoe(it) {
  const out = [];
  for (const g of it.groups || []) {
    for (let j = 1; j <= g.c; j++) {
      const r = (g.pc || []).find((row) => j >= row[0] && j <= row[1]);
      out.push(g.t === 'rj' ? (r && r.length > 3 ? !!r[3] : !!g.poe) : false);
    }
  }
  return out;
}
let ports = 0, ghosts = 0, elements = 0;
const shapes = [];
const byFinish = {};

for (const [id, spec] of Object.entries(FACESET)) {
  const it = items.get(id);
  if (!it) { fail(id, 'not in the catalogue'); continue; }
  if (!(spec.fw > 0 && spec.fh > 0)) { fail(id, `bad face size ${spec.fw} x ${spec.fh}`); continue; }
  if (!(spec.ear >= 0)) fail(id, `bad ear ${spec.ear}`);
  if (!FINISHES.has(spec.finish)) fail(id, `bad finish ${spec.finish}`);
  byFinish[spec.finish] = (byFinish[spec.finish] || 0) + 1;
  if (!Array.isArray(spec.els)) { fail(id, 'els is not a list'); continue; }

  // the catalogue's ports: index -> group type
  const types = [];
  for (const g of it.groups || []) for (let j = 0; j < g.c; j++) types.push(g.t);
  const n = types.length;
  const seen = new Map();

  for (const e of spec.els) {
    elements++;
    if (!KINDS.has(e.k)) fail(id, `unknown element kind ${e.k}`);
    for (const f of ['x', 'y', 'w', 'h']) if (typeof e[f] !== 'number' || !Number.isFinite(e[f])) fail(id, `${e.k} has a bad ${f}`);
    if (e.w <= 0 || e.h <= 0) fail(id, `${e.k} at ${e.x},${e.y} has no size`);
    if (e.x < -EPS || e.y < -EPS || e.x + e.w > spec.fw + EPS || e.y + e.h > spec.fh + EPS) {
      fail(id, `${e.k}${e.k === 'port' ? ' ' + e.i : ''} (${e.x}, ${e.y}, ${e.w} x ${e.h}) is outside the ${spec.fw} x ${spec.fh} face`);
    }
    if (e.k === 'port') {
      ports++;
      if (e.rear) ghosts++;
      if (!Number.isInteger(e.i) || e.i < 0 || e.i >= n) { fail(id, `port index ${e.i} not in 0..${n - 1}`); continue; }
      if (seen.has(e.i)) fail(id, `port ${e.i} appears twice`);
      seen.set(e.i, e);
      const want = types[e.i] === 'rj' || types[e.i] === 'con' ? ['rj'] : types[e.i] === 'usb' || types[e.i] === 'mini' ? [types[e.i]] : ['sfp', 'qsfp'];
      if (!want.includes(e.kind)) fail(id, `port ${e.i} is ${e.kind} but its group is ${types[e.i]}`);
      if (!['up', 'down', 'left'].includes(e.tab)) fail(id, `port ${e.i} tab ${e.tab}`);
    }
    if (e.k === 'screen' && !['touch', 'lcm', 'round'].includes(e.shape)) fail(id, `screen shape ${e.shape}`);
    if (e.k === 'led' && e.p != null && !(Number.isInteger(e.p) && e.p >= 0 && e.p < n)) fail(id, `LED tied to port ${e.p}, not in 0..${n - 1}`);
  }
  for (let i = 0; i < n; i++) if (!seen.has(i)) fail(id, `port ${i} missing`);
  if (n && !(it.draw === 'net')) warn(id, `has ports but draws as ${it.draw}`);

  // no two ports overlap
  const P = [...seen.values()];
  for (let a = 0; a < P.length; a++) {
    for (let b = a + 1; b < P.length; b++) {
      const p = P[a], q = P[b];
      if (p.x < q.x + q.w - EPS && q.x < p.x + p.w - EPS && p.y < q.y + q.h - EPS && q.y < p.y + p.h - EPS) {
        fail(id, `ports ${p.i} and ${q.i} overlap`);
      }
    }
  }

  // numbering order against the research, and PoE flags against the catalogue
  checkOrder(id, it, seen);
  const cp = catPoe(it);
  for (const [i, p] of seen) {
    if (p.rear || p.kind !== 'rj') continue;
    if (!!p.poe !== cp[i]) fail(id, `port ${i} PoE is ${p.poe ? 'on' : 'off'} in the face but ${cp[i] ? 'on' : 'off'} in the catalogue`);
  }

  // the label box sits on the face and covers nothing but thin slot vents
  if (spec.lab) {
    const L = spec.lab;
    if (!(L.w > 0 && L.h > 0) || L.x < -EPS || L.y < -EPS || L.x + L.w > spec.fw + EPS || L.y + L.h > spec.fh + EPS) fail(id, 'label box is off the face');
    for (const e of spec.els) {
      if (e.k === 'vent' && e.h < 3 && !e.pat) continue;
      if (overlaps(L, e)) fail(id, `label box overlaps ${e.k}${e.k === 'port' ? ' ' + e.i + (e.rear ? ' (ghost)' : '') : ''}${e.pat ? ' (' + e.pat + ')' : ''}`);
    }
  }

  // shelf kit: the app fits the face into the shelf box, so their shapes should match
  if (it.shelf && it.shelf.w > 0 && it.shelf.h > 0) {
    const r = (spec.fw / spec.fh) / (it.shelf.w / it.shelf.h);
    if (r > 1.1 || r < 1 / 1.1) shapes.push(`${id}: face ${spec.fw} x ${spec.fh} mm, shelf box ${it.shelf.w} x ${it.shelf.h} mm (face is ${r > 1 ? r.toFixed(2) + 'x too wide' : (1 / r).toFixed(2) + 'x too narrow'} for the box)`);
  }

  // ports() agrees with the elements
  const list = API.ports(spec);
  if (!Array.isArray(list) || list.length !== n) fail(id, `ports() gave ${list && list.length} ports, catalogue has ${n}`);
  else if (list.some((p, k) => p.i !== k || !['rj', 'sfp', 'qsfp', 'usb', 'mini'].includes(p.kind))) fail(id, 'ports() is not sorted 0..n-1 with kinds');

  // svg() for an idle face and a busy one
  const busy = { used: [...Array(n).keys()].filter((i) => i % 3 === 0), hot: n ? n - 1 : null, poeOff: [1, 4], label: 'Core <switch> & "test"' };
  for (const state of [{}, busy]) {
    let s;
    try { s = API.svg(spec, state); } catch (err) { fail(id, `svg() threw ${err.message}`); continue; }
    if (typeof s !== 'string' || !s.startsWith('<svg') || !s.endsWith('</svg>')) { fail(id, 'svg() did not return <svg>...</svg>'); continue; }
    if (!s.includes(`viewBox="0 0 ${+spec.fw.toFixed(2)} ${+spec.fh.toFixed(2)}"`)) fail(id, 'svg() viewBox is not 0 0 fw fh');
    if (!s.includes('preserveAspectRatio="none"')) fail(id, 'svg() lacks preserveAspectRatio="none"');
    if (/NaN|undefined|Infinity/.test(s)) fail(id, 'svg() contains NaN/undefined/Infinity');
    const opens = (s.match(/<(svg|defs|linearGradient|radialGradient|pattern|g)\b/g) || []).length;
    const closes = (s.match(/<\/(svg|defs|linearGradient|radialGradient|pattern|g)>/g) || []).length;
    if (opens !== closes) fail(id, `svg() has ${opens} container tags opened and ${closes} closed`);
    if (/<[^>]*<|"\s*"[a-z]/.test(s.replace(/<\/?[a-zA-Z][^<>]*>/g, ''))) fail(id, 'svg() has stray markup');
    if (/<text[^>]*>[^<]*[<>&"][^<]*<\/text>/.test(s) && !/&(amp|lt|gt|quot|#39);/.test(s)) fail(id, 'label text not escaped');
    // every url(#id) must point at a definition in the same SVG
    for (const m of s.matchAll(/url\(#([^)]+)\)/g)) if (!s.includes(`id="${m[1]}"`)) fail(id, `svg() refers to missing #${m[1]}`);
  }

  // paint() on a stub canvas
  for (const state of [{}, busy]) {
    const c = stubCtx(id);
    try { API.paint(c, spec, state, 4); } catch (err) { fail(id, `paint() threw ${err.message}`); continue; }
    if (c.calls() < 5) fail(id, 'paint() drew almost nothing');
  }
}

// ---- faces made from numbers (make): every patch panel and PDU the catalogue and the app's own kit can have
{
  const inside = (e, s) => e.x >= -EPS && e.y >= -EPS && e.x + e.w <= s.fw + EPS && e.y + e.h <= s.fh + EPS && e.w > 0 && e.h > 0;
  const fh = (h) => h * 44.45 - 0.75;
  const cases = [];
  for (const [fw, max] of [[236, 12], [450, 24]]) for (let n = 1; n <= max; n++) cases.push(['patch', { fw, fh: fh(1), n, perRow: max }]);
  for (let n = 25; n <= 48; n++) cases.push(['patch', { fw: 450, fh: fh(2), n, perRow: 24 }]);
  for (const fw of [236, 450]) for (const t of ['uk', 'c13', 'dc']) for (let n = 1; n <= 24; n++)
    for (const sw of [0, 1]) cases.push(['pdu', { fw, fh: fh(1), n, t, sw, surge: n % 2, c19: t === 'c13' ? n % 3 : 0 }]);
  cases.push(['pdu', { fw: 450, fh: fh(2), n: 16, t: 'uk', sw: 1, surge: 1 }]);
  let made = 0;
  for (const [kind, o] of cases) {
    const id = `make(${kind}, ${JSON.stringify(o)})`, spec = API.make(kind, o);
    if (!spec || spec.fw !== o.fw || spec.fh !== o.fh) { fail(id, 'wrong size or nothing made'); continue; }
    made++;
    for (const e of spec.els) {
      if (!KINDS.has(e.k)) fail(id, `unknown element ${e.k}`);
      if (!inside(e, spec)) fail(id, `${e.k} ${JSON.stringify(e)} is off the face`);
    }
    const ps = spec.els.filter((e) => e.k === 'port');
    if (kind === 'patch') {
      if (ps.length !== o.n || API.ports(spec).some((p, k) => p.i !== k)) fail(id, 'ports are not 0..n-1');
      for (let a = 0; a < ps.length; a++) for (let b = a + 1; b < ps.length; b++) if (overlaps(ps[a], ps[b])) fail(id, `ports ${a} and ${b} overlap`);
      if (spec.els.filter((e) => e.k === 'tag').length !== o.n) fail(id, 'one label strip per port');
      // the left end stays clear for the name on a full panel
      if (Math.min(...ps.map((p) => p.x)) < 25) fail(id, `first port starts at ${Math.min(...ps.map((p) => p.x)).toFixed(1)} mm: no room for the name`);
    } else {
      const so = spec.els.filter((e) => e.k === 'outlet' || e.k === 'power');
      if (so.length !== o.n || ps.length) fail(id, `${so.length} sockets for ${o.n}`);
      for (let a = 0; a < so.length; a++) for (let b = a + 1; b < so.length; b++) if (overlaps(so[a], so[b])) fail(id, `sockets ${a} and ${b} overlap`);
      if (!!o.sw !== spec.els.some((e) => e.k === 'rocker')) fail(id, 'switch shown wrongly');
    }
    for (const state of [{}, { used: [0, 2], hot: 1, tags: { 0: '#8e44ad', 3: '#2a7de1' } }]) {
      let s;
      try { s = API.svg(spec, state); } catch (err) { fail(id, `svg() threw ${err.message}`); continue; }
      if (/NaN|undefined|Infinity/.test(s)) fail(id, 'svg() contains NaN/undefined/Infinity');
      if (kind === 'patch' && state.tags && !s.includes('#8e44ad')) fail(id, 'label strip colour not drawn');
      const c = stubCtx(id);
      try { API.paint(c, spec, state, 4); } catch (err) { fail(id, `paint() threw ${err.message}`); }
    }
  }
  console.log(`make(): ${made} patch panel and PDU faces checked`);
}

// ---- coverage
const faced = new Set(Object.keys(FACESET));
const uiItems = CAT.items.filter((it) => it.id.startsWith('ui-'));
const without = researched.filter((id) => !faced.has(id));
console.log(`faces.js: ${faced.size} faces, ${elements} elements, ${ports} ports (${ghosts} not on the face, drawn as ghosts)`);
console.log(`coverage: ${faced.size} of ${uiItems.length} UniFi catalogue items, ${faced.size} of ${researched.length} researched models`);
console.log(`finishes: ${Object.entries(byFinish).map(([k, v]) => `${k} ${v}`).join(', ')}`);
if (without.length) console.log(`no face (the app draws these itself): ${without.join(', ')}`);
const noResearch = uiItems.filter((it) => !researched.includes(it.id)).map((it) => it.id);
if (noResearch.length) console.log(`UniFi items with no research: ${noResearch.join(', ')}`);
if (warns.length) { console.log(`\n${warns.length} warning(s):`); for (const w of warns) console.log('  ' + w); }
if (shapes.length) {
  console.log(`\n${shapes.length} shelf item(s) whose face is not the shape of its shelf box (draw these with the aspect kept, centred in the box):`);
  for (const w of shapes) console.log('  ' + w);
}
if (fails.length) {
  console.log(`\n${fails.length} failure(s):`);
  for (const f of fails.slice(0, 200)) console.log('  ' + f);
  if (fails.length > 200) console.log(`  ... and ${fails.length - 200} more`);
  process.exit(1);
}
console.log('\nAll checks passed.');
