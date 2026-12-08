#!/usr/bin/env python3
"""Build src/static/faces.js (drawn front panels for UniFi kit) from scripts/faces_source.json.

Usage (from the repo root, with the repo venv):
    .venv\\Scripts\\python.exe -I scripts/build_faces.py

Inputs:
    scripts/faces_source.json   research on the real front panels (text and measurements only)
    src/static/catalog.js       the equipment catalogue (ids, groups, port counts)
Output:
    src/static/faces.js         window.RACK_FACES (one drawing spec per catalogue id) and
                                window.RACK_FACE (svg(), paint() and ports() to draw them)

Every face is drawn from simple shapes: no product photos or logos are copied or stored.
Coordinates are millimetres, x from the face's left edge, y from its bottom edge.
Check the result with: node scripts/check_faces.mjs

Standard library only.
"""
import json
import math
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
SOURCE = HERE / 'faces_source.json'
CATALOG = ROOT / 'src' / 'static' / 'catalog.js'
OUT = ROOT / 'src' / 'static' / 'faces.js'

# Models left to the app's own drawing, with the reason (listed in the build report).
SKIP = {
    'ui-uacc-rack-shelf-clv': 'shelf: the app draws shelves itself so kit can sit on them',
    'ui-uacc-rack-shelf-tl': 'shelf: the app draws shelves itself so kit can sit on them',
    'ui-uacc-rack-shelf-tl-sd': 'shelf: the app draws shelves itself so kit can sit on them',
    'ui-uacc-rack-panel-patch-blank-24': 'patch panel: the app draws patch ports with their colour codes',
}

# Default part sizes (mm) when the research gives none.
RJ = (14.5, 13.5)
SFP = (14.0, 9.8)
QSFP = (18.5, 9.0)
USB = (13.2, 5.8)
MINI = (7.6, 3.6)

LAYER = {'frame': 0, 'door': 1, 'bay': 2, 'vent': 2, 'brush': 2, 'screen': 3, 'slot': 4, 'usb': 4,
         'console': 4, 'jack': 4, 'power': 4, 'outlet': 4, 'button': 4, 'led': 5, 'ledbar': 5,
         'logo': 5, 'port': 6, 'text': 7}

WARN = []


def warn(msg):
    WARN.append(msg)


# ---------------------------------------------------------------- catalogue

def js_to_json(src):
    """Turn the catalogue's JS object literal (bare keys, JSON strings) into JSON text."""
    out, i, n = [], 0, len(src)
    prev = ''
    while i < n:
        c = src[i]
        if c == '"':
            j = i + 1
            while j < n:
                if src[j] == '\\':
                    j += 2
                    continue
                if src[j] == '"':
                    break
                j += 1
            out.append(src[i:j + 1])
            prev = '"'
            i = j + 1
            continue
        if (c.isalpha() or c == '_' or c == '$') and prev in ('{', ','):
            m = re.match(r'[A-Za-z_$][A-Za-z0-9_$]*', src[i:])
            word = m.group(0)
            k = i + len(word)
            while k < n and src[k].isspace():
                k += 1
            if k < n and src[k] == ':':
                out.append(json.dumps(word))
                prev = 'k'
                i += len(word)
                continue
        out.append(c)
        if not c.isspace():
            prev = c
        i += 1
    return ''.join(out)


def load_catalog():
    text = CATALOG.read_text(encoding='utf-8')
    start = text.index('window.RACK_CATALOG=') + len('window.RACK_CATALOG=')
    body = text[start:].strip().rstrip(';')
    return json.loads(js_to_json(body))


# ---------------------------------------------------------------- helpers

def num(v, d=None):
    try:
        return float(v)
    except (TypeError, ValueError):
        return d


def box(e):
    x, y, w, h = (num(e.get(k)) for k in ('x', 'y', 'w', 'h'))
    if None in (x, y, w, h) or w <= 0 or h <= 0:
        return None
    return [x, y, w, h]


def overlap(a, b, eps=1e-6):
    return (a[0] < b[0] + b[2] - eps and b[0] < a[0] + a[2] - eps and
            a[1] < b[1] + b[3] - eps and b[1] < a[1] + a[3] - eps)


def clip_box(b, fw, fh):
    x0, y0 = max(0.0, b[0]), max(0.0, b[1])
    x1, y1 = min(fw, b[0] + b[2]), min(fh, b[1] + b[3])
    if x1 - x0 < 0.3 or y1 - y0 < 0.3:
        return None
    return [x0, y0, x1 - x0, y1 - y0]


def snap(b):
    """Round a box to 0.1 mm, inwards, so rounding never makes boxes overlap or leave the face."""
    x0 = math.ceil(round(b[0] * 10, 4)) / 10
    y0 = math.ceil(round(b[1] * 10, 4)) / 10
    x1 = math.floor(round((b[0] + b[2]) * 10, 4)) / 10
    y1 = math.floor(round((b[1] + b[3]) * 10, 4)) / 10
    return [round(x0, 1), round(y0, 1), round(max(0.1, x1 - x0), 1), round(max(0.1, y1 - y0), 1)]


def on_face(e, face_side):
    """True when a layout element sits on the face we draw (elements may carry side: front/rear/bottom)."""
    side = (e.get('side') or '').strip().lower()
    if not side:
        return True
    fs = (face_side or 'front').strip().lower()
    return fs.startswith(side)


def text_of(*parts):
    return ' '.join(str(p) for p in parts if p).lower()


# ---------------------------------------------------------------- model merge

def merged(mid, m, fams):
    f = fams.get(m.get('family') or '', {})
    face = dict(f.get('face') or {})
    face.update(m.get('face') or {})
    if 'ears' not in (m.get('face') or {}) and f.get('face', {}).get('ears'):
        face['ears'] = f['face']['ears']
    finish = dict(f.get('finish') or {})
    finish.update({k: v for k, v in (m.get('finish') or {}).items() if v})
    layout = m.get('layout')
    if layout is None:
        layout = f.get('layout') or []
    layout = [dict(e) for e in layout]
    for e in m.get('extraLayout') or []:
        g = e.get('group')
        if g and e.get('kind') in ('ports', 'sfp'):
            layout = [x for x in layout if not (x.get('group') == g and x.get('kind') in ('ports', 'sfp'))]
        layout.append(dict(e))
    return face, finish, layout, list(m.get('rearLayout') or [])


def finish_name(finish):
    body = (finish.get('body') or '').lower()
    if body in ('silver', 'white', 'black', 'grey', 'darkgrey'):
        return body
    t = text_of(finish.get('accent'), finish.get('notes'))
    if 'white' in t and 'silver' not in t:
        return 'white'
    if re.search(r'\b(dark grey|dark gray|graphite|anthracite)\b', t):
        return 'darkgrey'
    return 'silver'


# ---------------------------------------------------------------- ports

def size_of(d, default):
    if isinstance(d, dict):
        w, h = num(d.get('w')), num(d.get('h'))
        if w and h:
            return w, h
    return default


def port_kind(group, e):
    t = text_of(group.get('n'), group.get('cap'), e.get('type'),
                e.get('cage') if isinstance(e.get('cage'), str) else '')
    if group.get('t') in ('rj', 'con'):   # an RJ45 console looks like any other jack
        return 'rj'
    if group.get('t') in ('usb', 'mini'):  # USB-A, or a mini-USB console (2.6.4)
        return group['t']
    if 'qsfp' in t:
        return 'qsfp'
    return 'sfp'


def led_ranges(e):
    """Per-port LED counts when the research splits an entry, e.g. 'ports 1-4 two LEDs ..., ports 5-8 one LED'.

    Returns [(from, to, count)] with the research's port numbers, or [] when the text gives one count for all.
    """
    t = (e.get('portLeds') or '').lower()
    out = []
    for m in re.finditer(r'(\d+)\s*-\s*(\d+)\)?\s*:?\s*(two|one|2|1)\s+(?:small\s+)?leds?\b', t):
        out.append((int(m.group(1)), int(m.group(2)), 2 if m.group(3) in ('two', '2') else 1))
    return out if len(out) > 1 else []


def led_count(e, kind):
    t = (e.get('portLeds') or '').lower()
    if kind != 'rj' or not t:
        return 0
    # sizes, coordinates and port ranges are not LED counts ('columns 2-5', '2.8 x 1.6 mm', 'y=19.4')
    t = re.sub(r'\d+(\.\d+)?\s*x\s*\d+(\.\d+)?(\s*mm)?|\b[xy]\s*=\s*\d+(\.\d+)?|\d+\s*-\s*\d+', ' ', t)
    if re.search(r'\bno (separate )?(link )?leds?\b|none|no leds drawn', t):
        return 0
    if 'between' in t or 'above' in t or 'beside' in t or 'strip' in t:
        return 0
    if re.search(r'\btwo\b|\b2\b|leds in', t):
        return 2
    if re.search(r'\bone\b|\b1\b|led window|link led|led per', t):
        return 1
    return 2 if 'leds' in t else 1


def sfp_leds(e):
    """LED boxes from text such as '4 LEDs (1.6 x 1.5 mm) ... at y=21.0 (x=392.9, 400.2, 408.9, 416.2)'."""
    t = (e.get('portLeds') or '').lower()
    m = re.search(r'\bat y\s*=\s*([\d.]+)\s*\(x\s*=\s*([\d.,\s]+)\)', t)
    if not m:
        return []
    xs = [float(v) for v in re.findall(r'[\d.]+', m.group(2))]
    if len(xs) < 2:
        return []
    sz = re.search(r'\(([\d.]+)\s*x\s*([\d.]+)\s*mm\)', t)
    if sz:
        w, h = float(sz.group(1)), float(sz.group(2))
    else:
        d = re.search(r'\(([\d.]+)\s*mm\)', t)
        w = h = float(d.group(1)) if d else 2.0
    return [[x, float(m.group(1)), w, h] for x in xs]


def has_ether(e):
    return 'etherlight' in (e.get('portLeds') or '').lower()


