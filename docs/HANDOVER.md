# RackPlanner handover

This was built in a claude.ai chat on 3 Dec 2026 and is being handed over to Claude Code on David's PC, which has GitHub access.

## First jobs for Claude Code

1. **Push to GitHub.** The repo `Metrognome321/RackPlanner` exists, is private and is empty. This folder already has a git repo on `main` with one commit.
   ```
   git remote add origin https://github.com/Metrognome321/RackPlanner.git
   git push -u origin main
   ```
2. **Check the exe build.** The push triggers `.github/workflows/build-exe.yml` on `windows-latest`. Confirm it goes green and that the `RackPlanner-exe` artifact contains `RackPlanner.exe`. The workflow has never run, so fix it if it fails (PyInstaller flags and the smoke test are the likely suspects).
3. **Test locally on Windows.** Run `src/run.bat` (or `python src/app.py`), open http://localhost:8080, place a unit, refresh, and check the change persists in `data\layout.json`. Then try the exe from the Actions artifact the same way.
4. **Optional release.** `git tag v1.0 && git push --tags` attaches the exe to a GitHub Release.

## What it is

It's a web app for planning an existing comms rack at PG International and fitting new Meraki kit. The team uses it in a browser and everyone shares one live layout.

- **Rack elevation:** the rack is drawn to scale by U, with real-looking faceplates. Units can be dragged within a rack, between racks, and to or from a tray of new kit.
- **Unit statuses:** each unit is Keep, Keep? (undecided), Remove or New. "Take out removals" shows the rack after the old kit has gone.
- **Multiple racks:** each rack has its own name and height (4U to 60U). They can be viewed one at a time or side by side ("Show all racks").
- **Patch port map:** click any patch panel port to set what it feeds. The colours come from an editable key: name, colour and PoE flag per device type. Ports can have labels and panels have labels.
- **Patch lead planner:** click two ports (patch, switch or MX). The lead is drawn on the rack and gets a length estimate rounded up to a stock size, and an order list totals the leads by length.
- **Topology tab:** a static diagram of ISP → MX85 warm-spare pair → MS150 stack → patch panels → APs, plus the kit list.
- **Dark mode only:** David asked for this.

## Real-world context (decisions David made)

- **What stays:** only the existing patch panels stay. The cable managers might stay, so they're marked "Keep?". Everything else in the old rack goes.
- **Starting layout:** it was **estimated from one photo**: 42U, 16 × 24-port patch panels (PP-01 to PP-16), 7 × 2U cable managers (CM-01 to CM-07), a vent panel and 2 brush panels (marked Remove), with U1 to U8 empty. David may correct this.
- **New kit (from the quote):**
  - 2 × Meraki MX85 (warm spare)
  - 2 × MS150-48LP-4G (stacked, 370W PoE+ each)
  - 4 × Catalyst CW9164I-MR APs
  - 2 × rack mount kits
- **Quote gaps raised with David:**
  - No licences on the quote: the MX pair needs one licence and each MS150 needs its own.
  - MS150 stacking cables aren't included.
  - The MS150s have no support line on the quote.
  - The -4G models have 1G uplinks only.
  - The APs get PoE+ (802.3at): full function, with the USB port disabled.
  - Warm spare needs both MXs to have a WAN connection (a second public IP and a small switch, or a second ISP port).
- **Seeded port examples (from David):** PP-01 port 1 = Switch (grey), PP-02 port 5 = AP (purple), PP-02 port 10 = PoE phone (red).

## Files

