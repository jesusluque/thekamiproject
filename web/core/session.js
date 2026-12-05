// One object's MCP session inside a World: its manifest (twin:mcp:manifest, else derived per fab/SCHEMA.md), its tools,
// its controls' keys on the world clock, and its documentation (twin:doc:*).
import { readout } from "./readout.js";
import { InputError, parseActions, PRESS } from "./script.js";
import * as RT from "/flexo/twin_runtime.mjs";

function sanitize(id) { return id.replace(/[^A-Za-z0-9_]/g, "_"); }
function deriveManifest(tw) {
  const B = tw.B, tools = [];
  const r7 = (x) => +(+x).toPrecision(7);
  for (const c of B.controls) {
    const meta = { "twin/control": c.id, "twin/kind": c.kind, "twin/range": c.range.map(r7), "twin/default": c.default };
    const lab = c.label ? ` (${c.label})` : "";
    const settle = { type: "number", minimum: 0, maximum: 60, default: 0.5 };
    if (c.kind === "button") tools.push({ name: `press_${sanitize(c.id)}`, description: `Press${lab}: ${c.desc}`, _meta: { ...meta, "twin/verb": "press", "twin/action": `press ${c.id} <hold_seconds>` },
      inputSchema: { type: "object", properties: { hold_seconds: { type: "number", minimum: 0.01, maximum: 600, default: 0.15 }, settle } } });
    else if (c.kind === "toggle") tools.push({ name: `toggle_${sanitize(c.id)}`, description: `Switch${lab}: ${c.desc}`, _meta: { ...meta, "twin/verb": "toggle", "twin/action": `set ${c.id} <hi|lo> / toggle ${c.id}` },
      inputSchema: { type: "object", properties: { on: { type: "boolean" }, settle } } });
    else tools.push({ name: `set_${sanitize(c.id)}`, description: `Set${lab} ${r7(c.range[0])}..${r7(c.range[1])}: ${c.desc}`, _meta: { ...meta, "twin/verb": "set", "twin/action": `set ${c.id} <value> [over <over>]` },
      inputSchema: { type: "object", required: ["value"], properties: { value: { type: "number", minimum: Math.min(...c.range), maximum: Math.max(...c.range) }, over: { type: "number", minimum: 0 }, settle } } });
  }
  return { server: `twin-${tw.id}`, version: "1.0", api: 1, object: tw.id, derived: true, fps: B.fps, substeps: B.substeps, tools };
}

export class Session {
  constructor(world, tw) {
    this.world = world; this.tw = tw; this.id = tw.id;
    const L = tw.L, fn = tw.B.root + "/Function";
    this.doc = {};
    for (const [name] of L.attrs.get(fn) || []) if (name.startsWith("twin:doc:")) this.doc[name.slice(9)] = L.str(fn, name);
    tw.doc = this.doc;
    try { this.examples = JSON.parse(L.str(fn, "twin:examples", "[]")); } catch { this.examples = []; }
    let m = null;
    const txt = L.str(fn, "twin:mcp:manifest", "");
    if (txt) { try { m = JSON.parse(txt); m.derived = false; } catch (e) { console.warn("twin:mcp:manifest is not JSON:", e.message); } }
    this.manifest = m || deriveManifest(tw);
    this.tools = Object.fromEntries(this.manifest.tools.map((t) => [t.name, t]));
    this.ctl = Object.fromEntries(tw.B.controls.map((c) => [c.id, c]));
    this.sid = Object.fromEntries(tw.B.states.map((s) => [s.id, s]));
    this.ports = { ...(tw.B.ports || {}) };
    this.channel = {};          // "<in port>.<field>" -> value (the port channel step() reads)
    this.keys = {};             // control -> [[t, v]] (session time)
    this.hold = {};
    this.screen = null;         // rf_video picture state
  }

  ctlAt(c, t) {
    const k = this.keys[c.id];
    return k && k.length && t >= k[0][0] ? RT.controlAt(c, k, t) : this.hold[c.id];
  }
  controls(t) {
    const cv = {};
    for (const c of this.tw.B.controls) cv[c.id] = this.ctlAt(c, t);
    return Object.assign(cv, this.channel);
  }
  states() { return Object.fromEntries(this.tw.B.states.map((s) => [s.id, Number(this.tw.S[s.id])])); }

  readoutBoth() {
    return { en: readout(this.tw.B, this.tw.S, "en").lines, es: readout(this.tw.B, this.tw.S, "es").lines };
  }

  /** A script from now: parsed with the controls' current positions, keys shifted to the session time. */
  apply(script, settle, duration, what) {
    const t0 = this.world.t;
    const cur = Object.fromEntries(this.tw.B.controls.map((c) => [c.id, this.ctlAt(c, t0)]));
    const { keys, end, log } = parseActions(this.tw.B, script, cur);
    for (const [k, v] of Object.entries(keys)) {
      const old = (this.keys[k] || []).filter(([t]) => t <= t0).slice(-1);
      this.keys[k] = [...old, ...v.map(([t, x]) => [t0 + t, x])];
    }
    const secs = duration != null ? +duration : end + settle;
    return this.world.operating(this, what, () => this.world.run(Math.ceil(secs * this.world.fps - 1e-9)), { script, actions: log });
  }

