# Comms Rack Planner

A small web server that hosts the rack planner for the team. Everyone sees and edits
the same layout, and other people's changes show up on your screen within a few seconds.

**No Python needed:** download `RackPlanner.exe` from the
[latest release](https://github.com/Metrognome321/RackPlanner/releases/latest) and run it.
Python is only for working on the code.

![The rack view: the equipment library on the left, a 42U rack drawn to scale in the middle with patch leads routed through the cable managers, and the selected switch on the right](docs/screenshots/rack.png)

| 3D view with X-ray, to see inside and behind | Cable management: leads routed through managers and the side duct |
|---|---|
| ![3D view of the rack with X-ray on](docs/screenshots/3d-xray.png) | ![Close-up of leads routed through cable managers](docs/screenshots/cable-management.png) |

| Rear view: kit on the rear rails, front kit faded | Side view: how deep each unit is |
|---|---|
| ![Rear view with a rear shelf, an ONT and a rear PDU](docs/screenshots/rear.png) | ![Side view showing unit depths front and rear](docs/screenshots/side.png) |

| Topology, suggested from the installed kit | Printed patch lead schedule |
|---|---|
| ![Topology tab](docs/screenshots/topology.png) | ![Patch lead schedule printout](docs/screenshots/print-schedule.png) |

| Printed cable labels, one for each end | Your own device with its own ports |
|---|---|
| ![Cable labels printout](docs/screenshots/print-labels.png) | ![Adding a network device with 2 WAN and 4 LAN ports](docs/screenshots/own-device.png) |

| UniFi kit drawn like the real units | Hover over a port for its details and settings |
|---|---|
| ![UniFi switches, a UDM Pro, an aggregation switch, a UNVR and a UPS drawn as they really look](docs/screenshots/unifi-faces.png) | ![The port card for a switch port: its lead, the AP it feeds through the patch panel, its VLANs and a PoE warning](docs/screenshots/port-card.png) |

| A 10" rack: keystone patch panel and a 3-way UK PDU, to scale |
|---|
| ![A 10-inch rack with a 12-port keystone patch panel, a UniFi Cloud Gateway and a switched 3-way UK PDU](docs/screenshots/ten-inch.png) |

| Front: a switch a hole lower, a tidy plate, the MX85's real ports, an ONT on the floor | Rear: a patch panel's numbered rear jacks with a lead, and UPS sockets (UK and IEC) |
|---|---|
| ![Front view with a patch panel on the rear rails facing in, a switch one hole down, a cable tidy plate, an MX85, an own device with USB and console ports and an ONT on the rack floor](docs/screenshots/both-sides.png) | ![Rear view showing a patch panel's numbered rear jacks with a lead plugged in, a UPS with UK sockets and an APC SRT 6 kVA with IEC C13 and C19 sockets](docs/screenshots/back-panels.png) |

## Run it

1. Download `RackPlanner.exe` from the
   [latest release](https://github.com/Metrognome321/RackPlanner/releases/latest) and put it in
   its own folder. Nothing else needs installing.
2. Double-click it. It opens the planner in your browser and prints the address your team
   should use. Leave the window open; close it to stop the planner.
3. Your team opens `http://<laptop-name>:8080`, for example `http://PGI-LT-0123:8080`.
   You can also use the laptop's IP address.
4. Set your name under the **Rack** tab, in "Save or share the layout", so the team can see who changed what.

The shared layout is kept in a `data` folder next to the exe. To update, swap in the new exe
and keep the `data` folder.

The exe isn't code-signed, so SmartScreen may warn the first time ("More info" > "Run anyway").
Endpoint protection sometimes flags PyInstaller builds too. If it does, allow it.

## Let the team reach it

Windows Firewall blocks inbound connections by default. In an **admin** PowerShell:

```powershell
New-NetFirewallRule -DisplayName "Rack Planner 8080" -Direction Inbound -Protocol TCP -LocalPort 8080 -Action Allow -Profile Domain
```

If the laptop's firewall is managed by Intune or GPO, local rules may be ignored.
In that case, add the rule through policy.

To use another port, make a `start.bat` next to the exe with these two lines, start the
planner from that instead, and open that port in the firewall:

```bat
set RACK_PORT=8090
RackPlanner.exe
```

## Finding your way round

- **Left:** the equipment library (pick a brand and a type, or search; drag kit into the rack or click to put it in
  the tray) and the tray of kit waiting to go in. Drag the library's right-hand edge to make it wider or narrower
  (double-click the edge to reset it).
- **Middle:** the rack, drawn to scale: every unit has its real shape and takes its real share of the rack's
  width. Click a unit to select it, drag it to move it. The zoom buttons above it make it bigger or smaller:
  **Fit** sizes it to fill the space, **Actual** goes back to 100%. Tall racks are tall on screen too, so zoom in
  or scroll to see the detail. Your choice is remembered in this browser.
- **Right:** four tabs. **Unit** for the selected unit, **Ports** for the patch map, **Leads**
  for the lead schedule and shopping list, **Rack** for rack size, build type, photo and saving.
- **Bottom:** the rack figures (space used, power, PoE budget), and the version of RackPlanner on the right.

## The equipment library

The library holds about 440 models: UniFi, Meraki and Cisco switches, gateways, firewalls, routers, NVRs, NAS
and UPS units, plus general kit such as patch panels, brush panels, shelves, PDUs, fibre ONTs and mini PCs.

- Pick a **brand** (General, UniFi, Meraki, Cisco, or Your equipment), then a **type** (switches, routers and
  firewalls, and so on). Or search by name or part number, e.g. "lite 16" or "MS130". With a brand picked you
  also see the general rack accessories that go with any brand: patch panels, brush panels and cable managers,
  shelves, blanking panels and PDUs.
- The list is folded into groups: click a type to open it, and big types open into product families
  (e.g. "Catalyst 1300" or "Meraki MS130"). Groups stay as you leave them; a search opens every group with a match.
- The badges show how each model can go in: **19"**, **10"**, and/or **Shelf** (desktop kit that sits on a shelf).
- The **Any size / 10" rack / 19" rack** buttons narrow the list to kit that fits. "10" rack" means it has a
  10-inch mount or is narrow enough (222 mm or less) to sit on a 10-inch shelf.
- Hover over a model to see its part number and notes, such as "rack kit sold separately" or an end-of-sale date.
- Sizes and ports come from the makers' datasheets (December 2026). Check the important ones before you order.
- **Added in 2.6:** Meraki MX84, D-Link DGS-3100-24, Cisco SF300-24P, Cisco Catalyst 2960-S (24 and 48 port, with
  the USB, mini-USB console, RJ45 console and management ports, and the rear stack ports), the APC Smart-UPS SRT
  6000 VA in its UK version (SRT6KRMXLI, 230 V with IEC C13 and C19 sockets) and the US one (SRT6KRMXLT), both
  with the network card on the back and one APCRBC140 battery inside, and the SRT192RMBP
  battery pack, and cable tidy plates from StarTech, Rittal, Lowell, Penn Elcom, FS, ATEN, Delock and Cable
  Matters. The built-in Meraki MX85 now has all its real ports: USB, management, two SFP and two RJ45 WAN ports
  (WAN 4 gives PoE+), as well as the eight LAN and two LAN SFP ports it had. Port order follows the real units;
  the exact positions are estimated from the datasheets, so lead lengths are close rather than exact.
- Ubiquiti makes no 10-inch rack kit. The 10-inch brush panels, PDUs (3 and 4 UK sockets) and shelves are
  general UK makes. Small UniFi switches that fit a 10-inch rack (on a shelf or third-party ears) include the
  USW-Lite-8-PoE, USW-Lite-16-PoE, the USW-Ultra range and the Flex 2.5G 8.

## How kit looks

UniFi kit is drawn to look like the real unit, in the front, rear and 3D views: the right finish (silver, white or
black), the ports where they really sit and in the real numbering order, SFP cages, touchscreens, LED strips, drive
bays and UPS panels. About 110 UniFi models have their own drawing, and so do the Cisco Catalyst 2960-S (24 and
48 port), SF300-24P and SG350-28P, Meraki MX84, D-Link DGS-3100-24, APC Smart-UPS SRT 6 kVA and HPE MSL2024 tape
library; everything else keeps the plain drawing.

- The drawings come from Ubiquiti's published sizes and descriptions, not CAD files, so they're close but not exact.
- The ports you click, the ends of the leads and the 3D view all use the same positions.
- Each unit's name goes in the first blank area it fits, beside or above the ports, so it doesn't cover them. As
  you zoom it moves to wherever it fits. If there's little room, the New/Remove tag is dropped (the coloured
  border still shows it). In 3D the names are small and kept off the ports, screens and lights.
- In 3D the kit is modelled, not just painted: RJ45 jacks and SFP cages are real openings you can see into (with
  the contacts at the back), screens sit under glass, buttons and lights stand proud, and rack-mount kit has its
  ears over the rails in its own finish, with the mounting slots.

Patch panels and PDUs of any brand are drawn the same way, to scale, in the front, rear, 3D and printed views:

- **Patch panels** have black keystone jacks, each with a label strip above and its number below. A port's strip
  takes the colour of what it feeds, so you can see the map at a glance. 19" panels group their jacks in sixes.
  To write on a strip, click the port and type in **Port label**: the label shows on the strip (shortened if it's
  long) in the flat views, 3D and print. The back of a panel, in the Rear view, has the same numbers under its
  rear jacks.
- **UPS units** show their sockets on the back panel in the Rear view: the UK SRT 6 kVA has IEC C13 and C19
  sockets, and the built-in "UPS 2U" has UK sockets.
- **PDUs** show their real sockets: UK sockets, IEC (C13) sockets, or DC jacks on a low-voltage strip, as many as
  the model has. Switched models have a red rocker switch, and surge-protected ones a small light. The Excel
  19" C13 strips come in 6-way and 14-way versions (both with an IEC inlet).

## How a unit is mounted

Some kit can go in more than one way. Select it and pick under **Mounted** in the **Unit** tab:

- **19" rack**, with its own ears, with the maker's rack kit (named, and listed under "Kit going in" so it gets
  ordered), or with a third-party kit.
- **10" rack**, for example a UniFi Cloud Gateway Industrial with its handles pulled out (about 209 mm wide,
  worked out rather than published, so measure first).
