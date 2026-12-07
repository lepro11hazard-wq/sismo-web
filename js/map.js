// Live map: stations, seismoscopes, report dots + heatmap, event zone and epicenter.
// Every position on this map is SIMULATED (approximate placeholders).

const REDUCED_MOTION = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// requestAnimationFrame loop capped at 30 fps (PERF-NOTES). step(now) returns false to finish.
// The loop also stops as soon as `el` is hidden or removed. Returns a stop() function.
function frames30(el, step) {
  let id = 0, last = -Infinity, live = true;
  const tick = (now) => {
    if (!live) return;
    if (!el.isConnected || el.offsetParent === null || document.hidden) { live = false; return; }
    if (now - last >= 1000 / 30 - 1) {
      last = now;
      if (step(now) === false) { live = false; return; }
    }
    id = requestAnimationFrame(tick);
  };
  id = requestAnimationFrame(tick);
  return () => { live = false; cancelAnimationFrame(id); };
}

const SismoMap = (() => {
  const STATUS_COLOR = {
    accepted: "#34d399", pending: "#9ca3af", rejected: "#ef4444", merged: "#a78bfa", flagged: "#ffb020",
  };
  const MAP_CENTRE = [4.17, 9.20];
  const SUMMIT = [4.2167, 9.1725];

  let map, heat, reportLayer, eventLayer;
  const stations = new Map();   // code -> marker
  const scopes = new Map();     // scope_id -> marker
  const reports = new Map();    // report id -> circleMarker
  let zone = null, epi = null, zoneEventId = null;
  let heatQueued = false;
  let heatPoints = () => [];

  function init(getHeatPoints) {
    heatPoints = getHeatPoints;
    map = L.map("map", { zoomControl: false, preferCanvas: false }).setView(MAP_CENTRE, 10);
    L.control.zoom({ position: "bottomright" }).addTo(map);
    // Town labels sit ABOVE the markers so seismoscopes and stations never hide them.
    const labels = map.createPane("labels");
    labels.style.zIndex = 650;
    labels.style.pointerEvents = "none";
    labels.classList.add("leaflet-labels-pane");
    for (const t of MAP_TILES) {  // tile source is set in js/config.js
      L.tileLayer(t.url, { maxZoom: t.maxZoom || 19, attribution: t.attribution, subdomains: "abcd",
                           pane: t.labels ? "labels" : "tilePane" }).addTo(map);
    }

    map.createPane("zone").style.zIndex = 410;
    map.createPane("reports").style.zIndex = 420;
    heat = L.heatLayer([], {
      radius: 24, blur: 20, maxZoom: 13, minOpacity: 0.2,
      gradient: { 0.25: "#7c2d12", 0.55: "#ff5a1f", 0.8: "#ffb020", 1: "#fff3c4" },
    }).addTo(map);
    reportLayer = L.layerGroup().addTo(map);
    eventLayer = L.layerGroup().addTo(map);

    L.circleMarker(SUMMIT, { radius: 3, color: "#f2ede6", weight: 1, fillOpacity: 0.6 })
      .bindTooltip("Mount Cameroon summit (4,040 m)", { direction: "top" }).addTo(map);
  }

  // --- stations ------------------------------------------------------------------------
  function upsertStation(s) {
    let m = stations.get(s.code);
    if (!m) {
      const icon = L.divIcon({
        className: "", iconSize: [26, 26], iconAnchor: [13, 13],
        html: `<div class="st-mk"><div class="tri"></div><span class="code">${esc(s.code)}</span></div>`,
      });
      m = L.marker([s.lat, s.lon], { icon, zIndexOffset: 500 }).addTo(map);
      stations.set(s.code, m);
    }
    m.setLatLng([s.lat, s.lon]);
    m.bindTooltip(`<b>${esc(s.code)}</b> ${esc(s.name)} · ${esc(s.status)}<br><span class="muted">SIMULATED station</span>`,
      { direction: "top", offset: [0, -10] });
    withEl(m, (el) => el.classList.toggle("online", s.status === "online"));
  }

  function pulseStation(code, phase) {
    const cls = phase === "S" ? "pulse-s" : "pulse-p";
    withEl(stations.get(code), (el) => {
      el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls);
      setTimeout(() => el.classList.remove(cls), 1200);
    });
  }

  // --- seismoscopes --------------------------------------------------------------------
  function addScopeSite(site) {
    if (scopes.has(site.scope_id)) return;
    const icon = L.divIcon({
      className: "", iconSize: [20, 20], iconAnchor: [10, 10],
      html: '<div class="sc-mk"><i class="halo"></i><i class="arrow"></i><i class="box"></i></div>',
    });
    const m = L.marker([site.lat, site.lon], { icon, zIndexOffset: 400 }).addTo(map);
    m.bindTooltip(scopeTip(site, "No record yet"), { direction: "top", offset: [0, -8] });
    m.site = site;
    scopes.set(site.scope_id, m);
  }

  function scopeRecord(r) {
    const m = scopes.get(r.scope_id);
    if (!m) return;
    withEl(m, (el) => {
      el.classList.add("triggered");
      el.classList.remove("silent");
      const arrow = el.querySelector(".arrow");
      if (r.direction_deg != null) arrow.style.transform = `rotate(${r.direction_deg}deg)`;
    });
    // displacement values only on hover, so the map's town labels stay readable
    const dir = r.direction_deg != null ? `, heading ${Math.round(r.direction_deg)}°` : "";
    const check = r.check ? ` · MMI ${roman(r.check.mmi)} (${esc(r.check.label)})` : "";
    m.setTooltipContent(scopeTip(m.site, `Peak ${Number(r.peak_displacement_mm).toFixed(2)} mm${dir}${check}`));
  }

  function markSilentScopes(ids) {
    for (const [id, m] of scopes) {
      withEl(m, (el) => {
        const silent = ids.includes(id) && !el.classList.contains("triggered");
        el.classList.toggle("silent", silent);
        if (silent) m.setTooltipContent(scopeTip(m.site, "Did not trigger (expected to feel it)"));
      });
    }
  }

  function highlight(kind, id) {
    clearHighlight();
    const m = kind === "station" ? stations.get(id) : scopes.get(id);
    withEl(m, (el) => el.classList.add("highlight"));
  }

  function clearHighlight() {
    for (const m of [...stations.values(), ...scopes.values()]) withEl(m, (el) => el.classList.remove("highlight"));
  }

  function setLinked(codes) {
    for (const [code, m] of stations) withEl(m, (el) => el.classList.toggle("linked", codes.includes(code)));
  }

  // --- reports ---------------------------------------------------------------------------
  function upsertReport(r) {
    if (r.lat == null || r.lon == null) return;
    const color = STATUS_COLOR[r.status] || STATUS_COLOR.pending;
    let m = reports.get(r.id);
    if (!m) {
      m = L.circleMarker([r.lat, r.lon], {
        pane: "reports", radius: 4.5, weight: 1.5, fillOpacity: 0.85, className: "rep-dot drop",
      }).addTo(reportLayer);
      reports.set(r.id, m);
    }
    m.setLatLng([r.lat, r.lon]);
    m.setStyle({ color, fillColor: color, opacity: r.status === "rejected" ? 0.9 : 1 });
    const mmi = r.mmi ? ` · MMI ${roman(r.mmi)}` : "";
    const why = r.reason ? `<br>${esc(r.reason)}` : "";
    m.bindTooltip(`<b>${esc(r.quarter || "GPS")}</b> · ${esc(r.source)}${mmi}<br>${esc(r.status)}${why}<br><span class="muted">SIMULATED</span>`,
      { direction: "top" });
    queueHeat();
  }

  // Redraw the heatmap at most every 500 ms: reports arriving in between are batched.
  const HEAT_EVERY_MS = 500;
  function queueHeat() {
    if (heatQueued) return;
    heatQueued = true;
    setTimeout(() => {
      heatQueued = false;
      heat.setLatLngs(heatPoints());
    }, HEAT_EVERY_MS);
  }

  // --- event -------------------------------------------------------------------------------
  function showEvent(ev, { animate = false } = {}) {
    if (!ev) return;
    const latlng = [ev.lat, ev.lon];
    const isNew = zoneEventId !== ev.id || !zone;
    if (zone) eventLayer.removeLayer(zone);
    zone = null;
    if (ev.zone_geojson) {
      zone = L.geoJSON(ev.zone_geojson, {
        pane: "zone",
        style: { color: "#ff5a1f", weight: 2, fillColor: "#ff5a1f", fillOpacity: 0.12, className: "zone-path" },
      }).addTo(eventLayer);
      zone.eachLayer((l) => {
        const p = l.getElement && l.getElement();
        if (!p) return;
        p.setAttribute("pathLength", "1000");
        if (animate || isNew) { p.classList.remove("drawing"); void p.getBBox(); p.classList.add("drawing"); }
      });
      zone.bindTooltip(`Event zone ±${(ev.uncertainty_km || 0).toFixed(1)} km · SIMULATED`, { sticky: true });
    }
    if (!epi) {
      epi = L.marker(latlng, {
        icon: L.divIcon({ className: "", iconSize: [22, 22], iconAnchor: [11, 11],
          html: '<div class="epi"><i class="glow"></i><i class="epi-ring"></i><i class="epi-ring r2"></i><i class="core"></i></div>' }),
        zIndexOffset: 900, interactive: false,
      }).addTo(eventLayer);
    }
    epi.setLatLng(latlng);
    if (isNew && zone) {
      if (REDUCED_MOTION) map.fitBounds(zone.getBounds().pad(0.9), { maxZoom: 12 });
      else map.flyToBounds(zone.getBounds().pad(0.9), { duration: 1.2, maxZoom: 12 });
    }
    zoneEventId = ev.id;
  }

  function clearEvent() {
    eventLayer.clearLayers();
    zone = epi = null;
    zoneEventId = null;
  }

  function reset() {
    clearEvent();
    reportLayer.clearLayers();
    reports.clear();
    heat.setLatLngs([]);
    clearHighlight();
    setLinked([]);
    for (const [id, m] of scopes) {
      withEl(m, (el) => {
        el.classList.remove("triggered", "silent", "highlight");
      });
      m.setTooltipContent(scopeTip(m.site, "No record yet"));
    }
    if (REDUCED_MOTION) map.setView(MAP_CENTRE, 10);
    else map.flyTo(MAP_CENTRE, 10, { duration: 0.8 });
  }

  function scopeTip(site, line) {
    return `<b>${esc(site.scope_id)} ${esc(site.name)}</b><br>${line} · SIMULATED`;
  }

  function withEl(marker, fn) {
    const el = marker && marker.getElement && marker.getElement();
    if (el) fn(el.firstElementChild || el);
  }

  return {
    init, upsertStation, pulseStation, addScopeSite, scopeRecord, markSilentScopes, highlight, clearHighlight,
    setLinked, upsertReport, showEvent, clearEvent, reset, STATUS_COLOR,
  };
})();

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function roman(n) {
  return ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"][Math.round(n)] || String(n);
}

function utcTime(ms) {
  return ms ? new Date(ms).toISOString().slice(11, 19) + " UTC" : "";
}

// Plain place text relative to Buea centre, e.g. "4.6 km ENE of Buea" (same rule as the API).
function whereFromBuea(lat, lon) {
  const dy = (lat - 4.167) * 111.32;
  const dx = (lon - 9.233) * 111.32 * Math.cos((lat * Math.PI) / 180);
  const km = Math.hypot(dx, dy);
  if (km < 1) return "in Buea";
  const pts = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
  const bearing = ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360;
  return `${km.toFixed(1)} km ${pts[Math.floor((bearing + 11.25) / 22.5) % 16]} of Buea`;
}
