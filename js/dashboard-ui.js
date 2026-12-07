// Sismo dashboard v3: everything outside the 3D scene (stats, callout, drawer, story player).
// Layout and behaviour follow design/dashboard-v3/index.html.
//
// STAGE 1: the numbers below still come from the prototype (FIXTURE) so the look can be compared
// one-to-one. Stage 2 replaces FIXTURE with the API and /ws/live; the render code stays the same
// because it only reads the view state `S`.
import { createScene, mmiColor, REJECTED_COL } from './dashboard3d.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ROMAN = ['—', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
const roman = m => ROMAN[Math.max(0, Math.min(12, Math.round(m || 0)))];
const hex = c => '#' + c.toString(16).padStart(6, '0');

/* ---------- the six story steps: labels, camera shots, callout icons ---------- */
const STEPS = [
  { k: 'Station', name: 'Station detects', icon: 'wave', cam: { dist: 50, pol: 52, az: -12 } },
  { k: 'Seismoscopes', name: 'Seismoscopes record', icon: 'dot', cam: { dist: 46, pol: 50, az: -28 } },
  { k: 'Citizens', name: 'Residents report', icon: 'ppl', cam: { dist: 36, pol: 56, az: 18 } },
  { k: 'Fusion', name: 'Fusion locates', icon: 'pin', cam: { dist: 44, pol: 48, az: -36 } },
  { k: 'Score', name: 'Confidence explained', icon: 'chk', cam: { dist: 54, pol: 52, az: -36, orbit: 1 } },
  { k: 'Notify', name: 'Analyst notified', icon: 'bell', cam: null },
];
const ICONS = {
  wave: '<path d="M1 9h3l2-6 3 12 2-8 1.5 2H17" fill="none" stroke="#141311" stroke-width="1.8" stroke-linejoin="round"/>',
  dot: '<circle cx="9" cy="9" r="3.2" fill="#141311"/><circle cx="9" cy="9" r="6.5" fill="none" stroke="#141311" stroke-width="1.5"/>',
  ppl: '<circle cx="6" cy="6" r="2.4" fill="#141311"/><circle cx="12.5" cy="6.5" r="2" fill="#141311"/><path d="M1.5 15c.5-3.5 2.4-5 4.5-5s4 1.5 4.5 5zM10.5 15c.3-2.6 1.4-4 3-4s2.8 1.4 3 4z" fill="#141311"/>',
  pin: '<path d="M9 1.5a5.5 5.5 0 0 0-5.5 5.5c0 4 5.5 9.5 5.5 9.5s5.5-5.5 5.5-9.5A5.5 5.5 0 0 0 9 1.5z" fill="#141311"/><circle cx="9" cy="7" r="2" fill="#ece93a"/>',
  chk: '<path d="M3 9.5l4 4 8-9" fill="none" stroke="#141311" stroke-width="2.2"/>',
  bell: '<path d="M9 2a4.5 4.5 0 0 0-4.5 4.5V10L3 12.5h12L13.5 10V6.5A4.5 4.5 0 0 0 9 2zM7 14a2 2 0 0 0 4 0" fill="#141311"/>',
};
const BARS = [['Instruments', 40], ['Seismoscopes', 20], ['Citizens', 30], ['Coherence', 10]];

