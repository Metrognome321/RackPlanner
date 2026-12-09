// rack3d.js: a 3D view of the comms racks, drawn with Three.js.
// Renders on demand only (no idle animation loop). All sizes are in millimetres.
//
// Rack coordinates (per rack): x right across the rail frame from the front-left rail,
// y up from the bottom of U1, z BACK from the front rail plane. Three.js wants z towards
// the viewer, so every rack z is negated when placed (front of the rack faces +z).
import * as THREE from './vendor/three-0.187.0.min.js';
import { OrbitControls } from './vendor/three-0.187.0.min.js';

const U = 44.45;                 // one rack unit
const GAP = 60;                  // space between neighbouring cabinets
const PX_PER_MM = 4;             // face texture resolution
const PX_PLAIN = 2;              // plain faces (blanks, vents, managers...) need less
const SHELF_T = 2.5;             // shelf plate thickness
const SHELF_LIP = 8;             // height of a shelf's front lip
const TAG_LIFT = 110;            // gap between a cabinet's top and its name tag (keeps the depth-tested tag clear of the top edge)
const MAX_TEX = 2048;            // widest face texture
const FONT = '"IBM Plex Sans Condensed", "Arial Narrow", sans-serif';
const STATUS = { keep: '#8d8c86', maybe: '#f0a81c', remove: '#e0262f', new: '#3aa845' };
const CYAN = '#3ad1ff';
const LED = '#2fe3a0';
// Direction from the target to the camera for each preset.
const VIEWS = { front: [0, 0, 1], rear: [0, 0, -1], left: [-1, 0, 0], right: [1, 0, 0], iso: [-0.36, 0.36, 1] };   // iso kept fairly frontal so the left post hides less of each label
const ACTIVE = new Set(['switch', 'mx', 'net', 'server', 'ups', 'fibre']);
const PLAIN = new Set(['blank', 'vent', 'mgr', 'hook', 'brush', 'shelf']);
// face parts a name may never cover, even when there's no free spot (the same list as the 2D view's)
const PORTISH = new Set(['port', 'frame', 'usb', 'bay', 'outlet', 'power', 'jack', 'slot', 'door', 'rocker', 'tag', 'text']);

/** True if this browser can give us a WebGL2 context (Three.js 0.187 needs WebGL2). */
export function supported() {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2');
    if (!gl || (gl.isContextLost && gl.isContextLost())) return false;
    gl.getExtension('WEBGL_lose_context')?.loseContext();   // free the throwaway context
    return true;
  } catch { return false; }
}

// ---------------------------------------------------------------- canvas painting

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(2, Math.round(w)); c.height = Math.max(2, Math.round(h));
  return c;
}

/** A line of text on a canvas (rack names, U numbers). */
function paintText(text, px, fg, bg, weight = 600) {
  const font = `${weight} ${px}px ${FONT}`;
  const probe = makeCanvas(2, 2).getContext('2d');
  probe.font = font;
  const c = makeCanvas(probe.measureText(text).width + px * 0.9, px * 1.45);
  const g = c.getContext('2d');
  if (bg) { g.fillStyle = bg; g.beginPath(); g.roundRect(0, 0, c.width, c.height, c.height * 0.22); g.fill(); }
  g.font = font; g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, c.width / 2, c.height / 2 + px * 0.05);
  return c;
}

/** Soft radial glow used under the current rack. */
function paintGlow() {
  const c = makeCanvas(256, 256), g = c.getContext('2d');
  const r = g.createRadialGradient(128, 128, 8, 128, 128, 128);
  r.addColorStop(0, 'rgba(58,209,255,.55)'); r.addColorStop(0.55, 'rgba(58,209,255,.12)'); r.addColorStop(1, 'rgba(58,209,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 256, 256);
  return c;
}

// Small seeded random so bristles and the like look the same on every rebuild.
function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

/**
 * A lead's path through its route points (mm) with each corner rounded: straight runs joined by curves of up to
 * LEAD_BEND mm radius (a patch cable bends gently, it doesn't kink). A curve takes at most half of each run it
 * shares with another corner, and keeps the first and last few mm straight so the plugs stay square to the port.
 */
const LEAD_BEND = 40, PLUG_STRAIGHT = 14;
function leadCurve(pts) {
  // drop points the route runs straight through or doubles back at (a fold would crease the tube)
  const q = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    const u = pts[i].clone().sub(q[q.length - 1]), v = pts[i + 1].clone().sub(pts[i]);
    if (u.lengthSq() < 1e-6 || v.lengthSq() < 1e-6 || Math.abs(u.normalize().dot(v.normalize())) > 0.999) continue;
    q.push(pts[i]);
  }
  q.push(pts[pts.length - 1]); pts = q;
  const path = new THREE.CurvePath();
  if (pts.length === 2) { path.add(new THREE.LineCurve3(pts[0], pts[1])); return path; }
  const n = pts.length, len = i => pts[i].distanceTo(pts[i + 1]);
  // how much of run i (from pts[i] to pts[i+1]) the curve at each end may use
  const room = i => {
    const L = len(i), ends = (i === 0 ? 1 : 0) + (i === n - 2 ? 1 : 0), corners = 2 - ends;
    return Math.max(0, (L - ends * Math.min(PLUG_STRAIGHT, L * 0.35)) / Math.max(1, corners));
  };
  let at = pts[0].clone();
  for (let i = 1; i < n - 1; i++) {
    const p = pts[i], a = pts[i - 1], b = pts[i + 1];
    const da = a.clone().sub(p), db = b.clone().sub(p), la = da.length(), lb = db.length();
    da.normalize(); db.normalize();
    const turn = Math.acos(Math.min(1, Math.max(-1, -da.dot(db))));   // 0 = straight on
    // the distance back from the corner where the curve starts, for a bend of LEAD_BEND radius
    let t = turn < 0.02 ? 0 : LEAD_BEND * Math.tan(turn / 2);
    t = Math.min(t, room(i - 1), room(i), la, lb);
    if (t < 0.5) { path.add(new THREE.LineCurve3(at, p.clone())); at = p.clone(); continue; }
    const s = p.clone().addScaledVector(da, t), e = p.clone().addScaledVector(db, t);
    if (at.distanceTo(s) > 0.01) path.add(new THREE.LineCurve3(at, s));
    path.add(new THREE.QuadraticBezierCurve3(s, p.clone(), e));
    at = e;
  }
  if (at.distanceTo(pts[n - 1]) > 0.01) path.add(new THREE.LineCurve3(at, pts[n - 1].clone()));
  return path;
}

/**
 * A lead straight between two nearby ports: out of each plug, then one smooth S-curve (or a hanging loop when the
 * ports are level) between them, as a real patch cable hangs. `out` is the first route point after a, which says
 * which way the plug faces.
 */
function hangCurve(a, b, out) {
  const dir = new THREE.Vector3(0, 0, Math.sign(out.z - a.z) || 1);
  const gap = a.distanceTo(b), k = Math.max(18, gap * 0.3), plug = Math.min(PLUG_STRAIGHT, gap * 0.2);
  const a1 = a.clone().addScaledVector(dir, plug), b1 = b.clone().addScaledVector(dir, plug);
  // level ports: the loop sags a little below them
  const sag = Math.abs(a.y - b.y) < 1 ? new THREE.Vector3(0, -Math.max(20, gap * 0.25), 0) : new THREE.Vector3();
  const path = new THREE.CurvePath();
  path.add(new THREE.LineCurve3(a, a1));
  path.add(new THREE.CubicBezierCurve3(a1, a1.clone().addScaledVector(dir, k).add(sag), b1.clone().addScaledVector(dir, k).add(sag), b1));
  path.add(new THREE.LineCurve3(b1, b));
  return path;
}

/** Ports to draw when the unit has none listed, so faces don't look bare. */
function defaultPorts(d, w, h) {
  let n = d === 'patch' ? 24 : d === 'switch' ? (w > 300 ? 24 : 8) : d === 'fibre' ? 12 : (d === 'mx' || d === 'net') ? Math.min(8, Math.floor(w / 30)) : 0;
  if (!n || h < 14) return [];
  const pw = d === 'fibre' ? 9 : 12, ph = Math.min(d === 'patch' ? 16 : 10, h * 0.4), pitch = pw + 2.5;
  while (n > 1 && n * pitch > w * 0.72) n--;
  const x0 = w - 8 - n * pitch, y = (h - ph) / 2;
  return Array.from({ length: n }, (_, i) => ({ x: x0 + i * pitch + (i >= n / 2 && n > 6 ? -3 : 0), y, w: pw, h: ph }));
}

/**
 * The 3D relief of a face, in face mm (x from the face's left edge, y up from its bottom): openings cut into it
 * (holes: RJ45 jacks with their latch notch, SFP cages, USB, slots, pinholes, rack-ear slots), and parts that stand
 * proud (glass over screens, buttons, LED lenses). Each hole gets a real cavity behind the face, so a port reads as
 * a socket you can see into rather than a painted rectangle. Uses the same geometry as faces.js draws, so the
 * painted rim lines up with the opening.
 */
