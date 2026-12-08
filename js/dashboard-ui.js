// Sismo dashboard v3: everything outside the 3D scene (stats, callout, drawer, story player,
// API + WebSocket). Layout and behaviour follow design/dashboard-v3/index.html.
//
// Data: a REST snapshot on load (stations, seismoscopes, quarters, events, reports), then live
// updates from /ws/live. Story mode is played by the backend (/api/demo/play, /api/demo/step);
// the six steps follow the story_step messages it sends. Nothing is ever sent automatically:
// the Approve button is the only thing that calls POST /api/events/{id}/approve.
// API_BASE / WS_BASE come from js/config.js.
import { createScene, mmiColor, REJECTED_COL } from './dashboard3d.js?v=v3.8';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ROMAN = ['—', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
const roman = m => ROMAN[Math.max(0, Math.min(12, Math.round(m || 0)))];
const hex = c => '#' + c.toString(16).padStart(6, '0');
const KX = 111.02, KY = 110.6;
const km = (a, b) => Math.hypot((a.lon - b.lon) * KX, (a.lat - b.lat) * KY);
const BUEA = { lat: 4.167, lon: 9.233 };

/* ---------- the six story steps: labels, camera shots, callout icons ---------- */
const STEPS = [
  { k: 'Station', icon: 'wave', cam: { dist: 50, pol: 52, az: -12 } },
  { k: 'Seismoscopes', icon: 'dot', cam: { dist: 46, pol: 50, az: -28 } },
  { k: 'Citizens', icon: 'ppl', cam: { dist: 36, pol: 56, az: 18 } },
  { k: 'Fusion', icon: 'pin', cam: { dist: 44, pol: 48, az: -36 } },
  { k: 'Score', icon: 'chk', cam: { dist: 54, pol: 52, az: -36, orbit: 1 } },
  { k: 'Notify', icon: 'bell', cam: null },
];
const ICONS = {
  wave: '<path d="M1 9h3l2-6 3 12 2-8 1.5 2H17" fill="none" stroke="#141311" stroke-width="1.8" stroke-linejoin="round"/>',
  dot: '<circle cx="9" cy="9" r="3.2" fill="#141311"/><circle cx="9" cy="9" r="6.5" fill="none" stroke="#141311" stroke-width="1.5"/>',
  ppl: '<circle cx="6" cy="6" r="2.4" fill="#141311"/><circle cx="12.5" cy="6.5" r="2" fill="#141311"/><path d="M1.5 15c.5-3.5 2.4-5 4.5-5s4 1.5 4.5 5zM10.5 15c.3-2.6 1.4-4 3-4s2.8 1.4 3 4z" fill="#141311"/>',
  pin: '<path d="M9 1.5a5.5 5.5 0 0 0-5.5 5.5c0 4 5.5 9.5 5.5 9.5s5.5-5.5 5.5-9.5A5.5 5.5 0 0 0 9 1.5z" fill="#141311"/><circle cx="9" cy="7" r="2" fill="#ece93a"/>',
  chk: '<path d="M3 9.5l4 4 8-9" fill="none" stroke="#141311" stroke-width="2.2"/>',
  bell: '<path d="M9 2a4.5 4.5 0 0 0-4.5 4.5V10L3 12.5h12L13.5 10V6.5A4.5 4.5 0 0 0 9 2zM7 14a2 2 0 0 0 4 0" fill="#141311"/>',
};
const BARS = [['instruments', 'Instruments', 40], ['seismoscopes', 'Seismoscopes', 20], ['citizens', 'Citizens', 30], ['coherence', 'Coherence', 10]];
const SCENARIOS = [['buea_tremor', 'Buea tremor'], ['prank_flood', 'Prank flood'], ['station_down', 'Station down'], ['truck_noise', 'Truck noise']];

/* ---------- data store (filled from the API and /ws/live) ---------- */
const D = {
  stations: new Map(), sites: [], quarters: new Map(), records: new Map(), reports: new Map(), picks: [],
  event: null, notified: null, sim: true,
  story: { active: false, step: 0, text: '', t0: 0, stepT0: 0, pause: 8, highlight: {} },
};
let role = 'analyst', tab = 'event', approveMsg = '';
// Story steps 1-3: fusion is paused in the backend, so there is no score yet
const WAITING = 'Stations only · waiting for more sources';
const waiting = () => !D.event && D.story.active && D.story.step >= 1 && D.story.step <= 3;

/* ---------- API ---------- */
async function api(path, opts = {}) {
  const res = await fetch(API_BASE + path, { ...opts, headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) } });
  if (!res.ok) { const e = new Error(`${res.status} ${path}`); e.status = res.status; throw e; }
  return res.json();
}
const post = path => api(path, { method: 'POST' });
function setOffline(off) { $('offline').hidden = !off; }

