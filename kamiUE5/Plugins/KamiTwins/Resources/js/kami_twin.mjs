// Copyright (c) 2026 jesus luque.
//
// The Unreal plugin's side of the twins' run (from athenea's modules/twin/js/athenea_twin.mjs). One door,
//     kamiTwin(method, argumentsJson) -> resultJson
// onto kami's World and Session (kami/world.js, kami/session.js, unchanged): the twins on one clock, their MCP
// tools, their ports and links, their compatibility layer. The logic is each twin's own (twin:script:js), loaded and
// checked by flexo's twin_runtime.mjs. What kami's Twin does with three.js -- the scene -- is Unreal's: here a twin
// is its block, its functions and its state, and `frame` hands the engine what to show.
import * as RT from "./flexo/twin_runtime.mjs";
import { parseActions, InputError, PRESS } from "./kami/script.js";
import { World } from "./kami/world.js";
import { COMPAT_ACTIONS } from "./kami/session.js";
import { compileExpr } from "./kami/expr.js";
import { soundFrame } from "./flexo/twin_sound.mjs";
import { flowPlan, flowScene } from "./kami/flowscene.js";
import { mates } from "./kami/ports.js";
import { NOTHING, image } from "./kami/pictures.js";
import { airOf } from "./kami/plume_sources.js";
import { EmuCore, palette, colourise } from "./flexo/twin_emu.mjs";

/** A twin's physics as kami's world asks for it, answered by the engine's MuJoCo (kamiPhysics). `P` is the
 *  block's `physics`: {when: {joint: expression}} from twin:physics servo_when. */
function physicsOf(id, js, P) {
  const door = (method, a) => JSON.parse(globalThis.kamiPhysics(id, method, a ? JSON.stringify(a) : "{}"));
  const when = Object.fromEntries(Object.entries(P.when || {}).map(([j, e]) => [j, compileExpr(e)]));
  const feedsJoints = js.includes("phys."), feedsContacts = js.includes("contact_N");
  return {
    when, feedsJoints, feedsContacts,
    reset() { door("reset"); },
    step() { door("step"); },
    /** jv: {joint: value in the spec's units}; env: controls + states, for the servos that hold and let go. */
    setTargets(jv, env) {
      const off = env ? Object.keys(when).filter((j) => !when[j](env)) : [];
      door("set_targets", { jv, off });
    },
    jointValues() { return door("joint_values"); },
    feedback(all = false) { return door("feedback", { joints: all || feedsJoints, contacts: all || feedsContacts }); },
    summary() { return door("summary"); },
  };
}

/** The ROM a Game Pak delivers on the emulator's slot: the link into `sync.rom.port`, its origin's out-port `rom`
 *  ({path, sha256, title}) and the origin's package folder (flexo's twin_mcp EmuSide.sync_rom). */
function syncRom(w, s) {
  const E = s.tw.emu, port = (E.sync.rom || {}).port;
  const l = port ? w.links.find((x) => x.dst === s && x.dport.name === port) : null;
  let want = null;
  if (l) {
    const o = w.origin(l), r = o.sport.rom;
    if (r && r.path && o.src.tw.dir) want = { file: `${o.src.tw.dir}/${r.path}`, sha256: r.sha256 || null, title: r.title || "", from: `${o.src.id}.${o.sport.name}` };
  }
  if ((want && want.file) === (E.rom && E.rom.file)) return;
  if (!want) E.core.eject();
  else E.core.insert(new Uint8Array(globalThis.kamiReadFile(want.file)), want.sha256 || undefined);
  E.rom = want;
}

/** kami's World with flexo's emulated-SoC rule: once per twin frame, after the script's step, the core is synced
 *  from the twin's states and controls; its audio level goes back as controls["emu.audio_level"] (twin_runtime.mjs
 *  run). A reset restarts the cores. kami's world.js itself is unchanged. */
function newWorld() {
  const w = new World();
  const finish = w.finishFrame.bind(w), reset = w.reset.bind(w);
  w.finishFrame = (list) => {
    finish(list);
    for (const s of list) {
      const E = s.tw.emu;
      if (!E) continue;
      syncRom(w, s);
      E.last = E.core.step(s.tw.S, s.tw.cv);
      E.level = Math.min(1, 4 * (E.last.rms || 0));
      s.channel[(E.sync.audio || {}).feedback || "emu.audio_level"] = E.level;
    }
  };
  w.reset = (...args) => {
    for (const s of w.sessions.values()) {
      const E = s.tw.emu;
      if (!E) continue;
      const c = E.core;
      c.saveRam(); c.emu = null; c.epoch = null; c.done = 0; c.blank = true; c.joy = 0;
      E.level = 0; E.last = null;
      delete s.channel[(E.sync.audio || {}).feedback || "emu.audio_level"];
    }
    return reset(...args);
  };
  return w;
}

