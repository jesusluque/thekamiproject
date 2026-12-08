// A flexo twin in three.js: the scene composed from its USD (USDComposer), its effects applied to that scene,
// its bodies moved by forward kinematics (as tools/twin_runtime.py does), its function run by flexo's twin_runtime.mjs.
import * as THREE from "three";
import { USDComposer } from "three/addons/loaders/usd/USDComposer.js";
import * as RT from "/flexo/twin_runtime.mjs";
import { parseUsda, parseUsdaLayer, parseUsdcLayer, isUsdc, subLayersOf, variantLooks } from "./usda.js";
import { Physics, readDecl } from "./physics.js";

// --- every material the composer builds remembers its USD path (the composer makes one per mesh)
const _apply = USDComposer.prototype._applyMaterial;
USDComposer.prototype._applyMaterial = function (material, materialPath) {
  const r = _apply.call(this, material, materialPath);
  const p = String(materialPath).replace(/^<|>$/g, "");
  material.userData.usdPath = p;
  material.name = p.split("/").pop();
  return r;
};

/** A planar uv1 over a flat screen mesh (0..1 across its face, left to right as seen from the front, Z up). */
export function planarUV(o) {
  const g = o.geometry, P = g.attributes.position, N = g.attributes.normal;
  g.computeBoundingBox();
  const size = g.boundingBox.getSize(new THREE.Vector3());
  // the thinnest extent is the face normal; up = Z (the USD's up) unless that is the thin one; sign from the normals
  const ext = [size.x, size.y, size.z], thin = ext.indexOf(Math.min(...ext));
  const axis = (k) => new THREE.Vector3(k === 0 ? 1 : 0, k === 1 ? 1 : 0, k === 2 ? 1 : 0);
  const n = axis(thin);
  if (N) { let sum = 0; for (let i = 0; i < N.count; i++) sum += [N.getX(i), N.getY(i), N.getZ(i)][thin]; if (sum < 0) n.negate(); }
  const up = axis(thin === 2 ? 1 : 2);
  const right = new THREE.Vector3().crossVectors(up, n).normalize();
  o.updateWorldMatrix(true, false);                // the picture reads left to right as seen from the front (+X world)
  if (right.clone().transformDirection(o.matrixWorld).x < 0) right.negate();
  const u = new Float32Array(P.count), v = new Float32Array(P.count);
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  const p = new THREE.Vector3();
  for (let i = 0; i < P.count; i++) {
    p.fromBufferAttribute(P, i); u[i] = p.dot(right); v[i] = p.dot(up);
    u0 = Math.min(u0, u[i]); u1 = Math.max(u1, u[i]); v0 = Math.min(v0, v[i]); v1 = Math.max(v1, v[i]);
  }
  const uv1 = new Float32Array(P.count * 2);
  for (let i = 0; i < P.count; i++) { uv1[2 * i] = (u[i] - u0) / (u1 - u0 || 1); uv1[2 * i + 1] = (v[i] - v0) / (v1 - v0 || 1); }
  g.setAttribute("uv1", new THREE.BufferAttribute(uv1, 2));
}

// ------------------------------------------------------------------ forward kinematics (twin_runtime.py)
function jointMatrix(j, q) {
  const d = q - j.rest, [x, y, z] = j.axis, a = j.anchor;
  const M = new THREE.Matrix4();
  if (j.type === "revolute" || j.type === "screw") {
    const th = d * Math.PI / 180, c = Math.cos(th), s = Math.sin(th);
    const R = [[c + x * x * (1 - c), x * y * (1 - c) - z * s, x * z * (1 - c) + y * s],
      [y * x * (1 - c) + z * s, c + y * y * (1 - c), y * z * (1 - c) - x * s],
      [z * x * (1 - c) - y * s, z * y * (1 - c) + x * s, c + z * z * (1 - c)]];
    const t = [0, 1, 2].map((i) => a[i] - (R[i][0] * a[0] + R[i][1] * a[1] + R[i][2] * a[2])
      + (j.type === "screw" ? j.axis[i] * d / 360 * j.pitch * 0.001 : 0));
    M.set(R[0][0], R[0][1], R[0][2], t[0], R[1][0], R[1][1], R[1][2], t[1], R[2][0], R[2][1], R[2][2], t[2], 0, 0, 0, 1);
  } else if (j.type === "prismatic") {
    M.makeTranslation(x * d * 0.001, y * d * 0.001, z * d * 0.001);
  }
  return M;
}