/** Load everything once (on start and after each reconnect). */
async function loadSnapshot() {
  const [stations, sites, quarters, events, reports, demo] = await Promise.all([
    api('/api/stations'), api('/api/seismoscopes'), api('/api/quarters'), api('/api/events'),
    api('/api/reports?limit=500'), api('/api/demo/state')]);
  D.stations = new Map(stations.map(s => [s.code, s]));
  D.sites = sites.seismoscopes;
  D.quarters = new Map(quarters.quarters.map(q => [q.name, q]));
  D.reports = new Map(reports.map(r => [r.id, r]));
  D.event = events[0] || null;
  D.records = new Map();
  if (D.event) (await api(`/api/seismoscopes/records?event_id=${D.event.id}`)).forEach(r => D.records.set(r.scope_id, r));
  D.sim = stations.some(s => s.simulated) || reports.some(r => r.simulated);
  if (demo.mode === 'story' && demo.running && !D.story.active) startStoryClock(demo.step);
  scene.setScopes(D.sites.map(s => ({ id: s.scope_id, name: s.name, lat: s.lat, lon: s.lon })));
  refresh();
}

/* ---------- WebSocket ---------- */
let ws = null, wsOpenedOnce = false;
function connect() {
  ws = new WebSocket(WS_BASE + '/ws/live');
  ws.onopen = async () => {
    try { await loadSnapshot(); setOffline(false); } catch (e) { setOffline(true); }
    if (!wsOpenedOnce) { wsOpenedOnce = true; onFirstConnect(); }
  };
  ws.onmessage = e => { const m = JSON.parse(e.data); handle(m.type, m.data); };
  ws.onclose = () => { setOffline(true); setTimeout(connect, 3000); };
}

let pulseT = 0;
function handle(type, d) {
  switch (type) {
    case 'reset':
      D.reports.clear(); D.records.clear(); D.picks = []; D.event = null; D.notified = null; approveMsg = '';
      D.story.active = false; D.story.step = 0; scene.stopPulses(); $('toast').classList.remove('on');
      co.box.classList.remove('on'); coAt = null; orbitOff(); setPlayIcon();
      break;
    case 'station_status': D.stations.set(d.code, d); break;
    case 'pick':
      D.picks.push(d);
      if (!D.event) { scene.pulseStations([d.station_code]); clearTimeout(pulseT); pulseT = setTimeout(() => scene.stopPulses(), 9000); }
      break;
    case 'scope': D.records.set(d.scope_id, d); break;
    case 'report': D.reports.set(d.id, d); break;
    case 'event_upsert': {
      const first = !D.event || D.event.id !== d.id;
      D.event = d; scene.stopPulses();
      if (first && !D.story.active) scene.shot(scene.focus('EPI') || null, STEPS[3].cam, 2.4);
      break;
    }
    case 'story_step': onStoryStep(d); break;
    case 'analyst_notification': D.notified = d; if (d.event) D.event = d.event; showToast(); break;
    default: return;
  }
  refresh();
}

/* ---------- derived numbers ---------- */
const counted = r => r.status !== 'rejected' && r.status !== 'merged';
function reportPos(r) {
  // fused reports carry their quarter centre; spread them a little so columns do not overlap
  const base = r.lat != null ? r : D.quarters.get(r.quarter);
  if (!base) return null;
  const a = (r.id * 2.399) % (2 * Math.PI), rad = .0012 + ((r.id * 7919) % 100) / 100 * .0035;
  return { lat: base.lat + Math.sin(a) * rad, lon: base.lon + Math.cos(a) * rad };
}
function scopeState(id) {
  if (D.records.has(id)) return 'on';
  const silent = (D.event?.evidence_issues || []).some(i => i.kind === 'missing' && (i.refs || []).includes(id));
  return silent ? 'silent' : 'idle';
}
function maxMmi() { return Math.max(0, ...[...D.reports.values()].filter(r => r.status === 'accepted').map(r => r.mmi || 0)); }
function responder() {
  const e = D.event; if (!e || !['probable', 'confirmed'].includes(e.state)) return null;
  const acc = [...D.reports.values()].filter(r => r.status === 'accepted');
  const quarters = [...new Set(acc.map(r => r.quarter).filter(Boolean))];
  const radius = Math.round(Math.max(0, ...acc.map(r => reportPos(r)).filter(Boolean).map(p => km(p, e))));
  const damage = acc.filter(r => r.answers?.damage).length;
  return { quarters, radius, damage, maxMmi: maxMmi() };
}
function whereFromBuea(p) {
  const dy = (p.lat - BUEA.lat) * 111.32, dx = (p.lon - BUEA.lon) * 111.32 * Math.cos(p.lat * Math.PI / 180);
  const d = Math.hypot(dx, dy); if (d < 1) return 'in Buea';
  const pts = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  return `${d.toFixed(1)} km ${pts[Math.floor((((Math.atan2(dx, dy) * 180 / Math.PI) + 360) % 360 + 11.25) / 22.5) % 16]} of Buea`;
}
const evCode = e => (e ? 'EV-' + String(e.id).padStart(4, '0') : '');

