## What's Changed in v2.9.14

### 3D Cable Routing & Connector Fixes
- **Uniform 3D vertical patch leads**: Fixed an edge case where vertically aligned ports with a small horizontal pitch offset (such as port 5 between a patch panel and switch) produced extra micro-step waypoints that folded back behind the 3D boot tip. All leads sharing the same vertical route now render identically with matching smooth bends.
- **Smooth boot clearance across all multi-point routes**: Updated 3D connector clearance shifting so contiguous vertices on the same exit plane shift cleanly together past the tapered RJ45/SFP boots, eliminating backward kinks and diagonal slants on orthogonal front runs, side-channel leads, cable manager runs, and brush panel pass-throughs.
- **Perpendicular same-row connectors**: Same-row horizontal patch leads now keep their 3D RJ45/SFP connectors straight and perpendicular to the faceplate instead of tilting toward the cable arc.

### Release Automation
- Added automatic release notes (`RELEASE_NOTES.md`) to the GitHub Release workflow so every tagged release includes a changelog alongside `RackPlanner.exe`.
