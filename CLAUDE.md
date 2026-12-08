# RackPlanner

A shared web app for planning a comms rack at PG International and fitting new Meraki kit. The team works in one live layout from their browsers. `docs/HANDOVER.md` has the full background: what the app does, the quote gaps, the data model, the lead-length maths and ideas not built yet. Read it before changing anything.

- **Repo:** `Metrognome321/RackPlanner` (private), branch `main`. Commit and push every change.
- **Pushing:** the remote is SSH (`git@github.com:Metrognome321/RackPlanner.git`), using `~/.ssh/id_ed25519_github` via the `github.com` entry in `~/.ssh/config`. The gh token has no `workflow` scope, so pushes over HTTPS that touch `.github/workflows/` get rejected.
- **Source of truth:** this repo. The claude.ai artifact "Comms Rack Planner" is an older local-only copy.

## Running it

- **From source:** run `src\run.bat`, or `.venv\Scripts\python src\app.py`, then open http://localhost:8080. The venv has Python 3.13 with flask, waitress and pyinstaller 6.11.1.
- **In Claude Code:** the `rackplanner` entry in `C:\claude\.claude\launch.json` runs it on 127.0.0.1:8080 without opening a browser.
- **Env vars:** `RACK_PORT`, `RACK_HOST` and `RACK_NO_BROWSER`.
- **Data:** `data\layout.json` plus `data\history\` (the last 200 saves). It's git-ignored. Test edits made from this PC land there, so delete `data\` to get back to the seed layout.

## Building the exe

- **Locally:** `.venv\Scripts\pyinstaller --onefile --name RackPlanner --add-data "src/static;static" src/app.py` puts the exe in `dist\` (git-ignored). Keep `--specpath` on D:, because PyInstaller fails if the spec and the source are on different drives.
- **CI:** `.github/workflows/build-exe.yml` builds on every push to `main` and uploads the `RackPlanner-exe` artifact. A `v*` tag also attaches the exe to a GitHub Release.
- **Onefile runs as two processes,** a bootloader and a server child. Killing the bootloader's PID leaves the server running, so stop it by name (`Stop-Process -Name RackPlanner`).

## Verified (2026-12-03)

- **From source:** the page loads, a port edit and placing a unit from the tray both save to `layout.json` and survive a reload, and history snapshots are written.
- **API:** a stale version gets a 409, a newer `since` gets a 204, a bad body gets a 400, and path traversal gets a 404.
- **Local exe:** it serves the bundled page and writes `data\` next to the exe.
- **CI:** the first run (47108667880) went green in about 1 minute, including the smoke test. The artifact's exe started in 1 s, placed a unit, saved to `data\` next to the exe and survived a reload.
- **CI warning:** checkout@v4, setup-python@v5 and upload-artifact@v4 target Node 20, which is deprecated. They still run, forced onto Node 24.

## Features added after the handover

- **Patch leads look like real cables.** `drawLeads()` redraws each rack's `svg.leads` in pixels after `renderRack()`, and again on resize via a ResizeObserver. Each lead gets a shadow, a dark edge, a coloured jacket, a sheen, and an RJ45 plug and boot at each end. The route and length maths in `leadRoute()` are unchanged.
- **Own equipment.** The shared state has `kit: [{id: 'c…', name, look, h}]`. `normalize()` calls `registerKit()`, which adds these into the catalogue `T` (built-in types are listed in `BUILTIN`). `LOOKS` maps each look to a draw style, and fixes the height for the styles that have ports. The `net` look ("Network device (set the ports)", added in v1.3) has `groups: [{id: 'g…', n, c, t: 'rj'|'sfp'}]` instead: `netLayout()` turns them into a port map in mm (right-aligned, as few rows as fit, up to 2 per U), stored on `T[id].map`, which `portGeo()`, `portName()` and `face()` read. `saveKit()` edits kit in place and remaps leads by group id and index; it asks before dropping leads on removed ports. `role(d)` says router/switch for topology: a `net` device with a group named WAN or Internet is a router. HA lines only join routers of the same type.
- **Build type and photo.** The shared state has `build: 'takeover' | 'new'` and `photo: <id> | null`. In shared mode the photo goes to `PUT/GET/DELETE /api/photo`, stored as `data/photo.jpg`, and the server accepts JPEG only. In local mode it's a data URL in `localStorage` (`pgi-rack-planner-photo`). The built-in `rack-photo.jpg` was removed on 2026-12-03 and stripped from git history, with main and v1.0 force-pushed.
- **Topology is generated.** `suggestTopo()` builds boxes and lines from installed kit only: in a rack, and not marked Remove. The order is Internet, ISP, routers (`mx` draw style), switches, then patch panels and servers, then endpoint groups from the port map. `S.topo` holds the manual tweaks: `pos`, `names`, `lab` (line labels, keyed `a|b`), `hide`, `add`, `del` and `extra` (your own boxes). `effTopo()` applies them on top of the suggestion, so the diagram still follows the rack. The kit table and suggestions (`renderKit()`) come from installed kit too. `S.notes` is free text for the team.

- **Printing (v1.4).** `buildPrint(o)` fills `#print` (a direct child of `body`) with sections. `body.printing` shows it off-screen at 700 px wide so `drawLeads(root)` can measure it, and `@media print` then hides everything else. The print button goes through `#prt` (a `<dialog>`, with choices kept in localStorage `pgi-rack-planner-print`); a plain Ctrl+P goes through `beforeprint`, and `afterprint` clears it. `schedule()` orders lead ends with the patch panel end first, otherwise the higher unit. `portShort()` gives `PP-01/1`, `MS150-1/SFP2` and `Kerio-1/WAN1`. Leads have a stable number `n` (shown as `L001`): `normalize()` numbers any lead without one, and `createLead()` uses the highest number plus one. To check print output without a printer: `msedge --headless --print-to-pdf=out.pdf http://localhost:8080/` (that goes through the Ctrl+P path), then render the pages with WinRT `Windows.Data.Pdf` from PowerShell, because poppler isn't installed. Don't navigate the browser pane to a PDF: it pops up a save dialog for the user.
- **Visual style (v2).** A NOC workspace: dark only (`--bg #06090d`, cyan `--acc #3ad1ff`), IBM Plex Sans for text and Plex Mono for uppercase labels and figures. One screen high from 1000 px wide: toolbar, then library pane / rack canvas / inspector tabs (Unit, Ports, Leads, Rack), then the status bar of figures. 1000-1320 px narrows the panes; below 1000 px it stacks with the rack first. The lighting (canvas glow, rack halo, light strip, LED blink, port activity, selection pulse) comes from a lit data-centre aisle; anything new must come from the same idea, and every animation must stop under `prefers-reduced-motion`. Icons are CSS mask SVGs (`--i-*`), never emoji. One `.pri` button per area (Plan a lead, Add, Done), never Undo. Keep helper text to one short line (the README explains the rest), figures go in the status bar, not KPI tiles. Print styles reset the mono/uppercase look inside `#print`, so printouts stay plain.