  operate(cid, verb, args, settle) {
    const c = this.ctl[cid];
    if (this.world.driven(this).has(cid)) throw new InputError(`${cid} is driven by a port link (twin_disconnect first)`);
    let line;
    if (verb === "press") line = `press ${cid} ${args.hold_seconds ?? PRESS}`;
    else if (verb === "toggle") line = args.on === undefined ? `toggle ${cid}` : `set ${cid} ${args.on ? Math.max(...c.range) : Math.min(...c.range)}`;
    else if (verb === "release") line = `release ${cid}`;
    else line = `set ${cid} ${args.value}${args.over != null ? ` over ${args.over}` : ""}`;
    return this.apply(line, settle, null, `${verb} ${cid}`);
  }

  getState(names = null, effects = true) {
    const out = { object: this.id, t: +this.world.t.toFixed(9), runtime: "js (three.js / kami)", states: {}, controls: {}, readout: this.readoutBoth() };
    for (const s of this.tw.B.states) if (!names || names.includes(s.id)) out.states[s.id] = { value: Number(this.tw.S[s.id]), unit: s.unit, desc: s.desc };
    for (const c of this.tw.B.controls) out.controls[c.id] = this.ctlAt(c, this.world.t);
    if (effects) {
      out.effects = this.tw.B.effects.map((e) => ({ effect: e.name, kind: e.kind, target: e.target, state: e.state, value: Number(this.tw.ev[e.name] ?? 0) }));
      out.effects_active = out.effects.filter((e) => Math.abs(e.value) > 1e-9).length;
    }
    out.physics = this.physicsInfo(true);
    const pv = this.world.portViews(this);
    if (Object.keys(pv).length) out.ports = pv;
    return out;
  }

  describe(lang = "en") {
    const pick = (k) => (lang === "both" ? { en: this.doc[`${k}:en`], es: this.doc[`${k}:es`] } : this.doc[`${k}:${lang}`] || this.doc[`${k}:en`] || "");
    return { object: this.id, name: this.tw.B.name, summary: pick("summary"), howto: this.doc.howto || "", states: this.doc.states || "",
      laws: this.doc.laws || "", limits: this.doc.limits || "", prelude: this.doc.prelude || "", ports: Object.values(this.ports),
      physics: this.tw.physicsMode, ...(this.tw.physicsNote ? { physics_note: this.tw.physicsNote } : {}) };
  }

  /** {mode, note?, engine, dt, joints, contacts} as flexo's twin_mcp results carry it. */
  physicsInfo(full = true) {
    const tw = this.tw;
    return { mode: tw.physicsMode || "kinematic", ...(tw.physicsNote ? { note: tw.physicsNote } : {}), ...(tw.phys && full ? tw.phys.summary() : {}) };
  }

  listControls() {
    return { object: this.id, controls: this.tw.B.controls.map((c) => {
      const tool = this.manifest.tools.find((t) => t._meta?.["twin/control"] === c.id);
      return { id: c.id, kind: c.kind, label: c.label, range: c.range, default: c.default, value: this.ctlAt(c, this.world.t), desc: c.desc,
        tool: tool?.name, inputSchema: tool?.inputSchema, driven_by_port: this.world.driven(this).has(c.id) || undefined };
    }) };
  }

  call(name, args = {}) {
    const t = this.tools[name];
    const settle = +(args.settle ?? 0.5);
    if (t && t._meta?.["twin/control"]) return this.operate(t._meta["twin/control"], t._meta["twin/verb"], args, settle);
    switch (name) {
      case "advance": return this.world.operating(this, "advance", () => this.world.run(Math.round(+args.seconds * this.world.fps)), {});
      case "run_script": return this.apply(String(args.script), +(args.settle ?? 1), args.duration, "run_script");
      case "type_keys": return this.apply(`type ${args.keys}`, settle, null, "type_keys");
      case "get_state": return this.getState(args.names || null, args.effects !== false);
      case "reset": return this.world.operating(this, "reset", () => this.world.reset(), {});
      case "describe": return this.describe(args.lang || "en");
      case "list_controls": return this.listControls();
      default: throw new InputError(`unknown tool '${name}' for ${this.id}`);
    }
  }

  resource(uri) {
    const m = /^twin:\/\/([^/]+)\/(.+)$/.exec(uri);
    if (!m || m[1] !== this.id) throw new InputError(`unknown resource ${uri}`);
    const p = m[2];
    if (p.startsWith("doc/")) {
      const k = p.slice(4);
      return k === "summary" ? `${this.doc["summary:en"] || ""}\n\n${this.doc["summary:es"] || ""}`.trim() : this.doc[k] || "";
    }
    if (p === "examples") return JSON.stringify(this.examples, null, 1);
    if (p === "manifest") return JSON.stringify(this.manifest, null, 1);
    if (p === "usd") return `package/${this.id}/${this.id}.usda`;
    throw new InputError(`unknown resource ${uri}`);
  }
}
