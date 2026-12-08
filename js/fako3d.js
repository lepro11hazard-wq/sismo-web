// Sismo · Fako 3D diorama engine (landing page "How it works").
// Same terrain, colours and shader as the v3 dashboard. No user camera controls:
// the camera is driven by the scroll step, so touch scrolling is never hijacked.
import * as THREE from 'three';
THREE.ColorManagement.enabled = false;

const LON0 = 8.94, LON1 = 9.46, LAT0 = 3.97, LAT1 = 4.42, LONC = (LON0 + LON1) / 2, LATC = (LAT0 + LAT1) / 2;
const KX = 111.32 * Math.cos(4.2 * Math.PI / 180), KY = 110.6;
const W = (LON1 - LON0) * KX, D = (LAT1 - LAT0) * KY, EX = 1.8, BASE = -2.4;
const X = lon => (lon - LONC) * KX, Z = lat => -(lat - LATC) * KY;

export const EPI = { lat: 4.192, lon: 9.205 };
const TOWNS = [['Buea', 4.155, 9.241, 1], ['Limbe', 4.016, 9.206, 1], ['Tiko', 4.075, 9.36], ['Muyuka', 4.29, 9.41], ['Mutengene', 4.093, 9.312], ['Idenau', 4.24, 8.99]];
const STATIONS = [['EKT', 4.214, 9.325], ['ESU', 4.249, 9.106], ['IDE', 4.236, 8.995], ['BOJ', 4.049, 9.219], ['MAL', 4.129, 9.388], ['BAK', 4.129, 9.069, 'off']];
const SCOPES = [['SC-01', 4.163, 9.228], ['SC-02', 4.152, 9.286], ['SC-03', 4.018, 9.205, 'silent'], ['SC-04', 4.093, 9.312]];
const QUARTERS = [[4.163, 9.228], [4.150, 9.252], [4.170, 9.218], [4.152, 9.286], [4.145, 9.270], [4.130, 9.300], [4.178, 9.236]];
const MMI_COL = { 2: 0xffe08a, 3: 0xffb020, 4: 0xff7a2e, 5: 0xff3b1f };

// camera per step: target key, distance, polar°, azimuth°
const CAMS = [
  { t: 'HOME', dist: 74, pol: 55, az: -18 },
  { t: 'EKT', dist: 52, pol: 52, az: -12 },
  { t: 'BUEA', dist: 46, pol: 50, az: -28 },
  { t: 'BUEA', dist: 38, pol: 56, az: 16 },
  { t: 'EPI', dist: 54, pol: 52, az: -36, orbit: 1 },
];