function reliefOf(u, w, h) {
  const out = { holes: [], lens: [], glass: [], knobs: [], earL: 0, earR: 0 };
  const hole = (x, y, hw, hh, kind, dep, pins) => { if (hw > 0.4 && hh > 0.4) out.holes.push({ x, y, w: hw, h: hh, kind, dep, pins: pins || '' }); };
  // An RJ45 opening: wider than tall (on its side when the jack is turned), the latch notch on the tab side and the
  // contacts opposite it (pins 'b' bottom, 't' top).
  const rj = (x, y, jw, jh, tab, dep = 12) => {
    const side = tab === 'left', ow = side ? jw * 0.62 : jw * 0.74, oh = side ? jh * 0.74 : jh * 0.62;
    const ox = x + (jw - ow) / 2, oy = y + (jh - oh) / 2 + (side ? 0 : (tab === 'up' ? -1 : 1) * jh * 0.04);
    hole(ox, oy, ow, oh, 'rj', dep, side ? '' : tab === 'up' ? 'b' : 't');
    const nw = (side ? oh : ow) * 0.38, nh = (side ? jw : jh) * 0.13;
    if (side) hole(ox - nh + 0.05, oy + (oh - nw) / 2, nh, nw, 'rj', dep);
    else if (tab === 'up') hole(ox + (ow - nw) / 2, oy + oh - 0.05, nw, nh, 'rj', dep);
    else hole(ox + (ow - nw) / 2, oy - nh + 0.05, nw, nh, 'rj', dep);
  };
  const FS = typeof window !== 'undefined' && window.RACK_FACES && u.faceId && window.RACK_FACES[u.faceId];
  const used = new Set((u.ports || []).filter(p => p.used).map(p => p.i));
  if (FS && u.fbox) {
    const b = u.fbox, k = b.s, X = v => b.x0 + v * k, Y = v => b.y0 + v * k;
    for (const e of FS.els || []) {
      if (e.rear) continue;                               // on the back panel, not this face
      const x = X(e.x), y = Y(e.y), ew = e.w * k, eh = e.h * k;
      if (e.k === 'port') {
        if (e.kind === 'rj') rj(x, y, ew, eh, e.tab);
        else if (e.kind === 'usb' || e.kind === 'mini') hole(x + ew * 0.06, y + eh * 0.1, ew * 0.88, eh * 0.8, 'usb', 8);
        else if (!used.has(e.i)) {                        // an empty cage (a module in it stays painted)
          const side = e.tab === 'left', ix = (side ? 1.2 : 0.95) * k, iy = (side ? 0.95 : 1.15) * k;
          hole(x + ix, y + iy, ew - 2 * ix, eh - 2 * iy, 'sfp', e.kind === 'qsfp' ? 26 : 22);
        }
      } else if (e.k === 'console' || e.k === 'jack') rj(x, y, ew, eh, e.tab || 'up');
      else if (e.k === 'usb') hole(x, y, ew, eh, 'usb', 8);
      else if (e.k === 'slot') hole(x, y, ew, eh, 'slot', 3);
      else if (e.k === 'button') { if (e.shape === 'pin') hole(x, y, ew, eh, 'slot', 2.5); else out.knobs.push({ x, y, w: ew, h: eh, t: 1.4 }); }
      else if (e.k === 'led') out.lens.push({ x, y, w: ew, h: eh, t: 0.9 });
      else if (e.k === 'screen') out.glass.push({ x, y, w: ew, h: eh, t: 0.6 });
    }
    // Rack ears: flanges either side of the face (fw excludes them), reaching out over the rails. Only for a face
    // drawn at its real size across the rack opening, not kit shrunk onto a shelf or a bracket.
    const ek = (+FS.ear || 0) * k;
    if (ek > 4 && !u.onShelf && k > 0.98 && FS.fw * k > w * 0.9) { out.earL = out.earR = ek; out.fx0 = b.x0; out.fx1 = b.x0 + FS.fw * k; }
    return out;
  }
  // Kit without a researched face: the ports paintFace draws.
  const d = u.draw, ports = (u.ports && u.ports.length) ? u.ports : defaultPorts(d, w, h);
  for (const p of ports) {
    if (!(p.w > 0 && p.h > 0)) continue;
    if (p.sfp) { if (!p.used) hole(p.x + p.w * 0.12, p.y + p.h * 0.18, p.w * 0.76, p.h * 0.64, 'sfp', 22); }
    else if (d === 'fibre') { hole(p.x + p.w * 0.18, p.y + p.h * 0.3, p.w * 0.25, p.h * 0.4, 'slot', 6); hole(p.x + p.w * 0.57, p.y + p.h * 0.3, p.w * 0.25, p.h * 0.4, 'slot', 6); }
    else { hole(p.x + p.w * 0.16, p.y + p.h * 0.14, p.w * 0.68, p.h * 0.56, 'rj', 12, 'b'); hole(p.x + p.w * 0.36, p.y + p.h * 0.66, p.w * 0.28, p.h * 0.16, 'rj', 12); }
  }
  if (d === 'ups') { const lw = Math.min(60, w * 0.18), lh = Math.min(18, h * 0.4); out.glass.push({ x: w * 0.06, y: (h - lh) / 2, w: lw, h: lh, t: 0.6 }); }
  return out;
}

/** The face's alpha: white, with the openings punched out (alphaTest drops them, showing the cavity behind). */
function paintAlpha(u, w, h, holes) {
  const s = Math.min(PLAIN.has(u.draw) ? PX_PLAIN : PX_PER_MM, MAX_TEX / w, MAX_TEX / h);
  const c = makeCanvas(w * s, h * s), g = c.getContext('2d'), H = c.height;
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, H);
  g.fillStyle = '#000';
  for (const o of holes) {
    const r = o.kind === 'ear' || o.kind === 'usb' ? Math.min(o.w, o.h) / 2 * s : o.kind === 'slot' ? Math.min(o.w, o.h) / 2 * s : 0.3 * s;
    g.beginPath(); g.roundRect(o.x * s, H - (o.y + o.h) * s, o.w * s, o.h * s, r); g.fill();
  }
  return c;
}

/** An RJ45's back wall: the 8 gold contacts along one edge ('b' bottom or 't' top). */
function paintPins(edge) {
  const c = makeCanvas(64, 40), g = c.getContext('2d');
  g.fillStyle = '#0b0d10'; g.fillRect(0, 0, 64, 40);
  if (edge) { g.fillStyle = '#c9a54a'; for (let i = 0; i < 8; i++) g.fillRect(9 + i * 6.2, edge === 'b' ? 27 : 4, 2.4, 9); }
  return c;
}

/**
 * Paint a unit's faceplate. w, h are the face size in mm; ports are in mm from the
 * face's bottom-left corner. Returns a canvas at up to 4 px per mm (2 for plain faces).
 * Nothing here may depend on u.id: identical faces share one cached texture.
 */
