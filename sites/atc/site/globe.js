// Africa Trade Connect: the 3D globe in the hero. Land is drawn as a field of dots sampled from the real
// coastlines, shipping lanes rise off the surface as arcs of light. If WebGL is missing, the flat globe
// drawn by the page's own script stays in place.
import * as THREE from "./vendor/three.module.min.js";

const A = window.__atc, d3 = window.d3, topojson = window.topojson;
const box = document.getElementById("globe-box"), flat = document.getElementById("map");
const calm = window.matchMedia && window.matchMedia("(prefers-reduced-motion:reduce)").matches;
const GOLD = new THREE.Color("#F2B01E"), RED = new THREE.Color("#D21F26"), WHITE = new THREE.Color("#FFFFFF");
const RAD = Math.PI / 180;
const ll = (lon, lat, r = 1) => new THREE.Vector3(r * Math.cos(lat * RAD) * Math.sin(lon * RAD), r * Math.sin(lat * RAD), r * Math.cos(lat * RAD) * Math.cos(lon * RAD));

function start(topo) {
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" }); } catch (e) { return; }
  if (!renderer.getContext()) return;
  const el = renderer.domElement;
  el.className = "globe3d"; el.setAttribute("aria-hidden", "true");
  box.appendChild(el);
  const tags = document.createElement("div"); tags.className = "globe-tags"; tags.setAttribute("aria-hidden", "true"); box.appendChild(tags);
  window.__gl = true; flat.style.visibility = "hidden";

  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(35, 1, 0.1, 50), world = new THREE.Group();
  scene.add(world);
  const U = { uTime: { value: 0 }, uIn: { value: calm ? 1 : 0 }, uSel: { value: 1 }, uPx: { value: 1 } };

  // Ocean sphere and atmosphere
  world.add(new THREE.Mesh(new THREE.SphereGeometry(1, 96, 96), new THREE.ShaderMaterial({
    vertexShader: "varying vec3 vN; void main(){ vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: "varying vec3 vN; void main(){ float l = dot(vN, normalize(vec3(-0.55, 0.55, 0.65))) * 0.5 + 0.5; float f = pow(1.0 - max(vN.z, 0.0), 3.0);" +
      " vec3 c = mix(vec3(0.012, 0.20, 0.105), vec3(0.035, 0.44, 0.235), l * l); c += f * vec3(0.30, 0.85, 0.50) * 0.55; gl_FragColor = vec4(c, 1.0); }",
  })));
  const air = new THREE.Mesh(new THREE.SphereGeometry(1.2, 64, 64), new THREE.ShaderMaterial({
    side: THREE.BackSide, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    vertexShader: "varying vec3 vN; void main(){ vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: "varying vec3 vN; void main(){ float i = pow(0.74 - dot(vN, vec3(0.0, 0.0, 1.0)), 3.2); gl_FragColor = vec4(0.55, 1.0, 0.68, 1.0) * i * 0.55; }",
  }));
  scene.add(air);

  // Land as dots: rasterise the coastlines once, then sample a grid of points against that picture
  const MW = 2048, MH = 1024, mask = document.createElement("canvas"); mask.width = MW; mask.height = MH;
  const mc = mask.getContext("2d", { willReadFrequently: true }), eq = d3.geoEquirectangular().fitSize([MW, MH], { type: "Sphere" }), mp = d3.geoPath(eq, mc);
  mc.fillStyle = "#000"; mc.fillRect(0, 0, MW, MH);
  mc.fillStyle = "rgb(255,0,0)"; mc.beginPath(); mp(topojson.feature(topo, topo.objects.land)); mc.fill();
  const order = ["kenya", "uganda", "nigeria", "ethiopia"], all = topojson.feature(topo, topo.objects.countries).features;
  order.forEach((c, i) => { const f = all.find((x) => x.id === A.FOCUS[c]); if (!f) return; mc.fillStyle = `rgb(255,${(i + 1) * 50},0)`; mc.beginPath(); mp(f); mc.fill(); });
  const px = mc.getImageData(0, 0, MW, MH).data;
  const pos = [], grp = [], seed = [], near = [], step = 0.82, africa = ll(20, 2);
  for (let lat = -58; lat <= 84; lat += step) {
    const n = Math.max(1, Math.round(360 * Math.cos(lat * RAD) / step));
    for (let k = 0; k < n; k++) {
      const lon = -180 + (k + (Math.round(lat / step) % 2) * 0.5) * 360 / n;
      const x = Math.min(MW - 1, Math.max(0, Math.round((lon + 180) / 360 * MW))), y = Math.min(MH - 1, Math.max(0, Math.round((90 - lat) / 180 * MH))), o = (y * MW + x) * 4;
      if (px[o] < 128) continue;
      const v = ll(lon, lat, 1.002); pos.push(v.x, v.y, v.z); grp.push(Math.round(px[o + 1] / 50)); seed.push(Math.random());
      near.push(1 - Math.min(1, v.angleTo(africa) / 1.25));
    }
  }
  const dg = new THREE.BufferGeometry();
  dg.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  dg.setAttribute("grp", new THREE.Float32BufferAttribute(grp, 1));
  dg.setAttribute("seed", new THREE.Float32BufferAttribute(seed, 1));
  dg.setAttribute("near", new THREE.Float32BufferAttribute(near, 1));
  world.add(new THREE.Points(dg, new THREE.ShaderMaterial({
    uniforms: U, transparent: true, depthWrite: false,
    vertexShader: "attribute float grp; attribute float seed; attribute float near; uniform float uTime; uniform float uIn; uniform float uSel; uniform float uPx; varying vec3 vC; varying float vA;" +
      " void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; vec3 n = normalize(normalMatrix * normalize(position));" +
      " float tw = 0.82 + 0.18 * sin(uTime * 1.6 + seed * 6.2832); float on = step(abs(grp - uSel), 0.5); float focus = step(0.5, grp);" +
      " vC = mix(mix(vec3(0.80, 0.95, 0.85), vec3(1.0), near), mix(vec3(0.98, 0.86, 0.50), vec3(1.0, 0.74, 0.16), on), focus);" +
      " float born = smoothstep(seed * 0.7, seed * 0.7 + 0.3, uIn);" +
      " vA = smoothstep(0.0, 0.4, n.z) * born * (0.38 + 0.62 * max(near, focus)); gl_PointSize = uPx * tw * (1.0 + 0.55 * on * (0.8 + 0.2 * sin(uTime * 3.0 + seed * 9.0))) / -mv.z; }",
    fragmentShader: "varying vec3 vC; varying float vA; void main(){ float d = length(gl_PointCoord - 0.5); if (d > 0.5) discard; gl_FragColor = vec4(vC, vA * smoothstep(0.5, 0.32, d)); }",
  })));

  // Shipping lanes as lifted arcs of light
  const lanes = {};
  Object.keys(A.PATH).forEach((id) => {
    const p = A.PATH[id].p, inland = p.length <= 2, total = A.PATH[id].total, lift = inland ? 0.004 : Math.min(0.17, Math.max(0.03, total / 180 * 0.2));
    const pts = (inland ? [p[0], [(p[0][0] + p[1][0]) / 2, (p[0][1] + p[1][1]) / 2], p[1]] : p).map((q, i, a) => ll(q[0], q[1], 1.004 + lift * Math.pow(Math.sin(Math.PI * i / (a.length - 1)), 0.75)));
    const curve = new THREE.CatmullRomCurve3(pts), u = { uTime: U.uTime, uOn: { value: 0 }, uGrow: { value: 0 }, uLen: { value: Math.max(1, total / 22) }, uInland: { value: inland ? 1 : 0 } };
    const mk = (r, glow) => new THREE.Mesh(new THREE.TubeGeometry(curve, Math.max(24, pts.length * 3), r, 6, false), new THREE.ShaderMaterial({
      uniforms: u, transparent: true, depthWrite: false, blending: glow ? THREE.AdditiveBlending : THREE.NormalBlending,
      vertexShader: "varying float vU; void main(){ vU = uv.x; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: "varying float vU; uniform float uTime; uniform float uOn; uniform float uGrow; uniform float uLen; uniform float uInland; void main(){ if (vU > uGrow) discard;" +
        " float p = fract(uTime * 0.16 - vU * uLen * 0.5); float comet = pow(1.0 - p, 9.0);" +
        (glow ? " gl_FragColor = vec4(0.95, 0.69, 0.12, (0.10 + 0.5 * comet) * uOn * (1.0 - uInland));"
              : " vec3 c = mix(vec3(1.0), mix(vec3(0.95, 0.69, 0.12), vec3(1.0, 0.97, 0.85), comet), uOn); float a = mix(0.16 * (1.0 - uInland), 0.72 + 0.28 * comet, uOn);" +
                " if (uInland > 0.5) { a *= step(0.5, fract(vU * 9.0)); c = vec3(1.0); } gl_FragColor = vec4(c, a);") + " }",
    }));
    const core = mk(inland ? 0.0022 : 0.0028, false), halo = mk(0.009, true);
    world.add(core, halo); lanes[id] = { u, curve };
  });

  // Ports and cities
  const places = {}, ballG = new THREE.SphereGeometry(1, 16, 16), ringG = new THREE.RingGeometry(0.75, 1, 40);
  const ball = (lon, lat, r, col) => { const m = new THREE.Mesh(ballG, new THREE.MeshBasicMaterial({ color: col })); m.position.copy(ll(lon, lat, 1.006)); m.scale.setScalar(r); world.add(m); return m; };
  const tag = (txt, strong) => { const t = document.createElement("span"); t.textContent = txt; if (strong) t.className = "strong"; tags.appendChild(t); return t; };
  A.HUBS.forEach((h) => { ball(h[1], h[2], 0.0065, WHITE); places["hub:" + h[0]] = { v: ll(h[1], h[2], 1.02), el: tag(h[0], false), always: true }; });
  // Other large African trade cities, shown faintly so the four ATC countries have context
  [["Cairo", 31.24, 30.04], ["Casablanca", -7.59, 33.57], ["Dakar", -17.47, 14.72], ["Abidjan", -4.03, 5.36], ["Kinshasa", 15.27, -4.44],
   ["Luanda", 13.23, -8.84], ["Johannesburg", 28.05, -26.2], ["Cape Town", 18.42, -33.92]].forEach((h) => {
    const m = ball(h[1], h[2], 0.0042, WHITE); m.material.transparent = true; m.material.opacity = 0.55;
    const t = tag(h[0], false); t.className = "ctx"; places["ctx:" + h[0]] = { v: ll(h[1], h[2], 1.02), el: t, always: true, dim: 0.78 };
  });
  Object.keys(A.CITY).forEach((c) => {
    const [name, lon, lat] = A.CITY[c], port = c === "mombasa" || c === "djibouti";
    const dot = ball(lon, lat, port ? 0.006 : 0.008, port ? WHITE : RED);
    const ring = new THREE.Mesh(ringG, new THREE.MeshBasicMaterial({ color: port ? WHITE : RED, transparent: true, side: THREE.DoubleSide, depthWrite: false }));
    ring.position.copy(ll(lon, lat, 1.007)); ring.lookAt(ll(lon, lat, 3)); world.add(ring);
    places[c] = { v: ll(lon, lat, 1.03), el: tag(name, true), ring, dot, port };
  });

  // A little dust in the air for depth
  const dust = [], dn = 260; for (let i = 0; i < dn; i++) { const v = new THREE.Vector3().randomDirection().multiplyScalar(1.25 + Math.random() * 1.3); dust.push(v.x, v.y, v.z); }
  const dustG = new THREE.BufferGeometry(); dustG.setAttribute("position", new THREE.Float32BufferAttribute(dust, 3));
  const dustP = new THREE.Points(dustG, new THREE.PointsMaterial({ color: 0xF6D58A, size: 0.005, transparent: true, opacity: 0.4, depthWrite: false }));
  scene.add(dustP);

  // View, selection and motion
  let W = 0, H = 0, Rpx = 100, narrow = false, sel = A.sel, cur = { lon: A.LAND[sel].view[0] - (calm ? 0 : 70), lat: 30 }, aim = { lon: A.LAND[sel].view[0], lat: A.LAND[sel].view[1] }, free = false, drag = null, seen = true, raf = 0, t0 = 0, picked = 0;
  function fit() {
    W = box.clientWidth; H = box.clientHeight; if (!W || !H) return;
    const wide = window.matchMedia("(min-width:1320px)").matches; narrow = !wide; const dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(dpr); renderer.setSize(W, H, false);
    Rpx = wide ? H * 0.6 : Math.min(W, H) * 0.43; const cx = wide ? W * 0.72 : W / 2, cy = wide ? H * 0.56 : H / 2;
    const dist = 1 / Math.sin(Math.atan(Rpx * Math.tan(17.5 * RAD) / (H / 2)));
    camera.aspect = W / H; camera.position.set(0, 0, dist); camera.setViewOffset(W, H, W / 2 - cx, H / 2 - cy, W, H); camera.updateProjectionMatrix();
    U.uPx.value = Rpx * 0.0118 * dpr * (dist - 1);
  }
  function pick(c) {
    if (!A.PLACE[c]) return; sel = c; picked = performance.now(); free = false; aim = { lon: A.LAND[c].view[0] - (narrow ? 14 : 0), lat: A.LAND[c].view[1] };
    U.uSel.value = order.indexOf(c) + 1;
    Object.keys(lanes).forEach((id) => { const on = A.PLACE[c].sea.indexOf(id) > -1 || A.PLACE[c].land.indexOf(id) > -1; lanes[id].on = on; if (on) lanes[id].u.uGrow.value = calm ? 1 : 0; });
    go();
  }
  const v = new THREE.Vector3(), n = new THREE.Vector3();
  function frame(ts) {
    raf = 0; if (!t0) t0 = ts; const t = (ts - t0) / 1000; U.uTime.value = t; U.uIn.value = calm ? 1 : Math.min(1, t / 2.2);
    if (!drag) { const sway = free || calm ? 0 : Math.sin(t * 0.22) * 5, k = calm ? 1 : 0.045; cur.lon += (aim.lon + sway - cur.lon) * k; cur.lat += (aim.lat - cur.lat) * k; }
    world.rotation.set(cur.lat * RAD, -cur.lon * RAD, 0, "XYZ");
    const since = (performance.now() - picked) / 1000;
    Object.keys(lanes).forEach((id) => { const L = lanes[id], u = L.u; u.uOn.value += ((L.on ? 1 : 0) - u.uOn.value) * (calm ? 1 : 0.1);
      if (L.on) u.uGrow.value = calm ? 1 : Math.min(1, Math.max(0, (since - 0.25) / 1.5)); else u.uGrow.value = 1; });
    const P = A.PLACE[sel];
    Object.keys(places).forEach((k) => { const p = places[k], on = p.always || P.show.indexOf(k) > -1;
      if (p.ring) { const s = on && !calm ? (t * 0.7 + (p.port ? 0.5 : 0)) % 1 : 0; p.ring.visible = on; p.ring.scale.setScalar(0.012 + s * 0.04); p.ring.material.opacity = on ? (calm ? 0.9 : 1 - s) : 0; p.dot.scale.setScalar((p.port ? 0.006 : 0.008) * (on ? 1.25 : 0.8)); }
      v.copy(p.v).applyEuler(world.rotation); n.copy(v).normalize(); const facing = n.dot(camera.position.clone().sub(v).normalize());
      if (!on || facing < 0.12) { p.el.style.opacity = 0; return; }
      v.project(camera); const x = (v.x * 0.5 + 0.5) * W, y = (-v.y * 0.5 + 0.5) * H;
      p.el.style.opacity = Math.min(1, (facing - 0.12) * 5) * U.uIn.value * (p.dim || 1); p.el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,${p.port ? "45%" : "-135%"})`; });
    dustP.rotation.y = t * 0.01; dustP.rotation.x = cur.lat * RAD * 0.3;
    renderer.render(scene, camera);
    if (seen && !calm) raf = requestAnimationFrame(frame);
  }
  function go() { if (!raf) raf = requestAnimationFrame(frame); }
  el.addEventListener("pointerdown", (e) => { drag = { x: e.clientX, y: e.clientY, lon: cur.lon, lat: cur.lat }; free = true; try { el.setPointerCapture(e.pointerId); } catch (x) {} el.style.cursor = "grabbing"; });
  el.addEventListener("pointermove", (e) => { if (!drag) return; const k = 57.3 / Rpx; cur.lon = drag.lon - (e.clientX - drag.x) * k; cur.lat = Math.max(-60, Math.min(70, drag.lat + (e.clientY - drag.y) * k)); aim.lon = cur.lon; aim.lat = cur.lat; go(); });
  ["pointerup", "pointercancel"].forEach((ev) => el.addEventListener(ev, () => { drag = null; el.style.cursor = "grab"; }));
  window.addEventListener("resize", () => { fit(); go(); });
  window.addEventListener("atc-country", (e) => pick(e.detail));
  if ("IntersectionObserver" in window) new IntersectionObserver((en) => { seen = en[0].isIntersecting; if (seen) go(); }).observe(box);
  fit(); pick(sel);
}

if (A && d3 && topojson && box) fetch("countries-110m.json").then((r) => r.json()).then(start).catch(() => {});