| File | What |
|---|---|
| `src/app.py` | Flask app served by Waitress. Serves `static/` and the shared layout API. Works frozen (PyInstaller) or from source. |
| `src/static/index.html` | The whole front end: one file with inline CSS and JS, and no build step or libraries (Google Fonts only). |
| `src/static/catalog.js` | The equipment catalogue (UniFi, Meraki, Cisco and general kit), generated. Never edit it by hand. |
| `scripts/build_catalog.py` | Builds `catalog.js` from `catalog_source.json` (the frozen, fact-checked research) plus `catalog_overrides.json` (hand fixes). `catalog_ids.json` locks every id ever issued. |
| `scripts/catalog_source_10in.json` | Extra researched 10-inch accessories (patch panels, shelves, blanking, cable managers, PDUs, fans), loaded by the build as more research devices. |
| `src/static/rack3d.js` | The 3D view (ES module), loaded with `import()` only when 3D is first chosen. Reads `window.RP3D.snapshot()`. |
| `src/static/vendor/three-0.187.0.min.js` | Three.js r187 (MIT, `vendor/THREE-LICENSE.txt`) plus OrbitControls, bundled into one minified ES module with esbuild. No CDN: works offline and in the exe. |
| `scripts/check_catalog.mjs` | Checks `catalog.js`: ids, port groups, mounts, and that every port draws inside its unit. Run it after every rebuild. |
| `src/run.bat` | Creates `.venv`, installs requirements and runs `src/app.py`. |
| `src/requirements.txt` | flask 3.0.3, waitress 3.0.0 |
| `.github/workflows/build-exe.yml` | Builds `RackPlanner.exe` with PyInstaller 6.11.1 (`--onefile --add-data "static;static"`), smoke-tests it and uploads it. On `v*` tags it attaches the exe to a release. |
| `README.md` | User-facing instructions: running it, firewall, backups, exe notes. |

`data/` (git-ignored) holds `layout.json` and `history/layout-NNNNNN.json`, which keeps the last 200 saves.

## Server API (`src/app.py`)

- **`GET /api/layout`:** returns `{version, data, saved_by, saved_at}`. Add `?since=N` to get a `204` if nothing is newer than version N.
- **`PUT /api/layout`:** body `{version, data, name}`. Returns `409` plus the current document if `version` is stale (optimistic locking). Otherwise it writes atomically, bumps the version and snapshots to history.
- **Config:** env vars `RACK_PORT` (default 8080), `RACK_HOST` (default 0.0.0.0) and `RACK_NO_BROWSER`.
- **Paths:** when frozen, `data/` sits next to the exe and `static/` comes from `sys._MEIPASS`.
- **No auth:** anyone who can reach the URL can edit. David may want a simple passcode later.

## Front end (`src/static/index.html`)