/* ======================= STAGE 1 FIXTURE (prototype numbers) ======================= */
const FIXTURE = (() => {
  const STATIONS = [['EKT', 4.214, 9.325], ['ESU', 4.249, 9.106], ['IDE', 4.236, 8.995], ['BOJ', 4.049, 9.219], ['MAL', 4.129, 9.388], ['BAK', 4.129, 9.069, 'off']];
  const SCOPES = [['SC-01', 'Buea Town', 4.163, 9.228], ['SC-02', 'Molyko', 4.152, 9.286], ['SC-03', 'Limbe', 4.018, 9.205, 'silent'], ['SC-04', 'Mutengene', 4.093, 9.312]];
  const Q = [['Buea Town', 4.163, 9.228], ['Great Soppo', 4.150, 9.252], ['Bokwango', 4.170, 9.218], ['Molyko', 4.152, 9.286], ['Bonduma', 4.145, 9.270], ['Muea', 4.130, 9.300], ['Bova', 4.178, 9.236]];
  const EPI = { lat: 4.192, lon: 9.205 }, KX = 111.02, KY = 110.6;
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const R = [];
  for (let i = 0; i < 36; i++) { const q = Q[i % Q.length]; const lat = q[1] + (rnd() - .5) * .012, lon = q[2] + (rnd() - .5) * .012;
    const dkm = Math.hypot((lon - EPI.lon) * KX, (lat - EPI.lat) * KY); const mmi = Math.max(2, Math.min(5, Math.round(5.2 - dkm * .38 + (rnd() - .5) * 1.2)));
    R.push({ id: 'r' + i, q: q[0], lat, lon, mmi, ok: true, why: 'Phone hash ·· ' + (Math.floor(lat * 1e5) % 9000 + 1000) }); }
  for (let i = 0; i < 5; i++) R.push({ id: 'x' + i, q: 'Limbe', lat: 4.016 + (rnd() - .5) * .006, lon: 9.206 + (rnd() - .5) * .006, mmi: 5, ok: false,
    why: i < 3 ? 'Same phone hash, 3 reports in 40 s' : 'MMI V claimed 18 km away; attenuation predicts II' });
  const PER = [
    { sub: 'Station EKT picks the P-wave · 0.0 s', score: 39, bars: [32, 0, 0, 7], m: 3.1, d: 9 },
    { sub: '3 of 4 low-cost seismoscopes trigger · +2.4 s', score: 59, bars: [34, 18, 0, 7], m: 3.2, d: 8 },
    { sub: '36 reports from 7 quarters · 5 rejected', score: 88, bars: [36, 18, 27, 7], m: 3.3, d: 8 },
    { sub: 'Grid search · uncertainty zone ±2.1 km (BAK offline)', score: 96, bars: [38, 18, 30, 10], m: 3.4, d: 8 },
    { sub: 'Score 96 / 100 · every point traced to evidence', score: 96, bars: [38, 18, 30, 10], m: 3.4, d: 8 },
    { sub: 'Human approval required before any public alert', score: 96, bars: [38, 18, 30, 10], m: 3.4, d: 8 },
  ];
  const WHY = [[32, '5 stations picked the P-wave within 1.8 s of each other.'], [18, '3 seismoscopes in Buea and Mutengene triggered in the expected order.'],
    [27, '36 felt reports from 7 quarters match the predicted shaking for this distance.'], [10, 'All sources agree on one location (residual 0.31 s). Score raised to 96.']];
  const GAPS = [['warn', 'Station BAK offline (no data for 3 h), so the location zone is widened to ±2.1 km.', 0],
    ['warn', 'SC-03 Limbe did not trigger. That is expected at 20 km for this size: no penalty.', 1],
    ['bad', '5 Limbe reports rejected: 3 from one phone hash in 40 s, 2 claim intensity V where II is expected.', 2]];
  const TL = [['00:00.0', 'Station EKT picks P-wave', 0], ['00:00.6', 'ESU, BOJ, MAL, IDE pick P-wave', 0], ['00:02.4', 'SC-01, SC-02, SC-04 trigger', 1],
    ['00:14', 'First felt report (Buea Town)', 2], ['00:20', 'Limbe burst flagged: duplicate phone hash', 2], ['00:41', 'Grid search: epicenter ±2.1 km', 3],
    ['00:42', 'Confidence 96 · state CONFIRMED', 4], ['00:43', 'Analyst notified', 5]];
  return function state(step) {
    const p = PER[step];
    return {
      sim: true, title: 'Buea tremor', code: 'EV-0412',
      stations: STATIONS.map(s => ({ code: s[0], lat: s[1], lon: s[2], online: s[3] !== 'off', picked: step >= 0 && s[3] !== 'off' })),
      scopes: SCOPES.map(s => ({ id: s[0], name: s[1], lat: s[2], lon: s[3], state: step < 1 ? 'idle' : s[4] === 'silent' ? 'silent' : 'on' })),
      reports: step >= 2 ? R : [],
      event: !p ? null : {
        id: null, score: p.score, bars: p.bars, mag: p.m, depth: p.d, unc: 2.1, lat: EPI.lat, lon: EPI.lon, located: step >= 3,
        maxMmi: step >= 2 ? 4 : 0, sub: p.sub,
        why: WHY.slice(0, Math.min(step + 1, 4)), gaps: GAPS.filter(g => g[2] <= step),
        alert: step >= 5 ? 'pending_approval' : 'none',
      },
      timeline: TL.filter(t => t[2] <= step),
      responder: step >= 3 ? { quarters: 7, maxMmi: 4, radius: 9, damage: 0,
        brief: '<p><b>Light earthquake felt in Buea</b>, located about 5 km north-west of Buea Town, on the south-east flank of Mount Cameroon.</p><p>Shaking up to <b>intensity IV</b> (windows rattle, objects move) in Buea Town, Great Soppo, Bokwango and Molyko. No damage reported so far.</p><p><b>Suggested message:</b> “A light earth tremor was felt in Buea. Stay calm. Check walls and gas cylinders. Report damage by SMS to 8xxx.”</p>' } : null,
    };
  };
})();
/* ===================== end of STAGE 1 FIXTURE ===================== */

