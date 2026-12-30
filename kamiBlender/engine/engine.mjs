// Copyright (c) 2026 jesus luque.
// kami's engine for Blender: kami web's own core (World, Session, Twin, MuJoCo, flows; unchanged) in a Node process that
// Blender starts. One JSON message per line: {id, method, args} in, {id, result | error} out. Blender keeps the scene;
// this side says where every body is and what every effect is worth.
import { cfg } from "./dom.mjs";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";
import { Twin } from "../../kami/web/core/twin.js";
import { World } from "../../kami/web/core/world.js";
import { parseUsda, parseUsdaLayer, parseUsdcLayer, isUsdc, subLayersOf } from "../../kami/web/core/usda.js";
import { parseActions, InputError } from "../../kami/web/core/script.js";
import { ArchDoc } from "../../kami/web/core/arch.js";
import { flowPlan, packageOf, portLines } from "../../kami/web/core/flowscene.js";
import { plumesOf, powerOf } from "../../kami/web/core/plumes.js";
import { image, NOTHING } from "../../kami/web/core/pictures.js";
import { lcd } from "../../kami/web/core/emulator.js";
import { mates, utilityHint } from "../../kami/web/core/ports.js";
import { startMcp, stopMcp } from "./mcp.mjs";

console.log = console.info = console.warn = console.error = (...a) => process.stderr.write(a.join(" ") + "\n");
const HERE = path.dirname(fileURLToPath(import.meta.url));
const SKIP = new Set((process.env.KAMI_SKIP || "aeron_b,cash_register_kami,cash_register_real,neon_clock_kami,tricorder_real").split(","));
const KEEP = 30 * 600;                          // history kept: ten minutes

// the finish is a matter of materials, which are Blender's: here only its name changes
Twin.prototype.setVariant = function (name) {
  const V = this.B.variants, rec = V?.variants.find((v) => v.slug === name);
  if (!rec) throw new InputError(V ? `unknown variant '${name}'; variants: ${V.variants.map((v) => v.slug).join(", ")}` : `${this.id} carries no colorway variants`);
  this.variant = name;
  return rec;
};
World.prototype.paintScreens = () => {};
Twin.prototype.showPicture = () => {};         // the pictures go to Blender as pixels (view)

let world = new World(), run = null, past = null, serial = 0;
const titles = new Map(), sent = new Map(), known = new Map(), log = [];
const need = (id) => world.get(String(id));
const note = (id, text) => { log.push({ n: ++serial, t: +world.t.toFixed(2), id, text }); if (log.length > 400) log.splice(0, 200); };
const trim = () => { if (world.history.length > 2 * KEEP) world.history.splice(0, world.history.length - KEEP); };
const fileIn = (id) => {
  if (!/^[\w.-]+$/.test(id) || !cfg.packages) throw new InputError(cfg.packages ? `bad object id ${id}` : "set the folder with the kami packages first");
  const f = path.join(cfg.packages, id, `${id}.usda`);
  if (!fs.existsSync(f)) throw new InputError(`no package ${id} in ${cfg.packages}`);
  return f;
};
const titleOf = (id) => {
  if (!titles.has(id)) {
    let t = id;
    try { t = String(JSON.parse(fs.readFileSync(path.join(cfg.packages, id, "spec.json"), "utf8")).name || id).split("(")[0].trim(); } catch { /* no spec.json */ }
    titles.set(id, t);
  }
  return titles.get(id);
};

