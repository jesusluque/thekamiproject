// The physics layer (fab/SCHEMA.md «Physics layer»), in the browser: the same MuJoCo model flexo's
// tools/twin_physics.py builds from the package's own UsdPhysics data, compiled with MuJoCo's official WASM build.
// The twin's function stays the logic; every substep its joint targets drive position servos (a hand / a finger), MuJoCo
// steps, and the joints come back to the scene (and, if the script reads them, to the port channel as phys.<joint>.q …).
//
// Not yet here: cables (twin:physics "cables"); those objects run their rigid bodies only.
import { ConvexHull } from "three/addons/math/ConvexHull.js";
import * as THREE from "three";
import { compileExpr } from "./expr.js";

let MJ = null;
async function mujoco() {
  if (!MJ) MJ = (await import("/vendor/mujoco/mujoco.js")).default();
  return MJ;
}

const D2R = Math.PI / 180;
const f = (x) => (Number.isFinite(x) ? String(+(+x).toPrecision(15)) : "0");
const v3 = (a) => a.map(f).join(" ");
const xa = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

/** twin:physics on /<Obj>/Function, else fab/objects/<id>/twin_physics.json (served read-only by kami). */
export async function readDecl(tw) {
  const fn = tw.B.root + "/Function";
  const txt = tw.L.str(fn, "twin:physics", "");
  if (txt) { try { return JSON.parse(txt); } catch { return {}; } }
  try { const r = await fetch(`/flexo/physics/${tw.id}.json`); return r.ok ? await r.json() : {}; } catch { return {}; }
}

export class PhysicsError extends Error {}

// ---- compiled models, cached in the browser (IndexedDB): a key names the package version, the declaration and this
// builder, so any change rebuilds. Bump BUILDER when the model construction changes.
const BUILDER = 4;
const idb = () => new Promise((ok, ko) => {
  const r = indexedDB.open("kami-physics", 1);
  r.onupgradeneeded = () => r.result.createObjectStore("models");
  r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error);
});
async function cacheGet(key) {
  try { const db = await idb(); return await new Promise((ok) => { const q = db.transaction("models").objectStore("models").get(key); q.onsuccess = () => ok(q.result || null); q.onerror = () => ok(null); }); }
  catch { return null; }
}
async function cachePut(key, val) {
  try {
    const db = await idb(), st = db.transaction("models", "readwrite").objectStore("models");
    const pre = key.split("|")[0] + "|";
    const all = await new Promise((ok) => { const q = st.getAllKeys(); q.onsuccess = () => ok(q.result); q.onerror = () => ok([]); });
    for (const k of all) if (String(k).startsWith(pre) && k !== key) st.delete(k);   // older versions of this object
    st.put(val, key);
  } catch { /* no cache: fine */ }
}

export class Physics {
  /** Build the MuJoCo model of a loaded twin (its three group must be composed). Throws PhysicsError. */
  static async create(tw, decl, stamp = null) {
    const mj = await mujoco();
    decl = decl || {};
    const key = stamp && `${stamp}|${JSON.stringify(decl)}|b${BUILDER}|${mj.mj_versionString()}`;
    if (key) {
      const hit = await cacheGet(key);
      if (hit) { try { return new Physics(mj, tw, decl, hit); } catch (e) { console.warn(`${tw.id}: cached physics model unusable, rebuilding`, e); } }
    }
    const ph = new Physics(mj, tw, decl);
    if (key) cachePut(key, ph.serialize());
    return ph;
  }

  /** Free the model and data in MuJoCo's wasm heap (they are not garbage collected): an object taken out of the
   *  world gives its memory back, so many objects can be opened one after another in one page. */
  dispose() {
    for (const k of ["f6", "d", "m"]) { try { this[k]?.delete?.(); } catch { /* already freed */ } this[k] = null; }
  }

  serialize() {
    const mj = this.mj, n = Number(mj.mj_sizeModel(this.m)), buf = new mj.Uint8Buffer(n);
    try { mj.mj_saveModel(this.m, null, buf); return { bin: buf.GetView().slice(), meta: this.meta }; }
    finally { buf.delete(); }
  }