/* ---------- view state ---------- */
let S = FIXTURE(-1);
let role = 'analyst', step = -1, tab = 'event';
let playing = false, elapsed = 0;
const STEP_DUR = 6, TOTAL = STEPS.length * STEP_DUR;

const scene = await createScene({ canvas: $('gl'), labelsEl: $('labels') });

/** Push the view state into the 3D scene: markers, report columns, zone. */
function syncScene() {
  scene.setStations(S.stations);
  scene.setScopes(S.scopes);
  S.scopes.forEach(sc => scene.setScopeState(sc.id, sc.state, step === 1));
  scene.setReports(S.reports.map(r => ({ id: r.id, lat: r.lat, lon: r.lon, mmi: r.mmi, ok: r.ok })));
  const ev = S.event;
  if (ev) scene.setEpicenter(ev.lat, ev.lon, ev.unc);
  const located = !!(ev && ev.located);
  scene.setLook({ zone: located ? 1 : 0, rings: located ? 1 : 0, dim: located ? (step >= 5 ? .6 : 1) : 0, ray: located ? .85 : 0 });
  if (step === 0) { scene.pulseStations(S.stations.filter(s => s.online).map(s => s.code)); scene.setStationHot(S.stations.find(s => s.online)?.code); }
  else { if (step < 0 || step >= 3) scene.stopPulses(); scene.setStationHot(null); }
}

/* ---------- stats column ---------- */
function statsData() {
  const e = S.event, d = v => (e ? v : '—');
  if (role === 'analyst') {
    const live = S.stations.filter(s => s.online).length, trig = S.scopes.filter(s => s.state === 'on').length;
    return [[d(e?.score), '/100', 'Confidence'], [d(e?.mag?.toFixed(1)), 'M', 'Est. magnitude', 1], [d(e?.depth), 'km', 'Depth'],
      [d(`${live}/${S.stations.length}`), '', 'Stations live'], [d(`${trig}/${S.scopes.length}`), '', 'Seismoscopes'],
      [d(S.reports.filter(r => r.ok).length), '', 'Citizen reports'], [e?.maxMmi ? roman(e.maxMmi) : '—', 'MMI', 'Max felt', 1]];
  }
  const r = S.responder, al = e?.alert;
  return [[r ? (al === 'approved' ? 'Sent' : 'Review') : '—', '', 'Alert status'], [r ? r.quarters : '—', '', 'Quarters reporting'],
    [r ? roman(r.maxMmi) : '—', 'MMI', 'Max felt · light', 1], [r ? r.radius : '—', 'km', 'Felt radius'], [r ? r.damage : '—', '', 'Damage reports'],
    [al === 'pending_approval' ? 'Now' : al === 'approved' ? 'Done' : '—', '', 'Approval needed']];
}
let lastStats = '';
function renderStats() {
  const html = statsData().map(([v, u, k, pre]) => `<div class="stat"><div class="v">${pre && v !== '—' ? `<u>${u}</u>${esc(v)}` : `${esc(v)}${v !== '—' && u ? `<u>${u}</u>` : ''}`}</div><div class="k">${k}</div></div>`).join('');
  if (html === lastStats) return;
  const old = lastStats; $('stats').innerHTML = html; lastStats = html;
  if (old) [...$('stats').children].forEach(e => e.classList.add('flash'));
}

