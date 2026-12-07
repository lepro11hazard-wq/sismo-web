# sismo-web

Frontend for **Sismo**, a multi-source monitoring platform for Mount Cameroon. Plain HTML, CSS and JS, no build step.

| Page | What it is |
|---|---|
| `index.html` | Landing page: scroll-driven calm → night-eruption video, 3D contour terrain, sources, CTA. No libraries. |
| `dashboard.html` | Live dashboard: map with floating event / "Why this score" cards, Live story, evidence. Leaflet, Leaflet.heat and Chart.js from a CDN. `dashboard.html?play=1` starts Story mode on load. |
| `report.html`, `sensor.html`, `lowband.html` | Placeholders for milestones M4/M5. |

Design tokens shared by both pages live in `css/tokens.css`. Videos and images are in `assets/`.

> Stations, positions and readings shown here are **SIMULATED**.

The backend is the separate `sismo-api` repo. Its address comes only from `js/config.js`.

## Run locally (Windows PowerShell)

Start sismo-api on port 8000 first. Then, in this folder:

```powershell
python serve.py
```

Open http://localhost:8080, scroll through the eruption and click **Play the live event**.

`serve.py` is `python -m http.server` plus HTTP Range requests. Without Range, browsers cannot seek inside a video, so the landing-page eruption would stay on its first frame. Render's static hosting supports Range already.

## Configure

`js/config.js`:

- `PROD_API_BASE`: the deployed sismo-api URL. Replace the placeholder after the API's first deploy. Local runs always use `http://127.0.0.1:8000`.
- `CARTO_TILE_URL`: optional. CARTO Dark Matter now needs an API key. If this is empty, the map uses Esri's keyless Dark Gray tiles.

## Deploy on Render (Static Site)

1. Deploy sismo-api first and put its URL in `PROD_API_BASE` (see the sismo-api README). Commit and push.
2. Render: **New + > Static Site**, then connect this repo.
   - Branch: `main`
   - Build Command: leave empty
   - Publish Directory: `.`
3. Set sismo-api's `FRONTEND_URL` to this site's URL (no trailing slash) and redeploy the API.

After changing CSS or JS, bump `?v=` in `dashboard.html` so browsers fetch the new files.
