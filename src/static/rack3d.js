// rack3d.js: Studio PBR 3D rack configurator with Three.js.
// Renders on demand (and smoothly animates camera, doors, explode, and airflow transitions).
// All sizes are in millimetres.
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
const TAG_LIFT = 110;            // gap between a cabinet's top and its name tag
const MAX_TEX = 2048;            // widest face texture
const FONT = '"IBM Plex Sans Condensed", "Arial Narrow", sans-serif';
const STATUS = { keep: '#8d8c86', maybe: '#f59e0b', remove: '#f43f5e', new: '#10b981' };
const CYAN = '#38bdf8';
const LED = '#10b981';
const VIEWS = { front: [0, 0, 1], rear: [0, 0, -1], left: [-1, 0, 0], right: [1, 0, 0], iso: [-0.38, 0.32, 1] };
const ACTIVE = new Set(['switch', 'mx', 'net', 'server', 'ups', 'fibre']);
const PLAIN = new Set(['blank', 'vent', 'mgr', 'hook', 'brush', 'shelf']);
const PORTISH = new Set(['port', 'frame', 'usb', 'bay', 'outlet', 'power', 'jack', 'slot', 'door', 'rocker', 'tag', 'text', 'logo', 'fan', 'lc', 'sma', 'dring', 'finger', 'screen']);

/** Detect software WebGL renderers to adjust rendering cost only (never scene content). */
function detectSoftwareGl() {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch { return false; }
}

/** True if this browser can give us a WebGL2 context (Three.js 0.187 needs WebGL2). */
export function supported() {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2');
    if (!gl || (gl.isContextLost && gl.isContextLost())) return false;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch { return false; }
}

/** Zero-dependency procedural studio environment map via PMREMGenerator for crisp PBR metal/glass reflections. */
function createStudioEnv(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x16202c);
  const boxGeo = new THREE.BoxGeometry(1, 1, 1);
  const addPanel = (color, intensity, pos, scale) => {
    const m = new THREE.Mesh(boxGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity) }));
    m.position.set(...pos);
    m.scale.set(...scale);
    envScene.add(m);
    return m;
  };
  const panels = [
    addPanel(0xfff6eb, 2.4, [0, 8, 2], [10, 0.2, 8]),        // overhead warm studio softbox
    addPanel(0xdbf0ff, 1.8, [-9, 4, 5], [0.2, 7, 10]),       // left cool fill softbox
    addPanel(0xffe8cc, 1.4, [9, 3, 4], [0.2, 6, 9]),         // right warm key reflector
    addPanel(0x6ad4ff, 1.3, [0, 5, -9], [12, 5, 0.2]),       // back rim strip
    addPanel(0x1b2633, 0.8, [0, -6, 0], [20, 0.2, 20]),      // floor bounce
  ];
  const envRT = pmrem.fromScene(envScene, 0.04);
  for (const p of panels) p.material.dispose();
  boxGeo.dispose();
  pmrem.dispose();
  return envRT;
}

// ---------------------------------------------------------------- canvas painting

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(2, Math.round(w)); c.height = Math.max(2, Math.round(h));
  return c;
}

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

function paintGlow() {
  const c = makeCanvas(256, 256), g = c.getContext('2d');
  const r = g.createRadialGradient(128, 128, 8, 128, 128, 128);
  r.addColorStop(0, 'rgba(56,189,248,.42)'); r.addColorStop(0.55, 'rgba(56,189,248,.10)'); r.addColorStop(1, 'rgba(56,189,248,0)');
  g.fillStyle = r; g.fillRect(0, 0, 256, 256);
  return c;
}

function paintContactShadow() {
  const c = makeCanvas(256, 256), g = c.getContext('2d');
  const r = g.createRadialGradient(128, 128, 16, 128, 128, 124);
  r.addColorStop(0, 'rgba(0,0,0,.62)');
  r.addColorStop(0.65, 'rgba(0,0,0,.28)');
  r.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = r; g.fillRect(0, 0, 256, 256);
  return c;
}

function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

/** Heat color ramp for thermal visualization mode (Watts -> hex color). */
function thermalColor(watts) {
  const w = Math.max(0, Number(watts) || 0);
  if (w <= 0) return 0x1e3a5f;        // passive (patch panel, shelf, blank)
  if (w <= 25) return 0x0ea5e9;       // cool (light router/ONT/PDU)
  if (w <= 80) return 0x10b981;       // mild (small switch / firewall)
  if (w <= 220) return 0xf59e0b;      // warm (PoE switch / NAS)
  if (w <= 480) return 0xf97316;      // hot (heavy PoE switch / 1U server)
  return 0xef4444;                    // critical thermal zone (high-draw server / UPS)
}

const LEAD_BEND = 40, PLUG_STRAIGHT = 14;
function leadCurve(pts, bend = LEAD_BEND) {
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
  const room = i => {
    const L = len(i), ends = (i === 0 ? 1 : 0) + (i === n - 2 ? 1 : 0), corners = 2 - ends;
    return Math.max(0, (L - ends * Math.min(PLUG_STRAIGHT, L * 0.35)) / Math.max(1, corners));
  };
  let at = pts[0].clone();
  for (let i = 1; i < n - 1; i++) {
    const p = pts[i], a = pts[i - 1], b = pts[i + 1];
    const da = a.clone().sub(p), db = b.clone().sub(p), la = da.length(), lb = db.length();
    da.normalize(); db.normalize();
    const turn = Math.acos(Math.min(1, Math.max(-1, -da.dot(db))));
    let t = turn < 0.02 ? 0 : bend * Math.tan(turn / 2);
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

function hangCurve(a, b, out) {
  const dir = new THREE.Vector3(0, 0, Math.sign(out.z - a.z) || 1);
  const gap = a.distanceTo(b), k = Math.max(18, gap * 0.3), plug = Math.min(PLUG_STRAIGHT, gap * 0.2);
  const a1 = a.clone().addScaledVector(dir, plug), b1 = b.clone().addScaledVector(dir, plug);
  const sag = Math.abs(a.y - b.y) < 1 ? new THREE.Vector3(0, -Math.max(20, gap * 0.25), 0) : new THREE.Vector3();
  const path = new THREE.CurvePath();
  path.add(new THREE.LineCurve3(a, a1));
  path.add(new THREE.CubicBezierCurve3(a1, a1.clone().addScaledVector(dir, k).add(sag), b1.clone().addScaledVector(dir, k).add(sag), b1));
  path.add(new THREE.LineCurve3(b1, b));
  return path;
}

function defaultPorts(d, w, h) {
  let n = d === 'patch' ? 24 : d === 'switch' ? (w > 300 ? 24 : 8) : d === 'fibre' ? 12 : (d === 'mx' || d === 'net') ? Math.min(8, Math.floor(w / 30)) : 0;
  if (!n || h < 14) return [];
  const pw = d === 'fibre' ? 9 : 12, ph = Math.min(d === 'patch' ? 16 : 10, h * 0.4), pitch = pw + 2.5;
  while (n > 1 && n * pitch > w * 0.72) n--;
  const x0 = w - 8 - n * pitch, y = (h - ph) / 2;
  return Array.from({ length: n }, (_, i) => ({ x: x0 + i * pitch + (i >= n / 2 && n > 6 ? -3 : 0), y, w: pw, h: ph }));
}

function reliefOf(u, w, h) {
  const out = { holes: [], lens: [], glass: [], knobs: [], earL: 0, earR: 0 };
  const hole = (x, y, hw, hh, kind, dep, pins) => { if (hw > 0.4 && hh > 0.4) out.holes.push({ x, y, w: hw, h: hh, kind, dep, pins: pins || '' }); };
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
      if (e.rear) continue;
      const x = X(e.x), y = Y(e.y), ew = e.w * k, eh = e.h * k;
      if (e.k === 'port') {
        if (e.kind === 'rj') rj(x, y, ew, eh, e.tab);
        else if (e.kind === 'usb' || e.kind === 'mini') hole(x + ew * 0.06, y + eh * 0.1, ew * 0.88, eh * 0.8, 'usb', 8);
        else if (!used.has(e.i)) {
          const side = e.tab === 'left', ix = (side ? 1.2 : 0.95) * k, iy = (side ? 0.95 : 1.15) * k;
          hole(x + ix, y + iy, ew - 2 * ix, eh - 2 * iy, 'sfp', e.kind === 'qsfp' ? 26 : 22);
        }
      } else if (e.k === 'console' || e.k === 'jack') rj(x, y, ew, eh, e.tab || 'up');
      else if (e.k === 'usb') hole(x, y, ew, eh, 'usb', 8);
      else if (e.k === 'slot') hole(x, y, ew, eh, 'slot', 3);
      else if (e.k === 'button') { if (e.shape === 'pin' || e.shape === 'audio') hole(x, y, ew, eh, 'slot', e.shape === 'audio' ? 6 : 2.5); else out.knobs.push({ x, y, w: ew, h: eh, t: 1.4 }); }
      else if (e.k === 'sma') out.knobs.push({ x, y, w: ew, h: eh, t: 4.5 });
      else if (e.k === 'lc') { hole(x + ew * 0.11, y + eh * 0.23, ew * 0.34, eh * 0.54, 'slot', 6); hole(x + ew * 0.55, y + eh * 0.23, ew * 0.34, eh * 0.54, 'slot', 6); }
      else if (e.k === 'led') out.lens.push({ x, y, w: ew, h: eh, t: 0.9 });
      else if (e.k === 'screen') out.glass.push({ x, y, w: ew, h: eh, t: 0.6 });
    }
    const ek = (+FS.ear || 0) * k;
    if (ek > 4 && !u.onShelf && k > 0.98 && FS.fw * k > w * 0.9) { out.earL = out.earR = ek; out.fx0 = b.x0; out.fx1 = b.x0 + FS.fw * k; }
    return out;
  }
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

function paintPins(edge) {
  const c = makeCanvas(64, 40), g = c.getContext('2d');
  g.fillStyle = '#0b0d10'; g.fillRect(0, 0, 64, 40);
  if (edge) { g.fillStyle = '#d4af50'; for (let i = 0; i < 8; i++) g.fillRect(9 + i * 6.2, edge === 'b' ? 27 : 4, 2.4, 9); }
  return c;
}

function paintFace(u, w, h) {
  const hasFace = typeof window !== 'undefined' && window.RACK_FACES && u.faceId && window.RACK_FACES[u.faceId];
  const s = Math.min(!hasFace && PLAIN.has(u.draw) ? PX_PLAIN : PX_PER_MM, MAX_TEX / w, MAX_TEX / h);
  const c = makeCanvas(w * s, h * s), g = c.getContext('2d'), H = c.height;
  const R = (x, y, rw, rh) => [x * s, H - (y + rh) * s, rw * s, rh * s];
  const rect = (col, x, y, rw, rh) => { g.fillStyle = col; g.fillRect(...R(x, y, rw, rh)); };
  const dot = (col, x, y, r) => { g.fillStyle = col; g.beginPath(); g.arc(x * s, H - y * s, r * s, 0, Math.PI * 2); g.fill(); };
  const d = u.draw;

  const gr = g.createLinearGradient(0, 0, 0, H);
  gr.addColorStop(0, '#32353b'); gr.addColorStop(1, '#1a1c20');
  g.fillStyle = gr; g.fillRect(0, 0, c.width, H);
  rect('rgba(255,255,255,.12)', 0, h - 0.7, w, 0.7);
  rect('rgba(0,0,0,.6)', 0, 0, w, 0.7);

  const ports = (u.ports && u.ports.length) ? u.ports : defaultPorts(d, w, h);
  const FS = typeof window !== 'undefined' && window.RACK_FACES && window.RACK_FACE && u.faceId && window.RACK_FACES[u.faceId];
  if (FS && u.fbox) {
    const b = u.fbox;
    g.save(); g.translate(b.x0 * s, H - (b.y0 + FS.fh * b.s) * s);
    window.RACK_FACE.paint(g, FS, { used: ports.filter(p => p.used).map(p => p.i), hot: null, poeOff: u.poeOff || [], tags: u.tags || {}, labs: u.labs || {}, eth: u.eth || null }, s * b.s);
    g.restore();
    const text = String(u.label || u.model || '').trim();
    const obs = FS.els.map(e => ({ x: b.x0 + e.x * b.s, y: b.y0 + e.y * b.s, w: e.w * b.s, h: e.h * b.s, k: e.rear ? 'port' : e.k }));
    if (text) paintLabel(g, text, w, h, s, obs, u.lp, u.ls);
    const sc = u.status === 'keep' ? null : STATUS[u.status];
    if (sc) { const lw = Math.max(2, 1.1 * s); g.strokeStyle = sc; g.lineWidth = lw; if (u.status === 'maybe') g.setLineDash([4 * s, 2.5 * s]); g.strokeRect(lw / 2, lw / 2, c.width - lw, H - lw); g.setLineDash([]); }
    return c;
  }
  const rand = rng([...`${d}|${Math.round(w)}`].reduce((a, ch) => a * 31 + ch.charCodeAt(0), 7));

  if (d === 'mgr') {
    rect('#0a0b0d', 3, h * 0.18, w - 6, h * 0.64);
    const n = Math.max(3, Math.floor(w / 26)), p = (w - 6) / n;
    for (let i = 0; i < n; i++) rect('#3a3c41', 3 + i * p + p * 0.22, h * 0.1, p * 0.56, h * 0.8);
  } else if (d === 'hook') {
    const n = u.hooks || (w < 300 ? 3 : 5), p = w / n, rh = Math.min(h * 0.72, 36), rw = Math.min(p * 0.5, 30);
    g.strokeStyle = '#6a6e76'; g.lineWidth = Math.max(1.5, 2.6 * s);
    for (let i = 0; i < n; i++) { const cx = (i + 0.5) * p, cy = h / 2; g.beginPath(); g.ellipse(cx * s, H - cy * s, rw / 2 * s, rh / 2 * s, 0, 0.15 * Math.PI, 0.85 * Math.PI, true); g.stroke(); }
  } else if (d === 'brush') {
    const by0 = h < 30 ? h * 0.2 : h * 0.3, bh = h < 30 ? h * 0.6 : h * 0.4;
    rect('#060708', 3, by0, w - 6, bh);
    g.strokeStyle = '#2c2e33'; g.lineWidth = Math.max(1, 0.25 * s); g.beginPath();
    for (let x = 4; x < w - 4; x += 0.9) {
      const y0 = by0 + rand() * 1.4, y1 = by0 + bh - rand() * 1.4;
      g.moveTo(x * s, H - y0 * s); g.lineTo((x + rand() - 0.5) * s, H - y1 * s);
    }
    g.stroke(); rect('#000', 3, h * 0.495, w - 6, 0.5);
  } else if (d === 'vent') {
    for (let y = 5, row = 0; y < h - 4; y += 3.6, row++)
      for (let x = 8 + (row % 2) * 1.8; x < w - 8; x += 3.6) dot('#08090b', x, y, 1.05);
  } else if (d === 'pdu') {
    const n = u.so || Math.max(1, Math.floor((w - 30) / 44)), pitch = Math.min(44, (w - 32) / Math.max(1, n));
    const sh = Math.min(h - 8, 30), sw = Math.min(32, pitch * 0.76);
    const x0 = (w - n * pitch) / 2 + (pitch - sw) / 2;
    const isC13 = u.sock === 'c13';
    for (let i = 0; i < n; i++) {
      const sx = x0 + i * pitch;
      const [x, y, rw, rh] = R(sx, (h - sh) / 2, sw, sh);
      g.fillStyle = isC13 ? '#12151a' : '#e7e6e1';
      g.beginPath(); g.roundRect(x, y, rw, rh, 2 * s); g.fill();
      g.strokeStyle = isC13 ? '#525b68' : '#9a9ca2'; g.lineWidth = Math.max(1, 0.7 * s); g.stroke();
      const cx = sx + sw / 2, cy = h / 2;
      if (isC13) {
        rect('#d1d5db', cx - 1, cy + sh * 0.14, 2, sh * 0.24);
        rect('#d1d5db', cx - sw * 0.28, cy - sh * 0.22, 2, sh * 0.24);
        rect('#d1d5db', cx + sw * 0.22, cy - sh * 0.22, 2, sh * 0.24);
      } else {
        rect('#1a1b1e', cx - 1.2, cy + sh * 0.12, 2.4, sh * 0.22);
        rect('#1a1b1e', cx - sw * 0.33, cy - sh * 0.22, sw * 0.2, 2.2);
        rect('#1a1b1e', cx + sw * 0.13, cy - sh * 0.22, sw * 0.2, 2.2);
      }
      if (u.usedSocks && u.usedSocks.includes(i)) {
        dot('#f59e0b', sx + sw - 3, (h + sh) / 2 - 3, 1.5);
      }
    }
  } else if (d === 'ups') {
    const lw = Math.min(68, w * 0.2), lh = Math.min(22, h * 0.42);
    rect('#082330', w * 0.06, (h - lh) / 2, lw, lh);
    rect('rgba(56,189,248,.18)', w * 0.06 + 1.5, (h - lh) / 2 + 1.5, lw - 3, lh - 3);
    g.fillStyle = '#38bdf8'; g.font = `600 ${Math.max(4, lh * 0.42) * s}px "IBM Plex Mono", monospace`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('ONLINE', (w * 0.06 + lw / 2) * s, H - (h / 2) * s);
    for (let i = 0; i < 3; i++) dot('#55585e', w * 0.06 + lw + 8 + i * 9, h / 2, 2.4);
    for (let x = w * 0.45; x < w - 12; x += 5) rect('#101114', x, h * 0.2, 2.2, h * 0.6);
  } else if (d === 'server') {
    const rows = h > 60 ? 2 : 1, bh = (h - 8) / rows - 2, bw = Math.min(24, w * 0.12);
    for (let r = 0; r < rows; r++)
      for (let x = w * 0.38; x + bw < w - 8; x += bw + 2) {
        rect('#45484e', x, 4 + r * (bh + 2), bw, bh); rect('#141518', x + 1, 5 + r * (bh + 2), bw - 2, bh - 2);
        dot('#10b981', x + bw - 3, 4 + r * (bh + 2) + bh - 3, 0.9);
      }
  } else if (d === 'blank' || d === 'shelf') {
    if (w > 100 && h > 10) for (const x of [6, w - 6]) dot('#0e0f11', x, h / 2, 1.6);
  }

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
      rect('#141518', p.x + p.w * 0.36, p.y + p.h * 0.66, p.w * 0.28, p.h * 0.16);
    }
  }

  if (ACTIVE.has(d) && w > 40 && h > 14) {
    g.shadowColor = LED; g.shadowBlur = 2.5 * s;
    dot(LED, w - 5, h - 5, 1.4);
    g.shadowBlur = 0;
  }

  const text = String(u.label || u.model || '').trim();
  if (text) paintLabel(g, text, w, h, s, ports, u.lp, u.ls);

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

