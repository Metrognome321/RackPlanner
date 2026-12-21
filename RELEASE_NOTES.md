## What's Changed in v2.10.13

- **Label every port of a patch panel at once**: select a panel and, on the Unit tab, type the first port's label in **Label every port** (e.g. 01/025). The last number counts up across the panel and keeps its leading zeros (01/025 to 01/048). The box suggests the next number after the nearest labelled panel above, and **Clear labels** removes them. One undo puts it back.

## What's Changed in v2.10.12

- **Patch panels grouped in blocks of 8**: generic 24- and 48-port patch panels now show their jacks in three blocks of eight (1-8, 9-16, 17-24) with a wider gap between blocks, matching common panels. Port numbering is unchanged.

## What's Changed in v2.10.11

- **Pass-through holes on the Panduit NMF2 in 3D**: the cable manager is now a hollow box whose back plate has two equal round holes, evenly spaced across the width (see them from the rear, or with X-Ray). Catalogue items get a new `pass` field (number of holes) when their notes mention pass-through holes.

## What's Changed in v2.10.10

- **Panduit NMF2 added to the library** (Brush panels and cable managers): 2U black plastic finger cable manager, front fingers, rear pass-through holes, 157 mm deep.

## What's Changed in v2.10.9

- **MX85 faceplate measured from a straight-on photo**: USB and MGMT sit low with their labels, the WAN (SFP, GbE) and LAN (GbE, SFP) headings and port numbers 1-14 are printed as on the unit, the three status LEDs are labelled, and the Cisco logo is on the right. Port numbering is unchanged.

## What's Changed in v2.10.8

- **Meraki MX85 faceplate redrawn to match the real unit**: status LEDs on the left, then USB, MGMT, WAN 1-2 SFP and WAN 3-4 RJ45 stacked in pairs, LAN 5-12 as a 4 x 2 block, LAN 13-14 SFP stacked, and the logo on the right. Port numbering is unchanged, so existing leads keep their ports.

## What's Changed in v2.10.7

- **Meraki MS150-48LP-4G faceplate redrawn to match the real switch**: three banks of 16 RJ45 ports, the 4 SFP uplinks in one row bottom right with the Cisco Meraki logo above them, and no green bar. Port numbering is unchanged (1 on top, 2 below), so existing leads keep their ports.

## What's Changed in v2.10.6

- **Label position and size now work for kit on a shelf** (front or rear of the rack), e.g. a Cisco 1921 or 887VA sitting on a shelf. Before, the control only showed for rack-mounted units.

## What's Changed in v2.10.5

- **Resize a unit's label**: the Unit tab's **Label position and size** now has a **Size** slider (50% to 250%). Bigger labels are easier to read in the rack, in 3D Studio and on printouts; a label that runs out of room ends in "…". **Auto** puts both the position and the size back.

## What's Changed in v2.10.4

- **Move a unit's label**: the Unit tab has a new **Label position** control. Drag **Across** and **Up or down** to put the label anywhere on the unit's front, for example off the logo, and the rack, 3D Studio and printouts all follow. The label keeps its full size wherever you put it. **Auto** puts it back where it fits best.
- Saved with the plan, so everyone sees the same position. Units without a set position work exactly as before.

## What's Changed in v2.10.3

- **Excel 19in PDU is now 12-way, not 14-way** (there is no 14-way model). Any 14-way already in a plan becomes the 12-way automatically: same place and label, 12 C13 sockets. Anything plugged into sockets 13 or 14 is unplugged.

## What's Changed in v2.10.2

- **Cisco SF300-24P port numbers now match the switch**: ports 1-12 run along the top row and 13-24 along the bottom row, as printed on the unit (it used to number them odd on top, even below, like most switches). 2D, 3D and printouts all follow it.
- Leads keep their port numbers, so a lead on port 2 now shows at the second jack of the top row, where it really is. The Gigabit uplinks and SFP slots are unchanged.

## What's Changed in v2.10.1

Two Cisco routers added to the equipment library (Cisco brand, Routers and firewalls), from photos of the real units and Cisco's data sheets.

- **Cisco 887VA** (C887VA-K9): VDSL2/ADSL2+ router, 325 x 249 mm, desktop only, so it sits on a shelf. 1 DSL WAN, 4 FE LAN and a console port, all on the back. External 60W 12V adapter.
- **Cisco 1921** (CISCO1921/K9): ISR G2, 1U. Rack brackets aren't in the box (ACS-1900-RM-19=). 2 Gigabit WAN, console (RJ45 and mini-USB) and 2 USB on the back, plus 2 EHWIC slots. Internal 60W supply with a C14 inlet.

Both are marked end of sale. Everything else in the catalogue is unchanged.

## What's Changed in v2.10.0

A visual and usability pass over the whole app. Plans, layouts, leads, lengths, printouts and the 3D view work exactly as before.

### Look and feel
- **One design system**: a single set of colours, spacing, type and elevation shared by every screen, with one accent colour instead of two slightly different cyans. Dark first, and the light theme is kept working.
- **IBM Plex throughout**: Plex Sans for the interface, Plex Mono for figures, Plex Sans Condensed for unit labels.
- **Clear focus rings** on every control for keyboard use, and all animation stops when the system asks for reduced motion.
- Library hover cards, Ctrl+K results and the Audit view are fully styled.

### More room for the rack
- **One-row canvas toolbar**: views, a Layers menu (with a count of layers on), 3D camera controls and zoom on one line. Under Fit the 42U rack is about a fifth taller.
- **Collapsible panes**: hide the library or the inspector with the pane buttons or the `[` and `]` keys. The collapsed library still takes drops into the tray.
- The status legend floats over the canvas, the inspector tabs shrink to icons when space is tight, and the header save status always stays visible.

### Feedback while you work
- **Drag and drop**: the drop marker shows the units it will cover ("U12–U13 · 2U") or why it can't go ("Occupied", "Doesn't fit"), and a unit flashes briefly where it lands.
- **Keyboard shortcuts**: press `?` (or the ? button) for a list of every shortcut.
- **Empty states** for the Unit tab, tray, leads list and topology, with the next step to take.
- Lead and power modes show a toolbar with steps ("Step 1 of 2"), toasts flag conflicts and failed drops as warnings, and every icon-only button has a tooltip.
- Rack U numbers are easier to read, and Remove and New kit are patterned as well as coloured.

### Tidier panels
- All dialogs share one style, with buttons in the same order.
- The Rack tab is grouped into sections you can fold (Racks, Cable management, Build, Photo, Save and share), and the Leads and Unit tabs put the main action first and Delete last.
- Shorter helper text, the plans menu scrolls when long, and print options dim when their parent is unticked.

### Fixes
- Undo is greyed out when there is nothing to undo.
- Clicking in the inspector or on a section header no longer deselects the unit.
- Delete and Escape no longer act on the rack while a dialog or menu is open.
- Starting a lead turns off power wiring, so both bars can't be on at once.
- The rack refits smoothly when the window or panes resize, and drag-scrolling scrolls the canvas rather than the page.