/** The lumens of a `light` effect (Unreal's point lights are photometric): flexo's SPEC 0.9.0 photometry when the
 *  light carries it (flux = effect value x twin:light:lumens_per_unit); before it, the effect's own state when that
 *  is a luminous flux (lm); else the effect's value at LUMENS_PER_UNIT. */
const LUMENS_PER_UNIT = 100;
function lumensOf(tw, e) {
  const v = Math.max(Number(tw.ev[e.name] ?? 0), 0);
  if (e.lumensPerUnit > 0) return v * e.lumensPerUnit;
  const st = e.state ? tw.B.states.find((x) => x.id === e.state) : null;
  if (st && /^(lm|lumen)/i.test(String(st.unit || ""))) return v > 0 ? Math.max(Number(tw.S[st.id] ?? 0), 0) : 0;
  return v * LUMENS_PER_UNIT;
}

function emulatorOf(tw) {
  const E = tw.emu;
  if (!E) return undefined;
  const f = E.core;
  return { core: E.sync.core || null, cartridge: E.rom ? { from: E.rom.from, title: E.rom.title, rom_sha256: f.romSha } : null,
    running: !!(E.last && E.last.run), frames: f.done, blank: f.blank, audio_level: E.level,
    framebuffer: (E.sync.framebuffer || {}).effect || null };
}

/** Base64 of bytes (QuickJS has no btoa). */
const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function base64(b) {
  let out = "";
  for (let i = 0; i < b.length; i += 3) {
    const n = (b[i] << 16) | ((b[i + 1] ?? 0) << 8) | (b[i + 2] ?? 0);
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (i + 1 < b.length ? B64[(n >> 6) & 63] : "=") + (i + 2 < b.length ? B64[n & 63] : "=");
  }
  return out;
}

let world = newWorld();
let selected = null;

// ---- a flow played live: each action enters at its own time while the clock runs (kami web's Flow tab does the same)
let flow = null;   // {objects, links, acts: [[t, pkg, action]], end (s), i, act, done}
function runWorld(n) {
  if (!flow || flow.done) { world.run(n); return; }
  const fr = (t) => Math.round(t * world.fps), end = fr(flow.end);
  for (let left = n; ;) {
    let did = false;
    for (; flow.i < flow.acts.length && fr(flow.acts[flow.i][0]) <= world.frame; flow.i++) {
      const [, pkg, a] = flow.acts[flow.i];
      world.get(pkg).schedule(`+0 ${a}`);
      flow.act = `${pkg}: ${a}`; did = true;
    }
    if (did && world.frame === 0) world.reset(true);   // frame 0 under the actions at t = 0, as a script alone does
    if (world.frame >= end) { flow.done = true; flow.i = flow.acts.length; }
    if (left <= 0) return;
    const next = flow.done ? Infinity : Math.min(end, flow.i < flow.acts.length ? fr(flow.acts[flow.i][0]) : end);
    const k = Math.min(left, next - world.frame);
    world.run(k); left -= k;
  }
}