function bodyMatrices(B, jv) {
  const byChild = {};
  for (const j of B.joints) { byChild[j.child] = j; }
  const T = {};
  const get = (b, depth = 0) => {
    if (T[b]) { return T[b]; }
    const j = byChild[b];
    T[b] = !j || depth > 64 ? new THREE.Matrix4()
      : get(j.parent, depth + 1).clone().multiply(jointMatrix(j, jv[j.id] ?? j.rest));
    return T[b];
  };
  for (const b of B.bodies) { get(b); }
  return T;
}

// what a colorway variant may change on a material (UsdPreviewSurface / OpenPBR inputs as the composer maps them)
const VARIANT_PROPS = ["color", "map", "metalness", "metalnessMap", "roughness", "roughnessMap", "normalMap", "emissive",
  "emissiveMap", "emissiveIntensity", "opacity", "alphaMap", "transmission", "ior", "clearcoat", "clearcoatRoughness",
  "specularIntensity", "specularColor", "sheen", "sheenColor", "sheenRoughness", "thickness", "attenuationColor",
  "attenuationDistance", "aoMap", "iridescence"];

// ------------------------------------------------------------------ the twin: USD -> three scene + function
export class Twin {
  /** Read package/<id>/<id>.usda and build the twin; onStatus gets progress lines. */
  static async load(id, onStatus = () => {}, opts = {}) {
    const base = `/pkg/${id}/`;
    onStatus(`Reading ${id}.usda…`);
    const T = { t0: performance.now() }, lap = (k) => { T[k] = Math.round(performance.now() - T.t0); };
    const get = async (file) => {
      const res = await fetch(base + file);
      if (!res.ok) throw new Error(`${id}: cannot read ${file} (HTTP ${res.status})`);
      return res;
    };
    const tooBig = (res, file) => {
      const bytes = +res.headers.get("content-length") || 0;
      if (bytes <= 0x1fffffe8) return false;       // V8's longest string: such a layer cannot be read as text in a browser
      res.body?.cancel();
      throw new Error(`${id}: ${file} is ${(bytes / 1e9).toFixed(2)} GB, more than a browser can read as text (512 MB)`);
    };
    const res = await get(`${id}.usda`);
    tooBig(res, `${id}.usda`);
    const text = await res.text();
    const stamps = [`${res.headers.get("last-modified") || ""}|${text.length}`];
    // the root's subLayers (docs/SPEC.md §3), USDA or USDC, each with its own subLayers: strongest first
    const more = [];
    let size = text.length;
    const sub = async (file, from) => {
      const f = new URL(file, `http://x/${from}`).pathname.slice(1);
      const r = await get(f);
      const buf = await r.arrayBuffer();
      stamps.push(`${f}|${r.headers.get("last-modified") || ""}|${buf.byteLength}`);
      size += buf.byteLength;
      if (isUsdc(buf)) { more.push(parseUsdcLayer(buf)); return; }
      if (buf.byteLength > 0x1fffffe8) throw new Error(`${id}: ${f} is too big to read as text`);
      const t = new TextDecoder().decode(buf);
      more.push(parseUsdaLayer(t));
      for (const s of subLayersOf(t)) await sub(s, f);
    };
    const layers = subLayersOf(text);
    lap("fetch");
    onStatus(`Parsing the USD (${(size / 1e6).toFixed(1)} MB${layers.length ? `, ${layers.length + 1} layers` : ""})…`);
    await new Promise((r) => setTimeout(r, 0));
    for (const s of layers) await sub(s, `${id}.usda`);
    const stamp = stamps.join("|");
    const { data, L, B } = parseUsda(text, more, opts.variant ? { variants: { colorway: opts.variant } } : {});
    lap("parse");
    onStatus("Composing the scene…");
    await new Promise((r) => setTimeout(r, 0));
    const composer = new USDComposer();
    const group = composer.compose(data, {}, {}, base);
    lap("compose");
    await Promise.allSettled(composer.texturePromises);
    lap("textures");
    const tw = new Twin(id, L, B, group);
    tw.stamp = stamp;
    tw.composer = composer;
    tw.variant = B.variants ? L.variantSets.find((s) => s.set === B.variants.set)?.current ?? B.variants.default : null;
    lap("twin");
    await tw.initPhysics(onStatus, opts.physics);
    lap("physics");
    delete T.t0;
    console.info(`${id}: loaded ${(size / 1e6).toFixed(1)} MB (${more.length + 1} layers) in ms ${JSON.stringify(T)}`);
    return tw;
  }

