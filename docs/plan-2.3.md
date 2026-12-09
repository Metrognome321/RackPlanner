# Version 2.3 plan: 3D view, rear mounting and cable management

Researched 7 December 2026. Built in version 2.3.

**Richard's decisions (7 December 2026):** use Three.js for 3D; build it all in one release (2.3) rather than
splitting it; move kit and cables in the flat views and use 3D for looking; racks have cable management **off**
by default. Where this plan says otherwise (phasing into 2.3/2.4/2.5, "on by default"), those decisions win.

RECOMMENDATION FOR VERSION 2.3: 3D VIEW, SEE-THROUGH MODE, BACK-OF-RACK KIT AND CABLE MANAGEMENT

1. Recommended approach
- Keep today's flat front view as the main place where you build the rack. Add a Rear view and a Side view next to it, plus a 3D view you can turn on when you want it. All four use the same measurements, so they always agree on cable lengths and depth warnings.
- The 3D view uses a small, free 3D drawing toolkit called Three.js. Its files are kept inside the app, so it works with no internet and in the Windows exe. You can spin, zoom and look round the rack. An "X-ray" switch makes the cabinet walls and doors see-through, so you can see the kit inside and anything mounted at the back.
- Each item can be fitted to the front or the back of the rack, for example an ONT behind a switch. A front item and a back item can share the same U (rack slot) if their depths fit in the cabinet. If they don't fit, the app warns you.
- Cables only snap to fixed points on the cable management: cable managers, side trays or rings, and a rear lacing bar (a bar at the back that cables are tied to). New leads route themselves neatly. Drag a lead and it jumps to the nearest point, and the length updates as you go. There is also a "Tidy all" button and "Reset to auto".
- Each rack has its own "Cabinet cable management" setting: on or off, side trays or rings on each side, and a rear bar. A separate "Show cable management" switch hides all of it for a clean view or printout, without changing any routes.

2. What it will look like
- Above each rack: a switch with **Front | Rear | Side | 3D**.
- **Front and Rear (2D):** what you have today. The rear view is drawn as you'd see it standing behind the rack. Kit on the other side shows as a faded, striped block marked "behind". You drag kit onto either view.
- **Side:** a cut-through drawing showing how deep each item is against the depth available. Clashes show in red. This is the quickest way to check "will the ONT fit behind the switch?"
- **3D:** drag to spin, scroll to zoom, plus Front, Rear, Left, Right and Angled buttons. Click an item and it's selected in the normal view too. Cables show as round, coloured leads.
- **X-ray** (3D only) and **Show cable management** are on/off switches beside the view switch.

3. Phasing
- **2.3, about 2 weeks:** front/back mounting with the depth check, Rear and Side views, the 3D view (look only) with X-ray, and the cabinet cable management settings with side trays and rings drawn in.
- **2.4, about 2 weeks:** cables that snap into place. This covers automatic neat routing through managers and trays, dragging to re-route, Tidy all, a route choice in the leads table, and "how full is this tray" warnings. Cables also follow the same routes in 3D.
- **2.5, optional, about 1 week:** moving kit and cables directly in the 3D view, and a 3D picture in the print pack.

4. Trade-offs and limits
- The 3D add-on is about 0.9 MB. That makes no real difference on the office network or to the exe size.
- 3D needs a graphics feature called WebGL. It can be missing over Remote Desktop or on very old PCs. If it is, the app says "3D not available" and everything else works as normal.
- Normal office laptops will handle it fine. It only redraws while you move the view, so the fan stays quiet.
- Printing stays 2D (front, rear and side drawings). 3D only gets a still picture later, in 2.5.
- Moving things in 3D is less precise than in 2D, so in 2.3 and 2.4 you do all the moving in the flat views.
- We won't model cable bend stiffness, the exact weight of cable bundles, airflow, or power and heat in 3D. Cables are tidy lines through the snap points, not a physics simulation.

