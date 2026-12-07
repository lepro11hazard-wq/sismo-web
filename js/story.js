// Live story panel (PRD section 9), the simulated waveform, toasts, and the
// analyst notification (card + sound + browser notification).

const Story = (() => {
  const $ = (id) => document.getElementById(id);
  let titles = [];
  let stamps = {};
  let current = 0;
  let audio = null;
  let waveStop = null;

  function init(stepTitles) {
    titles = stepTitles;
    renderSteps();
  }

  function renderSteps() {
    $("story-steps").innerHTML = titles.map((t, i) => {
      const n = i + 1;
      const cls = n < current ? "done" : n === current ? "current" : "";
      return `<li class="${cls}"><span class="n">${n}</span><span class="t">${esc(t)}</span>
        <span class="ts">${stamps[n] ? utcTime(stamps[n]) : ""}</span></li>`;
    }).join("");
  }

  // A story_step message from /ws/live.
  function onStep(d, ms) {
    current = d.step;
    stamps[d.step] = ms;
    renderSteps();
    $("story-title").textContent = `${d.step}. ${d.title}`;
    $("story-detail").textContent = d.text;
    runBar(d);
    if (d.highlight && d.highlight.type === "station") showWave(d.highlight.code);
    else $("wave-box").hidden = true;
  }

  // Mark every step as done (used when the page loads after a story already finished).
  function showUpTo(step) {
    current = step;
    renderSteps();
  }

  function runBar(d) {
    const bar = $("story-bar");
    bar.style.transition = "none";
    bar.style.transform = "scaleX(0)";
    void bar.offsetWidth;
    if (d.step === d.total) {
      bar.style.transform = "scaleX(1)";
    } else if (d.pause_s) {
      bar.style.transition = `transform ${d.pause_s}s linear`;
      bar.style.transform = "scaleX(1)";
    } else {
      $("story-detail").textContent = `${d.text} Press Step to continue.`;
    }
  }

  function reset() {
    current = 0;
    stamps = {};
    renderSteps();
    $("story-title").textContent = "Press Play to run the Buea tremor as six steps.";
    $("story-detail").textContent = "Each step pauses about 8 seconds. Step skips ahead by hand.";
    $("story-bar").style.transition = "none";
    $("story-bar").style.transform = "scaleX(0)";
    $("wave-box").hidden = true;
  }

  // --- simulated seismogram with the P pick marked ------------------------------------------------
  function showWave(code) {
    $("wave-box").hidden = false;
    $("wave-label").textContent = `${code} · vertical · SIMULATED`;
    const cv = $("wave");
    const ctx = cv.getContext("2d");
    const W = cv.width, H = cv.height, mid = H / 2 + 6;
    const pX = W * 0.3, sX = W * 0.55;
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) - 0.5;
    const ys = [];
    for (let x = 0; x < W; x++) {
      let amp = 2;
      if (x > pX) amp += 14 * Math.exp(-(x - pX) / 60) + 4;
      if (x > sX) amp += 30 * Math.exp(-(x - sX) / 70);
      ys.push(mid + rnd() * amp * 2 * Math.sin(x * 0.9 + rnd()));
    }
    if (waveStop) waveStop();
    const t0 = performance.now();
    const draw = (t) => {
      const upto = Math.min(W, Math.round(((t - t0) / 1600) * W));
      ctx.clearRect(0, 0, W, H);
      ctx.strokeStyle = "rgba(255,255,255,0.06)";
      ctx.beginPath(); ctx.moveTo(0, mid); ctx.lineTo(W, mid); ctx.stroke();
      ctx.strokeStyle = "#38bdf8"; ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (let x = 0; x < upto; x++) (x ? ctx.lineTo(x, ys[x]) : ctx.moveTo(x, ys[x]));
      ctx.stroke();
      if (upto > pX) {
        ctx.strokeStyle = "#ff5a1f"; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(pX, 14); ctx.lineTo(pX, H - 4); ctx.stroke();
        ctx.fillStyle = "#ff5a1f"; ctx.font = "600 11px JetBrains Mono, monospace";
        ctx.fillText("P", pX + 4, 26);
      }
      if (upto > sX) {
        ctx.strokeStyle = "rgba(255,176,32,0.7)"; ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(sX, 14); ctx.lineTo(sX, H - 4); ctx.stroke(); ctx.setLineDash([]);
        ctx.fillStyle = "#ffb020"; ctx.fillText("S", sX + 4, 26);
      }
      return upto < W;
    };
    waveStop = frames30(cv, draw);  // 30 fps, stops when the waveform box is hidden
  }

  // --- sound + browser notification ------------------------------------------------------------------
  // Called from the Play click so the browser allows sound and notifications later.
  function prepareAlerts() {
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      if (audio.state === "suspended") audio.resume();
    } catch (_) { audio = null; }
    try {
      if ("Notification" in window && Notification.permission === "default") {
        Promise.resolve(Notification.requestPermission()).catch(() => {});
      }
    } catch (_) { /* notifications not supported here */ }
  }

  function chime() {
    if (!audio) return;
    const now = audio.currentTime;
    [[880, 0], [1320, 0.16]].forEach(([f, dt]) => {
      const o = audio.createOscillator(), g = audio.createGain();
      o.type = "sine"; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, now + dt);
      g.gain.exponentialRampToValueAtTime(0.25, now + dt + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, now + dt + 0.5);
      o.connect(g).connect(audio.destination);
      o.start(now + dt); o.stop(now + dt + 0.55);
    });
  }

  function analystNotification(d, onOpen) {
    chime();
    const t = toast({
      cls: "analyst", title: `🔔 ${d.title}`,
      body: `${d.confidence}/100 · ${d.where}. A person must review and approve any alert. SIMULATED.`,
      action: "Review", onAction: onOpen, ms: 8000,
    });
    t.addEventListener("click", () => { onOpen(); dismiss(t); });
    try {
      if ("Notification" in window && Notification.permission === "granted") {
        const n = new Notification("Sismo · " + d.title, { body: d.text, tag: `sismo-event-${d.event_id}` });
        n.onclick = () => { window.focus(); onOpen(); n.close(); };
      }
    } catch (_) { /* some browsers only allow notifications from a service worker */ }
  }

  function toast({ cls = "", title, body, action, onAction, sticky = false, ms = 5000 }) {
    const el = document.createElement("div");
    el.className = `toast ${cls}`;
    el.innerHTML = `<div class="tt">${esc(title)}</div><div class="tb">${esc(body)}</div>
      ${action ? `<div class="ta"><button class="btn btn-lava btn-sm">${esc(action)}</button><button class="btn btn-ghost btn-sm">Dismiss</button></div>` : ""}`;
    if (action) {
      const [go, close] = el.querySelectorAll("button");
      go.addEventListener("click", (e) => { e.stopPropagation(); onAction && onAction(); dismiss(el); });
      close.addEventListener("click", (e) => { e.stopPropagation(); dismiss(el); });
    }
    $("toasts").prepend(el);
    placeToasts();
    if (!sticky) setTimeout(() => dismiss(el), ms);
    return el;
  }

  // Toasts sit at the top-right of the screen, but slide left of the event card when they
  // would otherwise cover it (the card floats at the top-right of the map).
  function placeToasts() {
    const stack = $("toasts");
    stack.style.right = "20px";
    if (!stack.children.length) return;
    const card = $("event-card").getBoundingClientRect();
    const box = stack.getBoundingClientRect();
    const overlaps = card.width && card.bottom > box.top && card.top < box.bottom && card.left < box.right && card.right > box.left;
    const room = card.left - 16 - 20;
    if (overlaps && room >= Math.min(340, box.width)) stack.style.right = `${Math.round(innerWidth - card.left + 16)}px`;
  }
  addEventListener("scroll", placeToasts, { passive: true });
  addEventListener("resize", placeToasts);

  function dismiss(el) {
    if (!el.isConnected) return;
    el.classList.add("out");
    setTimeout(() => { el.remove(); placeToasts(); }, 320);
  }

  return { init, onStep, showUpTo, reset, prepareAlerts, analystNotification, toast };
})();