- **Rack ears (custom mount)**, for desktop kit: it goes straight into the rack on a black plate with ears, taking
  as many U as its height needs.
- **On a shelf.**

**Rack holes.** A rack has three holes to each U. Kit snaps to whole U when you drag it, but **Up a hole** and
**Down a hole** in the Unit tab (or Shift and the arrow keys) move it one hole at a time, for example to leave a
one-hole gap between two switches. The Unit tab then says "U6 +1 hole".

When you drop kit in a rack it takes the mount that suits the rack. Desktop kit (or kit that only fits that rack on a
third-party bracket) asks first: **Put it on a shelf** adds a 1U shelf where you dropped it (or uses a shelf with
room), and **No, use rack ears** fits it on custom rack ears.

Kit on a rack kit, a bracket or rack ears is drawn at its real size on a black plate with ears either side, so a
UniFi Cloud Gateway Industrial in a 10-inch rack fills most of the width, as it does in real life. If you change a rack between 19-inch and
10-inch, each unit swaps to the mount that suits it; anything that can't goes to the tray.

## Shelves

Put a shelf in the rack, then drag desktop kit (an ONT, a mini PC, a small switch) onto it. It stands on the shelf's
plate, side by side along the shelf, at its real size. Kit up to about 40 mm tall (most mini PCs and ONTs)
fits inside a 1U shelf's own U, and a 2U shelf holds kit up to about 85 mm. Taller kit also needs the U above the
shelf; if something's in the way there, the message says what.

