#!/usr/bin/env python3
"""Build src/static/catalog.js (the equipment catalogue) from frozen research data.

Usage (from the repo root, with the repo venv):
    .venv\\Scripts\\python.exe -I scripts/build_catalog.py [--journal PATH] [--version V]

--journal PATH   Read the research + fact-check results from a workflow journal
                 (.jsonl) and freeze them into scripts/catalog_source.json.
                 Without it the build reads catalog_source.json, so it can be
                 re-run any time without the journal.

Inputs (all in scripts/):
    catalog_source.json    frozen research lists and fact-checker verdicts
    catalog_source_10in.json  optional extra frozen research (10-inch accessories): more devices in
                           the same shape, plus a "build" dict per device (draw/pre/note fixes, applied
                           before the overrides). A SKU already in catalog_source.json is skipped.
    catalog_overrides.json hand fixes keyed by SKU (applied last, see _readme in it)
    catalog_ids.json       lock file SKU -> id; ids are reused and never dropped
Output:
    src/static/catalog.js  window.RACK_CATALOG = {v, builtinMeta, items:[...]}

Standard library only.
"""
import argparse
import fnmatch
import json
import math
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
SOURCE = HERE / 'catalog_source.json'
EXTRA_SOURCES = [HERE / 'catalog_source_10in.json', HERE / 'catalog_source_2_6.json', HERE / 'catalog_source_2_6_4.json', HERE / 'catalog_source_2_10_1.json', HERE / 'catalog_source_2_10_10.json']
OVERRIDES = HERE / 'catalog_overrides.json'
IDS = HERE / 'catalog_ids.json'
OUT = ROOT / 'src' / 'static' / 'catalog.js'
POWER = HERE / 'catalog_power.json'  # power inlet per SKU (2.7): see _readme in it
FACES = HERE / 'faces_source.json'  # front-panel research: per-group capability text (optional)
VERSION = '2026-12-09.1'
MMU = 44.45

# Ids of the app's own built-in units (index.html T). Catalogue ids must never collide.
BUILTIN_IDS = ['patch24', 'patch48', 'cablemgr', 'cablemgr2', 'brush', 'vent', 'blank1', 'blank2',
               'mx85', 'ms150', 'fibre', 'shelf', 'pdu', 'ups2', 'server1', 'server2', 'patch12',
               'sw10', 'mgr10', 'pdu10', 'shelf10', 'blank10']
# Research SKUs that ARE the app's built-ins: emitted only as builtinMeta.
ALIASES = {'MX85-HW': 'mx85', 'MS150-48LP-4G-HW': 'ms150'}

ID_RE = re.compile(r'^(ui|mr|cs|gn)-[a-z0-9-]{1,48}$')
NUMERIC = {'widthMm', 'depthMm', 'heightMm', 'poeBudgetW', 'maxPowerW', 'heightU'}
CONF = {'high': 3, 'medium': 2, 'low': 1}
NET_KINDS = {'rj45': 'rj', 'sfp': 'sfp', 'sfp+': 'sfp', 'sfp28': 'sfp', 'qsfp': 'sfp', 'qsfp28': 'sfp',
             # 2.6: kinds used only by newer research, so older models keep their port numbers
             'usb-a': 'usb', 'console-rj45': 'con', 'console-mini-usb': 'mini', 'stack': 'sfp'}
KIND_NAMES = {'usb-a': 'USB', 'console-rj45': 'Console', 'console-mini-usb': 'Console', 'stack': 'Stack'}
# where a port group sits (2.6 research): front/rear, left/right as seen looking at that side; 'fr' is the default
PLACES = ('fr', 'fl', 'rr', 'rl')
NET_CATS = {'switch', 'gateway', 'firewall', 'router', 'wireless-controller', 'cellular', 'nvr', 'nas',
            'server', 'mini-pc', 'ont-modem'}
ROLE = {'switch': 'switch', 'gateway': 'router', 'firewall': 'router', 'router': 'router',
        'cellular': 'router', 'server': 'server', 'nas': 'server', 'nvr': 'server', 'mini-pc': 'server',
        'wireless-controller': 'server', 'ont-modem': 'ont', 'patch-panel': 'patch', 'ups': 'ups'}
PRE_DEFAULT = {'patch-panel': 'PP-', 'cable-manager': 'CM-', 'brush-panel': 'Brush ', 'blanking': 'Blank ',
               'shelf': 'Shelf ', 'pdu': 'PDU ', 'ups': 'UPS ', 'ont-modem': 'ONT-', 'mini-pc': 'PC-',
               'nas': 'NAS-', 'nvr': 'NVR-', 'firewall': 'FW-', 'switch': 'SW-', 'gateway': 'GW-',
               'router': 'GW-', 'cellular': 'GW-', 'server': 'Server ', 'wireless-controller': 'WLC-',
               'other': 'Vent ', 'power-supply': 'RPS-'}
# Passive kit always gets the generic label prefix ("Shelf 1" reads better than "DN-1").
PASSIVE = {'patch-panel', 'cable-manager', 'brush-panel', 'blanking', 'shelf', 'pdu', 'ups', 'other'}
GENERAL_DEFAULT_PRE = PASSIVE | {'mini-pc', 'nas', 'ont-modem', 'server', 'nvr'}
# Accessories that are not rack units in their own right (rack kits are remembered for mounts).
ACCESSORY_EXACT = {'CKG2-RM', 'RM1', 'UACC-RACK-EAR-1U', 'UACC-RACK-EAR-2U', 'U-RACK-6U-TL', 'USP-PDU-HD'}
RACK_KIT_RE = re.compile(r'^UACC-.*-RM$')