  /** Free what the twin holds outside JS's garbage collector: its MuJoCo model, and the GPU's geometries,
   *  materials and textures (the caller has taken its group out of the scene). */
  dispose() {
    this.phys?.dispose?.(); this.phys = null;
    const seen = new Set();
    this.group.traverse((o) => {
      o.geometry?.dispose?.();
      for (const m of Array.isArray(o.material) ? o.material : o.material ? [o.material] : []) {
        if (seen.has(m)) continue;
        seen.add(m);
        for (const v of Object.values(m)) if (v?.isTexture && !seen.has(v)) { seen.add(v); v.dispose(); }
        m.dispose();
      }
    });
  }

  /** Show another factory finish (docs/SPEC.md §4.1, the colorway variantSet): the materials under <root>/Looks are
   *  rebuilt with that variant over the layer and their values copied into the scene's materials (which effects
   *  hold). Visual only: no state, control or logic changes. Returns the variant's record. */
  setVariant(name) {
    const V = this.B.variants;
    if (!V) throw new Error(`${this.id} carries no colorway variants`);
    const rec = V.variants.find((v) => v.slug === name);
    if (!rec) throw new Error(`unknown variant '${name}'; variants: ${V.variants.map((v) => v.slug).join(", ")}`);
    if (name === this.variant) return rec;
    const look = variantLooks(this.L, V.set, name);
    if (look) {
      const c = new USDComposer();
      Object.assign(c, { specsByPath: look.specs, assets: {}, externalVariantSelections: {}, basePath: this.composer?.basePath || `/pkg/${this.id}/`, texturePromises: [] });
      c._buildIndexes();
      const built = [];
      for (const [p, ms] of this.mats) if (p.startsWith(look.looks + "/")) built.push([c._buildMaterialForPath(p), ms]);
      // the composer finishes some maps once their image is read (a roughness channel swizzled into a new texture):
      // the values are copied now and again when every texture has loaded
      const copy = () => {
        for (const [nm, ms] of built) for (const m of ms) {
          for (const k of VARIANT_PROPS) {
            const v = nm[k];
            if (v && typeof v.copy === "function" && m[k] && typeof m[k].copy === "function" && !v.isTexture) m[k].copy(v);
            else if (v !== undefined) m[k] = v;
          }
          m.userData.base = { color: m.color.clone(), emissive: m.emissive.clone(), ei: m.emissiveIntensity };
          m.needsUpdate = true;
        }
      };
      copy();
      const token = (this._variantToken = {});
      // a page that draws on demand (not live) must draw again once the new textures are in: until then the maps
      // sample as black (roughness 0 = a mirror, an empty albedo)
      Promise.allSettled(c.texturePromises).then(() => { if (this._variantToken === token) { copy(); this.onRedraw?.(); } });
    }
    this.variant = name;
    return rec;
  }