  constructor(mj, tw, decl, cached = null) {
    this.mj = mj; this.tw = tw; this.decl = decl;
    if (cached) {                       // a compiled, tuned model from the cache: load it and index it
      const file = `/kami_${tw.id}.mjb`, vfs = new mj.MjVFS();      // MEMFS: a plain copy (MjVFS.addBuffer converts per byte)
      try { mj.FS.writeFile(file, cached.bin); this.m = mj.MjModel.mj_loadModel(file, vfs); }
      finally { vfs.delete(); try { mj.FS.unlink(file); } catch { /* not written */ } }
      Object.assign(this, structuredClone(cached.meta));
      this.cached = true; this.timing = {};
      this.finish();
      return;
    }
    const { L, B } = tw, root = B.root;
    const mpu = +(L.specs["/"]?.fields?.metersPerUnit ?? 1) || 1;
    const bnames = L.children(root + "/Bodies").map((p) => p.split("/").pop());
    const jprims = L.children(root + "/Joints");
    if (!bnames.length || !jprims.length) throw new PhysicsError("no /Bodies or /Joints: this package has no physics rig");
    const bset = new Set(bnames);

    // ---- joint tree (as twin_physics.py: the joint without body0 fixes the root to the world)
    const parentOf = {};
    for (const p of jprims) {
      const typ = L.str(p, "fab:type", "") || String(L.prim(p)?.fields.typeName || "").replace("Physics", "").replace("Joint", "").toLowerCase();
      const b0 = L.rel(p, "physics:body0"), b1 = L.rel(p, "physics:body1");
      if (!b1) continue;
      if (!b0) continue;
      const own = parentOf[b1.split("/").pop()];           // a body with two joints (the asset's own and kami's copy): kami's leads
      if (own && L.str(own[1], "fab:type", "") && !L.str(p, "fab:type", "")) continue;
      parentOf[b1.split("/").pop()] = [b0.split("/").pop(), p, typ];
    }

    this.nsub = Math.max(parseInt(decl.physics_substeps ?? 1, 10) || 1, 1);
    this.dt = 1 / (B.fps * B.substeps * this.nsub);
    this.jinfo = {};
    this.bodyNames = [];
    const fric = +(decl.friction ?? 0.5);
    const solref = decl.solref ? ` solref="${v3(decl.solref)}"` : "";

    // mesh points of a body, in the body frame (metres): the layer's points, the composed scene's transforms. The MJCF
    // body frame is the joints' frame (the Bodies scope at rest); a body's own rest transform is folded into its points.
    tw.group.updateMatrixWorld(true);
    const inv = new THREE.Matrix4(), rel = new THREE.Matrix4(), v = new THREE.Vector3();
    // a mesh hidden at rest (spray, steam, flame an effect shows later) is not a solid part
    const solid = (c) => { for (let o = tw.byPath.get(c); o && o !== tw.group; o = o.parent) if (!o.visible) return false; return true; };
    const bodyPoints = (bname) => {
      const bp = `${root}/Bodies/${bname}`, bo = tw.byPath.get(bp);
      if (!bo) return [];
      bo.parent.updateWorldMatrix(true, false);
      bo.matrixWorld.multiplyMatrices(bo.parent.matrixWorld, tw.rest?.[bname] || bo.matrix);
      for (const c of L.children(bp)) tw.byPath.get(c)?.updateMatrixWorld(true);
      inv.copy(bo.parent.matrixWorld).invert();
      const out = [];
      const walk = (p) => {
        for (const c of L.children(p)) {
          if (L.prim(c)?.fields.typeName === "Mesh" && ["default", ""].includes(L.str(c, "purpose", "default")) && solid(c)) {
            let P = L.num(c, "points", null);
            const o = tw.byPath.get(c);
            if (Array.isArray(P) && o) {
              if (Array.isArray(P[0])) P = P.flat();
              let n = P.length / 3;
              if (n >= 4) {
                rel.multiplyMatrices(inv, o.matrixWorld);
                let idx = null;
                if (n > 4000) { idx = Array.from({ length: 4000 }, (_, i) => Math.floor(i * (n - 1) / 3999)); n = 4000; }
                const A = new Float64Array(n * 3);
                for (let i = 0; i < n; i++) {
                  const k = idx ? idx[i] : i;
                  v.set(+P[3 * k], +P[3 * k + 1], +P[3 * k + 2]).applyMatrix4(rel);
                  A[3 * i] = v.x * mpu; A[3 * i + 1] = v.y * mpu; A[3 * i + 2] = v.z * mpu;
                }
                out.push(A);
              }
            }
          }
          walk(c);
        }
      };
      walk(bp);
      return out;
    };

    // ---- MJCF: bodies (nested by the joint tree), joints, colliders
    const T = (this.timing = { points: 0, hulls: 0 });
    let tA = performance.now();
    const assets = [];
    const made = new Set();
    const children = {};
    for (const b of bnames) { const par = parentOf[b]; if (par && bset.has(par[0])) (children[par[0]] ||= []).push(b); }
    const bodyXml = (bname, depth) => {
      if (depth > 64) throw new PhysicsError(`body ${bname}: broken joint tree`);
      made.add(bname); this.bodyNames.push(bname);
      const bp = `${root}/Bodies/${bname}`;
      const m = +L.num(bp, "physics:mass", 0) || 0;
      const com = L.num(bp, "physics:centerOfMass", null), di = L.num(bp, "physics:diagonalInertia", null);
      let ipos = Array.isArray(com) ? com.map((x) => x * mpu) : [0, 0, 0];
      const I = Array.isArray(di) ? di.map((x) => Math.max(x * mpu * mpu, 1e-10)) : [1e-8, 1e-8, 1e-8];
      // the centre of mass and inertia axes are in the body's own frame: through its rest transform when it has one
      const R = tw.rest?.[bname];
      let iq = "";
      if (R && !R.equals(new THREE.Matrix4())) {
        const p = new THREE.Vector3(...ipos.map((x) => x / mpu)).applyMatrix4(R).multiplyScalar(mpu);
        ipos = [p.x, p.y, p.z];
        const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().extractRotation(R));
        iq = ` quat="${f(q.w)} ${f(q.x)} ${f(q.y)} ${f(q.z)}"`;
      }
      let x = `<body name="${xa(bname)}"><inertial pos="${v3(ipos)}"${iq} mass="${f(Math.max(m, 1e-5))}" diaginertia="${v3(I)}"/>`;
      const par = parentOf[bname];
      if (par) {
        const [, jp, typ] = par, jn = jp.split("/").pop();
        const pos = L.num(jp, "physics:localPos0", [0, 0, 0]).map((a) => a * mpu);
        const ax = (B.joints.find((j) => j.id === jn)?.axis) || quatXAxis(L.num(jp, "physics:localRot0", null));
        const lo = L.num(jp, "physics:lowerLimit", null), hi = L.num(jp, "physics:upperLimit", null);
        const rest = +L.num(jp, "fab:rest", 0) || 0;
        let type = null, unit = null, range = null;
        if (typ === "revolute" || typ === "screw") { type = "hinge"; unit = "deg"; if (lo !== null && hi !== null) range = [(lo - rest) * D2R, (hi - rest) * D2R]; }
        else if (typ === "prismatic") { type = "slide"; unit = "mm"; if (lo !== null && hi !== null) range = [lo * mpu - rest / 1000, hi * mpu - rest / 1000]; }
        if (type) {
          const sk = +L.num(jp, "fab:spring:k", 0) || 0;
          let spring = "";
          if (sk) { const sr = +L.num(jp, "fab:spring:rest", 0) || 0; spring = ` stiffness="${f(sk)}" springref="${f((sr - rest) * (unit === "deg" ? D2R : 0.001))}"`; }
          x += `<joint name="${xa(jn)}" type="${type}" pos="${v3(pos)}" axis="${v3(ax)}"${range ? ` range="${v3(range)}" limited="true"` : ` limited="false"`}${spring}`
            + ` damping="${f((+L.num(jp, "fab:damping", 0) || 0) + 1e-4)}" frictionloss="${f(+L.num(jp, "fab:friction", 0) || 0)}" armature="1e-6"/>`;
          this.jinfo[jn] = { unit, rest, body: bname, type: typ, pos, axis: ax };
        }
      }
      if (m > 1e-4) {
        const t0 = performance.now(), pts = bodyPoints(bname), t1 = performance.now();
        pts.forEach((A, k) => { x += this.hull(`${bname}#${k}`, A, fric, solref, assets); });
        T.points += t1 - t0; T.hulls += performance.now() - t1;
      }
      for (const c of children[bname] || []) x += bodyXml(c, depth + 1);
      return x + "</body>";
    };
    let world = "";
    for (const b of bnames) if (!made.has(b) && !(parentOf[b] && bset.has(parentOf[b][0]))) world += bodyXml(b, 0);
    if (made.size !== bnames.length) throw new PhysicsError("broken joint tree (a cycle or a missing parent)");
    this.root = bnames.find((b) => !parentOf[b]) || null;

