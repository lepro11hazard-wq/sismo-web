// The ONLY place the frontend learns where the Sismo API lives (PRD section 5).

// >>> REPLACE after deploying sismo-api on Render: copy the URL shown at the top of the
// >>> service page (e.g. https://sismo-api-ab12.onrender.com). https, no trailing slash.
const PROD_API_BASE = "https://REPLACE-ME-sismo-api.onrender.com";

const IS_LOCAL = ["localhost", "127.0.0.1"].includes(location.hostname);
const API_BASE = IS_LOCAL ? "http://127.0.0.1:8000" : PROD_API_BASE.replace(/\/+$/, "");
const WS_BASE = API_BASE.replace(/^http/, "ws");

// Dark basemap. CARTO Dark Matter (the PRD look) now needs an API key from
// carto.com/basemaps/apikey: paste its tile URL into CARTO_TILE_URL to use it.
// Until then the map falls back to Esri's keyless Dark Gray Canvas.
const CARTO_TILE_URL = ""; // e.g. the Dark Matter {z}/{x}/{y} URL CARTO gives you with your key
const MAP_TILES = CARTO_TILE_URL
  ? [{ url: CARTO_TILE_URL, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>' }]
  : [
      { url: "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}",
        attribution: "Tiles &copy; Esri, HERE, Garmin, &copy; OpenStreetMap contributors", maxZoom: 16 },
      // labels-only layer, drawn above the markers ("labels: true")
      { url: "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}",
        attribution: "", maxZoom: 16, labels: true },
    ];
