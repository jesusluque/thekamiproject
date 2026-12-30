// Fire, smoke and steam: a real fluid simulation on the graphics card (WebGPU), in the scene of the three.js viewer.
// The twins already say when they burn, smoke or steam: they show a small fixed shape (steam_spout, flame_core,
// smoke_plume...). Where one is shown, a plume is simulated in its place, and the shape is hidden. The simulation has its
// own WebGPU device and canvas; the picture stands in the scene on a plane through the source that faces the camera, so
// what is in front of the source hides it. Without WebGPU nothing changes: the fixed shapes are drawn as always.
import * as THREE from "three";
import { CS, DRAW } from "./fluid_shaders.js";

const SHAPE = /^(steam|drop_steam|smoke|flame|plume|vapou?r)/;
const kindOf = (name) => (/^flame/.test(name) ? "fire" : /^smoke/.test(name) ? "smoke" : "steam");

// a: buoyancy m/s2, v: speed at the source m/s, jit: turbulence there, D: diffusion m2/s; k: decay, cooling, combustion
const KIND = {
  steam: { mode: 0, look: [6, 0, 0, 1], v: 0.55, a: 5, jit: 0.25, D: 1.2e-4, vort: 14, decay: 1.1, cool: 1.1, burn: 0, ign: 99, rate: 0, heat: 0, yield: 0, exp: 0, damp: 0.08, etemp: 1, puff: 1 },
  smoke: { mode: 2, look: [7, 0, 0, 1], v: 0.16, a: 1.6, jit: 0.5, D: 6e-5, vort: 9, decay: 0.45, cool: 0.45, burn: 0, ign: 99, rate: 0, heat: 0, yield: 0, exp: 0, damp: 0.12, etemp: 1, puff: 0 },
  fire: { mode: 1, look: [10, 1.6, 0.6, 1], v: 0.12, a: 9.81, jit: 0.08, D: 1.2e-5, vort: 4, decay: 8, cool: 13, burn: 15, ign: 0.35, rate: 30, heat: 1.6, yield: 0.35, exp: 3, damp: 0.05, etemp: 0.6, puff: 0 },
  coals: { mode: 1, look: [9, 1.1, 0.25, 1], v: 0.3, a: 9.81, jit: 0.5, D: 0, vort: 9, decay: 0.6, cool: 3.6, burn: 6, ign: 0.35, rate: 5, heat: 0.7, yield: 0.5, exp: 3, damp: 0.05, etemp: 0.55, puff: 0 },
};

// What the shapes cannot say: objects that burn or smoke without one, and sizes. W: width of the simulated air (m); r: source radius (m)
const SOURCES = {
  zippo_classic: { "fire": { W: 0.07, r: 0.0044, flat: 1, power: (S) => S.flame } },
  // the last of the water comes over as steam and spurts; the coffee in the pot goes on steaming
  moka_express6: { steam_spout: { power: (S) => Math.max(S.sputter, S.coffee_ml > 60 && S.water_C > 90 ? 0.55 : 0) } },
  weber_original57: { extra: [
    { name: "coals", kind: "coals", part: /^briquette_/, W: 0.95, r: 0.19, flat: 3, power: (S, C) => (C.lid_lift > 0.4 ? Math.min(1, S.lit * 1.2) : 0) },
    { name: "vent", kind: "smoke", part: /^damper_disc$/, W: 0.7, r: 0.03, power: (S, C) => (C.lid_lift > 0.4 ? 0 : S.lit > 0.02 ? Math.min(1, 0.35 + S.burn_g_s * 5) : 0) },
  ] },
};

const MX = 128, MY = 192, MZ = 128, JACOBI = 60, MAX = 2;
let gpu = null;            // the device and pipelines: made when the first source shows