/* ---------- 3D scene ---------- */
const scene = await createScene({ canvas: $('gl'), labelsEl: $('labels') });
let lastEpi = '';
function syncScene() {
  scene.setStations([...D.stations.values()].map(s => ({ code: s.code, lat: s.lat, lon: s.lon, online: s.status === 'online' })));
  const step = D.story.active ? D.story.step : 0;
  D.sites.forEach(s => scene.setScopeState(s.scope_id, scopeState(s.scope_id), step === 2));
  scene.setStationHot(step === 1 ? D.story.highlight.code : null);
  // rejected and merged (duplicate) reports are not counted: short grey columns
  scene.setReports([...D.reports.values()].map(r => {
    const p = reportPos(r); return p && { id: r.id, lat: p.lat, lon: p.lon, mmi: r.mmi || 2, ok: counted(r) };
  }).filter(Boolean));
  const e = D.event;
  if (e && e.lat != null) {
    const key = `${e.lat},${e.lon},${e.uncertainty_km},${D.stations.size}`;
    if (key !== lastEpi) { lastEpi = key; scene.setEpicenter(e.lat, e.lon, e.uncertainty_km); }
  }
  const located = !!(e && e.lat != null);
  const focus = D.story.active && (step === 4 || step === 5);
  const byStations = located && e.n_stations > 0; // crowd-only events get the zone but no rings or rays
  scene.setLook({ zone: located ? 1 : 0, rings: byStations ? 1 : 0, dim: located ? (focus ? 1 : .6) : 0, ray: byStations ? .85 : 0 });
}

/* ---------- stats column ---------- */
function statsData() {
  const e = D.event, list = [...D.reports.values()];
  if (role === 'analyst') {
    const live = [...D.stations.values()].filter(s => s.status === 'online').length, mx = maxMmi();
    return [waiting() ? [WAITING, '', 'Confidence', 0, 'wait'] : [e ? e.confidence : '—', '/100', 'Confidence'], [e?.magnitude_est != null ? e.magnitude_est.toFixed(1) : '—', 'M', 'Est. magnitude', 1],
      [e?.depth_km != null ? Math.round(e.depth_km) : '—', 'km', 'Depth'], [D.stations.size ? `${live}/${D.stations.size}` : '—', '', 'Stations live'],
      [D.sites.length ? `${D.records.size}/${D.sites.length}` : '—', '', 'Seismoscopes'], [list.length ? list.filter(counted).length : '—', '', 'Citizen reports'],
      [mx ? roman(mx) : '—', 'MMI', 'Max felt', 1]];
  }
  const r = responder(), al = e?.alert_status;
  return [[al === 'approved' ? 'Approved' : al === 'pending_approval' ? 'Review' : e ? 'Watching' : '—', '', 'Alert status'],
    [r ? r.quarters.length : '—', '', 'Quarters reporting'], [r?.maxMmi ? roman(r.maxMmi) : '—', 'MMI', 'Max felt', 1],
    [r ? r.radius : '—', 'km', 'Felt radius'], [r ? r.damage : '—', '', 'Damage reports'], [al === 'pending_approval' ? 'Now' : '—', '', 'Approval needed']];
}
let lastStats = '';
function renderStats() {
  const html = statsData().map(([v, u, k, pre, cls]) => cls ? `<div class="stat"><div class="v ${cls}">${esc(v)}</div><div class="k">${k}</div></div>` : `<div class="stat"><div class="v">${pre && v !== '—' ? `<u>${u}</u>${esc(v)}` : `${esc(v)}${v !== '—' && u ? `<u>${u}</u>` : ''}`}</div><div class="k">${k}</div></div>`).join('');
  if (html === lastStats) return;
  const old = lastStats; $('stats').innerHTML = html; lastStats = html;
  if (old) [...$('stats').children].forEach(el => el.classList.add('flash'));
}

