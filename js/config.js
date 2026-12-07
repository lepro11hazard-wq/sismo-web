// The ONLY place the frontend learns where the Sismo API lives.
// Every other script must use SISMO_CONFIG.API_BASE / SISMO_CONFIG.WS_BASE.
(function () {
  var LOCAL_API = "http://localhost:8000";
  // TODO: replace with the real Render URL of the sismo-api Web Service after the first deploy.
  var PROD_API = "https://sismo-api.onrender.com";

  var host = window.location.hostname;
  var isLocal = host === "localhost" || host === "127.0.0.1" || host === "";
  var API_BASE = isLocal ? LOCAL_API : PROD_API;
  var WS_BASE = API_BASE.replace(/^http/, "ws"); // http -> ws, https -> wss

  window.SISMO_CONFIG = Object.freeze({ API_BASE: API_BASE, WS_BASE: WS_BASE });
})();