# Generic items written by hand (research format), run through the same pipeline.
HAND_ITEMS = [
    {'vendor': 'Generic', 'model': '10in Switch 16-port + 2 SFP', 'sku': 'GEN-10IN-SW16', 'category': 'switch',
     'family': 'Generic 10in kit', 'mount': '10in', 'heightU': 1, 'mountOptions': 'Native 10in rack, ears included.',
     'widthMm': 254, 'depthMm': 160, 'heightMm': 44,
     'ports': [{'count': 16, 'kind': 'rj45', 'label': '1G'}, {'count': 2, 'kind': 'sfp', 'label': '1G SFP uplink'}],
     'poeBudgetW': 0, 'maxPowerW': 0, 'confidence': 'medium',
     'notes': 'Typical 10in 1U switch (e.g. TP-Link, Zyxel, DIGITUS). Check the exact model.'},
    {'vendor': 'Generic', 'model': 'Desktop Switch 8-port', 'sku': 'GEN-DESK-SW8', 'category': 'switch',
     'family': 'Generic desktop kit', 'mount': 'desktop-or-shelf', 'heightU': 1,
     'mountOptions': 'Desktop or wall; sits on a shelf.', 'widthMm': 160, 'depthMm': 100, 'heightMm': 28,
     'ports': [{'count': 8, 'kind': 'rj45', 'label': '1G'}], 'poeBudgetW': 0, 'maxPowerW': 0,
     'confidence': 'medium', 'notes': 'Typical small unmanaged desktop switch. Fits a 10in shelf.'},
    {'vendor': 'Generic', 'model': 'Fibre ONT', 'sku': 'GEN-ONT', 'category': 'ont-modem',
     'family': 'Generic desktop kit', 'mount': 'desktop-or-shelf', 'heightU': 0,
     'mountOptions': 'Wall or desktop; lies on a shelf.', 'widthMm': 120, 'depthMm': 90, 'heightMm': 30,
     'ports': [{'count': 1, 'kind': 'rj45', 'label': 'LAN'}, {'count': 1, 'kind': 'other', 'label': 'Fibre in'}],
     'poeBudgetW': 0, 'maxPowerW': 10, 'confidence': 'medium',
     'notes': 'Fibre in (SC/APC) at the side or bottom; 12V adapter. Use for any ISP ONT.'},
]
# Things the catalogue must contain (SKU, what). Missing ones fail the build.
MUST_HAVE = [('SOHO-BRUSH', '10in 1U brush panel'), ('PDU-3WS-H-SOHO', '10in PDU 3-way UK'),
             ('715621', '10in PDU 4-way UK'), ('DN-10-TRAY-1', '10in shelf 1U'),
             ('GEN-10IN-SHELF-2U', '10in shelf 2U'), ('OPTIPLEX 7020 MICRO', 'Dell OptiPlex Micro 7020')]

WARN = []


def warn(msg):
    WARN.append(msg)
    print('WARNING:', msg)


def die(msg):
    print('BUILD FAILED:', msg)
    sys.exit(1)


def key(sku):
    return str(sku).strip().upper()


def slug(s):
    return re.sub(r'[^a-z0-9]+', '-', str(s).lower()).strip('-')


def num(v):
    try:
        return float(v) if v is not None else 0.0
    except (TypeError, ValueError):
        return 0.0


# ---------------------------------------------------------------- source

def freeze(journal):
    research, verifiers = [], []
    for line in Path(journal).read_text(encoding='utf-8').splitlines():
        if not line.strip():
            continue
        d = json.loads(line)
        if d.get('type') != 'result':
            continue
        r = d.get('result')
        if isinstance(r, str):
            r = json.loads(r)
        if not isinstance(r, dict):
            continue
        if 'devices' in r:
            research.append({'key': d.get('key'), 'devices': r['devices'], 'gaps': r.get('gaps', [])})
        elif 'corrections' in r:
            verifiers.append({'key': d.get('key'), 'corrections': r.get('corrections', []),
                              'missing': r.get('missing', []), 'remove': r.get('remove', [])})
    if not research or not verifiers:
        die(f'journal has {len(research)} research and {len(verifiers)} verifier results')
    src = {'note': 'Frozen research + fact-check results for scripts/build_catalog.py. Do not edit; '
                   'put hand fixes in catalog_overrides.json.',
           'research': research, 'verifiers': verifiers}
    SOURCE.write_text(json.dumps(src, indent=1, ensure_ascii=False) + '\n', encoding='utf-8')
    print(f'Froze {len(research)} research lists and {len(verifiers)} verifier results into {SOURCE.name}')


def load_overrides():
    raw = json.loads(OVERRIDES.read_text(encoding='utf-8')) if OVERRIDES.exists() else {}
    exact, globs = {}, []
    for k, v in raw.items():
        if k.startswith('_'):
            continue
        if '*' in k or '?' in k:
            globs.append((key(k), v))
        else:
            exact[key(k)] = v
    return exact, globs


def resolves_for(sku, exact, globs):
    """Correction fields (normalised) that the overrides say they handle, from globs and exact entry."""
    out = set()
    for pat, v in globs:
        if fnmatch.fnmatchcase(key(sku), pat):
            out.update(norm_field(f) for f in v.get('resolves', []))
    out.update(norm_field(f) for f in exact.get(key(sku), {}).get('resolves', []))
    return out


def override_for(sku, exact, globs):
    o = {}
    for pat, v in globs:
        if fnmatch.fnmatchcase(key(sku), pat):
            o.update(v)
    o.update(exact.get(key(sku), {}))
    return o


# ---------------------------------------------------------------- pipeline steps

def sku_loose(sku):
    """SKU with spaces and punctuation dropped, to spot the same product written two ways."""
    return re.sub(r'[^A-Z0-9]', '', key(sku))