  /** The physics layer: MuJoCo where the package's physics builds (mode "auto"), else kinematic with the reason. */
  async initPhysics(onStatus = () => {}, mode = "auto") {
    this.phys = null; this.physicsMode = "kinematic"; this.physicsNote = "";
    if (mode === "kinematic" || !this.B.bodies.length) { this.physicsNote = mode === "kinematic" ? "physics off" : "no bodies"; return; }
    const decl = await readDecl(this);
    if (decl.mode === "kinematic") { this.physicsNote = decl.why || "declared kinematic (twin:physics mode)"; return; }
    onStatus("Building the physics (MuJoCo)…");
    await new Promise((r) => setTimeout(r, 0));
    try {
      const t0 = performance.now();
      this.phys = await Physics.create(this, decl, this.stamp ? `${this.id}|${this.stamp}` : null);
      this.physicsMode = "dynamic";
      if (decl.cables?.length) this.physicsNote = "cables are not simulated in kami yet";
      console.info(`${this.id}: physics built in ${Math.round(performance.now() - t0)} ms (${this.phys.bodyNames.length} bodies, ${this.phys.m.ngeom} geoms${this.phys.cached ? ", from cache" : ""}) ${JSON.stringify(Object.fromEntries(Object.entries(this.phys.timing).map(([k, v]) => [k, Math.round(v)])))}`);
    } catch (e) {
      this.physicsNote = `kinematic fallback: ${e.message || e}`;
      console.warn(`${this.id}: ${this.physicsNote}`, e.stack || "");
      if (mode === "dynamic") throw e;
    }
  }

  /** What the twin would set kinematically: control joints (normalised over the joint range) + joint effects. */
  jointTargets(cv, ev) {
    const jv = {};
    for (const c of this.B.controls) {
      const j = this.jmap[c.joint];
      if (j && j.range) {
        const [lo, hi] = j.range, [r0, r1] = c.range;
        jv[j.id] = lo + Math.min(Math.max((cv[c.id] - r0) / Math.max(r1 - r0, 1e-9), 0), 1) * (hi - lo);
      }
    }
    for (const e of this.B.effects) if (e.kind === "joint" && e.target) jv[e.target.split("/").pop()] = Number(ev?.[e.name] ?? 0);
    return jv;
  }