// ------------------------------------------------------------------ what Blender shows
const b64 = (a) => Buffer.from(Float32Array.from(a).buffer).toString("base64");
const RGB = (px, w, h, flip) => {              // rows from the bottom, as Blender keeps them
  const out = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0, i = (flip ? h - 1 - y : y) * w * 4, o = y * w * 3; x < w; x++, i += 4, o += 3) { out[o] = px[i]; out[o + 1] = px[i + 1]; out[o + 2] = px[i + 2]; }
  return out;
};
const sheets = new Map();
/** The picture on a set's screen now, {w, h, px} or null (its own test card). */
function screenOf(s) {
  const p = Object.values(s.ports).some((x) => x.direction === "in" && NOTHING[x.kind]) ? world.pictureOf(s) : null;
  if (!p) return null;
  const k = `${p.w}x${p.h}`; if (!sheets.has(k)) sheets.set(k, image(p.w, p.h));
  const im = sheets.get(k); p.draw(im, p.fields, p.cells, p.t);
  return { w: p.w, h: p.h, px: RGB(im.px, p.w, p.h, true) };
}
const lcdFx = (tw) => tw.B.effects.find((e) => e.kind === "emulator_framebuffer" && e.target);
const LCD = new Uint8Array(160 * 144 * 4);
/** The emulated console's picture, or null while nothing runs. */
function lcdOf(tw) {
  const e = lcdFx(tw), v = e ? Number(tw.ev[e.name] ?? 0) : 0;
  if (!tw.picture || !(v > 0)) return null;
  lcd(tw.picture, v, tw.B.emulator?.sync?.framebuffer?.palette?.base || "#8a9a2a", LCD);
  return { w: 160, h: 144, px: RGB(LCD, 160, 144, false) };
}
const screenMat = (B) => (B.effects.find((x) => x.kind === "emissive_texture" && x.target) || B.effects.find((x) => /screen|crt|display/i.test(x.target || "")))?.target || "";
/** Every object's pose and effects, only what changed since the last answer unless `full`. */
function view(full = false, info = false) {
  const objects = {};
  for (const [id, s] of world.sessions) {
    const tw = s.tw, old = full ? {} : sent.get(id) || {}, now = { ...old }, o = { bodies: {}, effects: {}, points: {} };
    for (const b of tw.B.bodies) {
      const m = tw.byPath.get(`${tw.B.root}/Bodies/${b}`)?.matrix.elements;
      if (!m) continue;
      const v = m.map((x) => +x.toFixed(7)), k = v.join();
      if (old[`b:${b}`] !== k) { o.bodies[b] = v; now[`b:${b}`] = k; }
    }
    for (const e of tw.B.effects) {
      const v = Number(tw.ev[e.name] ?? 0);
      if (e.kind !== "joint" && old[`e:${e.name}`] !== v) { o.effects[e.name] = v; now[`e:${e.name}`] = v; }
    }
    for (const a of tw.arrFx) {
      const v = a.last, k = `p:${a.e.name}`;
      if (v !== old[k] && (v || old[k])) { o.points[a.e.target] = b64(a.o.geometry.attributes.position.array); now[k] = v; }
    }
    for (const [k, p] of [["screen", screenOf(s)], ["lcd", s.emu ? lcdOf(tw) : null]]) {
      const was = old[`i:${k}`] ?? null;
      if (p ? !was || was.w !== p.w || !was.px.equals(p.px) : was) { o[k] = p ? { w: p.w, h: p.h, px: p.px.toString("base64") } : null; now[`i:${k}`] = p; }
    }
    if (tw.variant) o.variant = tw.variant;
    if (info) {
      const st = s.states();
      Object.assign(o, { controls: Object.fromEntries(tw.B.controls.map((c) => [c.id, s.ctlAt(c, world.t)])), states: st,
        driven: [...world.driven(s)], readout: s.readoutBoth(), ports: world.portViews(s) });
    }
    sent.set(id, now);
    objects[id] = o;
  }
  return { t: world.t, frame: world.frame, objects, past, frames: world.history.length, log: serial,
    ...(run ? { flow: { t: world.t, end: run.end, done: run.done, act: run.act } } : {}) };
}
/** Where the recording starts: the last frame at t = 0 (or the oldest kept). */
const zero = () => { let i = world.history.length - 1; while (i > 0 && world.history[i].t > 1e-9) i--; return Math.max(i, 0); };
/** Leave the past: the scene is the live state again. */
const toNow = () => { if (past === null) return; past = null; for (const s of world.sessions.values()) s.tw.apply(); };

