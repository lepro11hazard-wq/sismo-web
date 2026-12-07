// The ONLY place the frontend learns where the Sismo API lives (PRD section 5).
const IS_LOCAL = ["localhost", "127.0.0.1"].includes(location.hostname);
const API_BASE = IS_LOCAL ? "http://127.0.0.1:8000" : "https://sismo-api.onrender.com"; // replace after first deploy
const WS_BASE = API_BASE.replace(/^http/, "ws");