/** Seamless 360-degree wrap texture painted directly onto a real 3D cylinder (UDR7 / UDR / UDR 5G Max). */
function paintCylFace(u, FS, rad, bodyH, footH) {
  const circ = 2 * Math.PI * rad;
  const s = Math.min(PX_PER_MM, MAX_TEX / circ, MAX_TEX / bodyH);
  const c = makeCanvas(circ * s, bodyH * s), g = c.getContext('2d'), H = c.height;
  const isDark = FS.finish === 'black' || FS.finish === 'charcoal' || FS.finish === 'darkgrey';
  const gr = g.createLinearGradient(0, 0, 0, H);
  if (isDark) {
    gr.addColorStop(0, '#2a2e34'); gr.addColorStop(0.5, '#22262b'); gr.addColorStop(1, '#181b1f');
  } else {
    gr.addColorStop(0, '#eef1f5'); gr.addColorStop(0.55, '#e8ecf0'); gr.addColorStop(1, '#dce1e8');
  }
  g.fillStyle = gr;
  g.fillRect(0, 0, c.width, H);

  const b = u.fbox || { x0: 0, y0: 0, s: 1 };
  const fwMm = FS.fw * b.s, fhMm = FS.fh * b.s;
  const xOff = (circ - fwMm) / 2;
  const yTopMm = footH + bodyH;
  const ports = u.ports || [];

  if (typeof window !== 'undefined' && window.RACK_FACE) {
    g.save();
    g.translate(xOff * s, (yTopMm - (b.y0 + fhMm)) * s);
    window.RACK_FACE.paint(
      g,
      FS,
      { used: ports.filter(p => p.used).map(p => p.i), hot: null, poeOff: u.poeOff || [], tags: u.tags || {}, labs: u.labs || {}, noBody: true },
      s * b.s
    );
    g.restore();
  }

  // Crisp subtle unit label pill placed cleanly on the front-left shoulder (no overlapping ports/screen, no square frame)
  const text = String(u.label || u.model || '').trim();
  if (text) {
    const fs = Math.min(bodyH * 0.044, 6.2);
    g.font = `600 ${fs * s}px ${FONT}`;
    let t = text;
    const maxW = Math.min(34, rad * 0.62);
    while (g.measureText(t).width / s + fs * 1.1 > maxW && t.length > 2) t = t.slice(0, -2) + '…';
    const pw = g.measureText(t).width / s + fs * 1.1, ph = fs * 1.5;
    const lx = circ / 2 - 20 - pw;
    const ly = bodyH * 0.46;
    g.fillStyle = 'rgba(12,16,22,.84)';
    g.beginPath(); g.roundRect(lx * s, (bodyH - ly - ph) * s, pw * s, ph * s, ph * s / 2); g.fill();
    g.fillStyle = '#f4f6f8'; g.textBaseline = 'middle'; g.textAlign = 'left';
    g.fillText(t, (lx + fs * 0.55) * s, (bodyH - ly - ph / 2) * s + fs * 0.06 * s);
  }
  return c;
}

// fix: a name moved by hand ({x, y}: left edge and middle as fractions of the front, y from the top); else it goes where it fits
function paintLabel(g, text, w, h, s, obs, fix, size) {
  const margin = 3, left = w > 150 ? 9 : margin, k = size > 0 ? size : 1;
  // size: the user's label size (1 = usual), kept within the unit's height
  const fs0 = Math.min(Math.min(h * 0.2, 7.5) * k, h / 1.6), fsMin = Math.min(fs0, 3.5 * k);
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
  if (fix) {
    const fs = fs0, ph = fs * 1.5, x = Math.max(1, Math.min(w - 12, fix.x * w)), room = w - margin - x;
    let pw = measure(text, fs);
    while (pw > room && text.length > 2) { text = text.slice(0, -2) + '…'; pw = measure(text, fs); }
    spot = { x, y: Math.max(0.5, Math.min(h - ph - 0.5, h - fix.y * h - ph / 2)), fs, pw, room };
  }
  if (!spot) find: for (const list of tiers)
    for (let fs = fs0; fs >= fsMin - 0.01; fs *= 0.85) {
      const pw = measure(text, fs), ph = fs * 1.5;
      for (const yc of [h / 2, h * 0.72, h * 0.28]) {
        const y = yc - ph / 2; if (y < 1 || y + ph > h - 1) continue;
        const gap = gapsIn(list, y - 0.8, y + ph + 0.8).find(([a, b]) => b - a >= pw);
        if (gap) { spot = { x: gap[0], y, fs, pw, room: pw }; break find; }
      }
    }
  if (!spot) {
    let fs = fs0, pw = measure(text, fs);
    const ph = fs * 1.5, y = (h - ph) / 2, gaps = gapsIn(tiers[2], y, y + ph);
    let gap = gaps.find(([a, b]) => b - a >= pw) || gaps.sort((x, z) => (z[1] - z[0]) - (x[1] - x[0]))[0];
    if (!gap || gap[1] - gap[0] < 12) gap = [left, w - margin];
    const room = gap[1] - gap[0];
    if (pw > room) { fs = Math.max(Math.min(3, fs), fs * room / pw); pw = measure(text, fs); }
    while (pw > room && text.length > 2) { text = text.slice(0, -2) + '…'; pw = measure(text, fs); }
    spot = { x: gap[0], y: (h - fs * 1.5) / 2, fs, pw, room };
  }
  const { x, y, fs, pw, room } = spot, ph = fs * 1.5;
  g.fillStyle = 'rgba(8,10,14,.92)';
  g.beginPath(); g.roundRect(x * s, (h - y - ph) * s, Math.min(pw, room) * s, ph * s, ph * s / 2); g.fill();
  g.fillStyle = '#f4f4f0'; g.textBaseline = 'middle'; g.textAlign = 'left';
  g.font = `600 ${fs * s}px ${FONT}`;
  g.fillText(text, (x + fs * 0.55) * s, (h - y - ph / 2) * s + fs * 0.06 * s);
}

// ---------------------------------------------------------------- geometry helpers

function rackDims(r) {
  const rw = r.rw > 0 ? r.rw : (Number(r.std) === 10 ? 236 : 450);
  const W = Math.max(Number(r.mm) || 0, rw + 60);
  const use = r.use > 0 ? r.use : 600;
  const dep = Math.max(Number(r.dep) || 0, use + 100);
  const top = r.size * U;
  return { rw, W, use, dep, top, xL: rw / 2 - W / 2, xR: rw / 2 + W / 2, yB: -60, yT: top + 70, zF: -45, zR: dep - 45 };
}