/** The description Blender builds its panel and its materials from. */
function describe(id) {
  const s = need(id), B = s.tw.B;
  const tools = s.manifest.tools.map((t) => ({ name: t.name, description: t.description || "", input: t.inputSchema || {}, control: t._meta?.["twin/control"] || "", verb: t._meta?.["twin/verb"] || "" }));
  return { id, title: titleOf(id), usd: fileIn(id), root: B.root, fps: B.fps, bodies: B.bodies,
    controls: B.controls.map((c) => ({ id: c.id, label: c.label, kind: c.kind, range: c.range, default: c.default, desc: c.desc, body: B.joints.find((j) => j.id === c.joint)?.child || (B.bodies.includes(c.id) ? c.id : "") })),
    states: B.states.map((x) => ({ id: x.id, unit: x.unit || "", desc: x.desc || "" })),
    effects: B.effects.filter((e) => e.kind !== "joint" && e.target).map((e) => ({ name: e.name, kind: e.kind, target: e.target, color: e.color || null, param: e.param || "", scaleBase: e.scaleBase || 0 })),
    screen: Object.values(s.ports).some((x) => x.direction === "in" && NOTHING[x.kind]) ? screenMat(B) : "", lcd: s.emu ? lcdFx(s.tw)?.target || "" : "",
    points: s.tw.arrFx.map((a) => a.e.target), ports: portList(s.ports),
    variants: B.variants ? { set: B.variants.set, current: s.tw.variant, list: B.variants.variants.map((v) => ({ slug: v.slug, name: v.name || v.label || v.slug })) } : null,
    examples: s.examples.map((e) => ({ title: e.title || e.name || e.desc || "", script: e.script || "", duration: e.duration || 0 })),
    tools, physics: s.tw.physicsMode, physicsNote: s.tw.physicsNote || "",
    skinned: [...s.tw.L.attrs.values()].some((a) => a.has("kami:skel:bodies")), doc: s.describe("both") };
}
const portList = (P) => Object.values(P).map((p) => ({ name: p.name, direction: p.direction, kind: p.kind, interface: p.interface || "", desc: p.desc || "" }));

/** A package's controls and ports without opening it (flow nodes, checks). */
async function probe(id) {
  const s = world.sessions.get(id);
  if (s) return { B: s.tw.B, ports: s.ports };
  if (known.has(id)) return known.get(id);
  const f = fileIn(id), text = fs.readFileSync(f, "utf8"), more = [];
  const sub = (file) => {
    const buf = fs.readFileSync(file);
    if (isUsdc(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length))) { more.push(parseUsdcLayer(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length))); return; }
    const t = buf.toString("utf8"); more.push(parseUsdaLayer(t));
    for (const x of subLayersOf(t)) sub(path.resolve(path.dirname(file), x));
  };
  for (const x of subLayersOf(text)) sub(path.resolve(path.dirname(f), x));
  const { L, B } = parseUsda(text, more), ports = {};
  for (const [k] of L.attrs.get(`${B.root}/Function`) || []) {
    if (!k.startsWith("twin:port:")) continue;
    try { const p = JSON.parse(L.str(`${B.root}/Function`, k)); if (p?.name && p.direction) ports[p.name] = p; } catch { /* not a port */ }
  }
  const r = { B: { controls: B.controls, root: B.root, name: B.name }, ports };
  known.set(id, r);
  return r;
}

