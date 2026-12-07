// Dashboard wiring: initial REST load, /ws/live client, buttons, Analyst/Responder toggle.
// API_BASE and WS_BASE come from js/config.js (never hard-coded here).

(() => {
  const $ = (id) => document.getElementById(id);
  const state = {
    stations: new Map(),
    reports: new Map(),
    events: new Map(),
    currentEventId: null,
  };
  let ws = null;
  let retry = 0;

  // After a reload, light up the seismoscopes that recorded the current event.
  async function restoreScopes(eventId) {
    try {
      const recs = await api(`/api/seismoscopes/records?event_id=${eventId}`);
      recs.forEach(SismoMap.scopeRecord);
    } catch (err) { console.warn("Could not restore seismoscope records:", err); }
  }

  async function api(path, opts = {}) {
    const res = await fetch(API_BASE + path, {
      method: opts.method || "GET",
      headers: { "Content-Type": "application/json" },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
    if (!res.ok) throw new Error(`${opts.method || "GET"} ${path} -> ${res.status}`);
    return res.json();
  }

  // --- state updates (shared by REST load and WebSocket) -------------------------------------
  function setStation(s) {
    if (!s || !s.code) return;
    state.stations.set(s.code, s);
    SismoMap.upsertStation(s);
    Panels.renderStations([...state.stations.values()]);
  }

  function setReport(r) {
    state.reports.set(r.id, r);
    SismoMap.upsertReport(r);
    Panels.upsertReport(r, state.reports.size);
  }

  function setEvent(ev, opts = {}) {
    state.events.set(ev.id, ev);
    state.currentEventId = ev.id;
    Panels.renderEvent(ev);
    SismoMap.showEvent(ev, opts);
    const silent = (ev.evidence_issues || []).filter((i) => i.kind === "missing").flatMap((i) => i.refs || [])
      .filter((r) => typeof r === "string" && r.startsWith("SC-"));
    SismoMap.markSilentScopes(silent);
  }

  function heatPoints() {
    const pts = [];
    for (const r of state.reports.values()) {
      if (r.lat == null || r.status === "rejected" || r.status === "merged") continue;
      pts.push([r.lat, r.lon, Math.min(1, (r.mmi || 3) / 7)]);
    }
    return pts;
  }

  function clearAll() {
    state.reports.clear();
    state.events.clear();
    state.currentEventId = null;
    SismoMap.reset();
    Panels.clearReports();
    Panels.clearEvent();
    Story.reset();
  }

  // --- initial load ----------------------------------------------------------------------------
  async function loadAll() {
    const [stations, scopes, events, reports, demo] = await Promise.all([
      api("/api/stations"), api("/api/seismoscopes"), api("/api/events"), api("/api/reports?limit=500"), api("/api/demo/state"),
    ]);
    stations.forEach(setStation);
    scopes.seismoscopes.forEach(SismoMap.addScopeSite);
    reports.reverse().forEach(setReport);
    if (events.length) {
      setEvent(events[0]);
      await restoreScopes(events[0].id);
    }
    Story.init(demo.titles);
    if (demo.step) Story.showUpTo(demo.step);
    renderScenarioButtons(demo.scenarios);
  }

  // A reset reseeds every station as offline with no heartbeat. Doing it locally (not by
  // refetching) avoids a race with the heartbeats that follow straight after.
  function markAllOffline() {
    for (const s of [...state.stations.values()]) setStation({ ...s, status: "offline", last_heartbeat_ms: null });
  }

  // --- WebSocket -----------------------------------------------------------------------------------
  function connect() {
    setConn("connecting…", "chip-wait");
    ws = new WebSocket(WS_BASE + "/ws/live");
    ws.onopen = () => {
      if (retry > 0) loadAll().catch(console.warn); // catch up on anything missed while disconnected
      retry = 0;
      setConn("live", "chip-ok");
      autoPlayOnce();
    };
    ws.onmessage = (e) => {
      let msg;
      try { msg = JSON.parse(e.data); } catch (_) { return; }
      handle(msg);
    };
    ws.onclose = () => {
      setConn("offline · retrying", "chip-bad");
      const wait = Math.min(15000, 1000 * 2 ** retry++);
      setTimeout(connect, wait);
    };
    ws.onerror = () => ws.close();
  }

  function handle({ type, data, ms }) {
    switch (type) {
      case "reset": clearAll(); markAllOffline(); break;
      case "station_status": setStation(data); break;
      case "pick": SismoMap.pulseStation(data.station_code, data.phase); break;
      case "scope": SismoMap.scopeRecord(data); break;
      case "report": setReport(data); break;
      case "event_upsert": setEvent(data); break;
      case "story_step": onStoryStep(data, ms); break;
      case "analyst_notification": Story.analystNotification(data, () => openEvent(data.event_id)); break;
      default: break;
    }
  }

  function onStoryStep(d, ms) {
    Story.onStep(d, ms);
    const h = d.highlight || {};
    if (h.type === "station") SismoMap.highlight("station", h.code);
    else if (h.type === "scope") SismoMap.highlight("scope", h.scope_id);
    else SismoMap.clearHighlight();
    if (h.type === "event" && h.stations) SismoMap.setLinked(h.stations);
    if (d.step === 4) {
      const ev = state.events.get(h.event_id);
      if (ev) SismoMap.showEvent(ev, { animate: true });
    }
  }

  function openEvent(id) {
    setMode("analyst");
    const ev = state.events.get(id);
    if (ev) setEvent(ev);
    Panels.flashEventCard();
  }

  // dashboard.html?play=1 (linked from the landing page) starts Story mode once the live feed is up.
  let autoPlay = new URLSearchParams(location.search).get("play") === "1";
  function autoPlayOnce() {
    if (!autoPlay) return;
    autoPlay = false;
    history.replaceState(null, "", location.pathname + location.hash); // a reload must not restart it
    Story.prepareAlerts();
    // browsers only allow sound after a user gesture: unlock it on the first click or key press
    const unlock = () => Story.prepareAlerts();
    addEventListener("pointerdown", unlock, { once: true });
    addEventListener("keydown", unlock, { once: true });
    demoCall("/api/demo/play", "Play");
  }

  function setConn(text, cls) {
    const el = $("conn");
    el.textContent = text;
    el.className = `chip ${cls}`;
  }

  // --- controls ------------------------------------------------------------------------------------------
  async function demoCall(path, label) {
    try {
      await api(path, { method: "POST" });
    } catch (err) {
      console.warn(err);
      Story.toast({ title: `${label} failed`, body: "Is the Sismo API running? Check js/config.js." });
    }
  }

  function renderScenarioButtons(names) {
    const box = $("scenario-buttons");
    box.innerHTML = "";
    for (const name of names) {
      const b = document.createElement("button");
      b.className = "btn btn-sm";
      b.textContent = name.replace("_", " ");
      b.title = `Reset, then run the ${name} scenario (SIMULATED)`;
      b.addEventListener("click", () => demoCall(`/api/demo/${encodeURIComponent(name)}`, name));
      box.appendChild(b);
    }
    const r = document.createElement("button");
    r.className = "btn btn-sm btn-ghost";
    r.textContent = "reset";
    r.addEventListener("click", () => demoCall("/api/demo/reset", "Reset"));
    box.appendChild(r);
  }

  function setMode(mode) {
    document.body.classList.toggle("mode-analyst", mode === "analyst");
    document.body.classList.toggle("mode-responder", mode === "responder");
    for (const m of ["analyst", "responder"]) {
      const b = $(`mode-${m}`);
      b.classList.toggle("active", m === mode);
      b.setAttribute("aria-selected", String(m === mode));
    }
  }

  function bindControls() {
    $("btn-play").addEventListener("click", () => { Story.prepareAlerts(); demoCall("/api/demo/play", "Play"); });
    $("btn-step").addEventListener("click", () => { Story.prepareAlerts(); demoCall("/api/demo/step", "Step"); });
    $("btn-reset").addEventListener("click", () => demoCall("/api/demo/reset", "Reset"));
    $("mode-analyst").addEventListener("click", () => setMode("analyst"));
    $("mode-responder").addEventListener("click", () => setMode("responder"));
    $("btn-approve").addEventListener("click", () => Story.toast({
      title: "Approval arrives in M5",
      body: "POST /api/events/{id}/approve and quarter-head SMS are built in milestone M5. Nothing was sent.",
    }));
    // keep "x s ago" fresh
    setInterval(() => Panels.renderStations([...state.stations.values()]), 5000);
  }

  // --- start ---------------------------------------------------------------------------------------------
  SismoMap.init(heatPoints);
  Panels.initBars();
  Panels.clearReports();
  bindControls();
  loadAll()
    .catch((err) => {
      console.warn("Initial load failed:", err);
      Story.init(["Station detects vibration", "Seismoscope records displacement", "Residents report",
        "Fusion correlates", "Confidence changes", "Analyst notified"]);
      Story.toast({ title: "Cannot reach the Sismo API", body: `Tried ${API_BASE}. Start it with uvicorn and reload.` });
    })
    .finally(connect);
})();
