## What's Changed in v2.11.1

- **How to get an API key:** step-by-step help for Claude and ChatGPT under Rack → AI assistant → AI settings, and in the README. It explains that a chat subscription (Claude Pro/Max, ChatGPT Plus) can't be used; RackPlanner needs a pay-per-use API key.

## What's Changed in v2.11.0

### AI assistant (Claude or ChatGPT)
- **Add an API key once** under Rack → AI assistant → AI settings. Pick Claude or ChatGPT and paste the key. It's kept on the RackPlanner server, never in the browser; the page only shows its last four characters.
- **Fill in with AI:** in Add your own equipment, type a model name or part number and the AI fills in the form: height, width, depth, power inlet, power supplies and every port group. It says how sure it is; check it and press Add.
- **Rack from a photo:** pick a photo of a rack (or use the plan's photo) and the AI adds it as a new rack to edit: library models where it recognises them, generic patch panels, cable managers and blanks, and anything else as new own equipment. Undo takes it all back.
- Shown only on the shared server, and only once a key is set.

### Also
- Own equipment has a **Depth (mm)** field, so it can share a U with kit on the other rails.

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