// ------------------------------------------------------------------ flows (.arch)
const TWIN = "archetype.aofx.twinfunction";
const P = (n, k, d = "") => n.params?.[k]?.v ?? d;
const flowNodes = (nodes) => nodes.map((n) => ({ id: n.id, name: n.name, pkg: n.pkg, out: n.output, script: n.script || "", dur: +n.duration || 0, finish: n.finish || "" }));
function flowDoc(text) {
  const d = new ArchDoc(text);
  const nodes = [...d.nodes.keys()].map((id) => {
    const i = d.info(id), tw = String(P(i, "twin"));
    return { id, name: i.name, plugin: i.plugin || "", kind: i.kind || "", group: i.group || "", isGroup: !!i.isGroup, inputs: i.inputs || 0, pos: i.pos, twin: tw, pkg: packageOf(tw) || "",
      script: String(P(i, "script")), output: String(P(i, "output")), duration: +P(i, "duration", 6), finish: String(P(i, "finish")) };
  });
  return { nodes, edges: d.edges.map(({ from, to, input }) => ({ from, to, input })), errors: d.errors, lr: (d.project?.orientation || "lr") !== "tb",
    description: d.lines.filter((l) => /^%% /.test(l)).map((l) => l.slice(3)).join(" ") };
}
const METHODS = {
  hello(a) {
    if (a.packages !== undefined) { if (a.packages !== cfg.packages) { titles.clear(); known.clear(); } cfg.packages = a.packages; }
    return { engine: "kami", node: process.version, packages: cfg.packages };
  },
  catalog() {
    if (!cfg.packages || !fs.existsSync(cfg.packages)) throw new InputError("set the folder with the kami packages first");
    return fs.readdirSync(cfg.packages).filter((id) => !SKIP.has(id) && fs.existsSync(path.join(cfg.packages, id, `${id}.usda`))).sort()
      .map((id) => { const h = path.join(cfg.packages, id, "renders", "hero.png"); return { id, title: titleOf(id), hero: fs.existsSync(h) ? h : "" }; });
  },
  async open(a) {
    fileIn(a.id); toNow();
    if (!world.sessions.has(a.id)) {
      world.add(await Twin.load(a.id, () => {}, { physics: a.physics || "auto" })); if (a.variant) need(a.id).tw.setVariant(a.variant); note(a.id, "opened"); }
    return describe(a.id);
  },
  describe: (a) => describe(a.id),
  close(a) { toNow(); const s = world.remove(a.id); s.tw.dispose(); sent.delete(a.id); note(a.id, "closed"); return {}; },
  clear() { for (const s of world.sessions.values()) s.tw.dispose(); world = new World(); sent.clear(); run = null; past = null; return {}; },
  reset() { toNow(); run = null; world.reset(); for (const s of world.sessions.values()) s.tw.apply(); world.history.splice(0, world.history.length - 1); note("", "reset"); return view(); },
  view: (a) => view(a.full, a.info),
  /** The clock on by `frames`. */
  step(a) { toNow(); if (run && !run.done) stepFlow(a.frames); else if (a.frames > 0) world.run(a.frames); trim(); return view(false, a.info); },
  /** An action now, the clock left where it is (the live clock plays it). */
  schedule(a) { toNow(); const s = need(a.id); const r = s.schedule(a.script); note(a.id, a.script); return r; },
  /** A control now; refused when a link drives it. */
  operate(a) {
    toNow(); const s = need(a.id);
    if (world.driven(s).has(a.control)) throw new InputError(`${a.control} is driven by a port link (disconnect it first)`);
    const line = a.verb === "press" ? `+0 press ${a.control}` : `+0 set ${a.control} ${a.value}${a.over ? ` over ${a.over}` : ""}`;
    note(a.id, line.slice(3)); return s.schedule(line);
  },
  /** One of the object's MCP tools, run to its end. */
  tool(a) { toNow(); const r = need(a.id).call(a.name, a.arguments || {}); note(a.id, `${a.name} ${JSON.stringify(a.arguments || {})}`); return r; },
  resource: (a) => ({ text: need(/^twin:\/\/([^/]+)/.exec(a.uri)?.[1]).resource(a.uri) }),
  ports: (a) => world.portsInfo(a.id || null),
  links: () => world.links.map((l) => ({ ...world.describeLink(l), receiver: world.inView(l.dst, l.dport) })),
  connect(a) { toNow(); const r = world.connect(a.from, a.to); note(a.to.split(".")[0], `${a.from} → ${a.to}`); return r; },
  disconnect(a) { toNow(); note(a.to.split(".")[0], `unplugged ${a.to}`); return world.disconnect(a.to); },
  /** The links the open objects allow now: [{from, to}]. */
  matches() {
    const out = [], all = [...world.sessions.values()], taken = new Set(world.links.map((l) => `${l.dst.id}.${l.dport.name}`));
    for (const s of all) for (const sp of Object.values(s.ports)) if (sp.direction === "out") for (const d of all) if (d !== s) for (const dp of Object.values(d.ports)) {
      if (dp.direction === "in" && dp.kind === sp.kind && !taken.has(`${d.id}.${dp.name}`) && mates(sp, dp, null)[0]) out.push({ from: `${s.id}.${sp.name}`, to: `${d.id}.${dp.name}` });
    }
    return out;
  },
  /** Show the moment `t` of the recording; the live state waits. */
  show(a) {
    if (!world.sessions.size || !world.history.length) return view();
    const z = zero(), i = Math.max(z, Math.min(world.history.length - 1, z + Math.round((a.t || 0) * world.fps))), R = world.timeline(i);
    past = i;
    const v = world.showFrame(R, 0, () => view(a.full, a.info));
    if (a.info) for (const id of world.sessions.keys()) v.objects[id].controls = world.history[i].tw[id].C;
    return v;
  },
  now() { toNow(); return view(); },
  /** The moment `t` of an animation: every control's keys, {id: {control: [[t, v], ...]}}, from a fresh start. The same
   * keys give the same film; going back shows what was computed, going on computes what is missing. */
  seek(a) {
    if (a.tracks) {
      toNow(); run = null; sent.clear();
      world.reset();
      for (const [id, T] of Object.entries(a.tracks)) {
        const s = need(id), drv = world.driven(s);
        for (const [c, k] of Object.entries(T)) if (s.ctl[c] && !drv.has(c)) { const [lo, hi] = [Math.min(...s.ctl[c].range), Math.max(...s.ctl[c].range)]; s.keys[c] = k.map(([t, v]) => [t, Math.min(hi, Math.max(lo, v))]); }
      }
      world.reset(true);
    }
    const want = Math.max(0, Math.round((a.t || 0) * world.fps));
    if (want >= world.frame) { toNow(); world.run(want - world.frame); trim(); return view(a.full, a.info); }
    return METHODS.show(a);
  },
  /** What was done to every control since t = 0, as keys: {id: {control: {step, keys: [[t, v], ...]}}}. */
  tracks() {
    const z = zero(), R = world.timeline(z), out = {};
    for (const s of world.sessions.values()) {
      const drv = world.driven(s), o = {};
      for (const c of s.tw.B.controls) {
        const v = R[s.id].C[c.id], T = R[s.id].T, step = c.kind === "button" || c.kind === "toggle", k = [[T[0], v[0]]];
        if (drv.has(c.id) || v.every((x) => x === v[0]) && Math.abs(v[0] - c.default) < 1e-9) continue;
        for (let i = 1; i < v.length; i++) {
          if (step) { if (v[i] !== v[i - 1]) k.push([T[i], v[i]]); }
          else if (i === v.length - 1 ? v[i] !== k.at(-1)[1] : Math.abs((v[i + 1] - v[i]) - (v[i] - v[i - 1])) > 1e-7) k.push([T[i], v[i]]);   // where its speed changes
        }
        o[c.id] = { step, keys: k };
      }
      if (Object.keys(o).length) out[s.id] = o;
    }
    return { tracks: out, seconds: world.t };
  },
  /** The recording as the changes from frame to frame, `count` frames from `from`: what Blender turns into keyframes. */
  record(a) {
    const z = zero(), n = world.history.length - z, from = a.from || 0, R = world.timeline(z), out = [];
    for (let i = from; i < Math.min(n, from + (a.count || 100)); i++) {
      const o = world.showFrame(R, i, () => view(i === 0)).objects;
      if (a.states) for (const s of world.sessions.values()) o[s.id].states = world.history[z + i].tw[s.id].X;
      out.push(o);
    }
    past = z + n - 1; toNow(); sent.clear();
    return { frames: out, total: n };
  },
  /** Where the objects burned, smoked or steamed since t = 0, and how strongly at every frame (0..1). Lengths in metres;
   * the place and direction in the frame of the part `node`. */
  plumes() {
    const z = zero(), n = world.history.length - z, R = world.timeline(z), out = [];
    for (const s of world.sessions.values()) for (const x of plumesOf(s)) {
      const node = [...s.tw.byPath].find(([, o]) => o === x.node)?.[0], v = (q) => q.toArray().map((c) => +c.toFixed(6));
      if (node) out.push({ x, id: s.id, name: x.name, kind: x.kind, node, pos: v(x.local.pos), dir: v(x.local.dir), up: !!x.local.up || x.kind !== "steam" || x.local.flat !== 1, r: x.r, flat: x.flat, W: x.W, foot: x.foot,
        shapes: [...s.tw.byPath].filter(([, o]) => x.shapes.includes(o)).map(([p]) => p), power: [] });
    }
    for (let i = 0; i < n && out.length; i++) world.showFrame(R, i, () => { for (const p of out) p.power.push(+powerOf(p.x).toFixed(3)); });
    past = z + n - 1; toNow(); sent.clear();
    for (const p of out) delete p.x;
    return { plumes: out.filter((p) => p.power.some((v) => v > 0.01)), total: n };
  },
  log: (a) => log.filter((x) => x.n > (a.since || 0)),

  flow_list(a) {
    const out = [], dir = path.join(HERE, "flows");
    try { for (const f of JSON.parse(fs.readFileSync(path.join(dir, "index.json"), "utf8")).flows) out.push({ path: path.join(dir, f.file), name: f.title || f.file, description: f.description || "", twins: f.twins || [], where: "examples" }); } catch { /* none shipped */ }
    if (a.folder && fs.existsSync(a.folder)) for (const f of fs.readdirSync(a.folder).sort()) if (f.endsWith(".arch")) out.push({ path: path.join(a.folder, f), name: f, description: "", twins: [], where: "folder" });
    return out;
  },
  flow_read: (a) => { const text = fs.readFileSync(a.path, "utf8"); return { text, ...flowDoc(text) }; },
  probe: async (a) => { const p = await probe(a.id); return { id: a.id, title: titleOf(a.id), controls: p.B.controls.map((c) => ({ id: c.id, label: c.label, kind: c.kind, range: c.range })), ports: portList(p.ports) }; },
  /** The .arch text of the graph: the lines of `text` it does not change stay as they were. */
  flow_write(a) {
    const d = a.text ? new ArchDoc(a.text) : ArchDoc.empty(), ids = new Map();
    const keep = new Set(a.nodes.map((n) => n.id).filter((id) => d.nodes.has(id)));
    for (const id of [...d.nodes.keys()]) if (!keep.has(id) && !d.info(id).isGroup) d.deleteNode(id);
    for (const n of a.nodes) {
      let id = keep.has(n.id) ? n.id : null;
      if (!id) id = d.addNode({ plugin: n.plugin || TWIN, name: n.name, pos: n.pos, inputs: 1 });
      ids.set(n.id, id);
      const i = d.info(id);
      if (i.name !== n.name) d.rename(id, n.name);
      if (Math.abs(i.pos[0] - n.pos[0]) > 0.5 || Math.abs(i.pos[1] - n.pos[1]) > 0.5) d.setPos(id, ...n.pos);
      if (!n.pkg) continue;
      const set = (k, v) => { if (String(P(i, k)) !== String(v) && !(v === "" && P(i, k, null) === null)) d.setParam(id, k, v); };
      if (packageOf(String(P(i, "twin"))) !== n.pkg) set("twin", path.join(cfg.packages, n.pkg, `${n.pkg}.usda`));
      for (const k of ["script", "output", "finish"]) set(k, n[k]);
      if (n.duration !== +P(i, "duration", 6)) d.setParam(id, "duration", n.duration);
    }
    const want = a.edges.map((e) => ({ from: ids.get(e.from), to: ids.get(e.to), input: e.input || 0 })), same = (x, y) => x.from === y.from && x.to === y.to && x.input === y.input;
    for (const e of [...d.edges]) if (!want.some((w) => same(w, e))) d.disconnect(e.to, e.input);
    for (const w of want) if (!d.edges.some((e) => same(w, e))) d.connect(w.from, w.to, w.input);
    const text = d.text();
    if (a.path) fs.writeFileSync(a.path, text);
    return { text, ids: Object.fromEntries(ids) };
  },
  /** Every node's package, script and links, without running: [{node, error}]. */
  async flow_check(a) {
    const bad = [], N = flowNodes(a.nodes), byOut = new Map(N.map((n) => [n.out, n])), seen = new Set();
    for (const n of N) {
      const say = (error) => bad.push({ node: n.id, error });
      if (!n.pkg) { say("no object chosen"); continue; }
      if (seen.has(n.pkg)) say(`${n.pkg} is already in this flow: an object can appear once`);
      seen.add(n.pkg);
      let p; try { p = await probe(n.pkg); } catch (e) { say(e.message); continue; }
      try { const r = parseActions(p.B, n.script); if (r.end > n.dur + 1e-6) say(`its script ends at ${r.end.toFixed(2)} s, after its ${n.dur} s`); } catch (e) { say(e.message); }
      for (const l of portLines(n.script)) {
        const s = byOut.get(l.out), ip = p.ports[l.to];
        if (!s) { say(`${l.to}: no node writes ${l.out}`); continue; }
        let op; try { op = (await probe(s.pkg)).ports[l.from]; } catch { continue; }
        if (!op || op.direction !== "out") say(`${s.pkg} has no output port ${l.from}`);
        else if (!ip || ip.direction !== "in") say(`${n.pkg} has no input port ${l.to}`);
        else if (op.kind !== ip.kind) say(`${l.from} is ${op.kind}, ${l.to} is ${ip.kind}`);
        else if (!op.passthrough) { const [ok, why] = mates(op, ip, null); if (!ok) say(`${l.from} cannot feed ${l.to}: ${why.join("; ")} (${utilityHint(op, ip)})`); }
      }
    }
    return bad;
  },
  /** An emptied world with the flow's objects, finishes and links, at t = 0; `step` then plays it. */
  async flow_start(a) {
    const N = flowNodes(a.nodes);
    if (!N.length) throw new InputError("this flow has no kami objects to run");
    const bad = await METHODS.flow_check(a);
    if (bad.length) throw new InputError(bad.map((b) => `${N.find((n) => n.id === b.node)?.name || b.node}: ${b.error}`).join("\n"));
    const p = flowPlan(N), keep = new Set(N.map((n) => n.pkg));
    toNow(); run = null;
    for (const id of [...world.sessions.keys()]) if (!keep.has(id)) METHODS.close({ id });
    for (const l of [...world.links]) world.disconnect(`${l.dst.id}.${l.dport.name}`);
    for (const n of N) await METHODS.open({ id: n.pkg });
    world.reset(); sent.clear();
    for (const [pkg, name] of Object.entries(p.variants)) need(pkg).tw.setVariant(name);
    for (const l of p.links) { const [f, t] = l.split("->").map((x) => x.trim()); world.connect(f, t); }
    run = { ...p, i: 0, act: "", done: false }; note("", "flow started");
    return { objects: N.map((n) => n.pkg), links: p.links, stands: p.stands, actions: p.acts.length, seconds: p.end };
  },
  flow_stop() { run = null; return {}; },
  async mcp(a) { return a.on ? { url: await startMcp(+a.port || 8793, METHODS, () => [...world.sessions.keys()]) } : stopMcp(); },
};
function stepFlow(frames) {
  const fr = (t) => Math.round(t * world.fps), end = fr(run.end), to = Math.min(end, world.frame + frames);
  for (;;) {
    let any = false;
    for (; run.i < run.acts.length && fr(run.acts[run.i][0]) <= world.frame; run.i++) {
      const [, pkg, act] = run.acts[run.i];
      need(pkg).schedule(`+0 ${act}`); run.act = `${pkg}: ${act}`; note(pkg, act); any = true;
    }
    if (any && world.frame === 0) world.reset(true);
    const next = run.i < run.acts.length ? fr(run.acts[run.i][0]) : end;
    if (world.frame >= to) break;
    world.run(Math.min(next, to) - world.frame);
  }
  if (world.frame >= end) { run.done = true; note("", "flow finished"); }
}

// one request after another, in order: a slow one (opening a package) holds the rest
let queue = Promise.resolve();
const reply = (o) => process.stdout.write(JSON.stringify(o, (k, v) => (typeof v === "number" && !Number.isFinite(v) ? String(v) : v)) + "\n");
export const serial_ = (f) => (queue = queue.then(f, f));
readline.createInterface({ input: process.stdin }).on("line", (l) => {
  if (!l.trim()) return;
  const q = JSON.parse(l);
  serial_(async () => {
    try { const f = Object.hasOwn(METHODS, q.method) ? METHODS[q.method] : null; if (!f) throw new InputError(`unknown method ${q.method}`); reply({ id: q.id, result: (await f(q.args || {})) ?? null }); }
    catch (e) { if (!(e instanceof InputError)) console.error(e.stack || e); reply({ id: q.id, error: String(e.message || e) }); }
  });
}).on("close", () => process.exit(0));