    // ---- servos: the joints the twin drives (controls with a joint, joint effects)
    const passive = new Set(decl.passive || []);
    const driven = {};
    for (const c of B.controls) if (c.joint) driven[c.joint] = ["control", c];
    for (const e of B.effects) if (e.kind === "joint" && e.target) { const jn = e.target.split("/").pop(); if (!(jn in driven)) driven[jn] = ["effect", e]; }
    this.servo = {};
    const handN = +(decl.hand_N ?? 20), fingerN = +(decl.finger_N ?? 4);
    let act = "";
    for (const [jn, [src, obj]] of Object.entries(driven)) {
      const ji = this.jinfo[jn];
      if (!ji || passive.has(jn)) continue;
      const button = src === "control" && obj.kind === "button";
      let fmax;
      if (ji.unit === "mm") fmax = button ? fingerN : handN;
      else if ("hand_Nm" in decl) fmax = +decl.hand_Nm * (button ? 0.2 : 1);
      else {
        const com = L.num(`${root}/Bodies/${ji.body}`, "physics:centerOfMass", [0, 0, 0]).map((a) => a * mpu);
        const r = com.map((c, i) => c - ji.pos[i]), ra = r[0] * ji.axis[0] + r[1] * ji.axis[1] + r[2] * ji.axis[2];
        const lever = Math.max(2 * Math.hypot(...r.map((c, i) => c - ra * ji.axis[i])), 0.02);
        fmax = (button ? fingerN : handN) * lever;
      }
      act += `<position name="servo_${xa(jn)}" joint="${xa(jn)}" kp="1" kv="0" forcerange="${f(-fmax)} ${f(fmax)}" forcelimited="true"/>`;
      this.servo[jn] = { src, id: src === "control" ? obj.id : obj.name, fmax };
    }

    const xml = (excl) => `<mujoco model="${xa(B.name)}"><compiler angle="radian" autolimits="true"/>`
      + `<option timestep="${f(this.dt)}" integrator="implicitfast" iterations="50" ls_iterations="20"><flag warmstart="disable" filterparent="disable"/></option>`
      + `<asset>${assets.join("")}</asset><worldbody>${world}</worldbody>`
      + (excl.length ? `<contact>${excl.map(([a, b]) => `<exclude body1="${xa(a)}" body2="${xa(b)}"/>`).join("")}</contact>` : "")
      + (act ? `<actuator>${act}</actuator>` : "") + `</mujoco>`;