def cells_for(e, group, remaining):
    """Port boxes for one ports/sfp layout entry, in catalogue order (column by column, top first)."""
    b = box(e)
    if not b:
        return []
    kind = port_kind(group, e)
    rows = int(num(e.get('rows'), 1) or 1)
    blocks = [bl for bl in (e.get('blocks') or []) if isinstance(bl, dict) and num(bl.get('cols'))]
    bcols = sum(int(num(bl['cols'])) for bl in blocks)
    cols = int(num(e.get('cols'), 1) or 1)
    col_x = e.get('colX') if isinstance(e.get('colX'), list) else None
    row_y = e.get('rowY') if isinstance(e.get('rowY'), list) else None
    # columns: prefer the count that matches the ports this group still needs
    if blocks and bcols != cols:
        if rows * bcols == remaining or rows * cols != remaining:
            cols = bcols
        else:
            blocks = []
    if col_x and len(col_x) != cols:
        col_x = None
    if row_y and len(row_y) != rows:
        row_y = None
    dflt = RJ if kind == 'rj' else (QSFP if kind == 'qsfp' else USB if kind == 'usb' else MINI if kind == 'mini' else SFP)
    jack = e.get('jack') if isinstance(e.get('jack'), dict) else None
    cage = e.get('cage') if isinstance(e.get('cage'), dict) else None
    cw, ch = size_of(cage or jack, dflt)
    opening = kind == 'rj' and (col_x or e.get('jackAt'))
    pitch = e.get('pitch') if isinstance(e.get('pitch'), dict) else {}
    px, py = num(pitch.get('x'), 0) or 0, num(pitch.get('y'), 0) or 0
    x, y, w, h = b
    if rows * cols == 1:
        return [{'b': [x, y, w, h], 'r': 0, 'c': 0, 'rows': 1, 'kind': kind}]
    # column pitch
    if col_x and len(col_x) > 1:
        px = min(col_x[i + 1] - col_x[i] for i in range(len(col_x) - 1))
    if px <= 0 and cols > 1:
        per = max(int(num(blocks[0]['cols'])) for _ in [0]) if blocks else cols
        px = (w - cw) / (cols - 1) if not blocks else (num(e.get('blockW'), cw * per) - cw) / max(1, per - 1)
    if row_y and len(row_y) > 1:
        ys = sorted(row_y)
        py = min(ys[i + 1] - ys[i] for i in range(len(ys) - 1))
    if py <= 0 and rows > 1:
        py = (h - ch) / (rows - 1)
    if opening:
        cw = min(cw + 4.4, (px - 0.4) if cols > 1 else cw + 4.4)
        ch = min(ch + 3.8, (py - 0.3) if rows > 1 else ch + 3.8)
    if cols > 1 and px > 0:
        cw = min(cw, px - 0.3)
    if rows > 1 and py > 0:
        ch = min(ch, py - 0.3)
    # column centres
    centres = []
    if col_x:
        jw = size_of(jack, dflt)[0]
        centres = [cx + jw / 2 for cx in col_x]
    elif blocks:
        for bl in blocks:
            k = int(num(bl['cols']))
            bx = num(bl.get('x'), x)
            for j in range(k):
                centres.append(bx + cw / 2 + j * px)
    else:
        span = (cols - 1) * px
        start = x + w / 2 - span / 2
        centres = [start + j * px for j in range(cols)]
    # row centres, top row first
    if row_y:
        jh = size_of(jack, dflt)[1] if not cage else ch
        rc = sorted((ry + jh / 2 for ry in row_y), reverse=True)
    else:
        mid = y + h / 2
        rc = [mid + ((rows - 1) / 2 - r) * py for r in range(rows)]
    out = []
    for c, cx in enumerate(centres):
        for r, cy in enumerate(rc):
            out.append({'b': [cx - cw / 2, cy - ch / 2, cw, ch], 'r': r, 'c': c, 'rows': rows, 'kind': kind})
    num_text = (e.get('numbering') or '').lower()
    if 'row-major' in num_text:
        out.sort(key=lambda p: (p['r'], p['c']))
    return out


def tab_for(p, all_ports, e_tabs):
    """Latch side: stacked RJ45 pairs open away from each other, stacked SFP cages towards each other."""
    x, y, w, h = p['b']
    t = (e_tabs or '').lower()
    if h > w * 1.08 or (h > w and re.search(r'on (its|their) side|to one side', t)):
        return 'left'
    above = below = False
    if p.get('rows') == 2:
        # a two-row entry is a stack whatever the gap between its rows (EF-Core's QSFP28 cages sit 7 mm apart)
        above, below = p['r'] == 1, p['r'] == 0
        all_ports = ()
    for q in all_ports:
        if q is p:
            continue
        qx, qy, qw, qh = q['b']
        ov = min(x + w, qx + qw) - max(x, qx)
        if ov < 0.5 * min(w, qw):
            continue
        if 0 <= qy - (y + h) < 6:
            above = True
        if 0 <= y - (qy + qh) < 6:
            below = True
    if p['kind'] == 'rj':
        if below and not above:
            return 'up'
        if above and not below:
            return 'down'
        m = re.search(r'latch(?: slot)?\s+(up|down)', t)
        if m:
            return m.group(1)
        return 'up'
    if below and not above:
        return 'down'
    if above and not below:
        return 'up'
    if re.search(r'\btop\b', t) and 'bottom' not in t:
        return 'up'
    return 'down'


def gives_poe(text):
    """True when capability text says the port(s) give PoE. Keep in step with build_catalog.gives_poe.

    'no PoE' and 'PoE in/input' (a port that takes power) are not PoE out, but an explicit 'PoE+ out'
    wins over a budget note that mentions the input ('... 42 W total from PoE++ input').
    """
    t = (text or '').lower()
    if 'poe' not in t or re.search(r'\bno poe\b', t):
        return False
    if re.search(r'poe[^\s,;()]*\s+(?:passthrough\s+)?out\b', t):
        return True
    return not re.search(r'poe\+* ?in\b|poe\+*\+* input|poe in|input', t)


def poe_ports(group):
    """Group-local port numbers (1-based) that can give PoE, from the research's capability text."""
    out = set()
    pcs = group.get('portCaps') or []
    c = int(group['c'])
    gives = gives_poe
    if pcs:
        for pc in pcs:
            f, to = int(pc['from']), int(pc['to'])
            if not (1 <= f <= to <= c):
                continue  # device-wide numbering is shifted below by the caller
            if gives(pc.get('cap', '')):
                out.update(range(f, to + 1))
        return out
    if gives(group.get('cap', '')):
        out.update(range(1, c + 1))
    return out


def group_poe(group, offset):
    pcs = group.get('portCaps') or []
    c = int(group['c'])
    fixed = []
    for pc in pcs:
        f, to = int(pc['from']), int(pc['to'])
        if not (1 <= f <= to <= c) and 1 <= f - offset <= to - offset <= c:
            f, to = f - offset, to - offset
        fixed.append({'from': f, 'to': to, 'cap': pc.get('cap', '')})
    return poe_ports(dict(group, portCaps=fixed))


# ---------------------------------------------------------------- free space

def find_spot(size, target, occupied, fw, fh, avoid_ports):
    """Nearest free spot for a ghost port: first clear of everything, then clear of ports only."""
    best = None
    for pool, scale in ((occupied, 1.0), (occupied, 0.8), (occupied, 0.65), (avoid_ports, 1.0)):
        best = _spot((size[0] * scale, size[1] * scale), target, pool, fw, fh)
        if best:
            return best
    return None


def _spot(size, target, pool, fw, fh):
    w, h = size
    if h > fh - 1:
        s = (fh - 1) / h
        w, h = w * s, h * s
    if w > fw - 1:
        s = (fw - 1) / w
        w, h = w * s, h * s
    tx = min(max(target[0], 0.5), fw - w - 0.5)
    ty = min(max(target[1], 0.5), fh - h - 0.5)
    for pool in (pool,):
        best = None
        steps_x = int(fw / 0.5) + 1
        ys = sorted({min(max(ty + dy, 0.5), fh - h - 0.5) for dy in (0, -3, 3, -6, 6, -10, 10, -15, 15)},
                    key=lambda v: abs(v - ty))
        for yy in ys:
            for k in range(steps_x):
                for sgn in (1, -1):
                    xx = tx + sgn * k * 0.5
                    if xx < 0.5 or xx + w > fw - 0.5:
                        continue
                    cand = [xx, yy, w, h]
                    if any(overlap(cand, [o[0] - 0.6, o[1] - 0.6, o[2] + 1.2, o[3] + 1.2]) for o in pool):
                        continue
                    d = abs(xx - tx) + abs(yy - ty) * 2
                    if best is None or d < best[0]:
                        best = (d, cand)
                    break
                if best and best[0] <= k * 0.5:
                    break
            if best:
                break
        if best:
            return best[1]
    return None


def largest_gap(els, fw, fh, strict=False):
    """Biggest clear stretch across the middle of the face.

    Loose (for placing ghost ports): vents, printed text and ghosts already placed are ignored.
    Strict (for the label box): only thin slot vents (under 3 mm tall) may sit under the label.
    """
    band = (fh * 0.3, fh * 0.7)
    spans = []
    for e in els:
        if strict:
            if e['k'] == 'vent' and e['h'] < 3 and not e.get('pat'):
                continue
        elif e['k'] in ('vent', 'text') or e.get('rear'):
            continue
        if e['y'] < band[1] and e['y'] + e['h'] > band[0]:
            spans.append((e['x'], e['x'] + e['w']))
    spans.sort()
    gaps, cur = [], 1.5
    for a, b in spans:
        if a - cur > 0:
            gaps.append((cur, a))
        cur = max(cur, b)
    if fw - 1.5 - cur > 0:
        gaps.append((cur, fw - 1.5))
    if not gaps:
        return None
    a, b = max(gaps, key=lambda g: g[1] - g[0])
    if b - a < 18:
        return None
    hh = min(fh * 0.4, 9.0)
    return {'x': round(a + 1.5, 1), 'y': round(fh / 2 - hh / 2, 1), 'w': round(b - a - 3, 1), 'h': round(hh, 1)}


# ---------------------------------------------------------------- one face