- Kit on a shelf has ports, so you can plan patch leads to it, and it shows in the Topology tab.
- Move the shelf and its kit moves with it. Delete it, or move it to the tray, and its kit goes to the tray.
- Ports are drawn on the front, even when the real ones are on the back.

**On the rack floor.** Drag desktop kit (an ONT, for example) onto the thin **Floor** strip under U1. It stands on
the cabinet floor, facing the door of the view you dropped it in (change it under **Faces** in the Unit tab), and
takes U1 upward on that side. **Take off the floor** in the Unit tab puts it back in the tray.

## Build type, photo and your own equipment

- **Replace with another model…** on the Unit tab swaps a unit for any model in the library, e.g. your own
  equipment for the catalogue model once it's been added. The unit keeps its label, status, place, leads, port
  settings and power plugs: network ports map to network ports and SFP to SFP, in order. If the new model has fewer
  ports it asks before removing the leads that don't fit; if it doesn't fit where the old one was, it goes to the
  tray. Undo puts the old one back.
- **New plan** and **Add rack** ask for the rack's name, height, 19-inch or 10-inch, cabinet width and depth first.
  You can change them later under the **Rack** tab.

## AI assistant (Claude or ChatGPT)

Optional, and only on the shared server. Add an API key once under **Rack → AI assistant → AI settings**: pick
Claude (key from console.anthropic.com) or ChatGPT (key from platform.openai.com), paste the key and press Save.
The key is kept on the RackPlanner server in `data\ai.json`, never in the browser, and the page only ever shows its
last four characters. Anyone who can open the page can use it, and each use is billed to that key. You can also set
`ANTHROPIC_API_KEY` or `OPENAI_API_KEY` on the server PC instead. Model defaults: `claude-opus-5-5` and `gpt-5`;
change them in the settings.