/* ---------- scrubber, play ring, timer ---------- */
const scrub = $('scrub');
STEPS.forEach((s, i) => {
  const b = document.createElement('button'); b.innerHTML = `<i></i><span>0${i + 1}</span>${s.k}`;
  b.onclick = () => { elapsed = i * STEP_DUR + .01; goStep(i, true); renderUI(); };
  scrub.appendChild(b);
});
const fmt = t => { const m = Math.floor(t / 60), s = t % 60; return String(m).padStart(2, '0') + ':' + s.toFixed(2).padStart(5, '0'); };
function renderUI() {
  [...scrub.children].forEach((b, i) => {
    const f = Math.max(0, Math.min(1, (elapsed - i * STEP_DUR) / STEP_DUR));
    b.querySelector('i').style.width = (f * 100) + '%'; b.classList.toggle('done', f >= 1); b.classList.toggle('cur', i === step);
  });
  $('prog').style.strokeDashoffset = 169.6 * (1 - elapsed / TOTAL);
  $('timer').textContent = fmt(elapsed);
}
function setPlay(p) { playing = p; $('icPlay').style.display = p ? 'none' : ''; $('icPause').style.display = p ? '' : 'none'; if (p) tick.last = performance.now(), requestAnimationFrame(tick); }
function tick(now) {
  if (!playing) return;
  const dt = Math.min(.05, (now - tick.last) / 1000); tick.last = now;
  elapsed += dt;
  const si = Math.min(STEPS.length - 1, Math.floor(elapsed / STEP_DUR)); if (si !== step) goStep(si);
  if (elapsed >= TOTAL) { elapsed = TOTAL; setPlay(false); }
  renderUI();
  if (playing) requestAnimationFrame(tick);
}
$('play').onclick = () => { ensureAudio(); if (elapsed >= TOTAL) resetAll(); if (!playing && step < 0) goStep(0); setPlay(!playing); };
$('reset').onclick = () => resetAll();
function resetAll() {
  setPlay(false); elapsed = 0; step = -1; S = FIXTURE(-1); syncScene(); scene.setView('home');
  $('subt').textContent = 'Simulated scenario · Press play'; $('callout').classList.remove('on'); $('toast').classList.remove('on'); coAt = null;
  renderStats(); renderUI(); renderDrawer();
}

/* ---------- callout: yellow dot + leader line + big number; flips left near the edge ---------- */
let coAt = null, coT = 0;
function calloutFor(i) {
  const e = S.event, live = S.stations.filter(s => s.online);
  switch (i) {
    case 0: return { at: live[0]?.code, num: '0.0', unit: 's', lab: `P-wave · station ${live[0]?.code || ''}` };
    case 1: { const on = S.scopes.filter(s => s.state === 'on'); return { at: on[1]?.id || on[0]?.id, num: String(on.length), unit: '/' + S.scopes.length, lab: 'Seismoscopes triggered' }; }
    case 2: { const bad = S.reports.filter(r => !r.ok).length; return { at: 'BUEA', num: String(S.reports.filter(r => r.ok).length), unit: '', lab: `Citizen reports · ${bad} rejected` }; }
    case 3: return { at: 'EPI', num: '±' + e.unc.toFixed(1), unit: 'km', lab: 'Epicenter zone' };
    case 4: return { at: 'EPI', num: String(e.score), unit: '/100', lab: 'Confidence' };
    default: return { at: 'EPI', num: String(e.score), unit: '', lab: 'Analyst notified · awaiting approval' };
  }
}
function calloutPoint(at) {
  if (at === 'BUEA') return scene.P(4.158, 9.25, .6);
  const p = scene.focus(at); if (!p) return null;
  return p.add({ x: 0, y: at === 'EPI' ? .3 : .8, z: 0 });
}
const co = { dot: $('co-dot'), txt: $('co-txt'), l: $('co-l'), num: $('co-num'), box: $('callout') };
scene.onRender(project => {
  if (!coAt) return;
  const [x, y, z] = project(coAt), small = innerWidth < 760, dx = small ? 46 : 74, dy = small ? -62 : -92;
  const tw = co.txt.offsetWidth || 200, flip = x + dx + tw > innerWidth - 16, sx = flip ? -1 : 1;
  co.dot.style.left = x + 'px'; co.dot.style.top = y + 'px';
  co.txt.style.left = (flip ? x - dx - tw : x + dx) + 'px'; co.txt.style.top = (y + dy - 30) + 'px';
  co.txt.style.textAlign = flip ? 'right' : 'left'; co.num.style.justifyContent = flip ? 'flex-end' : '';
  co.l.setAttribute('x1', x + 12 * sx); co.l.setAttribute('y1', y - 12); co.l.setAttribute('x2', x + (dx - 6) * sx); co.l.setAttribute('y2', y + dy + 12);
  co.box.style.visibility = z > 1 ? 'hidden' : '';
});