async function openGpu() {
  if (!navigator.gpu) return null;
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: "high-performance" });
  if (!adapter) return null;
  const device = await adapter.requestDevice();
  const g = { device, pipe: {}, lost: false, errors: [] };
  device.lost.then(() => { g.lost = true; });
  device.addEventListener("uncapturederror", (e) => { g.errors.push(e.error.message); if (g.errors.length < 4) console.warn("fluid:", e.error.message); });
  const mod = (code) => device.createShaderModule({ code });
  await Promise.all(Object.entries(CS).map(async ([k, code]) => { g.pipe[k] = await device.createComputePipelineAsync({ layout: "auto", compute: { module: mod(code), entryPoint: "main" } }); }));
  const m = mod(DRAW); g.format = navigator.gpu.getPreferredCanvasFormat();
  g.draw = await device.createRenderPipelineAsync({ layout: "auto", vertex: { module: m, entryPoint: "vs" }, fragment: { module: m, entryPoint: "fs", targets: [{ format: g.format }] }, primitive: { topology: "triangle-list" } });
  // steam is seen where it condenses: mixing of saturated vapour at 100 C with a room at 20 C, 50 % humidity
  const es = (T) => Math.min(1013.25, 6.1094 * Math.exp(17.625 * T / (T + 243.04))), qs = (T) => 0.622 * es(T) / (1013.25 - 0.378 * es(T));
  const qa = 0.5 * qs(20), tab = new Float32Array(256);
  for (let k = 0; k < 256; k++) {
    const f = k / 255, q = qa + f * (1 - qa), T0 = 20 + 80 * f; let lo = 0, hi = q;
    if (q > qs(T0)) for (let i = 0; i < 40; i++) { const c = (lo + hi) / 2; if (q - c > qs(T0 + 2500 * c)) lo = c; else hi = c; }
    tab[k] = lo;
  }
  const top = Math.max(...tab); for (let k = 0; k < 256; k++) tab[k] /= top;
  g.lut = device.createBuffer({ size: 1024, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(g.lut, 0, tab);
  return g;
}

/** One simulated plume: its grid, its picture and the plane that shows it. */
class Plume {
  constructor(g, scene, n, px) {
    this.g = g; this.n = [n, n * 1.5, n]; this.px = px;
    const d = g.device, cells = n * n * 1.5 * n, mk = (b) => d.createBuffer({ size: cells * b, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST });
    const U = (s) => d.createBuffer({ size: s, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const B = (this.B = { sim: U(144), look: U(144), mask: d.createBuffer({ size: MX * MY * MZ / 8, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST }),
      vA: mk(16), vB: mk(16), sA: mk(16), sB: mk(16), sC: mk(16), cu: mk(16), pA: mk(4), pB: mk(4), dv: mk(4) });
    this.cells = cells;
    const bg = (k, l) => d.createBindGroup({ layout: g.pipe[k].getBindGroupLayout(0), entries: l.map(([b, buffer]) => ({ binding: b, resource: { buffer } })) });
    this.steps = [["curl", bg("curl", [[0, B.sim], [1, B.vA], [2, B.cu]])], ["force", bg("force", [[0, B.sim], [1, B.vA], [2, B.sA], [3, B.cu], [7, B.mask]])],
      ["advV", bg("advV", [[0, B.sim], [1, B.vA], [2, B.vB]])], ["advS1", bg("advS1", [[0, B.sim], [1, B.vB], [2, B.sA], [3, B.sB]])],
      ["advS2", bg("advS2", [[0, B.sim], [1, B.vB], [2, B.sA], [3, B.sB], [4, B.sC], [7, B.mask]])], ["div", bg("div", [[0, B.sim], [1, B.vB], [2, B.sC], [3, B.dv]])]];
    this.jac = [bg("jac", [[0, B.sim], [1, B.pA], [2, B.dv], [3, B.pB]]), bg("jac", [[0, B.sim], [1, B.pB], [2, B.dv], [3, B.pA]])];
    this.proj = bg("proj", [[0, B.sim], [1, B.vB], [2, B.pA], [7, B.mask]]);
    this.drawBG = d.createBindGroup({ layout: g.draw.getBindGroupLayout(0), entries: [B.look, B.sA, g.lut].map((buffer, binding) => ({ binding, resource: { buffer } })) });
    this.canvas = document.createElement("canvas"); this.canvas.width = px; this.canvas.height = Math.round(px * 1.25);
    this.ctx = this.canvas.getContext("webgpu"); this.ctx.configure({ device: d, format: g.format, alphaMode: "premultiplied" });
    this.tex = new THREE.CanvasTexture(this.canvas); this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.premultiplyAlpha = true; this.tex.generateMipmaps = false; this.tex.minFilter = THREE.LinearFilter;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor }));
    this.mesh.matrixAutoUpdate = false; this.mesh.frustumCulled = false; this.mesh.renderOrder = 50; this.mesh.visible = false; this.mesh.userData.fluid = true;
    scene.add(this.mesh); this.scene = scene; this.src = null;
  }
  /** Take a source: an empty box of air around it. */
  start(src) {
    this.src = src; this.t = 0; this.frame = 0; this.idle = 0; this.sig = null; this.maskAt = -1; this.org = null;
    const e = this.g.device.createCommandEncoder(); for (const k of ["vA", "vB", "sA", "sC", "pA", "pB"]) e.clearBuffer(this.B[k]);
    this.g.device.queue.submit([e.finish()]);
  }
  stop() { this.src = null; this.mesh.visible = false; }
  /** The air box stays where it was made while the source moves a little in it; it goes along when the source leaves the middle. */
  place() {
    const s = this.src, W = s.W, p = s.pos, o = this.org;
    if (o && Math.hypot(p.x - o.x, p.y - s.foot * W - o.y, p.z - o.z) < 0.2 * W) return;
    if (o && p.distanceTo(o) > W) { const keep = s; this.start(keep); }
    this.org = new THREE.Vector3(p.x, p.y - s.foot * W, p.z); this.sig = null;
  }
  /** Which cells are solid: the surfaces of the objects in the box, sampled closer than a cell. */
  mask(groups) {
    const h = this.src.W / MX, o = this.org, box = new THREE.Box3(new THREE.Vector3(o.x - this.src.W / 2, o.y, o.z - this.src.W / 2), new THREE.Vector3(o.x + this.src.W / 2, o.y + MY * h, o.z + this.src.W / 2));
    const list = [], b = new THREE.Box3(); let sig = 0;
    for (const g of groups) g.traverseVisible((m) => {
      if (!m.isMesh || !m.layers.isEnabled(0) || !m.geometry.attributes.position || SHAPE.test(m.name) || m.material?.transparent) return;
      m.geometry.boundingBox || m.geometry.computeBoundingBox();
      if (!b.copy(m.geometry.boundingBox).applyMatrix4(m.matrixWorld).intersectsBox(box)) return;
      list.push(m); const e = m.matrixWorld.elements; sig += (e[0] + 2 * e[1] + 3 * e[5] + 5 * e[6] + 7 * e[8]) + 1e3 * (e[12] + 2 * e[13] + 3 * e[14]);
    });
    sig = Math.round(sig * 200) + list.length * 1e7;
    if (sig === this.sig) return;
    this.sig = sig;
    const near = [0, 1, -1, MX, -MX, MX * MY, -MX * MY];      // walls three voxels thick: a cell of the grid is wider than one
    const bits = new Uint32Array(MX * MY * MZ / 32), A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), ox = o.x - this.src.W / 2, oz = o.z - this.src.W / 2;
    for (const m of list) {
      const P = m.geometry.attributes.position, ix = m.geometry.index, n = ix ? ix.count : P.count;
      for (let i = 0; i + 2 < n; i += 3) {
        A.fromBufferAttribute(P, ix ? ix.getX(i) : i).applyMatrix4(m.matrixWorld); B.fromBufferAttribute(P, ix ? ix.getX(i + 1) : i + 1).applyMatrix4(m.matrixWorld); C.fromBufferAttribute(P, ix ? ix.getX(i + 2) : i + 2).applyMatrix4(m.matrixWorld);
        if (Math.max(A.y, B.y, C.y) < box.min.y || Math.min(A.y, B.y, C.y) > box.max.y || Math.max(A.x, B.x, C.x) < box.min.x || Math.min(A.x, B.x, C.x) > box.max.x) continue;
        const k = Math.min(200, Math.max(1, Math.ceil(Math.max(A.distanceTo(B), B.distanceTo(C), C.distanceTo(A)) / (0.8 * h))));
        for (let u = 0; u <= k; u++) for (let v = 0; u + v <= k; v++) {
          const w = k - u - v, x = ((A.x * w + B.x * u + C.x * v) / k - ox) / h | 0, y = ((A.y * w + B.y * u + C.y * v) / k - o.y) / h, z = ((A.z * w + B.z * u + C.z * v) / k - oz) / h | 0;
          if (y < 1 || y >= MY - 1 || x < 1 || x >= MX - 1 || z < 1 || z >= MZ - 1) continue;
          const q = x + MX * ((y | 0) + MY * z);
          for (const j of near) bits[(q + j) >> 5] |= 1 << ((q + j) & 31);
        }
      }
    }
    // the source itself is open, and a little way out of it
    const s = this.src, r = Math.max(s.r / h, 2.5 * MX / this.n[0]) + 1, q = new THREE.Vector3();
    for (let k = 0; k < 4; k++) {
      q.copy(s.pos).addScaledVector(s.dir, k * r * h * 0.8); const cx = (q.x - ox) / h, cy = (q.y - o.y) / h, cz = (q.z - oz) / h;
      for (let z = Math.max(0, cz - r | 0); z < Math.min(MZ, cz + r); z++) for (let y = Math.max(0, cy - r / s.flat | 0); y < Math.min(MY, cy + r / s.flat); y++) for (let x = Math.max(0, cx - r | 0); x < Math.min(MX, cx + r); x++)
        if (Math.hypot(x - cx, (y - cy) * s.flat, z - cz) < r) { const j = x + MX * (y + MY * z); bits[j >> 5] &= ~(1 << (j & 31)); }
    }
    this.g.device.queue.writeBuffer(this.B.mask, 0, bits);
  }
  step(dt, power) {
    const s = this.src, K = s.K, n = this.n, h = s.W / n[0], d = this.g.device, o = this.org;
    const sub = Math.min(5, Math.max(s.kind === "fire" ? 5 : 1, Math.ceil(Math.max(K.v * 1.6, Math.sqrt(K.a * s.W * 0.4)) * dt / (2.5 * h)))), ds = dt / sub, wg = n.map((x) => Math.ceil(x / 4));
    for (let k = 0; k < sub; k++) {
      const b = new ArrayBuffer(144), u = new Uint32Array(b), f = new Float32Array(b), v = K.v / h;
      u.set([n[0], n[1], n[2], this.frame++], 0);
      f.set([(s.pos.x - o.x) / h + n[0] / 2, (s.pos.y - o.y) / h, (s.pos.z - o.z) / h + n[2] / 2, Math.max(1.9, s.r / h) * (K.mode === 1 && s.r / h < 4 ? 1 : 1.15)], 4);
      f.set([s.dir.x * v, s.dir.y * v, s.dir.z * v, K.mode === 1 ? 1 : 0, ds, this.t, K.a / h, K.vort, K.decay, K.cool, K.burn, K.ign, K.rate, K.heat, K.yield, K.exp,
        K.puff, h, Math.min(0.07, K.D * ds / (h * h)), K.mode === 1 ? 1 : 0, K.damp, 0, K.etemp, K.jit * v, power, s.flat, 0, 0], 8);
      d.queue.writeBuffer(this.B.sim, 0, b);
      const e = d.createCommandEncoder(), p = e.beginComputePass(), run = (name, bg) => { p.setPipeline(this.g.pipe[name]); p.setBindGroup(0, bg); p.dispatchWorkgroups(...wg); };
      for (const [name, bg] of this.steps) run(name, bg);
      for (let j = 0; j < JACOBI; j++) run("jac", this.jac[j & 1]);
      run("proj", this.proj); p.end();
      e.copyBufferToBuffer(this.B.vB, 0, this.B.vA, 0, this.cells * 16); e.copyBufferToBuffer(this.B.sC, 0, this.B.sA, 0, this.cells * 16);
      d.queue.submit([e.finish()]); this.t += ds;
    }
  }
  /** March the volume from the viewer's camera onto the plane through the source, just wide enough for the box. */
  draw(camera, key, marches) {
    const s = this.src, o = this.org, W = s.W, H = W * 1.5, eye = camera.getWorldPosition(new THREE.Vector3());
    const n = camera.getWorldDirection(new THREE.Vector3()), right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0), up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
    const p0 = s.pos.clone().addScaledVector(n, s.K.mode === 1 ? 0 : -Math.max(s.r, 1.5 * W / this.n[0])), dist = p0.clone().sub(eye).dot(n), q = new THREE.Vector3();
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, behind = false;
    for (let i = 0; i < 8; i++) {
      q.set(o.x + (i & 1 ? 0.5 : -0.5) * W, o.y + (i & 2 ? H : 0), o.z + (i & 4 ? 0.5 : -0.5) * W).sub(eye);
      const z = q.dot(n); if (z < 0.05 * W) { behind = true; break; }
      const x = q.dot(right) * dist / z, y = q.dot(up) * dist / z; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    if (dist <= camera.near) { this.mesh.visible = false; return; }
    if (behind) { const t = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * dist * 1.02; y1 = t; y0 = -t; x1 = t * camera.aspect; x0 = -x1; }     // the camera is in the box: the whole picture
    const ctr = eye.clone().addScaledVector(n, dist).addScaledVector(right, (x0 + x1) / 2).addScaledVector(up, (y0 + y1) / 2);
    right.multiplyScalar((x1 - x0) / 2); up.multiplyScalar((y1 - y0) / 2);
    this.mesh.matrix.makeBasis(right, up, n.clone().negate()).setPosition(ctr); this.mesh.matrixWorldNeedsUpdate = true;
    const b = new ArrayBuffer(144), f = new Float32Array(b), K = s.K;
    f.set([eye.x - o.x, eye.y - o.y, eye.z - o.z, this.t, ctr.x - o.x, ctr.y - o.y, ctr.z - o.z, 0, right.x, right.y, right.z, 0, up.x, up.y, up.z, 0, W, H, W, K.mode], 0);
    new Uint32Array(b).set([...this.n, marches], 20);
    f.set([K.look[0] / W, K.look[1], K.look[2], K.look[3], key.x, key.y, key.z, 1.5], 24);
    const d = this.g.device; d.queue.writeBuffer(this.B.look, 0, b);
    const e = d.createCommandEncoder(), p = e.beginRenderPass({ colorAttachments: [{ view: this.ctx.getCurrentTexture().createView(), loadOp: "clear", storeOp: "store", clearValue: [0, 0, 0, 0] }] });
    p.setPipeline(this.g.draw); p.setBindGroup(0, this.drawBG); p.draw(3); p.end(); d.queue.submit([e.finish()]);
    this.tex.needsUpdate = true; this.mesh.visible = true;
  }
  dispose() { for (const b of Object.values(this.B)) b.destroy(); this.scene.remove(this.mesh); this.tex.dispose(); this.mesh.material.dispose(); this.mesh.geometry.dispose(); }
}