/* ---------- story player: scrubber, play ring, timer follow the backend's story_step ---------- */
const scrub = $('scrub');
STEPS.forEach((s, i) => {
  const b = document.createElement('button'); b.innerHTML = `<i></i><span>0${i + 1}</span>${s.k}`;
  b.title = 'Steps follow the backend. Click the next step to skip the pause.';
  b.onclick = () => { if (D.story.active && i === D.story.step) post('/api/demo/step').catch(() => {}); };
  scrub.appendChild(b);
});
const fmt = t => { const m = Math.floor(t / 60), s = t % 60; return String(m).padStart(2, '0') + ':' + s.toFixed(2).padStart(5, '0'); };
function startStoryClock(step = 0) { Object.assign(D.story, { active: true, step, t0: performance.now(), stepT0: performance.now() }); setPlayIcon(); requestAnimationFrame(tick); }
function stepFraction() {
  const st = D.story; if (!st.active || !st.step) return 0;
  if (st.step >= 6) return 1;
  return st.pause ? Math.min(.98, (performance.now() - st.stepT0) / (st.pause * 1000)) : .5;
}
function renderUI() {
  const st = D.story, f = stepFraction();
  [...scrub.children].forEach((b, i) => {
    const w = !st.step ? 0 : i < st.step - 1 ? 1 : i === st.step - 1 ? f : 0;
    b.querySelector('i').style.width = (w * 100) + '%'; b.classList.toggle('done', w >= 1); b.classList.toggle('cur', st.active && i === st.step - 1);
  });
  const prog = st.step ? (st.step - 1 + f) / 6 : 0;
  $('prog').style.strokeDashoffset = 169.6 * (1 - prog);
  $('timer').textContent = fmt(st.t0 ? (performance.now() - st.t0) / 1000 : 0);
}
function tick() { renderUI(); if (D.story.active && D.story.step < 6) requestAnimationFrame(tick); }
function setPlayIcon() {
  const running = D.story.active && D.story.step < 6;
  $('icPlay').style.display = running ? 'none' : ''; $('icPause').style.display = running ? '' : 'none';
  $('play').setAttribute('aria-label', running ? 'Next step' : 'Play the Buea tremor (SIMULATED)');
  $('play').title = running ? 'Skip to the next step' : 'Play the Buea tremor story (SIMULATED)';
}
$('play').onclick = async () => {
  ensureAudio();
  try {
    if (D.story.active && D.story.step < 6) await post('/api/demo/step');
    else await post('/api/demo/play'); // the clock starts with the first story_step
  } catch (e) { setOffline(true); }
};
$('reset').onclick = () => post('/api/demo/reset').catch(() => setOffline(true));

let jumpTo = 0; // ?step=N: advance by hand until step N
function onStoryStep(d) {
  if (!D.story.active) startStoryClock(0);
  Object.assign(D.story, { step: d.step, text: d.text, stepT0: performance.now(), pause: d.pause_s, highlight: d.highlight || {} });
  if (d.step >= 6) setTimeout(renderUI, 0);
  setPlayIcon();
  enterStep(d.step - 1, !!jumpTo);
  if (jumpTo && d.step < jumpTo) post('/api/demo/step').catch(() => {});
  else jumpTo = 0;
}