/* ---------- one story step: scene state, camera flight, callout, subtitle ---------- */
function goStep(i, jump) {
  step = i; S = FIXTURE(i); syncScene();
  const s = STEPS[i];
  $('subt').textContent = `Step ${i + 1}/6 · ${S.event.sub}`;
  const c = calloutFor(i);
  const camAt = i === 0 ? c.at : i <= 2 ? 'BUEA' : 'EPI';
  scene.shot(s.cam ? scene.focus(camAt) : null, s.cam || {}, jump ? 1.4 : 2.4);
  co.dot.innerHTML = `<svg viewBox="0 0 18 18">${ICONS[s.icon]}</svg>`;
  co.num.innerHTML = `${esc(c.num)}${c.unit ? `<u>${esc(c.unit)}</u>` : ''}`; $('co-lab').textContent = c.lab;
  coAt = calloutPoint(c.at); scene.redraw();
  co.box.classList.remove('on'); clearTimeout(coT); coT = setTimeout(() => co.box.classList.add('on'), jump ? 500 : 1300);
  if (i === 5) setTimeout(() => { if (step === 5) showToast(); }, jump ? 300 : 1800); else $('toast').classList.remove('on');
  renderStats(); renderDrawer();
}
function showToast() {
  $('toastT').textContent = `Analyst notified · ${S.code}`;
  $('toastS').textContent = `Confidence ${S.event.score} · public alert needs your approval`;
  $('toast').classList.add('on'); beep();
}

/* ---------- role, views, drawer ---------- */
document.querySelectorAll('#role button').forEach(b => b.onclick = () => {
  role = b.dataset.r; document.querySelectorAll('#role button').forEach(x => x.classList.toggle('on', x === b)); renderStats(); renderDrawer();
});
document.querySelectorAll('#views button').forEach(b => b.onclick = () => {
  const k = b.dataset.v; scene.setView(k);
  if (k !== 'home') document.querySelectorAll('#views button').forEach(x => x.classList.toggle('on', x.dataset.v === k));
});
const openTab = t => { tab = t; document.querySelectorAll('#tabs button').forEach(x => x.classList.toggle('on', x.dataset.t === t)); renderDrawer(); };
$('menuBtn').onclick = () => { document.body.classList.add('menu'); renderDrawer(); };
$('closeBtn').onclick = $('scrim').onclick = () => document.body.classList.remove('menu');
$('toastBtn').onclick = () => { openTab('event'); document.body.classList.add('menu'); };
document.querySelectorAll('#tabs button').forEach(b => b.onclick = () => openTab(b.dataset.t));
addEventListener('keydown', e => {
  if (e.key === 'Escape') document.body.classList.remove('menu');
  if (e.key === ' ' && e.target === document.body) { e.preventDefault(); $('play').click(); }
});