    // ---- contacts: body pairs that overlap at rest, and welded bodies, never collide
    const compile = (src) => {
      let spec = null;
      try { spec = mj.parseXMLString(src); return mj.mj_compile(spec); }
      catch (e) { throw new PhysicsError(`MuJoCo model: ${e?.message || mj.getExceptionMessage?.(e) || e}`); }
      finally { spec?.delete?.(); }
    };
    tA = performance.now();
    let m0 = compile(xml([]));
    T.compile1 = performance.now() - tA; tA = performance.now();
    const d0 = new mj.MjData(m0);
    mj.mj_forward(m0, d0);
    const pairs = new Set(), bname = (m, g) => mj.mj_id2name(m, mj.mjtObj.mjOBJ_BODY.value, m.geom_bodyid[g]);
    const tol = +(decl.rest_overlap_mm ?? 0.05) / 1000;
    // d.contact copies every contact into a new vector on each read: read it once (12 000 contacts read per index
    // asked for 2 GB of wasm memory on copal_caravelle's 117 flaps)
    const C0 = d0.contact;
    for (let i = 0; i < d0.ncon; i++) {
      const c = C0.get(i);
      if (c.dist < -tol) pairs.add([bname(m0, c.geom1), bname(m0, c.geom2)].sort().join("\u0000"));
      c.delete?.();
    }
    for (let bi = 1; bi < m0.nbody; bi++) {
      const pi = m0.body_parentid[bi];
      if (m0.body_jntnum[bi] === 0 && pi > 0) pairs.add([mj.mj_id2name(m0, mj.mjtObj.mjOBJ_BODY.value, bi), mj.mj_id2name(m0, mj.mjtObj.mjOBJ_BODY.value, pi)].sort().join("\u0000"));
    }
    C0.delete?.();
    this.posedOverlaps(m0, d0, pairs, bname);
    // the pairs the package itself declares (PhysicsFilteredPairsAPI)
    const bodies = new Set(B.bodies), at = `${B.root}/Bodies/`;
    for (const a of B.bodies) for (const t of tw.L.rels(at + a, "physics:filteredPairs")) {
      const b = t.startsWith(at) ? t.slice(at.length) : "";
      if (bodies.has(b) && b !== a) pairs.add([a, b].sort().join("\u0000"));
    }
    d0.delete(); m0.delete();
    this.excluded = [...pairs].sort().map((p) => p.split("\u0000"));
    T.contacts = performance.now() - tA; tA = performance.now();
    this.m = compile(xml(this.excluded));
    T.compile2 = performance.now() - tA;
    this.d = new mj.MjData(this.m);
    mj.mj_forward(this.m, this.d);
    this.index();
    const id = (obj, name) => mj.mj_name2id(this.m, mj.mjtObj[obj].value, name);

