// Sismo dashboard v3: the Three.js scene (terrain block, markers, shader overlays, camera).
// Matches design/dashboard-v3/index.html. It holds no data of its own: dashboard-ui.js feeds it
// stations, seismoscopes, reports and the event through the functions returned by createScene().
//
// Units: 1 scene unit = 1 km. x = (lon - centre) * 111.02, z = -(lat - centre) * 110.6,
// y = height_m / 1000 * 1.8 (vertical exaggeration). Bounding box must match tools/make_dem.py.
import * as THREE from 'three';
import { OrbitControls } from '../vendor/OrbitControls.js';

THREE.ColorManagement.enabled = false; // colours are authored as-is

export const LON0 = 8.94, LON1 = 9.46, LAT0 = 3.97, LAT1 = 4.42;
const LONC = (LON0 + LON1) / 2, LATC = (LAT0 + LAT1) / 2;
const KX = 111.32 * Math.cos(4.2 * Math.PI / 180), KY = 110.6;
const W = (LON1 - LON0) * KX, D = (LAT1 - LAT0) * KY, EX = 1.8, BASE = -2.4;
const X = lon => (lon - LONC) * KX, Z = lat => -(lat - LATC) * KY;
const MAX_ST = 6; // the shader holds 6 station pulses (uSt[6])

// Geography labels (real places, not sensor data).
const TOWNS = [['Buea', 4.155, 9.241, 1], ['Limbe', 4.016, 9.206, 1], ['Tiko', 4.075, 9.36], ['Muyuka', 4.29, 9.41],
  ['Mutengene', 4.093, 9.312], ['Idenau', 4.24, 8.99], ['Molyko', 4.152, 9.286]];
const SUMMIT = [4.2167, 9.1725];

export const MMI_COL = { 2: 0xffe08a, 3: 0xffb020, 4: 0xff7a2e, 5: 0xff3b1f };
export const REJECTED_COL = 0x6e6a60;
export const mmiColor = mmi => MMI_COL[Math.max(2, Math.min(5, Math.round(mmi || 2)))];