def load_extra():
    """Devices from the optional extra research files (same shape as research devices)."""
    out = []
    for f in EXTRA_SOURCES:
        if f.exists():
            devs = json.loads(f.read_text(encoding='utf-8')).get('devices', [])
            print(f'{f.name}: {len(devs)} devices')
            out += devs
    return out


def gather(src, extra=()):
    devs = []
    for r in src['research']:
        for d in r['devices']:
            devs.append(dict(d, _src='research'))
    removed = set()
    for v in src['verifiers']:
        for d in v['missing']:
            devs.append(dict(d, _src='missing'))
        for r in v['remove']:
            removed.add(key(r['sku']))
    for d in HAND_ITEMS:
        devs.append(dict(d, _src='hand'))
    # extra research comes last and never replaces a device the main research already has
    have = {sku_loose(d['sku']) for d in devs}
    for d in extra:
        if sku_loose(d['sku']) in have:
            print(f'Extra research: {d["sku"]} is already in the catalogue research, skipped')
            continue
        have.add(sku_loose(d['sku']))
        devs.append(dict(d, _src='research'))
    devs = [d for d in devs if key(d['sku']) not in removed]
    print(f'Removed by fact-checker: {sorted(removed)}')
    best = {}
    order = []
    rank_src = {'hand': 3, 'research': 2, 'missing': 1}
    for d in devs:
        k = key(d['sku'])
        score = (CONF.get(str(d.get('confidence')).lower(), 0), rank_src[d['_src']])
        if k not in best:
            order.append(k)
            best[k] = (score, d)
        elif score > best[k][0]:
            best[k] = (score, d)
    print(f'{len(devs)} entries -> {len(order)} unique SKUs')
    return [best[k][1] for k in order]


def norm_field(f):
    return re.sub(r'\s+', ' ', str(f)).strip().lower()


def apply_corrections(devs, src, resolved_fields):
    """Apply the mechanical corrections; list the rest as MANUAL.

    A MANUAL correction counts as handled only when the SKU's override (exact or glob) names its
    field in "resolves". Anything else is printed as NOT RESOLVED and counted as a warning.
    """
    by = {key(d['sku']): d for d in devs}
    for v in src['verifiers']:
        for c in v['corrections']:
            k, field, right = key(c['sku']), str(c.get('field', '')), str(c.get('right', '')).strip()
            d = by.get(k)
            parts = [p.strip() for p in re.split(r'\s*/\s*|\s+x\s+', field)]
            done = False
            if d is not None and all(p in NUMERIC for p in parts) and right[:1].isdigit():
                nums = re.findall(r'\d+(?:\.\d+)?', right.replace(',', ''))[:len(parts)]
                if len(nums) == len(parts):
                    for p, n in zip(parts, nums):
                        d[p] = float(n)
                    print(f'  auto  {c["sku"]}: {field} = {", ".join(nums)}')
                    done = True
            elif d is not None and field == 'mount':
                m = re.match(r'(19in|10in|desktop-or-shelf)', right)
                if m:
                    d['mount'] = m.group(1)
                    print(f'  auto  {c["sku"]}: mount = {m.group(1)}')
                    done = True
            if not done:
                tag = ('resolved in overrides' if norm_field(field) in resolved_fields(k) else
                       'accessory, not emitted; facts used in device notes' if is_accessory(k) else
                       'device not in catalogue' if d is None else 'NOT RESOLVED')
                print(f'  MANUAL [{tag}] {c["sku"]} | {field} | {right[:150]}')
                if tag == 'NOT RESOLVED':
                    warn(f'correction for {c["sku"]} field "{field}" not resolved: handle it in '
                         f'catalog_overrides.json and add "{field}" to the "resolves" list of that entry')


def is_accessory(k):
    return k in ACCESSORY_EXACT or bool(RACK_KIT_RE.match(k))


# ---------------------------------------------------------------- derivation helpers

def brand_of(d):
    v = str(d.get('vendor', '')).lower()
    if 'ubiquiti' in v:
        return 'unifi'
    if 'meraki' in v or (v.startswith('cisco') and re.search(r'-(M|MX)$', key(d['sku']))):
        return 'meraki'
    if v.startswith('cisco'):
        return 'cisco'
    return 'general'


TAG = {'unifi': 'ui', 'meraki': 'mr', 'cisco': 'cs', 'general': 'gn'}


def vendor_short(d):
    v = re.sub(r'\s*\(.*?\)', '', str(d.get('vendor', ''))).strip()
    return re.sub(r'\.com$', '', v)


def strip_paren(s):
    s = str(s).strip()
    while True:
        t = re.sub(r'\s*\([^()]*\)\s*$', '', s)
        if t == s:
            return s
        s = t


def base_name(d, b):
    sku = key(d['sku'])
    model = strip_paren(d.get('model') or d['sku'])
    if b == 'unifi':
        model = re.sub(r'^UniFi Switch ', 'USW ', model)
        if not re.match(r'(UniFi|USW|UNAS)\b', model):
            model = 'UniFi ' + model
        return model
    if b == 'meraki':
        if re.match(r'^(MS|MX|MG|Z)\d', sku):
            return 'Meraki ' + re.sub(r'-HW$', '', str(d['sku']).strip())
        if re.match(r'^C9\d', sku):
            return 'Catalyst ' + str(d['sku']).strip()[1:]
        if re.match(r'^C8\d{3}.*-MX$', sku):  # Meraki-managed Cisco Secure Router
            return 'Meraki Secure Router ' + str(d['sku']).strip()[1:]
        return model
    if b == 'cisco':
        if re.match(r'^C(1000|1200|1300|8200|8300|8500|9\d\d\d)', sku):
            return 'Catalyst ' + str(d['sku']).strip()[1:]
        return model if re.match(r'(Cisco|Catalyst)\b', model) else 'Cisco ' + model
    vs = vendor_short(d)
    first = vs.split(' ')[0].lower() if vs else ''
    return model if not vs or first in model.lower() else f'{vs} {model}'