### How to get an API key

A Claude Pro/Max or ChatGPT Plus subscription can't be used: those are for the chat apps only, and other apps
like RackPlanner need an API key from a developer account. That's paid per use from credit you add, and costs a few
pence per lookup or photo. The same steps are in the app under **AI settings → How to get an API key**.

**Claude**
1. Go to console.anthropic.com and sign up or log in (a separate account from claude.ai; the same email is fine).
2. Under **Billing**, add some credit (£5 to £10 is plenty to start) and, if you like, a monthly spend limit.
3. Under **API keys**, press **Create key**, name it RackPlanner and copy it. It's only shown once.
4. In RackPlanner, pick **Claude (Anthropic)**, paste the key and press **Save**.

**ChatGPT**
1. Go to platform.openai.com and sign up or log in.
2. Under **Billing**, add some credit and, if you like, a usage limit.
3. Under **API keys**, press **Create new secret key** and copy it. It's only shown once.
4. In RackPlanner, pick **ChatGPT (OpenAI)**, paste the key and press **Save**.

To stop using a key, press **Remove key** in RackPlanner and delete it on that site's API keys page too.

- **Fill in with AI** (Library → Add your own equipment): type a model name or part number. The AI looks the device
  up and fills in the form: name, look, height, width, depth, power inlet, power supplies and every port group.
  It says how sure it is. Check it, then press Add as usual.
- **Rack from a photo** (Rack tab → AI assistant): pick a photo of a rack, or use the plan's own photo. The AI lists
  what it can see from the top down and adds it as a new rack: library models where it recognises the part number,
  generic patch panels, cable managers, blanks and shelves, and anything else as new own equipment. Units are marked
  Keep. Anything that clashes moves up to 3 U or goes to the tray. Check it against the photo; Undo takes it all back.
- Your own equipment now has a **Depth (mm)** field too, so it can share a U with kit on the other rails.

## Rack depth

Each rack has a **cabinet depth** (the outside size) and a **usable depth** (from the front rails to the back,
which is what kit has to fit in). Common depths:

| Cabinet | Usual depths |
|---|---|
| 10-inch wall box | 250, 300 or 400 mm |
| 19-inch wall cabinet | 350, 450, 500 or 600 mm |
| Floor-standing cabinet | 600 or 800 mm |
| Server cabinet | 1000 or 1200 mm |

If you leave the usable depth blank it's estimated: about 50 mm less than the cabinet depth for a small 10-inch
box, 110 mm less for a wall cabinet, and 130 mm less for a floor cabinet. Makers' figures vary (a 450 mm wall
cabinet can have as little as 340 mm usable), so type in the real figure from the spec sheet when you have it.

Kit deeper than the usable depth is marked **Too deep** in the rack, and shelf kit that hangs off the back of
its shelf is marked **Overhangs**. The Unit tab shows each model's depth, and the Topology tab's Suggestions
list anything that doesn't fit. Allow another 30 to 50 mm behind kit for cables.

- **Build type** (under the **Rack** tab on the right): "Taking over an existing rack", "New build" or
  "Documenting an existing rack". Reset layout goes back to the estimated existing rack for a takeover, to an
  empty rack with the new kit in the tray for a new build, or to an empty rack when documenting. It keeps the
  first rack's size and width. When documenting, new units you add are marked **Keep** rather than **New**, so
  the plan records what's already there.
- **Photo of the existing rack** (takeover and documenting builds): upload one to keep it next to the plan.
  The page shrinks it to 2000 px and re-encodes it as JPEG, which drops phone location data.
  It's stored as `data/photo.jpg` and everyone sees it.
- **Add your own equipment** (at the bottom of the library on the left): give it a name, pick what it looks like
  (switch, router or firewall, patch panel, server, UPS and so on) and its height. It's saved
  with the layout, so the whole team gets it. Remove it from the list once no unit uses it.