5. Decisions for you
1. **Use the Three.js add-on (about 0.9 MB) for 3D?** Recommended: yes. The no-add-on option can't do a proper see-through mode or round cables.
2. **Where do you move cables and kit?** Recommended: in the 2D views for now, with 3D for viewing and checking. 3D dragging comes in 2.5.
3. **Default cable management for racks:** recommended on, with rings in 600 mm wide cabinets and finger trays in 800 mm ones. Existing plans keep their current cable routes until you press Tidy all.
4. **Items with no depth listed:** recommended treating them as full depth, so nothing can share their U at the back. You can override this per item.

TECH NOTES

Files: C:\Projects\Rackplanner\src\static\index.html, C:\Projects\Rackplanner\src\app.py, C:\Projects\Rackplanner\docs\HANDOVER.md

Why the researchers disagreed and how it's settled: rack-ux proposed CSS 3D transforms to avoid a library. Rejected. Per MDN, opacity<1, overflow other than visible, filter and clip-path flatten preserve-3d, and index.html already uses overflow:hidden on .face (line 88) and .lab. So x-ray and true depth sorting would break, cables could only be flat, and printing is unreliable. Use Three.js. Keep rack-ux's data model and 2D Rear/Side views, and cable-routing's anchor model.

Library and offline loading
- Vendor Three.js r187 (MIT) in src/static/vendor/: three.module.min.js, three.core.min.js, addons/controls/OrbitControls.js (about 855 KB, about 195 KB gzipped). Pin the version and upgrade only on purpose (see the Migration Guide).
- Add an import map in index.html: {"imports":{"three":"./vendor/three.module.min.js","three/addons/":"./vendor/addons/"}}.
- Put the scene in src/static/rack3d.js, loaded with dynamic import('./rack3d.js') only when 3D is first chosen. Wrap it in try/catch and fall back to the 2D view.
- app.py: add `import mimetypes; mimetypes.add_type('text/javascript', '.js')` before the Flask app is created. On Windows the registry can map .js to text/plain, and browsers refuse ES modules served that way. Static serving is at lines 253/260.
- Check the PyInstaller spec picks up the vendor/ subfolder. Add the MIT licence note to HANDOVER.md.
- The main script is one block-scoped classic script (line 802). Expose a read-only bridge, e.g. window.RP3D = {state:()=>S, T, portGeo, useOf, mountsOf, leadPath, select(id), onChange(fn)}, and call the onChange listeners from paint() (line 1618).

Data model (normalize() at line 1002 strips unknown fields, so update both the rack loader and the lead loader, and bump the plan schema version)
- devices[].face: 'f'|'r'. Missing means 'f'. Shelf contents inherit the shelf's face.
- canPlace (line 1117) and settle (line 1146): a front and a rear unit may share a U if depF + depR + 25 mm <= useOf(r). Unknown depth counts as full depth. Add a per-model fullDepth flag (true blocks both faces). 0U items (vertical PDU) sit in the side channels.
- Catalogue: mark rear-capable kit (ONT, PDU, small router). Add a rear shelf and a 0U vertical PDU.
- racks[].cm = {on:bool, left:'none'|'rings'|'fingers'|'tray', right:same, rear:bool, top:bool}. Default to on, with fingers when r.mm >= 800, otherwise rings. Existing plans load with cm.on true, but leads keep the legacy route until re-tidied (see below).
- leads[].via: optional array of anchor-id strings, at most 16, sanitised. Missing means auto-routed. Present means pinned.
- View-only flags, not saved per rack: showCM (like showLeads, line 1087), x-ray, and current view mode per rack.

Anchors (computed, never saved; position in mm: x across the 450 frame minus 225, y = (u-1)*44.45 + offset, z = 0 at front rail and -useOf(r) at rear rail)
- draw:'mgr' units (cablemgr, cablemgr2, mgr10): finger anchors about every 40 mm, id "<devId>:f<i>".
- draw:'brush' units: pass-through anchors, id "<devId>:b<i>". These are the front-to-rear crossings.
- Side channels, when cm.left/right is not 'none': one per U, id "<rackId>:L:<u>" / "<rackId>:R:<u>". Width is (r.mm-483)/2; rackDims is at line 1399.
- Rear lacing bar (cm.rear): one per U, id "<rackId>:B:<u>", at the rear z.
- Top tray (cm.top): reuse the existing up-and-over estimate between racks.