export async function createFako(canvas, labelLayer, { base = '', shift = () => 0 } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 1, 0.5, 600);
  const target = new THREE.Vector3();

  const load = src => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = base + src; });
  // heights from dem.bin (Uint16 metres, 520x450, north row first), read with fetch, not a canvas,
  // so browser anti-fingerprinting noise cannot change them
  const loadBin = src => fetch(base + src).then(r => { if (!r.ok) throw new Error(`${src}: HTTP ${r.status}`); return r.arrayBuffer(); });
  const [demBuf, relImg] = await Promise.all([loadBin('assets/terrain/dem.bin'), load('assets/terrain/relief.jpg')]);
  const GW = 520, GH = 450, M = new Uint16Array(demBuf), HM = new Float32Array(GW * GH);
  if (M.length !== GW * GH) throw new Error(`dem.bin has ${M.length} heights, expected ${GW * GH}`);
  for (let i = 0; i < GW * GH; i++) HM[i] = M[i] / 1000 * EX;
  { let mn = Infinity, mx = -Infinity; for (let i = 0; i < GW * GH; i++) { mn = Math.min(mn, HM[i]); mx = Math.max(mx, HM[i]); }
    console.log(`[terrain] dem ${GW}x${GH}, height units min ${mn.toFixed(2)} max ${mx.toFixed(2)}`); }
  const hAt = (x, z) => {
    const u = (x / W + .5) * (GW - 1), v = (z / D + .5) * (GH - 1);
    const i = Math.max(0, Math.min(GW - 2, Math.floor(u))), j = Math.max(0, Math.min(GH - 2, Math.floor(v)));
    const fu = Math.min(1, Math.max(0, u - i)), fv = Math.min(1, Math.max(0, v - j));
    return HM[j * GW + i] * (1 - fu) * (1 - fv) + HM[j * GW + i + 1] * fu * (1 - fv) + HM[(j + 1) * GW + i] * (1 - fu) * fv + HM[(j + 1) * GW + i + 1] * fu * fv;
  };
  const P = (lat, lon, lift = 0) => { const x = X(lon), z = Z(lat); return new THREE.Vector3(x, hAt(x, z) + lift, z); };

  // terrain
  const geo = new THREE.PlaneGeometry(W, D, GW - 1, GH - 1); geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) pos.setY(j * GW + i, HM[j * GW + i]); // row 0 = north
  geo.computeVertexNormals();
  const tex = new THREE.Texture(relImg); tex.needsUpdate = true; tex.colorSpace = THREE.NoColorSpace;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const U = {
    map: { value: tex }, uTime: { value: 0 }, uEpi: { value: new THREE.Vector2(X(EPI.lon), Z(EPI.lat)) },
    uZone: { value: 0 }, uRings: { value: 0 }, uDim: { value: 0 },
    uSt: { value: STATIONS.map(s => new THREE.Vector4(X(s[2]), Z(s[1]), 0, 0)) },
    uL: { value: new THREE.Vector3(-.55, .75, -.35).normalize() },
  };
  scene.add(new THREE.Mesh(geo, new THREE.ShaderMaterial({
    uniforms: U,
    vertexShader: `varying vec2 vUv;varying vec3 vW;varying vec3 vN;
void main(){vUv=uv;vec4 w=modelMatrix*vec4(position,1.);vW=w.xyz;vN=normalize(normal);gl_Position=projectionMatrix*viewMatrix*w;}`,
    fragmentShader: `uniform sampler2D map;uniform float uTime,uZone,uRings,uDim;uniform vec2 uEpi;uniform vec4 uSt[6];uniform vec3 uL;
varying vec2 vUv;varying vec3 vW;varying vec3 vN;
void main(){
 vec3 c=texture2D(map,vUv).rgb;
 c*=0.6+0.75*max(dot(normalize(vN),uL),0.);
 vec2 p=vW.xz-uEpi;float ca=cos(.7),sa=sin(.7);vec2 q=vec2(ca*p.x-sa*p.y,sa*p.x+ca*p.y);float ang=atan(q.y,q.x);
 float e=length(q/vec2(2.6,1.8))*(1.+.07*sin(ang*5.+1.)+.04*sin(ang*11.+2.3)+.025*sin(ang*19.));
 float dist=abs(e-1.)*2.1;vec3 lime=vec3(.92,.97,.48);
 c=mix(c,c*.5,uDim*smoothstep(1.05,1.9,e));
 c+=lime*(exp(-pow(dist/.055,2.))*1.25+exp(-dist/.4)*.22)*uZone;
 c+=lime*.035*uZone*step(e,1.);
 float r=length(p);
 for(int i=0;i<3;i++){float t=fract(uTime*.26+float(i)/3.);float R=.4+t*7.;c+=vec3(1.,.27,.1)*exp(-pow((r-R)/.16,2.))*(1.-t)*1.1*uRings;}
 c+=vec3(1.,.32,.1)*exp(-r*r/.22)*1.5*uRings;
 for(int i=0;i<6;i++){vec4 s=uSt[i];if(s.w>0.){float dd=length(vW.xz-s.xy);float t=fract((uTime-s.z)*.55);float R=t*3.;c+=vec3(.95,.8,.36)*exp(-pow((dd-R)/.06,2.))*(1.-t)*.8*s.w;}}
 gl_FragColor=vec4(c,1.);
}`,
  })));

  // block sides, rim, shadow
  const hw = W / 2, hd = D / 2, N = 160;
  const lin = (a, b) => Array.from({ length: N + 1 }, (_, k) => [a[0] + (b[0] - a[0]) * k / N, a[1] + (b[1] - a[1]) * k / N]);
  const corners = [[-hw, hd], [hw, hd], [hw, -hd], [-hw, -hd], [-hw, hd]];
  const sideMat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
  for (let c = 0; c < 4; c++) {
    const pts = lin(corners[c], corners[c + 1]), v = [], col = [], idx = [];
    pts.forEach(([x, z]) => { const h = hAt(x, z), t = .11 + Math.min(h, 3) * .02; v.push(x, h, z, x, BASE, z); col.push(t * 1.05, t, t * .9, .06, .058, .052); });
    for (let i = 0; i < pts.length - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx);
    scene.add(new THREE.Mesh(g, sideMat));
  }
  const strata = new THREE.LineBasicMaterial({ color: 0x3b3832, transparent: true, opacity: .5 });
  for (let y = -.6; y > BASE; y -= .6) scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(corners.map(([x, z]) => new THREE.Vector3(x, y, z))), strata));
  const rim = []; for (let c = 0; c < 4; c++) lin(corners[c], corners[c + 1]).forEach(([x, z]) => rim.push(new THREE.Vector3(x, hAt(x, z) + .01, z)));
  scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(rim), new THREE.LineBasicMaterial({ color: 0x6b665a, transparent: true, opacity: .6 })));
  {
    const sc = document.createElement('canvas'); sc.width = sc.height = 128; const g = sc.getContext('2d');
    const gr = g.createRadialGradient(64, 64, 10, 64, 64, 64); gr.addColorStop(0, 'rgba(0,0,0,.55)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(W * 1.5, D * 1.6), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sc), transparent: true, depthWrite: false }));
    m.rotation.x = -Math.PI / 2; m.position.y = BASE - .02; scene.add(m);
  }

  // markers
  const stM = {}, scM = {};
  STATIONS.forEach(s => { const m = new THREE.Mesh(new THREE.BoxGeometry(.32, .9, .32), new THREE.MeshBasicMaterial({ color: s[3] ? 0x4a4740 : 0xd6aa48 })); const p = P(s[1], s[2]); m.position.set(p.x, p.y + .45, p.z); scene.add(m); stM[s[0]] = m; });
  SCOPES.forEach(s => { const m = new THREE.Mesh(new THREE.CylinderGeometry(.16, .16, .5, 16), new THREE.MeshBasicMaterial({ color: 0x8a7a52 })); const p = P(s[1], s[2]); m.position.set(p.x, p.y + .25, p.z); scene.add(m); scM[s[0]] = m; });

  // reports (deterministic)
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const REP = [];
  for (let i = 0; i < 36; i++) { const q = QUARTERS[i % QUARTERS.length]; const lat = q[0] + (rnd() - .5) * .012, lon = q[1] + (rnd() - .5) * .012; const dk = Math.hypot((lon - EPI.lon) * KX, (lat - EPI.lat) * KY); REP.push({ lat, lon, ok: 1, mmi: Math.max(2, Math.min(5, Math.round(5.2 - dk * .38 + (rnd() - .5) * 1.2))) }); }
  for (let i = 0; i < 5; i++) REP.push({ lat: 4.016 + (rnd() - .5) * .006, lon: 9.206 + (rnd() - .5) * .006, ok: 0, mmi: 5 });
  const rg = new THREE.BoxGeometry(.11, 1, .11); rg.translate(0, .5, 0);
  const reps = new THREE.InstancedMesh(rg, new THREE.MeshBasicMaterial(), REP.length);
  const dm = new THREE.Object3D();
  REP.forEach((r, i) => { r.p = P(r.lat, r.lon); r.g = 0; r.tg = 0; reps.setColorAt(i, new THREE.Color(r.ok ? MMI_COL[r.mmi] : 0x6e6a60)); dm.position.copy(r.p); dm.scale.set(0, 0, 0); dm.updateMatrix(); reps.setMatrixAt(i, dm.matrix); });
  scene.add(reps);

  // rays + beacon
  const epiP = P(EPI.lat, EPI.lon, .05);
  const rayMat = new THREE.LineDashedMaterial({ color: 0xece93a, dashSize: .45, gapSize: .3, transparent: true, opacity: 0 });
  STATIONS.filter(s => !s[3]).forEach(s => {
    const a = stM[s[0]].position.clone().add(new THREE.Vector3(0, .45, 0)), pts = [];
    for (let k = 0; k <= 48; k++) { const t = k / 48, v = a.clone().lerp(epiP, t); v.y = Math.max(v.y, hAt(v.x, v.z)) + Math.sin(Math.PI * t) * 2.2 + .2 * (1 - t); pts.push(v); }
    const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), rayMat); l.computeLineDistances(); scene.add(l);
  });
  const beacon = new THREE.Mesh(new THREE.CylinderGeometry(.04, .04, 6, 8), new THREE.MeshBasicMaterial({ color: 0xff4a24, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
  beacon.position.set(epiP.x, epiP.y + 3, epiP.z); scene.add(beacon);

  // labels
  const labels = [];
  const addL = (html, cls, v) => { const el = document.createElement('div'); el.className = 'f3-lbl ' + cls; el.innerHTML = html; labelLayer.appendChild(el); const o = { el, v }; labels.push(o); return o; };
  TOWNS.forEach(t => addL(t[0], 'f3-town' + (t[3] ? ' big' : ''), P(t[1], t[2], .15)));
  { const s = P(4.2167, 9.1725); addL('<b>4,040 m</b>Fako summit', 'f3-peak', new THREE.Vector3(s.x, s.y + .9, s.z)); }
  const stL = {};
  STATIONS.forEach(s => stL[s[0]] = addL('<i></i>' + s[0], 'f3-st' + (s[3] ? ' off' : ''), stM[s[0]].position.clone().add(new THREE.Vector3(0, .5, 0))));
  SCOPES.forEach(s => { stL[s[0]] = addL('<i></i>' + s[0], 'f3-st sc', scM[s[0]].position.clone().add(new THREE.Vector3(0, .3, 0))); stL[s[0]].el.style.opacity = .5; });

  const FOCUS = { HOME: new THREE.Vector3(0, .6, 1.5), EKT: stM.EKT.position.clone(), BUEA: P(4.158, 9.255), EPI: epiP.clone() };

  // state
  const anim = { zone: 0, rings: 0, dim: 0, ray: 0 }, goal = { zone: 0, rings: 0, dim: 0, ray: 0 };
  let tween = null, orbit = false, need = true, visible = true, step = -1, distScale = 1;
  const sph = (t, d, pol, az) => { const p = pol * Math.PI / 180, a = az * Math.PI / 180; return new THREE.Vector3(t.x + d * Math.sin(p) * Math.sin(a), t.y + d * Math.cos(p), t.z + d * Math.sin(p) * Math.cos(a)); };
  const fly = (c, dur) => { const t = FOCUS[c.t]; tween = { t0: performance.now(), dur, fT: target.clone(), tT: t.clone(), fP: camera.position.clone(), tP: sph(t, c.dist * distScale, c.pol, c.az) }; orbit = !!c.orbit; };

  function setStep(i) {
    if (i === step) return; step = i;
    goal.zone = goal.rings = i >= 4 ? 1 : 0; goal.dim = i >= 4 ? .8 : 0; goal.ray = i >= 4 ? .85 : 0;
    STATIONS.forEach((s, k) => { const u = U.uSt.value[k]; if (i === 1 && !s[3]) { u.w = 1; u.z = U.uTime.value + k * .35; } else u.w = 0; });
    stL.EKT.el.classList.toggle('hot', i === 1);
    SCOPES.forEach(s => { const on = i >= 2 && !s[3]; scM[s[0]].material.color.set(on ? 0xece93a : i >= 2 ? 0x4a4740 : 0x8a7a52); stL[s[0]].el.style.opacity = i >= 2 ? 1 : .5; stL[s[0]].el.classList.toggle('hot', on && i === 2); stL[s[0]].el.classList.toggle('off', i >= 2 && !on); });
    REP.forEach(r => r.tg = i >= 3 ? 1 : 0);
    fly(CAMS[Math.max(0, Math.min(4, i))], 1900);
    need = true;
  }

  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !h) return;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5)); renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.fov = w / h < .9 ? 46 : 32;
    const sx = shift(); if (sx) camera.setViewOffset(w, h, -w * sx, 0, w, h); else camera.clearViewOffset();
    camera.updateProjectionMatrix();
    distScale = w / h < .9 ? 1.25 : w < 1100 ? 1.3 : 1.22; need = true;
  }
  new ResizeObserver(resize).observe(canvas);
  new IntersectionObserver(es => { visible = es[0].isIntersecting; need = true; }, { rootMargin: '120px' }).observe(canvas);

  const ease = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  const v = new THREE.Vector3();
  let last = performance.now(), acc = 0;
  resize();
  camera.position.copy(sph(FOCUS.HOME, 110, 62, -40)); target.copy(FOCUS.HOME); camera.lookAt(target);
  setStep(0);

  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(.05, (now - last) / 1000); last = now;
    if (!visible) return;
    let active = false;
    if (tween) { const k = Math.min(1, (now - tween.t0) / tween.dur), e = ease(k); target.lerpVectors(tween.fT, tween.tT, e); camera.position.lerpVectors(tween.fP, tween.tP, e); if (k >= 1) tween = null; active = true; }
    else if (orbit) { const off = camera.position.clone().sub(target); off.applyAxisAngle(new THREE.Vector3(0, 1, 0), dt * .1); camera.position.copy(target).add(off); active = true; }
    camera.lookAt(target);
    for (const k in anim) { const n = anim[k] + (goal[k] - anim[k]) * Math.min(1, dt * 2.2); if (Math.abs(n - anim[k]) > 1e-4) { anim[k] = n; active = true; } }
    U.uZone.value = anim.zone; U.uRings.value = anim.rings; U.uDim.value = anim.dim; rayMat.opacity = anim.ray; beacon.material.opacity = anim.rings * .55;
    let dirty = false;
    REP.forEach((r, i) => { if (Math.abs(r.g - r.tg) > .002) { r.g = r.tg > r.g ? Math.min(r.tg, r.g + dt * (.6 + ((i * 37) % 10) / 12)) : Math.max(0, r.g - dt * 2); const hg = (r.ok ? r.mmi * .42 : .35) * ease(Math.min(1, r.g)); dm.position.copy(r.p); hg < .002 ? dm.scale.set(0, 0, 0) : dm.scale.set(1, hg, 1); dm.updateMatrix(); reps.setMatrixAt(i, dm.matrix); dirty = true; } });
    if (dirty) { reps.instanceMatrix.needsUpdate = true; active = true; }
    U.uTime.value += dt;
    const pulses = anim.rings > .01 || U.uSt.value.some(s => s.w > 0);
    if (!(active || need || pulses)) return;
    acc += dt; if (!active && !need && acc < 1 / 31) return; acc = 0; need = false;
    renderer.render(scene, camera);
    const cw = canvas.clientWidth, ch = canvas.clientHeight;
    for (const o of labels) {
      v.copy(o.v).project(camera); const x = (v.x * .5 + .5) * cw, y = (-v.y * .5 + .5) * ch;
      if (v.z > 1 || x < -40 || x > cw + 40 || y < 10 || y > ch - 10) { o.el.style.visibility = 'hidden'; continue; }
      o.el.style.visibility = ''; o.el.style.left = x + 'px'; o.el.style.top = y + 'px';
    }
  }
  requestAnimationFrame(frame);
  return { setStep };
}