/* ---------- callout: yellow dot + leader line + big number; flips left near the edge ---------- */
let coAt = null, coT = 0;
const co = { dot: $('co-dot'), txt: $('co-txt'), l: $('co-l'), num: $('co-num'), box: $('callout') };
function calloutFor(i) {
  const e = D.event, h = D.story.highlight, total = D.stations.size || 6;
  switch (i) {
    case 0: return { at: h.code, num: String(new Set(D.picks.map(p => p.station_code)).size), unit: '/' + total, lab: `P-wave first at ${h.code || '—'} · stations picked` };
    case 1: return { at: h.scope_id, num: String(D.records.size), unit: '/' + D.sites.length, lab: 'Seismoscopes triggered' };
    case 2: return { at: 'BUEA', num: String(D.reports.size), unit: '', lab: 'Citizen reports received' };
    case 3: return { at: 'EPI', num: e ? '±' + e.uncertainty_km.toFixed(1) : '—', unit: 'km', lab: 'Epicenter zone' };
    case 4: return { at: 'EPI', num: e ? String(e.confidence) : '—', unit: '/100', lab: 'Confidence' };
    default: return { at: 'EPI', num: e ? String(e.confidence) : '—', unit: '', lab: 'Analyst notified · awaiting approval' };
  }
}
function calloutPoint(at) {
  if (at === 'BUEA') return scene.P(4.158, 9.25, .6);
  const p = scene.focus(at); if (!p) return null;
  return p.add({ x: 0, y: at === 'EPI' ? .3 : .8, z: 0 });
}
function updateCallout() {
  const i = D.story.active ? D.story.step - 1 : -1;
  if (i < 0) return;
  const c = calloutFor(i);
  co.num.innerHTML = `${esc(c.num)}${c.unit ? `<u>${esc(c.unit)}</u>` : ''}`; $('co-lab').textContent = c.lab;
  coAt = calloutPoint(c.at); scene.redraw();
}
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

/** A new story step: camera flight, callout, subtitle (the backend's own sentence). */
function enterStep(i, jump) {
  const s = STEPS[i], c = calloutFor(i);
  syncScene();
  const camAt = i === 0 ? c.at : i <= 2 ? 'BUEA' : 'EPI';
  scene.shot(s.cam ? (scene.focus(camAt) || scene.focus('EPI')) : null, s.cam || {}, jump ? 1.4 : 2.4);
  co.dot.innerHTML = `<svg viewBox="0 0 18 18">${ICONS[s.icon]}</svg>`;
  updateCallout();
  co.box.classList.remove('on'); clearTimeout(coT); coT = setTimeout(() => co.box.classList.add('on'), jump ? 500 : 1300);
  if (i < 5) $('toast').classList.remove('on');
}
function orbitOff() { scene.shot(null, {}, 2.2); }

function showToast() {
  const n = D.notified; if (!n) return;
  $('toastT').textContent = `Analyst notified · ${evCode(D.event)} · SIMULATED`;
  const pending = D.event && D.event.id === n.event_id && D.event.alert_status === 'pending_approval';
  $('toastS').textContent = `${String(n.text || '').replace(/ · Review$/, '')}${pending ? ' · public alert needs your approval' : ''}`;
  $('toast').classList.add('on'); beep();
}

/* ---------- role, views, drawer ---------- */
document.querySelectorAll('#role button').forEach(b => b.onclick = () => {
  role = b.dataset.r; document.querySelectorAll('#role button').forEach(x => x.classList.toggle('on', x === b)); refresh();
});
document.querySelectorAll('#views button').forEach(b => b.onclick = () => {
  const k = b.dataset.v; scene.setView(k);
  if (k !== 'home') document.querySelectorAll('#views button').forEach(x => x.classList.toggle('on', x.dataset.v === k));
});
const openTab = t => { tab = t; document.querySelectorAll('#tabs button').forEach(x => x.classList.toggle('on', x.dataset.t === t)); renderDrawer(); };
$('menuBtn').onclick = () => { document.body.classList.add('menu'); renderDrawer(); };
$('closeBtn').onclick = $('scrim').onclick = () => document.body.classList.remove('menu');
$('toastBtn').onclick = () => { $('toast').classList.remove('on'); document.body.classList.add('menu'); openTab('event'); };
document.querySelectorAll('#tabs button').forEach(b => b.onclick = () => openTab(b.dataset.t));
addEventListener('keydown', e => {
  if (e.key === 'Escape') document.body.classList.remove('menu');
  if (e.key === ' ' && e.target === document.body) { e.preventDefault(); $('play').click(); }
});
$('dbody').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.id === 'approveBtn') approve();
  if (b.dataset.scn) { ensureAudio(); post('/api/demo/' + b.dataset.scn).catch(() => setOffline(true)); document.body.classList.remove('menu'); }
});