- **Set the ports yourself:** pick "Network device (set the ports)" and list the ports in groups,
  e.g. 2 × WAN and 4 × LAN (up to 96 ports, 8 groups). Each group has a port type (RJ45, SFP, USB-A, Console
  (RJ45) or Console (mini-USB)) and a place: front right (the usual), front left, rear left or rear right (left
  and right as you look at that side). A preview shows the front, and the back when anything's on it. Ports are
  named after their group ("Kerio-1 WAN 1"), take patch leads (or console and USB cables), and a device
  with a WAN group sits in the router/firewall row of the topology; without one it's a switch.
- **Edit** your own equipment at any time to rename it or change its height or ports. Leads stay on
  the same named port when you add ports. If you take away ports that have leads, the page lists
  those leads and asks before removing them.

## Views: front, rear, side and 3D

The buttons above the rack switch the view:

- **Front:** where you build the rack. It shows only kit on the front rails.
- **Rear:** the rack as you'd see it standing behind it. It shows only kit on the rear rails.
  Drag kit onto the rear view to fit it to the rear rails, for example an ONT on a rear shelf.
- **See from inside:** turns the Front or Rear view round, so you look at those rails from inside the rack. Kit that
  faces in (like patch panels on the rear rails) shows its front, and kit that faces out shows its back. You can
  select, move and patch kit from either side. Kit dropped onto the view from inside faces into the rack.
- A lead to kit that isn't drawn in the view (on the other rails, or the other side of these) ends in a dot, with a
  label saying where it goes, e.g. "→ MS150-1 · port 1, port 2 · front rails".
- **Side:** a cut through the cabinet showing how deep each unit is, front on the left and rear on the right.
  Striped bars have no depth listed. Click one to select it.
- **3D:** drag to turn the rack, scroll to zoom in on the spot under the mouse, and use the Angled, Front, Rear, Left and Right buttons. **Re-center** brings the rack back to the middle of the view without changing the angle.
  On the keyboard, **W A S D** or the **arrow keys** move the view up, left, down and right, and **Q** and **E**
  turn the rack left and right. Hold a key to keep moving; it goes faster the further out you're zoomed. The keys
  do nothing while you're typing in a box. (In the Front and Rear views the up and down arrows still move the
  selected unit.)
  **X-ray** makes the cabinet and kit see-through so you can see inside and what's at the back.
  **Whole rack / Front half / Back half** cuts the rack in two at the middle of its depth, so kit on the front
  rails and kit on the rear rails can each be seen on their own. **Back half** takes away the front half of the
  cabinet (door included) and everything on the front rails, and turns the camera to look in from the front.
  **Front half** takes away the back half and the rear kit, and looks in from behind, so you see the backs of
  the front kit. Long kit is never cut: a deep switch on the front rails shows whole in Front half. Leads show
  if at least one end is in the half on show (the rails its unit is fitted to, whichever way it faces). It stays as set until you change it. Click a unit to
  select it. 3D is for looking: move kit and leads in the Front and Rear views. If a computer can't show 3D
  (some remote desktops and older PCs), the app says so and everything else works as normal.

**Front and rear are separate.** The front and rear rails are planned on their own: a unit at the front never
stops you putting one at the back in the same U. If the two together are deeper than the rack's usable depth
(plus 25 mm for cables and air), both are marked **Clash** in the Unit tab, with the sums. Choose the rails under
**Fitted to** in the Unit tab.

**Facing into the rack.** **Fitted to** also offers "facing into the rack", for example patch panels on the rear
rails with their ports facing the switches at the front. Kit is drawn in the view its ports face, so those patch
panels show in the Front view, behind the front kit. Where front kit covers them, tick **Look past near kit**
above the rack to fade the front kit and reach them.

**Backs of kit.** In the Rear view, kit facing the other way shows its back panel: a patch panel's rear jacks, and
the back ports of kit that has them (stack ports, a UPS's network card, your own devices' rear ports). Click
them like any port to plan a lead to that side.

## Cable management

Each rack has its own **Cabinet cable management** settings under the **Rack** tab. It's off unless you turn it on:

- **Left side / Right side:** rings, finger duct or a cable tray in the cabinet's side space.
- **Rear cable bars:** for leads to kit at the back.
- **Neat or Direct:** Neat (the default) routes leads between units through the cable management. Direct takes them
  straight over, looped in front of the units. Leads you routed by hand keep their route either way.
