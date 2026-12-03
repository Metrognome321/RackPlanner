# RackPlanner handover

This was built in a claude.ai chat on 3 Dec 2026 and is being handed over to Claude Code on David's PC, which has GitHub access.

## First jobs for Claude Code

1. **Push to GitHub.** The repo `Metrognome321/RackPlanner` exists, is private and is empty. This folder already has a git repo on `main` with one commit.
   ```
   git remote add origin https://github.com/Metrognome321/RackPlanner.git
   git push -u origin main
   ```
2. **Check the exe build.** The push triggers `.github/workflows/build-exe.yml` on `windows-latest`. Confirm it goes green and that the `RackPlanner-exe` artifact contains `RackPlanner.exe`. The workflow has never run, so fix it if it fails (PyInstaller flags and the smoke test are the likely suspects).
3. **Test locally on Windows.** Run `run.bat` (or `python app.py`), open http://localhost:8080, place a unit, refresh, and check the change persists in `data\layout.json`. Then try the exe from the Actions artifact the same way.
4. **Optional release.** `git tag v1.0 && git push --tags` attaches the exe to a GitHub Release.

## What it is

It's a web app for planning the takeover of an existing comms rack at PG International and fitting new Meraki kit. The team uses it in a browser and everyone shares one live layout.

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
| `app.py` | Flask app served by Waitress. Serves `static/` and the shared layout API. Works frozen (PyInstaller) or from source. |
| `static/index.html` | The whole front end: one file with inline CSS and JS, and no build step or libraries (Google Fonts only). |
| `static/rack-photo.jpg` | David's photo of the rack, with EXIF/GPS stripped. |
| `run.bat` | Creates `.venv`, installs requirements and runs `app.py`. |
| `requirements.txt` | flask 3.0.3, waitress 3.0.0 |
| `.github/workflows/build-exe.yml` | Builds `RackPlanner.exe` with PyInstaller 6.11.1 (`--onefile --add-data "static;static"`), smoke-tests it and uploads it. On `v*` tags it attaches the exe to a release. |
| `README.md` | User-facing instructions: running it, firewall, backups, exe notes. |

`data/` (git-ignored) holds `layout.json` and `history/layout-NNNNNN.json`, which keeps the last 200 saves.

## Server API (`app.py`)

- **`GET /api/layout`:** returns `{version, data, saved_by, saved_at}`. Add `?since=N` to get a `204` if nothing is newer than version N.
- **`PUT /api/layout`:** body `{version, data, name}`. Returns `409` plus the current document if `version` is stale (optimistic locking). Otherwise it writes atomically, bumps the version and snapshots to history.
- **Config:** env vars `RACK_PORT` (default 8080), `RACK_HOST` (default 0.0.0.0) and `RACK_NO_BROWSER`.
- **Paths:** when frozen, `data/` sits next to the exe and `static/` comes from `sys._MEIPASS`.
- **No auth:** anyone who can reach the URL can edit. David may want a simple passcode later.

## Front end (`static/index.html`)

- **Storage:** on load it tries `fetch('api/layout')`. If that returns JSON, it's in shared mode: it debounces PUTs (700 ms), polls every 4 s, shows a "Shared · saved by X at HH:MM" badge, and asks for the user's name. If not, it falls back to `localStorage` (this is how the claude.ai artifact copy works). Local-only keys: `pgi-rack-planner-v3` (state), `-me` (name), `-cur` (current rack), `-all` (side-by-side toggle).
- **Shared state** (what's sent to the server):
  ```js
  {
    racks:   [{id, name, size}],
    devices: [{id, type, label, rack, u, status, ports}],
    key:     [{id, n, c, poe}],
    leads:   [{id, a:{d,p}, b:{d,p}}]
  }
  ```
  - `devices[].u` is the bottom U, and `rack`/`u` are `null` when the unit is in the tray.
  - `status` is one of `keep`, `maybe`, `remove`, `new`.
  - `ports` maps a port index to `{t: keyId, note}`.
  - In `key`, `n` is the name, `c` is the `#rrggbb` colour and `poe` is a boolean.
  - Each lead end `{d, p}` is a device id and a port index.
- **`normalize()`** validates and migrates any loaded state. Older single-rack saves with `size` get turned into one rack, `r1`. Use it for every load path.
- **`T`** is the equipment catalogue (type → name, height in U, draw style). Add new kit types there. Ports exist for the `patch`, `switch` and `mx` draw styles.
- **`portGeo(d, p)`** gives a port's rectangle in **millimetres** (x from the left rail across 450 mm, y up from the bottom of the unit, 44.45 mm per U). The same geometry draws the ports (as percentages) and drives the lead estimates, so they always match. Switch ports: 0 to 47 are copper (odd port numbers on the top row), 48 to 51 are SFP. MX: 0 to 7 copper, 8 and 9 SFP.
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
  - Rack depth.

## Other copies

The claude.ai artifact "Comms Rack Planner" (https://claude.ai/artifact/3U5YKK6UiA3HBdqnDAjhbm) runs the same `index.html` in local-only mode. From now on the repo is the source of truth.