/** The only way an alert goes out: a person presses Approve. */
// The analyst types the token (the server's ANALYST_TOKEN) and their name once per browser tab;
// both stay in sessionStorage only and go in the X-Analyst-Token header and the request body.
const TOKEN_KEY = 'sismo.analystToken', NAME_KEY = 'sismo.analystName';
async function approve() {
  const e = D.event; if (!e || e.alert_status !== 'pending_approval') return;
  const token = sessionStorage.getItem(TOKEN_KEY) || prompt('Analyst token (ANALYST_TOKEN on the server):');
  if (!token) return;
  const name = sessionStorage.getItem(NAME_KEY) || prompt('Your name, recorded with the approval:') || 'analyst';
  approveMsg = 'Sending approval…'; renderDrawer();
  try {
    const res = await api(`/api/events/${e.id}/approve`, { method: 'POST', headers: { 'X-Analyst-Token': token }, body: JSON.stringify({ analyst: name }) });
    sessionStorage.setItem(TOKEN_KEY, token); sessionStorage.setItem(NAME_KEY, name);
    D.event = { ...D.event, ...res }; approveMsg = '';
  } catch (err) {
    if (err.status === 401) sessionStorage.removeItem(TOKEN_KEY);
    approveMsg = { 401: 'Wrong analyst token.', 503: 'Approval is switched off on the server (ANALYST_TOKEN is not set).',
      409: 'No alert is waiting for approval.' }[err.status] || `Approval failed (${err.status || 'no connection'}).`;
    approveMsg += ' Nothing was sent.';
  }
  refresh();
}
const approvedNote = e => `Approved by ${esc(e.approved_by || 'analyst')} at ${new Date(e.approved_ms).toISOString().slice(11, 16)} UTC.`
  + (e.alert_sms ? `<br><span class="sim">SANDBOX</span> Alert SMS: ${esc(e.alert_sms.replace(/^SANDBOX · /, ''))}` : '');