def build_face(mid, m, fams, item):
    face, finish, layout, rear_layout = merged(mid, m, fams)
    fw, fh = num(face.get('w')), num(face.get('h'))
    if not fw or not fh:
        return None, 'no face size in the research'
    ears = face.get('ears') if isinstance(face.get('ears'), dict) else {}
    ear = num(ears.get('w'), 0) or 0
    side = face.get('faceSide') or 'front'
    groups = item.get('groups') or []
    rgroups = {g['id']: g for g in m.get('groups') or []}
    offsets, off = {}, 0
    for g in groups:
        offsets[g['id']] = off
        off += int(g['c'])
    total = off
    els = []
    notes = []

    def add(k, b, **kw):
        b = clip_box(b, fw, fh)
        if not b:
            return None
        e = {'k': k}
        e['x'], e['y'], e['w'], e['h'] = snap(b)
        e.update({a: v for a, v in kw.items() if v is not None})
        els.append(e)
        return e

    # ---- ports on this face
    front = {g['id']: [] for g in groups}
    entry_of = {}
    eth = False
    led_rows = []  # the dots of each multi-dot LED entry, to tie to ports below
    port_entries = [e for e in layout if e.get('kind') in ('ports', 'sfp')]
    for e in port_entries:
        gid = e.get('group')
        if not gid or gid not in front:
            continue
        if not on_face(e, side):
            continue
        g = dict(next(x for x in groups if x['id'] == gid))
        g.update({k: v for k, v in rgroups.get(gid, {}).items() if k in ('cap', 'portCaps', 'n')})
        need = int(g['c']) - len(front[gid])
        cells = cells_for(e, g, need)
        if not cells:
            continue
        if len(cells) > need:
            notes.append(f'{gid}: layout has {len(cells)} spaces for {need} ports; extra spaces left empty')
            cells = cells[:need]
        leds = led_count(e, cells[0]['kind'])
        split = led_ranges(e) if cells[0]['kind'] == 'rj' else []
        if has_ether(e):
            eth = True
        first = len(front[gid]) + 1
        for k, c in enumerate(cells):
            c['leds'] = leds
            # the research's port numbers may run across the whole device, not just this group
            for no in (first + k, first + k + offsets[gid]):
                hit = [cnt for f, t_, cnt in split if f <= no <= t_]
                if hit:
                    c['leds'] = hit[0]
                    break
            c['tabs'] = e.get('tabs')
            entry_of[id(c)] = e
        front[gid].extend(cells)
        # dark frames round each block of jacks (or the given stack housing)
        if isinstance(e.get('stack'), dict) and box(e['stack']):
            sb = box(e['stack'])
            add('frame', [sb[0] - 0.4, sb[1] - 0.4, sb[2] + 0.8, sb[3] + 0.8], kind=cells[0]['kind'])
        elif len(cells) > 1:
            by_block = {}
            blocks = e.get('blocks') or []
            bounds = []
            acc = 0
            for bl in blocks:
                k = int(num(bl.get('cols'), 0) or 0)
                bounds.append((acc, acc + k))
                acc += k
            for c in cells:
                key = next((i for i, (a, z) in enumerate(bounds) if a <= c['c'] < z), 0) if bounds else 0
                by_block.setdefault(key, []).append(c['b'])
            for bs in by_block.values():
                x0 = min(b[0] for b in bs)
                y0 = min(b[1] for b in bs)
                x1 = max(b[0] + b[2] for b in bs)
                y1 = max(b[1] + b[3] for b in bs)
                pad = 0.9 if cells[0]['kind'] == 'rj' else 1.1
                add('frame', [x0 - pad, y0 - pad, x1 - x0 + 2 * pad, y1 - y0 + 2 * pad], kind=cells[0]['kind'])
    all_front = [c for cs in front.values() for c in cs]

    # ---- other elements on this face
    occupied = [c['b'] for c in all_front]
    # cage LEDs given only in an SFP entry's text: 'one round LED (2.3 mm) above each cage at y=21.1 (x=395.9, 412.5)'
    for e in port_entries:
        if e.get('kind') != 'sfp' or not on_face(e, side):
            continue
        dots = sfp_leds(e)
        if dots and not any(x.get('kind') == 'led' and x.get('dots') for x in layout):
            row = [add('led', d, c='port') for d in dots if not any(overlap(d, o) for o in occupied)]
            led_rows.append(row)
    for e in layout:
        k = e.get('kind')
        if k in ('ports', 'sfp'):
            if e.get('group') is None and on_face(e, side) and box(e):
                # sockets that are not catalogue ports (e.g. a PDU's management jacks): drawn, not linkable
                b = box(e)
                rows = int(num(e.get('rows'), 1) or 1)
                cols = int(num(e.get('cols'), 1) or 1)
                cw, ch = b[2] / cols, b[3] / rows
                for r in range(rows):
                    for c in range(cols):
                        add('jack', [b[0] + c * cw + 0.4, b[1] + r * ch + 0.4, cw - 0.8, ch - 0.8])
            continue
        if not on_face(e, side):
            continue
        t = text_of(e.get('type'), e.get('note'))
        b = box(e)
        if k == 'display' and b:
            ty = (e.get('type') or '').lower()
            shape = 'touch' if 'touch' in ty else 'lcm'
            add('screen', b, shape=shape)
        elif k == 'led':
            if not b:
                continue
            dots = e.get('dots') if isinstance(e.get('dots'), list) else None
            n = int(num(e.get('n'), 0) or 0)
            row = []
            led_rows.append(row)
            if dots:
                for d in dots:
                    dx = num(d.get('x'), b[0])
                    row.append(add('led', [dx, b[1], min(b[3] * 1.2, 2.4), b[3]], c='port'))
            elif 'bar' in t or (b[2] > 4 * b[3] and b[2] > 10 and n <= 1):
                add('ledbar', b)
            elif n > 1:
                step = b[2] / n
                s = min(step * 0.6, b[3])
                for i in range(n):
                    row.append(add('led', [b[0] + i * step + (step - s) / 2, b[1] + (b[3] - s) / 2, s, s]))
            else:
                s = min(b[2], b[3])
                add('led', [b[0] + (b[2] - s) / 2, b[1] + (b[3] - s) / 2, s, s])
        elif k == 'vent':
            slots = e.get('slots') or e.get('segments')
            if isinstance(slots, list) and b is None and num(e.get('y')) is not None:
                b = [0, num(e['y']), 0, num(e.get('h'), 1.5)]
            if isinstance(slots, list) and b:
                for s in slots:
                    add('vent', [num(s.get('x')), b[1], num(s.get('w')), b[3]])
            elif b and num(e.get('n')) and num(e.get('slotW')):
                n, sw = int(num(e['n'])), num(e['slotW'])
                p = num(e.get('pitch'), (b[2] - sw) / max(1, n - 1)) if not isinstance(e.get('pitch'), dict) else num(e['pitch'].get('x'), sw + 2)
                for i in range(n):
                    add('vent', [b[0] + i * p, b[1], sw, b[3]])
            elif b:
                add('vent', b, pat='perf' if b[3] > 4 else None)
        elif k == 'bays':
            bw, bh = num(e.get('bayW')), num(e.get('bayH'))
            led = 1 if e.get('bayLeds') or 'led' in t else None
            door = 1 if 'door' in t else None
            handle = 1 if 'handle' in t and not door else None   # a drawer with a long recessed handle (2.6.4)
            items = e.get('items') if isinstance(e.get('items'), list) else None
            if items and bw and bh:
                for it in items:
                    add('bay', [num(it.get('x')), num(it.get('y')), bw, bh], led=led, door=door, handle=handle)
            elif b and bw and bh:
                grid = e.get('grid') if isinstance(e.get('grid'), dict) else {}
                rows = int(num(grid.get('rows'), 1) or 1)
                cols = int(num(grid.get('cols'), num(e.get('n'), 1)) or 1)
                pitch = e.get('pitch') if isinstance(e.get('pitch'), dict) else {}
                px, py = num(pitch.get('x'), bw + 2), num(pitch.get('y'), bh + 2)
                for r in range(rows):
                    for c in range(cols):
                        add('bay', [b[0] + c * px, b[1] + r * py, bw, bh], led=led, door=door)
            elif b:
                add('bay', b, led=led, door=door)
        elif k == 'reset' and b:
            add('button', b, shape='pin')
        elif k == 'button' and b:
            shape = 'rect' if 'breaker' in t else ('ring' if 'ring' in t else 'round')
            add('button', b, shape=shape)
        elif k == 'console' and b:
            add('usb' if 'usb' in t else 'console', b)
        elif k == 'usb' and b:
            n = int(num(e.get('n'), 1) or 1)
            if n > 1:
                step = b[2] / n
                for i in range(n):
                    add('usb', [b[0] + i * step + 0.6, b[1], min(step - 1.2, 9), min(b[3], 3.5)])
            else:
                add('usb', b)
        elif k == 'power' and b:
            if 'usb' in t or (b[2] <= 10 and b[3] <= 4):
                add('usb', b)
            elif 'barrel' in t or 'dc jack' in t:
                add('power', b, shape='dc')
            elif 'terminal' in t:
                add('power', b, shape='term')
            else:
                add('power', b, shape='iec')
        elif k == 'outlets' and b:
            n = int(num(e.get('n'), num(e.get('cols'), 1)) or 1)
            pitch = e.get('pitch') if isinstance(e.get('pitch'), dict) else {}
            px = num(pitch.get('x'), b[2] / n)
            ow = min(px - 3, b[3] * 0.78, 26)
            oh = min(b[3], ow * 1.25)
            ty = (e.get('type') or '').lower()
            st = 'uk' if 'bs1363' in ty or 'uk' in ty.split() else 'schuko' if 'schuko' in ty else 'c13' if 'c13' in ty else 'nema'
            span = (n - 1) * px + ow
            x0 = b[0] + (b[2] - span) / 2
            for i in range(n):
                add('outlet', [x0 + i * px, b[1] + (b[3] - oh) / 2, ow, oh], t=st)
        elif k == 'battery' and b:
            add('door', b)
        elif k == 'fan' and b:
            add('vent', b, pat='perf')
        elif k == 'other' and b:
            if 'brush' in t:
                add('brush', b)
            elif 'rj45' in t:
                add('jack', b)
            elif re.search(r'sim|microsd|sd slot|slot|hdmi|usb', t):
                add('slot', b)
            elif 'strip' in t or 'label plate' in t:
                add('slot', b)
            # blank areas and lips need nothing drawn

    # ---- tabs, LEDs and PoE for the front ports
    port_els = []
    for g in groups:
        rg = dict(g)
        rg.update({k: v for k, v in rgroups.get(g['id'], {}).items() if k in ('cap', 'portCaps')})
        poe = group_poe(rg, offsets[g['id']]) if g['t'] == 'rj' else set()
        for j, c in enumerate(front[g['id']]):
            e = add('port', c['b'], i=offsets[g['id']] + j, kind=c['kind'],
                    tab=tab_for(c, all_front, c.get('tabs')),
                    led=c.get('leds') or None, poe=1 if (j + 1) in poe else None)
            if e is None:
                warn(f'{mid}: port {offsets[g["id"]] + j} fell outside the face')
            else:
                port_els.append(e)

    # ---- a row of LED dots with one dot per port of a group (e.g. one above each SFP+ cage) lights with its port
    tied = 0
    for row in led_rows:
        row = [d for d in row if d]
        if len(row) < 2:
            continue
        for g in groups:
            ps = [p for p in port_els if not p.get('rear') and offsets[g['id']] <= p['i'] < offsets[g['id']] + int(g['c'])]
            if len(ps) != len(row) or len(ps) != int(g['c']):
                continue
            ds = sorted(row, key=lambda d: (d['x'], -d['y']))
            ps = sorted(ps, key=lambda q: (q['x'], -q['y']))
            ok = all(abs((d['x'] + d['w'] / 2) - (q['x'] + q['w'] / 2)) <= max(q['w'] / 2, 3) and
                     abs((d['y'] + d['h'] / 2) - (q['y'] + q['h'] / 2)) <= 20 for d, q in zip(ds, ps))
            if ok:
                for d, q in zip(ds, ps):
                    d['p'] = q['i']
                    d['c'] = 'port'
                tied += 1
                break
    if tied:
        notes.append(f'{tied} row(s) of LED dots tied to their ports')

    # ---- ports not on this face (rear or underneath): ghost outlines so leads still have an end
    rear_pos = {}
    for e in list(rear_layout) + [x for x in port_entries if not on_face(x, side)]:
        if e.get('kind') not in ('ports', 'sfp') or not e.get('group') or e['group'] not in front:
            continue
        b = box(e)
        if not b:
            continue
        g = next(x for x in groups if x['id'] == e['group'])
        cells = cells_for(e, g, int(g['c']))
        rear_pos.setdefault(e['group'], []).extend(cells)
    ghosts = 0
    for g in groups:
        missing = int(g['c']) - len(front[g['id']])
        if missing <= 0:
            continue
        cand = rear_pos.get(g['id'], [])
        dflt = RJ if g['t'] == 'rj' else SFP
        for j in range(len(front[g['id']]), int(g['c'])):
            k = j - len(front[g['id']])
            if k < len(cand):
                cb = cand[k]['b']
                # seen from the front, a rear port sits mirrored left to right
                target = (fw - cb[0] - cb[2], cb[1])
                size = (min(cb[2], 12.0), min(cb[3], 10.0))
            else:
                size = (min(dflt[0], 12.0), min(dflt[1], 10.0))
                gap = largest_gap(els, fw, fh)
                target = (gap['x'] + gap['w'] / 2 - size[0] / 2 if gap else fw / 2, fh / 2 - size[1] / 2)
            # first try clear of everything; failing that, clear of ports and their frames only
            occ = [[e['x'], e['y'], e['w'], e['h']] for e in els if e['k'] != 'text']
            pocc = [[e['x'], e['y'], e['w'], e['h']] for e in els if e['k'] in ('port', 'frame')]
            spot = find_spot(size, target, occ, fw, fh, pocc) or [min(max(target[0], 0), fw - size[0]), min(max(target[1], 0), fh - size[1]), size[0], size[1]]
            kind = ('rj' if g['t'] in ('rj', 'con') else g['t'] if g['t'] in ('usb', 'mini') else
                    'qsfp' if 'qsfp' in text_of(g.get('n'), rgroups.get(g['id'], {}).get('cap')) else 'sfp')
            e = add('port', spot, i=offsets[g['id']] + j, kind=kind, tab='up' if kind == 'rj' else 'down', rear=1)
            if e:
                port_els.append(e)
                ghosts += 1
    if ghosts:
        notes.append(f'{ghosts} port(s) are not on this face (rear/underside): drawn as ghost outlines')

    els.sort(key=lambda e: (LAYER.get(e['k'], 4), 1 if e.get('rear') else 0))
    spec = {'fw': round(fw, 1), 'fh': round(fh, 1), 'ear': round(ear, 1), 'finish': finish_name(finish)}
    accent = (finish.get('accent') or '')
    if eth:
        spec['eth'] = 1
    if total:
        spec['np'] = total
    lab = largest_gap(els, fw, fh, strict=True)
    if lab:
        spec['lab'] = lab
    spec['els'] = els
    spec['_notes'] = notes
    spec['_accent'] = accent
    return spec, None