    // ---- servo gains: critically damped at servo_hz on the joint's effective inertia
    let hz = +(decl.servo_hz ?? 15);
    const dt = this.m.opt.timestep;
    hz = Math.min(hz, 0.1 / dt);
    const nv = this.m.nv, full = new mj.DoubleBuffer(Math.max(nv * nv, 1));
    if (nv) mj.mj_fullM(this.m, this.d, full);
    const M = full.GetView().slice(); full.delete();
    const arm = this.m.dof_armature;
    for (const jn of Object.keys(this.servo)) {
      const ji = this.jinfo[jn], dof = ji.dof, j = id("mjOBJ_JOINT", jn);
      let Meff = M[dof * nv + dof];
      const kSpring = this.m.jnt_stiffness[j];
      const tolq = ji.unit === "mm" ? 0.0005 : 0.5 * D2R;
      const kpMin = 2 * this.m.dof_frictionloss[dof] / tolq, cap = (0.5 / dt) ** 2;
      if (kpMin > Meff * cap) { arm[dof] += kpMin / cap - Meff; Meff = kpMin / cap; }
      let kp = kpMin > Meff * (2 * Math.PI * hz) ** 2 ? Math.max(kpMin, 0) : 0;
      kp = Math.max(kp, 50 * this.m.dof_damping[dof]);
      if (kp > Meff * cap) { arm[dof] += kp / cap - Meff; Meff = kp / cap; }
      kp = Math.min(Math.max(kp, Meff * (2 * Math.PI * hz) ** 2, 20 * kSpring), Meff * cap);
      const kv = 2 * Math.sqrt(kp * Meff);
      const s = this.servo[jn];
      Object.assign(s, { kp, kv, inertia: Meff, engaged: true });
      this.gains(s, true);
    }
    // what a cached model needs besides the binary (the binary holds the tuned gains and armature)
    this.meta = { nsub: this.nsub, dt: this.dt, root: this.root, bodyNames: this.bodyNames, excluded: this.excluded,
      jinfo: Object.fromEntries(Object.entries(this.jinfo).map(([k, j]) => [k, { unit: j.unit, rest: j.rest, body: j.body, type: j.type, pos: j.pos, axis: j.axis }])),
      servo: Object.fromEntries(Object.entries(this.servo).map(([k, s]) => [k, { src: s.src, id: s.id, fmax: s.fmax, kp: s.kp, kv: s.kv, inertia: s.inertia }])) };
    this.finish();
  }

  /** Bodies the twin's own logic brings together (a cartridge in its slot, a folded frame) never collide: the start pose
   *  and each control's two ends are tried on the model; pairs that sink into each other there are left out. Only
   *  between driven parts and the fixed ones: what hangs loose (a passive joint) keeps all its contacts. */
  posedOverlaps(m, d, pairs, bname) {
    const mj = this.mj, tw = this.tw, B = tw.B, adr = {};
    for (const [jn, ji] of Object.entries(this.jinfo)) {
      const j = mj.mj_name2id(m, mj.mjtObj.mjOBJ_JOINT.value, jn), k = ji.unit === "deg" ? 180 / Math.PI : 1000;
      adr[jn] = { q: m.jnt_qposadr[j], k, rest: ji.rest, lim: m.jnt_limited[j] ? [m.jnt_range[2 * j], m.jnt_range[2 * j + 1]] : [-1e9, 1e9] };
    }
    const loose = new Set(Object.entries(this.jinfo).filter(([jn]) => !this.servo[jn]).map(([, ji]) => ji.body));
    const S0 = tw.fn.init(), cv0 = Object.fromEntries(B.controls.map((c) => [c.id, c.default]));
    const S1 = tw.fn.step(S0, cv0, 0, 1 / (B.fps * B.substeps)), base = tw.jointTargets(cv0, tw.fn.effects(S1, cv0, 0));
    const seen = new Set(), depth = 3e-4;
    const pose = (jv) => {
      const key = JSON.stringify(jv); if (seen.has(key)) return; seen.add(key);
      const q = d.qpos;
      for (const jn in jv) { const a = adr[jn]; if (a && this.servo[jn] && Number.isFinite(jv[jn])) q[a.q] = Math.min(Math.max((jv[jn] - a.rest) / a.k, a.lim[0]), a.lim[1]); }
      mj.mj_forward(m, d);
      const C = d.contact, n = d.ncon;
      for (let i = 0; i < n; i++) {
        const c = C.get(i);
        if (c.dist < -depth) { const x = bname(m, c.geom1), y = bname(m, c.geom2); if (!loose.has(x) && !loose.has(y)) pairs.add([x, y].sort().join("\u0000")); }
        c.delete?.();
      }
      C.delete?.();
    };
    pose(base);
    for (const c of B.controls) {
      if (!c.joint || !this.servo[c.joint]) continue;
      for (const v of c.range) if (v !== c.default) pose({ ...base, ...this.only(c, v, cv0) });
    }
  }
  /** The target of one control's joint at value v. */
  only(c, v, cv0) { const jv = this.tw.jointTargets({ ...cv0, [c.id]: v }, null); return { [c.joint]: jv[c.joint] }; }

  /** Model ids, once: joint addresses, actuators, geom -> body. */
  index() {
    const mj = this.mj, id = (obj, name) => mj.mj_name2id(this.m, mj.mjtObj[obj].value, name);
    for (const [jn, ji] of Object.entries(this.jinfo)) {
      const j = id("mjOBJ_JOINT", jn);
      ji.qadr = this.m.jnt_qposadr[j]; ji.dof = this.m.jnt_dofadr[j];
      ji.k = ji.unit === "deg" ? 180 / Math.PI : 1000;
      ji.lim = this.m.jnt_limited[j] ? [this.m.jnt_range[2 * j], this.m.jnt_range[2 * j + 1]] : [-1e9, 1e9];
    }
    for (const [jn, s] of Object.entries(this.servo)) { s.aid = id("mjOBJ_ACTUATOR", `servo_${jn}`); s.engaged ??= true; }
    this.geomBody = Array.from(this.m.geom_bodyid, (b) => mj.mj_id2name(this.m, mj.mjtObj.mjOBJ_BODY.value, b));
  }

  /** Data, servo_when, feedback needs: common to a built and a cached model. */
  finish() {
    const mj = this.mj, tw = this.tw, decl = this.decl;
    if (!this.d) { this.d = new mj.MjData(this.m); mj.mj_forward(this.m, this.d); this.index(); }
    this.when = Object.fromEntries(Object.entries(decl.servo_when || {}).filter(([j]) => this.servo[j]).map(([j, e]) => [j, compileExpr(e)]));
    this.target = {};
    // the port channel's phys.* entries cost a contact sweep per substep: only when the script reads them
    const js = tw.B.js || "";
    this.feedsJoints = js.includes("phys.");
    this.feedsContacts = js.includes("contact_N");
    // A joint an effect drives is where the logic says, frame by frame (it already carries the mechanism's own timing): a
    // servo would trail it, and jam where hulls touch. The servos stay for what a hand moves, for joints released by
    // servo_when, and for scripts that read the physics back.
    const led = new Set(tw.B.effects.filter((e) => e.kind === "joint" && e.target).map((e) => e.target.split("/").pop()));
    this.exact = this.feedsJoints || this.feedsContacts ? [] : [...led].filter((j) => this.servo[j] && !this.when[j]);
    this.hand = this.feedsJoints || this.feedsContacts ? [] : Object.keys(this.servo).filter((j) => !led.has(j) && !this.when[j]);
    this.f6 = new mj.DoubleBuffer(6);   // kept for the life of the model
    this.reset();
  }

  hull(name, A, fric, solref, assets) {
    const pts = [];
    for (let i = 0; i < A.length; i += 3) pts.push(new THREE.Vector3(A[i], A[i + 1], A[i + 2]));
    let V = [], vol = 0;
    try {
      const h = new ConvexHull().setFromPoints(pts);
      const seen = new Set();
      for (const face of h.faces) {
        let e = face.edge;
        const a = e.head().point;
        do { const p = e.head().point; if (!seen.has(p)) { seen.add(p); V.push(p); } e = e.next; } while (e !== face.edge);
        e = face.edge.next;          // fan from the first vertex: signed volume against the origin
        while (e.next !== face.edge) { const b = e.head().point, c = e.next.head().point; vol += a.dot(new THREE.Vector3().crossVectors(b, c)) / 6; e = e.next; }
      }
    } catch { V = []; vol = 0; }
    vol = Math.abs(vol);
    if (V.length < 4 || vol < 1e-10) return "";            // flat (decals, labels): no collider
    const c = V.reduce((s, p) => s.add(p), new THREE.Vector3()).divideScalar(V.length);
    const r = V.map((p) => p.distanceTo(c)), rm = r.reduce((a, b) => a + b, 0) / r.length;
    const sd = Math.sqrt(r.reduce((a, b) => a + (b - rm) ** 2, 0) / r.length);
    const g = `name="hull_${xa(name)}" density="0" friction="${f(fric)} 0.005 0.0001" contype="1" conaffinity="1"${solref}`;
    if (V.length >= 20 && sd < 0.01 * rm && Math.abs(vol / (4 / 3 * Math.PI * rm ** 3) - 1) < 0.1) {
      return `<geom type="sphere" size="${f(rm)}" pos="${v3([c.x, c.y, c.z])}" ${g}/>`;      // a ball rolls as a ball
    }
    assets.push(`<mesh name="hull_${xa(name)}" vertex="${V.map((p) => v3([p.x, p.y, p.z])).join(" ")}"/>`);
    return `<geom type="mesh" mesh="hull_${xa(name)}" ${g}/>`;
  }

  gains(s, on) {
    const g = this.m.actuator_gainprm, b = this.m.actuator_biasprm, a = s.aid;
    g[10 * a] = on ? s.kp : 0; b[10 * a + 1] = on ? -s.kp : 0; b[10 * a + 2] = on ? -s.kv : 0;
    s.engaged = on;
  }

  /** jv: {joint: value in spec units (deg / mm)} from the function; env: controls + states (servo_when). */
  setTargets(jv, env) {
    const ctrl = this.d.ctrl;
    for (const jn in jv) {
      const s = this.servo[jn];
      if (!s) continue;
      const w = this.when[jn];
      if (w) {
        const on = !!w(env);
        if (on !== s.engaged) this.gains(s, on);
        if (!on) continue;
      }
      const ji = this.jinfo[jn];
      const q = (jv[jn] - ji.rest) / ji.k;
      ctrl[s.aid] = Math.min(Math.max(q, ji.lim[0]), ji.lim[1]);
      this.target[jn] = jv[jn];
    }
  }

  /** Put joints exactly where jv says (all the driven ones, or just `list`), at rest. */
  snap(jv, list = Object.keys(this.servo)) {
    const q = this.d.qpos, qd = this.d.qvel, ctrl = this.d.ctrl; let any = false;
    for (const jn of list) {
      const ji = this.jinfo[jn], s = this.servo[jn], v = jv[jn];
      if (!s || !s.engaged || !Number.isFinite(v)) continue;
      const x = Math.min(Math.max((v - ji.rest) / ji.k, ji.lim[0]), ji.lim[1]);
      q[ji.qadr] = x; qd[ji.dof] = 0; ctrl[s.aid] = x; this.target[jn] = v; any = true;
    }
    if (any) this.mj.mj_forward(this.m, this.d);
  }

  /** Joints a control moves by hand (jv: where the controls say). The servo takes them there; one that jams on the way
   *  (friction, hulls that touch: 6 frames without getting nearer, or, the control still, not there after 8 or going away again) is led the rest of it, and from then on it goes
   *  where its control says: the twin's logic already counts it there. Returns the led joints. */
  lead(jv) {
    const q = this.d.qpos, go = {};
    for (const jn of this.hand) {
      const s = this.servo[jn], ji = this.jinfo[jn], v = jv[jn];
      if (!s.engaged || !Number.isFinite(v)) continue;
      const x = Math.min(Math.max((v - ji.rest) / ji.k, ji.lim[0]), ji.lim[1]), e = Math.abs(x - q[ji.qadr]) * Math.abs(ji.k);
      const range = Math.abs(ji.lim[1] - ji.lim[0]) * Math.abs(ji.k), tol = Math.min(0.5, 0.01 * range || 0.5);
      const w = (this.stall[jn] ||= { x, best: e, n: 0, still: 0, led: false });
      if (w.led) { w.at += (x - w.at) * (Math.abs(x - w.at) * Math.abs(ji.k) < tol ? 1 : 0.35); go[jn] = w.at * ji.k + ji.rest; continue; }   // from its own last place: the physics may shake it in between
      w.still = Math.abs(x - w.x) * Math.abs(ji.k) > 1e-6 ? 0 : w.still + 1;
      if (Math.abs(x - w.x) * Math.abs(ji.k) > tol) { w.best = Math.max(w.best, e); if (e > w.best * 0.9) w.n = Math.max(w.n - 1, 0); }
      w.x = x;
      if (e <= tol) { w.best = e; w.n = 0; } else if (e < 0.95 * w.best) { w.best = e; w.n = 0; } else w.n++;
      if (w.n >= 6 || (e > tol && w.still >= 8) || (w.still && e > w.best + 3 * tol)) { w.led = true; w.at = q[ji.qadr]; }
    }
    const list = Object.keys(go);
    if (list.length) this.snap(go, list);
    return list;
  }

  step() { for (let i = 0; i < this.nsub; i++) this.mj.mj_step(this.m, this.d); }

  /** {joint: value in spec units} (absolute, like the joint range): the bodies' pose for the scene. */
  jointValues() {
    const q = this.d.qpos, out = {};
    for (const jn in this.jinfo) { const ji = this.jinfo[jn]; out[jn] = ji.rest + q[ji.qadr] * ji.k; }
    return out;
  }

  contacts() {
    const cf = {}, d = this.d, n = d.ncon;
    if (!n) return cf;
    const C = d.contact;            // one copy of the contacts, not one per contact
    for (let i = 0; i < n; i++) {
      this.mj.mj_contactForce(this.m, d, i, this.f6);
      const c = C.get(i), F = Math.abs(this.f6.GetView()[0]);
      for (const g of [c.geom1, c.geom2]) { const b = this.geomBody[g]; cf[b] = (cf[b] || 0) + F; }
      c.delete?.();
    }
    C.delete?.();
    return cf;
  }

  /** Port-channel entries: phys.<joint>.q / .qd / .f, phys.<body>.contact_N (only what the script reads). */
  feedback(all = false) {
    const out = {};
    if (all || this.feedsJoints) {
      const q = this.d.qpos, qd = this.d.qvel, af = this.d.actuator_force;
      for (const jn in this.jinfo) {
        const ji = this.jinfo[jn];
        out[`phys.${jn}.q`] = ji.rest + q[ji.qadr] * ji.k;
        out[`phys.${jn}.qd`] = qd[ji.dof] * ji.k;
        if (this.servo[jn]) out[`phys.${jn}.f`] = af[this.servo[jn].aid];
      }
    }
    if (all || this.feedsContacts) {
      const cf = this.contacts();
      for (const b of this.bodyNames) out[`phys.${b}.contact_N`] = cf[b] || 0;
    }
    return out;
  }

  summary() {
    const fb = this.feedback(true), joints = {};
    for (const jn in this.jinfo) {
      const s = this.servo[jn];
      const e = { q: fb[`phys.${jn}.q`], qd: fb[`phys.${jn}.qd`], unit: this.jinfo[jn].unit, mode: s ? (s.engaged ? "servo" : "free") : "passive" };
      if (s) Object.assign(e, { target: this.target[jn] ?? null, force: fb[`phys.${jn}.f`], force_max: s.fmax, saturated: Math.abs(fb[`phys.${jn}.f`]) >= 0.999 * s.fmax });
      joints[jn] = e;
    }
    const contacts = {};
    for (const b of this.bodyNames) if (fb[`phys.${b}.contact_N`] > 1e-6) contacts[b] = fb[`phys.${b}.contact_N`];
    return { engine: `mujoco ${this.mj.mj_versionString()} (wasm)`, dt: this.m.opt.timestep, joints, contacts, bodies: this.bodyNames.length, geoms: this.m.ngeom };
  }

  /** A rest-pose check in the manner of PRIMA's contact test (arXiv 2612.17240, Eq. 2: a gap and a penetration, each
   * within τ), on the collision shapes, plus the support test PRIMA leaves to future work:
   *  - stand: would the object stand on its own? The centre of mass against the polygon of the points within τ of
   *    the lowest point: margin (mm, negative = outside, it tips over) and the tilt at which it would tip.
   *  - parts: every moving part (a body with a joint) and the nearest other part: gap (mm) or penetration (mm). A
   *    part that touches nothing floats; one sunk deeper than τ into its neighbour overlaps.
   * Read on a fresh MjData at rest; nothing of the running simulation changes. */
  audit(tol = 0.002, current = false) {
    const mj = this.mj, m = this.m, d = new mj.MjData(m);
    try {
      if (current && this.d) { const q = Array.from(this.d.qpos), Q = d.qpos; for (let i = 0; i < q.length; i++) Q[i] = q[i]; }   // the pose the object is in now
      mj.mj_forward(m, d);
      const g = Array.from(m.opt.gravity), gn = Math.hypot(...g) || 1, up = g.map((v) => -v / gn);
      const type = Array.from(m.geom_type), gbody = Array.from(m.geom_bodyid), did = Array.from(m.geom_dataid);
      const size = Array.from(m.geom_size), rb = Array.from(m.geom_rbound);
      const xpos = Array.from(d.geom_xpos), xmat = Array.from(d.geom_xmat), xipos = Array.from(d.xipos);
      const mass = Array.from(m.body_mass), parent = Array.from(m.body_parentid), jnum = Array.from(m.body_jntnum);
      const jtype = Array.from(m.jnt_type), jadr = Array.from(m.body_jntadr);
      const vadr = Array.from(m.mesh_vertadr), vnum = Array.from(m.mesh_vertnum), vert = m.mesh_vert;
      const bname = (b) => mj.mj_id2name(m, mj.mjtObj.mjOBJ_BODY.value, b) || `body ${b}`;
      const local = (gi) => {           // points of a geom in its own frame
        const t = type[gi], s = size.slice(3 * gi, 3 * gi + 3);
        if (t === 7 && did[gi] >= 0) { const a = vadr[did[gi]], n = vnum[did[gi]], out = []; for (let i = 0; i < n; i++) out.push([vert[3 * (a + i)], vert[3 * (a + i) + 1], vert[3 * (a + i) + 2]]); return out; }
        const [x, y, z] = t === 2 ? [s[0], s[0], s[0]] : t === 3 || t === 5 ? [s[0], s[0], s[1] + (t === 3 ? s[0] : 0)] : s;
        const out = []; for (const a of [-1, 1]) for (const b of [-1, 1]) for (const c of [-1, 1]) out.push([a * x, b * y, c * z]); return out;
      };
      const geoms = []; for (let gi = 0; gi < m.ngeom; gi++) if (gbody[gi] > 0 && type[gi] !== 0) geoms.push(gi);
      // ---- stand
      const pts = [];
      for (const gi of geoms) {
        const p = xpos.slice(3 * gi, 3 * gi + 3), R = xmat.slice(9 * gi, 9 * gi + 9);
        for (const v of local(gi)) pts.push([0, 1, 2].map((r) => p[r] + R[3 * r] * v[0] + R[3 * r + 1] * v[1] + R[3 * r + 2] * v[2]));
      }
      const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
      const e1 = Math.abs(up[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0], k = dot(e1, up), u1 = e1.map((v, i) => v - k * up[i]), n1 = Math.hypot(...u1);
      const a1 = u1.map((v) => v / n1), a2 = [up[1] * a1[2] - up[2] * a1[1], up[2] * a1[0] - up[0] * a1[2], up[0] * a1[1] - up[1] * a1[0]];
      let hmin = Infinity; for (const p of pts) hmin = Math.min(hmin, dot(p, up));
      const foot = pts.filter((p) => dot(p, up) < hmin + tol).map((p) => [dot(p, a1), dot(p, a2)]);
      let M = 0; const c = [0, 0, 0];
      for (let b = 1; b < m.nbody; b++) { M += mass[b]; for (let i = 0; i < 3; i++) c[i] += mass[b] * xipos[3 * b + i]; }
      const com = c.map((v) => v / (M || 1)), c2 = [dot(com, a1), dot(com, a2)], comH = dot(com, up) - hmin;
      const signedMargin = (hull) => {
        if (hull.length < 3) return -Infinity;
        let inside = true, dmin = Infinity;
        for (let i = 0; i < hull.length; i++) {
          const p = hull[i], q = hull[(i + 1) % hull.length], ex = q[0] - p[0], ey = q[1] - p[1], L = Math.hypot(ex, ey) || 1e-12;
          const cross = (ex * (c2[1] - p[1]) - ey * (c2[0] - p[0])) / L;      // hull counter-clockwise: > 0 inside
          if (cross < 0) inside = false;
          const t = Math.max(0, Math.min(1, ((c2[0] - p[0]) * ex + (c2[1] - p[1]) * ey) / (L * L)));
          dmin = Math.min(dmin, Math.hypot(c2[0] - p[0] - t * ex, c2[1] - p[1] - t * ey));
        }
        return inside ? dmin : -dmin;
      };
      const margin = signedMargin(convexHull(foot));
      // outside its foot but over its whole outline: it rocks onto another point and rests; outside that too: it falls
      const outline = margin > tol ? margin : signedMargin(convexHull(pts.map((p) => [dot(p, a1), dot(p, a2)])));
      const stand = { mass_kg: +M.toFixed(4), com_height_mm: +(comH * 1000).toFixed(1), support_points: foot.length,
        margin_mm: Number.isFinite(margin) ? +(margin * 1000).toFixed(1) : null,
        tip_deg: margin > 0 ? +(Math.atan2(margin, comH) * 180 / Math.PI).toFixed(1) : 0,
        stands: margin > tol, verdict: margin > tol ? "stands" : outline > 0 ? "rocks" : "falls" };
      // ---- parts
      const parts = [];
      const ex = new Set((this.excluded || []).map((p) => [...p].sort().join("\u0000")));
      const byBody = {}; for (const gi of geoms) (byBody[gbody[gi]] ||= []).push(gi);
      for (let b = 1; b < m.nbody; b++) {
        if (!jnum[b] || !byBody[b] || parent[b] === 0) continue;     // the object's own free body is not a part
        if (jtype[jadr[b]] === 0) continue;                           // a loose piece (free joint: a die, a handset) may lie apart
        let best = Infinity, who = null, pen = 0, penWho = null;
        for (const gi of byBody[b]) for (const gj of geoms) {
          if (gbody[gj] === b) continue;
          const dc = Math.hypot(xpos[3 * gi] - xpos[3 * gj], xpos[3 * gi + 1] - xpos[3 * gj + 1], xpos[3 * gi + 2] - xpos[3 * gj + 2]);
          if (dc - rb[gi] - rb[gj] > 0.05) continue;
          const dist = mj.mj_geomDistance(m, d, gi, gj, 0.05, null);
          if (dist < best) { best = dist; who = gbody[gj]; }
          if (gbody[gj] === parent[b] && dist < pen) { pen = dist; penWho = gbody[gj]; }
        }
        if (who == null) continue;                                    // nothing else within 5 cm to touch: a part on its own
        const r = { part: bname(b), nearest: who != null ? bname(who) : null, gap_mm: Number.isFinite(best) ? +(best * 1000).toFixed(2) : null };
        if (penWho != null) r.into_parent_mm = +(-pen * 1000).toFixed(2);
        r.floats = !(best <= tol);
        r.overlaps = penWho != null && -pen > tol;
        if (r.overlaps && ex.has([bname(b), bname(penWho)].sort().join("\u0000"))) { r.overlaps = false; r.excluded = true; }   // at rest already, so the physics never lets them collide
        parts.push(r);
      }
      return { tol_mm: tol * 1000, stand, parts };
    } finally { d.delete?.(); }
  }

  reset() {
    this.mj.mj_resetData(this.m, this.d);
    this.mj.mj_forward(this.m, this.d);
    this.target = {}; this.stall = {};
    for (const s of Object.values(this.servo)) if (!s.engaged) this.gains(s, true);
  }
}

function quatXAxis(q) {
  const [x, y, z, w] = Array.isArray(q) ? q : [0, 0, 0, 1];
  const ax = [1 - 2 * (y * y + z * z), 2 * (x * y + w * z), 2 * (x * z - w * y)], n = Math.hypot(...ax) || 1;
  return ax.map((a) => a / n);
}

/** Convex hull of 2-D points, counter-clockwise (Andrew's monotone chain). */
function convexHull(P) {
  const p = [...P].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], hi = [];
  for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (hi.length >= 2 && cr(hi[hi.length - 2], hi[hi.length - 1], q) <= 0) hi.pop(); hi.push(q); }
  return lo.slice(0, -1).concat(hi.slice(0, -1));
}