function paintFace(u, w, h) {
  const s = Math.min(PLAIN.has(u.draw) ? PX_PLAIN : PX_PER_MM, MAX_TEX / w, MAX_TEX / h);
  const c = makeCanvas(w * s, h * s), g = c.getContext('2d'), H = c.height;
  const R = (x, y, rw, rh) => [x * s, H - (y + rh) * s, rw * s, rh * s];   // mm (y up) -> canvas rect
  const rect = (col, x, y, rw, rh) => { g.fillStyle = col; g.fillRect(...R(x, y, rw, rh)); };
  const dot = (col, x, y, r) => { g.fillStyle = col; g.beginPath(); g.arc(x * s, H - y * s, r * s, 0, Math.PI * 2); g.fill(); };
  const d = u.draw;

  // Faceplate: the same dark grey gradient as the 2D view, with a lit top edge.
  const gr = g.createLinearGradient(0, 0, 0, H);
  gr.addColorStop(0, '#303135'); gr.addColorStop(1, '#1c1d20');
  g.fillStyle = gr; g.fillRect(0, 0, c.width, H);
  rect('rgba(255,255,255,.10)', 0, h - 0.7, w, 0.7);
  rect('rgba(0,0,0,.6)', 0, 0, w, 0.7);

  const ports = (u.ports && u.ports.length) ? u.ports : defaultPorts(d, w, h);
  // A drawn front panel (faces.js), placed where the page puts it: the same picture as the 2D view.
  const FS = typeof window !== 'undefined' && window.RACK_FACES && window.RACK_FACE && u.faceId && window.RACK_FACES[u.faceId];
  if (FS && u.fbox) {
    const b = u.fbox;
    g.save(); g.translate(b.x0 * s, H - (b.y0 + FS.fh * b.s) * s);
    window.RACK_FACE.paint(g, FS, { used: ports.filter(p => p.used).map(p => p.i), hot: null, poeOff: u.poeOff || [], tags: u.tags || {}, labs: u.labs || {} }, s * b.s);
    g.restore();
    const text = String(u.label || u.model || '').trim();
    // keep the name off everything drawn on the face (ports, screens, LEDs, buttons, vents...), not just the ports
    // (a port that isn't on this face is drawn as a dashed ghost where its lead ends, so it counts as a port)
    const obs = FS.els.map(e => ({ x: b.x0 + e.x * b.s, y: b.y0 + e.y * b.s, w: e.w * b.s, h: e.h * b.s, k: e.rear ? 'port' : e.k }));
    if (text) paintLabel(g, text, w, h, s, obs);
    const sc = u.status === 'keep' ? null : STATUS[u.status];
    if (sc) { const lw = Math.max(2, 1.1 * s); g.strokeStyle = sc; g.lineWidth = lw; if (u.status === 'maybe') g.setLineDash([4 * s, 2.5 * s]); g.strokeRect(lw / 2, lw / 2, c.width - lw, H - lw); g.setLineDash([]); }
    return c;
  }
  const rand = rng([...`${d}|${Math.round(w)}`].reduce((a, ch) => a * 31 + ch.charCodeAt(0), 7));

  if (d === 'mgr') {                     // horizontal manager: fingers over a dark channel
    rect('#0a0b0d', 3, h * 0.18, w - 6, h * 0.64);
    const n = Math.max(3, Math.floor(w / 26)), p = (w - 6) / n;
    for (let i = 0; i < n; i++) rect('#3a3c41', 3 + i * p + p * 0.22, h * 0.1, p * 0.56, h * 0.8);
  } else if (d === 'hook') {             // cable tidy plate: solid plate with D-ring hooks
    const n = u.hooks || (w < 300 ? 3 : 5), p = w / n, rh = Math.min(h * 0.72, 36), rw = Math.min(p * 0.5, 30);
    g.strokeStyle = '#6a6e76'; g.lineWidth = Math.max(1.5, 2.6 * s);
    for (let i = 0; i < n; i++) { const cx = (i + 0.5) * p, cy = h / 2; g.beginPath(); g.ellipse(cx * s, H - cy * s, rw / 2 * s, rh / 2 * s, 0, 0.15 * Math.PI, 0.85 * Math.PI, true); g.stroke(); }
  } else if (d === 'brush') {            // brush strip
    rect('#060708', 3, h * 0.3, w - 6, h * 0.4);
    g.strokeStyle = '#2c2e33'; g.lineWidth = Math.max(1, 0.25 * s); g.beginPath();
    for (let x = 4; x < w - 4; x += 0.9) {
      const y0 = h * 0.3 + rand() * 2, y1 = h * 0.7 - rand() * 2;
      g.moveTo(x * s, H - y0 * s); g.lineTo((x + rand() - 0.5) * s, H - y1 * s);
    }
    g.stroke(); rect('#000', 3, h * 0.495, w - 6, 0.5);
  } else if (d === 'vent') {             // perforated blank
    for (let y = 5, row = 0; y < h - 4; y += 3.6, row++)
      for (let x = 8 + (row % 2) * 1.8; x < w - 8; x += 3.6) dot('#08090b', x, y, 1.05);
  } else if (d === 'pdu') {              // UK sockets (BS 1363)
    const n = Math.max(1, Math.floor((w - 30) / 44)), sh = Math.min(h - 8, 32), sw = Math.min(34, sh * 1.05);
    const x0 = (w - n * 44) / 2 + 5;
    g.strokeStyle = '#9a9ca2'; g.lineWidth = Math.max(1, 0.6 * s);
    for (let i = 0; i < n; i++) {
      const [x, y, rw, rh] = R(x0 + i * 44, (h - sh) / 2, sw, sh);
      g.fillStyle = '#e7e6e1'; g.beginPath(); g.roundRect(x, y, rw, rh, 2 * s); g.fill();
      const cx = x0 + i * 44 + sw / 2, cy = h / 2;
      rect('#1a1b1e', cx - 1.2, cy + sh * 0.12, 2.4, sh * 0.22);           // earth
      rect('#1a1b1e', cx - sw * 0.33, cy - sh * 0.22, sw * 0.2, 2.2);      // live
      rect('#1a1b1e', cx + sw * 0.13, cy - sh * 0.22, sw * 0.2, 2.2);      // neutral
    }
  } else if (d === 'ups') {              // blank LCD, buttons and a vent grille
    const lw = Math.min(60, w * 0.18), lh = Math.min(18, h * 0.4);
    rect('#0b2a36', w * 0.06, (h - lh) / 2, lw, lh);
    rect('rgba(58,209,255,.10)', w * 0.06 + 1.5, (h - lh) / 2 + 1.5, lw - 3, lh - 3);
    for (let i = 0; i < 3; i++) dot('#55585e', w * 0.06 + lw + 8 + i * 9, h / 2, 2.4);
    for (let x = w * 0.45; x < w - 12; x += 5) rect('#101114', x, h * 0.2, 2.2, h * 0.6);
  } else if (d === 'server') {           // drive bays
    const rows = h > 60 ? 2 : 1, bh = (h - 8) / rows - 2, bw = Math.min(24, w * 0.12);
    for (let r = 0; r < rows; r++)
      for (let x = w * 0.4; x + bw < w - 8; x += bw + 2) {
        rect('#45484e', x, 4 + r * (bh + 2), bw, bh); rect('#141518', x + 1, 5 + r * (bh + 2), bw - 2, bh - 2);
        dot('#2a8f6a', x + bw - 3, 4 + r * (bh + 2) + bh - 3, 0.8);
      }
  } else if (d === 'blank' || d === 'shelf') {
    if (w > 100 && h > 10) for (const x of [6, w - 6]) dot('#0e0f11', x, h / 2, 1.6);
  }

  // Ports: light grey RJ45s, white keystones, darker SFP cages; ones with a lead go cyan.
  for (const p of ports) {
    if (!(p.w > 0 && p.h > 0)) continue;
    if (p.sfp) {
      rect(p.used ? CYAN : '#6c7077', p.x, p.y, p.w, p.h);
      rect('#0e0f12', p.x + p.w * 0.12, p.y + p.h * 0.18, p.w * 0.76, p.h * 0.64);
    } else if (d === 'fibre') {
      rect(p.used ? CYAN : '#2f6fd6', p.x, p.y, p.w, p.h);
      rect('#0e0f12', p.x + p.w * 0.18, p.y + p.h * 0.3, p.w * 0.25, p.h * 0.4);
      rect('#0e0f12', p.x + p.w * 0.57, p.y + p.h * 0.3, p.w * 0.25, p.h * 0.4);
    } else {
      rect(p.used ? CYAN : d === 'patch' ? '#ecebe6' : '#b9bcc2', p.x, p.y, p.w, p.h);
      rect('#141518', p.x + p.w * 0.16, p.y + p.h * 0.14, p.w * 0.68, p.h * 0.56);
      rect('#141518', p.x + p.w * 0.36, p.y + p.h * 0.66, p.w * 0.28, p.h * 0.16);   // latch notch
    }
  }

  if (ACTIVE.has(d) && w > 40 && h > 14) {
    g.shadowColor = LED; g.shadowBlur = 2.5 * s;
    dot(LED, w - 5, h - 5, 1.3);
    g.shadowBlur = 0;
  }

  const text = String(u.label || u.model || '').trim();
  if (text) paintLabel(g, text, w, h, s, ports);

  // Status frame on the face, matching the 2D view's colours.
  const sc = u.status === 'keep' ? null : STATUS[u.status];
  if (sc) {
    const lw = Math.max(2, 1.1 * s);
    g.strokeStyle = sc; g.lineWidth = lw;
    if (u.status === 'maybe') g.setLineDash([4 * s, 2.5 * s]);
    g.strokeRect(lw / 2, lw / 2, c.width - lw, H - lw);
    g.setLineDash([]);
  }
  return c;
}

/** White label on a near-black pill, kept small and clear of what's drawn on the face (obs: boxes in mm, y up from
 *  the bottom, with k = the face element kind if it comes from a drawn front panel). It goes in the leftmost free
 *  spot, trying the middle of the face, then above and below it; vents, then everything but the ports, may be
 *  covered if nothing else is free. */
function paintLabel(g, text, w, h, s, obs) {
  const margin = 3, left = w > 150 ? 9 : margin;    // start a little in from the left post
  const fs0 = Math.min(h * 0.2, 7.5), fsMin = Math.min(fs0, 3.5);
  const measure = (t, f) => { g.font = `600 ${f * s}px ${FONT}`; return g.measureText(t).width / s + f * 1.1; };
  const gapsIn = (list, y0, y1) => {
    const iv = list.filter(p => p.w > 0 && p.h > 0 && p.y < y1 && p.y + p.h > y0).map(p => [p.x - 1.5, p.x + p.w + 1.5]).sort((a, b) => a[0] - b[0]);
    const gaps = []; let at = left;
    for (const [a, b] of iv) { if (a > at) gaps.push([at, a]); at = Math.max(at, b); }
    if (w - margin > at) gaps.push([at, w - margin]);
    return gaps;
  };
  const tiers = [obs, obs.filter(o => o.k !== 'vent' && o.k !== 'brush'), obs.filter(o => !o.k || PORTISH.has(o.k))];
  let spot = null;
  find: for (const list of tiers)
    for (let fs = fs0; fs >= fsMin - 0.01; fs *= 0.85) {
      const pw = measure(text, fs), ph = fs * 1.5;
      for (const yc of [h / 2, h * 0.72, h * 0.28]) {
        const y = yc - ph / 2; if (y < 1 || y + ph > h - 1) continue;
        const gap = gapsIn(list, y - 0.8, y + ph + 0.8).find(([a, b]) => b - a >= pw);
        if (gap) { spot = { x: gap[0], y, fs, pw, room: pw }; break find; }
      }
    }
  if (!spot) {   // nowhere free: the widest gap across the middle, shrinking or shortening the name to fit
    let fs = fs0, pw = measure(text, fs);
    const ph = fs * 1.5, y = (h - ph) / 2, gaps = gapsIn(tiers[2], y, y + ph);
    let gap = gaps.find(([a, b]) => b - a >= pw) || gaps.sort((x, z) => (z[1] - z[0]) - (x[1] - x[0]))[0];
    if (!gap || gap[1] - gap[0] < 12) gap = [left, w - margin];   // a narrow gap and a shortened name beat covering ports
    const room = gap[1] - gap[0];
    if (pw > room) { fs = Math.max(Math.min(3, fs), fs * room / pw); pw = measure(text, fs); }
    while (pw > room && text.length > 2) { text = text.slice(0, -2) + '…'; pw = measure(text, fs); }
    spot = { x: gap[0], y: (h - fs * 1.5) / 2, fs, pw, room };
  }
  const { x, y, fs, pw, room } = spot, ph = fs * 1.5;
  g.fillStyle = 'rgba(8,9,11,.92)';
  g.beginPath(); g.roundRect(x * s, (h - y - ph) * s, Math.min(pw, room) * s, ph * s, ph * s / 2); g.fill();
  g.fillStyle = '#f4f4f0'; g.textBaseline = 'middle'; g.textAlign = 'left';
  g.font = `600 ${fs * s}px ${FONT}`;
  g.fillText(text, (x + fs * 0.55) * s, (h - y - ph / 2) * s + fs * 0.06 * s);
}

