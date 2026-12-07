# Sismo Landing v3 — build spec

Approved design: `design/landing-v3/index.html` (+ `js/fako3d.js`). Match it.

## What changes
1. `index.html` (landing) is replaced by the design file, same visual language as Dashboard v3:
   Inter only, yellow #ece93a accent, gold labels, dark #1b1a17 / #262521, square buttons, no glass blur.
2. Hero (scroll-scrubbed calm -> night eruption video) keeps the same logic and the same asset files.
   Confidence shown is 96 (same as the dashboard), not 95.
3. "How it works" is now a sticky scroll section (460vh) with the 3D Fako block from `js/fako3d.js`:
   step 0 intro, 1 stations (pulses), 2 seismoscopes, 3 citizen columns, 4 verified (zone + rings + rays, slow orbit).
   Score card "Why we trust it": all bars yellow, values 0 -> 39 -> 59 -> 88 -> 96.
4. Sources = 3 cards in a 3/2/1 column grid. CTA links to dashboard.html?play=1 and report.html.

## Rules
- `js/fako3d.js` loads `assets/terrain/dem.png`, `assets/terrain/relief.jpg` and `vendor/three.module.min.js` (already in the repo from the dashboard package). Import map is in the page head.
- No OrbitControls on the landing: the camera follows scroll, so touch scrolling on phones is never captured.
- Renders only while visible (IntersectionObserver) and on demand. pixelRatio <= 1.5. No backdrop-filter anywhere over video or canvas.
- If WebGL fails, the section still shows the text and score card (the try/catch is already there).
- Keep every link working: dashboard.html, report.html, #how, #sources.
- Responsive: check 1440x900, 1024x768, 390x844. On phones the 3D sits in the top half and the text in the bottom half.
- Label simulated content SIMULATED. Station positions are approximate (say so, as in the design).