/** kami's readTwin block from what the engine read of the stage, and the few attribute reads its Session makes. */
function twinOf(P) {
  const fnPath = P.root + "/Function";
  const stateId = Object.fromEntries(P.states.map((s) => [s.prim, s.id]));
  const leaf = (p) => (p ? p.split("/").pop() : null);
  const B = {
    root: P.root, name: P.root.slice(1), fps: P.fps | 0, substeps: P.substeps | 0, js: P.js,
    variants: P.variants ?? null,   // the factory finishes (SPEC 0.8.1): {set, default, variants}, or null
    controls: P.controls.map((c) => ({ id: c.id, kind: c.kind, label: c.label, desc: c.desc, default: +c.default || 0,
      range: [+c.range[0], +c.range[1]], joint: leaf(c.joint) })),
    states: P.states.map((s) => ({ id: s.id, prim: s.prim, unit: s.unit, desc: s.desc, init: s.init, min: s.min, max: s.max })),
    effects: P.effects.map((e) => ({ name: e.name, kind: e.kind, target: e.target, targets: e.targets,
      state: e.statePrim ? stateId[e.statePrim] ?? leaf(e.statePrim) : null, color: e.color, nits: e.nits,
      param: e.param || null, scaleBase: e.scaleBase, lumensPerUnit: +e.lumensPerUnit || 0, ...(e.arr ? { arr: e.arr } : {}) })),
    joints: P.joints, bodies: P.bodies, readout: [], ports: {},
  };
  try { B.readout = JSON.parse(P.attrs["twin:doc:readout"] || "[]"); } catch { B.readout = []; }
  for (const [name, text] of Object.entries(P.attrs)) {
    if (!name.startsWith("twin:port:")) continue;
    try { const p = JSON.parse(text); if (p && p.name && p.direction) B.ports[p.name] = p; } catch { /* not a port */ }
  }
  const L = {
    attrs: new Map([[fnPath, new Map(Object.keys(P.attrs).map((k) => [k, true]))]]),
    str: (path, name, fallback = "") => (path === fnPath && name in P.attrs ? P.attrs[name] : fallback),
  };
  const jmap = Object.fromEntries(B.joints.map((j) => [j.id, j]));
  let sync = null;
  if (P.attrs["twin:emulator"] && P.attrs["twin:emulator:sync"]) {
    try { sync = JSON.parse(P.attrs["twin:emulator:sync"]); } catch { sync = null; }
  }
  const tw = {
    id: P.id, B, L, fn: RT.load(B.js), S: null, t: 0, cv: {}, ev: {},
    dir: P.dir || "",          // the package's folder: a Game Pak's ROM is read from it
    // the emulated SoC (twin:emulator, flexo's SPEC "Emulated SoC"): flexo's EmuCore, stepped after every frame
    emu: sync ? { core: new EmuCore(sync), sync, rom: null, level: 0, last: null } : null,
    variant: P.variants ? (P.variant || P.variants.default) : null,   // the engine selects it on the stage from the frame
    phys: P.physics ? physicsOf(P.id, P.js, P.physics) : null,
    physicsMode: P.physics ? "dynamic" : "kinematic", physicsNote: P.physicsNote || "",
    arrFx: B.effects.filter((e) => e.arr).map((e) => ({ e })),
    apply() {},
    /** kami's Twin.jointTargets: a control's joint over its range, and the joint effects. */
    jointTargets(cv, ev) {
      const jv = {};
      for (const c of B.controls) {
        const j = jmap[c.joint];
        if (j && j.range) {
          const [lo, hi] = j.range, [r0, r1] = c.range;
          jv[j.id] = lo + Math.min(Math.max((cv[c.id] - r0) / Math.max(r1 - r0, 1e-9), 0), 1) * (hi - lo);
        }
      }
      for (const e of B.effects) if (e.kind === "joint" && e.target) jv[e.target.split("/").pop()] = Number(ev?.[e.name] ?? 0);
      return jv;
    },
  };
  return tw;
}

// ---- forward kinematics, as kami's twin.js and flexo's twin_runtime.py: 4 x 4, row-major, column vectors
const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
function mul(A, C) {
  const M = new Array(16);
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
    M[r * 4 + c] = A[r * 4] * C[c] + A[r * 4 + 1] * C[4 + c] + A[r * 4 + 2] * C[8 + c] + A[r * 4 + 3] * C[12 + c];
  }
  return M;
}
function jointMatrix(j, q) {
  const d = q - j.rest, [x, y, z] = j.axis, a = j.anchor;
  if (j.type === "revolute" || j.type === "screw") {
    const th = d * Math.PI / 180, c = Math.cos(th), s = Math.sin(th);
    const R = [[c + x * x * (1 - c), x * y * (1 - c) - z * s, x * z * (1 - c) + y * s],
      [y * x * (1 - c) + z * s, c + y * y * (1 - c), y * z * (1 - c) - x * s],
      [z * x * (1 - c) - y * s, z * y * (1 - c) + x * s, c + z * z * (1 - c)]];
    const t = [0, 1, 2].map((i) => a[i] - (R[i][0] * a[0] + R[i][1] * a[1] + R[i][2] * a[2])
      + (j.type === "screw" ? j.axis[i] * d / 360 * j.pitch * 0.001 : 0));
    return [R[0][0], R[0][1], R[0][2], t[0], R[1][0], R[1][1], R[1][2], t[1], R[2][0], R[2][1], R[2][2], t[2], 0, 0, 0, 1];
  }
  if (j.type === "prismatic") return [1, 0, 0, x * d * 0.001, 0, 1, 0, y * d * 0.001, 0, 0, 1, z * d * 0.001, 0, 0, 0, 1];
  return IDENTITY;
}
/** Each body's pose from the joints' values; the engine sets it before the body's rest transform. */
function bodyMatrices(B, jv) {
  const byChild = {};
  for (const j of B.joints) byChild[j.child] = j;
  const T = {};
  const get = (b, depth = 0) => {
    if (T[b]) return T[b];
    const j = byChild[b];
    T[b] = !j || depth > 64 ? IDENTITY : mul(get(j.parent, depth + 1), jointMatrix(j, jv[j.id] ?? j.rest));
    return T[b];
  };
  const out = {};
  for (const b of B.bodies) out[b] = get(b);
  return out;
}