  constructor(id, L, B, group) {
    this.id = id; this.L = L; this.B = B; this.group = group;
    this.fn = RT.load(B.js);
    this.RT = RT;
    // prim path -> Object3D (the composer names objects by prim name, one per prim)
    this.byPath = new Map();
    const walk = (obj, p) => {
      for (const ch of obj.children) {
        const cp = (p === "/" ? "/" : p + "/") + ch.name;
        if (!this.byPath.has(cp)) { this.byPath.set(cp, ch); }
        walk(ch, cp);
      }
    };
    walk(group, "/");
    this.mats = new Map();     // material prim path -> [three materials]
    group.traverse((o) => {
      if (!o.isMesh) { return; }
      o.castShadow = o.receiveShadow = true;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        const p = m.userData.usdPath;
        if (p) {
          if (!this.mats.has(p)) { this.mats.set(p, []); }
          this.mats.get(p).push(m);
          m.userData.base = { color: m.color.clone(), emissive: m.emissive.clone(), ei: m.emissiveIntensity };
        }
        if (m.transmission > 0 || m.opacity < 0.5) { m.transparent = true; m.depthWrite = false; }
      }
    });
    // what the stage itself hides (visibility = invisible), and the scene parts the viewer replaces
    for (const [p, o] of this.byPath) {
      if (this.L.get(p, "visibility") === "invisible") { o.visible = false; }
      const t = this.L.prim(p)?.fields.typeName;
      if (/Env\/(Floor|Sky|Camera)$/.test(p) || t === "Camera" || t === "DomeLight") { o.visible = false; }
      if (o.isLight) { o.userData.baseIntensity = o.intensity; }
    }
    // a body's rest transform (identity in flexo's flat packages; a legacy layered package models each body in its
    // own frame): the joints move it from there, T = FK(joint values) · rest
    this.rest = {};
    for (const b of B.bodies) {
      const o = this.byPath.get(`${B.root}/Bodies/${b}`);
      if (o) { o.matrixAutoUpdate = false; o.updateMatrix(); this.rest[b] = o.matrix.clone(); }
    }
    // cables and drawn lines: the target mesh gets the runtime's fixed topology; its points follow the state's array
    this.arrFx = [];
    for (const e of B.effects) {
      const M = e.arr?.mesh, o = e.target && this.byPath.get(e.target);
      if (!M || !e.arr.key || !o?.isMesh) continue;
      const top = e.kind === "cable" ? RT.cableTopology(M) : RT.polylineTopology(M);
      const idx = [];
      let at = 0;
      for (const n of top.counts) { for (let k = 1; k + 1 < n; k++) idx.push(top.indices[at], top.indices[at + k], top.indices[at + k + 1]); at += n; }
      const np = Math.max(...top.indices) + 1, g = new THREE.BufferGeometry();
      const P0 = L.num(e.target, "points", null), pos = new Float32Array(np * 3);
      if (Array.isArray(P0)) { const f = Array.isArray(P0[0]) ? P0.flat() : P0; if (f.length === pos.length) pos.set(f.map(Number)); }
      g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      o.geometry.dispose?.();
      o.geometry = g;
      o.frustumCulled = false;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) m.side = THREE.DoubleSide;
      this.arrFx.push({ e, o, M, last: null });
    }
    // a picture texture on a screen whose uv0 tiles (raster UVs far outside 0..1): show it once over the face (uv1)
    const pics = new Set(B.effects.filter((e) => e.kind === "emissive_texture" && e.target).flatMap((e) => this.mats.get(e.target) || []));
    group.traverse((o) => {
      if (!o.isMesh || !o.geometry.attributes.uv) { return; }
      const ms = (Array.isArray(o.material) ? o.material : [o.material]).filter((m) => pics.has(m) && m.emissiveMap);
      if (!ms.length) { return; }
      const uv = o.geometry.attributes.uv; let lo = Infinity, hi = -Infinity;
      for (let i = 0; i < uv.array.length; i++) { lo = Math.min(lo, uv.array[i]); hi = Math.max(hi, uv.array[i]); }
      if (lo >= -0.01 && hi <= 1.01) { return; }
      planarUV(o);
      for (const m of ms) { m.emissiveMap.channel = 1; if (m.map) { m.map.channel = 1; } m.needsUpdate = true; }
    });
    this.fills = new Map();
    for (const e of B.effects) {
      if (e.kind === "scale" && this.byPath.get(e.target)) {
        const o = this.byPath.get(e.target);
        o.matrixAutoUpdate = false; o.updateMatrix();
        this.fills.set(e.target, o.matrix.clone());
      }
    }
    this.jmap = Object.fromEntries(B.joints.map((j) => [j.id, j]));
    this.S = this.fn.init(); this.t = 0;
    this.cv = Object.fromEntries(B.controls.map((c) => [c.id, c.default]));
    this.ev = this.fn.effects(this.S, this.cv, 0);
    this.apply();
  }

  /** Frame i of a recorded timeline R {T, C, X, E} becomes the twin's state. */
  setFrame(R, i) {
    this.t = R.T[i];
    this.cv = Object.fromEntries(this.B.controls.map((c) => [c.id, R.C[c.id][i]]));
    this.S = Object.fromEntries(this.B.states.map((s) => [s.id, R.X[s.id][i]]));
    this.ev = Object.fromEntries(this.B.effects.map((e) => [e.name, R.E[e.name][i]]));
    if (R.J) this.JV = R.J[i];
    if (R.K) for (const k in R.K) this.S[k] = R.K[k][i];
    this.apply();
  }

  /** Show frame i of a recorded timeline without touching the live state (the world keeps stepping from it). */
  showFrame(R, i) {
    const live = { t: this.t, cv: this.cv, S: this.S, ev: this.ev, JV: this.JV };
    this.setFrame(R, i);
    Object.assign(this, live);
  }

  /** Effects -> scene, as tools/twin_runtime.py make_tracks writes them into USD. */
  apply() {
    const B = this.B;
    const jv = this.phys && this.JV ? this.JV : this.jointTargets(this.cv, null);   // dynamic: where the physics put them
    for (const e of B.effects) {
      const v = Number(this.ev[e.name] ?? 0);
      const tgt = e.target;
      if (!tgt) { continue; }
      if (e.kind === "joint") { if (!(this.phys && this.JV)) jv[tgt.split("/").pop()] = v; continue; }
      if (e.kind === "visibility") { const o = this.byPath.get(tgt); if (o) { o.visible = v > 0.5; } continue; }
      if (e.kind === "light") {
        const o = this.byPath.get(tgt);
        if (o && o.isLight) { o.intensity = (o.userData.baseIntensity || 1) * Math.max(v, 0); }
        continue;
      }
      if (e.kind === "scale") {
        const o = this.byPath.get(tgt), base = this.fills.get(tgt);
        if (o && base) {
          const s = Math.max(v, 1e-4);
          o.matrix.copy(base).multiply(new THREE.Matrix4().set(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, s, e.scaleBase * (1 - s), 0, 0, 0, 1));
          o.matrixWorldNeedsUpdate = true;
        }
        continue;
      }
      const ms = this.mats.get(tgt);
      if (!ms) { continue; }
      const col = e.color || [1, 1, 1];
      for (const m of ms) {
        if (e.kind === "emissive") {
          m.emissive.setRGB(col[0], col[1], col[2], THREE.LinearSRGBColorSpace);
          m.emissiveIntensity = Math.max(v, 0) * 2.0;
        } else if (e.kind === "color") {
          if (!m.map) { m.color.setRGB(col[0] * v, col[1] * v, col[2] * v, THREE.LinearSRGBColorSpace); }
        } else if (e.kind === "emissive_texture") {
          if (m.emissiveMap) {        // a connected emissiveColor texture: the factor must be white or the map multiplies to black
            if (m.emissive.r + m.emissive.g + m.emissive.b === 0) m.emissive.setRGB(1, 1, 1);
            m.emissiveIntensity = Math.max(v, 0);
          } else { m.emissive.setScalar(Math.max(v, 0)); }
        } else if (e.kind === "material_param") {
          const p = e.param || "roughness";
          if (p === "roughness") { m.roughness = v; } else if (p === "metallic") { m.metalness = v; }
          else if (p === "opacity") { m.opacity = v; m.transparent = v < 1; }
          else if (p === "coat") { m.clearcoat = v; } else if (p === "transmission") { m.transmission = v; }
        }
      }
    }
    for (const a of this.arrFx) {        // cable nodes / a drawn line, from the state (twin_runtime cableMesh / polylineMesh)
      const xs = this.S?.[a.e.arr.key];
      if (!xs || !xs.length) continue;
      if (a.last && a.last.length === xs.length) { let same = true; for (let i = 0; i < xs.length; i++) if (a.last[i] !== +xs[i]) { same = false; break; } if (same) continue; }
      a.last = Float64Array.from(xs, Number);
      const pts = a.e.kind === "cable" ? RT.cableMesh(a.M, xs) : RT.polylineMesh(a.M, xs);
      const P = a.o.geometry.attributes.position;
      if (pts.length !== P.count) continue;
      for (let i = 0; i < pts.length; i++) P.setXYZ(i, pts[i][0], pts[i][1], pts[i][2]);
      P.needsUpdate = true;
      a.o.geometry.computeVertexNormals();
      a.o.geometry.computeBoundingSphere();
    }
    if (B.bodies.length) {
      const T = bodyMatrices(B, jv);
      for (const b of B.bodies) {
        const o = this.byPath.get(`${B.root}/Bodies/${b}`);
        if (o) { o.matrix.copy(T[b]).multiply(this.rest[b]); o.matrixWorldNeedsUpdate = true; }
      }
    }
  }
}