def clip(s, n=48):
    s = re.sub(r'\s+', ' ', s).strip()
    if len(s) <= n:
        return s
    cut = s[:n + 1].rsplit(' ', 1)[0]
    return (cut if len(cut) >= n // 2 else s[:n]).rstrip(' ,-/')


def group_name(kind, label, count, role):
    l = label.lower()
    if kind in KIND_NAMES:
        return KIND_NAMES[kind]
    if re.search(r'wan|internet', l):
        ambiguous = count > 1 and ('lan' in l or re.search(r'\b1 (default )?wan\b', l))
        if not ambiguous:
            return 'WAN'
    elif re.search(r'mgmt|management|\boob\b', l):
        return 'MGMT'
    elif re.search(r'stack', l):
        return 'Stack'
    elif re.search(r'\blan\b', l):
        return 'LAN'
    elif kind == 'rj45' and re.search(r'uplink', l):
        return 'Uplink'
    if kind == 'rj45':
        return 'LAN' if role == 'router' else ''
    return kind.upper()


POE_IN = re.compile(r'poe\S*\s*\(?in\b|powered by poe|poe in|poe\S*\s+powered', re.I)


def poe_count(label, count):
    if not re.search(r'poe', label, re.I) or POE_IN.search(label):
        return 0
    parts = re.findall(r'\(([^()]*)\)', label)
    ns = [int(n) for p in parts for n in re.findall(r'(\d+)\s*x?\s*(?=U?PoE)', p, re.I)]
    return min(count, sum(ns)) if ns else count


ONE_WAN = re.compile(r'\(\s*1\s+(?:default\s+)?WAN\s*\)', re.I)


def build_groups(ports, role):
    raw = []
    poe_n = 0
    for p in ports:
        kind = str(p.get('kind', '')).lower()
        if kind not in NET_KINDS:
            continue
        c = int(p.get('count') or 0)
        if c < 1:
            continue
        label = str(p.get('label') or '')
        t = NET_KINDS[kind]
        at = p.get('at') if p.get('at') in PLACES else 'fr'
        m = re.search(r'\((\d+)\s+WAN,\s*(\d+)\s+LAN\)', label, re.I)
        if m and int(m.group(1)) + int(m.group(2)) == c:
            raw.append(['WAN', int(m.group(1)), t, at])
            raw.append(['LAN', int(m.group(2)), t, at])
        elif c > 1 and ONE_WAN.search(label):
            # '25G SFP28 (1 default WAN)' on a pair: one WAN port, the rest named as usual
            o = ONE_WAN.search(label)
            rest = (label[:o.start()] + label[o.end():]).strip()
            raw.append(['WAN', 1, t, at])
            raw.append([group_name(kind, rest, c - 1, role), c - 1, t, at])
        else:
            raw.append([group_name(kind, label, c, role), c, t, at])
        if kind == 'rj45':
            poe_n += poe_count(label, c)
    merged = []
    for n, c, t, at in raw:
        if merged and merged[-1][0] == n and merged[-1][2] == t and merged[-1][3] == at:
            merged[-1][1] += c
        else:
            merged.append([n, c, t, at])
    return finish_groups(merged), poe_n


def finish_groups(lst):
    out = []
    for i, g in enumerate(lst):
        if isinstance(g, dict):
            n, c, t, at = g.get('n', ''), g['c'], g['t'], g.get('at', 'fr')
        else:
            n, c, t, at = (list(g) + ['fr'])[:4]
        o = {'id': f'g{i}', 'n': str(n)[:12], 'c': int(c), 't': t}
        if at in PLACES and at != 'fr':
            o['at'] = at
        out.append(o)
    return out


VENDOR_KIT_RE = re.compile(r'(^|-)(RM\d?|RMNT|RCKMNT|RACKMNT|RACK-MNT)(-|=|$)')


def find_vendor_kit(text, own_sku):
    for tok in re.findall(r'[A-Za-z0-9][A-Za-z0-9-]*=?', text or ''):
        tu = tok.upper()
        if tu.startswith('RM-') or tu == key(own_sku) or '-23' in tu:
            continue
        if VENDOR_KIT_RE.search(tu) and ('-' in tu or tu == 'RM1'):
            return tok
    return None


TEN_IN_BRACKET = re.compile(r'third-party (1U )?10in|10in (1U )?(mounts?|brackets?|ears)|10in/19in ears', re.I)
NEEDS_KIT = re.compile(r'not included|sold separately|not in the box|ordered separately', re.I)


def derive_mounts(d, rack_kits):
    m = d.get('mount')
    mo = d.get('mountOptions') or ''
    hu = num(d.get('heightU'))
    notes = []
    if m == '19in':
        mt = {'std': 19, 'h': max(1, math.ceil(hu)), 'how': 'ears'}
        if NEEDS_KIT.search(mo) and not re.search(r'screw kit', mo, re.I):
            mt['how'] = 'kit'
            kit = find_vendor_kit(mo, d['sku'])
            if kit:
                mt['kit'] = kit
            notes.append('Rack kit sold separately')
        return [mt], None, notes
    if m == '10in':
        return [{'std': 10, 'h': max(1, math.ceil(hu)), 'how': 'ears'}], None, notes
    # desktop-or-shelf
    mounts = []
    w, h = num(d.get('widthMm')), num(d.get('heightMm'))
    kit = find_vendor_kit(mo, d['sku'])
    if kit:
        mounts.append({'std': 19, 'h': max(1, math.ceil(h / MMU)) if h else 1, 'how': 'kit', 'kit': kit})
    else:
        tp = re.search(r'Rackmount\.IT\s+(RM-[A-Z0-9-]*[A-Z0-9])', mo)
        if tp:
            mounts.append({'std': 19, 'h': 1, 'how': 'tp', 'note': f'Rackmount.IT {tp.group(1)}'})
    if w and w <= 222 and TEN_IN_BRACKET.search(mo):
        mounts.append({'std': 10, 'h': 1, 'how': 'tp', 'note': 'third-party 10" bracket'})
    shelf = {'w': round(w), 'h': round(h)} if w and h else None
    return mounts, shelf, notes


JUNK_SENT = re.compile(r'researcher|listed this model|figures taken|same hardware as the|sources disagree|'
                       r'spec page|not used here|worth checking|^none\.?$|closes the|representative item|'
                       r'included because', re.I)


def auto_note(d, extra):
    out = list(extra)
    text = str(d.get('notes') or '').strip()
    for s in re.split(r'(?<=[.!?])\s+', text):
        s = s.strip()
        if not s or JUNK_SENT.search(s):
            continue
        if len('. '.join(out + [s])) > 150:
            break
        out.append(s.rstrip('.'))
    note = '. '.join(x.rstrip('.') for x in out)
    return (note + '.') if note else ''


def pre_for(d, b, cat):
    if cat in PASSIVE or (b == 'general' and cat in GENERAL_DEFAULT_PRE):
        return PRE_DEFAULT.get(cat, 'U-')
    seg = re.split(r'[-/ ]', str(d['sku']).strip())[0]
    if seg.isdigit() or len(seg) < 2 or len(seg) > 11 or (b == 'general' and seg.upper() == 'GEN'):
        return PRE_DEFAULT.get(cat, 'U-')
    return seg + '-'


# ---------------------------------------------------------------- item

def derive(d, ov, rack_kits):
    d = dict(d)
    if 'cat' in ov:
        d['category'] = ov['cat']
    if isinstance(ov.get('ports'), list):
        d['ports'] = ov['ports']
    if ov.get('addPorts'):
        d['ports'] = list(d.get('ports') or []) + ov['addPorts']
    for f, v in (ov.get('raw') or {}).items():
        d[f] = v
    b = brand_of(d)
    cat = d['category']
    ports = d.get('ports') or []
    role = ROLE.get(cat)
    item = {'b': b, 'cat': cat, 'name': None, 'sku': str(d['sku']).strip(),
            'fam': strip_paren(d.get('family') or vendor_short(d)), '_v': vendor_short(d)}
    label_text = ' '.join(f"{p.get('kind')} {p.get('label')}" for p in ports)
    name_text = f"{d.get('model', '')} {d['sku']}"
    netports = sum(int(p.get('count') or 0) for p in ports if str(p.get('kind')).lower() in NET_KINDS)
    groups = poe_n = None
    if cat in NET_CATS:
        draw = 'net' if netports >= 1 else 'server'
    elif cat == 'patch-panel':
        n = sum(int(p.get('count') or 0) for p in ports
                if str(p.get('kind')).lower() == 'rj45'
                or re.search(r'keystone|d-type|d-series', str(p.get('label')), re.I))
        draw = 'patch' if n else 'fibre'
        if n:
            item['ports'] = n
    elif cat == 'brush-panel':
        draw = 'brush'
    elif cat == 'cable-manager':
        # a solid plate with D-rings or hooks is a cable tidy plate (2.6): cables hang on it or pass to the back
        txt = f"{name_text} {d.get('notes', '')}"
        if re.search(r'd-ring|hook|\brings?\b', txt, re.I) and not re.search(r'finger|duct|covered', txt, re.I):
            draw = 'hook'
            m = re.search(r'(\d+)\s*(?:x\s*)?(?:metal\s+|universal\s+|steel\s+)?(?:d-?)?(?:rings?|hooks?)', txt, re.I)
            if m and 1 <= int(m.group(1)) <= 12:
                item['hooks'] = int(m.group(1))
        else:
            draw = 'mgr'
            # rear pass-through holes (2.10.11): drawn as round holes in the back plate in 3D
            m = re.search(r'(?:(\d+)\s+)?pass-?through holes', txt, re.I)
            if m:
                item['pass'] = int(m.group(1)) if m.group(1) and 1 <= int(m.group(1)) <= 6 else 2
    elif cat == 'shelf':
        draw = 'shelf'
    elif cat == 'blanking':
        draw = 'vent' if re.search(r'vent', name_text, re.I) else 'blank'
    elif cat == 'other':
        draw = 'vent'
    elif cat == 'pdu':
        draw = 'pdu'
        outlets = [p for p in ports if str(p.get('kind')).lower() == 'power-outlet']
        item['so'] = sum(int(p.get('count') or 0) for p in outlets)
        if re.search(r'UK|BS1363', ' '.join(str(p.get('label')) for p in outlets), re.I):
            item['uk'] = 1
    elif cat == 'ups':
        draw = 'net' if netports >= 1 else 'ups'
        # its sockets (2.6.1), drawn on its back panel: IEC C13/C19 or UK, as the research lists them
        outlets = [p for p in ports if str(p.get('kind')).lower() == 'power-outlet']
        labs = ' '.join(str(p.get('label')) for p in outlets)
        if outlets and re.search(r'C13|C19|UK|BS1363', labs, re.I):
            item['so'] = sum(int(p.get('count') or 0) for p in outlets)
            c19 = sum(int(p.get('count') or 0) for p in outlets if 'C19' in str(p.get('label')))
            if c19:
                item['c19'] = c19
            if re.search(r'UK|BS1363', labs, re.I):
                item['uk'] = 1
    else:  # power-supply and anything unknown
        draw = 'server'
    item['draw'] = draw
    if role:
        item['role'] = role
    if draw == 'net':
        groups, poe_n = build_groups(ports, role)
        item['groups'] = groups
    mounts, shelf, extra_notes = derive_mounts(d, rack_kits)
    item['mounts'] = mounts
    if d.get('mount') == 'desktop-or-shelf':
        if shelf is None and 'shelf' not in ov:
            shelf = {'w': 250, 'h': 44, 'est': 1}
            warn(f'{item["sku"]}: no width/height, shelf set to 250 x 44 (est)')
        if shelf:
            item['shelf'] = shelf
    # depth front to back in mm, to check it fits the cabinet (or its shelf)
    if num(d.get('depthMm')) > 0:
        item['dep'] = int(round(num(d['depthMm'])))
    if num(d.get('poeBudgetW')) > 0:
        item['poe'] = tidy(num(d['poeBudgetW']))
    if poe_n:
        item['poeN'] = poe_n
    if num(d.get('maxPowerW')) > 0 and cat not in ('pdu', 'ups', 'power-supply'):
        item['watts'] = tidy(num(d['maxPowerW']))
    if re.search(r'stack', label_text, re.I):
        item['stack'] = 1
    if b == 'meraki':
        item['meraki'] = 1
    note = auto_note(d, extra_notes)
    if note:
        item['note'] = note
    if re.search(r'end of sale|vintage|end of life|discontinued', str(d.get('notes') or ''), re.I):
        item['eol'] = 'End of sale'
    item['pre'] = pre_for(d, b, cat)
    nm = base_name(d, b)
    if d.get('mount') == '10in' and 0 < num(d.get('heightU')) < 1:
        nm = clip(nm, 48 - 9) + ' (half U)'
    item['name'] = clip(nm)
    # overrides last
    for f, v in ov.items():
        if f in ('ports', 'addPorts', 'raw', 'cat', 'remove', 'removeWhy', 'resolves'):
            if f == 'ports' and not isinstance(v, list):
                item['ports'] = v
            continue
        if v is None:
            item.pop(f, None)
        elif f == 'groups':
            item['groups'] = finish_groups(v)
        else:
            item[f] = v
    return item


def tidy(x):
    return int(x) if float(x).is_integer() else round(float(x), 1)


FIELD_ORDER = ['id', 'b', 'cat', 'name', 'sku', 'fam', 'draw', 'pre', 'role', 'groups', 'ports', 'so', 'c19', 'uk', 'hooks', 'pass',
               'mounts', 'shelf', 'dep', 'poe', 'poeN', 'watts', 'pw', 'stack', 'meraki', 'note', 'eol', 'old']

PW_TYPES = {'c14', 'c16', 'c20', 'c8', 'c6', 'dc', 'usbc', 'poe', 'dcin', 'uk', 'c14p', 'c20p', 'us', 'hw', 'none'}
PW_RE = re.compile(r'^(\d?)([a-z0-9]+)(?:/(\d))?(\+rps)?(?:\|([a-z0-9]+))?(\?)?$')
PASSIVE = {'blanking', 'brush-panel', 'patch-panel', 'cable-manager', 'shelf'}


def parse_pw(sku, spec):
    """'2c14/2+rps|poe? ; note' -> {t, n?, s?, r?, alt?, chk?, a?}"""
    head, _, note = str(spec).partition(';')
    m = PW_RE.match(head.strip())
    if not m or m.group(2) not in PW_TYPES or (m.group(5) and m.group(5) not in PW_TYPES):
        die(f'{POWER.name}: bad spec for {sku}: {spec!r}')
    o = {'t': m.group(2)}
    n = int(m.group(1) or 1)
    if n != 1:
        o['n'] = n
    if m.group(3) and int(m.group(3)) > n:
        o['s'] = int(m.group(3))
    if m.group(4):
        o['r'] = 1
    if m.group(5):
        o['alt'] = m.group(5)
    if m.group(6):
        o['chk'] = 1
    note = note.strip()
    if len(note) > 80:
        die(f'{POWER.name}: note for {sku} is {len(note)} chars (max 80)')
    if note:
        o['a'] = note
    return o


def load_power():
    if not POWER.exists():
        return {}
    raw = json.loads(POWER.read_text(encoding='utf-8'))
    return {key(k): parse_pw(k, v) for k, v in raw.items() if not k.startswith('_')}


def js(v):
    if isinstance(v, dict):
        return '{' + ','.join(f'{k}:{js(x)}' for k, x in v.items()) + '}'
    if isinstance(v, list):
        return '[' + ','.join(js(x) for x in v) + ']'
    if isinstance(v, bool):
        return 'true' if v else 'false'
    if isinstance(v, (int, float)):
        return str(tidy(v))
    return json.dumps(str(v), ensure_ascii=True)


def validate(it):
    errs = []
    if it['draw'] == 'net':
        g = it.get('groups') or []
        tot = sum(x['c'] for x in g)
        if not 1 <= len(g) <= 8:
            errs.append(f'{len(g)} port groups (1-8 allowed)')
        if tot > 96:
            errs.append(f'{tot} ports (max 96)')
        cu = sum(x['c'] for x in g if x['t'] == 'rj')
        if it.get('poeN', 0) > cu:
            errs.append(f'poeN {it["poeN"]} > copper {cu}')
    if it['draw'] == 'patch':
        for m in it['mounts']:
            lim = 12 if m['std'] == 10 else 24 * m['h']
            if it.get('ports', 0) > lim:
                errs.append(f'{it["ports"]} patch ports in {m["std"]}in {m["h"]}U')
    stds = [m['std'] for m in it['mounts']]
    if len(set(stds)) != len(stds):
        errs.append('duplicate mount std')
    if not it['mounts'] and not it.get('shelf'):
        errs.append('no mount and no shelf')
    if len(it['name']) > 48:
        errs.append('name too long')
    if len(it['pre']) > 12:
        errs.append('pre too long')
    if len(it.get('note', '')) > 160:
        errs.append(f'note {len(it["note"])} chars (max 160)')
    if errs:
        die(f'{it["sku"]}: ' + '; '.join(errs))


def gives_poe(text):
    """True when capability text says the port(s) give PoE. Keep in step with build_faces.gives_poe.

    'no PoE' and 'PoE in/input' (a port that takes power) are not PoE out, but an explicit 'PoE+ out'
    wins over a budget note that mentions the input ('... 42 W total from PoE++ input').
    """
    t = (text or '').lower()
    if 'poe' not in t or re.search(r'\bno poe\b', t):
        return False
    if re.search(r'poe[^\s,;()]*\s+(?:passthrough\s+)?out\b', t):
        return True
    return not re.search(r'poe\+* ?in\b|poe\+*\+* input|poe in|input', t)


def add_caps(items):
    """Copy port capabilities from faces_source.json onto the catalogue groups, keyed by catalogue id.

    Each group may get cap (text for the whole group) and pc: [[from, to, text, poe], ...] with 1-based
    port numbers inside the group. The research sometimes numbers ports across the whole device, so
    ranges outside 1..c are shifted by the group's start. Ids, group order and counts are never changed:
    a model whose research groups don't match the catalogue's is skipped with a warning.

    PoE is given as a flag, so the app never has to read it out of the text ('no PoE', 'PoE++ input'):
    a copper group with research gets poe: 1 when every port gives PoE, else poe: 0, and each pc row's
    4th item is 1 or 0 for its ports. A port's PoE is its pc row's flag, or the group's poe if no row
    covers it. SFP groups get no poe flag.
    """
    if not FACES.exists():
        return 0
    models = json.loads(FACES.read_text(encoding='utf-8')).get('models') or {}
    done = 0
    for it in items:
        m = models.get(it.get('id'))
        groups = it.get('groups')
        if not m or not groups:
            continue
        rg = m.get('groups') or []
        if [(g['id'], int(g['c']), g['t']) for g in groups] != [(g.get('id'), int(g.get('c', 0)), g.get('t')) for g in rg]:
            warn(f"{it['sku']}: faces_source.json groups differ from the catalogue; capabilities not copied")
            continue
        off = 0
        for g, r in zip(groups, rg):
            c = g['c']
            cap = ' '.join(str(r.get('cap') or '').split())
            if cap:
                g['cap'] = cap
            pcs = []
            for pc in r.get('portCaps') or []:
                f, t = int(pc['from']), int(pc['to'])
                if not (1 <= f <= t <= c) and 1 <= f - off <= t - off <= c:
                    f, t = f - off, t - off
                text = ' '.join(str(pc.get('cap') or '').split())
                if not (1 <= f <= t <= c) or not text:
                    warn(f"{it['sku']} {g['id']}: port range {pc['from']}-{pc['to']} doesn't fit {c} ports; skipped")
                    continue
                pcs.append([f, t, text, 1 if g['t'] == 'rj' and gives_poe(text) else 0])
            # which ports give PoE: from the per-port rows when there are any, else from the group's text
            if g['t'] == 'rj' and (cap or pcs):
                if pcs:
                    poe = set()
                    for f, t, _, flag in pcs:
                        if flag:
                            poe.update(range(f, t + 1))
                else:
                    poe = set(range(1, c + 1)) if gives_poe(cap) else set()
                g['poe'] = 1 if len(poe) == c else 0
            # one range over the whole group says no more than cap and poe do
            if pcs and not (len(pcs) == 1 and pcs[0][0] == 1 and pcs[0][1] == c and cap):
                g['pc'] = pcs if g['t'] == 'rj' else [r[:3] for r in pcs]
            off += c
        done += 1
    return done


# ---------------------------------------------------------------- main

def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--journal', help='workflow journal (.jsonl) to freeze into catalog_source.json')
    ap.add_argument('--version', default=VERSION, help=f'catalogue version string (default {VERSION})')
    a = ap.parse_args()
    if a.journal:
        freeze(a.journal)
    if not SOURCE.exists():
        die(f'{SOURCE} missing: run once with --journal PATH')
    src = json.loads(SOURCE.read_text(encoding='utf-8'))
    exact, globs = load_overrides()

    devs = gather(src, load_extra())
    print('Corrections:')
    apply_corrections(devs, src, lambda k: resolves_for(k, exact, globs))

    rack_kits = sorted(str(d['sku']).strip() for d in devs if RACK_KIT_RE.match(key(d['sku'])) or key(d['sku']) in ('CKG2-RM', 'RM1'))
    dropped = [str(d['sku']).strip() for d in devs if is_accessory(key(d['sku']))]
    print(f'Dropped accessories: {dropped}')
    print(f'Rack kits (referenced by desktop units): {rack_kits}')
    devs = [d for d in devs if not is_accessory(key(d['sku']))]

    power, power_used = load_power(), set()
    builtin_meta = {}
    items = []
    removed = []
    for d in devs:
        k = key(d['sku'])
        ov = dict(d.get('build') or {})  # fixes carried by extra research, overrides win
        ov.update(override_for(k, exact, globs))
        it = derive(d, ov, rack_kits)
        if k in power:
            it['pw'] = power[k]
            power_used.add(k)
        if k in ALIASES:
            builtin_meta[ALIASES[k]] = {f: it[f] for f in ('sku', 'poe', 'poeN', 'watts', 'dep', 'pw') if f in it}
            continue
        if ov.get('remove'):
            removed.append((it, ov.get('removeWhy', ov.get('note', ''))))
            continue
        items.append(it)
    for name, k in (('mx85', 'MX85-HW'), ('ms150', 'MS150-48LP-4G-HW')):
        if name not in builtin_meta:
            die(f'built-in alias {k} not found in research')
    ms = builtin_meta['ms150']
    if ms.get('poeN') != 48 or ms.get('poe') != 370:
        die(f'built-in ms150 must be poeN 48 / poe 370, got {ms}')

    # id lock
    lock = json.loads(IDS.read_text(encoding='utf-8')) if IDS.exists() else {}
    lock = {key(k): v for k, v in lock.items()}
    for it, why in removed:
        if key(it['sku']) in lock:
            it['old'] = 1
            items.append(it)
            print(f'Retired (kept with old:1 because its id was emitted before): {it["sku"]}')
        else:
            print(f'Removed by override: {it["sku"]} {("- " + why) if why else ""}')
    used = set(lock.values())
    for it in items:
        k = key(it['sku'])
        if k in lock:
            it['id'] = lock[k]
            continue
        s = slug(it['sku'])
        if it['b'] == 'general':
            vs = slug(it['_v'])
            if vs == 'generic' and s.startswith('gen-'):
                s = s[4:]
            s = f'{vs}-{s}' if vs and not s.startswith(vs) else s
        s = s[:48].strip('-')
        cand, i = f'{TAG[it["b"]]}-{s}', 2
        while cand in used or cand.split('-', 1)[1] in BUILTIN_IDS:
            suf = f'-{i}'
            cand = f'{TAG[it["b"]]}-{s[:48 - len(suf)].strip("-")}{suf}'
            i += 1
        if not ID_RE.match(cand):
            die(f'bad id {cand} for {it["sku"]}')
        it['id'] = cand
        used.add(cand)
        lock[k] = cand
    emitted = {it['id'] for it in items}
    gone = sorted(f'{k} -> {v}' for k, v in lock.items() if v not in emitted)
    if gone:
        die('previously emitted ids would disappear (restore the source entry, or keep it and mark old:1): '
            + ', '.join(gone))

    # names unique
    seen = {}
    for it in items:
        n = it['name']
        if n.lower() in seen:
            n = clip(f'{clip(n, 47 - len(it["sku"]))} {it["sku"]}')
            it['name'] = n
        if n.lower() in seen:
            die(f'name clash: {n}')
        seen[n.lower()] = it['sku']

    print(f'Port capabilities copied from {FACES.name}: {add_caps(items)} items')
    for k, what in MUST_HAVE:
        if not any(key(it['sku']) == k for it in items):
            die(f'missing required item {what} ({k})')
    for it in items:
        validate(it)
    stray = sorted(set(power) - power_used)
    if stray:
        warn(f'{POWER.name}: SKUs not in the catalogue: {stray}')
    nopw = [it['sku'] for it in items if 'pw' not in it and it['cat'] not in PASSIVE]
    if nopw:
        warn(f'{len(nopw)} powered items have no power inlet in {POWER.name}: {nopw}')

    items.sort(key=lambda it: (['unifi', 'meraki', 'cisco', 'general'].index(it['b']), it['cat'], it['name'].lower()))
    lines = []
    for it in items:
        o = {f: it[f] for f in FIELD_ORDER if f in it}
        # one style for 10-inch kit in names: 10" (but not "10in deep", which is a depth)
        o['name'] = re.sub(r'\b10 ?in\b(?! deep)', '10"', o['name'])
        lines.append(js(o))
    meta = {k: builtin_meta[k] for k in ('mx85', 'ms150')}
    text = ('// Generated by scripts/build_catalog.py from scripts/catalog_source.json. Do not edit by hand.\n'
            f'window.RACK_CATALOG={{v:{js(a.version)},builtinMeta:{js(meta)},items:[\n'
            + ',\n'.join(lines) + '\n]};\n')
    OUT.write_text(text, encoding='utf-8', newline='\n')
    IDS.write_text(json.dumps(dict(sorted(lock.items())), indent=1) + '\n', encoding='utf-8')

    # report
    print('\nDesktop units and derived mounts (review):')
    for it in items:
        if 'shelf' in it:
            ms_ = '; '.join(f"{m['std']}in {m['h']}U {m['how']}" + (f" {m['kit']}" if m.get('kit') else '')
                            + (f" ({m['note']})" if m.get('note') else '') for m in it['mounts']) or 'shelf only'
            sh = it['shelf']
            print(f"  {it['sku']}: {ms_}; shelf {sh['w']} x {sh['h']}{' est' if sh.get('est') else ''}")
    cnt_b, cnt_c = {}, {}
    for it in items:
        cnt_b[it['b']] = cnt_b.get(it['b'], 0) + 1
        cnt_c[it['cat']] = cnt_c.get(it['cat'], 0) + 1
    print(f'\nItems: {len(items)}  by brand {cnt_b}')
    print(f'by cat {dict(sorted(cnt_c.items()))}')
    print(f'builtinMeta: {meta}')
    print(f'Wrote {OUT.relative_to(ROOT)} ({len(text.encode("utf-8")) / 1024:.1f} KB), {len(WARN)} warnings')
    if len(text.encode('utf-8')) > 160 * 1024:
        warn('catalog.js is over the ~150 KB target')


if __name__ == '__main__':
    main()