// ---------------------------------------------------------------- geometry helpers

/** Rack sizes with sensible fallbacks; doors and plinth follow the brief. */
function rackDims(r) {
  const rw = r.rw > 0 ? r.rw : (Number(r.std) === 10 ? 236 : 450);
  const W = Math.max(Number(r.mm) || 0, rw + 60);
  const use = r.use > 0 ? r.use : 600;
  const dep = Math.max(Number(r.dep) || 0, use + 100);
  const top = r.size * U;
  return { rw, W, use, dep, top, xL: rw / 2 - W / 2, xR: rw / 2 + W / 2, yB: -60, yT: top + 70, zF: -45, zR: dep - 45 };
}

/** Cable management parts as boxes [x0,x1,y0,y1,z0,z1]: metal and black plastic. */
function trayParts(t) {
  const out = { metal: [], plastic: [] };
  // One bad tray must not poison the rack's instanced mesh with NaN matrices.
  if (![t.x, t.w, t.y0, t.y1, t.z, t.d].every(Number.isFinite) || !(t.w > 0 && t.d > 0)) return out;
  const x0 = t.x, x1 = t.x + t.w, z0 = t.z, z1 = t.z + t.d;
  let y0 = Math.min(t.y0, t.y1), y1 = Math.max(t.y0, t.y1);
  if (t.side === 'B' || t.kind === 'bar') {          // rear lacing bar on two brackets
    if (y1 - y0 < 6) y1 = y0 + 8;
    const zm = (z0 + z1) / 2;
    out.metal.push([x0, x1, y0, y1, zm - 1.5, zm + 1.5], [x0, x0 + 5, y0, y1, z0, z1], [x1 - 5, x1, y0, y1, z0, z1]);
    return out;
  }
  if (y1 - y0 < 10) return out;
  const left = t.side === 'L';
  const inner = left ? [x1 - 3, x1] : [x0, x0 + 3];          // mounting plate on the rail side
  const outer = left ? [x0, x0 + 4] : [x1 - 4, x1];
  if (t.kind === 'rings') {
    out.plastic.push([...inner, y0, y1, z0, z1]);            // dark backing strip, bright rings
    for (let y = y0 + U; y < y1 - 5; y += 2 * U)
      out.metal.push([x0, x1, y, y + 5, z0, z0 + 4], [x0, x1, y, y + 5, z1 - 4, z1], [...outer, y, y + 5, z0, z1]);
  } else if (t.kind === 'fingers') {
    out.plastic.push([...inner, y0, y1, z0, z1]);
    for (let y = y0; y < y1 - 10; y += U)
      out.plastic.push([x0, x1, y + 7, y + U - 7, z0, z0 + 5], [x0, x1, y + 7, y + U - 7, z1 - 5, z1]);
  } else {                                                    // trough: a U channel
    const lip = left ? [x0 + t.w * 0.4, x1] : [x0, x1 - t.w * 0.4];
    out.plastic.push([...inner, y0, y1, z0, z1], [...lip, y0, y1, z0, z0 + 3], [...lip, y0, y1, z1 - 3, z1]);
  }
  return out;
}

/** Side trays from the rack's cm settings, used when the snapshot lists none for it. */
function defaultTrays(r, D) {
  const cm = r.cm || {}, out = [], z = 0, d = Math.min(150, D.use);
  const add = (side, kind, x0, x1) => { if (kind && kind !== 'none' && x1 - x0 > 15) out.push({ side, kind, x: x0, w: x1 - x0, y0: 0, y1: D.top, z, d }); };
  add('L', cm.left, D.xL + 14, -20);
  add('R', cm.right, D.rw + 20, D.xR - 14);
  if (cm.rear) out.push({ side: 'B', kind: 'bar', x: 0, w: D.rw, y0: D.top / 2, y1: D.top / 2 + 8, z: D.use + 12, d: 16 });
  return out;
}

const easeInOut = k => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);

// ---------------------------------------------------------------- mount

/**
 * Mount the 3D view into `el` (an empty div). `bridge.snapshot()` supplies the data and
 * `bridge.select(id|null)` is called on clicks. opts: { xray, showCM, view }.
 */