- **UniFi faces and port settings (v2.4).** `src/static/faces.js` (generated by `scripts/build_faces.py`, checked by `scripts/check_faces.mjs`) draws about 110 UniFi models as their real front panels in 2D (SVG) and 3D (canvas texture). Port `i` in a face is the catalogue port index, so leads never move. Ports also hold settings (`name`, `vlan`, `tagged`, `poe`, `speed`), and hovering a port shows `#pcard` in 2D and 3D (`RP3D.hover`). HANDOVER.md has the details.

- **Custom rack ears (v2.4.1).** Kit on a rack kit, bracket or custom ears (`d.fit 'c'`) is drawn by `bodyOf(d)` on a black plate with ears. Dropping desktop kit into a U asks whether to use a shelf (`#ask`).

- **True scale (v2.5).** The front, rear and side views are drawn to scale: a rack's width is `--u` x its width in U (`--ri`), so zoom only changes `--u`. Names go where they fit (`faceLab`, `labNeed`, `LPX`), and 3D names are small and kept off face details. `VERSION` in `src/app.py` (bump it per release) is shown in the status bar; the server refuses to start if another copy already answers on its port. HANDOVER.md has the details.

- **Patch panel and PDU faces (v2.5.1).** Patch panels and PDUs without a researched face get one from `makeFace()` → `RACK_FACE.make()` (renderer in `scripts/build_faces.py`; rebuild faces.js after editing it): keystone jacks with label strips (coloured by what the port feeds) and numbers, or the PDU's real sockets, switch and surge light. 2D, 3D and print share it. HANDOVER.md has the details.

- **Brush panel lead ends and 3D bends (v2.5.2).** A brush panel has 24 entry points (`BRUSHN`), so a lead can come in from outside the rack anywhere along it; such leads are "Cable runs" (in-rack length only, not in To order). 3D leads use `leadCurve()` (rounded corners) and `hangCurve()` (direct leads). HANDOVER.md has the details.

- **Placement, both sides and routing (v2.6).** Front and rear rails no longer block each other (a Clash warning instead), kit can face into the rack (`d.inw`, `lookOf`), positions go by rack hole (`d.u` in thirds), desktop kit can stand on the rack floor (`d.on = 'F:<rack>'`), and build type `existing` documents a rack. Leads between zones go through the nearest brush panel or cable tidy plate (`hook` draw style), or one picked by hand; patch panels take leads on their rear jacks (port `1000 + i`). Own devices get USB/console port types and front/rear placement, and the MX85 built-in has its real ports (0-9 unchanged). `?dbg` in the URL exposes `window.RPdbg` for the automated checks. HANDOVER.md has the details.

- **2D plugs, strip labels, UPS sockets (v2.6.1).** Flat views draw plugs end-on over their ports (as 3D seen head-on). A patch port's label is written on its label strip, rear jacks show their numbers, and UPS back panels show their sockets (UK model SRT6KRMXLI added). HANDOVER.md has the details.

- **Flat patch panels and 3D re-center (v2.6.2).** Patch panels are planned and drawn as flat keystone panels: `tdep(t)` caps a patch panel's depth at `PANEL_DEP` (40 mm), and every depth read (`depOf`, `deepOf`, side view, 3D snapshot) goes through it, so a panel turned to face into the rack barely sticks out past its rails. The 3D camera bar's Re-center button calls `RP3D.recenter()`, which re-frames the racks along the current camera direction.
- **3D relief (v2.6.3).** rack3d.js `reliefOf(u,w,h)` turns a unit's face into holes (RJ45 with latch notch, empty SFP/QSFP cages, USB, slots, pin buttons), proud parts (screen glass, LED lenses, buttons) and rack ears (from the face's `ear`, placed outside the 450 mm unit box, over the rails; not for shelf or bracket kit). The face plane gets an `alphaMap` (`paintAlpha`) with the holes punched out, the body's front face is hidden where there are holes, and each hole gets a BackSide cavity box (`cavMat`: plastic/cage walls, gold `paintPins` contacts on the back wall). Cavities, lenses, glass, knobs and ear slots are batched per rack into InstancedMeshes via `boxes()`. Finish colours come from `FIN[face.finish]`.

## Gotchas

- **Rolling back:** the README says to copy a history file over `layout.json`, but that lowers the version number. Open browsers poll with `?since=<their version>`, so they get a 204 and keep showing the newer layout until they reload. Their next save also gets a 409, and then they load the rolled-back copy. Tell people to refresh after a rollback.