/** The end a fixed shape comes out of, its direction and its radius there, in the shape's own frame. */
function mouth(o) {
  const pts = [], inv = o.matrixWorld.clone().invert(), v = new THREE.Vector3();
  o.traverse((m) => { const P = m.isMesh && m.geometry.attributes.position; if (P) for (let i = 0; i < P.count; i += Math.max(1, P.count >> 10)) pts.push(v.fromBufferAttribute(P, i).applyMatrix4(m.matrixWorld).clone()); });
  if (pts.length < 4) return null;
  const b = new THREE.Box3().setFromPoints(pts), size = b.getSize(new THREE.Vector3());
  // along its longest side; one that is wider than tall rises from its whole base
  let ax = new THREE.Vector3(0, 1, 0);
  if (size.y < 0.95 * Math.max(size.x, size.z)) { if (size.y < 0.6 * Math.min(size.x, size.z) + 1e-9 || Math.abs(size.x - size.z) < 0.15 * size.x) ax = null; else ax.set(size.x > size.z ? 1 : 0, 0, size.x > size.z ? 0 : 1); }
  if (ax) {      // refine: the line through the centres of the two halves (slanted jets)
    for (let k = 0; k < 3; k++) { const c = b.getCenter(new THREE.Vector3()), lo = new THREE.Vector3(), hi = new THREE.Vector3(); let a = 0, z = 0; for (const p of pts) if (p.clone().sub(c).dot(ax) < 0) { lo.add(p); a++; } else { hi.add(p); z++; } if (!a || !z) break; ax = hi.divideScalar(z).sub(lo.divideScalar(a)).normalize(); }
  }
  const dir = ax || new THREE.Vector3(0, 1, 0), t = pts.map((p) => p.dot(dir)), t0 = Math.min(...t), t1 = Math.max(...t), L = t1 - t0;
  const end = (f) => { const q = pts.filter((_, i) => f(t[i])), c = q.reduce((a, p) => a.add(p), new THREE.Vector3()).divideScalar(q.length); return { c, r: q.reduce((a, p) => Math.max(a, p.clone().sub(c).projectOnPlane(dir).length()), 0) }; };
  let A = end((x) => x < t0 + 0.12 * L); const Z = end((x) => x > t1 - 0.12 * L);
  if (ax && Z.r < 0.75 * A.r && !(dir.y > 0.8 && Z.r > 0.3 * A.r)) { A = Z; dir.negate(); }
  return { pos: A.c.applyMatrix4(inv), dir: dir.clone().transformDirection(inv), r: Math.min(A.r, 0.35 * Math.max(size.x, size.z)), L: Math.max(size.x, size.y, size.z), flat: ax ? 1 : 3 };
}

