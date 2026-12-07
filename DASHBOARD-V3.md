# Sismo Dashboard v3 — build spec

The approved design is the working prototype in `design/dashboard-v3/index.html`.
**Match it visually and behaviourally.** This spec says what to keep, what to replace with live data, and the rules.
This replaces DASHBOARD-V2.md (MapLibre). v3 uses **Three.js** instead.

## 1. Files

```
sismo-web/
  dashboard.html            <- rebuild from the prototype
  js/dashboard3d.js         <- Three.js scene (terrain block, markers, shader overlays, camera)
  js/dashboard-ui.js        <- stats, callout, drawer, story player, API + WebSocket
  css/dashboard.css
  vendor/three.module.min.js, vendor/OrbitControls.js   (three@0.160.0, already included — no CDN)
  assets/terrain/dem.png, assets/terrain/relief.jpg     (from tools/make_dem.py)
  design/dashboard-v3/      <- reference only, do not ship links to it
```
Keep `js/config.js` (API_BASE) exactly as it is. No build step, no npm in sismo-web. ES modules + import map:
`<script type="importmap">{"imports":{"three":"./vendor/three.module.min.js"}}</script>`

## 2. Terrain
- Bounding box: LON 8.94–9.46, LAT 3.97–4.42 (same constants in `tools/make_dem.py`).
- Units: 1 scene unit = 1 km. x = (lon − centre)·111.02, z = −(lat − centre)·110.6, y = height_m/1000 · 1.8 (exaggeration).
- `dem.png`: height in metres = R·256 + G. Build a PlaneGeometry (width−1 × height−1 segments) and set vertex Y from it.
- Diorama block: side walls down to y = −2.4, faint strata lines, rim line, soft shadow under the block (see prototype).
- Terrain uses the custom ShaderMaterial from the prototype. Its uniforms drive: lime epicenter-zone outline (`uZone`), outside dimming (`uDim`), red expanding rings (`uRings`), gold station pulses (`uSt[6]`). Keep this approach; do not draw rings or zones as separate meshes.
- `THREE.ColorManagement.enabled = false` and `outputColorSpace = LinearSRGBColorSpace` (colours are authored as-is).

## 3. Layout (desktop ≥ 1100px)
- Top-left `← Menu` opens the left drawer (tabs: Event, Reports, Sensors, Timeline). Esc / scrim closes.
- Top-centre: `SISMO · FAKO SEISMIC FUSION` + SIMULATED badge **only when the data is simulated**.
- Top-right: `Analyst | Responder` text toggle.
- Left: stats column (big white number, yellow unit, small caps label).
  Analyst: Confidence /100, Est. magnitude, Depth, Stations live, Seismoscopes, Citizen reports, Max felt (MMI).
  Responder: Alert status, Quarters reporting, Max felt, Felt radius, Damage reports, Approval needed.
- Background: faded giant "MOUNT CAMEROON" title behind the canvas.
- Yellow circle callout + leader line + big number; it flips left when it would leave the screen.
- Bottom-left: event title + one-line subtitle. Bottom-centre: 6-step scrubber. Bottom-right: round play button with progress ring, timer, `Reset`.
- Right edge: 3D / TOP / ⌂ view buttons.
- Toast at top when the analyst is notified, with two-tone WebAudio beep.
- Tablet (≤1100) and phone (≤760) behaviour exactly as in the prototype CSS (stats become a horizontal strip on phone).

Tokens: bg #262521, bg2 #34322c, ink #f2f0ea, mute #8d8a80, yellow #ece93a, lime #e9f27a, gold #d6aa48, red #ff4a24. Font Inter (400/600/800) from cdn.jsdelivr.net/npm/@fontsource/inter, system fallback.

## 4. Live data (replace the prototype's hard-coded arrays)
Read the existing backend (backend/app, PRD.md) and use the endpoints that already exist. Do **not** invent new endpoints unless something is truly missing; if you add one, add a test.
- Stations, seismoscopes, reports, events, score breakdown (instruments/seismoscopes/citizens/coherence), `score_history`, `evidence_issues` → from the API.
- Subscribe to `/ws/live` (via API_BASE, ws:// or wss://). On new data: update stats, grow report columns (InstancedMesh, height = MMI·0.42 km, colours II #FFE08A, III #FFB020, IV #FF7A2E, V+ #FF3B1F, rejected = grey #6e6a60), move the zone to the event's epicenter, size the zone from the reported uncertainty radius.
- "Why this score" lists come from `evidence_issues` / score_history — no hard-coded sentences in live mode.
- Approve button calls `POST /api/events/{id}/approve`. Never send anything automatically.
- If the API is unreachable: show a small "Offline — showing last data" pill, keep the scene running.

## 5. Story mode
- Play runs the existing `buea_tremor` scenario through the backend story endpoint (whatever PRD/M3 implemented), and the 6 steps follow the real events coming back: 1 station detects, 2 seismoscopes, 3 citizens, 4 fusion locates, 5 confidence explained (slow orbit), 6 analyst notified.
- Each step: camera flight (values in the prototype `STEPS[].cam`), callout target/number, subtitle.
- `?play=1` autoplays; `?step=N` jumps (used for screenshots and the backup video).
- Reset clears the scene and calls the scenario reset.
- Everything from the simulator is labelled SIMULATED.

## 6. Performance rules (must keep)
- Render on demand: only when the camera moves, a tween/orbit runs, or animations are active; animated-only frames capped ≈30 fps.
- pixelRatio ≤ 1.5. No backdrop-filter over the canvas. No canvas shadowBlur.
- Labels are HTML positioned each rendered frame; hide them when off-screen or under the header/stats.
- Report columns: one InstancedMesh, scale 0 when hidden.

## 7. Done when
- [ ] dashboard.html looks like the prototype at 1440×900, 1024×768, 390×844.
- [ ] Story mode plays end-to-end from the real backend; score reaches the backend's value (96 for buea_tremor).
- [ ] prank_flood shows rejected grey columns and lower confidence; station_down widens the zone.
- [ ] Approve works and is the only way an alert goes out.
- [ ] No console errors; smooth on the presentation laptop.
- [ ] All backend tests still pass.