Routing (replaces the side branch of leadRoute, line 1411; drawLeads is at line 1445)
- Keep "Direct" for ports within 4U.
- Otherwise run Dijkstra (standard shortest-path search) over ports plus anchors. Edges: port to manager fingers within about 4U, finger to finger, end finger to side anchor at the same U, side anchor to the side anchors above and below, side anchor to rear bar, and brush anchor to rear. Cost is Manhattan distance in mm, plus a penalty for crossing a device face outside a manager. Under 500 nodes, so no library is needed.
- If cm.on is false or there are no anchors, use today's route exactly. Existing plans must not change lengths until the user presses Tidy all. Store a per-plan flag, or treat legacy leads as pinned-to-legacy.
- Length = sum of segments, then the existing (run+ALLOW)*1.05, rounded up to SIZES. The Route column reads e.g. "CM-03 -> left tray".
- If a pinned anchor is missing, skip it, auto-route that segment and flag "route changed".
- The same leadPath(l) returns a 3D polyline used by 2D drawing, length and 3D. One source of truth.
- Bundling: leads sharing consecutive anchors are offset across the channel, sorted by destination. Fill = about 6 mm per Cat6 lead against the channel area, amber badge above 50%.

Rendering (rack3d.js)
- Scene is 1 unit = 1 mm. Cabinet panels use MeshStandardMaterial. X-ray sets panels to transparent with opacity about 0.12 and depthWrite false, plus EdgesGeometry lines. Units are boxes from frame(d)/dep. Front and rear faces are CanvasTextures drawn from portGeo. Rear-face units are placed at z = -useOf(r) + dep.
- Leads: TubeGeometry (3 mm radius) along a CatmullRomCurve3 through leadPath points with short corner fillets. Merge by colour if more than about 150 leads.
- Cable-management objects are in their own Group, so the show/hide switch just sets visible.
- OrbitControls with damping and preset camera buttons. Render on demand only, on controls 'change' or onChange.
- Clicking: a Raycaster selects the unit and calls RP3D.select so 2D stays in sync. 3D drag (2.5): drag on a camera-facing plane, snap y to whole U, face by z, and snap cable handles to anchors within 0.4U.
- Print (2.5): renderer with preserveDrawingBuffer, then toDataURL() into an <img> in #print (buildPrint about line 2159, preparePrint line 2191).

2D interaction (2.3/2.4)
- Front | Rear | Side switch per rack. Rear is mirrored left to right with the same U numbers. Opposite-face kit is drawn faded and hatched as "behind". Shelf kit ports on the rear move to the Rear view, which fixes a known limit.
- Side view: rectangles in mm from the front and rear rails against useOf(r), clashes in red.
- Selecting a lead shows its anchors as handles, "+" grips on segments, and faint rings on free anchors. Drag shows a ghost cable that snaps within 0.4U, with a live length readout. Releasing away from any anchor leaves the route unchanged. The first manual edit writes via.
- Lead table: Auto/Manual, Reset to auto, a Route dropdown (Auto / Left tray / Right tray / Via CM-xx) for keyboard users, and Tidy all. Every change goes through snap() so undo works.
- Leads to rear kit are dashed in the Front view.

Risks
- WebGL missing (RDP, VMs, old drivers): detect it with a canvas.getContext('webgl2') check and show "3D not available".
- Windows .js MIME type: the app.py fix above is required.
- Three.js API churn: pin r187 and keep rack3d.js small and isolated.
- Plan compatibility: new fields are optional, the schema version is bumped, and old plans must load and print unchanged.
- The depth-clearance figure (25 mm) is an estimate, not a published standard. Make it a constant.
- Performance: about 60 units and 200 tubes is about 150k triangles, fine on integrated graphics. Avoid continuous render loops.
- Maintenance burden for a non-coder owner. Document the vendoring and upgrade steps in HANDOVER.md.