export function mount(el, bridge, opts = {}) {
  if (!el || !bridge || typeof bridge.snapshot !== 'function') throw new Error('rack3d.mount needs an element and a bridge with snapshot()');
  if (!supported()) throw new Error('3D not available');
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }); }
  catch { throw new Error('3D not available'); }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(0x000000, 0);                 // let the page's navy show through
  const canvas = renderer.domElement;
  canvas.style.cssText = 'display:block;width:100%;height:100%;outline:none;touch-action:none';
  el.appendChild(canvas);
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(35, 1, 40, 80000);   // near well above 5 mm so thin faces don't z-fight
  scene.add(camera);
  scene.add(new THREE.HemisphereLight(0xdcecff, 0x0b1822, 1.6));
  // Key light rides with the camera (up and to the left) so every side looks lit.
  const key = new THREE.DirectionalLight(0xffffff, 1.6);
  key.position.set(-700, 900, 300); key.target.position.set(0, 0, -1000);
  camera.add(key, key.target);
  const rim = new THREE.DirectionalLight(0x7fd8ff, 0.45);
  rim.position.set(1, 0.6, -1); scene.add(rim);

  let hovFrame = 0, hovEv = null, hovKey = '';   // port hover state (see hoverPort)
  const controls = new OrbitControls(camera, canvas);
  Object.assign(controls, { enableDamping: true, dampingFactor: 0.12, minDistance: 150, maxDistance: 20000, screenSpacePanning: true, zoomToCursor: true, maxPolarAngle: Math.PI * 0.56 });

  // Shared geometry: unit cube and plane, scaled per object.
  const BOX = new THREE.BoxGeometry(1, 1, 1), PLANE = new THREE.PlaneGeometry(1, 1);
  const shared = new Set([BOX, PLANE]);
  const std = (color, metalness, roughness, extra = {}) => new THREE.MeshStandardMaterial({ color, metalness, roughness, ...extra });
  const basic = (color, extra = {}) => new THREE.MeshBasicMaterial({ color, ...extra });
  const line = (color, opacity = 1) => new THREE.LineBasicMaterial({ color, transparent: opacity < 1, opacity });
  const dashed = color => new THREE.LineDashedMaterial({ color, dashSize: 7, gapSize: 5 });
  // Pull decals (faces, rail marks) towards the camera in the depth test so they never flicker.
  const DECAL = { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 };
  const M = {
    frame: std(0x1b1f24, 0.55, 0.5),
    rail: std(0x2d3238, 0.65, 0.42),
    hole: basic(0x06080a),
    tick: basic(0x9fb3bf, DECAL),
    panel: std(0x182027, 0.5, 0.55, { transparent: true, opacity: 0.85 }),
    glass: std(0x5fa9cc, 0.25, 0.08, { transparent: true, opacity: 0.25, depthWrite: false }),
    body: std(0x2a2b2f, 0.4, 0.5),
    ear: std(0x2a2c31, 0.55, 0.4),
    bodyUnknown: std(0x4a4e57, 0.3, 0.6, { transparent: true, opacity: 0.72 }),
    metal: std(0x9aa3ad, 0.7, 0.35),
    plastic: std(0x26282c, 0.1, 0.7),
    deep: basic(STATUS.remove, { transparent: true, opacity: 0.6, depthWrite: false }),
    glow: basic(CYAN, { transparent: true, opacity: 0.13, depthWrite: false, blending: THREE.AdditiveBlending }),
    cur: line(CYAN, 0.7),
    edge: { keep: line(0x000000, 0.55), new: line(STATUS.new), remove: line(STATUS.remove), maybe: dashed(STATUS.maybe), unknown: dashed(0xa0a6ae), sel: line(CYAN) },
  };
  // Bodies in the kit's own finish (faces.js), and the relief: cavity walls, lenses, glass, buttons.
  const FIN = { silver: std(0xb7bdc4, 0.62, 0.36), white: std(0xe6e8eb, 0.04, 0.5), black: std(0x26292d, 0.35, 0.48), darkgrey: std(0x4b5056, 0.45, 0.44), grey: std(0x787c80, 0.15, 0.62) };
  const R = {
    none: new THREE.MeshBasicMaterial({ visible: false }),
    plastic: std(0x111316, 0.05, 0.85, { side: THREE.BackSide }),
    cage: std(0x8d949c, 0.85, 0.32, { side: THREE.BackSide }),
    dark: std(0x050607, 0, 0.95, { side: THREE.BackSide }),
    lens: std(0xffffff, 0, 0.08, { transparent: true, opacity: 0.2 }),
    glass: std(0x9fd8f0, 0.1, 0.04, { transparent: true, opacity: 0.2, depthWrite: false }),
    knob: std(0x3a3f45, 0.3, 0.5),
    slot: std(0x0b0c0e, 0, 0.9),
  };
  const pinTex = {};
  for (const k of ['b', 't']) { const t = new THREE.CanvasTexture(paintPins(k)); t.colorSpace = THREE.SRGBColorSpace; pinTex[k] = t; R['pins' + k] = std(0xffffff, 0.3, 0.6, { map: t, side: THREE.BackSide }); }
  // A cavity is a box seen from inside (BackSide). Its walls by kind; the back wall (the face further from the
  // viewer: -z for kit facing the front, +z for kit facing the rear) carries the contacts.
  const cavMats = new Map();
  function cavMat(kind, rearFacing, pins) {
    const key = kind + '|' + rearFacing + '|' + pins;
    if (!cavMats.has(key)) {
      const wall = kind === 'sfp' || kind === 'usb' ? R.cage : kind === 'rj' ? R.plastic : R.dark;
      const back = kind === 'rj' && pins ? R['pins' + pins] : R.dark;
      const a = [wall, wall, wall, wall, wall, wall];
      a[rearFacing ? 4 : 5] = back;
      cavMats.set(key, a);
    }
    return cavMats.get(key);
  }
  const sharedMats = [...Object.values(M).filter(m => m.isMaterial), ...Object.values(M.edge), ...Object.values(FIN), ...Object.values(R)];

  // Textures are cached across rebuilds by key; ones not used by a rebuild are disposed.
  const texCache = new Map();
  let usedTex = new Set();
  function tex(key, paint) {
    usedTex.add(key);
    let t = texCache.get(key);
    if (!t) {
      t = new THREE.CanvasTexture(paint());
      t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso;
      texCache.set(key, t);
    }
    return t;
  }

  let content = null, buildMats = [], faceMats = [], picks = [], trayGroups = [], rackBoxes = [];
  // cut: 'all', or 'f' / 'r' to show only the front or back half: the other half's kit is left out and the
  // cabinet (frame, rails, doors, cable management) is cut through at the middle of the rails' depth.
  let cut = ['f', 'r'].includes(opts.cut) ? opts.cut : 'all';
  const cutHalf = face => cut === 'all' || (face === 'r' ? 'r' : 'f') === cut;
  /** Boxes [x0,x1,y0,y1,z0,z1] trimmed to the half on show (z measured back from the front rails). */
  function trim(list, mid) {
    if (cut === 'all') return list;
    const out = [];
    for (const [x0, x1, y0, y1, z0, z1] of list) {
      const a = cut === 'r' ? Math.max(z0, mid) : z0, b = cut === 'f' ? Math.min(z1, mid) : z1;
      if (b - a > 0.05) out.push([x0, x1, y0, y1, a, b]);
    }
    return out;
  }
  let xray = !!opts.xray, showCM = typeof opts.showCM === 'boolean' ? opts.showCM : null, lastSnapCM;
  let view = VIEWS[opts.view] ? opts.view : 'iso', rackSig = null, curId = null, dead = false, lost = false;
  let freeCam = false;      // true once the user orbits/zooms/pans away from the last preset
  let pendingFrame = null;  // framing done while el had no size, redone on the first real resize
  const bm = m => (buildMats.push(m), m);

  function setBox(o, [x0, x1, y0, y1, z0, z1]) {
    o.position.set((x0 + x1) / 2, (y0 + y1) / 2, -(z0 + z1) / 2);
    o.scale.set(Math.abs(x1 - x0) || 0.01, Math.abs(y1 - y0) || 0.01, Math.abs(z1 - z0) || 0.01);
    return o;
  }
  const boxMesh = (mat, b) => setBox(new THREE.Mesh(BOX, mat), b);
  const mtx = new THREE.Matrix4(), qi = new THREE.Quaternion(), vp = new THREE.Vector3(), vs = new THREE.Vector3();
  /** Many boxes with one material as a single instanced draw call. */
  function boxes(list, mat) {
    const im = new THREE.InstancedMesh(BOX, mat, Math.max(1, list.length));
    im.count = list.length;
    list.forEach(([x0, x1, y0, y1, z0, z1], i) => {
      vp.set((x0 + x1) / 2, (y0 + y1) / 2, -(z0 + z1) / 2);
      vs.set(Math.abs(x1 - x0) || 0.01, Math.abs(y1 - y0) || 0.01, Math.abs(z1 - z0) || 0.01);
      im.setMatrixAt(i, mtx.compose(vp, qi, vs));
    });
    im.instanceMatrix.needsUpdate = true;
    im.computeBoundingSphere();
    return im;
  }

  // ------------------------------------------------------------ cabinet

  function buildCabinet(g, r, D, isCur) {
    const { rw, xL, xR, yB, yT, zF, zR, use, top } = D;
    const P = 8, post = 26, zA = zF + 6, zB = zR - 6, yP = yB + 50, zMid = use / 2;
    const frame = [
      [xL + 3, xR - 3, yB, yP, zA + 10, zB - 10],                                       // plinth
      [xL + P, xL + P + post, yP, yT - 6, zA, zA + post], [xR - P - post, xR - P, yP, yT - 6, zA, zA + post],
      [xL + P, xL + P + post, yP, yT - 6, zB - post, zB], [xR - P - post, xR - P, yP, yT - 6, zB - post, zB],
      [xL + P, xR - P, yT - 30, yT - 6, zA, zA + post], [xL + P, xR - P, yT - 30, yT - 6, zB - post, zB],
      [xL + P, xL + P + post, yT - 30, yT - 6, zA, zB], [xR - P - post, xR - P, yT - 30, yT - 6, zA, zB],
    ];
    // Beams carrying the rails (top and bottom, front and rear) and side braces between rails.
    for (const z of [0, use - 20]) frame.push([xL + P, xR - P, top + 8, top + 22, z, z + 20], [xL + P, xR - P, yP, 0, z, z + 20]);
    for (const x of [-16, rw + 10]) frame.push([x, x + 6, top + 8, top + 22, 0, use], [x, x + 6, yP, 0, 0, use]);
    g.add(boxes(trim(frame, zMid), M.frame));

    const rails = [];
    for (const [z0, z1, fz0, fz1] of [[0, 3, 0, 22], [use - 3, use, use - 22, use]])
      rails.push([-16, 0, 0, top, z0, z1], [-16, -13, 0, top, fz0, fz1], [rw, rw + 16, 0, top, z0, z1], [rw + 13, rw + 16, 0, top, fz0, fz1]);
    g.add(boxes(trim(rails, zMid), M.rail));

    // Square mounting holes (3 per U) on the faces of all four rails, ticks every U on the front-left rail.
    const holes = [], ticks = [];
    for (let n = 1; n <= r.size; n++) {
      const b = (n - 1) * U;
      for (const k of [6.35, 22.225, 38.1]) {
        const y0 = b + k - 3.5, y1 = b + k + 3.5;
        if (!(n % 5 === 0 && k === 22.225)) holes.push([-11.5, -4.5, y0, y1, -0.4, 0]);   // number goes here
        holes.push([rw + 4.5, rw + 11.5, y0, y1, -0.4, 0], [-11.5, -4.5, y0, y1, use, use + 0.4], [rw + 4.5, rw + 11.5, y0, y1, use, use + 0.4]);
      }
    }
    for (let n = 0; n <= r.size; n++) ticks.push([-16, 0, n * U - 0.45, n * U + 0.45, -0.7, -0.4]);
    g.add(boxes(trim(holes, zMid), M.hole), boxes(trim(ticks, zMid), M.tick));
    for (let n = 5; cut !== 'r' && n <= r.size; n += 5) {
      const m = new THREE.Mesh(PLANE, bm(new THREE.MeshBasicMaterial({ map: tex(`num|${n}`, () => paintText(String(n), 72, '#bfefff', '#11161b')), toneMapped: false, ...DECAL })));
      m.position.set(-8, (n - 1) * U + U / 2, 0.8); m.scale.set(15, 10.5, 1);
      g.add(m);
    }

    // Side panels, top and doors (these fade in x-ray).
    const panels = [[xL, xL + P, yB + 2, yT - 2, zA, zB], [xR - P, xR, yB + 2, yT - 2, zA, zB], [xL, xR, yT - 6, yT, zF + 2, zR - 2]];
    const glass = [];
    const mid = (yP + yT) / 2;
    const s = Math.min(24, Math.max(10, D.W * 0.03));        // door stile width: slim on small cabinets
    for (const [z0, z1] of [[zF, zF + 4], [zR - 4, zR]]) {
      glass.push([xL + 4 + s, xR - 4 - s, yP + 2 + s, yT - 10 - s, z0, z1]);
      panels.push([xL + 4, xL + 4 + s, yP + 2, yT - 10, z0 - 1, z1 + 1], [xR - 4 - s, xR - 4, yP + 2, yT - 10, z0 - 1, z1 + 1],
        [xL + 4, xR - 4, yT - 10 - s, yT - 10, z0 - 1, z1 + 1], [xL + 4, xR - 4, yP + 2, yP + 2 + s, z0 - 1, z1 + 1]);
    }
    panels.push([xR - 4 - s * 0.75, xR - 4 - s * 0.35, mid - 80, mid + 80, zF - 10, zF - 1]);   // door handle
    g.add(boxes(trim(panels, zMid), M.panel), boxes(trim(glass, zMid), M.glass));

    // Floor glow and outline under the current rack, and a name tag above every rack.
    if (isCur) {
      const glow = new THREE.Mesh(PLANE, bm(new THREE.MeshBasicMaterial({ map: tex('glow', paintGlow), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false })));
      glow.rotation.x = -Math.PI / 2; glow.position.set(rw / 2, yB + 0.5, -(zF + zR) / 2); glow.scale.set(D.W * 2.2, D.dep * 2, 1);
      const o = 25, pts = [[xL - o, zF - o], [xR + o, zF - o], [xR + o, zR + o], [xL - o, zR + o]].map(([x, z]) => new THREE.Vector3(x, yB + 1, -z));
      g.add(glow, new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), M.cur));
    }
    const name = `${r.name || r.id}  ·  ${r.size}U ${r.std || ''}${r.std ? '"' : ''}`;
    const tc = tex(`rack|${name}|${isCur}`, () => paintText(name, 64, isCur ? CYAN : '#9fb0bb', 'rgba(6,18,27,.72)'));
    // Depth tested, so a nearer cabinet hides the tags behind it; tags float above the tops anyway.
    const tag = new THREE.Sprite(bm(new THREE.SpriteMaterial({ map: tc, transparent: true, depthWrite: false, toneMapped: false })));
    const th = Math.max(36, Math.min(60, D.W * 0.08));
    tag.scale.set(th * tc.image.width / tc.image.height, th, 1);
    tag.position.set(rw / 2, yT + TAG_LIFT + th / 2, -(zF + zR) / 2);   // centred so it shows from every side
    g.add(tag);
  }

  // ------------------------------------------------------------ units

  function buildUnit(e, u, selId) {
    const { g, D } = e;
    const x = +u.x || 0, w = +u.w, h = +u.h;
    let y = +u.y || 0;
    if (!(w > 0 && h > 0)) return;
    const onShelf = !!u.onShelf;
    // Shelf kit given at the shelf's own y (inside its plate) is lifted onto the plate.
    if (onShelf) for (const s of e.shelves) if (x < s.x1 && x + w > s.x0 && y >= s.y - 0.01 && y < s.y + SHELF_T) y = s.y + SHELF_T;
    const rear = u.face === 'r';                         // rear-rail kit, and kit on a rear shelf
    const known = u.d > 0;
    const dd = known ? +u.d : D.use * 0.6;
    // Shelf kit starts just behind the shelf's lip (front, or rear for a rear shelf), so the two faces never share a plane.
    // lookR: the face points to the rear. Kit turned to face into the rack (inw) has its body outside its rails.
    const lookR = (u.look || u.face) === 'r', inw = !onShelf && lookR !== rear;
    const z0 = onShelf ? (rear ? D.use - 3 - dd : 3) : inw ? (rear ? D.use : -dd) : rear ? D.use - dd : 0, z1 = onShelf ? (rear ? D.use - 3 : 3 + dd) : inw ? (rear ? D.use + dd : 0) : rear ? D.use : dd;
    const sel = !!u.sel || (selId != null && u.id === selId);
    const shelf = u.draw === 'shelf';
    const fh = shelf ? Math.min(h, SHELF_LIP) : h;      // a shelf shows only its front lip
    const parts = [];
    // A shelf's plate sits at the bottom of its U and its kit stands on it, inside the shelf's own U (as in 2D).
    const yf = y;
    const FS = typeof window !== 'undefined' && window.RACK_FACES && u.faceId && window.RACK_FACES[u.faceId];
    const rel = shelf ? null : reliefOf(u, w, fh);
    const bodyMat = !known ? M.bodyUnknown : (FS && FIN[FS.finish]) || M.body;
    const fz = lookR ? z1 : z0;                          // the plane of the face, in depth from the front rails
    const toXr = (fx, fw2) => lookR ? x + w - fx - fw2 : x + fx;
    if (shelf) {
      const t = SHELF_T, zl = rear ? z1 - t : z0, zb = rear ? z0 : z1 - t;
      parts.push([x, x + w, y, y + t, z0, z1], [x, x + w, y, y + fh, zl, zl + t], [x, x + w, y, y + fh * 0.6, zb, zb + t],
        [x, x + t, y, y + 8, z0, z1], [x + w - t, x + w, y, y + 8, z0, z1]);
    } else parts.push([x, x + w, y, y + h, z0, z1]);
    // where the face has openings, the body's own front is left off so the cavities behind them show
    const cut = rel && rel.holes.length ? (() => { const a = Array(6).fill(bodyMat); a[lookR ? 5 : 4] = R.none; return a; })() : null;
    for (const b of parts) {
      const m = cut ? setBox(new THREE.Mesh(BOX, cut), b) : boxMesh(bodyMat, b);
      m.userData.unitId = u.id; g.add(m); picks.push(m);
    }
    // Rack ears: plates over the rails either side of the face, in its finish, with two mounting slots per U.
    if (rel && rel.earL && !u.ears) {
      const zA = lookR ? fz : fz - 2.5, zB = lookR ? fz + 2.5 : fz, zs = lookR ? [zB, zB + 0.3] : [zA - 0.3, zA];
      const sw = Math.min(9, rel.earL * 0.45), sh = 6.2, n = Math.max(1, Math.round(h / 44.45));
      for (const [f0, f1] of [[rel.fx0 - rel.earL, rel.fx0], [rel.fx1, rel.fx1 + rel.earR]]) {
        const X0 = toXr(f0, f1 - f0), X1 = X0 + (f1 - f0);
        const m = boxMesh(bodyMat, [X0, X1, y, y + h, zA, zB]);
        m.userData.unitId = u.id; g.add(m); picks.push(m);
        const sx = (X0 + X1) / 2 + (X0 < x ? -1 : 1) * (f1 - f0) * 0.12;   // slots sit towards the outer edge
        for (let i = 0; i < n; i++) for (const yy of [6.35, 38.1])
          e.slots.push([sx - sw / 2, sx + sw / 2, y + i * 44.45 + yy - sh / 2, y + i * 44.45 + yy + sh / 2, zs[0], zs[1]]);
      }
    }
    // Kit on a rack kit, bracket or custom ears: a black plate fills the rest of the rack width (and height) around it.
    if (u.ears && !shelf) {
      const E = u.ears, ex0 = +E.x, ex1 = ex0 + +E.w, ey0 = +E.y, ey1 = ey0 + +E.h, t = 2.5;
      const pz0 = rear ? D.use - t : 0, pz1 = rear ? D.use : t;
      for (const b of [[ex0, x, ey0, ey1], [x + w, ex1, ey0, ey1], [x, x + w, ey0, y], [x, x + w, y + h, ey1]]) {
        if (b[1] - b[0] < 0.5 || b[3] - b[2] < 0.5) continue;
        const m = boxMesh(M.ear, [b[0], b[1], b[2], b[3], pz0, pz1]);
        m.userData.unitId = u.id; g.add(m); picks.push(m);
      }
    }

    // Faceplate texture on a plane just proud of the mounting face.
    // Keyed by what is painted (not the unit id), so identical blanks, vents etc. share one texture.
    const key = `face|${u.faceId || ''}|${(u.poeOff || []).join(',')}|${JSON.stringify(u.tags || {})}|${JSON.stringify(u.labs || {})}|${u.label}|${u.model}|${u.status}|${u.draw}|${w}|${fh}|` +
      (u.ports || []).map(p => `${p.x},${p.y},${p.w},${p.h},${p.sfp ? 1 : 0}${p.used ? 1 : 0}`).join(';');
    const map = tex(key, () => paintFace(u, w, fh));
    const fm = bm(new THREE.MeshStandardMaterial({ map, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.3, roughness: 0.55, metalness: 0.2, ...DECAL }));
    faceMats.push(fm);
    if (rel && rel.holes.length) {
      fm.alphaMap = tex('alpha|' + key, () => paintAlpha(u, w, fh, rel.holes));
      fm.alphaTest = 0.5;
      // Cavities and proud parts, in rack mm. Face x runs right to left on kit facing the rear (it's seen from behind).
      const toX = (fx, fw2) => lookR ? x + w - fx - fw2 : x + fx;
      for (const o of rel.holes) {
        const X0 = toX(o.x, o.w), k2 = o.kind + '|' + (lookR ? 1 : 0) + '|' + o.pins;
        (e.cav.get(k2) || e.cav.set(k2, []).get(k2)).push([X0, X0 + o.w, yf + o.y, yf + o.y + o.h, lookR ? fz - o.dep : fz, lookR ? fz : fz + o.dep]);
      }
    }
    if (rel) for (const [list, dst] of [[rel.lens, e.lens], [rel.glass, e.glass], [rel.knobs, e.knobs]])
      for (const o of list) { const X0 = toXr(o.x, o.w); dst.push([X0, X0 + o.w, yf + o.y, yf + o.y + o.h, lookR ? fz + 0.4 : fz - 0.4 - o.t, lookR ? fz + 0.4 + o.t : fz - 0.4]); }
    const face = new THREE.Mesh(PLANE, fm);
    face.position.set(x + w / 2, yf + fh / 2, lookR ? -(z1 + 0.4) : -(z0 - 0.4));
    face.scale.set(w, fh, 1);
    if (lookR) face.rotation.y = Math.PI;              // reads correctly from behind
    face.userData.unitId = u.id; face.userData.fports = u.ports || []; face.userData.fw = w; face.userData.fh = fh;
    g.add(face); picks.push(face);

    // Edges: cyan when selected, status colour, dashed when the depth is unknown.
    const eh = shelf ? fh : h;
    const tmp = new THREE.BoxGeometry(w, eh, dd);
    const em = sel ? M.edge.sel : (u.status !== 'keep' && M.edge[u.status]) || (known ? M.edge.keep : M.edge.unknown);
    const lines = new THREE.LineSegments(new THREE.EdgesGeometry(tmp), em);
    tmp.dispose();
    lines.position.set(x + w / 2, yf + eh / 2, -(z0 + z1) / 2);
    if (lines.material.isLineDashedMaterial) lines.computeLineDistances();
    g.add(lines);
    if (sel) g.add(boxMesh(M.glow, [x - 2.5, x + w + 2.5, yf - 2.5, yf + eh + 2.5, z0 - 2.5, z1 + 2.5]));
    // Too deep: a red plate at the far end of the unit.
    if (u.deep) {
      const zb = lookR ? z0 : z1;
      g.add(boxMesh(M.deep, [x - 1, x + w + 1, yf - 1, yf + eh + 1, zb - 1.5, zb + 1.5]));
    }
  }

  // ------------------------------------------------------------ build

  function teardown() {
    if (!content) return;
    scene.remove(content);
    content.traverse(o => {
      if (o.isInstancedMesh) o.dispose();
      if (o.geometry && !shared.has(o.geometry) && !o.isSprite) o.geometry.dispose();
    });
    for (const m of buildMats) m.dispose();
    buildMats = []; faceMats = []; picks = []; trayGroups = []; rackBoxes = []; content = null;
  }

  function build() {
    const snap = bridge.snapshot() || {};
    teardown();
    usedTex = new Set();
    content = new THREE.Group();
    scene.add(content);
    if (typeof snap.showCM === 'boolean' && snap.showCM !== lastSnapCM) showCM = snap.showCM;
    lastSnapCM = snap.showCM;
    if (showCM == null) showCM = true;
    curId = snap.cur;

    const racks = (snap.racks || []).filter(r => r && r.size > 0);
    const byId = new Map();
    let cursor = 0, maxDep = 0;
    for (const r of racks) {
      const D = rackDims(r), g = new THREE.Group();
      g.position.x = cursor - D.xL;                     // cabinets side by side, left to right
      content.add(g);
      byId.set(r.id, { g, r, D, shelves: [], cav: new Map(), lens: [], glass: [], knobs: [], slots: [] });
      rackBoxes.push({ id: r.id, box: new THREE.Box3(new THREE.Vector3(cursor, D.yB, -D.zR), new THREE.Vector3(cursor + D.W, D.yT + TAG_LIFT + 60, -D.zF)) });   // framing includes the name tag
      buildCabinet(g, r, D, r.id === snap.cur);
      cursor += D.W + GAP; maxDep = Math.max(maxDep, D.dep);
    }

    const units = (snap.units || []).filter(u => u && cutHalf(u.face));
    for (const u of units) {
      const e = u?.draw === 'shelf' && byId.get(u.rack), x = +u.x || 0;
      if (e && u.w > 0) e.shelves.push({ x0: x, x1: x + +u.w, y: +u.y || 0 });   // the plate, at the bottom of its U
    }
    for (const u of units) { const e = byId.get(u?.rack); if (e) buildUnit(e, u, snap.sel); }
    // The relief, one instanced draw per kind of cavity and per proud part, per rack.
    for (const e of byId.values()) {
      for (const [k, list] of e.cav) { const [kind, rf, pins] = k.split('|'); e.g.add(boxes(list, cavMat(kind, rf === '1', pins))); }
      if (e.lens.length) e.g.add(boxes(e.lens, R.lens));
      if (e.glass.length) e.g.add(boxes(e.glass, R.glass));
      if (e.knobs.length) e.g.add(boxes(e.knobs, R.knob));
      if (e.slots.length) e.g.add(boxes(e.slots, R.slot));
    }

    // Leads: tubes along the route with every corner rounded like a real cable (see leadCurve).
    const leadMats = new Map();
    for (const l of snap.leads || []) {
      const e = byId.get(l?.rack); if (!e) continue;
      if (cut !== 'all' && Array.isArray(l.ends) && !l.ends.some(cutHalf)) continue;   // both ends in the hidden half
      const pts = [];
      for (const p of l.pts || []) {
        if (!Array.isArray(p) || p.length < 3 || !p.every(Number.isFinite)) continue;
        const v = new THREE.Vector3(p[0], p[1], -p[2]);
        if (!pts.length || pts[pts.length - 1].distanceTo(v) > 0.5) pts.push(v);
      }
      if (pts.length < 2) continue;
      const curve = l.direct && pts.length >= 2 ? hangCurve(pts[0], pts[pts.length - 1], pts[1]) : leadCurve(pts);
      const segs = Math.round(Math.min(800, Math.max(16, curve.getLength() / 3)));
      const col = /^#[0-9a-f]{6}$/i.test(l.color) ? l.color : '#3ad1ff';
      if (!leadMats.has(col)) leadMats.set(col, bm(std(col, 0.05, 0.32)));
      e.g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, segs, 3, 8, false), leadMats.get(col)));
    }

    // Cable management, grouped per rack so it can be hidden in one go.
    const traysByRack = new Map();
    for (const t of snap.trays || []) { if (!traysByRack.has(t?.rack)) traysByRack.set(t?.rack, []); traysByRack.get(t?.rack).push(t); }
    for (const { g, r, D } of byId.values()) {
      if (!r.cm?.on) continue;
      const list = traysByRack.get(r.id) || defaultTrays(r, D);
      const metal = [], plastic = [];
      for (const t of list) { const p = trayParts(t); metal.push(...trim(p.metal, D.use / 2)); plastic.push(...trim(p.plastic, D.use / 2)); }
      const grp = new THREE.Group();
      if (metal.length) grp.add(boxes(metal, M.metal));
      if (plastic.length) grp.add(boxes(plastic, M.plastic));
      g.add(grp); trayGroups.push(grp);
    }

    // Faint floor grid for a sense of scale.
    if (racks.length) {
      const size = Math.ceil((Math.max(cursor, maxDep) + 3000) / 500) * 500;
      const grid = new THREE.GridHelper(size, size / 250, 0x1d6a8e, 0x10324a);
      Object.assign(grid.material, { transparent: true, opacity: 0.32, depthWrite: false });
      bm(grid.material);
      grid.position.set((cursor - GAP) / 2, -61, -(maxDep / 2 - 45));
      content.add(grid);
    }

    for (const [k, t] of texCache) if (!usedTex.has(k)) { t.dispose(); texCache.delete(k); }
    applyXray(); applyCM();

    // Keep the camera unless the set of racks (or their sizes) changed.
    const sig = racks.map(r => [r.id, r.size, r.mm, r.dep, r.use, r.rw].join(',')).join('|');
    if (rackSig === null) frame(view, [snap.cur], false);
    else if (sig !== rackSig) frame(view, null, true);
    rackSig = sig;
    requestRender();
    rehover();
  }

  function applyXray() {
    const set = (m, o, dw) => { m.opacity = o; m.transparent = o < 1; m.depthWrite = dw; m.needsUpdate = true; };
    set(M.panel, xray ? 0.06 : 0.85, !xray);
    set(M.glass, xray ? 0.06 : 0.25, false);
    set(M.body, xray ? 0.55 : 1, !xray);
    for (const m of Object.values(FIN)) set(m, xray ? 0.55 : 1, !xray);
    set(M.bodyUnknown, xray ? 0.4 : 0.72, !xray);
    for (const m of faceMats) set(m, xray ? 0.9 : 1, true);   // labels stay readable
  }
  function applyCM() { for (const g of trayGroups) g.visible = !!showCM; }

  // ------------------------------------------------------------ camera

  /** Frame racks (ids, or all when null) from a preset direction, or from `along` (a direction from the target to
   *  the camera) to re-centre without changing the angle. */
  function frame(name, ids, animate, along) {
    if (!along) { view = VIEWS[name] ? name : 'iso'; freeCam = false; }
    pendingFrame = (el.clientWidth && el.clientHeight) ? null : { ids };
    const dir = along ? along.clone().normalize() : new THREE.Vector3(...VIEWS[view]).normalize();
    const box = new THREE.Box3();
    for (const rb of rackBoxes) if (!ids || ids.includes(rb.id)) box.union(rb.box);
    if (box.isEmpty()) for (const rb of rackBoxes) box.union(rb.box);
    if (box.isEmpty()) box.set(new THREE.Vector3(-400, -60, -1000), new THREE.Vector3(400, 2000, 50));
    const target = box.getCenter(new THREE.Vector3());
    const right = new THREE.Vector3(0, 1, 0).cross(dir);
    if (right.lengthSq() < 1e-6) right.set(1, 0, 0);
    right.normalize();
    const up = dir.clone().cross(right).normalize();
    const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2), tanH = tanV * camera.aspect;
    // Distance so every corner of the box fits inside the view, with a little margin.
    let dist = 0;
    for (let i = 0; i < 8; i++) {
      const c = new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).sub(target);
      const z = c.dot(dir);
      dist = Math.max(dist, z + Math.abs(c.dot(right)) / tanH, z + Math.abs(c.dot(up)) / tanV);
    }
    dist = Math.min(controls.maxDistance, Math.max(controls.minDistance, dist * 1.08));
    const pos = target.clone().addScaledVector(dir, dist);
    if (!animate || reduceMotion) { anim = null; camera.position.copy(pos); controls.target.copy(target); controls.update(); requestRender(); return; }
    // Swing round the target (not straight through the cabinet).
    const d0 = camera.position.clone().sub(controls.target);
    anim = { t0: controls.target.clone(), t1: target, r0: d0.length(), r1: dist, q: new THREE.Quaternion().setFromUnitVectors(d0.normalize(), dir), d0, start: performance.now(), ms: 700 };
    requestRender();
  }
  let anim = null;
  const qtmp = new THREE.Quaternion();
  function stepAnim() {
    const k = Math.min(1, (performance.now() - anim.start) / anim.ms), e = easeInOut(k);
    controls.target.lerpVectors(anim.t0, anim.t1, e);
    qtmp.identity().slerp(anim.q, e);
    camera.position.copy(anim.d0).applyQuaternion(qtmp).multiplyScalar(anim.r0 + (anim.r1 - anim.r0) * e).add(controls.target);
    if (k >= 1) anim = null;
  }

  // ------------------------------------------------------------ rendering, input, resizing

  let raf = 0;
  function requestRender() { if (!raf && !dead) raf = requestAnimationFrame(renderFrame); }
  function renderFrame() {
    raf = 0;
    if (dead || lost) return;
    if (anim) stepAnim();
    const moving = stepKeys();
    controls.update();                  // with damping this fires 'change' (and so another frame) until it settles
    renderer.render(scene, camera);
    if (anim || moving) requestRender();
  }

  // Keyboard: W A S D or the arrow keys move the view up, left, down and right; Q and E turn the rack left and
  // right about its upright. Held keys move smoothly; speed scales with the zoom so it feels the same close up.
  const KEYS = { w: 'up', arrowup: 'up', s: 'down', arrowdown: 'down', a: 'left', arrowleft: 'left', d: 'right', arrowright: 'right', q: 'rotL', e: 'rotR' };
  const held = new Set(), pressT = new Map(); let keyT = 0;
  const TAP_MS = 140;   // a quick tap still moves the view a little: a key counts as held for at least this long
  const vR = new THREE.Vector3(), vU = new THREE.Vector3(), vO = new THREE.Vector3(), yAxis = new THREE.Vector3(0, 1, 0);
  function keyTarget(ev) {
    if (ev.ctrlKey || ev.metaKey || ev.altKey || !el.isConnected || !el.offsetParent) return null;
    const t = ev.target;
    if (t && t.closest && t.closest('input,select,textarea,[contenteditable],[role=tab],[role=separator],[role=dialog]:not([hidden])')) return null;
    return KEYS[(ev.key || '').toLowerCase()] || null;
  }
  function onKeyDown(ev) {
    const k = keyTarget(ev); if (!k) return;
    ev.preventDefault();
    if (!held.size) keyT = 0;
    if (!ev.repeat || !held.has(k)) pressT.set(k, performance.now());
    held.add(k); anim = null; freeCam = true; pendingFrame = null; requestRender();
  }
  function onKeyUp(ev) {
    const k = KEYS[(ev.key || '').toLowerCase()]; if (!k || !held.has(k)) return;
    const left = TAP_MS - (performance.now() - (pressT.get(k) || 0)), t0 = pressT.get(k);
    if (left > 0) setTimeout(() => { if (pressT.get(k) === t0) held.delete(k); }, left); else held.delete(k);
  }
  function onBlur() { held.clear(); pressT.clear(); }
  function stepKeys() {
    if (!held.size) { keyT = 0; return false; }
    const now = performance.now(), dt = keyT ? Math.min(0.05, (now - keyT) / 1000) : 1 / 60; keyT = now;
    const dist = camera.position.distanceTo(controls.target), step = dist * 0.9 * dt;
    vR.setFromMatrixColumn(camera.matrix, 0); vU.setFromMatrixColumn(camera.matrix, 1);
    vO.set(0, 0, 0);
    if (held.has('left')) vO.addScaledVector(vR, -step);
    if (held.has('right')) vO.addScaledVector(vR, step);
    if (held.has('up')) vO.addScaledVector(vU, step);
    if (held.has('down')) vO.addScaledVector(vU, -step);
    camera.position.add(vO); controls.target.add(vO);
    const turn = (held.has('rotR') ? 1 : 0) - (held.has('rotL') ? 1 : 0);
    if (turn) {   // the rack turns, so the camera goes round the other way
      const off = camera.position.clone().sub(controls.target).applyAxisAngle(yAxis, turn * 1.4 * dt);
      camera.position.copy(controls.target).add(off);
      camera.lookAt(controls.target);
    }
    rehover();
    return true;
  }
  document.addEventListener('keydown', onKeyDown);
  document.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);
  controls.addEventListener('change', () => { requestRender(); rehover(); });
  controls.addEventListener('start', () => { anim = null; freeCam = true; pendingFrame = null; });

  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  function hitUnit(ev) {
    const r = canvas.getBoundingClientRect();
    ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObjects(picks, false)[0];
    return hit ? hit.object.userData.unitId : null;
  }
  let down = null;
  // Only the primary pointer counts, so a two-finger gesture can't end in a stray click.
  const onDown = ev => { if (ev.isPrimary !== false) down = ev.button === 0 ? { x: ev.clientX, y: ev.clientY } : null; };
  const onUp = ev => {
    if (!down || ev.button !== 0 || ev.isPrimary === false) return;
    const moved = Math.hypot(ev.clientX - down.x, ev.clientY - down.y);
    down = null;
    if (moved < 5) bridge.select?.(hitUnit(ev));       // a click, not a drag
  };
  // Hover: which port is under the pointer (face planes carry their port rectangles in mm), reported to the page.
  function hoverPort() {
    hovFrame = 0; const ev = hovEv; if (!ev) return;
    const r = canvas.getBoundingClientRect();
    ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObjects(picks, false)[0];
    canvas.style.cursor = hit ? 'pointer' : '';
    let port = null, unit = null;
    if (hit && hit.uv && hit.object.userData.fports) {
      const { fports, fw, fh } = hit.object.userData, x = hit.uv.x * fw, y = hit.uv.y * fh;
      // the port under the point, or else the nearest within 1 mm (ports can sit closer than 2 mm apart)
      let k = -1, best = 1.0001;
      fports.forEach((p, j) => { const dx = Math.max(p.x - x, 0, x - p.x - p.w), dy = Math.max(p.y - y, 0, y - p.y - p.h), dd = Math.hypot(dx, dy); if (dd < best) { best = dd; k = j; } });
      if (k >= 0) { unit = hit.object.userData.unitId; port = fports[k].i != null ? fports[k].i : k; }
    }
    const key = unit ? unit + ':' + port : '';
    if (key || hovKey) bridge.hover?.(key ? { unit, port, x: ev.clientX, y: ev.clientY } : null);
    hovKey = key;
  }
  // the camera moved or the scene was rebuilt under a still pointer: check what's under it again
  function rehover() { if (hovEv && !hovFrame) hovFrame = requestAnimationFrame(hoverPort); }
  const onMove = ev => {
    if (ev.buttons || ev.pointerType !== 'mouse') return;
    hovEv = ev; if (!hovFrame) hovFrame = requestAnimationFrame(hoverPort);
  };
  const onLeave = () => { hovEv = null; if (hovKey) { hovKey = ''; bridge.hover?.(null); } };
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerleave', onLeave);
  const onLost = ev => { ev.preventDefault(); lost = true; };
  const onRestored = () => { lost = false; build(); };
  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onRestored);

  function resize() {
    const w = el.clientWidth, h = el.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix();
    if (pendingFrame) frame(view, pendingFrame.ids, false);   // first framing ran at the wrong aspect
    requestRender();
  }
  const ro = new ResizeObserver(resize);
  ro.observe(el);
  resize();

  build();

  // Webfonts may arrive after the first paint: repaint the labels once they do (only if
  // the font wasn't already loaded, to avoid painting everything twice at start-up).
  const fontReady = () => { try { return document.fonts.check('600 20px "IBM Plex Sans Condensed"'); } catch { return true; } };
  if (document.fonts?.load && !fontReady()) {
    Promise.all([600, 700].map(wt => document.fonts.load(`${wt} 20px "IBM Plex Sans Condensed"`)))
      .then(f => { if (!dead && f.some(a => a.length)) { for (const t of texCache.values()) t.dispose(); texCache.clear(); build(); } })
      .catch(() => {});
  }

  return {
    update() { if (!dead) build(); },
    setXray(on) { xray = !!on; applyXray(); requestRender(); },
    setShowCM(on) { showCM = !!on; applyCM(); requestRender(); },
    /** 'all', or 'f' / 'r': show only the front or back half of each rack. */
    setCut(c) { c = ['f', 'r'].includes(c) ? c : 'all'; if (c !== cut && !dead) { cut = c; build(); } },
    setView(name) { if (!dead) frame(name, null, true); },
    /** Bring the racks back to the middle of the view, keeping the angle the user has turned to. */
    recenter() {
      if (dead) return;
      const along = camera.position.clone().sub(controls.target);
      if (along.lengthSq() < 1e-6) along.set(...VIEWS[view]);
      frame(view, null, true, along);
    },
    /** The last preset view, or null once the user has moved the camera freely. */
    get view() { return freeCam ? null : view; },
    /** Renderer memory counts, for leak checks. */
    info() { const m = renderer.info.memory; return { geometries: m.geometries, textures: m.textures, cached: texCache.size, calls: renderer.info.render.calls }; },
    destroy() {
      if (dead) return;
      dead = true;
      cancelAnimationFrame(raf); raf = 0; anim = null;
      ro.disconnect();
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerleave', onLeave);
      if (hovFrame) cancelAnimationFrame(hovFrame);
      if (hovKey) bridge.hover?.(null);
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      controls.dispose();
      teardown();
      for (const t of texCache.values()) t.dispose();
      texCache.clear();
      for (const m of sharedMats) m.dispose();
      for (const t of Object.values(pinTex)) t.dispose();
      BOX.dispose(); PLANE.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