# ---------------------------------------------------------------- renderer (copied into faces.js)

RENDERER = r'''
// Drawing code for the faces above. One drawing routine, two back ends: an SVG string or a 2D canvas.
(function () {
  'use strict';
  var FIN = {
    silver: {g: ['#d3d7dc', '#b8bec5', '#9aa1a9'], edge: '#5d636b', hi: 'rgba(255,255,255,.55)', ink: '#3a4048', brush: 'rgba(255,255,255,.10)', brush2: 'rgba(40,46,54,.07)'},
    white: {g: ['#f2f3f4', '#e2e4e7', '#c9cdd2'], edge: '#8c9299', hi: 'rgba(255,255,255,.8)', ink: '#5a6068', brush: null},
    black: {g: ['#33373c', '#24272b', '#17191c'], edge: '#0b0c0e', hi: 'rgba(255,255,255,.12)', ink: '#aeb5bd', brush: 'rgba(255,255,255,.035)', brush2: null},
    darkgrey: {g: ['#61666d', '#4b5056', '#363a3f'], edge: '#1d2024', hi: 'rgba(255,255,255,.18)', ink: '#c3c9cf', brush: 'rgba(255,255,255,.04)', brush2: null},
    grey: {g: ['#8d9195', '#787c80', '#63676b'], edge: '#3b3e42', hi: 'rgba(255,255,255,.28)', ink: '#1f2226', brush: null, brush2: null}
  };
  var CYAN = '#3ad1ff', AMBER = '#ffb347';
  var uid = 0;
  function fmt(v) { return (Math.round(v * 100) / 100).toString(); }
  function escx(t) { return String(t).replace(/[&<>"']/g, function (c) { return {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]; }); }

  // ---- SVG back end. Shapes take millimetres with y measured up from the bottom of the face.
  function SvgPen(spec) {
    var H = spec.fh, out = [], defs = [], id = 'rf' + (++uid).toString(36), n = 0, cache = {};
    function Y(y, h) { return H - y - h; }
    function paint(p) {
      if (!p) return 'none';
      if (typeof p === 'string') return p;
      var key = JSON.stringify(p);
      if (cache[key]) return cache[key];
      var gid = id + 'g' + (n++), s = '';
      p.stops.forEach(function (st, i) { s += '<stop offset="' + fmt(i / (p.stops.length - 1)) + '" stop-color="' + st + '"/>'; });
      if (p.radial) defs.push('<radialGradient id="' + gid + '" cx="50%" cy="50%" r="60%">' + s + '</radialGradient>');
      else defs.push('<linearGradient id="' + gid + '" x1="0" y1="0" x2="' + (p.h ? 1 : 0) + '" y2="' + (p.h ? 0 : 1) + '">' + s + '</linearGradient>');
      return (cache[key] = 'url(#' + gid + ')');
    }
    function st(o) {
      var s = ' fill="' + paint(o.fill) + '"';
      if (o.stroke) s += ' stroke="' + o.stroke + '" stroke-width="' + fmt(o.sw || 0.3) + '"';
      if (o.dash) s += ' stroke-dasharray="' + o.dash + '"';
      if (o.op != null) s += ' opacity="' + fmt(o.op) + '"';
      return s;
    }
    return {
      rect: function (x, y, w, h, o) {
        if (w <= 0 || h <= 0) return;
        var r = o.r ? ' rx="' + fmt(Math.min(o.r, w / 2, h / 2)) + '"' : '';
        out.push('<rect x="' + fmt(x) + '" y="' + fmt(Y(y, h)) + '" width="' + fmt(w) + '" height="' + fmt(h) + '"' + r + st(o) + '/>');
      },
      ellipse: function (cx, cy, rx, ry, o) {
        out.push('<ellipse cx="' + fmt(cx) + '" cy="' + fmt(H - cy) + '" rx="' + fmt(rx) + '" ry="' + fmt(ry) + '"' + st(o) + '/>');
      },
      poly: function (pts, o) {
        var d = pts.map(function (p, i) { return (i ? 'L' : 'M') + fmt(p[0]) + ' ' + fmt(H - p[1]); }).join('') + (o.open ? '' : 'Z');
        out.push('<path d="' + d + '"' + st(o) + (o.open ? ' stroke-linecap="round" stroke-linejoin="round"' : '') + '/>');
      },
      text: function (x, y, size, str, o) {
        out.push('<text x="' + fmt(x) + '" y="' + fmt(H - y) + '" font-size="' + fmt(size) + '" font-family="IBM Plex Sans,Segoe UI,Arial,sans-serif" text-anchor="' + (o.anchor || 'start') + '" fill="' + o.fill + '"' + (o.op != null ? ' opacity="' + fmt(o.op) + '"' : '') + '>' + escx(str) + '</text>');
      },
      lines: function (x, y, w, h, gap, colour, sw) {
        var d = '';
        for (var yy = y + gap / 2; yy < y + h; yy += gap) d += 'M' + fmt(x) + ' ' + fmt(H - yy) + 'h' + fmt(w);
        if (d) out.push('<path d="' + d + '" stroke="' + colour + '" stroke-width="' + fmt(sw) + '" fill="none"/>');
      },
      dots: function (x, y, w, h, pitch, r, colour) {
        var pid = id + 'p' + (n++);
        defs.push('<pattern id="' + pid + '" patternUnits="userSpaceOnUse" x="' + fmt(x) + '" y="' + fmt(Y(y, h)) + '" width="' + fmt(pitch) + '" height="' + fmt(pitch) + '"><circle cx="' + fmt(pitch / 2) + '" cy="' + fmt(pitch / 2) + '" r="' + fmt(r) + '" fill="' + colour + '"/></pattern>');
        out.push('<rect x="' + fmt(x) + '" y="' + fmt(Y(y, h)) + '" width="' + fmt(w) + '" height="' + fmt(h) + '" fill="url(#' + pid + ')"/>');
      },
      done: function () {
        return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + fmt(spec.fw) + ' ' + fmt(spec.fh) + '" preserveAspectRatio="none" shape-rendering="geometricPrecision"><defs>' + defs.join('') + '</defs>' + out.join('') + '</svg>';
      }
    };
  }

  // ---- canvas back end: same calls, painted at pxPerMm with the face's top-left at (0, 0).
  function CanvasPen(ctx, spec, s) {
    var H = spec.fh;
    function Y(y, h) { return (H - y - h) * s; }
    function fill(p, x, y, w, h) {
      if (!p || typeof p === 'string') return p;
      var g;
      if (p.radial) g = ctx.createRadialGradient(0, 0, 0, 0, 0, 0.6 * w * s);  // drawn in a squashed frame, see draw()
      else if (p.h) g = ctx.createLinearGradient(x * s, 0, (x + w) * s, 0);
      else g = ctx.createLinearGradient(0, Y(y, h), 0, Y(y, h) + h * s);
      p.stops.forEach(function (c, i) { g.addColorStop(i / (p.stops.length - 1), c); });
      return g;
    }
    function draw(o, x, y, w, h) {
      ctx.save();
      if (o.op != null) ctx.globalAlpha = o.op;
      if (o.fill && o.fill !== 'none') {
        if (o.fill.radial && w > 0 && h > 0) {
          // SVG's r="60%" is 60% of the width across and 60% of the height down: an ellipse
          ctx.save(); ctx.translate((x + w / 2) * s, (H - y - h / 2) * s); ctx.scale(1, h / w);
          ctx.fillStyle = fill(o.fill, x, y, w, h); ctx.fill(); ctx.restore();
        } else { ctx.fillStyle = fill(o.fill, x, y, w, h); ctx.fill(); }
      }
      if (o.stroke) {
        ctx.strokeStyle = o.stroke; ctx.lineWidth = (o.sw || 0.3) * s;
        if (o.dash && ctx.setLineDash) ctx.setLineDash(o.dash.split(/[ ,]+/).map(function (v) { return parseFloat(v) * s; }));
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        ctx.stroke();
      }
      ctx.restore();
    }
    function rr(x, y, w, h, r) {
      var X = x * s, Yp = Y(y, h), W = w * s, Hh = h * s, R = Math.min(r || 0, w / 2, h / 2) * s;
      ctx.beginPath();
      if (!R) { ctx.rect(X, Yp, W, Hh); return; }
      ctx.moveTo(X + R, Yp); ctx.lineTo(X + W - R, Yp); ctx.arcTo(X + W, Yp, X + W, Yp + R, R);
      ctx.lineTo(X + W, Yp + Hh - R); ctx.arcTo(X + W, Yp + Hh, X + W - R, Yp + Hh, R);
      ctx.lineTo(X + R, Yp + Hh); ctx.arcTo(X, Yp + Hh, X, Yp + Hh - R, R);
      ctx.lineTo(X, Yp + R); ctx.arcTo(X, Yp, X + R, Yp, R); ctx.closePath();
    }
    return {
      rect: function (x, y, w, h, o) { if (w <= 0 || h <= 0) return; rr(x, y, w, h, o.r); draw(o, x, y, w, h); },
      ellipse: function (cx, cy, rx, ry, o) {
        ctx.beginPath();
        if (ctx.ellipse) ctx.ellipse(cx * s, (H - cy) * s, rx * s, ry * s, 0, 0, Math.PI * 2);
        else ctx.arc(cx * s, (H - cy) * s, Math.max(rx, ry) * s, 0, Math.PI * 2);
        draw(o, cx - rx, cy - ry, rx * 2, ry * 2);
      },
      poly: function (pts, o) {
        ctx.beginPath();
        pts.forEach(function (p, i) { if (i) ctx.lineTo(p[0] * s, (H - p[1]) * s); else ctx.moveTo(p[0] * s, (H - p[1]) * s); });
        if (!o.open) ctx.closePath();
        var xs = pts.map(function (p) { return p[0]; }), ys = pts.map(function (p) { return p[1]; });
        var x0 = Math.min.apply(null, xs), y0 = Math.min.apply(null, ys);
        draw(o.open ? {stroke: o.stroke, sw: o.sw, op: o.op} : o, x0, y0, Math.max.apply(null, xs) - x0, Math.max.apply(null, ys) - y0);
      },
      text: function (x, y, size, str, o) {
        ctx.save();
        if (o.op != null) ctx.globalAlpha = o.op;
        ctx.fillStyle = o.fill; ctx.font = (size * s) + 'px "IBM Plex Sans", "Segoe UI", Arial, sans-serif';
        ctx.textAlign = o.anchor === 'middle' ? 'center' : o.anchor === 'end' ? 'right' : 'left';
        ctx.textBaseline = 'alphabetic';
        ctx.fillText(str, x * s, (H - y) * s);
        ctx.restore();
      },
      lines: function (x, y, w, h, gap, colour, sw) {
        ctx.save(); ctx.strokeStyle = colour; ctx.lineWidth = sw * s; ctx.beginPath();
        for (var yy = y + gap / 2; yy < y + h; yy += gap) { ctx.moveTo(x * s, (H - yy) * s); ctx.lineTo((x + w) * s, (H - yy) * s); }
        ctx.stroke(); ctx.restore();
      },
      dots: function (x, y, w, h, pitch, r, colour) {
        if (w <= 0 || h <= 0) return;
        // the SVG pattern tiles from the box's top-left corner and clips part dots at the edges: do the same
        ctx.save(); ctx.beginPath(); ctx.rect(x * s, Y(y, h), w * s, h * s); ctx.clip();
        ctx.fillStyle = colour; ctx.beginPath();
        for (var yy = y + h - pitch / 2; yy + r > y; yy -= pitch)
          for (var xx = x + pitch / 2; xx - r < x + w; xx += pitch) { ctx.moveTo((xx + r) * s, (H - yy) * s); ctx.arc(xx * s, (H - yy) * s, r * s, 0, Math.PI * 2); }
        ctx.fill(); ctx.restore();
      },
      done: function () {}
    };
  }

  // ---- the parts
  function dark(spec) { return spec.finish === 'black' || spec.finish === 'darkgrey'; }

  function body(P, spec) {
    var f = FIN[spec.finish] || FIN.silver, W = spec.fw, H = spec.fh;
    P.rect(0, 0, W, H, {fill: {stops: f.g}});
    if (f.brush) P.lines(0, 0, W, H, 0.55, f.brush, 0.18);
    if (f.brush2) P.lines(0, 0.27, W, H, 1.1, f.brush2, 0.14);
    P.rect(0, H - 0.5, W, 0.5, {fill: f.hi});
    P.rect(0, 0, W, 0.45, {fill: 'rgba(0,0,0,.28)'});
    P.rect(0.15, 0.15, W - 0.3, H - 0.3, {fill: 'none', stroke: f.edge, sw: 0.3, op: 0.8});
  }

  function frame(P, e, spec) {
    var r = Math.min(1.2, e.h * 0.08);
    P.rect(e.x, e.y, e.w, e.h, {fill: {stops: ['#1d2126', '#121417']}, r: r});
    P.rect(e.x, e.y, e.w, e.h, {fill: 'none', stroke: dark(spec) ? '#4a5159' : '#2e343b', sw: 0.3, r: r});
  }

  function jack(P, e, st, spec, opts) {
    var x = e.x, y = e.y, w = e.w, h = e.h, side = e.tab === 'left';
    var used = st.used, hot = st.hot;
    // housing and rim
    P.rect(x + 0.25, y + 0.25, w - 0.5, h - 0.5, {fill: '#1a1d21', stroke: '#5f6771', sw: 0.28, r: 0.5});
    // opening: wider than tall; turned on its side when the jack is rotated
    var ow, oh, ox, oy;
    if (side) { ow = h * 0.0 + w * 0.62; oh = h * 0.74; }
    else { ow = w * 0.74; oh = h * 0.62; }
    ox = x + (w - ow) / 2; oy = y + (h - oh) / 2;
    if (!side) oy += (e.tab === 'up' ? -1 : 1) * h * 0.04;
    P.rect(ox, oy, ow, oh, {fill: {stops: ['#020304', '#0b0d10']}, r: 0.35});
    // latch notch on the tab side
    var nw = (side ? oh : ow) * 0.38, nh = (side ? w : h) * 0.13;
    if (side) P.rect(ox - nh + 0.05, oy + (oh - nw) / 2, nh, nw, {fill: '#020304'});
    else if (e.tab === 'up') P.rect(ox + (ow - nw) / 2, oy + oh - 0.05, nw, nh, {fill: '#020304'});
    else P.rect(ox + (ow - nw) / 2, oy - nh + 0.05, nw, nh, {fill: '#020304'});
    // contacts opposite the latch
    if (side) P.rect(ox + ow - 0.9, oy + oh * 0.15, 0.45, oh * 0.7, {fill: '#9c8a4e', op: 0.7});
    else if (e.tab === 'up') P.rect(ox + ow * 0.15, oy + 0.35, ow * 0.7, 0.45, {fill: '#9c8a4e', op: 0.7});
    else P.rect(ox + ow * 0.15, oy + oh - 0.8, ow * 0.7, 0.45, {fill: '#9c8a4e', op: 0.7});
    if (opts && opts.plain) return;
    // LEDs in the corners on the latch side
    var leds = e.led || 0, lw = Math.min(2.6, w * 0.17), lh = Math.min(1.5, h * 0.11);
    var ly = e.tab === 'up' ? y + h - lh - 0.75 : y + 0.75;
    if (!side && leds) {
      var link = used ? CYAN : '#2b3036', poe = used && e.poe && !st.poeOff ? AMBER : '#2b3036';
      if (leds >= 2) {
        P.rect(x + 0.8, ly, lw, lh, {fill: e.poe ? poe : link, r: 0.2});
        P.rect(x + w - 0.8 - lw, ly, lw, lh, {fill: link, r: 0.2});
      } else P.rect(x + w - 0.8 - lw, ly, lw, lh, {fill: link, r: 0.2});
    }
    // Etherlighting: the jack's surround glows when a lead is in it
    if (spec.eth) {
      if (used) {
        P.rect(ox - 0.5, oy - 0.5, ow + 1.0, oh + 1.0, {fill: 'none', stroke: CYAN, sw: 1.1, op: 0.16, r: 0.7});
        P.rect(ox - 0.25, oy - 0.25, ow + 0.5, oh + 0.5, {fill: 'none', stroke: CYAN, sw: 0.4, op: 0.8, r: 0.5});
      } else P.rect(ox - 0.25, oy - 0.25, ow + 0.5, oh + 0.5, {fill: 'none', stroke: '#3b4752', sw: 0.3, r: 0.5});
    } else if (used && (!leds || side) && !spec.pas) {
      // no LEDs in the jack: a small link light just inside the rim (a passive patch panel has none)
      P.rect(x + w - 0.75 - lw, ly, lw, lh, {fill: CYAN, r: 0.2});
    }
    if (used) P.rect(ox + ow * 0.12, oy + oh * 0.3, ow * 0.76, oh * 0.4, {fill: '#1b5e73', op: 0.55, r: 0.3});
  }

  function cage(P, e, st, spec) {
    var x = e.x, y = e.y, w = e.w, h = e.h, side = e.tab === 'left';
    P.rect(x, y, w, h, {fill: {stops: ['#d9dde1', '#a3aab2', '#80878f'], h: !!side}, stroke: '#4d535a', sw: 0.25, r: 0.3});
    var ix = side ? 1.2 : 0.95, iy = side ? 0.95 : 1.15;
    P.rect(x + ix, y + iy, w - 2 * ix, h - 2 * iy, {fill: {stops: ['#030405', '#0d1013']}, r: 0.2});
    // spring fingers along the latch side
    var tb = e.tab === 'up';
    if (!side) {
      for (var i = 0; i < 5; i++) P.rect(x + ix + (w - 2 * ix) * (0.1 + i * 0.18), tb ? y + h - iy + 0.2 : y + 0.25, (w - 2 * ix) * 0.1, iy - 0.45, {fill: '#6c737b'});
    }
    if (st.used) {
      // a module in the cage: its pull tab, with a link light in the corner
      var mx = x + ix + 0.5, my = y + iy + 0.5, mw = w - 2 * ix - 1, mh = h - 2 * iy - 1;
      P.rect(mx, my, mw, mh, {fill: {stops: ['#9aa3ad', '#5f6870']}, r: 0.2, op: 0.9});
      P.rect(mx + mw * 0.2, tb ? my + mh * 0.62 : my, mw * 0.6, mh * 0.38, {fill: '#1f5f9e', r: 0.2});
      P.ellipse(x + w - 1.1, tb ? y + 0.9 : y + h - 0.9, 0.55, 0.55, {fill: CYAN});
    }
  }

  function ghost(P, e, st) {
    var o = st.used ? {fill: 'rgba(58,209,255,.10)', stroke: CYAN, sw: 0.45, dash: '1.2 0.8', r: 0.6} : {fill: 'rgba(6,9,13,.25)', stroke: '#7c8792', sw: 0.35, dash: '1.2 0.9', r: 0.6, op: 0.75};
    P.rect(e.x + 0.3, e.y + 0.3, e.w - 0.6, e.h - 0.6, o);
  }

  function screen(P, e) {
    var x = e.x, y = e.y, w = e.w, h = e.h, r = e.shape === 'round' ? Math.min(w, h) / 2 : Math.min(1.6, Math.min(w, h) * 0.12);
    if (e.shape === 'round') {
      P.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, {fill: '#06080a', stroke: '#2a3138', sw: 0.5});
      P.ellipse(x + w / 2, y + h / 2, w / 2 - 1.2, h / 2 - 1.2, {fill: {stops: ['rgba(58,209,255,.22)', 'rgba(58,209,255,0)'], radial: 1}});
      return;
    }
    P.rect(x, y, w, h, {fill: '#050708', stroke: '#2b323a', sw: 0.45, r: r});
    var b = Math.min(1.4, Math.min(w, h) * 0.08);
    P.rect(x + b, y + b, w - 2 * b, h - 2 * b, {fill: {stops: ['rgba(58,209,255,.20)', 'rgba(58,209,255,.04)', 'rgba(0,0,0,0)'], radial: 1}, r: r * 0.6});
    // a hint of the status page: two faint lines and a figure
    var iw = w - 2 * b, ih = h - 2 * b;
    if (ih > 6 && iw > 10) {
      P.rect(x + b + iw * 0.12, y + b + ih * 0.62, iw * 0.5, Math.max(0.5, ih * 0.07), {fill: CYAN, op: 0.45, r: 0.2});
      P.rect(x + b + iw * 0.12, y + b + ih * 0.42, iw * 0.32, Math.max(0.4, ih * 0.05), {fill: '#9fb4c2', op: 0.3, r: 0.2});
      P.rect(x + b + iw * 0.12, y + b + ih * 0.22, iw * 0.7, Math.max(0.4, ih * 0.04), {fill: '#9fb4c2', op: 0.18, r: 0.2});
    }
    // glass sheen
    P.poly([[x + b, y + h - b], [x + w * 0.55, y + h - b], [x + b, y + h * 0.35]], {fill: 'rgba(255,255,255,.05)'});
  }

  function led(P, e, spec, used) {
    // status LEDs glow; port LEDs stay dark unless tied to a port (p) that has a lead
    var lit = e.c !== 'port' || (e.p != null && used[e.p]);
    var cx = e.x + e.w / 2, cy = e.y + e.h / 2, on = !lit ? '#2c333a' : e.c === 'port' ? CYAN : '#bfe9ff';
    if (lit) P.ellipse(cx, cy, e.w * 0.95, e.h * 0.95, {fill: CYAN, op: 0.16});
    P.ellipse(cx, cy, e.w / 2, e.h / 2, {fill: on, stroke: dark(spec) ? '#0c0e10' : '#59606a', sw: 0.15});
  }

  function ledbar(P, e) {
    var r = Math.min(e.h / 2, 1);
    P.rect(e.x - 0.4, e.y - 0.4, e.w + 0.8, e.h + 0.8, {fill: CYAN, op: 0.12, r: r + 0.4});
    P.rect(e.x, e.y, e.w, e.h, {fill: {stops: ['rgba(58,209,255,.25)', 'rgba(150,232,255,.95)', 'rgba(58,209,255,.25)'], h: 1}, r: r});
  }

  function vent(P, e, spec) {
    if (e.pat === 'perf') {
      // on a dark face the mesh is lighter than its holes, so it still reads (an APC bezel, 2.6.4)
      P.rect(e.x, e.y, e.w, e.h, {fill: dark(spec) ? '#33373c' : 'rgba(30,34,40,.18)', r: 0.6});
      P.dots(e.x, e.y, e.w, e.h, 2.2, dark(spec) ? 0.8 : 0.62, dark(spec) ? '#060708' : '#0a0b0d');
      return;
    }
    P.rect(e.x, e.y, e.w, e.h, {fill: '#0c0e11', r: Math.min(e.h / 2, 0.7), op: 0.9});
    P.rect(e.x + 0.3, e.y - 0.2, e.w - 0.6, 0.2, {fill: 'rgba(255,255,255,.25)'});
  }

  function bay(P, e, spec) {
    var x = e.x, y = e.y, w = e.w, h = e.h;
    if (e.handle) {   // a drawer: its outline, a soft top light and a long recessed handle across the middle
      var f = FIN[spec.finish] || FIN.silver;
      P.rect(x, y, w, h, {fill: {stops: [f.g[0], f.g[2]]}, stroke: f.edge, sw: 0.6, r: 1});
      P.rect(x + 0.8, y + h - 1.4, w - 1.6, 0.6, {fill: f.hi});
      var hw = w * 0.72, hh = Math.min(10, h * 0.28), hx = x + (w - hw) / 2, hy = y + h / 2 - hh / 2;
      P.rect(hx, hy, hw, hh, {fill: {stops: ['#2a2d31', '#45494e']}, stroke: f.edge, sw: 0.4, r: hh / 2.5});
      return;
    }
    if (e.door) {
      P.rect(x, y, w, h, {fill: 'none', stroke: dark(spec) ? '#0e1012' : '#7e858d', sw: 0.35, r: 0.8});
      P.rect(x + w - 6, y + h / 2 - 3, 2.2, 6, {fill: dark(spec) ? '#0e1012' : '#8b929a', r: 0.6});
      return;
    }
    P.rect(x, y, w, h, {fill: {stops: ['#30353b', '#1f2327']}, stroke: '#505760', sw: 0.3, r: 0.8});
    P.dots(x + 3, y + 3, w * 0.62, h - 6, 1.6, 0.42, '#0b0d0f');
    P.rect(x + w * 0.72, y + 2.2, w * 0.2, h - 4.4, {fill: {stops: ['#4a5159', '#353b41']}, r: 0.8});
    if (e.led) P.ellipse(x + w - 3.2, y + h - 3.2, 0.9, 0.9, {fill: '#d4f3ff', stroke: '#0b0d0f', sw: 0.15});
  }

  function button(P, e, spec) {
    var cx = e.x + e.w / 2, cy = e.y + e.h / 2;
    if (e.shape === 'pin') { P.ellipse(cx, cy, e.w / 2, e.h / 2, {fill: '#0b0d10', stroke: dark(spec) ? '#555c64' : '#6f767e', sw: 0.2}); return; }
    if (e.shape === 'rect') { P.rect(e.x, e.y, e.w, e.h, {fill: '#1e2226', stroke: '#545b63', sw: 0.3, r: 0.8}); P.rect(e.x + e.w * 0.3, e.y + e.h * 0.25, e.w * 0.4, e.h * 0.5, {fill: '#3c434b', r: 0.4}); return; }
    P.ellipse(cx, cy, e.w / 2, e.h / 2, {fill: {stops: ['#4b525a', '#22262b']}, stroke: '#16191c', sw: 0.3});
    if (e.shape === 'ring') P.ellipse(cx, cy, e.w / 2 - 0.9, e.h / 2 - 0.9, {fill: 'none', stroke: CYAN, sw: 0.7, op: 0.85});
    P.poly([[cx, cy + e.h * 0.05], [cx, cy + e.h * 0.24]], {stroke: '#c8d1d9', sw: Math.max(0.35, e.w * 0.06), open: 1});
  }

  function usb(P, e) {
    var r = Math.min(e.h / 2, 1.6);
    P.rect(e.x, e.y, e.w, e.h, {fill: '#07090b', stroke: '#79818a', sw: 0.3, r: r});
    P.rect(e.x + e.w * 0.22, e.y + e.h * 0.38, e.w * 0.56, e.h * 0.24, {fill: '#59616a', r: 0.15});
  }

  function slot(P, e) {
    P.rect(e.x, e.y, e.w, e.h, {fill: '#0a0c0e', stroke: '#6b737c', sw: 0.2, r: Math.min(e.h / 2, 0.6)});
  }

  function power(P, e, spec) {
    var x = e.x, y = e.y, w = e.w, h = e.h;
    if (e.shape === 'dc') {
      var r = Math.min(w, h) / 2;
      P.ellipse(x + w / 2, y + h / 2, r, r, {fill: '#15181b', stroke: '#6f777f', sw: 0.3});
      P.ellipse(x + w / 2, y + h / 2, r * 0.42, r * 0.42, {fill: '#020304'});
      P.ellipse(x + w / 2, y + h / 2, r * 0.13, r * 0.13, {fill: '#a9b1b9'});
      return;
    }
    if (e.shape === 'term') {
      P.rect(x, y, w, h, {fill: '#1f6b3a', stroke: '#0f3a1f', sw: 0.3, r: 0.4});
      var n = Math.max(2, Math.round(h / 5));
      for (var i = 0; i < n; i++) P.ellipse(x + w / 2, y + h * (i + 0.5) / n, Math.min(w, h / n) * 0.3, Math.min(w, h / n) * 0.3, {fill: '#b8bfc6', stroke: '#3a4046', sw: 0.15});
      return;
    }
    P.rect(x, y, w, h, {fill: '#14171a', stroke: '#646c75', sw: 0.3, r: Math.min(w, h) * 0.15});
    P.rect(x + w * 0.15, y + h * 0.18, w * 0.7, h * 0.64, {fill: '#050607', r: Math.min(w, h) * 0.1});
    for (var j = 0; j < 3; j++) P.rect(x + w * (0.3 + j * 0.17), y + h * 0.4, w * 0.06, h * 0.22, {fill: '#a9b1b9'});
  }

  function outlet(P, e) {
    var x = e.x, y = e.y, w = e.w, h = e.h, cx = x + w / 2;
    P.rect(x, y, w, h, {fill: '#1b1e22', stroke: '#565e67', sw: 0.35, r: Math.min(w, h) * 0.18});
    var sl = {fill: e.sh || '#030405'};
    if (e.t === 'uk') {
      // BS 1363: the earth slot above, live and neutral side by side below; e.sh colours the shutters
      P.rect(x + w * 0.06, y + h * 0.04, w * 0.88, h * 0.92, {fill: '#0d0f12', r: Math.min(w, h) * 0.08});
      // live and neutral 22.2 mm apart, the earth 22.2 mm above them (BS 1363), centred on a 31.5 mm high socket
      var u = Math.min(h / 31.5, w / 42.8), my = y + h / 2;
      P.rect(cx - 2 * u, my + 7.15 * u, 4 * u, 6.6 * u, sl);
      P.rect(cx - 11.1 * u - 3.3 * u, my - 13.75 * u, 6.6 * u, 4 * u, sl);
      P.rect(cx + 11.1 * u - 3.3 * u, my - 13.75 * u, 6.6 * u, 4 * u, sl);
    } else if (e.t === 'schuko') {
      P.ellipse(cx, y + h / 2, w * 0.38, h * 0.32, {fill: '#0b0d10'});
      P.ellipse(cx - w * 0.17, y + h / 2, w * 0.06, w * 0.06, sl);
      P.ellipse(cx + w * 0.17, y + h / 2, w * 0.06, w * 0.06, sl);
    } else if (e.t === 'c19') {
      P.rect(x + w * 0.12, y + h * 0.2, w * 0.76, h * 0.6, {fill: '#050607', r: Math.min(w, h) * 0.06});
      P.rect(x + w * 0.24, y + h * 0.36, w * 0.2, h * 0.09, {fill: '#5a6068'});
      P.rect(x + w * 0.56, y + h * 0.36, w * 0.2, h * 0.09, {fill: '#5a6068'});
      P.rect(cx - w * 0.1, y + h * 0.6, w * 0.2, h * 0.09, {fill: '#5a6068'});
    } else if (e.t === 'c13') {
      P.poly([[x + w * 0.15, y + h * 0.25], [x + w * 0.85, y + h * 0.25], [x + w * 0.85, y + h * 0.62], [x + w * 0.7, y + h * 0.78], [x + w * 0.3, y + h * 0.78], [x + w * 0.15, y + h * 0.62]], {fill: '#050607'});
    } else {
      P.rect(x + w * 0.25, y + h * 0.48, w * 0.1, h * 0.26, sl);
      P.rect(x + w * 0.65, y + h * 0.48, w * 0.1, h * 0.26, sl);
      P.ellipse(cx, y + h * 0.27, w * 0.09, h * 0.08, sl);
    }
  }

  function brush(P, e) {
    P.rect(e.x, e.y, e.w, e.h, {fill: '#0b0c0e', stroke: '#3f454c', sw: 0.4, r: 1});
    var mid = e.y + e.h / 2, n = Math.max(8, Math.round(e.w / 1.6));
    var pts = [];
    for (var i = 0; i < n; i++) {
      var xx = e.x + (i + 0.5) * e.w / n;
      pts.push([[xx, e.y + 0.6], [xx + 0.3, mid - 0.2]]);
      pts.push([[xx + 0.4, e.y + e.h - 0.6], [xx + 0.1, mid + 0.2]]);
    }
    pts.forEach(function (p) { P.poly(p, {stroke: '#22262b', sw: 0.35, open: 1}); });
  }

  function door(P, e, spec) {
    P.rect(e.x, e.y, e.w, e.h, {fill: 'rgba(0,0,0,.08)', stroke: dark(spec) ? '#0c0d0f' : '#7a8189', sw: 0.4, r: 1});
    P.dots(e.x + 4, e.y + 4, e.w - 8, e.h - 8, 2.4, 0.6, dark(spec) ? '#0b0c0e' : 'rgba(20,24,28,.55)');
  }

  function logo(P, e, spec) {
    var f = FIN[spec.finish] || FIN.silver, x = e.x, y = e.y, w = e.w, h = e.h, sw = Math.max(0.35, w * 0.16);
    var col = spec.finish === 'silver' ? '#f4f6f8' : f.ink;
    P.poly([[x + sw / 2, y + h - sw / 2], [x + sw / 2, y + h * 0.42], [x + w * 0.2, y + h * 0.12], [x + w / 2, y + sw / 2], [x + w * 0.8, y + h * 0.12], [x + w - sw / 2, y + h * 0.42], [x + w - sw / 2, y + h - sw / 2]], {stroke: col, sw: sw, open: 1});
  }

  // A label strip over a patch panel jack: white card, or the colour of what the port feeds (state.tags)
  // and the port's label written on it (state.labs, 2.6.1), shortened to what fits
  function tag(P, e, col, txt) {
    P.rect(e.x, e.y, e.w, e.h, {fill: col || '#e8e9e6', stroke: col ? 'rgba(0,0,0,.35)' : '#9a9d9f', sw: 0.2, r: 0.25});
    if (!col) P.rect(e.x + 0.3, e.y + e.h - 0.5, e.w - 0.6, 0.3, {fill: 'rgba(255,255,255,.8)'});
    if (txt) {
      var size = e.h * 0.78, max = Math.max(1, Math.floor(e.w / (size * 0.56))), t = String(txt);
      if (t.length > max) t = t.slice(0, Math.max(1, max - 1)) + '…';
      var dark = col && /^#[0-9a-f]{6}$/i.test(col) && (parseInt(col.slice(1, 3), 16) * 0.3 + parseInt(col.slice(3, 5), 16) * 0.59 + parseInt(col.slice(5, 7), 16) * 0.11) < 140;
      P.text(e.x + e.w / 2, e.y + e.h * 0.2, size, t, {fill: dark ? '#ffffff' : '#111418', anchor: 'middle'});
    }
  }

  // A rocker switch under a clear flip cover, lit red (PDUs)
  function rocker(P, e) {
    var x = e.x, y = e.y, w = e.w, h = e.h;
    P.rect(x, y, w, h, {fill: 'rgba(225,228,232,.30)', stroke: 'rgba(235,238,240,.75)', sw: 0.35, r: 0.8});
    var rw = w * 0.62, rh = h * 0.62, rx = x + (w - rw) / 2, ry = y + h * 0.1;
    P.rect(rx - 0.5, ry - 0.5, rw + 1, rh + 1, {fill: '#15171a', r: 0.5});
    P.rect(rx, ry, rw, rh, {fill: {stops: ['#ff5a4e', '#d81e1e', '#a01212']}, r: 0.4});
    P.rect(rx + rw * 0.2, ry + rh * 0.78, rw * 0.6, rh * 0.08, {fill: 'rgba(255,240,235,.85)', r: 0.2});
    P.rect(rx, ry - rh * 0.25, rw, rh * 0.25, {fill: 'red', op: 0.12, r: 0.4});
  }

  function draw(P, spec, state) {
    state = state || {};
    var used = {}, poeOff = {}, tags = state.tags || {}, labs = state.labs || {};
    (state.used || []).forEach(function (i) { used[i] = 1; });
    (state.poeOff || []).forEach(function (i) { poeOff[i] = 1; });
    var f = FIN[spec.finish] || FIN.silver;
    body(P, spec);
    var hotEl = null;
    spec.els.forEach(function (e) {
      switch (e.k) {
        case 'frame': frame(P, e, spec); break;
        case 'port': {
          var st = {used: !!used[e.i], poeOff: !!poeOff[e.i]};
          if (e.rear) { /* on the back panel: drawn in the view from behind (2.6) */ }
          else if (e.kind === 'rj') jack(P, e, st, spec);
          else if (e.kind === 'usb' || e.kind === 'mini') usb(P, e);
          else cage(P, e, st, spec);
          if (state.hot != null && state.hot === e.i) hotEl = e;
          break;
        }
        case 'screen': screen(P, e); break;
        case 'led': led(P, e, spec, used); break;
        case 'ledbar': ledbar(P, e); break;
        case 'vent': vent(P, e, spec); break;
        case 'bay': bay(P, e, spec); break;
        case 'button': button(P, e, spec); break;
        case 'usb': usb(P, e); break;
        case 'console': jack(P, {x: e.x, y: e.y, w: e.w, h: e.h, tab: 'up'}, {}, spec, {plain: 1}); P.rect(e.x + 0.25, e.y + 0.25, e.w - 0.5, e.h - 0.5, {fill: 'none', stroke: '#4f8fb3', sw: 0.3, r: 0.5}); break;
        case 'jack': jack(P, {x: e.x, y: e.y, w: e.w, h: e.h, tab: 'up'}, {}, spec, {plain: 1}); break;
        case 'slot': slot(P, e); break;
        case 'power': power(P, e, spec); break;
        case 'outlet': outlet(P, e); break;
        case 'tag': tag(P, e, e.p != null ? tags[e.p] : null, e.p != null ? labs[e.p] : null); break;
        case 'rocker': rocker(P, e); break;
        case 'brush': brush(P, e); break;
        case 'door': door(P, e, spec); break;
        case 'logo': logo(P, e, spec); break;
        case 'text': P.text(e.x + (e.a === 'middle' ? e.w / 2 : 0), e.y + e.h * 0.15, e.h, e.s || '', {fill: f.ink, anchor: e.a || 'start', op: 0.75}); break;
      }
    });
    if (hotEl) {
      P.rect(hotEl.x - 0.5, hotEl.y - 0.5, hotEl.w + 1, hotEl.h + 1, {fill: 'rgba(58,209,255,.16)', stroke: CYAN, sw: 0.7, r: 0.8});
      P.rect(hotEl.x - 1.1, hotEl.y - 1.1, hotEl.w + 2.2, hotEl.h + 2.2, {fill: 'none', stroke: CYAN, sw: 0.5, op: 0.35, r: 1.2});
    }
    if (state.label && spec.lab) {
      var L = spec.lab, size = Math.min(L.h * 0.62, 5.2), str = String(state.label);
      var maxc = Math.max(3, Math.floor(L.w / (size * 0.56)));
      if (str.length > maxc) str = str.slice(0, maxc - 1) + '…';
      P.text(L.x, L.y + (L.h - size) / 2 + size * 0.18, size, str, {fill: f.ink});
    }
  }

  // ---- faces made from a few numbers, for kit the research doesn't cover (all sizes in mm)
  function r2(v) { return Math.round(v * 100) / 100; }

  // Patch panel: n keystone jacks in rows of up to perRow (top row first), each with a white label strip above
  // and its number below, as on a real panel. On a 19" panel they come in blocks of 6. They sit to the right,
  // leaving the left end clear for the unit's name.
  function makePatch(o) {
    var fw = +o.fw, fh = +o.fh, n = Math.max(1, o.n | 0), perRow = Math.max(1, o.perRow | 0 || 24);
    var rows = Math.ceil(n / perRow), inRow = Math.ceil(n / rows), band = Math.min(fh / rows, 43.7), k = band / 43.7;
    var y0 = (fh - band * rows) / 2, jw = 13.6, pitch = inRow <= 8 ? 19 : 16;
    var blk = fw > 300 && inRow > 6 ? 6 : 0, gap = blk ? 6 : 0, nb = blk ? Math.ceil(inRow / blk) - 1 : 0;
    var room = fw - 30, span = (inRow - 1) * pitch + jw + nb * gap;
    if (span > room) {   // too many for the width: close them up (never so far that they touch)
      var f = Math.max((inRow * (jw + 0.8)) / span, room / span);
      pitch *= f; gap *= f; span = (inRow - 1) * pitch + jw + nb * gap;
      if (pitch < jw + 0.8) { jw = pitch - 0.8; span = (inRow - 1) * pitch + jw + nb * gap; }
    }
    // a small panel with few jacks has them centred, as real ones do
    var x0 = Math.max(2, inRow <= 8 && fw < 300 ? (fw - span) / 2 : fw - 10 - span), els = [];
    for (var i = 0; i < n; i++) {
      var row = Math.floor(i / inRow), c = i % inRow, yb = y0 + (rows - 1 - row) * band;
      var x = r2(x0 + c * pitch + (blk ? Math.floor(c / blk) * gap : 0));
      els.push({k: 'text', s: String(i + 1), a: 'middle', x: x, y: r2(yb + 9.8 * k), w: r2(jw), h: r2(3.2 * k)});
      els.push({k: 'port', i: i, kind: 'rj', tab: 'down', x: x, y: r2(yb + 14.8 * k), w: r2(jw), h: r2(13.2 * k)});
      els.push({k: 'tag', p: i, x: x, y: r2(yb + 29.9 * k), w: r2(jw), h: r2(4 * k)});
    }
    return {fw: fw, fh: fh, ear: 0, finish: o.finish || 'black', pas: 1, np: n, els: els};
  }

  // PDU: n sockets ('uk' BS 1363 with red shutters, 'c13' IEC, or 'dc' barrel jacks for a low-voltage strip) to the
  // right, with a lit rocker switch (sw) and a surge light (surge) to their left.
  function makePdu(o) {
    var fw = +o.fw, fh = +o.fh, n = Math.max(1, o.n | 0), t = o.t === 'c13' || o.t === 'dc' ? o.t : 'uk';
    var band = Math.min(fh, 43.7), k = band / 43.7, yc = fh / 2, ow, oh, gap;
    if (t === 'uk') { oh = 31.5 * k; ow = oh * 1.36; gap = 1.6; }
    else if (t === 'dc') { oh = ow = 9 * k; gap = 7; }
    else { ow = 24 * k; oh = 17 * k; gap = 6; }   // IEC C13 (the last o.c19 are the larger C19)
    var sww = o.sw ? 12 * k : 0, left = 10 + (o.sw ? sww + 6 : 0) + (o.surge ? 8 : 0), avail = fw - 8 - left;
    var span = n * ow + (n - 1) * gap;
    if (span > avail) { var f = avail / span; ow *= f; oh *= f; gap *= f; span = avail; }
    var x = fw - 8 - span, els = [];
    for (var i = 0; i < n; i++) {
      var ex = r2(x + i * (ow + gap));
      if (t === 'dc') els.push({k: 'power', shape: 'dc', x: ex, y: r2(yc - oh / 2), w: r2(ow), h: r2(oh)});
      else {
        var e = {k: 'outlet', t: t === 'c13' && i >= n - (o.c19 | 0) ? 'c19' : t, x: ex, y: r2(yc - oh / 2), w: r2(ow), h: r2(oh)};
        if (t === 'uk') e.sh = '#a3191d';
        els.push(e);
      }
    }
    var at = x - 6;
    if (o.sw) { at -= sww; els.push({k: 'rocker', x: r2(at), y: r2(yc - 10 * k), w: r2(sww), h: r2(20 * k)}); at -= 6; }
    if (o.surge) els.push({k: 'led', x: r2(at - 2.4), y: r2(yc - 1.2), w: 2.4, h: 2.4});
    return {fw: fw, fh: fh, ear: 0, finish: o.finish || 'black', els: els};
  }

  window.RACK_FACE = {
    // A face made from a few numbers: make('patch', {fw, fh, n, perRow, finish}) or
    // make('pdu', {fw, fh, n, t: 'uk'|'c13'|'dc', c19, sw, surge, finish})
    make: function (kind, o) { return kind === 'patch' ? makePatch(o) : kind === 'pdu' ? makePdu(o) : null; },
    // SVG markup for one face; viewBox is the face in mm, stretched to whatever box it is put in.
    svg: function (spec, state) { var P = SvgPen(spec); draw(P, spec, state); return P.done(); },
    // Paint the same face on a 2D canvas (top-left at 0,0), e.g. for a 3D texture.
    paint: function (ctx, spec, state, pxPerMm) { draw(CanvasPen(ctx, spec, pxPerMm || 4), spec, state); },
    // Linkable ports in mm, y from the bottom: [{i, x, y, w, h, kind, rear?}]
    ports: function (spec) {
      return spec.els.filter(function (e) { return e.k === 'port'; }).map(function (e) {
        var p = {i: e.i, x: e.x, y: e.y, w: e.w, h: e.h, kind: e.kind};
        if (e.rear) p.rear = 1;
        return p;
      }).sort(function (a, b) { return a.i - b.i; });
    }
  };
})();
'''