const ease = t => (t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const loadImg = src => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
const DEM_W = 520, DEM_H = 450; // dem.bin grid (tools/make_dem_bin.ps1)
const loadBin = src => fetch(src).then(r => { if (!r.ok) throw new Error(`${src}: HTTP ${r.status}`); return r.arrayBuffer(); })
  .then(b => { if (b.byteLength !== DEM_W * DEM_H * 2) throw new Error(`${src}: ${b.byteLength} bytes, expected ${DEM_W * DEM_H * 2}`); return b; });

const VERT = `varying vec2 vUv;varying vec3 vW;varying vec3 vN;
void main(){vUv=uv;vec4 w=modelMatrix*vec4(position,1.);vW=w.xyz;vN=normalize(normal);gl_Position=projectionMatrix*viewMatrix*w;}`;
// uZone: lime outline of the epicenter zone; uZoneR: its semi-axes in km; uDim: darkens outside it;
// uRings: red rings expanding from the epicenter; uSt[i] = (x, z, start time, strength) gold pulses.
const FRAG = `uniform sampler2D map;uniform float uTime,uZone,uRings,uDim;uniform vec2 uEpi,uZoneR;uniform vec4 uSt[6];uniform vec3 uL;
varying vec2 vUv;varying vec3 vW;varying vec3 vN;
void main(){
 vec3 c=texture2D(map,vUv).rgb;
 float d=max(dot(normalize(vN),uL),0.);
 c*=0.6+0.75*d;
 vec2 p=vW.xz-uEpi;
 float ca=cos(.7),sa=sin(.7);vec2 q=vec2(ca*p.x-sa*p.y,sa*p.x+ca*p.y);
 float ang=atan(q.y,q.x);
 float e=length(q/uZoneR)*(1.+.07*sin(ang*5.+1.)+.04*sin(ang*11.+2.3)+.025*sin(ang*19.));
 float dist=abs(e-1.)*2.1;
 vec3 lime=vec3(.92,.97,.48);
 c=mix(c,c*.5,uDim*smoothstep(1.05,1.9,e));
 c+=lime*(exp(-pow(dist/.055,2.))*1.25+exp(-dist/.4)*.22)*uZone;
 c+=lime*.035*uZone*step(e,1.);
 float r=length(p);
 for(int i=0;i<3;i++){float t=fract(uTime*.26+float(i)/3.);float R=.4+t*7.;c+=vec3(1.,.27,.1)*exp(-pow((r-R)/.16,2.))*(1.-t)*1.1*uRings;}
 c+=vec3(1.,.32,.1)*exp(-r*r/.22)*1.5*uRings;
 for(int i=0;i<6;i++){vec4 s=uSt[i];if(s.w>0.){float dd=length(vW.xz-s.xy);float t=fract((uTime-s.z)*.55);float R=t*3.;c+=vec3(.95,.8,.36)*exp(-pow((dd-R)/.06,2.))*(1.-t)*.8*s.w;}}
 gl_FragColor=vec4(c,1.);
}`;

export async function createScene({ canvas, labelsEl, demUrl = 'assets/terrain/dem.bin', reliefUrl = 'assets/terrain/relief.jpg' }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 1, 0.5, 600);
  const controls = new OrbitControls(camera, canvas);
  Object.assign(controls, { enableDamping: true, dampingFactor: .08, maxPolarAngle: Math.PI * .47, minDistance: 8,
    maxDistance: 140, enablePan: true, screenSpacePanning: false, rotateSpeed: .6, zoomSpeed: .8 });

  /* ---------- terrain heights from dem.bin: Uint16 metres, 520x450, north row first ----------
     Read with fetch, not a canvas, so browser anti-fingerprinting noise cannot change them. */
  const [demBuf, relImg] = await Promise.all([loadBin(demUrl), loadImg(reliefUrl)]);
  const GW = DEM_W, GH = DEM_H, M = new Uint16Array(demBuf), HM = new Float32Array(GW * GH);
  for (let i = 0; i < GW * GH; i++) HM[i] = M[i] / 1000 * EX;
  function hAt(x, z) { // bilinear height at a world point
    const u = (x / W + .5) * (GW - 1), v = (z / D + .5) * (GH - 1);
    const i = Math.max(0, Math.min(GW - 2, Math.floor(u))), j = Math.max(0, Math.min(GH - 2, Math.floor(v)));
    const fu = Math.min(1, Math.max(0, u - i)), fv = Math.min(1, Math.max(0, v - j));
    const a = HM[j * GW + i], b = HM[j * GW + i + 1], c = HM[(j + 1) * GW + i], d = HM[(j + 1) * GW + i + 1];
    return a * (1 - fu) * (1 - fv) + b * fu * (1 - fv) + c * (1 - fu) * fv + d * fu * fv;
  }
  const P = (lat, lon, lift = 0) => { const x = X(lon), z = Z(lat); return new THREE.Vector3(x, hAt(x, z) + lift, z); };

  const geo = new THREE.PlaneGeometry(W, D, GW - 1, GH - 1); geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) pos.setY(j * GW + i, HM[j * GW + i]); // row 0 = north
  geo.computeVertexNormals();
  { // sanity check: expect min 0 and max about 7.2 (4000 m * 1.8 / 1000); mesh must match the decoded grid
    let mn = Infinity, mx = -Infinity, gmx = -Infinity, jumps = 0;
    for (let i = 0; i < GW * GH; i++) { mn = Math.min(mn, HM[i]); mx = Math.max(mx, HM[i]); gmx = Math.max(gmx, pos.getY(i));
      if (i % GW < GW - 1 && Math.abs(HM[i + 1] - HM[i]) > .9) jumps++; }
    console.log(`[terrain] dem ${GW}x${GH}, height units min ${mn.toFixed(2)} max ${mx.toFixed(2)} (mesh max ${gmx.toFixed(2)}), jumps >500 m: ${jumps}`);
    if (mx > 8 || jumps > 50) console.warn('[terrain] dem.bin looks wrong (expected max ~7.2 and no jumps).');
  }
  const tex = new THREE.Texture(relImg); tex.needsUpdate = true; tex.colorSpace = THREE.NoColorSpace;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const U = { map: { value: tex }, uTime: { value: 0 }, uEpi: { value: new THREE.Vector2(0, 0) }, uZoneR: { value: new THREE.Vector2(2.6, 1.8) },
    uZone: { value: 0 }, uRings: { value: 0 }, uDim: { value: 0 },
    uSt: { value: Array.from({ length: MAX_ST }, () => new THREE.Vector4(0, 0, 0, 0)) },
    uL: { value: new THREE.Vector3(-.55, .75, -.35).normalize() } };
  scene.add(new THREE.Mesh(geo, new THREE.ShaderMaterial({ uniforms: U, vertexShader: VERT, fragmentShader: FRAG })));

  /* ---------- diorama block: side walls, strata lines, rim, soft shadow ---------- */
  const hw = W / 2, hd = D / 2, N = 200;
  const lin = (a, b) => Array.from({ length: N + 1 }, (_, k) => [a[0] + (b[0] - a[0]) * k / N, a[1] + (b[1] - a[1]) * k / N]);
  const corners = [[-hw, hd], [hw, hd], [hw, -hd], [-hw, -hd], [-hw, hd]];
  function sideStrip(pts) {
    const g = new THREE.BufferGeometry(), v = [], col = [], idx = [];
    pts.forEach(([x, z]) => { const h = hAt(x, z); v.push(x, h, z, x, BASE, z);
      const t = .11 + Math.min(h, 3) * .02; col.push(t * 1.05, t, t * .9, .06, .058, .052); });
    for (let i = 0; i < pts.length - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx); return g;
  }
  const sideMat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
  for (let k = 0; k < 4; k++) scene.add(new THREE.Mesh(sideStrip(lin(corners[k], corners[k + 1])), sideMat));
  const strataMat = new THREE.LineBasicMaterial({ color: 0x3b3832, transparent: true, opacity: .5 });
  for (let y = -0.6; y > BASE; y -= 0.6)
    scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(corners.map(([x, z]) => new THREE.Vector3(x * 1.0005, y, z * 1.0005))), strataMat));
  const rim = [];
  for (let k = 0; k < 4; k++) lin(corners[k], corners[k + 1]).forEach(([x, z]) => rim.push(new THREE.Vector3(x, hAt(x, z) + .01, z)));
  scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(rim), new THREE.LineBasicMaterial({ color: 0x6b665a, transparent: true, opacity: .6 })));
  {
    const sc = document.createElement('canvas'); sc.width = sc.height = 128; const g = sc.getContext('2d');
    const gr = g.createRadialGradient(64, 64, 10, 64, 64, 64); gr.addColorStop(0, 'rgba(0,0,0,.55)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(W * 1.5, D * 1.6), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sc), transparent: true, depthWrite: false }));
    m.rotation.x = -Math.PI / 2; m.position.y = BASE - .02; scene.add(m);
  }

  /* ---------- HTML labels, positioned on each rendered frame ---------- */
  const labels = [];
  function addLabel(html, cls, v3) {
    const el = document.createElement('div'); el.className = 'lbl ' + cls; el.innerHTML = html; labelsEl.appendChild(el);
    const o = { el, v: v3 }; labels.push(o); return o;
  }
  function dropLabel(o) { o.el.remove(); labels.splice(labels.indexOf(o), 1); }
  TOWNS.forEach(t => addLabel(t[0], 'town' + (t[3] ? ' big' : ''), P(t[1], t[2], .15)));
  { const s = P(...SUMMIT); addLabel('<b>4,040 m</b>Fako summit', 'peak', new THREE.Vector3(s.x, s.y + .9, s.z)); }

  /* ---------- stations (gold boxes), seismoscopes (cylinders) ---------- */
  const stations = new Map(); // code -> {mesh, lbl, slot, online}
  const stGeo = new THREE.BoxGeometry(.32, .9, .32);
  function setStations(list) {
    for (const [code, s] of stations) if (!list.some(x => x.code === code)) { scene.remove(s.mesh); dropLabel(s.lbl); stations.delete(code); }
    list.forEach(st => {
      let s = stations.get(st.code);
      if (!s) {
        const mesh = new THREE.Mesh(stGeo, new THREE.MeshBasicMaterial({ color: 0xd6aa48 }));
        const p = P(st.lat, st.lon); mesh.position.set(p.x, p.y + .45, p.z); scene.add(mesh);
        const lbl = addLabel('<i></i>' + st.code, 'st', mesh.position.clone().add(new THREE.Vector3(0, .5, 0)));
        s = { mesh, lbl, slot: -1 }; stations.set(st.code, s);
      }
      setStationOnline(st.code, st.online !== false);
    });
    [...stations.values()].forEach((s, i) => { s.slot = i < MAX_ST ? i : -1; if (s.slot >= 0) U.uSt.value[i].set(s.mesh.position.x, s.mesh.position.z, 0, 0); });
    need = true;
  }
  function setStationOnline(code, online) {
    const s = stations.get(code); if (!s) return;
    s.online = online; s.mesh.material.color.set(online ? 0xd6aa48 : 0x4a4740); s.lbl.el.classList.toggle('off', !online); need = true;
  }
  function setStationHot(code) { for (const [c, s] of stations) s.lbl.el.classList.toggle('hot', c === code); }
  /** Gold rings spreading from each station, staggered, until stopPulses(). */
  function pulseStations(codes) {
    codes.forEach((code, k) => { const s = stations.get(code); if (s && s.slot >= 0 && s.online) { const u = U.uSt.value[s.slot]; u.w = 1; u.z = U.uTime.value + k * .35; } });
  }
  function stopPulses() { U.uSt.value.forEach(u => { u.w = 0; }); }

  const scopes = new Map(); // id -> {mesh, lbl}
  const scGeo = new THREE.CylinderGeometry(.16, .16, .5, 16);
  function setScopes(list) {
    for (const [id, s] of scopes) if (!list.some(x => x.id === id)) { scene.remove(s.mesh); dropLabel(s.lbl); scopes.delete(id); }
    list.forEach(sc => {
      if (scopes.has(sc.id)) return;
      const mesh = new THREE.Mesh(scGeo, new THREE.MeshBasicMaterial({ color: 0x8a7a52 }));
      const p = P(sc.lat, sc.lon); mesh.position.set(p.x, p.y + .25, p.z); scene.add(mesh);
      const lbl = addLabel('<i></i>' + sc.id, 'st sc', mesh.position.clone().add(new THREE.Vector3(0, .3, 0)));
      lbl.el.style.opacity = .55; lbl.el.title = sc.name || '';
      scopes.set(sc.id, { mesh, lbl });
    });
    need = true;
  }
  /** state: 'idle' (not yet relevant), 'on' (triggered), 'silent' (expected, did not trigger). */
  function setScopeState(id, state, hot = false) {
    const s = scopes.get(id); if (!s) return;
    s.mesh.material.color.set(state === 'on' ? 0xece93a : state === 'silent' ? 0x4a4740 : 0x8a7a52);
    s.lbl.el.style.opacity = state === 'idle' ? .55 : 1;
    s.lbl.el.classList.toggle('hot', state === 'on' && hot);
    s.lbl.el.classList.toggle('off', state === 'silent');
    need = true;
  }

  /* ---------- citizen reports: one InstancedMesh of columns, scale 0 when hidden ---------- */
  const repGeo = new THREE.BoxGeometry(.11, 1, .11); repGeo.translate(0, .5, 0);
  const repMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: .95 });
  let reps = null, cap = 0;
  const repList = [], repById = new Map();
  const dummy = new THREE.Object3D(), col = new THREE.Color();
  function ensureCapacity(n) {
    if (n <= cap) return;
    const old = reps; cap = Math.max(256, cap * 2, n);
    reps = new THREE.InstancedMesh(repGeo, repMat, cap); reps.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    dummy.scale.set(0, 0, 0); dummy.updateMatrix();
    for (let i = 0; i < cap; i++) { reps.setMatrixAt(i, dummy.matrix); reps.setColorAt(i, col.set(0)); }
    repList.forEach((r, i) => { r.g = -1; reps.setColorAt(i, col.set(r.color)); }); // g=-1 forces a matrix rewrite
    if (old) { scene.remove(old); old.dispose(); }
    scene.add(reps);
  }
  /**
   * Show these reports as columns: height = MMI * 0.42 km, coloured by MMI; rejected ones are short and grey.
   * Reports missing from the list shrink away. Each item: {id, lat, lon, mmi, ok}.
   */
  function setReports(list) {
    const keep = new Set();
    list.forEach(r => {
      keep.add(r.id);
      let o = repById.get(r.id);
      if (!o) { o = { id: r.id, g: 0, i: repList.length }; repList.push(o); repById.set(r.id, o); ensureCapacity(repList.length); }
      o.p = P(r.lat, r.lon); o.h = r.ok ? Math.max(2, r.mmi || 2) * .42 : .35; o.tg = 1;
      o.color = r.ok ? mmiColor(r.mmi) : REJECTED_COL;
      reps.setColorAt(o.i, col.set(o.color)); reps.instanceColor.needsUpdate = true;
    });
    repList.forEach(o => { if (!keep.has(o.id)) o.tg = 0; });
    need = true;
  }

  /* ---------- event: zone (shader), rings, rays to stations, beacon ---------- */
  const rayMat = new THREE.LineDashedMaterial({ color: 0xece93a, dashSize: .45, gapSize: .3, transparent: true, opacity: 0 });
  const rays = new THREE.Group(); scene.add(rays);
  const beacon = new THREE.Mesh(new THREE.CylinderGeometry(.04, .04, 6, 8),
    new THREE.MeshBasicMaterial({ color: 0xff4a24, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
  scene.add(beacon);
  let epiP = P(4.192, 9.205, .05);
  /** Move the zone to the epicenter; unc_km is the uncertainty radius (the zone is an ellipse around it). */
  function setEpicenter(lat, lon, uncKm = 2.1) {
    epiP = P(lat, lon, .05);
    U.uEpi.value.set(epiP.x, epiP.z);
    const r = Math.max(.6, uncKm || 2.1); U.uZoneR.value.set(r * 1.24, r * .86);
    beacon.position.set(epiP.x, epiP.y + 3, epiP.z);
    rays.children.forEach(l => l.geometry.dispose()); rays.clear();
    for (const s of stations.values()) {
      if (!s.online) continue;
      const a = s.mesh.position.clone().add(new THREE.Vector3(0, .45, 0)), pts = [];
      for (let k = 0; k <= 48; k++) { const t = k / 48; const v = a.clone().lerp(epiP, t); v.y = Math.max(v.y, hAt(v.x, v.z)) + Math.sin(Math.PI * t) * 2.2 + .2 * (1 - t); pts.push(v); }
      const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), rayMat); l.computeLineDistances(); rays.add(l);
    }
    need = true;
  }
  const anim = { zone: 0, rings: 0, dim: 0, ray: 0 }, target = { ...anim };
  /** Fade the overlays toward these values (0-1): zone outline, red rings, outside dimming, rays. */
  function setLook(v) { Object.assign(target, v); }

  /* ---------- camera ---------- */
  let tween = null, orbit = false, topView = false, need = true;
  const HOME = new THREE.Vector3(0, .6, 1.5);
  const sph = (t, dist, pol, az) => { const p = pol * Math.PI / 180, a = az * Math.PI / 180;
    return new THREE.Vector3(t.x + dist * Math.sin(p) * Math.sin(a), t.y + dist * Math.cos(p), t.z + dist * Math.sin(p) * Math.cos(a)); };
  const homeDist = () => (innerWidth < 760 ? 92 : innerWidth < 1100 ? 80 : 70);
  function flyTo(t, dist, pol, az, dur = 2.2) {
    tween = { t0: performance.now(), dur: dur * 1000, fT: controls.target.clone(), tT: t.clone(), fP: camera.position.clone(), tP: sph(t, dist, pol, az) };
  }
  function home(d = 2.2) { if (topView) flyTo(HOME, homeDist() * 1.05, .5, 0, d); else flyTo(HOME, homeDist(), 56, -18, d); }
  /** Story camera: fly to a focus point, or straight down when the top view is on. */
  function shot(t, { dist, pol, az, orbit: o } = {}, dur = 2.4) {
    orbit = !!o;
    if (!t) { home(2.6); return; }
    if (topView) flyTo(t, dist * 1.4, .5, 0, dur);
    else flyTo(t, dist * (innerWidth < 760 ? 1.35 : 1), pol, az, dur);
  }
  function setView(k) {
    if (k === 'home') { home(); return; }
    topView = k === 'top';
    home();
  }
  controls.addEventListener('start', () => { tween = null; orbit = false; });
  controls.addEventListener('change', () => { need = true; });

  function resize() {
    const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false); camera.aspect = w / h;
    camera.fov = w < 760 ? 44 : 32; camera.updateProjectionMatrix(); need = true;
  }
  addEventListener('resize', resize);

  /* ---------- render loop: on demand; animated-only frames capped at ~30 fps ---------- */
  const v = new THREE.Vector3();
  const project = v3 => { v.copy(v3).project(camera); return [(v.x * .5 + .5) * innerWidth, (-v.y * .5 + .5) * innerHeight, v.z]; };
  const renderHooks = [];
  let last = performance.now(), acc = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(.05, (now - last) / 1000); last = now;
    let active = false;
    if (tween) {
      const k = Math.min(1, (now - tween.t0) / tween.dur), e = ease(k);
      controls.target.lerpVectors(tween.fT, tween.tT, e); camera.position.lerpVectors(tween.fP, tween.tP, e);
      if (k >= 1) tween = null; active = true;
    } else if (orbit && !topView) {
      const off = camera.position.clone().sub(controls.target); off.applyAxisAngle(new THREE.Vector3(0, 1, 0), dt * .12);
      camera.position.copy(controls.target).add(off); active = true;
    }
    for (const k in anim) { const n = anim[k] + (target[k] - anim[k]) * Math.min(1, dt * 2.2); if (Math.abs(n - anim[k]) > 1e-4) { anim[k] = n; active = true; } }
    U.uZone.value = anim.zone; U.uRings.value = anim.rings; U.uDim.value = anim.dim; rayMat.opacity = anim.ray; beacon.material.opacity = anim.rings * .55;
    let repDirty = false;
    repList.forEach((r, i) => {
      if (r.g >= 0 && Math.abs(r.g - r.tg) <= .002) return;
      if (r.g < 0) r.g = 0;
      else r.g = r.tg > r.g ? Math.min(r.tg, r.g + dt * (.6 + ((i * 37) % 10) / 12)) : Math.max(0, r.g - dt * 2);
      const hgt = r.h * ease(Math.min(1, r.g));
      dummy.position.copy(r.p); if (hgt < .002) dummy.scale.set(0, 0, 0); else dummy.scale.set(1, hgt, 1);
      dummy.updateMatrix(); reps.setMatrixAt(r.i, dummy.matrix); repDirty = true;
    });
    if (repDirty) { reps.instanceMatrix.needsUpdate = true; active = true; }
    const pulses = anim.rings > .01 || anim.ray > .01 || U.uSt.value.some(s => s.w > 0);
    U.uTime.value += dt;
    if (controls.update()) active = true;
    if (!(active || need || pulses)) return;
    acc += dt; if (!active && !need && acc < 1 / 31) return;
    acc = 0; need = false;
    renderer.render(scene, camera);
    for (const o of labels) {
      const [x, y, z] = project(o.v);
      if (z > 1 || x < -60 || x > innerWidth + 60 || y < 70 || y > innerHeight - 80 || (innerWidth > 760 && x < 190)) { o.el.style.visibility = 'hidden'; continue; }
      o.el.style.visibility = ''; o.el.style.left = x + 'px'; o.el.style.top = y + 'px';
    }
    renderHooks.forEach(fn => fn(project));
  }

  /** Named focus points for the story camera and the callout. */
  function focus(name) {
    if (name === 'HOME' || !name) return null;
    if (name === 'EPI') return epiP.clone();
    if (name === 'BUEA') return P(4.155, 9.255);
    if (stations.has(name)) return stations.get(name).mesh.position.clone();
    if (scopes.has(name)) return scopes.get(name).mesh.position.clone();
    return null;
  }

  function start() {
    resize();
    camera.position.copy(sph(HOME, homeDist() * 1.6, 62, -40)); controls.target.copy(HOME);
    home(3.2);
    requestAnimationFrame(frame);
  }

  return {
    start, resize, P, focus, setStations, setStationOnline, setStationHot, pulseStations, stopPulses,
    setScopes, setScopeState, setReports, setEpicenter, setLook, shot, home, setView,
    get topView() { return topView; },
    onRender(fn) { renderHooks.push(fn); need = true; },
    redraw() { need = true; },
  };
}
