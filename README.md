# sismo-web

Frontend for **Sismo**, a multi-source monitoring platform for Mount Cameroon: a live dashboard (map, event card, report stream, Story mode). It uses plain HTML, CSS and JS with Leaflet, Leaflet.heat and Chart.js from a CDN. There is no build step.

> Stations, positions and readings shown here are **SIMULATED**.

The backend is the separate `sismo-api` repo. Its address comes only from `js/config.js`.

## Run locally (Windows PowerShell)

Start sismo-api on port 8000 first. Then, in this folder:

```powershell
python -m http.server 8080
```

Open http://localhost:8080 and press **Play event**.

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

After changing CSS or JS, bump `?v=` in `index.html` so browsers fetch the new files.