const sheets = {};          // the pictures' pixels, by size
const session = (a) => {
  const id = a.object ?? selected;
  if (!id) throw new InputError("no twin is open");
  return world.get(id);
};

/** A television: what reaches its video inputs is drawn on its screen (kami web's pictures.js). */
const hasScreen = (s) => (s.video ??= !!screenMaterial(s) && Object.values(s.ports).some((p) => p.direction === "in" && NOTHING[p.kind]));
const screenMaterial = (s) => (s.tw.B.effects.find((x) => x.kind === "emissive_texture" && x.target) || {}).target || "";

/** What the engine shows of a twin now: its effects' numbers by name, its joints' values (degrees, or millimetres
 *  for a prismatic), each body's pose from them, and the arrays its cables and drawn lines follow. */
/** Its smoke and steam now: where from (the engine measures the shapes) and, when their visibility does not say it, how strongly. */
function plumesOf(s) {
  s.air ||= airOf(s.id, s.tw.B.effects);
  return s.air.map(({ power, ...x }) => (power ? { ...x, power: Math.max(0, Math.min(1, power(s.tw.S, s.tw.cv || {}) || 0)) } : x));
}

function frameOf(s, light = false) {
  const tw = s.tw;
  const effects = {};
  for (const e of tw.B.effects) effects[e.name] = Number(tw.ev[e.name] ?? 0);
  const arrays = {};
  for (const { e } of tw.arrFx) { const v = tw.S[e.arr.key]; if (Array.isArray(v)) arrays[e.arr.key] = v.map(Number); }
  const joints = tw.phys && tw.JV ? tw.JV : tw.jointTargets(tw.cv, tw.ev);   // dynamic: where the physics put them
  const finish = tw.B.variants ? { variant: tw.variant } : {};
  const lights = {};
  for (const e of tw.B.effects) if (e.kind === "light") lights[e.name] = lumensOf(tw, e);
  if (Object.keys(lights).length) finish.lights = lights;
  if (tw.emu) finish.emulator = emulatorOf(tw);
  const plumes = plumesOf(s);
  if (plumes.length) finish.plumes = plumes;
  if (hasScreen(s)) finish.screen = !!world.pictureOf(s);
  if (light) return { object: s.id, t: world.t, frame: world.frame, effects, bodies: bodyMatrices(tw.B, joints), ...finish };
  return { object: s.id, t: world.t, frame: world.frame, states: s.states(), controls: { ...tw.cv }, effects,
    joints, bodies: bodyMatrices(tw.B, joints), arrays, ...finish };
}

/** flexo's frame count for `seconds` (twin_runtime.py frames_for): the last frame boundary at or before it. */
const FRAME_EPS = 1e-6;
const framesFor = (seconds, fps) => { const x = Number(seconds) * fps; return x > 0 ? Math.floor(x + FRAME_EPS) : 0; };

/** flexo's rule for an example's expectation (twin_doc.py close). */
function close(a, e, tol) {
  a = Number(a); e = Number(e);
  if (e !== e) return a !== a;
  return tol === undefined || tol === null ? Math.abs(a - e) <= 1e-6 + 1e-3 * Math.abs(e) : Math.abs(a - e) <= Number(tol);
}