const stateName = sc => (sc >= 85 ? 'CONFIRMED' : sc >= 55 ? 'PROBABLE' : 'POSSIBLE');
function eventTab() {
  const e = S.event;
  if (role === 'responder') {
    const r = S.responder, al = e?.alert;
    return `<div class="sec"><h3>Responder brief</h3>${r ? `<div class="brief">${r.brief}</div>` : '<p class="empty">The brief appears once Sismo has located the event (step 4).</p>'}</div>
      <div class="sec"><h3>Public alert</h3><button class="cta" disabled>${al === 'pending_approval' ? 'Waiting for analyst approval' : al === 'approved' ? 'Alert approved' : 'Not ready'}</button><p class="note">Sismo never sends a public alert on its own. An analyst must approve it first.</p></div>`;
  }
  const bars = e ? e.bars : [0, 0, 0, 0];
  return `<div class="sec"><h3>Event ${esc(S.code)} ${S.sim ? '<span class="sim">SIMULATED</span>' : ''}</h3><div class="big">${e ? e.score : '—'}<u>/100</u>${e ? `<span class="state">${stateName(e.score)}</span>` : ''}</div><p class="note">${e ? esc(e.sub) : 'Press play to run the Buea tremor scenario.'}</p></div>
    <div class="sec"><h3>Why this score</h3>${BARS.map(([n, mx], k) => `<div class="bar"><div class="r"><span>${n}</span><b>${bars[k]}<u> / ${mx}</u></b></div><div class="tr"><i style="width:${bars[k] / mx * 100}%"></i></div></div>`).join('')}
    <ul class="why">${e ? e.why.map(([d, t]) => `<li><b>${d >= 0 ? '+' : ''}${d}</b>${esc(t)}</li>`).join('') : ''}</ul></div>
    <div class="sec"><h3>Gaps &amp; conflicts</h3><ul class="gap">${!e ? '<li class="empty" style="border:0">Nothing yet.</li>' : e.gaps.map(([k, t]) => `<li class="${k === 'warn' ? 'warn' : ''}"><b></b>${esc(t)}</li>`).join('')}</ul></div>
    <div class="sec"><button class="cta" id="approveBtn" ${e?.alert === 'pending_approval' ? '' : 'disabled'}>${e?.alert === 'pending_approval' ? 'Approve public alert' : e?.alert === 'approved' ? 'Alert approved' : 'Approval opens at notification'}</button><p class="note">Human-approved only. Nothing is sent automatically.</p></div>`;
}
function reportsTab() {
  const list = S.reports, ok = list.filter(r => r.ok).length;
  const rows = list.slice().sort((a, b) => (a.ok === b.ok ? b.mmi - a.mmi : a.ok ? -1 : 1)).map(r =>
    `<div class="row"><div><span class="sw" style="background:${hex(r.ok ? mmiColor(r.mmi) : REJECTED_COL)}"></span>${esc(r.q)}<div class="m">${esc(r.why)}</div></div><span class="m">${roman(r.mmi)}</span><span class="pill ${r.ok ? 'ok' : 'bad'}">${r.ok ? 'OK' : 'REJECTED'}</span></div>`).join('');
  return `<div class="sec"><h3>Citizen reports · ${ok} accepted · ${list.length - ok} rejected</h3>${rows || '<p class="empty">Reports arrive at step 3.</p>'}</div>`;
}
function sensorsTab() {
  return `<div class="sec"><h3>Seismic stations</h3>${S.stations.map(st => `<div class="row"><div>${esc(st.code)}<div class="m">${st.lat.toFixed(3)}°N ${st.lon.toFixed(3)}°E · approx.</div></div><span class="m">${st.online && st.picked ? 'P-pick' : ''}</span><span class="pill ${st.online ? 'ok' : 'bad'}">${st.online ? 'LIVE' : 'OFFLINE'}</span></div>`).join('')}</div>
    <div class="sec"><h3>Seismoscopes</h3>${S.scopes.map(sc => `<div class="row"><div>${esc(sc.id)}<div class="m">${esc(sc.name)}</div></div><span class="m">${sc.state === 'on' ? 'Triggered' : sc.state === 'silent' ? 'Silent' : ''}</span><span class="pill ${sc.state === 'on' ? 'ok' : ''}">${sc.state === 'on' ? 'ON' : 'IDLE'}</span></div>`).join('')}</div>`;
}
function timelineTab() {
  return `<div class="sec"><h3>Timeline</h3><ul class="tl">${S.timeline.map(t => `<li><span>${esc(t[0])}</span>${esc(t[1])}</li>`).join('') || '<p class="empty">Press play.</p>'}</ul></div>`;
}
function renderDrawer() {
  $('dbody').innerHTML = { event: eventTab, reports: reportsTab, sensors: sensorsTab, timeline: timelineTab }[tab]();
  $('evTitle').innerHTML = `${esc(S.title)} <em>${esc(S.code)}</em>`;
  $('simBadge').hidden = $('simBadge2').hidden = !S.sim;
}

/* ---------- two-tone WebAudio beep for the analyst notification ---------- */
let actx = null;
function ensureAudio() { try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { /* no audio */ } }
function beep() {
  if (!actx) return;
  try {
    const t = actx.currentTime;
    [880, 1320].forEach((f, k) => {
      const o = actx.createOscillator(), g = actx.createGain(); o.frequency.value = f; o.connect(g); g.connect(actx.destination);
      g.gain.setValueAtTime(0, t + k * .16); g.gain.linearRampToValueAtTime(.08, t + k * .16 + .02); g.gain.exponentialRampToValueAtTime(.0001, t + k * .16 + .25);
      o.start(t + k * .16); o.stop(t + k * .16 + .3);
    });
  } catch (e) { /* no audio */ }
}

/* ---------- start ---------- */
syncScene();
scene.start();
renderStats(); renderUI(); renderDrawer();
$('load').classList.add('gone');
const QS = new URLSearchParams(location.search);
if (QS.has('step')) { const n = Math.max(0, Math.min(5, +QS.get('step') || 0)); elapsed = n * STEP_DUR + .01; goStep(n, true); renderUI(); }
else if (QS.has('play')) { goStep(0); setPlay(true); }