export class Fluids {
  /** opts: {on, grid: cells across, px: picture width, marches, maxStep: most seconds simulated per drawn frame} */
  constructor(stage, world, opts = {}) {
    this.stage = stage; this.world = world; this.on = opts.on !== false; this.o = { grid: 64, px: 384, marches: 72, maxStep: 1 / 15, ...opts };
    this.sources = new Map(); this.plumes = []; this.state = "gpu" in navigator && navigator.gpu ? "ready" : "none"; this.t = 0;
    // ambient occlusion draws the scene's normals: the plumes are not surfaces
    const ao = stage.gtao, hide = ao._overrideVisibility.bind(ao); ao._overrideVisibility = () => { hide(); for (const p of this.plumes) if (p.mesh.visible) { p.mesh.visible = false; ao._visibilityCache.push(p.mesh); } };
  }
  get available() { return this.state !== "none"; }
  /** Where this object can burn, smoke or steam. */
  find(s) {
    if (this.sources.has(s)) return this.sources.get(s);
    const tw = s.tw, spec = SOURCES[s.id] || {}, list = [], groups = new Map();
    tw.group.updateMatrixWorld(true);
    for (const e of tw.B.effects) {
      const o = e.kind === "visibility" && tw.byPath.get(e.target), name = e.target?.split("/").pop();
      if (!o || !SHAPE.test(name)) continue;
      const kind = kindOf(name), key = kind === "fire" ? "fire:" + o.parent?.uuid : name.replace(/_\d+[a-z]?$/, "");   // steam_0a, steam_0b...: the wisps of one cloud
      if (groups.has(key)) { groups.get(key).shapes.push(o); continue; }
      const src = { s, name, kind, shapes: [o], ...(spec[kind] || spec[name] || {}) }; groups.set(key, src); list.push(src);
    }
    for (const x of spec.extra || []) { const at = [...tw.byPath].filter(([p]) => p.includes("/Bodies/") && x.part.test(p.split("/").pop())).map(([, o]) => o); if (at.length) list.push({ s, shapes: [], at, ...x }); }
    for (const src of [...list]) {
      const o = src.at?.[0] || src.shapes.find((q) => /core|outer/.test(q.name)) || src.shapes[0], was = o.scale.clone(), m = mouth(o); o.scale.copy(was);
      if (!m) { list.splice(list.indexOf(src), 1); continue; }
      src.node = o; src.local = m; src.K = KIND[src.kind]; src.foot = src.kind === "fire" ? 0.235 : 0.14;      // how high in its box of air the source is
      const r = src.r, W = src.W, flat = src.flat;
      src.r = r ?? m.r; src.W = W ?? Math.min(1.4, Math.max(0.12, src.kind === "steam" ? 5 * m.L : 3 * m.L)); src.flat = flat ?? m.flat;
      if (src.at) { const b = new THREE.Box3(); for (const q of src.at) b.expandByObject(q); const c = b.getCenter(new THREE.Vector3()); c.y = b.max.y + (src.lift ?? 0.01); m.pos = o.worldToLocal(c); m.up = true; }
      src.pos = new THREE.Vector3(); src.dir = new THREE.Vector3(0, 1, 0);
    }
    this.sources.set(s, list);
    return list;
  }
  /** How strongly a source gives now (0 = not at all). */
  power(src) {
    if (src.power) return Math.max(0, Math.min(1, src.power(src.s.tw.S, src.s.hold || {}) || 0));
    for (let o = src.node; o; o = o.parent) if (!o.visible) return 0;
    return 1;
  }
  /** On a slow graphics card: a coarser grid and picture when the viewer falls under some 25 pictures a second. */
  pace() {
    if (!this.o.adapt) return;
    const now = performance.now(), d = now - (this.last || now); this.last = now;
    if (d > 500 || !this.plumes.some((p) => p.src && p.t > 0.5)) { this.slow = 0; return; }
    this.slow = (this.slow || 0) * 0.97 + d * 0.03;
    if (this.slow < 40 || this.o.grid <= 32) return;
    this.o.grid = this.o.grid > 48 ? 48 : 32; this.o.px = Math.round(this.o.px * 0.7); this.o.marches = Math.round(this.o.marches * 0.75); this.slow = 0;
    const was = this.plumes.map((p) => p.src).filter(Boolean);
    for (const p of this.plumes) p.dispose();
    this.plumes = was.map((x) => { const p = new Plume(gpu, this.stage.scene, this.o.grid, this.o.px); p.start(x); return p; });
  }
  shapes(src, shown) { for (const o of src.shapes) o.traverse((m) => { if (shown) m.layers.enable(0); else m.layers.disable(0); }); }
  setOn(on) { this.on = on; if (!on) { for (const l of this.sources.values()) for (const x of l) this.shapes(x, true); for (const p of this.plumes) p.stop(); } }