// ---- the Sequencer's time (KamiTwins' "Kami Twin" track): the world at a sequence time, deterministically.
/** A deep copy of a twin's values (NaN and typed arrays kept, which JSON would lose). */
function clone(v) {
  if (v === null || typeof v !== "object") return v;
  if (ArrayBuffer.isView(v)) return v.slice();
  if (Array.isArray(v)) return v.map(clone);
  const o = {};
  for (const k in v) o[k] = clone(v[k]);
  return o;
}
/** Everything a frame of the world depends on, but MuJoCo's (a twin with physics is replayed from 0 instead). */
function snapshot() {
  const ss = {};
  for (const [id, s] of world.sessions) {
    const E = s.tw.emu, c = E ? E.core : null;
    ss[id] = { S: clone(s.tw.S), t: s.tw.t, cv: clone(s.tw.cv), ev: clone(s.tw.ev), JV: clone(s.tw.JV),
      jeff: clone(s.tw.jeff), channel: clone(s.channel), keys: clone(s.keys), hold: clone(s.hold), variant: s.tw.variant,
      emu: c ? { core: c.emu ? c.emu.serialize() : null, done: c.done, epoch: c.epoch, joy: c.joy, blank: c.blank,
        rom: E.rom, level: E.level, last: clone(E.last) } : null };
  }
  return { frame: world.frame, t: world.t, last: world.history.at(-1), ss };
}
function restore(n) {
  world.frame = n.frame; world.t = n.t; world.history = n.last ? [n.last] : [];
  for (const [id, x] of Object.entries(n.ss)) {
    const s = world.sessions.get(id);
    if (!s) continue;
    Object.assign(s.tw, { S: clone(x.S), t: x.t, cv: clone(x.cv), ev: clone(x.ev), JV: clone(x.JV), jeff: clone(x.jeff), variant: x.variant });
    s.channel = clone(x.channel); s.keys = clone(x.keys); s.hold = clone(x.hold);
    const E = s.tw.emu;
    if (E && x.emu) {
      const c = E.core;
      if (x.emu.core && c.rom) c.load({ core: x.emu.core, done: x.emu.done, epoch: x.emu.epoch, joy: x.emu.joy, rom_sha256: c.romSha });
      else c.emu = null;
      c.done = x.emu.done; c.epoch = x.emu.epoch; c.joy = x.emu.joy; c.blank = x.emu.blank;
      E.level = x.emu.level; E.last = clone(x.emu.last);
    }
  }
}
let seq = null;   // {sig, every (frames), snaps: [snapshot by frame]}