function trayParts(t) {
  const out = { metal: [], plastic: [] };
  if (![t.x, t.w, t.y0, t.y1, t.z, t.d].every(Number.isFinite) || !(t.w > 0 && t.d > 0)) return out;
  const x0 = t.x, x1 = t.x + t.w, z0 = t.z, z1 = t.z + t.d;
  let y0 = Math.min(t.y0, t.y1), y1 = Math.max(t.y0, t.y1);
  if (t.side === 'B' || t.kind === 'bar') {
    if (y1 - y0 < 6) y1 = y0 + 8;
    const zm = (z0 + z1) / 2;
    out.metal.push([x0, x1, y0, y1, zm - 1.5, zm + 1.5], [x0, x0 + 5, y0, y1, z0, z1], [x1 - 5, x1, y0, y1, z0, z1]);
    return out;
  }
  if (y1 - y0 < 10) return out;
  const left = t.side === 'L';
  const inner = left ? [x1 - 3, x1] : [x0, x0 + 3];
  const outer = left ? [x0, x0 + 4] : [x1 - 4, x1];
  if (t.kind === 'rings') {
    out.plastic.push([...inner, y0, y1, z0, z1]);
    for (let y = y0 + U; y < y1 - 5; y += 2 * U)
      out.metal.push([x0, x1, y, y + 5, z0, z0 + 4], [x0, x1, y, y + 5, z1 - 4, z1], [...outer, y, y + 5, z0, z1]);
  } else if (t.kind === 'fingers') {
    out.plastic.push([...inner, y0, y1, z0, z1]);
    for (let y = y0; y < y1 - 10; y += U)
      out.plastic.push([x0, x1, y + 7, y + U - 7, z0, z0 + 5], [x0, x1, y + 7, y + U - 7, z1 - 5, z1]);
  } else {
    const lip = left ? [x0 + t.w * 0.4, x1] : [x0, x1 - t.w * 0.4];
    out.plastic.push([...inner, y0, y1, z0, z1], [...lip, y0, y1, z0, z0 + 3], [...lip, y0, y1, z1 - 3, z1]);
  }
  return out;
}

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