  /** Before the scene is drawn: the plumes go on for the world's time since the last picture. */
  update() {
    const t = this.world.t; let dt = t - this.t; this.t = t;
    if (!this.on || this.state === "none") return;
    const live = [...this.world.sessions.values()];
    for (const s of this.sources.keys()) if (!live.includes(s)) { for (const p of this.plumes) if (p.src?.s === s) p.stop(); this.sources.delete(s); }
    const act = []; for (const s of live) for (const x of this.find(s)) { x.now = this.power(x); if (x.now > 0.01) act.push(x); }
    if (!act.length && !this.plumes.some((p) => p.src)) return;
    if (this.state === "ready") { this.state = "opening"; this.opening = openGpu().then((g) => { gpu = g; this.state = g ? "on" : "none"; this.onready?.(); }).catch((e) => { console.warn("fluid:", e.message); this.state = "none"; }); }
    if (this.state !== "on") return;
    if (gpu.lost || gpu.errors.length > 20) { this.setOn(false); this.on = true; this.state = "none"; return; }
    this.pace();
    act.sort((a, b) => b.now - a.now);
    for (const x of act) {
      if (this.plumes.some((p) => p.src === x)) continue;
      let p = this.plumes.find((q) => !q.src);
      if (!p && this.plumes.length < MAX) this.plumes.push(p = new Plume(gpu, this.stage.scene, this.o.grid, this.o.px));
      if (!p) p = this.plumes.find((q) => q.src.now <= 0.01);
      if (p) p.start(x);
    }
    dt = dt < 0 ? 0 : Math.min(dt, this.o.maxStep);
    const groups = live.map((s) => s.tw.group);
    for (const p of this.plumes) {
      const x = p.src; if (!x) continue;
      if (x.now > 0.01) p.idle = 0; else if ((p.idle += dt) > (x.K.mode === 2 ? 5 : 2.5)) { p.stop(); this.shapes(x, true); continue; }
      x.node.updateWorldMatrix(true, false);
      x.pos.copy(x.local.pos).applyMatrix4(x.node.matrixWorld);
      if (x.kind === "steam" && x.local.flat === 1) x.dir.copy(x.local.dir).transformDirection(x.node.matrixWorld); else x.dir.set(0, 1, 0);
      if (x.lift && !x.at) x.pos.y += x.lift;
      this.shapes(x, false);
      p.place(); if (p.maskAt < 0 || p.t - p.maskAt > 0.4) { p.mask(groups); p.maskAt = p.t; }
      for (let left = dt; left > 1e-4; left -= 1 / 60) p.step(Math.min(left, 1 / 60), x.now);
      p.draw(this.stage.camera, this.stage.key.position.clone().sub(this.stage.key.target.position).normalize(), this.o.marches);
    }
  }
}