API_DOC = '''//
// RACK_FACES[catalogId] = {fw, fh, ear, finish, eth?, np?, lab?, els}
//   fw, fh   face width and height in mm, without removable ears; ear = ear width in mm, or 0
//   finish   'silver' | 'white' | 'black' | 'darkgrey' | 'grey'   (no accent colour is given)
//   eth      1 when the jacks have Etherlighting (a lit surround on used ports)
//   np       the catalogue's port count
//   lab      {x, y, w, h}: a clear box for state.label (absent when the face has no room)
//   els      elements, each {k, x, y, w, h, ...} in mm, x from the left edge, y up from the bottom edge:
//     port    i (catalogue port index), kind 'rj'|'sfp'|'qsfp', tab 'up'|'down'|'left' (latch side;
//             'left' = jack turned on its side), led? (0-2 LEDs in an RJ45 jack), poe? 1 (port gives PoE),
//             rear? 1 (port is not on this face: drawn as a dashed ghost so a lead still has an end)
//     screen  shape 'touch'|'lcm'|'round'
//     led     c? 'port' (a port LED, dark unless lit), p? (tied to port index p: lit when that port is used)
//     ledbar, logo, frame (dark port block surround, kind 'rj'|'sfp'|...), text (s, a)
//     vent    pat? 'perf' (perforated area; otherwise a slot)
//     bay     led?, door? (drive bay)          button  shape 'pin'|'round'|'ring'|'rect'
//     console, usb, slot (SIM/SD/HDMI), jack (a socket that is not a catalogue port, e.g. a PDU's network jack)
//     power   shape 'iec'|'dc'|'term'          outlet  t 'uk'|'schuko'|'c13'|'c19'|'nema'
//     brush   (brush strip)                    door    (battery door)
//     tag     p (port index: a patch panel's label strip, coloured by state.tags[p])
//     rocker  (a lit switch under a clear cover)
//   pas      1 on a passive panel (patch panel): jacks get no link light
//
// RACK_FACE.svg(spec, state)                 SVG string, viewBox 0 0 fw fh, preserveAspectRatio none
// RACK_FACE.paint(ctx, spec, state, pxPerMm) the same on a 2D canvas, face top-left at (0, 0), size fw*pxPerMm x fh*pxPerMm
// RACK_FACE.ports(spec)                      [{i, x, y, w, h, kind, rear?}] sorted by i, mm, y up from the bottom
// RACK_FACE.make(kind, o)                    a face for kit with no research: 'patch' panels and 'pdu's (see make)
//   state = {used: [port indices with a lead], hot: index|null, poeOff: [indices], label: optional string,
//            tags: {port index: '#rrggbb'} (patch panel label strips)}
// svg() stretches to any box. Where the face's shape differs from the box it goes in (some shelf kit:
// node scripts/check_faces.mjs lists them), keep the aspect and centre it rather than stretch it.
//
'''


