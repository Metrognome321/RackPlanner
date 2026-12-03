# Comms Rack Planner

A small web server that hosts the rack planner for the team. Everyone sees and edits
the same layout, and other people's changes show up on your screen within a few seconds.

## Run it: the exe (easiest)

Download `RackPlanner.exe` from the latest release (or the latest "Build Windows exe"
run under Actions), put it in its own folder, and double-click it. It opens the planner
in your browser and prints the address your team should use. The shared layout is
kept in a `data` folder next to the exe. Close the window to stop it.

To publish a new exe, push a tag: `git tag v1.1 && git push --tags`. The workflow
builds it on Windows and attaches it to a GitHub release.

The exe isn't code-signed, so SmartScreen may warn the first time ("More info" > "Run anyway").
Endpoint protection sometimes flags PyInstaller builds too. If it does, allow it, or use the Python route below.

## Run it: from source (Windows)

1. You need Python 3.10 or later (`py --version` in PowerShell).
2. Double-click `run.bat`. The first run creates a `.venv` folder and installs
   Flask and Waitress. After that it just starts.
3. Open http://localhost:8080 on the laptop to check it works.
4. Your team opens `http://<laptop-name>:8080`, for example `http://PGI-LT-0123:8080`.
   You can also use the laptop's IP address.

Set your name in "Save or share the layout" so the team can see who changed what.

## Let the team reach it

Windows Firewall blocks inbound connections by default. In an **admin** PowerShell:

```powershell
New-NetFirewallRule -DisplayName "Rack Planner 8080" -Direction Inbound -Protocol TCP -LocalPort 8080 -Action Allow -Profile Domain
```

If the laptop's firewall is managed by Intune or GPO, local rules may be ignored.
In that case, add the rule through policy.

To use another port, set `RACK_PORT` before starting, e.g. `set RACK_PORT=8090` in
`run.bat` above the `python app.py` line, and open that port in the firewall instead.

## Planning patch leads

Press **Plan a lead**, click a patch panel port, then a switch or MX port (or another patch port).
The lead is drawn on the rack and gets an estimated length, rounded up to a stock size.
The **To order** line totals how many of each length you need. Expand "How the length is
estimated" in the page to see the assumptions.

## Data and backups

- `data/layout.json` is the current shared layout.
- `data/history/` keeps the last 200 saves (`layout-000123.json`). To roll back,
  stop the server, copy the history file you want over `layout.json`, and start it again.
- "Copy layout" / "Paste a layout" in the page also work for ad-hoc backups.

## Things to know

- It's only up while the laptop is on, awake and on the network. Set the laptop
  not to sleep on mains power, or move this folder to a server later. Nothing else needs changing.
- Anyone on the network who can reach the URL can edit. There's no login.
- If two people save at the same moment, the second person gets the first person's
  version loaded and a message to redo their last change.