const METHODS = {
  /** Adds a twin to the world (its frame 0 run) and selects it. */
  open(a) {
    const tw = twinOf(a.twin);
    if (world.sessions.has(tw.id)) throw new InputError(`${tw.id} is already open`);
    const s = world.add(tw);
    selected = s.id;
    return frameOf(s);
  },
  close_all() { world = newWorld(); selected = null; flow = null; return {}; },
  /** Takes one twin out of the world (kami's World.remove): its links go with it; the engine frees its physics
   *  and its place on the stage. The selection passes to the last twin left. */
  close_object(a) {
    const id = world.remove(String(a.object ?? selected)).id;
    const left = [...world.sessions.keys()];
    if (flow && flow.objects.includes(id)) flow = null;
    if (selected === id) selected = left.length ? left[left.length - 1] : null;
    return { closed: id, objects: left, selected, t: world.t, frame: world.frame };
  },
  list_objects() { return { objects: [...world.sessions.keys()], selected }; },
  select_object(a) { selected = world.get(a.id).id; return { selected }; },
  /** One of the twin's MCP tools, by its manifest's name or a fixed one (advance, run_script, type_keys, get_state,
   *  reset, describe, list_controls, a compat action), as kami's session answers it. */
  tool(a) {
    if (a.name === "reset") flow = null;
    const s = session(a);
    // while a flow plays, time brings its actions too
    if (a.name === "advance" && flow && !flow.done) return world.operating(s, "advance", () => runWorld(framesFor(+(a.arguments || {}).seconds, world.fps)), {});
    return s.call(String(a.name), a.arguments || {});
  },
  /** kami's `operate`: a control by id. */
  operate(a) {
    const s = session(a);
    const c = s.ctl[a.control];
    if (!c) throw new InputError(`no control '${a.control}' in ${s.id}`);
    const verb = a.action || (c.kind === "button" ? "press" : c.kind === "toggle" ? "toggle" : "set");
    return s.operate(c.id, verb, a, +(a.settle ?? 0.5));
  },
  /** Actions started now, the clock left where it is: a script, or a tool's name and arguments as its line. */
  schedule(a) {
    const s = session(a);
    let line = a.script;
    if (line === undefined) {
      const name = String(a.name ?? ""), args = a.arguments || {};
      const t = s.tools[name];
      if (t && t._meta?.["twin/control"]) {
        const cid = t._meta["twin/control"], verb = t._meta["twin/verb"], c = s.ctl[cid];
        if (world.driven(s).has(cid)) throw new InputError(`${cid} is driven by a port link (twin_disconnect first)`);
        if (verb === "press") line = `press ${cid} ${args.hold_seconds ?? PRESS}`;
        else if (verb === "toggle") line = args.on === undefined ? `toggle ${cid}` : `set ${cid} ${args.on ? Math.max(...c.range) : Math.min(...c.range)}`;
        else line = `set ${cid} ${args.value}${args.over != null ? ` over ${args.over}` : ""}`;
      } else if (name === "type_keys") line = `type ${args.keys}`;
      else if (name === "run_script") line = String(args.script ?? "");
      else throw new InputError(`'${name}' cannot be scheduled: a control's tool, type_keys or run_script, or a script`);
    }
    const { end, log } = s.schedule(String(line));
    // kami's rule in Session.apply: actions at t = 0 on a world nothing has run in yet enter frame 0, which is
    // computed again with them, as flexo's runtime does. (Each twin opened leaves one frame in the history.)
    if (world.frame === 0 && world.history.length <= world.sessions.size && log.some((x) => x.t <= 1e-9)) world.reset(true);
    // What twin_call would run on for after the actions: the caller's settle, else the tool's own default.
    const given = a.settle ?? (a.arguments || {}).settle;
    const settle = Math.max(Number(given ?? (a.script === undefined && a.name === "run_script" ? 1 : 0.5)) || 0, 0);
    return { object: s.id, t: world.t, end: world.t + end, seconds: end, settle, settled: world.t + end + settle,
      script: line, actions: log };
  },
  /** The twin's declared sound (twin:sound, SPEC 9a) evaluated over its states now, as flexo's sound_frame: each
   *  source with freq, level_db and on, and what a player needs to synthesise it. Nothing declared: no sources. */
  sound(a) {
    const s = session(a), text = s.tw.L.str(s.tw.B.root + "/Function", "twin:sound", "");
    let decl = null;
    if (a.declaration !== undefined) {      // a declaration of the caller's, for a twin that carries none
      try { decl = typeof a.declaration === "string" ? JSON.parse(a.declaration) : a.declaration; }
      catch (e) { throw new InputError(`twin_sound: declaration is not JSON: ${e.message}`); }
    } else if (text) { try { decl = JSON.parse(text); } catch { decl = null; } }
    if (!decl || !Array.isArray(decl.sources)) return { object: s.id, t: world.t, sources: [] };
    const states = {};
    for (const x of s.tw.B.states) states[x.id] = Number(s.tw.S[x.id] ?? 0);
    const { sources, errors } = soundFrame(decl, states);
    const out = decl.sources.map((d) => ({ id: d.id, wave: d.wave, ...sources[d.id],
      ...Object.fromEntries(["env", "partials", "sample", "sample_hz", "pos", "directivity"].filter((k) => k in d).map((k) => [k, d[k]])) }));
    return { object: s.id, t: world.t, sound_api: decl.sound_api,
      level_ref: "94 dB SPL -> -18 dBFS; level_db is SPL at 1 m",
      sounding: out.filter((x) => x.on).map((x) => x.id), sources: out,
      ...(Object.keys(errors).length ? { errors } : {}) };
  },
  manifest(a) { return session(a).manifest; },
  resource(a) { return { text: session(a).resource(String(a.uri)) }; },
  /** The picture on a television's screen now, RGB bytes in base64, rows from the top; {on: false}: its own test card.
   *  `since`: the `sig` the caller already shows, answered {unchanged}. A moving picture is drawn 10 times a second. */
  screen(a) {
    const s = session(a), p = hasScreen(s) ? world.pictureOf(s) : null;
    if (!p) return { object: s.id, on: false };
    const sig = `${p.key}|${JSON.stringify(p.fields)}|${p.cells.map((c) => c[1]).join()}|${p.draw.length > 3 ? Math.floor(p.t * 10) : 0}`;
    const head = { object: s.id, on: true, from: p.from || "", target: screenMaterial(s), width: p.w, height: p.h, sig };
    if (a.since === sig) return { ...head, unchanged: true };
    const im = (sheets[`${p.w}x${p.h}`] ||= image(p.w, p.h)), rgb = new Uint8Array(p.w * p.h * 3);
    p.draw(im, p.fields, p.cells, p.t);
    for (let i = 0, o = 0; i < im.px.length; i += 4, o += 3) { rgb[o] = im.px[i]; rgb[o + 1] = im.px[i + 1]; rgb[o + 2] = im.px[i + 2]; }
    return { ...head, rgb: base64(rgb) };
  },
  /** The emulated LCD now (emulator_framebuffer): the core's last whole frame, its shades in the twin's palette at
   *  the effect's value (flexo's twin_emu palette + colourise), RGB bytes in base64, rows from the top. `since`:
   *  the frames count and value the caller already shows, answered {unchanged} when nothing moved. */
  framebuffer(a) {
    const s = session(a), E = s.tw.emu;
    if (!E) throw new InputError(`${s.id} has no emulated SoC (twin:emulator)`);
    const fb = E.sync.framebuffer || {}, name = fb.effect;
    const v = Math.max(Number(s.tw.ev[name] ?? 0), 0), f = E.core.frame();
    const head = { object: s.id, effect: name, width: fb.width || 160, height: fb.height || 144, frames: f.frames,
      value: v, blank: f.blank || !(v > 0) };
    if (head.blank) return head;
    if (a.since !== undefined && Number(a.since) === f.frames && Number(a.value) === v) return { ...head, unchanged: true };
    const base = ((fb.palette || {}).base) || "#8a9a2a";
    return { ...head, rgba_sha256: f.rgba_sha256, rgb: base64(colourise(f.shades, palette(base, v))) };
  },
  /** The world at a sequence's time `t` (s) with its controls keyed: objects = {id: {control: [[t, v], ...]}} (the
   *  "Kami Twin" track's channels, sampled by the engine; kami's controlAt between them: linear for sliders, held for
   *  toggles and buttons). Always the same state for the same t and keys: from t = 0 with those keys, forward
   *  frame by frame; snapshots every `snapshot` s make going back (scrubbing) a restore and a few frames. */
  sequence(a) {
    const keys = a.objects || {}, sig = JSON.stringify(keys) + "|" + [...world.sessions.keys()].join(",");
    const target = framesFor(Math.max(Number(a.t) || 0, 0), world.fps);
    const physics = [...world.sessions.values()].some((s) => s.tw.phys);
    let replayed = false;
    flow = null;          // the sequence holds the clock
    if (!seq || seq.sig !== sig) {
      world.reset(false);
      for (const [id, ck] of Object.entries(keys)) {
        const s = world.sessions.get(id);
        if (!s) continue;
        for (const [cid, k] of Object.entries(ck)) if (s.ctl[cid] && Array.isArray(k) && k.length) s.keys[cid] = k.map(([t, v]) => [+t, +v]);
      }
      world.reset(true);
      seq = { sig, every: Math.max(1, Math.round((Number(a.snapshot) || 2) * world.fps)), snaps: physics ? [] : [snapshot()] };
      replayed = true;
    }
    if (target < world.frame) {
      if (physics || !seq.snaps.length) { world.reset(true); }
      else {
        let best = seq.snaps[0];
        for (const n of seq.snaps) if (n.frame <= target && n.frame > best.frame) best = n;
        restore(best);
      }
      replayed = true;
    }
    while (world.frame < target) {
      const next = Math.min(target, (Math.floor(world.frame / seq.every) + 1) * seq.every);
      world.run(next - world.frame);
      if (!physics && world.frame % seq.every === 0 && !seq.snaps.some((n) => n.frame === world.frame)) seq.snaps.push(snapshot());
    }
    return { t: world.t, frame: world.frame, replayed, snapshots: seq.snaps.length };
  },
  /** `light`: effects and bodies alone, what the stage needs. */
  frame(a) { return frameOf(session(a), !!a.light); },
  /** The clock on by `frames` (or `seconds`), every twin, with no report: what a player calls a frame. */
  step(a) {
    const n = a.frames !== undefined ? Math.max(Math.round(Number(a.frames)), 0)
      : Math.max(Math.round(Number(a.seconds ?? 1 / world.fps) * world.fps), 0);
    runWorld(n);
    return { t: world.t, frame: world.frame };
  },
  /** A flow's nodes (as flow_scene takes them; their objects open) made ready to play: from t = 0, finishes and links
   *  set. `step` then plays it. */
  flow_start(a) {
    const p = flowPlan(a.nodes || []), objects = (a.nodes || []).map((n) => n.pkg);
    for (const id of objects) world.get(id);
    const plugs = () => world.links.map((x) => [`${x.src.id}.${x.sport.name}`, `${x.dst.id}.${x.dport.name}`]), before = plugs();
    flow = null;
    world.reset();
    try {
      for (const [id, name] of Object.entries(p.variants)) world.get(id).call("set_variant", { name });
      for (const l of p.links) {
        const [from, to] = l.split("->").map((x) => x.trim());
        if (world.links.some((x) => `${x.dst.id}.${x.dport.name}` === to)) world.disconnect(to);
        world.connect(from, to);
      }
    } catch (e) {          // all of a flow or nothing: the cables go back to how they were
      for (const [, to] of plugs()) world.disconnect(to);
      for (const [from, to] of before) world.connect(from, to);
      world.reset();
      throw new InputError(`this flow cannot be played: ${e.message || e}`);
    }
    flow = { objects, links: p.links, acts: p.acts, end: p.end, i: 0, act: "", done: false };
    runWorld(0);
    return { objects, links: p.links, stands: p.stands, actions: p.acts.length, seconds: p.end };
  },
  flow_stop() { flow = null; return {}; },
  /** What a panel shows of an object that does not change while it runs. */
  card(a) {
    const s = session(a), B = s.tw.B, V = B.variants;
    return { object: s.id, title: s.manifest.title || "", physics: s.tw.physicsMode,
      controls: B.controls.map((c) => ({ id: c.id, kind: c.kind, label: c.label || c.id, desc: c.desc || "", range: c.range })),
      states: B.states.map((x) => ({ id: x.id, unit: x.unit || "", desc: x.desc || "" })),
      examples: s.examples.map((e) => ({ title: e.title || e.name || e.desc || e.script || "", script: String(e.script || "") })),
      variants: V ? V.variants.map((v) => ({ slug: v.slug, name: v.name || v.label || v.slug })) : [] };
  },
  /** What a panel shows of an object now, and the flow that plays. */
  panel(a) {
    const s = session(a), read = s.readoutBoth(), X = s.states();
    return { object: s.id, t: world.t, variant: s.tw.variant, readout: read.en || read, controls: { ...s.tw.cv }, driven: [...world.driven(s)],
      states: Object.fromEntries(s.tw.B.states.map((x) => [x.id, Number(X[x.id] ?? NaN)]).map(([k, v]) => [k, Number.isFinite(v) ? v : null])),
      flow: flow ? { t: world.t, end: flow.end, act: flow.act, done: flow.done, objects: flow.objects } : null };
  },
  /** An object's sockets: each in-port with what feeds it, or the open objects' ports that fit it; each out-port with
   *  whom it feeds. */
  sockets(a) {
    const s = session(a), name = (x, p) => `${x.id}.${p.name}`, out = [];
    for (const p of Object.values(s.ports)) {
      const one = { name: p.name, direction: p.direction, kind: p.kind, desc: p.desc || "" };
      if (p.direction === "in") {
        const l = world.links.find((x) => x.dst === s && x.dport.name === p.name);
        one.from = l ? name(l.src, l.sport) : null;
        one.options = l ? [] : [...world.sessions.values()].filter((d) => d !== s).flatMap((d) => Object.values(d.ports)
          .filter((q) => q.direction === "out" && q.kind === p.kind && mates(q, p, null)[0]).map((q) => name(d, q)));
      } else one.to = world.links.filter((x) => x.src === s && x.sport.name === p.name).map((x) => name(x.dst, x.dport));
      out.push(one);
    }
    return { object: s.id, sockets: out };
  },
  twin_ports(a) { return world.portsInfo(a.object); },
  twin_connect(a) { return world.connect(String(a.from), String(a.to)); },
  twin_disconnect(a) { return world.disconnect(String(a.to)); },
  twin_links() { return world.links.map((l) => world.describeLink(l)); },
  compat_actions() { return Object.keys(COMPAT_ACTIONS); },
  /** A flow's Twin Function nodes [{pkg, out, script, dur, finish}] -> {links, script, variants}: kami
   *  web's own conversion (web/core/flowscene.js), as its Flow tab and bin/kami-arch-scene.mjs use it. */
  flow_scene(a) { return flowScene(a.nodes || []); },
  /** The twin's own examples (twin:examples), each from a fresh start and read as flexo's twin_doc.py reads it. */
  check_examples(a) {
    const s = session(a), out = [];
    for (const ex of s.examples) {
      world.reset();
      const fails = [];
      try {
        const { end } = s.schedule(String(ex.script ?? ""));
        // flexo runs an example with its keys there from the start: frame 0's one step already reads them
        // (kami's reset, keeping the keys).
        world.reset(true);
        const secs = ex.duration && Number(ex.duration) > 0 ? Number(ex.duration) : end + 1;
        world.run(framesFor(secs, world.fps));
        const X = s.states();
        for (const [id, want] of Object.entries(ex.expect || {})) {
          if (!(id in X)) fails.push(`${id}: no such state`);
          else if (!close(X[id], want, ex.tol)) fails.push(`${id} = ${X[id]}, expected ${want}`);
        }
      } catch (e) { fails.push(String(e.message || e)); }
      out.push({ script: ex.script, fails });
    }
    world.reset();
    return out;
  },
};

/** What leaves the world as it is: the sequence's cache stays good. */
const READS = new Set(["sequence", "frame", "framebuffer", "screen", "list_objects", "select_object", "manifest", "resource", "sound",
  "twin_ports", "twin_links", "compat_actions", "flow_scene", "card", "panel", "sockets"]);

globalThis.kamiTwin = (method, argumentsJson) => {
  const m = METHODS[method];
  if (!m) throw new InputError(`unknown method ${method}`);
  const args = argumentsJson ? JSON.parse(argumentsJson) : {};
  if (!READS.has(method) && !(method === "tool" && ["get_state", "describe", "list_controls", "list_variants"].includes(args.name))) seq = null;
  return JSON.stringify(m(args));
};