def js_value(v):
    if isinstance(v, dict):
        return '{' + ','.join(f'{k if re.match(r"^[A-Za-z_$][A-Za-z0-9_$]*$", k) else json.dumps(k)}:{js_value(x)}'
                              for k, x in v.items()) + '}'
    if isinstance(v, list):
        return '[' + ','.join(js_value(x) for x in v) + ']'
    if isinstance(v, bool):
        return '1' if v else '0'
    if isinstance(v, float):
        return str(int(v)) if v.is_integer() else repr(round(v, 2))
    if isinstance(v, int):
        return str(v)
    return json.dumps(str(v), ensure_ascii=True)


def main():
    src = json.loads(SOURCE.read_text(encoding='utf-8'))
    cat = load_catalog()
    items = {it['id']: it for it in cat['items']}
    fams = src.get('families') or {}
    models = src.get('models') or {}
    faces, skipped, report = {}, [], []
    order = [it['id'] for it in cat['items'] if it['id'] in models]
    for mid in models:
        if mid not in items:
            skipped.append((mid, 'not in the catalogue'))
    for mid in order:
        if mid in SKIP:
            skipped.append((mid, SKIP[mid]))
            continue
        spec, why = build_face(mid, models[mid], fams, items[mid])
        if not spec:
            skipped.append((mid, why))
            continue
        for n in spec.pop('_notes'):
            report.append(f'{mid}: {n}')
        spec.pop('_accent', None)
        faces[mid] = spec
    lines = [f'{js_value(k)}:{js_value(v)}' for k, v in faces.items()]
    text = ('// Generated by scripts/build_faces.py from scripts/faces_source.json and src/static/catalog.js.\n'
            '// Do not edit by hand. Drawn front panels: shapes only, no product photos or logos.\n'
            + API_DOC +
            f'// Research version {src.get("v", "?")}.\n'
            'window.RACK_FACES={\n' + ',\n'.join(lines) + '\n};\n'
            + RENDERER.lstrip('\n'))
    OUT.write_text(text, encoding='utf-8', newline='\n')
    print(f'Faces: {len(faces)} of {len(models)} researched models')
    if skipped:
        print('Skipped (the app keeps its own drawing):')
        for mid, why in skipped:
            print(f'  {mid}: {why}')
    if report:
        print('Notes:')
        for r in report:
            print(f'  {r}')
    for w in WARN:
        print(f'WARNING: {w}')
    print(f'Wrote {OUT.relative_to(ROOT)} ({len(text.encode("utf-8")) / 1024:.1f} KB)')


if __name__ == '__main__':
    sys.exit(main())