export function mount(el, bridge, opts = {}) {
  if (!el || !bridge || typeof bridge.snapshot !== 'function') throw new Error('rack3d.mount needs an element and a bridge with snapshot()');
  if (!supported()) throw new Error('3D not available');

  const isSoftwareGl = detectSoftwareGl();
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      alpha: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
  } catch { throw new Error('3D not available'); }

  renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.setClearColor(0x000000, 0);
  const canvas = renderer.domElement;
  canvas.style.cssText = 'display:block;width:100%;height:100%;outline:none;touch-action:none';
  el.appendChild(canvas);

  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  const scene = new THREE.Scene();
  const envRT = createStudioEnv(renderer);
  scene.environment = envRT.texture;
  scene.environmentIntensity = 0.85;

  const camera = new THREE.PerspectiveCamera(35, 1, 40, 80000);
  scene.add(camera);

  // Calibrated 3-point studio lighting (warm key + cool hemisphere fill + crisp rim)
  const hemi = new THREE.HemisphereLight(0xdceeff, 0x0c1520, 1.35);
  scene.add(hemi);
  const key = new THREE.DirectionalLight(0xfff6ea, 1.55);
  key.position.set(-700, 950, 420);
  key.target.position.set(0, 0, -1000);
  camera.add(key, key.target);
  const rim = new THREE.DirectionalLight(0x7dd3fc, 0.6);
  rim.position.set(1.2, 0.7, -1.1);
  scene.add(rim);

  let hovFrame = 0, hovEv = null, hovKey = '';
  const controls = new OrbitControls(camera, canvas);
  Object.assign(controls, {
    enableDamping: !isSoftwareGl,
    dampingFactor: 0.11,
    minDistance: 140,
    maxDistance: 20000,
    enablePan: true,
    panSpeed: 1.08,
    screenSpacePanning: true,
    zoomToCursor: true,
    maxPolarAngle: Math.PI * 0.56,
    mouseButtons: {
      LEFT: THREE.MOUSE.ROTATE,
      MIDDLE: THREE.MOUSE.PAN,
      RIGHT: THREE.MOUSE.PAN,
    },
  });

  // Shared geometry
  const BOX = new THREE.BoxGeometry(1, 1, 1);
  const PLANE = new THREE.PlaneGeometry(1, 1);
  const CONE = new THREE.ConeGeometry(1, 1, 10);
  const CYL = new THREE.CylinderGeometry(1, 1, 1, 56);
  const CYL_WRAP = new THREE.CylinderGeometry(1, 1, 1, 56, 1, false, Math.PI, Math.PI * 2);
  const CYL_CAP = new THREE.CylinderGeometry(0.955, 1, 1, 56);
  const CYL_RING = new THREE.TorusGeometry(1, 0.015, 12, 64);
  const CYL_BASE_RING = new THREE.TorusGeometry(1, 0.018, 10, 64);

  // Sculpted procedural RJ45 & SFP connector geometries (local +Z points outward from jack into cable)
  const makeRoundedRect = (w, h, r) => {
    const s = new THREE.Shape(), hw = w / 2, hh = h / 2, cr = Math.min(r, hw, hh);
    s.moveTo(-hw + cr, -hh);
    s.lineTo(hw - cr, -hh);
    s.quadraticCurveTo(hw, -hh, hw, -hh + cr);
    s.lineTo(hw, hh - cr);
    s.quadraticCurveTo(hw, hh, hw - cr, hh);
    s.lineTo(-hw + cr, hh);
    s.quadraticCurveTo(-hw, hh, -hw, hh - cr);
    s.lineTo(-hw, -hh + cr);
    s.quadraticCurveTo(-hw, -hh, -hw + cr, -hh);
    return s;
  };
  // 1. RJ45 clear polycarbonate 8P8C nose (z: -1.4 .. +4.3mm)
  const RJ_CRYSTAL = new THREE.ExtrudeGeometry(makeRoundedRect(8.8, 6.4, 0.7), {
    depth: 5.0, bevelEnabled: true, bevelThickness: 0.35, bevelSize: 0.32, bevelSegments: 3, curveSegments: 6,
  });
  RJ_CRYSTAL.translate(0, 0, -1.05);
  // 2. 8 individual gold 8P8C contact blades recessed inside the clear nose
  const pinShapes = [];
  for (let pi = 0; pi < 8; pi++) {
    const px = -3.15 + pi * 0.90;
    const ps = new THREE.Shape();
    ps.moveTo(px - 0.22, -2.6); ps.lineTo(px + 0.22, -2.6);
    ps.lineTo(px + 0.22, -1.4); ps.lineTo(px - 0.22, -1.4); ps.closePath();
    pinShapes.push(ps);
  }
  const RJ_PINS = new THREE.ExtrudeGeometry(pinShapes, { depth: 2.6, bevelEnabled: false });
  RJ_PINS.translate(0, 0, 0.4);
  // 3. Thin angled clear polycarbonate locking tab clip
  const RJ_LATCH = new THREE.ExtrudeGeometry(makeRoundedRect(3.2, 0.72, 0.25), {
    depth: 4.8, bevelEnabled: true, bevelThickness: 0.14, bevelSize: 0.14, bevelSegments: 2, curveSegments: 4,
  });
  RJ_LATCH.rotateX(-0.22);
  RJ_LATCH.translate(0, 3.5, 1.35);
  // 4. Sculpted pill-rounded molded polymer boot collar (z: 3.9 .. 9.3mm)
  const RJ_BOOT = new THREE.ExtrudeGeometry(makeRoundedRect(8.2, 6.0, 1.8), {
    depth: 4.0, bevelEnabled: true, bevelThickness: 0.72, bevelSize: 0.62, bevelSegments: 4, curveSegments: 8,
  });
  RJ_BOOT.translate(0, 0, 4.62);
  // 5. Low-profile curved snagless thumb-tab hood arching smoothly over the clip
  const hoodShape = new THREE.Shape();
  hoodShape.moveTo(-2.3, 2.7);
  hoodShape.quadraticCurveTo(0, 5.1, 2.3, 2.7);
  hoodShape.lineTo(1.8, 2.3);
  hoodShape.quadraticCurveTo(0, 4.1, -1.8, 2.3);
  hoodShape.closePath();
  const RJ_HOOD = new THREE.ExtrudeGeometry(hoodShape, {
    depth: 3.4, bevelEnabled: true, bevelThickness: 0.35, bevelSize: 0.28, bevelSegments: 3, curveSegments: 8,
  });
  RJ_HOOD.rotateX(0.14);
  RJ_HOOD.translate(0, 0.75, 4.7);
  // 6. Smoothly tapered ribbed strain-relief tail (LatheGeometry rotated to +Z, z: 8.6 .. 16.8mm -> seamless 2.52mm cable match)
  const makeStrainLathe = (pts2d) => {
    const g = new THREE.LatheGeometry(pts2d.map(([r, z]) => new THREE.Vector2(r, z)), 22);
    g.rotateX(Math.PI / 2);
    return g;
  };
  const RJ_TAIL = makeStrainLathe([
    [3.52, 8.6], [3.46, 9.2], [3.22, 9.9],
    [3.16, 10.3], [2.88, 10.7], [3.08, 11.1],
    [2.82, 11.5], [2.98, 11.9], [2.74, 12.3],
    [2.88, 12.7], [2.68, 13.3], [2.60, 14.8], [2.52, 16.8],
  ]);
  // 7. Smooth tapered Etherlighting light-pipe core & soft outer glow envelope (zero blocky cubes)
  const RJ_CORE = makeStrainLathe([
    [2.5, 1.5], [2.8, 4.8], [2.55, 8.8], [1.9, 12.8], [1.1, 15.8], [0.01, 16.2],
  ]);
  const RJ_HALO = makeStrainLathe([
    [0.01, 0.2], [4.9, 2.2], [5.4, 6.2], [4.6, 10.6], [3.6, 14.6], [2.2, 17.4], [0.01, 18.0],
  ]);
  // 8. Sculpted SFP/SFP+ die-cast housing, thin U-bail latch & tapered LC/DAC boot
  const SFP_CAGE = new THREE.ExtrudeGeometry(makeRoundedRect(11.6, 7.6, 0.8), {
    depth: 10.8, bevelEnabled: true, bevelThickness: 0.35, bevelSize: 0.35, bevelSegments: 3, curveSegments: 6,
  });
  SFP_CAGE.translate(0, 0, -1.0);
  const SFP_BAIL = new THREE.ExtrudeGeometry(makeRoundedRect(10.8, 0.9, 0.35), {
    depth: 1.2, bevelEnabled: true, bevelThickness: 0.16, bevelSize: 0.16, bevelSegments: 2, curveSegments: 4,
  });
  SFP_BAIL.translate(0, -3.55, 9.7);
  const SFP_BOOT = new THREE.ExtrudeGeometry(makeRoundedRect(7.4, 5.4, 1.3), {
    depth: 3.8, bevelEnabled: true, bevelThickness: 0.52, bevelSize: 0.45, bevelSegments: 3, curveSegments: 6,
  });
  SFP_BOOT.translate(0, 0, 10.3);
  const SFP_TAIL = makeStrainLathe([
    [3.15, 13.9], [2.95, 14.7], [2.62, 15.3], [2.82, 15.8],
    [2.48, 16.4], [2.65, 16.9], [2.32, 17.7], [2.15, 19.6], [1.95, 20.8],
  ]);
  const SFP_HALO = makeStrainLathe([
    [0.01, 1.0], [6.2, 4.0], [6.0, 10.5], [4.6, 15.0], [3.0, 19.2], [0.01, 20.6],
  ]);

  const shared = new Set([
    BOX, PLANE, CONE, CYL, CYL_WRAP, CYL_CAP, CYL_RING, CYL_BASE_RING,
    RJ_CRYSTAL, RJ_PINS, RJ_LATCH, RJ_BOOT, RJ_HOOD, RJ_TAIL, RJ_CORE, RJ_HALO,
    SFP_CAGE, SFP_BAIL, SFP_BOOT, SFP_TAIL, SFP_HALO,
  ]);

  const std = (color, metalness, roughness, extra = {}) => new THREE.MeshStandardMaterial({ color, metalness, roughness, ...extra });
  const phys = (color, metalness, roughness, extra = {}) => new THREE.MeshPhysicalMaterial({ color, metalness, roughness, ...extra });
  const basic = (color, extra = {}) => new THREE.MeshBasicMaterial({ color, ...extra });
  const line = (color, opacity = 1) => new THREE.LineBasicMaterial({ color, transparent: opacity < 1, opacity });
  const dashed = color => new THREE.LineDashedMaterial({ color, dashSize: 7, gapSize: 5 });
  const DECAL = { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 };

  const M = {
    frame: std(0x161b22, 0.65, 0.42),
    rail: std(0x2a313b, 0.75, 0.34),
    hole: basic(0x050709),
    tick: basic(0x9fb3bf, DECAL),
    panel: std(0x151c24, 0.55, 0.48, { transparent: true, opacity: 0.86 }),
    glass: phys(0x7cc4e8, 0.08, 0.06, { transparent: true, opacity: 0.22, depthWrite: false, clearcoat: 1.0, clearcoatRoughness: 0.08 }),
    body: std(0x25282e, 0.48, 0.45),
    ear: std(0x25282e, 0.62, 0.36),
    bodyUnknown: std(0x4a4e57, 0.3, 0.6, { transparent: true, opacity: 0.72 }),
    metal: std(0xa3adb8, 0.78, 0.3),
    plastic: std(0x22252a, 0.08, 0.68),
    plugBoot: std(0x14171c, 0.12, 0.58),
    inletSocket: std(0x0b0e12, 0.25, 0.75),
    inletPin: std(0xd8b85c, 0.85, 0.25),
    jack: std(0xd9dad6, 0.1, 0.6),
    jackUsed: std(0x38bdf8, 0.1, 0.5),
    sockUk: std(0xe7e6e1, 0.05, 0.55),
    battPlug: std(0x5b6270, 0.3, 0.55),
    battRing: std(0xc0262d, 0.1, 0.5),
    deep: basic(STATUS.remove, { transparent: true, opacity: 0.6, depthWrite: false }),
    glow: basic(CYAN, { transparent: true, opacity: 0.14, depthWrite: false, blending: THREE.AdditiveBlending }),
    ledCyan: basic(0x38bdf8, { toneMapped: false }),
    cur: line(CYAN, 0.75),
    airflowCold: basic(0x38bdf8, { transparent: true, opacity: 0.72 }),
    airflowHot: basic(0xf97316, { transparent: true, opacity: 0.78 }),
    edge: { keep: line(0x000000, 0.52), new: line(STATUS.new), remove: line(STATUS.remove), maybe: dashed(STATUS.maybe), unknown: dashed(0xa0a6ae), sel: line(CYAN) },
  };
  const FIN = {
    silver: std(0xc4cbd4, 0.74, 0.28),
    silverlight: std(0xd8dde3, 0.78, 0.22),
    meraki: std(0xd6dce2, 0.42, 0.36),
    white: std(0xe5e9ee, 0.05, 0.44),
    black: std(0x22262b, 0.42, 0.42),
    charcoal: std(0x1c2025, 0.36, 0.46),
    slate: std(0x3a434d, 0.48, 0.40),
    darkgrey: std(0x494f56, 0.52, 0.38),
    grey: std(0x787d82, 0.2, 0.56),
    teltonika: std(0x474d55, 0.58, 0.36),
  };
  const R = {
    none: new THREE.MeshBasicMaterial({ visible: false }),
    plastic: std(0x111316, 0.05, 0.85, { side: THREE.BackSide }),
    cage: std(0x9ca4ad, 0.88, 0.26, { side: THREE.BackSide }),
    dark: std(0x050607, 0, 0.95, { side: THREE.BackSide }),
    lens: std(0xffffff, 0, 0.06, { transparent: true, opacity: 0.24 }),
    glass: phys(0xa5dcf5, 0.1, 0.04, { transparent: true, opacity: 0.22, depthWrite: false, clearcoat: 1 }),
    knob: std(0x3a3f45, 0.35, 0.48),
    slot: std(0x0b0c0e, 0, 0.9),
  };
  const pinTex = {};
  for (const k of ['b', 't']) { const t = new THREE.CanvasTexture(paintPins(k)); t.colorSpace = THREE.SRGBColorSpace; pinTex[k] = t; R['pins' + k] = std(0xffffff, 0.3, 0.6, { map: t, side: THREE.BackSide }); }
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
  let unitBoxMap = new Map();        // unitId -> Box3 in world coordinates (for focusUnit)
  let unitGroups = [];               // { grp, face, zBase } for exploded view
  let sidePanelGroups = [];          // { grp, dir } for exploded view
  let doorPivots = [];               // { piv, side: 'f'|'r', baseRot }
  let dataLeadGroups = [];
  let powerLeadGroups = [];
  let thermalOverlayGroups = [];
  let gridHelper = null;

  let cut = ['f', 'r'].includes(opts.cut) ? opts.cut : 'all';
  const cutHalf = face => cut === 'all' || (face === 'r' ? 'r' : 'f') === cut;
  function trim(list, mid) {
    if (cut === 'all') return list;
    const out = [];
    for (const [x0, x1, y0, y1, z0, z1] of list) {
      const a = cut === 'r' ? Math.max(z0, mid) : z0, b = cut === 'f' ? Math.min(z1, mid) : z1;
      if (b - a > 0.05) out.push([x0, x1, y0, y1, a, b]);
    }
    return out;
  }

  let xray = !!opts.xray;
  let showCM = typeof opts.showCM === 'boolean' ? opts.showCM : null, lastSnapCM;
  let showLeads3 = opts.showLeads !== false;
  let showPower3 = opts.showPower !== false;
  let thermalOn = !!opts.thermal;
  let doorsOpen = !!opts.doorsOpen;
  let explodeTarget = Number(opts.explode) || 0;
  let explodeCur = explodeTarget;
  let doorAngleCur = doorsOpen ? 1 : 0;
  let theme3 = opts.theme || 'dark';
  let view = VIEWS[opts.view] ? opts.view : 'iso', rackSig = null, curId = null, dead = false, lost = false;
  let freeCam = false;
  let pendingFrame = null;
  const bm = m => (buildMats.push(m), m);

  function setBox(o, [x0, x1, y0, y1, z0, z1]) {
    o.position.set((x0 + x1) / 2, (y0 + y1) / 2, -(z0 + z1) / 2);
    o.scale.set(Math.abs(x1 - x0) || 0.01, Math.abs(y1 - y0) || 0.01, Math.abs(z1 - z0) || 0.01);
    return o;
  }
  const boxMesh = (mat, b) => setBox(new THREE.Mesh(BOX, mat), b);
  const mtx = new THREE.Matrix4(), qi = new THREE.Quaternion(), vp = new THREE.Vector3(), vs = new THREE.Vector3();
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
      [xL + 3, xR - 3, yB, yP, zA + 10, zB - 10],
      [xL + P, xL + P + post, yP, yT - 6, zA, zA + post], [xR - P - post, xR - P, yP, yT - 6, zA, zA + post],
      [xL + P, xL + P + post, yP, yT - 6, zB - post, zB], [xR - P - post, xR - P, yP, yT - 6, zB - post, zB],
      [xL + P, xR - P, yT - 30, yT - 6, zA, zA + post], [xL + P, xR - P, yT - 30, yT - 6, zB - post, zB],
      [xL + P, xL + P + post, yT - 30, yT - 6, zA, zB], [xR - P - post, xR - P, yT - 30, yT - 6, zA, zB],
    ];
    for (const z of [0, use - 20]) frame.push([xL + P, xR - P, top + 8, top + 22, z, z + 20], [xL + P, xR - P, yP, 0, z, z + 20]);
    for (const x of [-16, rw + 10]) frame.push([x, x + 6, top + 8, top + 22, 0, use], [x, x + 6, yP, 0, 0, use]);
    g.add(boxes(trim(frame, zMid), M.frame));

    const rails = [];
    for (const [z0, z1, fz0, fz1] of [[0, 3, 0, 22], [use - 3, use, use - 22, use]])
      rails.push([-16, 0, 0, top, z0, z1], [-16, -13, 0, top, fz0, fz1], [rw, rw + 16, 0, top, z0, z1], [rw + 13, rw + 16, 0, top, fz0, fz1]);
    g.add(boxes(trim(rails, zMid), M.rail));

    const holes = [], ticks = [];
    for (let n = 1; n <= r.size; n++) {
      const b = (n - 1) * U;
      for (const k of [6.35, 22.225, 38.1]) {
        const y0 = b + k - 3.5, y1 = b + k + 3.5;
        if (!(n % 5 === 0 && k === 22.225)) holes.push([-11.5, -4.5, y0, y1, -0.4, 0]);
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

    // Side panels (separate groups so Exploded View slides them cleanly outward)
    const leftSide = new THREE.Group();
    const lp = trim([[xL, xL + P, yB + 2, yT - 2, zA, zB]], zMid);
    if (lp.length) leftSide.add(boxes(lp, M.panel));
    g.add(leftSide); sidePanelGroups.push({ grp: leftSide, dir: -1 });

    const rightSide = new THREE.Group();
    const rp = trim([[xR - P, xR, yB + 2, yT - 2, zA, zB]], zMid);
    if (rp.length) rightSide.add(boxes(rp, M.panel));
    g.add(rightSide); sidePanelGroups.push({ grp: rightSide, dir: 1 });

    // Top roof panel
    const topP = trim([[xL, xR, yT - 6, yT, zF + 2, zR - 2]], zMid);
    if (topP.length) g.add(boxes(topP, M.panel));

    // Hinged Front & Rear Doors (swing open smoothly around left/right hinge posts)
    const mid = (yP + yT) / 2;
    const s = Math.min(24, Math.max(10, D.W * 0.03));
    const buildDoor = (side, z0, z1) => {
      if ((side === 'f' && cut === 'r') || (side === 'r' && cut === 'f')) return;
      const hingeX = side === 'f' ? xL + 4 : xR - 4;
      const hingeZ = -(z0 + z1) / 2;
      const piv = new THREE.Group();
      piv.position.set(hingeX, 0, hingeZ);
      const local = b => [b[0] - hingeX, b[1] - hingeX, b[2], b[3], b[4] + hingeZ, b[5] + hingeZ];
      const dPanels = [
        local([xL + 4, xL + 4 + s, yP + 2, yT - 10, z0 - 1, z1 + 1]),
        local([xR - 4 - s, xR - 4, yP + 2, yT - 10, z0 - 1, z1 + 1]),
        local([xL + 4, xR - 4, yT - 10 - s, yT - 10, z0 - 1, z1 + 1]),
        local([xL + 4, xR - 4, yP + 2, yP + 2 + s, z0 - 1, z1 + 1]),
      ];
      if (side === 'f') {
        dPanels.push(local([xR - 4 - s * 0.75, xR - 4 - s * 0.35, mid - 80, mid + 80, zF - 10, zF - 1]));
      } else {
        dPanels.push(local([xL + 4 + s * 0.35, xL + 4 + s * 0.75, mid - 80, mid + 80, zR + 1, zR + 10]));
      }
      const dGlass = [local([xL + 4 + s, xR - 4 - s, yP + 2 + s, yT - 10 - s, z0, z1])];
      piv.add(boxes(dPanels, M.panel), boxes(dGlass, M.glass));
      g.add(piv);
      doorPivots.push({ piv, side });
    };
    buildDoor('f', zF, zF + 4);
    buildDoor('r', zR - 4, zR);

    // Ground contact shadow plane underneath every cabinet (grounds it visually)
    const cshad = new THREE.Mesh(PLANE, bm(new THREE.MeshBasicMaterial({
      map: tex('cshadow', paintContactShadow),
      transparent: true,
      depthWrite: false,
      opacity: theme3 === 'light' ? 0.36 : 0.65,
    })));
    cshad.rotation.x = -Math.PI / 2;
    cshad.position.set(rw / 2, yB + 0.3, -(zF + zR) / 2);
    cshad.scale.set(D.W * 1.48, D.dep * 1.42, 1);
    g.add(cshad);

    // Floor glow and outline under the current rack
    if (isCur) {
      const glow = new THREE.Mesh(PLANE, bm(new THREE.MeshBasicMaterial({ map: tex('glow', paintGlow), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false })));
      glow.rotation.x = -Math.PI / 2; glow.position.set(rw / 2, yB + 0.6, -(zF + zR) / 2); glow.scale.set(D.W * 2.1, D.dep * 1.9, 1);
      const o = 24, pts = [[xL - o, zF - o], [xR + o, zF - o], [xR + o, zR + o], [xL - o, zR + o]].map(([x, z]) => new THREE.Vector3(x, yB + 1.2, -z));
      g.add(glow, new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), M.cur));
    }
    const name = `${r.name || r.id}  ·  ${r.size}U ${r.std || ''}${r.std ? '"' : ''}`;
    const tc = tex(`rack|${name}|${isCur}|${theme3}`, () => paintText(name, 64, isCur ? CYAN : (theme3 === 'light' ? '#1e293b' : '#9fb0bb'), theme3 === 'light' ? 'rgba(255,255,255,.88)' : 'rgba(8,14,22,.82)'));
    const tag = new THREE.Sprite(bm(new THREE.SpriteMaterial({ map: tc, transparent: true, depthWrite: false, toneMapped: false })));
    const th = Math.max(36, Math.min(58, D.W * 0.08));
    tag.scale.set(th * tc.image.width / tc.image.height, th, 1);
    tag.position.set(rw / 2, yT + TAG_LIFT + th / 2, -(zF + zR) / 2);
    g.add(tag);
  }

  // ------------------------------------------------------------ units

  function buildUnit(e, u, selId) {
    const { g, D } = e;
    const x = +u.x || 0, w = +u.w, h = +u.h;
    let y = +u.y || 0;
    if (!(w > 0 && h > 0)) return;
    const onShelf = !!u.onShelf;
    if (onShelf) for (const s of e.shelves) if (x < s.x1 && x + w > s.x0 && y >= s.y - 0.01 && y < s.y + SHELF_T) y = s.y + SHELF_T;
    const rear = u.face === 'r';
    const known = u.d > 0;
    const dd = known ? +u.d : D.use * 0.6;
    const lookR = (u.look || u.face) === 'r', inw = !onShelf && lookR !== rear;
    const z0 = onShelf ? (rear ? D.use - 3 - dd : 3) : inw ? (rear ? D.use : -dd) : rear ? D.use - dd : 0;
    const z1 = onShelf ? (rear ? D.use - 3 : 3 + dd) : inw ? (rear ? D.use + dd : 0) : rear ? D.use : dd;
    const sel = !!u.sel || (selId != null && u.id === selId);
    const shelf = u.draw === 'shelf';
    const fh = shelf ? Math.min(h, SHELF_LIP) : h;
    const yf = y;

    // Dedicated group per unit so Exploded View can smoothly translate units along Z
    const ug = new THREE.Group();
    g.add(ug);
    unitGroups.push({ grp: ug, face: rear ? 'r' : 'f' });

    // Record world-space Box3 for focusUnit()
    const worldX = g.position.x;
    unitBoxMap.set(u.id, new THREE.Box3(
      new THREE.Vector3(worldX + x, yf, -z1),
      new THREE.Vector3(worldX + x + w, yf + (shelf ? fh : h), -z0)
    ));

    const parts = [];
    const FS = typeof window !== 'undefined' && window.RACK_FACES && u.faceId && window.RACK_FACES[u.faceId];
    const isCyl = !shelf && FS && FS.shape === 'cylinder';
    const rel = (shelf || isCyl) ? null : reliefOf(u, w, fh);
    const bodyMat = !known ? M.bodyUnknown : (FS && FIN[FS.finish]) || M.body;
    const fz = lookR ? z1 : z0;
    const toXr = (fx, fw2) => lookR ? x + w - fx - fw2 : x + fx;
    let cylInfo = null;
    if (isCyl) {
      // True seamless 360-degree 3D cylindrical tower (UniFi Dream Router 7 / UDR / UDR 5G Max)
      const rad = Math.min(w, dd) / 2;
      const cx3 = x + w / 2, cz3 = -(z0 + z1) / 2;
      const footH = Math.min(3.5, h * 0.02), capH = Math.min(3.2, h * 0.02), bodyH = Math.max(10, h - footH - capH);
      cylInfo = { rad, cx3, cz3, footH, capH, bodyH };
    } else if (shelf) {
      const t = SHELF_T, zl = rear ? z1 - t : z0, zb = rear ? z0 : z1 - t;
      parts.push([x, x + w, y, y + t, z0, z1], [x, x + w, y, y + fh, zl, zl + t], [x, x + w, y, y + fh * 0.6, zb, zb + t],
        [x, x + t, y, y + 8, z0, z1], [x + w - t, x + w, y, y + 8, z0, z1]);
    } else if (u.draw === 'mgr' && u.pass > 0) {
      // Finger cable manager with rear pass-through holes (2.10.11): a hollow box, open at the fingers,
      // with a back plate at the rails cut by equal round holes spaced evenly across the width.
      const t = 2.5;
      parts.push([x, x + w, y, y + t, z0, z1], [x, x + w, y + h - t, y + h, z0, z1], [x, x + t, y, y + h, z0, z1], [x + w - t, x + w, y, y + h, z0, z1]);
      const n = Math.min(6, Math.round(u.pass)), bz = lookR ? z0 : z1 - t;
      const r = Math.min(h * 0.3, w / (n + 1) * 0.35), sh = new THREE.Shape();
      sh.moveTo(0, 0); sh.lineTo(w, 0); sh.lineTo(w, h); sh.lineTo(0, h); sh.lineTo(0, 0);
      for (let i = 1; i <= n; i++) { const hp = new THREE.Path(); hp.absarc(w * i / (n + 1), h / 2, r, 0, Math.PI * 2, true); sh.holes.push(hp); }
      const geo = new THREE.ExtrudeGeometry(sh, { depth: t, bevelEnabled: false, curveSegments: 20 });
      const plate = new THREE.Mesh(geo, bodyMat);
      plate.position.set(x, y, -(bz + t));
      plate.userData.unitId = u.id; ug.add(plate); picks.push(plate);
    } else parts.push([x, x + w, y, y + h, z0, z1]);

    const cutMat = rel && rel.holes.length ? (() => { const a = Array(6).fill(bodyMat); a[lookR ? 5 : 4] = R.none; return a; })() : null;
    for (const b of parts) {
      const m = cutMat ? setBox(new THREE.Mesh(BOX, cutMat), b) : boxMesh(bodyMat, b);
      m.userData.unitId = u.id; ug.add(m); picks.push(m);
    }

    // Rack ears
    if (rel && rel.earL && !u.ears) {
      const zA = lookR ? fz : fz - 2.5, zB = lookR ? fz + 2.5 : fz, zs = lookR ? [zB, zB + 0.3] : [zA - 0.3, zA];
      const sw = Math.min(9, rel.earL * 0.45), sh = 6.2, n = Math.max(1, Math.round(h / 44.45));
      for (const [f0, f1] of [[rel.fx0 - rel.earL, rel.fx0], [rel.fx1, rel.fx1 + rel.earR]]) {
        const X0 = toXr(f0, f1 - f0), X1 = X0 + (f1 - f0);
        const m = boxMesh(bodyMat, [X0, X1, y, y + h, zA, zB]);
        m.userData.unitId = u.id; ug.add(m); picks.push(m);
        const sx = (X0 + X1) / 2 + (X0 < x ? -1 : 1) * (f1 - f0) * 0.12;
        const yys = h < 30 ? [h / 2] : [6.35, 38.1];
        for (let i = 0; i < n; i++) for (const yy of yys)
          ug.add(boxMesh(R.slot, [sx - sw / 2, sx + sw / 2, y + i * 44.45 + yy - sh / 2, y + i * 44.45 + yy + sh / 2, zs[0], zs[1]]));
      }
    }
    if (u.ears && !shelf) {
      const E = u.ears, ex0 = +E.x, ex1 = ex0 + +E.w, ey0 = +E.y, ey1 = ey0 + +E.h, t = 2.5;
      const pz0 = rear ? D.use - t : 0, pz1 = rear ? D.use : t;
      for (const b of [[ex0, x, ey0, ey1], [x + w, ex1, ey0, ey1], [x, x + w, ey0, y], [x, x + w, y + h, ey1]]) {
        if (b[1] - b[0] < 0.5 || b[3] - b[2] < 0.5) continue;
        const m = boxMesh(M.ear, [b[0], b[1], b[2], b[3], pz0, pz1]);
        m.userData.unitId = u.id; ug.add(m); picks.push(m);
      }
    }

    // Physical rear IEC / DC power inlets rendered on the back of powered units
    if (u.inlets && u.inlets.length && !shelf && !isCyl) {
      const bz = lookR ? z0 : z1;
      const dir = lookR ? -1 : 1;
      for (const inl of u.inlets) {
        const ix = inl.x, iy = inl.y;
        const sw = 24, sh = 16;
        ug.add(boxMesh(M.inletSocket, [ix - sw / 2, ix + sw / 2, iy - sh / 2, iy + sh / 2, bz - (dir < 0 ? 4 : 0), bz + (dir > 0 ? 4 : 0)]));
        // Brass prongs inside inlet
        for (const px of [-5, 0, 5]) {
          ug.add(boxMesh(M.inletPin, [ix + px - 1, ix + px + 1, iy - 3, iy + 3, bz + dir * 2, bz + dir * 5]));
        }
      }
    }

    // The back panel's other parts, where the snapshot says the cables end: rear jacks and back ports, a UPS's
    // sockets, the battery connector of a UPS or battery pack, and the gland a hard-wired supply comes out of.
    if (u.jacks && u.jacks.length && !shelf) {
      const bz = lookR ? z0 : z1, dir = lookR ? -1 : 1;
      const zz = (a, b) => dir > 0 ? [bz + a, bz + b] : [bz - b, bz - a];
      const add = (mat, x0j, x1j, y0j, y1j, a, b) => ug.add(boxMesh(mat, [x0j, x1j, y0j, y1j, ...zz(a, b)]));
      for (const j of u.jacks) {
        const hw = j.w / 2, hh = j.h / 2, X0 = j.x - hw, X1 = j.x + hw, Y0 = j.y - hh, Y1 = j.y + hh;
        if (j.k === 'rj' || j.k === 'sfp') {
          add(j.used ? M.jackUsed : M.jack, X0, X1, Y0, Y1, 0, 1.2);
          add(M.inletSocket, X0 + j.w * 0.16, X1 - j.w * 0.16, Y0 + j.h * 0.22, Y1 - j.h * 0.22, 1.2, 1.5);
        } else if (j.k === 'uk') {                        // BS 1363: white socket, earth slot above live and neutral
          add(M.sockUk, X0, X1, Y0, Y1, 0, 2);
          add(M.inletSocket, j.x - 1.2, j.x + 1.2, j.y + hh * 0.2, j.y + hh * 0.62, 2, 2.3);
          for (const sx of [-0.3, 0.3]) add(M.inletSocket, j.x + j.w * sx - 2.2, j.x + j.w * sx + 2.2, j.y - hh * 0.45, j.y - hh * 0.3, 2, 2.3);
        } else if (j.k === 'c13' || j.k === 'c19') {      // IEC socket: black, three contacts
          add(M.inletSocket, X0, X1, Y0, Y1, 0, 3);
          for (const px of [-0.25, 0, 0.25]) add(M.inletPin, j.x + j.w * px - 0.9, j.x + j.w * px + 0.9, j.y - 2.5, j.y + 2.5, 3, 3.3);
        } else if (j.k === 'batt') {                      // battery connector: grey housing in a red surround
          add(M.battRing, X0 - 2, X1 + 2, Y0 - 2, Y1 + 2, 0, 1.5);
          add(M.battPlug, X0, X1, Y0, Y1, 1.5, 6);
        } else if (j.k === 'gland') {                     // cable gland for a hard-wired supply
          add(M.battPlug, j.x - 7, j.x + 7, j.y - 7, j.y + 7, 0, 5);
        }
      }
    }

    const eh = shelf ? fh : h;
    if (isCyl && cylInfo) {
      const { rad, cx3, cz3, footH, capH, bodyH } = cylInfo;
      const circ = 2 * Math.PI * rad;
      const b = u.fbox || { x0: 0, y0: 0, s: 1 };
      const ckey = `cyl|${u.faceId || ''}|${(u.poeOff || []).join(',')}|${u.label}|${u.model}|${rad.toFixed(1)}|${bodyH.toFixed(1)}|` +
        (u.ports || []).map(p => `${p.i}:${p.used ? 1 : 0}`).join(';');
      const cmap = tex(ckey, () => paintCylFace(u, FS, rad, bodyH, footH));
      const sideMat = bm(new THREE.MeshStandardMaterial({
        map: cmap,
        emissive: 0xffffff,
        emissiveMap: cmap,
        emissiveIntensity: 0.09,
        roughness: 0.44,
        metalness: 0.05,
      }));
      faceMats.push(sideMat);

      // Anti-slip recessed dark rubber base foot
      const foot = new THREE.Mesh(CYL, M.plastic);
      foot.scale.set(rad * 0.91, footH, rad * 0.91);
      foot.position.set(cx3, y + footH / 2, cz3);
      ug.add(foot);

      // Single seamless 360-degree cylinder with faceplate painted directly onto the side skin (zero floating layer)
      const cyl = new THREE.Mesh(CYL_WRAP, [sideMat, bodyMat, M.plastic]);
      cyl.scale.set(rad, bodyH, rad);
      cyl.position.set(cx3, y + footH + bodyH / 2, cz3);
      if (lookR) cyl.rotation.y = Math.PI;
      cyl.userData.unitId = u.id;
      cyl.userData.fports = u.ports || [];
      cyl.userData.fw = w;
      cyl.userData.fh = fh;
      cyl.userData.cylMap = { circ, bodyH, footH, xOff: (circ - FS.fw * b.s) / 2 };
      ug.add(cyl); picks.push(cyl);

      // Subtle beveled top rim + recessed UniFi cyan LED groove + flush inset top lid
      const cap = new THREE.Mesh(CYL_CAP, bodyMat);
      cap.scale.set(rad, capH, rad);
      cap.position.set(cx3, y + footH + bodyH + capH / 2, cz3);
      cap.userData.unitId = u.id; ug.add(cap); picks.push(cap);

      const halo = new THREE.Mesh(CYL_RING, M.ledCyan);
      halo.rotation.x = Math.PI / 2;
      halo.scale.set(rad * 0.92, rad * 0.92, rad * 0.92);
      halo.position.set(cx3, y + footH + bodyH + capH - 0.15, cz3);
      ug.add(halo);

      const lid = new THREE.Mesh(CYL, bodyMat);
      lid.scale.set(rad * 0.895, 1.2, rad * 0.895);
      lid.position.set(cx3, y + footH + bodyH + capH - 0.1, cz3);
      lid.userData.unitId = u.id; ug.add(lid); picks.push(lid);

      // Clean circular base ring for selection or non-keep status (never a square outline on a round tower)
      const ringCol = sel ? CYAN : (u.status !== 'keep' && STATUS[u.status]);
      if (ringCol) {
        const rMat = bm(basic(ringCol, { transparent: true, opacity: sel ? 0.95 : 0.82 }));
        const baseRing = new THREE.Mesh(CYL_BASE_RING, rMat);
        baseRing.rotation.x = Math.PI / 2;
        baseRing.scale.set(rad + (sel ? 2.0 : 1.2), rad + (sel ? 2.0 : 1.2), rad + (sel ? 2.0 : 1.2));
        baseRing.position.set(cx3, y + 1.1, cz3);
        ug.add(baseRing);
      }
      if (sel) {
        const sg = new THREE.Mesh(CYL, M.glow);
        sg.scale.set(rad + 2.4, h + 2.2, rad + 2.4);
        sg.position.set(cx3, yf + h / 2, cz3);
        ug.add(sg);
      }
    } else {
      // Faceplate texture
      const key = `face|${u.faceId || ''}|${(u.poeOff || []).join(',')}|${(u.usedSocks || []).join(',')}|${u.sock || ''}|${u.so || ''}|${JSON.stringify(u.tags || {})}|${JSON.stringify(u.labs || {})}|${JSON.stringify(u.eth || null)}|${u.label}|${u.lp ? u.lp.x + ',' + u.lp.y : ''}|${u.ls || 1}|${u.model}|${u.status}|${u.draw}|${w}|${fh}|` +
        (u.ports || []).map(p => `${p.x},${p.y},${p.w},${p.h},${p.sfp ? 1 : 0}${p.used ? 1 : 0}`).join(';');
      const map = tex(key, () => paintFace(u, w, fh));
      const fm = bm(new THREE.MeshStandardMaterial({ map, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.24, roughness: 0.48, metalness: 0.25, ...DECAL }));
      faceMats.push(fm);
      if (rel && rel.holes.length) {
        fm.alphaMap = tex('alpha|' + key, () => paintAlpha(u, w, fh, rel.holes));
        fm.alphaTest = 0.5;
        const toX = (fx, fw2) => lookR ? x + w - fx - fw2 : x + fx;
        const cavLocal = new Map();
        for (const o of rel.holes) {
          const X0 = toX(o.x, o.w), k2 = o.kind + '|' + (lookR ? 1 : 0) + '|' + o.pins;
          (cavLocal.get(k2) || cavLocal.set(k2, []).get(k2)).push([X0, X0 + o.w, yf + o.y, yf + o.y + o.h, lookR ? fz - o.dep : fz, lookR ? fz : fz + o.dep]);
        }
        for (const [k2, list] of cavLocal) {
          const [kind, rf, pins] = k2.split('|');
          ug.add(boxes(list, cavMat(kind, rf === '1', pins)));
        }
      }
      if (rel) {
        const addRel = (list, mat) => {
          if (!list.length) return;
          const arr = list.map(o => {
            const X0 = toXr(o.x, o.w);
            return [X0, X0 + o.w, yf + o.y, yf + o.y + o.h, lookR ? fz + 0.4 : fz - 0.4 - o.t, lookR ? fz + 0.4 + o.t : fz - 0.4];
          });
          ug.add(boxes(arr, mat));
        };
        addRel(rel.lens, R.lens);
        addRel(rel.glass, R.glass);
        addRel(rel.knobs, R.knob);
      }

      const face = new THREE.Mesh(PLANE, fm);
      face.position.set(x + w / 2, yf + fh / 2, lookR ? -(z1 + 0.4) : -(z0 - 0.4));
      face.scale.set(w, fh, 1);
      if (lookR) face.rotation.y = Math.PI;
      face.userData.unitId = u.id; face.userData.fports = u.ports || []; face.userData.fw = w; face.userData.fh = fh;
      ug.add(face); picks.push(face);

      // 3D Etherlighting port glow strips on UniFi Etherlighting switches
      if (u.eth && u.eth.on && u.eth.colors && u.ports && u.ports.length) {
        const bri = Math.max(0.15, Math.min(1, Number(u.eth.bri) || 0.85));
        const ethByCol = new Map();
        const fzGlow = lookR ? (z1 + 0.85) : (z0 - 0.85);
        for (const p of u.ports) {
          const ec = u.eth.colors[p.i];
          if (!ec || !/^#[0-9a-f]{6}$/i.test(ec)) continue;
          const px0 = lookR ? x + w - p.x - p.w : x + p.x;
          const py0 = yf + p.y;
          const list = ethByCol.get(ec) || ethByCol.set(ec, []).get(ec);
          const pad = 0.7;
          const t = 1.0;
          // 4-sided glowing bezel ring around the port opening
          list.push(
            [px0 - pad, px0 + p.w + pad, py0 + p.h - 0.3, py0 + p.h + pad + 0.4, fzGlow - 0.35, fzGlow + 0.35],
            [px0 - pad, px0 + p.w + pad, py0 - pad - 0.4, py0 + 0.3, fzGlow - 0.35, fzGlow + 0.35],
            [px0 - pad, px0 + t * 0.5, py0, py0 + p.h, fzGlow - 0.35, fzGlow + 0.35],
            [px0 + p.w - t * 0.5, px0 + p.w + pad, py0, py0 + p.h, fzGlow - 0.35, fzGlow + 0.35]
          );
        }
        for (const [ec, list] of ethByCol) {
          const gm = bm(new THREE.MeshBasicMaterial({
            color: ec,
            transparent: true,
            opacity: Math.min(0.88, 0.32 + 0.52 * bri),
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            toneMapped: false,
          }));
          ug.add(boxes(list, gm));
        }
      }

      const tmp = new THREE.BoxGeometry(w, eh, dd);
      const em = sel ? M.edge.sel : (u.status !== 'keep' && M.edge[u.status]) || (known ? M.edge.keep : M.edge.unknown);
      const lines = new THREE.LineSegments(new THREE.EdgesGeometry(tmp), em);
      tmp.dispose();
      lines.position.set(x + w / 2, yf + eh / 2, -(z0 + z1) / 2);
      if (lines.material.isLineDashedMaterial) lines.computeLineDistances();
      ug.add(lines);
      if (sel) ug.add(boxMesh(M.glow, [x - 2.5, x + w + 2.5, yf - 2.5, yf + eh + 2.5, z0 - 2.5, z1 + 2.5]));
    }
    if (u.deep) {
      const zb = lookR ? z0 : z1;
      ug.add(boxMesh(M.deep, [x - 1, x + w + 1, yf - 1, yf + eh + 1, zb - 1.5, zb + 1.5]));
    }

    // Thermal & Airflow Overlay per unit (hidden unless thermalOn is toggled)
    if (!shelf) {
      const thGrp = new THREE.Group();
      const tCol = thermalColor(u.watts);
      const tMat = bm(new THREE.MeshBasicMaterial({ color: tCol, transparent: true, opacity: u.watts > 0 ? 0.34 : 0.14, depthWrite: false }));
      if (isCyl && cylInfo) {
        const tc = new THREE.Mesh(CYL, tMat);
        tc.scale.set(cylInfo.rad + 1.5, eh + 3, cylInfo.rad + 1.5);
        tc.position.set(cylInfo.cx3, yf + eh / 2, cylInfo.cz3);
        thGrp.add(tc);
      } else {
        thGrp.add(boxMesh(tMat, [x - 1.5, x + w + 1.5, yf - 1.5, yf + eh + 1.5, z0 - 1.5, z1 + 1.5]));
      }

      // Cold intake (front) and hot exhaust (rear) 3D streamlines for active powered units
      if ((u.watts || 0) >= 15) {
        const streams = u.watts >= 200 ? 3 : 2;
        for (let i = 0; i < streams; i++) {
          const sx = x + w * ((i + 1) / (streams + 1));
          const sy = yf + eh * 0.5;
          // Cold intake arrow entering front (+z -> 0)
          const cCurve = new THREE.CatmullRomCurve3([
            new THREE.Vector3(sx, sy - 18, -(z0 - 135)),
            new THREE.Vector3(sx, sy - 6, -(z0 - 65)),
            new THREE.Vector3(sx, sy, -(z0 - 8)),
          ]);
          thGrp.add(new THREE.Mesh(new THREE.TubeGeometry(cCurve, 14, 3.2, 6, false), M.airflowCold));
          const cTip = new THREE.Mesh(CONE, M.airflowCold);
          cTip.scale.set(8, 18, 8);
          cTip.rotation.x = -Math.PI / 2;
          cTip.position.set(sx, sy, -(z0 - 10));
          thGrp.add(cTip);

          // Hot rising exhaust plume exiting rear (-z)
          const hCurve = new THREE.CatmullRomCurve3([
            new THREE.Vector3(sx, sy, -(z1 + 8)),
            new THREE.Vector3(sx, sy + 18, -(z1 + 78)),
            new THREE.Vector3(sx, sy + 58 + Math.min(60, u.watts * 0.15), -(z1 + 150)),
          ]);
          const hotMat = u.watts >= 220 ? bm(basic(0xef4444, { transparent: true, opacity: 0.8 })) : M.airflowHot;
          thGrp.add(new THREE.Mesh(new THREE.TubeGeometry(hCurve, 16, 3.6, 6, false), hotMat));
          const hTip = new THREE.Mesh(CONE, hotMat);
          hTip.scale.set(8.5, 20, 8.5);
          hTip.rotation.x = -Math.PI * 0.36;
          hTip.position.set(sx, sy + 62 + Math.min(60, u.watts * 0.15), -(z1 + 154));
          thGrp.add(hTip);
        }
      }
      thGrp.visible = thermalOn;
      ug.add(thGrp);
      thermalOverlayGroups.push(thGrp);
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
    buildMats = []; faceMats = []; picks = []; trayGroups = []; rackBoxes = [];
    unitBoxMap.clear(); unitGroups = []; sidePanelGroups = []; doorPivots = [];
    dataLeadGroups = []; powerLeadGroups = []; thermalOverlayGroups = [];
    gridHelper = null;
    content = null;
  }

  function applyThemeVisuals() {
    if (theme3 === 'light') {
      hemi.color.setHex(0xffffff); hemi.groundColor.setHex(0xd4dce6); hemi.intensity = 1.65;
      key.intensity = 1.35; rim.color.setHex(0x38bdf8); rim.intensity = 0.35;
      renderer.toneMappingExposure = 1.18;
    } else if (theme3 === 'blueprint') {
      hemi.color.setHex(0x7dd3fc); hemi.groundColor.setHex(0x041220); hemi.intensity = 1.25;
      key.intensity = 1.2; rim.color.setHex(0x38bdf8); rim.intensity = 0.9;
      renderer.toneMappingExposure = 1.08;
    } else {
      hemi.color.setHex(0xdceeff); hemi.groundColor.setHex(0x0c1520); hemi.intensity = 1.35;
      key.intensity = 1.55; rim.color.setHex(0x7dd3fc); rim.intensity = 0.6;
      renderer.toneMappingExposure = 1.12;
    }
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
      g.position.x = cursor - D.xL;
      content.add(g);
      byId.set(r.id, { g, r, D, shelves: [] });
      rackBoxes.push({ id: r.id, box: new THREE.Box3(new THREE.Vector3(cursor, D.yB, -D.zR), new THREE.Vector3(cursor + D.W, D.yT + TAG_LIFT + 60, -D.zF)) });
      buildCabinet(g, r, D, r.id === snap.cur);
      cursor += D.W + GAP; maxDep = Math.max(maxDep, D.dep);
    }

    const units = (snap.units || []).filter(u => u && cutHalf(u.face));
    for (const u of units) {
      const e = u?.draw === 'shelf' && byId.get(u.rack), x = +u.x || 0;
      if (e && u.w > 0) e.shelves.push({ x0: x, x1: x + +u.w, y: +u.y || 0 });
    }
    for (const u of units) { const e = byId.get(u?.rack); if (e) buildUnit(e, u, snap.sel); }

    // Data patch leads + realistic sculpted 3D RJ45 / SFP connectors
    const PLUG_HEX = {
      white: '#f1f5f9', black: '#1e242c', grey: '#64748b', blue: '#2563eb',
      cyan: '#06b6d4', green: '#16a34a', yellow: '#eab308', orange: '#ea580c',
      red: '#dc2626', purple: '#9333ea',
    };
    const leadMats = new Map();
    const plugMats = new Map();
    const plugGoldMat = bm(std('#f0c44d', 0.92, 0.16));
    const plugSfpMetal = bm(std('#b8c3cf', 0.85, 0.24));
    const plugClearMat = bm(phys(0xeaf4ff, 0.04, 0.08, {
      transparent: true, opacity: 0.44, depthWrite: false, clearcoat: 1.0, clearcoatRoughness: 0.06,
    }));
    const plugFrostMat = bm(phys(0xeef6fc, 0.04, 0.18, {
      transparent: true, opacity: 0.56, depthWrite: false, clearcoat: 0.75, clearcoatRoughness: 0.14,
    }));
    const getPlugMat = (plugKey, cableCol, etherCol, etherBri) => {
      const isTrans = plugKey === 'transparent';
      if (isTrans && etherCol && /^#[0-9a-f]{6}$/i.test(etherCol)) {
        const b = Math.max(0.15, Math.min(1, Number(etherBri) || 0.85));
        const k = `glow|${etherCol}|${Math.round(b * 20)}`;
        if (!plugMats.has(k)) {
          const c = new THREE.Color(etherCol);
          const lit = c.clone().lerp(new THREE.Color(0xffffff), 0.26);
          plugMats.set(k, {
            boot: bm(phys(lit, 0.04, 0.16, {
              emissive: c, emissiveIntensity: 0.75 + 1.3 * b,
              transparent: true, opacity: 0.82, clearcoat: 0.85, clearcoatRoughness: 0.12,
            })),
            crystal: bm(phys(lit, 0.04, 0.09, {
              emissive: c, emissiveIntensity: 0.65 + 1.15 * b,
              transparent: true, opacity: 0.72, clearcoat: 1.0, clearcoatRoughness: 0.08,
            })),
            core: bm(new THREE.MeshBasicMaterial({
              color: c.clone().lerp(new THREE.Color(0xffffff), 0.45),
              transparent: true, opacity: Math.min(0.92, 0.36 + 0.52 * b),
              toneMapped: false,
            })),
            halo: bm(new THREE.MeshBasicMaterial({
              color: c, transparent: true, opacity: Math.min(0.42, 0.11 + 0.26 * b),
              blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
            })),
          });
        }
        return plugMats.get(k);
      }
      if (isTrans) return { boot: plugFrostMat, crystal: plugClearMat, core: null, halo: null };
      const hex = plugKey === 'match'
        ? cableCol
        : (/^#[0-9a-f]{6}$/i.test(plugKey) ? plugKey : (PLUG_HEX[plugKey] || PLUG_HEX.white));
      const k = `solid|${hex}`;
      if (!plugMats.has(k)) {
        plugMats.set(k, {
          boot: bm(std(hex, 0.03, 0.46)),
          crystal: plugClearMat,
          core: null,
          halo: null,
        });
      }
      return plugMats.get(k);
    };

    const _zUp = new THREE.Vector3(0, 1, 0);
    const _xAlt = new THREE.Vector3(1, 0, 0);
    const _mx = new THREE.Matrix4();
    const _axX = new THREE.Vector3(), _axY = new THREE.Vector3(), _axZ = new THREE.Vector3();

    const addDataConnector = (parent, ep, nx, isSfp, media, plugKey, cableCol, etherCol, etherBri) => {
      _axZ.copy(nx).sub(ep);
      const segLen = _axZ.length();
      if (segLen < 1.0) return null;
      _axZ.divideScalar(segLen);
      // Keep connector upright (+Y up) with zero roll around the port axis
      if (Math.abs(_axZ.y) > 0.96) _axX.crossVectors(_xAlt, _axZ).normalize();
      else _axX.crossVectors(_zUp, _axZ).normalize();
      _axY.crossVectors(_axZ, _axX).normalize();
      _mx.makeBasis(_axX, _axY, _axZ);

      const g = new THREE.Group();
      g.position.copy(ep);
      g.quaternion.setFromRotationMatrix(_mx);
      const pm = getPlugMat(plugKey, cableCol, etherCol, etherBri);

      if (isSfp) {
        // Sculpted die-cast SFP/SFP+ transceiver + thin bail latch + chamfered boot + tapered ribbed tail
        g.add(new THREE.Mesh(SFP_CAGE, plugSfpMetal));
        g.add(new THREE.Mesh(SFP_BAIL, pm.boot));
        g.add(new THREE.Mesh(SFP_BOOT, pm.boot));
        const tail = new THREE.Mesh(SFP_TAIL, pm.boot);
        if (media === 'dac') tail.scale.set(1.22, 1.22, 1.0);
        g.add(tail);
        if (pm.core) {
          const core = new THREE.Mesh(RJ_CORE, pm.core);
          core.position.set(0, 0, 5.2);
          core.scale.set(0.75, 0.72, 0.65);
          g.add(core);
        }
        if (pm.halo) g.add(new THREE.Mesh(SFP_HALO, pm.halo));
        parent.add(g);
        return { dir: _axZ.clone(), exit: 19.6, minOut: 32.0 };
      }

      // Sculpted RJ45 modular plug: clear crystal body + 8 gold blades + thin release clip + pill-rounded boot + ribbed tapered strain-relief tail
      g.add(new THREE.Mesh(RJ_CRYSTAL, pm.crystal));
      g.add(new THREE.Mesh(RJ_PINS, plugGoldMat));
      g.add(new THREE.Mesh(RJ_LATCH, pm.crystal));
      g.add(new THREE.Mesh(RJ_BOOT, pm.boot));
      g.add(new THREE.Mesh(RJ_HOOD, pm.boot));
      g.add(new THREE.Mesh(RJ_TAIL, pm.boot));
      if (pm.core) g.add(new THREE.Mesh(RJ_CORE, pm.core));
      if (pm.halo) g.add(new THREE.Mesh(RJ_HALO, pm.halo));
      parent.add(g);
      return { dir: _axZ.clone(), exit: 16.0, minOut: 29.0 };
    };

    for (const e of byId.values()) {
      const lg = new THREE.Group();
      e.g.add(lg);
      e.dataLeads = lg;
      dataLeadGroups.push(lg);
      const pg = new THREE.Group();
      e.g.add(pg);
      e.powerLeads = pg;
      powerLeadGroups.push(pg);
    }

    for (const l of snap.leads || []) {
      const e = byId.get(l?.rack); if (!e) continue;
      if (cut !== 'all' && Array.isArray(l.ends) && !l.ends.some(cutHalf)) continue;
      const pts = [];
      for (const p of l.pts || []) {
        if (!Array.isArray(p) || p.length < 3 || !p.every(Number.isFinite)) continue;
        const v = new THREE.Vector3(p[0], p[1], -p[2]);
        if (!pts.length || pts[pts.length - 1].distanceTo(v) > 0.5) pts.push(v);
      }
      if (pts.length < 2) continue;
      const col = /^#[0-9a-f]{6}$/i.test(l.color) ? l.color : '#38bdf8';
      const plugKey = l.plug || 'white';
      const em = Array.isArray(l.endMeta) ? l.endMeta : [{}, {}];

      // Draw sculpted 3D RJ45 / SFP connectors and align cable exit cleanly with each tapered boot tip
      let drawPts = pts.map(p => p.clone());
      const nLast = pts.length - 1;
      const isDirectSameRow = !!(l.direct && pts.length <= 4 && Math.abs(pts[0].y - pts[nLast].y) < 3);
      const m0 = em[0] || {};
      let c0 = null, c1 = null;
      if (!m0.ext && !m0.brush && (cut === 'all' || !Array.isArray(l.ends) || cutHalf(l.ends[0]))) {
        const isSfp0 = !!(m0.sfp || l.media === 'fibre' || l.media === 'dac');
        const nx0 = isDirectSameRow ? new THREE.Vector3(pts[0].x, pts[0].y, pts[1].z) : pts[1];
        c0 = addDataConnector(e.dataLeads, pts[0], nx0, isSfp0, l.media, plugKey, col, m0.etherColor, m0.etherBri);
      }
      const m1 = em[1] || {};
      if (!m1.ext && !m1.brush && (cut === 'all' || !Array.isArray(l.ends) || cutHalf(l.ends[1]))) {
        const isSfp1 = !!(m1.sfp || l.media === 'fibre' || l.media === 'dac');
        const nx1 = isDirectSameRow ? new THREE.Vector3(pts[nLast].x, pts[nLast].y, pts[nLast - 1].z) : pts[nLast - 1];
        c1 = addDataConnector(e.dataLeads, pts[nLast], nx1, isSfp1, l.media, plugKey, col, m1.etherColor, m1.etherBri);
      }

      // Ensure cables exit straight out of the tapered boot tip without piercing, reversing, or kinking the boot
      if (drawPts.length === 2) {
        const mid = [];
        if (c0) {
          drawPts[0].copy(pts[0]).addScaledVector(c0.dir, c0.exit);
          mid.push(pts[0].clone().addScaledVector(c0.dir, c0.minOut));
        }
        if (c1) {
          mid.push(pts[1].clone().addScaledVector(c1.dir, c1.minOut));
          drawPts[1].copy(pts[1]).addScaledVector(c1.dir, c1.exit);
        }
        if (mid.length) drawPts = [drawPts[0], ...mid, drawPts[1]];
      } else {
        const _tmp = new THREE.Vector3();
        // Find contiguous run of interior vertices that sit on (or short of minOut from) each connector's exit plane
        const planeSpan = (ep, c, startIdx, step) => {
          if (!c) return null;
          const seg = _tmp.copy(pts[startIdx]).sub(ep).dot(c.dir);
          if (seg < 1.0) return null;
          const idxs = [];
          for (let k = startIdx; k >= 1 && k <= nLast - 1; k += step) {
            const d = _tmp.copy(pts[k]).sub(ep).dot(c.dir);
            if (d < seg - 1.5 || d >= c.minOut) break;
            idxs.push(k);
          }
          return { ep, c, seg, idxs };
        };
        const sp0 = planeSpan(pts[0], c0, 1, 1);
        const sp1 = planeSpan(pts[nLast], c1, nLast - 1, -1);

        if (sp0 && sp1 && c0.dir.dot(c1.dir) > 0.95) {
          const set0 = new Set(sp0.idxs);
          const overlap = sp1.idxs.some(k => set0.has(k));
          if (overlap) {
            // Both ends share one clearance plane (e.g. Vertical direct, Orthogonal direct, Via side, Cable manager)
            const all = new Set([...sp0.idxs, ...sp1.idxs]);
            const target = Math.max(
              pts[0].dot(c0.dir) + c0.minOut,
              pts[nLast].dot(c0.dir) + c1.minOut,
              pts[1].dot(c0.dir),
              pts[nLast - 1].dot(c0.dir)
            );
            for (const k of all) {
              const cur = drawPts[k].dot(c0.dir);
              if (target > cur) drawPts[k].addScaledVector(c0.dir, target - cur);
            }
          } else {
            // Disjoint same-side runs (e.g. brush loop-behind): push each side's exit plane independently
            const t0 = pts[0].dot(c0.dir) + c0.minOut;
            for (const k of sp0.idxs) {
              const cur = drawPts[k].dot(c0.dir);
              if (t0 > cur) drawPts[k].addScaledVector(c0.dir, t0 - cur);
            }
            const t1 = pts[nLast].dot(c1.dir) + c1.minOut;
            for (const k of sp1.idxs) {
              const cur = drawPts[k].dot(c1.dir);
              if (t1 > cur) drawPts[k].addScaledVector(c1.dir, t1 - cur);
            }
          }
        } else {
          if (sp0 && sp0.idxs.length) {
            const t0 = pts[0].dot(c0.dir) + c0.minOut;
            for (const k of sp0.idxs) {
              const cur = drawPts[k].dot(c0.dir);
              if (t0 > cur) drawPts[k].addScaledVector(c0.dir, t0 - cur);
            }
          }
          if (sp1 && sp1.idxs.length) {
            const t1 = pts[nLast].dot(c1.dir) + c1.minOut;
            for (const k of sp1.idxs) {
              const cur = drawPts[k].dot(c1.dir);
              if (t1 > cur) drawPts[k].addScaledVector(c1.dir, t1 - cur);
            }
          }
        }

        if (c0) drawPts[0].copy(pts[0]).addScaledVector(c0.dir, c0.exit);
        if (c1) drawPts[nLast].copy(pts[nLast]).addScaledVector(c1.dir, c1.exit);
      }

      const isSameRowLoop = isDirectSameRow && drawPts.length <= 4;
      const curve = isSameRowLoop ? hangCurve(drawPts[0], drawPts[drawPts.length - 1], drawPts[1]) : leadCurve(drawPts, 20);
      const segs = Math.round(Math.min(700, Math.max(18, curve.getLength() / 3.0)));
      const radius = l.media === 'fibre' ? 1.85 : l.media === 'dac' ? 3.3 : 2.52;
      const mk = col + '|' + (l.media || 'cat6');
      if (!leadMats.has(mk)) leadMats.set(mk, bm(std(col, l.media === 'dac' ? 0.25 : 0.04, 0.36)));
      e.dataLeads.add(new THREE.Mesh(new THREE.TubeGeometry(curve, segs, radius, 12, false), leadMats.get(mk)));
    }

    // Physical 3D Power Cables (heavy-gauge insulated cords + IEC/UK plug boots)
    const pwrMats = new Map();
    for (const pl of snap.powerLeads || []) {
      const e = byId.get(pl?.rack); if (!e) continue;
      const pts = [];
      for (const p of pl.pts || []) {
        if (!Array.isArray(p) || p.length < 3 || !p.every(Number.isFinite)) continue;
        const v = new THREE.Vector3(p[0], p[1], -p[2]);
        if (!pts.length || pts[pts.length - 1].distanceTo(v) > 0.5) pts.push(v);
      }
      if (pts.length < 2) continue;
      const curve = leadCurve(pts, 48);
      const segs = Math.round(Math.min(500, Math.max(20, curve.getLength() / 4.5)));
      const col = /^#[0-9a-f]{6}$/i.test(pl.color) ? pl.color : '#f59e0b';
      if (!pwrMats.has(col)) pwrMats.set(col, bm(std(col, 0.1, 0.56)));
      e.powerLeads.add(new THREE.Mesh(new THREE.TubeGeometry(curve, segs, 4.8, 9, false), pwrMats.get(col)));

      // Moulded IEC/UK plug boots at both endpoints, seated against the socket and running back along the cable
      // (a hard-wired supply's free end has no plug)
      const n = pts.length;
      for (const [ep, nx] of [[pts[0], pts[1]], [pts[n - 1], pts[n - 2]]]) {
        if (pl.kind === 'hw' && ep === pts[n - 1]) continue;
        const along = nx.clone().sub(ep);
        const off = Math.min(12, along.length() / 2);
        const at = ep.clone().addScaledVector(along.normalize(), off);
        const boot = new THREE.Mesh(BOX, M.plugBoot);
        boot.position.copy(at);
        boot.scale.set(16, 13, 24);
        e.powerLeads.add(boot);
        const collar = new THREE.Mesh(BOX, pwrMats.get(col));
        collar.position.copy(at);
        collar.scale.set(11, 10, 29);
        e.powerLeads.add(collar);
      }
    }

    // Cable management trays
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

    // Architectural raised-floor tile grid
    if (racks.length) {
      const size = Math.ceil((Math.max(cursor, maxDep) + 3200) / 500) * 500;
      const c1 = theme3 === 'light' ? 0x94a3b8 : theme3 === 'blueprint' ? 0x38bdf8 : 0x1e5c80;
      const c2 = theme3 === 'light' ? 0xcbd5e1 : theme3 === 'blueprint' ? 0x0c3454 : 0x10283c;
      gridHelper = new THREE.GridHelper(size, size / 300, c1, c2);
      Object.assign(gridHelper.material, { transparent: true, opacity: theme3 === 'light' ? 0.45 : 0.32, depthWrite: false });
      bm(gridHelper.material);
      gridHelper.position.set((cursor - GAP) / 2, -61.5, -(maxDep / 2 - 45));
      content.add(gridHelper);
    }

    for (const [k, t] of texCache) if (!usedTex.has(k)) { t.dispose(); texCache.delete(k); }
    applyThemeVisuals();
    applyXray();
    applyCM();
    applyVisibility();
    applyTransforms();

    const sig = racks.map(r => [r.id, r.size, r.mm, r.dep, r.use, r.rw].join(',')).join('|');
    if (rackSig === null) frame(view, [snap.cur], false);
    else if (sig !== rackSig) frame(view, null, true);
    rackSig = sig;
    requestRender();
    rehover();
  }

  function applyXray() {
    const set = (m, o, dw) => { m.opacity = o; m.transparent = o < 1; m.depthWrite = dw; m.needsUpdate = true; };
    const bp = theme3 === 'blueprint';
    set(M.panel, xray || bp ? 0.06 : 0.86, !(xray || bp));
    set(M.glass, xray || bp ? 0.05 : 0.22, false);
    set(M.body, xray ? 0.42 : bp ? 0.68 : 1, !xray && !bp);
    for (const m of Object.values(FIN)) set(m, xray ? 0.45 : bp ? 0.72 : 1, !xray && !bp);
    set(M.bodyUnknown, xray ? 0.35 : 0.72, !xray);
    for (const m of faceMats) set(m, xray ? 0.88 : 1, true);
    for (const m of faceMats) if (m.userData?.keepAlpha) { m.transparent = true; m.needsUpdate = true; }
  }
  function applyCM() { for (const g of trayGroups) g.visible = !!showCM; }
  function applyVisibility() {
    for (const g of dataLeadGroups) g.visible = !!showLeads3;
    for (const g of powerLeadGroups) g.visible = !!showPower3;
    for (const g of thermalOverlayGroups) g.visible = !!thermalOn;
  }
  function applyTransforms() {
    const angle = doorAngleCur * Math.PI * 0.58; // up to ~105 deg open
    for (const d of doorPivots) {
      d.piv.rotation.y = d.side === 'f' ? -angle : -angle;
    }
    const dz = explodeCur * 280;
    const dx = explodeCur * 210;
    for (const u of unitGroups) {
      u.grp.position.z = u.face === 'r' ? -dz : dz;
    }
    for (const sp of sidePanelGroups) {
      sp.grp.position.x = sp.dir * dx;
    }
  }

  // ------------------------------------------------------------ camera

  function frameBox(box, dirVec, animate, margin = 1.08) {
    const dir = dirVec.clone().normalize();
    const target = box.getCenter(new THREE.Vector3());
    const right = new THREE.Vector3(0, 1, 0).cross(dir);
    if (right.lengthSq() < 1e-6) right.set(1, 0, 0);
    right.normalize();
    const up = dir.clone().cross(right).normalize();
    const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2), tanH = tanV * camera.aspect;
    let dist = 0;
    for (let i = 0; i < 8; i++) {
      const c = new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).sub(target);
      const z = c.dot(dir);
      dist = Math.max(dist, z + Math.abs(c.dot(right)) / tanH, z + Math.abs(c.dot(up)) / tanV);
    }
    dist = Math.min(controls.maxDistance, Math.max(controls.minDistance, dist * margin));
    const pos = target.clone().addScaledVector(dir, dist);
    if (!animate || reduceMotion) { anim = null; camera.position.copy(pos); controls.target.copy(target); controls.update(); requestRender(); return; }
    const d0 = camera.position.clone().sub(controls.target);
    anim = { t0: controls.target.clone(), t1: target, r0: d0.length(), r1: dist, q: new THREE.Quaternion().setFromUnitVectors(d0.normalize(), dir), d0, start: performance.now(), ms: 620 };
    requestRender();
  }

  function frame(name, ids, animate, along) {
    if (!along) { view = VIEWS[name] ? name : 'iso'; freeCam = false; }
    pendingFrame = (el.clientWidth && el.clientHeight) ? null : { ids };
    const dir = along ? along.clone().normalize() : new THREE.Vector3(...VIEWS[view]).normalize();
    const box = new THREE.Box3();
    for (const rb of rackBoxes) if (!ids || ids.includes(rb.id)) box.union(rb.box);
    if (box.isEmpty()) for (const rb of rackBoxes) box.union(rb.box);
    if (box.isEmpty()) box.set(new THREE.Vector3(-400, -60, -1000), new THREE.Vector3(400, 2000, 50));
    frameBox(box, dir, animate, 1.08);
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

  let raf = 0, lastT = 0;
  function requestRender() { if (!raf && !dead) raf = requestAnimationFrame(renderFrame); }
  function renderFrame(now) {
    raf = 0;
    if (dead || lost) return;
    const dt = lastT ? Math.min(0.05, (now - lastT) / 1000) : 1 / 60;
    lastT = now;

    if (anim) stepAnim();
    const moving = stepKeys();

    // Smooth exponential damping for hinged doors and exploded-depth separation
    let morphing = false;
    const dTarget = doorsOpen ? 1 : 0;
    if (Math.abs(doorAngleCur - dTarget) > 0.002) {
      doorAngleCur = reduceMotion ? dTarget : THREE.MathUtils.damp(doorAngleCur, dTarget, 8, dt);
      if (Math.abs(doorAngleCur - dTarget) <= 0.002) doorAngleCur = dTarget;
      morphing = true;
    }
    if (Math.abs(explodeCur - explodeTarget) > 0.002) {
      explodeCur = reduceMotion ? explodeTarget : THREE.MathUtils.damp(explodeCur, explodeTarget, 8, dt);
      if (Math.abs(explodeCur - explodeTarget) <= 0.002) explodeCur = explodeTarget;
      morphing = true;
    }
    if (morphing) applyTransforms();

    controls.update();
    renderer.render(scene, camera);
    if (anim || moving || morphing) requestRender();
  }

  const KEYS = { w: 'up', arrowup: 'up', s: 'down', arrowdown: 'down', a: 'left', arrowleft: 'left', d: 'right', arrowright: 'right', q: 'rotL', e: 'rotR' };
  const held = new Set(), pressT = new Map(); let keyT = 0;
  const TAP_MS = 140;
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
    if (turn) {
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
  let down = null, panning = false;
  const onMouseDown = ev => {
    // Prevent browser autoscroll when holding middle mouse button to hand-pan
    if (ev.button === 1) ev.preventDefault();
  };
  const onAuxClick = ev => { if (ev.button === 1) ev.preventDefault(); };
  const onDown = ev => {
    if (ev.button === 1 || ev.button === 2) {
      if (ev.button === 1) ev.preventDefault();
      panning = true;
      canvas.style.cursor = 'grabbing';
      down = null;
      return;
    }
    if (ev.isPrimary !== false) down = ev.button === 0 ? { x: ev.clientX, y: ev.clientY } : null;
  };
  const onUp = ev => {
    if (panning && (ev.button === 1 || ev.button === 2)) {
      panning = false;
      canvas.style.cursor = '';
      return;
    }
    if (!down || ev.button !== 0 || ev.isPrimary === false) return;
    const moved = Math.hypot(ev.clientX - down.x, ev.clientY - down.y);
    down = null;
    if (moved < 5) bridge.select?.(hitUnit(ev));
  };
  const onWinUp = () => { if (panning) { panning = false; canvas.style.cursor = ''; } };
  function hoverPort() {
    hovFrame = 0; const ev = hovEv; if (!ev || panning) return;
    const r = canvas.getBoundingClientRect();
    ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObjects(picks, false)[0];
    canvas.style.cursor = hit ? 'pointer' : '';
    let port = null, unit = null;
    if (hit && hit.uv && hit.object.userData.fports) {
      const { fports, fw, fh, cylMap } = hit.object.userData;
      const x = cylMap ? hit.uv.x * cylMap.circ - cylMap.xOff : hit.uv.x * fw;
      const y = cylMap ? cylMap.footH + hit.uv.y * cylMap.bodyH : hit.uv.y * fh;
      let k = -1, best = 1.0001;
      fports.forEach((p, j) => { const dx = Math.max(p.x - x, 0, x - p.x - p.w), dy = Math.max(p.y - y, 0, y - p.y - p.h), dd = Math.hypot(dx, dy); if (dd < best) { best = dd; k = j; } });
      if (k >= 0) { unit = hit.object.userData.unitId; port = fports[k].i != null ? fports[k].i : k; }
    }
    const key = unit ? unit + ':' + port : '';
    if (key || hovKey) bridge.hover?.(key ? { unit, port, x: ev.clientX, y: ev.clientY } : null);
    hovKey = key;
  }
  function rehover() { if (hovEv && !hovFrame) hovFrame = requestAnimationFrame(hoverPort); }
  const onMove = ev => {
    if (ev.buttons || ev.pointerType !== 'mouse') return;
    hovEv = ev; if (!hovFrame) hovFrame = requestAnimationFrame(hoverPort);
  };
  const onLeave = () => { hovEv = null; if (hovKey) { hovKey = ''; bridge.hover?.(null); } };
  canvas.addEventListener('mousedown', onMouseDown);
  canvas.addEventListener('auxclick', onAuxClick);
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointerup', onUp);
  window.addEventListener('pointerup', onWinUp);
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
    if (pendingFrame) frame(view, pendingFrame.ids, false);
    requestRender();
  }
  const ro = new ResizeObserver(resize);
  ro.observe(el);
  resize();

  build();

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
    setShowLeads(on) { showLeads3 = !!on; applyVisibility(); requestRender(); },
    setShowPower(on) { showPower3 = !!on; applyVisibility(); requestRender(); },
    setThermal(on) { thermalOn = !!on; applyVisibility(); requestRender(); },
    setDoorsOpen(on) { doorsOpen = !!on; requestRender(); },
    setExplode(v) { explodeTarget = Math.max(0, Math.min(1, Number(v) || 0)); requestRender(); },
    setTheme(t) { if (['dark', 'light', 'blueprint'].includes(t) && t !== theme3 && !dead) { theme3 = t; build(); } },
    setCut(c) { c = ['f', 'r'].includes(c) ? c : 'all'; if (c !== cut && !dead) { cut = c; build(); } },
    setView(name) { if (!dead) frame(name, null, true); },
    focusUnit(id) {
      if (dead || !id) return false;
      const box = unitBoxMap.get(id);
      if (!box) return false;
      const along = camera.position.clone().sub(controls.target);
      if (along.lengthSq() < 1e-6) along.set(...VIEWS.iso);
      frameBox(box, along, true, 1.85);
      return true;
    },
    capturePNG() {
      if (dead || lost) return null;
      renderer.render(scene, camera);
      return canvas.toDataURL('image/png');
    },
    recenter() {
      if (dead) return;
      const along = camera.position.clone().sub(controls.target);
      if (along.lengthSq() < 1e-6) along.set(...VIEWS[view]);
      frame(view, null, true, along);
    },
    get view() { return freeCam ? null : view; },
    info() { const m = renderer.info.memory; return { geometries: m.geometries, textures: m.textures, cached: texCache.size, calls: renderer.info.render.calls }; },
    destroy() {
      if (dead) return;
      dead = true;
      cancelAnimationFrame(raf); raf = 0; anim = null;
      ro.disconnect();
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      canvas.removeEventListener('mousedown', onMouseDown);
      canvas.removeEventListener('auxclick', onAuxClick);
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointerup', onWinUp);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerleave', onLeave);
      if (hovFrame) cancelAnimationFrame(hovFrame);
      if (hovKey) bridge.hover?.(null);
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      controls.dispose();
      teardown();
      envRT.dispose();
      for (const t of texCache.values()) t.dispose();
      texCache.clear();
      for (const m of sharedMats) m.dispose();
      for (const t of Object.values(pinTex)) t.dispose();
      for (const g of shared) g.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
