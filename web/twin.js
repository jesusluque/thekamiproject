// kami: a flexo twin, read from its USD by three.js (USDAParser + USDComposer), run by the JS it carries
// (/<obj>/Function twin:script:js, through flexo's twin_runtime.mjs), its effects applied to the three scene.
import * as THREE from "three";
import { USDAParser } from "three/addons/loaders/usd/USDAParser.js";
import { USDComposer } from "three/addons/loaders/usd/USDComposer.js";
import * as RT from "/flexo/twin_runtime.mjs";

// --- every material the composer builds remembers its USD path (the composer makes one per mesh)
const _apply = USDComposer.prototype._applyMaterial;
USDComposer.prototype._applyMaterial = function (material, materialPath) {
  const r = _apply.call(this, material, materialPath);
  const p = String(materialPath).replace(/^<|>$/g, "");
  material.userData.usdPath = p;
  material.name = p.split("/").pop();
  return r;
};

// ------------------------------------------------------------------ USDA text: triple-quoted strings, done right
// three's USDAParser finds ''' / """ anywhere, even inside another string (a ZX Spectrum key is labelled '''), and
// then mis-reads the rest of the layer. Here every string is scanned in order and each triple-quoted one becomes an
// ordinary "..." string with \n and \" escapes, so the parser never sees a triple quote.
export function normalizeUsda(text) {
  const out = [];
  let i = 0, last = 0;
  const n = text.length;
  while (i < n) {
    const ch = text.charCodeAt(i);
    if (ch === 35) {                                   // # comment to the end of the line
      const e = text.indexOf("\n", i); i = e < 0 ? n : e; continue;
    }
    if (ch === 34 || ch === 39) {                      // " or '
      const q = text[i];
      if (text[i + 1] === q && text[i + 2] === q) {   // triple
        const end = text.indexOf(q + q + q, i + 3);
        const body = text.slice(i + 3, end < 0 ? n : end);
        out.push(text.slice(last, i));
        let b = "";
        for (let k = 0; k < body.length; k++) {
          const c = body[k];
          if (c === "\\") { b += c + (body[k + 1] ?? ""); k++; }
          else if (c === '"') b += '\\"';
          else if (c === "'") b += "\\'";
          else if (c === "\n") b += "\\n";
          else if (c !== "\r") b += c;
        }
        out.push('"' + b + '"');
        i = end < 0 ? n : end + 3; last = i; continue;
      }
      const s0 = i;
      for (i = i + 1; i < n; i++) {                   // single-line string with escapes
        const c = text.charCodeAt(i);
        if (c === 92) i++; else if (text[i] === q || c === 10) break;
      }
      i++;
      const seg = text.slice(s0 + 1, i - 1);
      if (seg.includes("\'\'\'") || seg.includes('"""')) {   // a triple inside: escape its quotes for the parser
        out.push(text.slice(last, s0 + 1));
        out.push(seg.replace(/(^|[^\\])(['"])/g, "$1\\$2").replace(/(^|[^\\])(['"])/g, "$1\\$2"));
        last = i - 1;
      }
      continue;
    }
    i++;
  }
  out.push(text.slice(last));
  return out.join("");
}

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

// ------------------------------------------------------------------ reading the USD layer (specsByPath)
export class Layer {
  constructor(specs) {
    this.specs = specs;
    this.attrs = new Map();        // "/prim/path" -> Map(attrName -> fields)
    for (const key of Object.keys(specs)) {
      const slash = key.lastIndexOf("/");
      const dot = key.indexOf(".", slash);
      if (dot < 0) { continue; }
      const prim = key.slice(0, dot);
      let name = key.slice(dot + 1);
      const sp = name.lastIndexOf(" ");
      if (sp >= 0) { name = name.slice(sp + 1); }   // "string fab:desc" -> "fab:desc"
      if (!this.attrs.has(prim)) { this.attrs.set(prim, new Map()); }
      this.attrs.get(prim).set(name, specs[key].fields);
    }
  }
  prim(p) { return this.specs[p]; }
  children(p) {
    const s = this.specs[p];
    return s && s.fields.primChildren ? s.fields.primChildren.map((c) => (p === "/" ? "/" : p + "/") + c) : [];
  }
  get(p, name, dflt = undefined) {
    const f = this.attrs.get(p)?.get(name);
    if (!f || f.default === undefined) { return dflt; }
    return f.default;
  }
  num(p, name, dflt = 0) {
    const v = this.get(p, name);
    if (v === undefined || v === null) { return dflt; }
    const x = typeof v === "string"
      ? (/^\s*[([]/.test(v) ? v.replace(/[()[\]\s]/g, "").split(",").filter(Boolean).map(Number) : parseFloat(v))
      : Array.isArray(v) ? v : +v;
    return Array.isArray(x) ? x.map(Number) : Number.isFinite(x) ? x : dflt;
  }
  str(p, name, dflt = "") {
    const v = this.get(p, name);
    if (v === undefined || v === null) { return dflt; }
    let s = String(v);
    for (const q of ['""', "''"]) {   // a """triple""" or '''triple''' string comes back with two quotes left
      if (s.length >= 4 && s.startsWith(q) && s.endsWith(q)) { return s.slice(2, -2); }
    }
    if (s.length >= 2 && s[0] === s[s.length - 1] && (s[0] === '"' || s[0] === "'")) { s = s.slice(1, -1); }
    return s;
  }
  rel(p, name) {
    const f = this.attrs.get(p)?.get(name);
    const t = f && (f.targetPaths || f.default);
    if (!t) { return null; }
    const first = Array.isArray(t) ? t[0] : t;
    return first ? String(first).replace(/^<|>$/g, "") : null;
  }
}

/** The twin's Function block, read like tools/twin_runtime.py read_twin. */
export function readTwin(L) {
  const root = L.children("/")[0];
  const fn = root + "/Function";
  if (!L.prim(fn)) { throw new Error(`${root}: no Function prim, not a functional twin`); }
  const B = { root, name: root.slice(1), fps: L.num(fn, "twin:fps", 30) | 0, substeps: L.num(fn, "twin:substeps", 20) | 0,
    js: L.str(fn, "twin:script:js"), python: L.str(fn, "twin:script:python"),
    controls: [], states: [], effects: [], joints: [], bodies: [] };
  const sid = {};
  for (const p of L.children(fn + "/State")) {
    const id = L.str(p, "twin:id", p.split("/").pop());
    sid[p] = id;
    B.states.push({ id, prim: p, unit: L.str(p, "fab:unit"), desc: L.str(p, "fab:desc"),
      init: L.num(p, "twin:init", null), min: L.num(p, "twin:min", null), max: L.num(p, "twin:max", null) });
  }
  for (const p of L.children(fn + "/Controls")) {
    const rg = L.num(p, "fab:range", [0, 1]);
    const j = L.rel(p, "fab:joint");
    let d = L.num(p, "twin:default", null);
    if (d === null) { d = L.num(p, "fab:value", 0); }
    B.controls.push({ id: L.str(p, "twin:id", p.split("/").pop()), prim: p, kind: L.str(p, "fab:kind", "slider"),
      label: L.str(p, "fab:label"), desc: L.str(p, "fab:desc"), default: +d || 0,
      range: Array.isArray(rg) ? [+rg[0], +rg[1]] : [0, 1], joint: j ? j.split("/").pop() : null });
  }
  for (const p of L.children(fn + "/Effects")) {
    const st = L.rel(p, "fab:state");
    B.effects.push({ name: p.split("/").pop(), kind: L.str(p, "fab:kind"), target: L.rel(p, "fab:target"),
      state: st ? sid[st] : null, color: L.num(p, "twin:color", null), nits: L.num(p, "twin:nits", null),
      param: L.str(p, "fab:param", "") || null, scaleBase: L.num(p, "twin:scaleBase", 0) });
  }
  for (const p of L.children(root + "/Joints")) {
    const typ = L.str(p, "fab:type");
    const b0 = L.rel(p, "physics:body0"), b1 = L.rel(p, "physics:body1");
    if (!typ || typ === "fixed" || !b0 || !b1) { continue; }
    const q = L.num(p, "physics:localRot0", null);      // three's USDAParser gives quatf as (x, y, z, w)
    const [x, y, z, w] = Array.isArray(q) ? q : [0, 0, 0, 1];
    let ax = [1 - 2 * (y * y + z * z), 2 * (x * y + w * z), 2 * (x * z - w * y)];
    const n = Math.hypot(...ax) || 1;
    ax = ax.map((a) => a / n);
    const k = typ === "prismatic" ? 1000 : 1;
    const lo = L.num(p, "physics:lowerLimit", null), hi = L.num(p, "physics:upperLimit", null);
    B.joints.push({ id: p.split("/").pop(), type: typ, parent: b0.split("/").pop(), child: b1.split("/").pop(),
      anchor: L.num(p, "physics:localPos0", [0, 0, 0]).map(Number), axis: ax, rest: L.num(p, "fab:rest", 0),
      pitch: L.num(p, "fab:pitch", 0), range: lo !== null && hi !== null ? [lo * k, hi * k] : null });
  }
  try { B.readout = JSON.parse(L.str(fn, "twin:doc:readout", "[]")); } catch { B.readout = []; }
  B.ports = {};                                   // twin:port:<name> (JSON, port_api 1)
  for (const [name] of L.attrs.get(fn) || []) {
    if (!name.startsWith("twin:port:")) continue;
    try { const p = JSON.parse(L.str(fn, name)); if (p && p.name && p.direction) B.ports[p.name] = p; } catch { /* not a port */ }
  }
  for (const p of L.children(root + "/Bodies")) {
    if (L.attrs.get(p)?.has("xformOp:transform")) { B.bodies.push(p.split("/").pop()); }
  }
  return B;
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

// ------------------------------------------------------------------ the twin: USD -> three scene + function
export class Twin {
  static async load(id, onStatus = () => {}) {
    onStatus(`leyendo ${id}.usda…`);
    const base = `/pkg/${id}/`;
    const text = await (await fetch(`${base}${id}.usda`)).text();
    onStatus(`parseando USD (${(text.length / 1e6).toFixed(1)} MB)…`);
    await new Promise((r) => setTimeout(r, 0));
    const data = new USDAParser().parseData(normalizeUsda(text));
    const L = new Layer(data.specsByPath);
    const B = readTwin(L);
    onStatus("componiendo la escena three.js…");
    await new Promise((r) => setTimeout(r, 0));
    const composer = new USDComposer();
    const group = composer.compose(data, {}, {}, base);
    await Promise.allSettled(composer.texturePromises);
    const tw = new Twin(id, L, B, group);
    onStatus("");
    return tw;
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
    for (const b of B.bodies) {
      const o = this.byPath.get(`${B.root}/Bodies/${b}`);
      if (o) { o.matrixAutoUpdate = false; }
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
    this.reset();
  }

  reset() {
    this.S = this.fn.init();
    this.t = 0;
    this.cv = Object.fromEntries(this.B.controls.map((c) => [c.id, c.default]));
    this.ev = this.fn.effects(this.S, this.cv, 0);
    this.apply();
  }

  /** Live: advance dtWall seconds with the controls as they are now (same stepping as the runtime). */
  advance(dtWall) {
    const B = this.B, dt = 1 / (B.fps * B.substeps);
    let n = Math.min(Math.round(dtWall / dt), B.fps * B.substeps);   // at most 1 s per call
    while (n-- > 0) { this.S = this.fn.step(this.S, this.cv, this.t, dt); this.t += dt; }
    this.ev = this.fn.effects(this.S, this.cv, this.t);
  }

  /** Scripted: the whole timeline with flexo's run(), from keys {control: [[t, v]]}. */
  timeline(keys, seconds) {
    const B = this.B;
    const frames = Math.floor(seconds * B.fps) + 1;
    return RT.run({ js: B.js, controls: B.controls, states: B.states.map((s) => s.id),
      effects: B.effects.map((e) => e.name), keys, frames, fps: B.fps, substeps: B.substeps });
  }

  setFrame(R, i) {
    this.t = R.T[i];
    this.cv = Object.fromEntries(this.B.controls.map((c) => [c.id, R.C[c.id][i]]));
    this.S = Object.fromEntries(this.B.states.map((s) => [s.id, R.X[s.id][i]]));
    this.ev = Object.fromEntries(this.B.effects.map((e) => [e.name, R.E[e.name][i]]));
    this.apply();
  }

  /** Show frame i of a recorded timeline without touching the live state (the world keeps stepping from it). */
  showFrame(R, i) {
    const live = { t: this.t, cv: this.cv, S: this.S, ev: this.ev };
    this.setFrame(R, i);
    Object.assign(this, live);
  }

  /** Effects -> scene, as tools/twin_runtime.py make_tracks writes them into USD. */
  apply() {
    const B = this.B, jv = {};
    for (const c of B.controls) {
      const j = this.jmap[c.joint];
      if (j && j.range) {
        const [lo, hi] = j.range, [r0, r1] = c.range;
        jv[j.id] = lo + Math.min(Math.max((this.cv[c.id] - r0) / Math.max(r1 - r0, 1e-9), 0), 1) * (hi - lo);
      }
    }
    for (const e of B.effects) {
      const v = Number(this.ev[e.name] ?? 0);
      const tgt = e.target;
      if (!tgt) { continue; }
      if (e.kind === "joint") { jv[tgt.split("/").pop()] = v; continue; }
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
    if (B.bodies.length) {
      const T = bodyMatrices(B, jv);
      for (const b of B.bodies) {
        const o = this.byPath.get(`${B.root}/Bodies/${b}`);
        if (o) { o.matrix.copy(T[b]); o.matrixWorldNeedsUpdate = true; }
      }
    }
  }
}

/** spec.json scenario [{t, control, value}] -> keys {control: [[t, v]]} (twin_runtime.py read_script_file). */
export function keysFromScenario(items) {
  const keys = {};
  for (const it of items) { (keys[it.control] ||= []).push([+it.t, +it.value]); }
  for (const k in keys) { keys[k].sort((a, b) => a[0] - b[0]); }
  return keys;
}

// ---- twin:doc:readout: the twin's own sentence for its state (python format subset: {x:.8g} {m:02.0f})
function pyfmt(v, spec) {
  const m = /^(0?)(\d*)(?:\.(\d+))?([fgd]?)$/.exec(spec || "");
  if (!m) { return String(v); }
  const [, zero, width, prec, type] = m;
  let out;
  if (type === "f") { out = v.toFixed(+(prec || 6)); }
  else if (type === "g") { out = String(+v.toPrecision(+(prec || 6))); }
  else if (type === "d") { out = String(Math.round(v)); }
  else { out = String(v); }
  if (width) { out = out.padStart(+width, zero ? "0" : " "); }
  return out;
}
export function readout(B, S, lang = "es") {
  const names = Object.keys(S);
  const vals = names.map((k) => Number(S[k]));
  const lines = [], used = new Set();
  for (const r of B.readout || []) {
    let ok = true;
    if (r.if) {
      try { ok = !!new Function(...names, `return (${r.if.replace(/\band\b/g, "&&").replace(/\bor\b/g, "||").replace(/\bnot\b/g, "!")});`)(...vals); }
      catch { ok = false; }
    }
    if (!ok) { continue; }
    const text = (r[lang] || r.en || "").replace(/\{(\w+)(?::([^}]*))?\}/g, (_, k, sp) => { used.add(k); return k in S ? pyfmt(Number(S[k]), sp) : "?"; });
    if (r.state) { used.add(r.state); }
    lines.push(text);
    if (r.stop) { break; }
  }
  return { text: lines.join(" "), used: [...used], lines };
}

export { RT };