- With it on, new leads route themselves neatly: through a cable manager between the two ports when there is one,
  otherwise out to a side and along it. That includes short leads between units close together, such as a
  firewall to the switch below it: they don't drop straight down past the other kit. The exception is a very short
  run to or from a patch panel (within 2U, e.g. a panel and the switch right below it), which keeps its neat direct
  loop. A lead through a side leaves its port, runs across to the side rings at the level it left at, goes along
  the side only as far as the other port, and comes straight back in, clear of the units' ears. Leads between the front and the back go through a brush panel if there is
  one, or along a side.
- A lead from a top-row port leaves over the top of its unit, and one from a bottom-row port under it, so leads
  never run across the other ports (with cable management on or off).
- **Re-route a lead:** click it (or press **Show** in the Leads tab) and drag its dots onto other snap points: the
  side rings, the fingers of a cable manager, a brush panel. Dots snap into place and the length updates. Press on
  the lead itself to add a dot; double-click a dot to remove it. **Auto** in the Leads tab puts it back.
- **Tidy all leads** puts every lead in the rack back on its automatic route.
- The **Cable management** tick box above the rack shows or hides it all (and the route dots) without changing
  any routes. Turning a rack's cable management off puts its leads back on the simple routes used before.

## Power

Every model in the library knows its power inlet, taken from its datasheet: an **IEC C14** (takes the usual
C13 lead), **C16** (a C15 lead, on Cisco's 1100 W supplies), **C20** (a C19 lead), a figure-8 or cloverleaf
inlet, an **external power adapter**, **USB-C**, **PoE** (powered from a switch port or injector), DC terminals,
or a fixed lead with a UK plug. It also knows how many power supplies the model ships with, whether it has room
for a second one, and whether it has a UniFi RPS input. Hover over a model in the library to see it. About one
model in seven is marked **check the datasheet**, where the inlet isn't confirmed.

Select a unit and its **Power** box (on the Unit tab) shows its inlets. For each one, pick what it plugs into:
a socket on a PDU or UPS in the plan, a USP-RPS output (for an RPS input), or a wall socket. Then it tells you
the lead to use, e.g. "UK plug to C13 lead (a kettle lead)" on a UK PDU, or "C14 to C15 lead" on a C13 PDU. It
warns when a plug won't fit, e.g. a C20 plug on a C13 socket, a US plug, or mains kit on a low-voltage DC strip.
A socket takes one plug, so sockets in use are greyed out with the unit that's in them. Kit with room for a
second power supply has **Power supplies fitted**, so each supply can go to a different PDU (an A and B feed).

The **Power** tab lists every powered unit with the same choices, so you can plug in the whole rack in one
place. The number on the tab counts inlets not plugged in yet. Below the list it shows:
- each PDU and UPS: how many sockets are in use, and the most it might have to supply. That counts the kit
  plugged in at its datasheet maximum, plus whatever a PDU plugged into a UPS feeds in turn, against what its own
  plug allows (about 2990 W for a UK 13 A plug, 2300 W for a C14).
- the power leads to buy, by type.

From behind (the Rear view), each unit's inlets are drawn on its back panel, green when plugged in, and hover
shows what each one is plugged into. Your own equipment gets a **Power in** and **Power supplies** choice when
you add it. Printing has a **Power plan** page: every inlet, what it plugs into, the lead, and the leads to order.

Power cables are drawn in the Front, Rear and 3D views, from each inlet to the socket it plugs into. In 3D:
- Each cable ends on the socket or inlet as drawn, including kit whose depth isn't known (drawn with dashed
  edges at 60% of the rack's usable depth).
- A UPS's sockets are drawn on its back panel, and a patch panel's rear jacks on its back.
- A UPS that isn't plugged in yet still shows its supply lead, loose towards the rear of the cabinet. A
  hard-wired UPS shows its supply cable leaving a gland on the back, for the electrician.
- A battery pack (such as the APC SRT192RMBP) is cabled to its UPS: one of its own family in the same rack, or
  else the nearest UPS. The Power tab says which UPS it plugs into.

## Printing

Press **Print…** at the top of the page and pick what to print. Each part starts on a new A4 page;
choose "Save as PDF" as the printer to get a PDF.

- **Rack drawings** for every rack, with patch leads if you like, and a list of units top to bottom. Racks with
  kit at the back get a rear drawing too.
- **Patch lead schedule:** every lead with its number (L001, L002…), from, to, what it feeds, route
  and lead length, a Done column to tick, and the leads to order.
- **Patch panel port map:** each panel's ports with what they feed, the port label and what they're
  patched to. Unused ports are left out unless you ask for them.
- **Power plan:** every power inlet, what it plugs into and the lead it needs, and the power leads to order.
- **Cable labels:** two cut-out labels per lead, one for each end. Each shows the port that end plugs
  into first, then where the other end goes, e.g. `PP-01/1 to MS150-1/1` and `MS150-1/1 to PP-01/1`,
  with the lead number and a stripe in the lead's colour.

Lead numbers stay with a lead once it's made, so printed labels still match after other leads are
added or removed. Pressing Ctrl+P on the page prints the rack, schedule and port map.

## Topology tab

The diagram is suggested from the kit that's actually installed in the racks. Kit in the tray, or marked
Remove, isn't counted. It follows the rack as you change it. Drag boxes to move them. Click a box to rename
it, connect it to another box or hide it. Click a line to label it or remove it. "Add box" adds your own,
for example an ISP switch. Your changes are saved with the layout, and "Reset to suggestion" clears them.
An ONT in the plan takes the place of the made-up "ISP router / ONT" box. Mini PCs, NAS and NVRs go in the
server row.
"Kit going in" and "Suggestions" are worked out from installed kit too, and there's a notes box for the team.

## Planning patch leads

The Front and Rear views look straight at the ports, as you would standing in front of the rack: each plug is
seen end-on over its port, in the lead's colour, and the cable runs from it to the other end. Leads to ports on
the other side of the rack are dashed.

Select a unit with network ports (a switch, patch panel, router and so on) and only its own leads show, in the
Front, Rear and 3D views: they're drawn thicker with a glow, with a dot on each end in 3D, and the units at their
other ends get a yellow outline. Leads between other units are hidden until you click away to clear the selection.
Power cables and printing aren't affected.

Press **Plan a lead**, click a patch panel port, then a switch or MX port (or another patch port).
The lead is drawn on the rack and gets an estimated length, rounded up to a stock size.
Or click any port and use **Connect to** in its box: choose the unit (any unit with ports, in
any rack or the tray), then the port, and the lead is made straight away. A port takes one
lead: ports already in use are greyed out and show where their lead goes, and clicking one while
planning a lead tells you so and lets you pick another (only a brush panel takes many cables). On a
port that has a lead, the same dropdowns move its other end.
The **To order** line totals how many of each length you need. Expand "How the length is
estimated" in the page to see the assumptions.

**Sharing leads with another copy of RackPlanner.** In the Leads tab, **Export leads (CSV)**
saves every lead as a spreadsheet: number, From unit, From port, To unit, To port, length, lead
size and what it feeds. Each end is named by the unit's label and port name (e.g. `PP-02`,
`port 7`), so the file opens in Excel and works in anyone else's plan. **Import leads** reads
such a file into the plan open on screen, matching units by label (capital letters don't
matter). You can also type a list by hand: only the From unit, From port, To unit and To port
columns are needed, a port can be just its number (`7`) or `7R` for a patch panel's rear jack,
and a file Excel saved with semicolons is fine. Rows that can't go in are listed under the
buttons and skipped: an unknown unit or port, two units with the same label, or a port that
already has a lead. Leads already in the plan are counted, not doubled, and Undo takes the
whole import back out. Lengths are worked out again in the new plan.

