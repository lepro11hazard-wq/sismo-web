// Side panels: event card (ring, bars, why, gaps, timeline), responder view,
// report stream and station health list.

const Panels = (() => {
  const $ = (id) => document.getElementById(id);
  const COMPONENTS = [
    { key: "instruments", label: "Instruments", max: 40, color: "#38bdf8" },
    { key: "seismoscopes", label: "Seismoscopes", max: 20, color: "#ffb020" },
    { key: "citizens", label: "Citizen reports", max: 30, color: "#ff5a1f" },
    { key: "coherence", label: "Physical coherence", max: 10, color: "#c4b5fd" },
  ];
  const COMP_COLOR = Object.fromEntries(COMPONENTS.map((c) => [c.key, c.color]));
  const STATE_RING = { candidate: "#9ca3af", probable: "#ffb020", confirmed: "#ff5a1f", unverified_crowd: "#a78bfa" };
  const MAX_STREAM = 120;

  let chart = null;
  let shownScore = 0;
  let scoreAnim = null;  // stop() of the running count-up
  let lastWhyKey = "";

  // --- event card --------------------------------------------------------------------------
  function initBars() {
    $("ev-bars").innerHTML = COMPONENTS.map((c) => `
      <div class="bar-row" data-k="${c.key}">
        <div class="lbl"><span>${c.label}</span><span class="v">0/${c.max}</span></div>
        <div class="bar"><i style="background:${c.color}"></i></div>
      </div>`).join("");
  }

  function renderEvent(ev) {
    if (!ev) return clearEvent();
    $("event-empty").hidden = true;
    $("event-body").hidden = false;
    $("why-card").hidden = false;
    $("chart-note").hidden = true;

    const state = ev.state || "candidate";
    const badge = $("ev-state");
    badge.className = `state-badge state-${state}`;
    badge.textContent = state.replace("_", " ");
    $("ev-where").textContent = whereFromBuea(ev.lat, ev.lon);
    $("ev-epi").textContent = `${ev.lat.toFixed(3)}° N, ${ev.lon.toFixed(3)}° E`;
    $("ev-depth").textContent = ev.depth_km != null ? `${ev.depth_km.toFixed(0)} km` : "unknown";
    $("ev-mag").textContent = ev.magnitude_est != null ? `M ${ev.magnitude_est.toFixed(1)} (approx.)` : "not estimated";
    $("ev-unc").textContent = ev.uncertainty_km != null ? `±${ev.uncertainty_km.toFixed(1)} km · ${ev.n_stations} stations` : `${ev.n_stations} stations`;

    setRing(ev.confidence || 0, STATE_RING[state] || STATE_RING.candidate);

    const b = ev.breakdown || {};
    for (const c of COMPONENTS) {
      const row = document.querySelector(`.bar-row[data-k="${c.key}"]`);
      const v = b[c.key] || 0;
      row.querySelector(".bar > i").style.transform = `scaleX(${Math.min(1, v / c.max)})`;
      row.querySelector(".v").textContent = `${v}/${c.max}`;
    }

    renderWhy(ev);
    renderIssues(ev.evidence_issues || []);
    renderChart(ev);
    renderResponder(ev);
    $("approve-row").hidden = ev.alert_status !== "pending_approval";
  }

  // Conic-gradient ring (landing page style). Number and arc count up together.
  function setRing(score, color) {
    const fill = $("ring-fill");
    fill.style.setProperty("--c", color);
    if (scoreAnim) scoreAnim();
    const paint = (v) => { fill.style.setProperty("--p", v); $("ev-score").textContent = Math.round(v); };
    paint(shownScore);
    if (REDUCED_MOTION) { shownScore = score; paint(score); return; }
    const from = shownScore, t0 = performance.now(), dur = 1200;
    // 30 fps is plenty for a count-up; the loop stops early if the card is hidden
    scoreAnim = frames30(fill, (t) => {
      const k = Math.min(1, (t - t0) / dur);
      shownScore = from + (score - from) * (1 - Math.pow(1 - k, 3));
      paint(shownScore);
      return k < 1;
    });
    if (fill.offsetParent === null) { shownScore = score; paint(score); }
  }

  function renderWhy(ev) {
    const hist = ev.score_history || [];
    const key = JSON.stringify(hist.map((h) => [h.ms, h.delta, h.reason]));
    if (key === lastWhyKey) return;
    lastWhyKey = key;
    const ol = $("ev-why");
    if (!hist.length) { ol.innerHTML = '<li class="empty-li">No evidence yet.</li>'; return; }
    ol.innerHTML = hist.map((h) => {
      const cls = h.delta > 0 ? "pos" : h.delta < 0 ? "neg" : "zero";
      const sign = h.delta > 0 ? "+" : "";
      const t = ev.origin_ms ? `T+${Math.max(0, Math.round((h.ms - ev.origin_ms) / 1000))} s` : "";
      return `<li><span class="d ${cls}">${sign}${h.delta}</span>
        <span><span class="c">${esc(h.component)} · ${t}</span><br>${esc(h.reason)}</span></li>`;
    }).join("");
  }

  function renderIssues(issues) {
    const ul = $("ev-issues");
    if (!issues.length) { ul.innerHTML = '<li class="empty-li">No gaps or conflicts found.</li>'; return; }
    ul.innerHTML = issues.map((i) => `
      <li><span class="sev sev-${esc(i.severity)}">${esc(i.severity)}</span>
      <span class="kind">${esc(i.kind)}</span><span>${esc(i.text)}</span></li>`).join("");
  }

  function renderChart(ev) {
    const hist = ev.score_history || [];
    const t0 = ev.origin_ms || (hist[0] && hist[0].ms) || 0;
    const pts = [];
    if (hist.length) pts.push({ x: Math.max(0, (hist[0].ms - t0) / 1000), y: 0, c: "start", r: "" });
    for (const h of hist) pts.push({ x: Math.max(0, (h.ms - t0) / 1000), y: h.score, c: h.component, r: h.reason });

    if (!chart) {
      chart = new Chart($("ev-chart"), {
        type: "line",
        data: { datasets: [{
          data: pts, stepped: "before", borderColor: "#ff5a1f", borderWidth: 2,
          backgroundColor: "rgba(255,90,31,0.12)", fill: true,
          pointRadius: 4, pointBackgroundColor: (ctx) => COMP_COLOR[ctx.raw && ctx.raw.c] || "#9ca3af",
          pointBorderWidth: 0,
        }] },
        options: {
          animation: { duration: 600 }, maintainAspectRatio: false, parsing: false,
          scales: {
            x: { type: "linear", title: { display: true, text: "seconds after origin", color: "rgba(242,237,230,0.5)", font: { size: 10 } },
                 ticks: { color: "rgba(242,237,230,0.5)", font: { family: "JetBrains Mono", size: 10 } },
                 grid: { color: "rgba(255,255,255,0.05)" } },
            y: { min: 0, max: 100, ticks: { stepSize: 25, color: "rgba(242,237,230,0.5)", font: { family: "JetBrains Mono", size: 10 } },
                 grid: { color: "rgba(255,255,255,0.05)" } },
          },
          plugins: {
            legend: { display: false },
            tooltip: { callbacks: {
              title: (items) => `T+${Math.round(items[0].raw.x)} s · score ${items[0].raw.y}`,
              label: (item) => item.raw.r ? `${item.raw.c}: ${item.raw.r}`.slice(0, 90) : "",
            } },
          },
        },
      });
    } else {
      chart.data.datasets[0].data = pts;
      chart.update();
    }
  }

  function renderResponder(ev) {
    const details = (ev.breakdown && ev.breakdown.details) || {};
    const quarters = (details.exposed_quarters || []).slice().sort((a, b) => b.predicted_mmi - a.predicted_mmi);
    const sure = { confirmed: "Confirmed", probable: "Probable", candidate: "Not yet sure", unverified_crowd: "Unverified (people only)" }[ev.state] || ev.state;
    const top = (ev.evidence_issues || [])[0];
    const todo = ev.state === "confirmed"
      ? "Check on the affected quarters below, strongest first. Wait for the analyst to approve a public alert."
      : ev.state === "probable"
        ? "Stand by. Ask quarter heads whether people felt it."
        : "No action yet. Sismo is still collecting evidence.";
    $("responder").innerHTML = `
      <div class="resp">
        <div><div class="q">What</div><div class="a">${ev.magnitude_est != null ? `Earth tremor, M ${ev.magnitude_est.toFixed(1)} (approx.)` : "Possible earth tremor"}</div></div>
        <div><div class="q">Where</div><div class="a">${esc(whereFromBuea(ev.lat, ev.lon))} · ±${(ev.uncertainty_km || 0).toFixed(1)} km</div></div>
        <div><div class="q">How sure</div><div class="a">${esc(sure)} · ${ev.confidence}/100</div></div>
        <div><div class="q">What to do</div><div class="a">${todo}</div></div>
        <div><div class="q">Affected quarters (predicted intensity)</div>
          <ul>${quarters.length ? quarters.slice(0, 8).map((q) => `<li><span>${esc(q.name)}</span><span class="mono">MMI ${roman(q.predicted_mmi)} · ${q.distance_km} km</span></li>`).join("") : '<li class="muted">None above the felt level.</li>'}</ul></div>
        ${top ? `<div><div class="q">Top issue</div><div class="a small">${esc(top.text)}</div></div>` : ""}
        <div class="muted small">All values SIMULATED.</div>
      </div>`;
  }

  function clearEvent() {
    $("event-empty").hidden = false;
    $("event-body").hidden = true;
    $("why-card").hidden = true;
    $("chart-note").hidden = false;
    if (scoreAnim) scoreAnim();
    shownScore = 0;
    lastWhyKey = "";
    $("ev-score").textContent = "0";
    $("ring-fill").style.setProperty("--p", 0);
    if (chart) { chart.destroy(); chart = null; }
  }

  function flashEventCard() {
    const card = $("event-card");
    card.classList.remove("flash"); void card.offsetWidth; card.classList.add("flash");
    $("map-section").scrollIntoView({ behavior: REDUCED_MOTION ? "auto" : "smooth", block: "start" });
  }

  // --- report stream ---------------------------------------------------------------------------
  function upsertReport(r, total) {
    const ul = $("stream");
    ul.querySelector(".empty-li")?.remove();
    let li = ul.querySelector(`li[data-id="${r.id}"]`);
    const isNew = !li;
    if (!li) {
      li = document.createElement("li");
      li.dataset.id = r.id;
      ul.prepend(li);
      li.classList.add("new");
      while (ul.children.length > MAX_STREAM) ul.lastElementChild.remove();
    }
    const mmi = r.mmi ? `<span class="mmi">${roman(r.mmi)}</span>` : '<span class="mmi muted">–</span>';
    li.innerHTML = `
      <span class="badge b-${esc(r.status)}">${esc(r.status)}</span>
      <span><b>${esc(r.quarter || "GPS fix")}</b> <span class="src">${esc(r.source)}</span>
        <span class="meta">${utcTime(r.received_ms)}${r.label ? " · SIMULATED" : ""}</span></span>
      ${mmi}
      ${r.reason ? `<span class="reason">${esc(r.reason)}</span>` : ""}`;
    if (!isNew) li.classList.remove("new");
    $("report-count").textContent = `${total} total`;
  }

  function clearReports() {
    $("stream").innerHTML = '<li class="empty-li">No reports yet.</li>';
    $("report-count").textContent = "0";
  }

  // --- stations ---------------------------------------------------------------------------------
  function renderStations(list) {
    const ul = $("stations");
    const sorted = [...list].sort((a, b) => a.code.localeCompare(b.code));
    ul.innerHTML = sorted.map((s) => `
      <li class="${s.status === "online" ? "online" : ""}" title="SIMULATED station">
        <span class="hdot"></span><span class="code">${esc(s.code)}</span>
        <span class="name">${esc(s.name)}</span>
        <span class="age">${s.status === "online" ? "online" : "offline"} · ${ago(s.last_heartbeat_ms)}</span>
      </li>`).join("");
    const online = sorted.filter((s) => s.status === "online").length;
    $("station-count").textContent = `${online}/${sorted.length} online`;
  }

  function ago(ms) {
    if (!ms) return "never";
    const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
    return s < 60 ? `${s} s ago` : s < 3600 ? `${Math.round(s / 60)} min ago` : `${Math.round(s / 3600)} h ago`;
  }

  return { initBars, renderEvent, clearEvent, flashEventCard, upsertReport, clearReports, renderStations };
})();