const STATE_LABEL = { candidate: 'CANDIDATE', probable: 'PROBABLE', confirmed: 'CONFIRMED', unverified_crowd: 'UNVERIFIED CROWD', noise: 'NOISE' };
function eventTab() {
  const e = D.event, sim = D.sim ? ' <span class="sim">SIMULATED</span>' : '';
  if (role === 'responder') {
    const r = responder(), al = e?.alert_status;
    const brief = r ? `<div class="brief"><p><b>${e.state === 'confirmed' ? 'Confirmed' : 'Probable'} earthquake felt ${esc(whereFromBuea(e))}</b>, on the flank of Mount Cameroon. Depth about ${Math.round(e.depth_km)} km, magnitude about ${e.magnitude_est?.toFixed(1)} (approximate).</p>
      <p>Shaking up to <b>intensity ${roman(r.maxMmi)}</b> reported from ${r.quarters.length} quarters: ${esc(r.quarters.slice(0, 6).join(', '))}${r.quarters.length > 6 ? '…' : ''}. ${r.damage ? `<b>${r.damage} damage reports.</b>` : 'No damage reported so far.'}</p>
      ${(e.evidence_issues || [])[0] ? `<p>Open question: ${esc(e.evidence_issues[0].text)}.</p>` : ''}</div>` : '<p class="empty">The brief appears once Sismo has located a probable or confirmed event.</p>';
    return `<div class="sec"><h3>Responder brief${sim}</h3>${brief}</div>
      <div class="sec"><h3>Public alert</h3><button class="cta" disabled>${al === 'pending_approval' ? 'Waiting for analyst approval' : al === 'approved' ? 'Alert approved by analyst' : 'Not ready'}</button><p class="note">${al === 'approved' ? approvedNote(e) + '<br>' : ''}Sismo never sends a public alert on its own. An analyst must approve it first.</p></div>`;
  }
  const b = e?.breakdown || {};
  const head = e ? `${e.confidence}<u>/100</u><span class="state">${STATE_LABEL[e.state] || esc(String(e.state).toUpperCase())}</span>`
    : waiting() ? `<span class="wait">${WAITING}</span>` : '—<u>/100</u>';
  const sub = e ? `${esc(whereFromBuea(e))} · depth ${Math.round(e.depth_km)} km · M ${e.magnitude_est?.toFixed(1)} (approx.) · zone ±${e.uncertainty_km?.toFixed(1)} km`
    : D.story.active ? esc(D.story.text) : 'No event yet. Press play to run the Buea tremor scenario.';
  const why = (e?.score_history || []).map(h => `<li><b>${h.delta >= 0 ? '+' : ''}${h.delta}</b>${esc(h.reason)}</li>`).join('');
  const gaps = (e?.evidence_issues || []).map(i => `<li class="${i.kind === 'missing' ? 'warn' : ''}"><b></b>${esc(i.text)}</li>`).join('');
  const al = e?.alert_status;
  return `<div class="sec"><h3>Event ${esc(evCode(e))}${sim}</h3><div class="big">${head}</div><p class="note">${sub}</p></div>
    <div class="sec"><h3>Why this score</h3>${BARS.map(([k, n, mx]) => { const v = b[k] || 0; return `<div class="bar"><div class="r"><span>${n}</span><b>${v}<u> / ${mx}</u></b></div><div class="tr"><i style="width:${Math.min(100, v / mx * 100)}%"></i></div></div>`; }).join('')}
    <ul class="why">${why}</ul></div>
    <div class="sec"><h3>Gaps &amp; conflicts</h3><ul class="gap">${gaps || `<li class="empty" style="border:0">${e ? 'None found.' : 'Nothing yet.'}</li>`}</ul></div>
    <div class="sec"><button class="cta" id="approveBtn" ${al === 'pending_approval' && !approveMsg.startsWith('Sending') ? '' : 'disabled'}>${al === 'pending_approval' ? 'Approve public alert' : al === 'approved' ? 'Alert approved by analyst' : 'Approval opens at notification'}</button>
    <p class="note">${approveMsg ? esc(approveMsg) + '<br>' : ''}${al === 'approved' ? approvedNote(e) + '<br>' : ''}Human-approved only. Nothing is sent automatically.</p></div>`;
}
function reportsTab() {
  const list = [...D.reports.values()], ok = list.filter(r => r.status === 'accepted').length, bad = list.filter(r => r.status === 'rejected').length;
  const rank = { accepted: 0, pending: 1, flagged: 2, merged: 3, rejected: 4 };
  const rows = list.sort((a, b) => (rank[a.status] - rank[b.status]) || ((b.mmi || 0) - (a.mmi || 0))).map(r => {
    const col = counted(r) ? mmiColor(r.mmi) : REJECTED_COL;
    const pill = { accepted: ['ok', 'OK'], rejected: ['bad', 'REJECTED'], merged: ['', 'MERGED'], flagged: ['', 'FLAGGED'], pending: ['', 'PENDING'] }[r.status] || ['', r.status];
    const note = (r.reason || `${String(r.source).toUpperCase()} · phone hash ··${String(r.phone_hash || '').slice(-4)}`) + (r.simulated ? ' · SIMULATED' : '');
    return `<div class="row"><div><span class="sw" style="background:${hex(col)}"></span>${esc(r.quarter || '—')}<div class="m">${esc(note)}</div></div><span class="m">${r.mmi ? roman(r.mmi) : '—'}</span><span class="pill ${pill[0]}">${pill[1]}</span></div>`;
  }).join('');
  return `<div class="sec"><h3>Citizen reports · ${ok} accepted · ${bad} rejected${list.length && list.every(r => r.simulated) ? ' <span class="sim">SIMULATED</span>' : ''}</h3>${rows || '<p class="empty">No reports yet.</p>'}</div>`;
}
function sensorsTab() {
  const picked = new Set(D.picks.map(p => p.station_code));
  return `<div class="sec"><h3>Seismic stations${D.sim ? ' <span class="sim">SIMULATED</span>' : ''}</h3>${[...D.stations.values()].map(st => `<div class="row"><div>${esc(st.code)} · ${esc(st.name)}<div class="m">${st.lat.toFixed(3)}°N ${st.lon.toFixed(3)}°E · approx.</div></div><span class="m">${picked.has(st.code) ? 'P-pick' : ''}</span><span class="pill ${st.status === 'online' ? 'ok' : 'bad'}">${st.status === 'online' ? 'LIVE' : 'OFFLINE'}</span></div>`).join('') || '<p class="empty">No stations loaded.</p>'}</div>
    <div class="sec"><h3>Seismoscopes</h3>${D.sites.map(sc => { const st = scopeState(sc.scope_id), r = D.records.get(sc.scope_id);
      return `<div class="row"><div>${esc(sc.scope_id)}<div class="m">${esc(sc.name)}${r ? ` · ${r.peak_displacement_mm} mm` : ''}</div></div><span class="m">${st === 'on' ? 'Triggered' : st === 'silent' ? 'Silent' : ''}</span><span class="pill ${st === 'on' ? 'ok' : ''}">${st === 'on' ? 'ON' : 'IDLE'}</span></div>`; }).join('')}</div>
    <div class="sec"><h3>Demo scenarios <span class="sim">SIMULATED</span></h3>${SCENARIOS.map(([k, n]) => `<div class="row"><div>${n}<div class="m">${k} · resets the database first</div></div><span></span><button class="pill ok" data-scn="${k}">RUN</button></div>`).join('')}</div>`;
}
function timelineTab() {
  const T = [];
  const picks = [...D.picks].filter(p => p.phase === 'P').sort((a, b) => a.arrival_ms - b.arrival_ms);
  if (picks[0]) T.push([picks[0].arrival_ms, `Station ${picks[0].station_code} picks the P-wave`]);
  if (picks.length > 1) T.push([picks[picks.length - 1].arrival_ms, `${new Set(picks.map(p => p.station_code)).size} stations have picked the P-wave`]);
  [...D.records.values()].forEach(r => T.push([r.recorded_ms, `${r.scope_id} ${r.name || ''} triggers · ${r.peak_displacement_mm} mm`]));
  const reps = [...D.reports.values()].sort((a, b) => a.received_ms - b.received_ms);
  if (reps[0]) T.push([reps[0].received_ms, `First felt report (${reps[0].quarter || 'unknown quarter'})`]);
  reps.filter(r => r.status === 'rejected').forEach(r => T.push([r.received_ms, `Report from ${r.quarter} rejected: ${r.reason}`]));
  (D.event?.score_history || []).forEach(h => T.push([h.ms, `Confidence ${h.score} (${h.delta >= 0 ? '+' : ''}${h.delta} ${h.component})`]));
  if (D.notified && D.event) T.push([D.event.updated_ms, 'Analyst notified · waiting for approval']);
  T.sort((a, b) => a[0] - b[0]);
  const t0 = D.event?.origin_ms || T[0]?.[0] || 0;
  const f = ms => { const s = (ms - t0) / 1000; return (s < 0 ? '−' : '') + fmt(Math.abs(s)).slice(0, 7); };
  return `<div class="sec"><h3>Timeline${D.event ? ' · from origin time' : ''}</h3><ul class="tl">${T.map(t => `<li><span>${f(t[0])}</span>${esc(t[1])}</li>`).join('') || '<p class="empty">Nothing yet. Press play.</p>'}</ul></div>`;
}
function renderDrawer() {
  if (document.body.classList.contains('menu')) {
    const body = $('dbody'), top = body.scrollTop;
    body.innerHTML = { event: eventTab, reports: reportsTab, sensors: sensorsTab, timeline: timelineTab }[tab]();
    body.scrollTop = top;
  }
  const e = D.event;
  const name = !e ? '' : e.state === 'unverified_crowd' ? 'Unverified reports' : e.lat != null && km(e, BUEA) < 20 ? 'Buea tremor' : 'Tremor';
  $('evTitle').innerHTML = e ? `${name} <em>${esc(evCode(e))}</em>`
    : `Mount Cameroon <em>${D.story.active ? 'Buea tremor' : 'no event'}</em>`;
  $('subt').textContent = D.story.active && D.story.step ? `Step ${D.story.step}/6 · ${D.story.text}`
    : e ? `${whereFromBuea(e)} · ${STATE_LABEL[e.state] || e.state} · ${e.confidence}/100${D.sim ? ' · SIMULATED' : ''}`
      : 'Simulated scenario · Press play';
  $('simBadge').hidden = $('simBadge2').hidden = !D.sim;
}

/* ---------- batch every update into one repaint ---------- */
let queued = false;
function refresh() {
  if (queued) return; queued = true;
  const run = () => { if (!queued) return; queued = false; syncScene(); renderStats(); renderUI(); renderDrawer(); updateCallout(); };
  requestAnimationFrame(run); setTimeout(run, 250); // the timer keeps numbers current in a background tab (no rAF there)
}

/* ---------- two-tone WebAudio beep for the analyst notification ---------- */
let actx = null;
function ensureAudio() { try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === 'suspended') actx.resume(); } catch (e) { /* no audio */ } }
addEventListener('pointerdown', ensureAudio, { once: true });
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
const QS = new URLSearchParams(location.search);
function onFirstConnect() {
  if (QS.has('step')) { jumpTo = Math.max(1, Math.min(6, (+QS.get('step') || 0) + 1)); post('/api/demo/step').catch(() => {}); }
  else if (QS.has('play')) post('/api/demo/play').catch(() => {});
  if (QS.has('step') || QS.has('play')) history.replaceState(null, '', location.pathname);
}
scene.start();
setPlayIcon(); renderStats(); renderUI(); renderDrawer();
$('load').classList.add('gone');
try { await loadSnapshot(); } catch (e) { setOffline(true); }
connect();