**Through to the other side.** A lead between the front and the back of the rack (or into kit that faces into
the rack) goes through the brush panel or cable tidy plate that makes the shortest route, whether cable
management is on or off. Only if there's none does it go round the side. To pick the spot yourself: click the
first port, then a point on a brush panel (or a hook on a tidy plate), then the port on the other side; switch to
the Rear view in between if you need to. Patch panels take leads on both sides: the rear jacks are in the Rear
view.

**Cable tidy plates** are solid plates with cable hooks or D-rings (19" 1U and 2U, 10" 1U, plus real models in
the library). Leads hang on them like a cable manager and can pass through them to the back.

For a cable that comes into the rack from a device outside it, click anywhere along a **brush panel**
as one end, then the port it plugs into. The cable is drawn coming out of the brush. Only the part
inside the rack can be measured, so it's listed as a "Cable run" and left out of the To order line.

In 3D the leads bend in smooth curves, and leads between nearby ports hang in a loop, like real
patch cables.

## Port details and settings

Hover over any port, in the front or rear view or in 3D, to see a card with:

- **The port:** the unit and port name, and what it can do (e.g. "2.5 GbE PoE++ (60 W)" or "10G SFP+").
- **Lead:** its number, the other end, length and route.
- **Feeds:** what's at the far end, traced through a patch panel (e.g. "Reception AP via PP-01/5, needs PoE").
- **Set-up:** the port's name, VLANs, PoE and speed, or **Not set up yet** if none are filled in.
- **Warnings**, e.g. a port that feeds a PoE device but has PoE turned off.