- **Storage:** on load it tries `fetch('api/layout')`. If that returns JSON, it's in shared mode: it debounces PUTs (700 ms), polls every 4 s, shows a "Shared · saved by X at HH:MM" badge, and asks for the user's name. If not, it falls back to `localStorage` (this is how the claude.ai artifact copy works). Local-only keys: `pgi-rack-planner-v3` (state), `-me` (name), `-cur` (current rack), `-all` (side-by-side toggle).
- **Shared state** (what's sent to the server):
  ```js
  {
    racks:   [{id, name, size, std, mm, dep, use, cm}],
    devices: [{id, type, label, rack, u, status, ports, fit, on, x, face}],
    key:     [{id, n, c, poe}],
    leads:   [{id, n, a:{d,p}, b:{d,p}, via}]
  }
  ```
  - `devices[].u` is the bottom U, and `rack`/`u` are `null` when the unit is in the tray.
  - `status` is one of `keep`, `maybe`, `remove`, `new`.
  - `ports` maps a port index to `{t: keyId, note}`.
  - In `key`, `n` is the name, `c` is the `#rrggbb` colour and `poe` is a boolean.
  - Each lead end `{d, p}` is a device id and a port index.
  - `racks[].std` is 19 or 10 (inch), `mm` the cabinet width and `dep` its depth (outside). `use` is the usable
    mounting depth, or 0 to estimate it (`useOf(r)`: depth less 50, 110 or 130 mm by size).
  - `devices[].fit` is how the unit is mounted: `19`, `10` or `'s'` (on a shelf). Unset means the model's first mount.
  - `devices[].on` is the shelf a unit sits on and `x` its distance in mm from the shelf's left edge. Its `rack` and `u`
    are worked out from the shelf (`u` = the U just above the shelf), so the rest of the code treats it like any unit.
  - `devices[].face` is `'r'` for kit on the rear rails (unset = front). Shelf kit takes its shelf's face. A front and a
    rear unit may share a U when `depOf(a) + depOf(b) + GAPZ (25 mm) <= useOf(r)`; unknown depth blocks both faces
    (`fits`, `clash`, `canPlace`, `settle`). Built-in generic kit has typical depths set in the `T` set-up block.
  - `racks[].cm` = `{on, left, right, rear}` (sides: `none|rings|fingers|tray`). Missing = off.
  - `leads[].via` = snap-point ids set by hand (`anchors(r)`: side channels `rackId:L12f`/`R12r`, cable manager
    fingers `devId:m3`, brush panels `devId:b2`). Missing = automatic (`autoVia`). Unknown ids are dropped; if none are
    left the lead routes itself.
  - Units whose `type` this copy doesn't know (a newer catalogue, or `catalog.js` failed to load) are kept in `S.unk`
    and their leads in `S.unkLeads`, and written back untouched by `dataOf()`. Nothing is dropped.
- **`normalize()`** validates and migrates any loaded state. Older single-rack saves with `size` get turned into one rack, `r1`. Use it for every load path.
- **`T`** is the equipment catalogue (type → name, height in U, draw style). It holds the 22 built-in types (keep their ids:
  saved plans use them), then everything from `catalog.js` (merged straight after the `sw10` block, because `cleanGroups`,
  `netLayout` and the mm constants must exist first), then the layout's own equipment (`registerKit`). `BUILTIN` is the
  set of built-in and catalogue ids. Ports exist for the `patch`, `switch`, `mx` and `net` draw styles; catalogue network
  kit is all `net`, laid out by `netLayout` from its port groups.
- **Catalogue entries** add `b` (brand), `cat` (type for the library), `sku`, `fam`, `role` (`switch`, `router`,
  `server`, `ont`, `patch` for the topology), `poe`/`poeN` (PoE watts and ports), `mounts`
  (`[{std:19|10, h, how:'ears'|'kit'|'tp', kit, note}]`), `dep` (depth front to back, mm) and, for desktop kit,
  `shelf:{w,h}` (front size in mm). `deepOf(d)` flags a unit deeper than its rack's usable depth, or shelf kit
  deeper than its shelf (when the shelf model's depth is known).
- **Mounting helpers:** `mountsOf(t)`, `MT(d)` (the mount a unit uses), `H(d)` (U it takes up), `frame(d)` (its face in
  mm), `geoOf(d)` (net port map for that frame, cached per mount: same ports, so leads keep their numbers), `pickMount`
  (the mount that suits a rack), `XO`/`ox` (x offset in the rack, for 10-inch ears and shelf kit), `tooWide`.
- **Shelves:** `isShelf`, `shelfItems`, `shelfSpot` (where kit fits on a shelf), `canPlace` (a shelf moves with its kit),
  `syncShelves` (runs at the top of every `paint()`: kit follows its shelf or goes to the tray) and `settle` (run by
  `normalize`: overlapping units go to the tray, shelf kit is packed left to right). Usable shelf width is 440 mm
  (19-inch) or 222 mm (10-inch). Kit on a shelf stands on the plate (`PLATE` = 2.5 mm) at the bottom of the shelf's own
  U (`d.u = s.u`, drawn from `baseY(d)`) and takes `shelfU(t)` U from there, so it reaches the U above only when it's
  taller than the shelf. The shelf and its kit share U (they ignore each other in `fits`).
- **Rebuilding the catalogue:** `.venv\Scripts\python -I scripts\build_catalog.py`, then `node scripts\check_catalog.mjs`.
  Never rename or remove an id (saved plans use them). Retire a model with `old` in the overrides instead.
- **`portGeo(d, p)`** gives a port's rectangle in **millimetres** (x from the left rail across 450 mm, y up from the bottom of the unit, 44.45 mm per U). The same geometry draws the ports (as percentages) and drives the lead estimates, so they always match. Switch ports: 0 to 47 are copper (odd port numbers on the top row), 48 to 51 are SFP. MX: 0 to 7 copper, 8 and 9 SFP.
- **Routes are 3D** (`endPt` gives x, y, z per port; z = 0 at the front faces, `useOf(r)` at the rear). With cable
  management off, same-face leads use the simple route below, unchanged from 2.2, so old plans keep their lengths.
  With it on, `autoVia` picks snap points and `legs` squares the path off; the length is the sum of the 3D legs.
  `drawLeads` projects the route into the Front or Rear view (`lxpx` mirrors the rear view and puts the side
  channels in the cabinet's side space). The 3D view draws the same points as tubes.
- **Views:** `vmode` = `f|r|s|3` (front, rear, side, 3D), remembered in localStorage with `showCM` and the zoom.
  `rackHTML(r, face)` draws one face with the other face's kit as faded `.behind` blocks; `sideHTML(r)` the depth
  section. 3D: `show3d`/`stop3d`, `snap3d()` builds the snapshot (racks, units with mm boxes and ports, leads with
  3D points, trays). Moving things happens only in 2D.
- **Lead estimate (`leadRoute`):**
  - Up to 4U apart: a direct path, |dy| + |dx|.
  - Further apart: out to the nearer side rail, along it, and back in.
  - Between racks: up and over, assuming 600 mm wide racks side by side.
  - Then add 180 mm (plugs, bend radius, stand-off) and 5%, and round up to the next stock size: 0.15, 0.25, 0.3, 0.5, 1, 1.5, 2, 3, 5, 7.5, 10, 15, 20 m.
  - Example, PP-01 port 1 (U40) to a switch at U41: about 0.27 m, so a 0.3 m lead. To a switch at U24: about 1.2 m, so 1.5 m. To a switch at U8: about 1.95 m, so 2 m.
- **Undo:** a snapshot stack (`snap()` before every change). Ctrl+Z and the Undo button.
- **Rendering:** plain string templates with `esc()` for every user value. Colours are validated by the `HEX` regex before they go into styles.
- **Phone use:** tap a unit to select it, then drag. Unselected units are set to `touch-action: pan-y` so the page still scrolls.

## Known limits and ideas David may ask for

- If two people save at the same moment, the second person gets the first person's version and is asked to redo their change. There's no merge.
- The laptop has to stay on and awake. The folder can move to a server unchanged.
- The exe is unsigned, so SmartScreen will warn and endpoint protection (N-central/AV) may flag the PyInstaller onefile build.
- **Ideas not built yet:**
  - A passcode or read-only mode.
  - Export to PDF/PNG for change records.
  - A rear view.
  - Power budget per PoE device.
  - Importing a cable schedule (CSV) into the port map.
  - Fibre and uplink leads between MX and MS shown on the topology tab.
  - Depth is a warning only: kit that's too deep can still be placed. The built-in generic kit has no depth.
- **Catalogue limits:** sizes come from vendor datasheets as of December 2026. PoE port counts were read from port
  descriptions, so they're approximate. Ports of shelf kit are drawn on the front even when the real ones are on the back.
  The UCG-Industrial's 10-inch width (about 209 mm without handles) is worked out, not published.

## Other copies

The claude.ai artifact "Comms Rack Planner" (https://claude.ai/artifact/3U5YKK6UiA3HBdqnDAjhbm) runs an older `index.html` in local-only mode. It has no `catalog.js`, so catalogue kit isn't available there (plans
using it keep those units hidden but intact). The repo is the source of truth.