To set a port up, click it (outside Plan a lead). The port box lets you give it a name, an untagged
VLAN, tagged VLANs (e.g. `10,20-30`), PoE (Auto, On or Off, only on ports that can give PoE), speed (only the
speeds that port can do) and notes. Changes save as you type, and Undo puts them back. On a phone, tap a port to
open the same settings; the hover card is for a mouse.

The same box connects the port: under **Connect to**, choose any unit with ports, then under **Port** choose
one of its ports (front, rear jacks or a brush point). The lead is made as soon as you pick the port, with no
need to press Plan a lead. A port takes one lead, so ports already in use are greyed out and say where their lead
goes; remove that lead first to use one. If the port already has a lead, the box shows where it goes and the
dropdowns move its other end.

## Data and backups

### Sending a plan to someone else

- **Export plan** (in the plans menu under the plan name at the top, or Rack tab → Save or share) saves the open
  plan as a file, e.g. `Comms rack.rackplan.json`. It holds everything: racks, kit, leads, port settings, the
  key, your own equipment and the rack photo. Email it, put it on a share, or keep it as a backup.
- **Import plan** (same places) opens such a file as a **new plan**, so nothing already in RackPlanner is
  replaced. It keeps the plan's name, adding "(imported)" if a plan of that name already exists, and brings the
  photo with it. It also takes a file of text saved from "Copy layout"; that plan is named after the file.
- To move only the leads into a plan someone already has, use Export leads / Import leads on the Leads tab.

### Where plans are kept

The team can keep several rack plans. Pick one, or start a new one, from the plan name at the
top of the page. Each plan has its own folder in `data/plans/`:

- `plan.json` holds the plan's name.
- `layout.json` is the current shared layout.
- `photo.jpg` is the uploaded rack photo, if there is one.
- `history/` keeps the last 200 saves (`layout-000123.json`). To roll back,
  stop the server, copy the history file you want over `layout.json`, and start it again.
- Deleted plans are moved to `data/deleted/`. To get one back, stop the server and move its
  folder back into `data/plans/`.
- A layout from an older version (`data/layout.json`) is moved into the first plan automatically.
- "Export plan" / "Import plan" save a plan to a file and open one as a new plan (see above). "Copy layout" / "Paste a layout" still work for quick copies; pasting replaces the open plan.
- "Export leads (CSV)" / "Import leads" in the Leads tab move just the leads to another plan or another copy of RackPlanner.

## Things to know

- It's only up while the laptop is on, awake and on the network. Set the laptop
  not to sleep on mains power, or move this folder to a server later. Nothing else needs changing.
- Anyone on the network who can reach the URL can edit. There's no login.
- If two people save at the same moment, the second person gets the first person's
  version loaded and a message to redo their last change.
- Only one copy can run on a PC. If you start a new version while an old one is still running, the new one says
  so and closes: close the old one (its window, or end RackPlanner in Task Manager) and start the new one again.
- After you swap in a new version, open pages show "is out · refresh" in the bottom right. Refresh them, so
  nobody saves from the old page.

## Working on the code

Only needed if you're changing the planner itself. Everyone else just uses the exe.

The code is in `src`: `app.py` is the server and `static/index.html` is the whole page.
The app icon (a neon R, lightning bolt and P) lives in `assets/icon`; the exe and the browser tab both use it.
[docs/HANDOVER.md](docs/HANDOVER.md) explains how it fits together.

1. Install Python 3.10 or later (`py --version` in PowerShell).
2. Double-click `src\run.bat`. The first run creates a `.venv` folder at the top of the repo and installs
   Flask and Waitress. After that it just starts on http://localhost:8080.
3. The equipment list is built from researched data. To change it, edit `scripts/catalog_overrides.json`, then run
   `.venv\Scripts\python -I scripts\build_catalog.py` and `node scripts\check_catalog.mjs`. Never rename or remove
   a model's id: saved plans use it. [docs/HANDOVER.md](docs/HANDOVER.md) has the details.
4. To publish a new exe, push a tag: `git tag v1.5 && git push --tags`. The "Build Windows exe"
   workflow builds it on GitHub and attaches it to a release.
