// kami: flexo twins as MCP objects in ONE three.js world, following fab/SCHEMA.md
//   «MCP per object» (twin:mcp:manifest, manifest 1.0) and «Ports and connections» (twin:port:<name>, port_api 1).
//
// World: the twins loaded in the page share one clock (a room: an action on one lets time run for all). Every substep,
// before stepping, each link copies its source's out-port fields (the STATES after the previous substep) into the
// receiver's port channel, which step() gets as controls["<in port>.<field>"]; then every twin steps (one-substep
// latency, order-free). Compat `drive` links set a receiver control once per frame. Arrays (the frame description)
// are read from the source's states when a view is asked for; an rf_video receiver that is receiving gets the
// source's character cells painted on its screen material (the material of its emissive_texture effect).
import * as THREE from "three";
import { readout, planarUV } from "/twin.js";

// ------------------------------------------------------------------ twin_runtime.py's input script, in JS
const ALIASES = { "-": "−-", "*": "×*xX", "/": "÷/", ".": "•·.", x: "×", X: "×" };
const STEP_KINDS = ["button", "toggle"];
const PRESS = 0.15;

export class InputError extends Error {}   // JSON-RPC -32602 in the MCP server

export function findControl(B, word) {
  const cs = B.controls;
  for (const c of cs) if (c.id === word) return c;
  const tests = [(c, w) => c.label === w, (c, w) => c.label.toLowerCase() === w.toLowerCase(),
    (c, w) => c.id.toLowerCase() === w.toLowerCase(),
    (c, w) => ["k" + w.toLowerCase(), "k_" + w.toLowerCase(), "btn_" + w.toLowerCase(), "key_" + w.toLowerCase()].includes(c.id.toLowerCase())];
  for (const test of tests) {
    for (const w of [word, ...(word.length === 1 ? [...(ALIASES[word] || "")] : [])]) {
      for (const c of cs) if (test(c, w)) return c;
    }
  }
  throw new InputError(`no control ${JSON.stringify(word)} in this twin (controls: ${cs.map((c) => c.id).join(", ")})`);
}

/** Script -> {keys: {id: [[t, v]]}, end, log}; `cur` = the controls' current positions. */
export function parseActions(B, text = "", cur0 = null) {
  if (/__|[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text)) throw new InputError("script refused (contains __ or control characters)");
  const keys = {}, log = [];
  const cur = cur0 ? { ...cur0 } : Object.fromEntries(B.controls.map((c) => [c.id, c.default]));
  const st = { cursor: 0, end: 0 };
  const chk = (c, v) => {
    const lo = Math.min(...c.range), hi = Math.max(...c.range);
    if (!(v >= lo - 1e-9 && v <= hi + 1e-9)) throw new InputError(`${c.id}: ${v} is outside its range [${lo}, ${hi}]`);
  };
  const key = (c, t, v) => { chk(c, +v); (keys[c.id] ||= []).push([+t, +v]); cur[c.id] = +v; st.end = Math.max(st.end, +t); };
  const setv = (c, t, v, over = null) => {
    if (STEP_KINDS.includes(c.kind)) { key(c, t, v); return t; }
    const d = over === null ? 0.1 : Math.max(+over, 1e-3);
    key(c, t, cur[c.id]); key(c, t + d, v); return t + d;
  };
  const press = (c, t, d) => {
    const [lo, hi] = c.range; const back = c.kind !== "toggle" ? c.default : lo;
    if (STEP_KINDS.includes(c.kind)) { key(c, t, hi); key(c, t + d, back); return t + d; }
    const t1 = setv(c, t, hi, 0.05); key(c, Math.max(t + d, t1), hi); return setv(c, Math.max(t + d, t1), back, 0.05);
  };
  const act = (t, verb, args) => {
    verb = verb.toLowerCase(); let end;
    if (["press", "hold", "tap"].includes(verb)) {
      const c = findControl(B, args[0]); const d = args.length > 1 ? +args[1] : PRESS;
      end = press(c, t, d); log.push({ t, action: "press", control: c.id, duration: d });
    } else if (verb === "set") {
      const c = findControl(B, args[0]);
      const over = args.length > 3 && args[2].toLowerCase() === "over" ? +args[3] : null;
      end = setv(c, t, +args[1], over); log.push({ t, action: "set", control: c.id, value: +args[1] });
    } else if (verb === "key") {
      const c = findControl(B, args[0]); key(c, t, +args[1]); end = t; log.push({ t, action: "key", control: c.id, value: +args[1] });
    } else if (verb === "release") {
      const c = findControl(B, args[0]); end = setv(c, t, c.default); log.push({ t, action: "release", control: c.id });
    } else if (verb === "toggle") {
      const c = findControl(B, args[0]); const [lo, hi] = c.range;
      const v = cur[c.id] > (lo + hi) / 2 ? lo : hi; end = setv(c, t, v); log.push({ t, action: "toggle", control: c.id, value: v });
    } else if (verb === "type") {
      let gap = PRESS, word = args.join(" ");
      if (args.length > 1 && Number.isFinite(+args[args.length - 1])) { gap = +args[args.length - 1]; word = args.slice(0, -1).join(" "); }
      end = t;
      for (const ch of word.replace(/^["']|["']$/g, "")) {
        if (/\s/.test(ch)) continue;
        const c = findControl(B, ch); end = press(c, end, PRESS) + gap;
        log.push({ t: +(end - gap - PRESS).toFixed(6), action: "press", control: c.id, duration: PRESS });
      }
    } else if (verb === "wait") {
      end = t + (args.length ? +args[0] : 0);
    } else {
      throw new InputError(`unknown action ${JSON.stringify(verb)} (press, hold, set, toggle, release, type, wait, key)`);
    }
    st.cursor = end; st.end = Math.max(st.end, end);
  };
  for (const raw of text.replace(/;/g, "\n").split("\n")) {
    const line = raw.trim().startsWith("type") || raw.includes(" type ") ? raw.trim() : raw.split("#")[0].trim();
    if (!line) continue;
    let w = line.split(/\s+/);
    let t = st.cursor + (log.length ? PRESS : 0);
    if (w[0].startsWith("+") && Number.isFinite(+w[0].slice(1))) { t = st.cursor + +w[0].slice(1); w = w.slice(1); }
    else if (Number.isFinite(+w[0])) { t = +w[0]; w = w.slice(1); }
    if (!w.length) throw new InputError(`no action in line ${JSON.stringify(raw)}`);
    act(t, w[0], w.slice(1));
  }
  for (const k in keys) keys[k].sort((a, b) => a[0] - b[0]);
  return { keys, end: st.end, log, cur };
}

// ------------------------------------------------------------------ port expressions (SCHEMA: numbers, names,
// + - * / ** %, comparisons, and or not, a if c else b, min max abs sqrt log10 clamp lerp; nothing else)
const FUNCS = { min: Math.min, max: Math.max, abs: Math.abs, sqrt: (x) => Math.sqrt(Math.max(x, 0)),
  log10: (x) => Math.log10(Math.max(x, 1e-300)), clamp: (x, a, b) => Math.min(Math.max(x, a), b), lerp: (a, b, u) => a + (b - a) * u };
export function compileExpr(src) {
  const toks = [];
  const re = /\s*(?:(\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+)|([A-Za-z_][A-Za-z0-9_.]*)|(\*\*|<=|>=|==|!=|[-+*/%<>(),]))/y;
  let at = 0;
  while (at < src.length) {
    re.lastIndex = at; const m = re.exec(src);
    if (!m) { if (/^\s*$/.test(src.slice(at))) break; throw new InputError(`expression ${JSON.stringify(src)}: cannot read at ${at}`); }
    at = re.lastIndex;
    if (m[1] !== undefined) toks.push(["n", +m[1]]); else if (m[2] !== undefined) toks.push(["i", m[2]]); else toks.push(["p", m[3]]);
  }
  let k = 0;
  const peek = (v) => toks[k] && toks[k][1] === v, eat = (v) => { if (!peek(v)) throw new InputError(`expression ${JSON.stringify(src)}: expected ${v}`); k++; };
  const ifexp = () => { const a = or(); if (peek("if")) { k++; const c = or(); eat("else"); const b = ifexp(); return (e) => (c(e) ? a(e) : b(e)); } return a; };
  const or = () => { let a = and(); while (peek("or")) { k++; const l = a, r = and(); a = (e) => (l(e) || r(e) ? 1 : 0); } return a; };
  const and = () => { let a = not(); while (peek("and")) { k++; const l = a, r = not(); a = (e) => (l(e) && r(e) ? 1 : 0); } return a; };
  const not = () => { if (peek("not")) { k++; const a = not(); return (e) => (a(e) ? 0 : 1); } return cmp(); };
  const OPS = { "<": (a, b) => a < b, "<=": (a, b) => a <= b, ">": (a, b) => a > b, ">=": (a, b) => a >= b, "==": (a, b) => a === b, "!=": (a, b) => a !== b };
  const cmp = () => {
    const first = add(); const parts = [];
    while (toks[k] && OPS[toks[k][1]]) { const op = toks[k++][1]; parts.push([OPS[op], add()]); }
    if (!parts.length) return first;
    return (e) => { let l = first(e); for (const [f, r] of parts) { const rv = r(e); if (!f(l, rv)) return 0; l = rv; } return 1; };
  };
  const add = () => { let a = mul(); while (peek("+") || peek("-")) { const op = toks[k++][1], l = a, r = mul(); a = op === "+" ? (e) => l(e) + r(e) : (e) => l(e) - r(e); } return a; };
  const mul = () => { let a = unary(); while (peek("*") || peek("/") || peek("%")) { const op = toks[k++][1], l = a, r = unary();
    a = op === "*" ? (e) => l(e) * r(e) : op === "/" ? (e) => { const d = r(e); return d === 0 ? 0 : l(e) / d; } : (e) => { const d = r(e); return d === 0 ? 0 : ((l(e) % d) + d) % d; }; } return a; };
  const unary = () => { if (peek("-")) { k++; const a = unary(); return (e) => -a(e); } if (peek("+")) { k++; return unary(); } return pow(); };
  const pow = () => { const a = atom(); if (peek("**")) { k++; const b = unary(); return (e) => Math.pow(a(e), b(e)); } return a; };
  const atom = () => {
    const t = toks[k++];
    if (!t) throw new InputError(`expression ${JSON.stringify(src)}: unexpected end`);
    if (t[0] === "n") return () => t[1];
    if (t[1] === "(") { const a = ifexp(); eat(")"); return a; }
    if (t[0] === "i") {
      if (t[1].includes("__")) throw new InputError(`expression ${JSON.stringify(src)}: name ${t[1]} not allowed`);
      if (t[1] === "True" || t[1] === "true") return () => 1;
      if (t[1] === "False" || t[1] === "false") return () => 0;
      if (peek("(")) {
        const f = FUNCS[t[1]]; if (!f) throw new InputError(`expression ${JSON.stringify(src)}: only ${Object.keys(FUNCS).join(", ")} may be called`);
        k++; const args = []; if (!peek(")")) { args.push(ifexp()); while (peek(",")) { k++; args.push(ifexp()); } } eat(")");
        return (e) => f(...args.map((a) => a(e)));
      }
      const name = t[1];
      return (e) => { if (!(name in e)) throw new Error(`expression ${JSON.stringify(src)}: name ${name} is not defined`); return +e[name]; };
    }
    throw new InputError(`expression ${JSON.stringify(src)}: unexpected ${t[1]}`);
  };
  const f = ifexp();
  if (k !== toks.length) throw new InputError(`expression ${JSON.stringify(src)}: unexpected ${toks[k][1]}`);
  return f;
}

// ------------------------------------------------------------------ the encodings of an out-port's arrays
const ZX = ["#000000", "#0000d7", "#d70000", "#d700d7", "#00d700", "#00d7d7", "#d7d700", "#d7d7d7"];
function zxText(cells) {
  const rows = {};
  for (const [[r, c], v0] of cells) {
    const v = Math.round(v0) % 256;
    const ch = v === 127 ? "©" : v >= 32 && v < 127 ? String.fromCharCode(v) : " ";
    (rows[r] ||= {})[c] = ch;
  }
  const lines = [];
  for (const r of Object.keys(rows).map(Number).sort((a, b) => a - b)) {
    const cols = rows[r], n = Math.max(...Object.keys(cols).map(Number)) + 1;
    const line = Array.from({ length: n }, (_, c) => cols[c] ?? " ").join("").trimEnd();
    if (line) lines.push({ row: r, text: line });
  }
  return lines;
}
const ENCODINGS = { zx_spectrum_char: zxText, ascii: zxText };

/** A layer set draws an out-port's frame description on a canvas (the receiver's screen). */
const LAYER_SETS = {
  zx_spectrum_text(cv, pl, cells) {
    const g = cv.getContext("2d"), W = cv.width, H = cv.height;
    const bx = W * 32 / 320, by = H * 24 / 240, cw = (W - 2 * bx) / 32, ch = (H - 2 * by) / 24;
    g.fillStyle = ZX[Math.round(pl.fields.border ?? 7) & 7]; g.fillRect(0, 0, W, H);
    g.fillStyle = ZX[7]; g.fillRect(bx, by, W - 2 * bx, H - 2 * by);
    g.font = `900 ${Math.round(Math.min(ch * 1.1, cw / 0.62))}px "Menlo", "Courier New", monospace`; g.textBaseline = "middle"; g.textAlign = "center";
    const flash = (pl.fields.flash ?? 0) > 0.5;
    for (const [[r, c], v0] of cells) {
      if (r >= 24 || c >= 32) continue;
      const v = Math.round(v0), code = v % 256;
      const inv = (v >= 256) !== flash && v >= 256;
      if (code <= 32 && !inv) continue;
      const x = bx + c * cw, y = by + r * ch;
      if (inv) { g.fillStyle = ZX[0]; g.fillRect(x, y, cw, ch); }
      g.fillStyle = inv ? ZX[7] : ZX[0];
      const s = code === 127 ? "©" : code >= 32 && code < 127 ? String.fromCharCode(code) : "";
      if (s) g.fillText(s, x + cw / 2, y + ch / 2 + 1);
    }
  },
};

// ------------------------------------------------------------------ manifest (from the USD, else derived per SCHEMA)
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

// ------------------------------------------------------------------ one object's live session (inside a World)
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
    return k && k.length && t >= k[0][0] ? this.tw.RT.controlAt(c, k, t) : this.hold[c.id];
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
    const pv = this.world.portViews(this);
    if (Object.keys(pv).length) out.ports = pv;
    return out;
  }

  describe(lang = "en") {
    const pick = (k) => (lang === "both" ? { en: this.doc[`${k}:en`], es: this.doc[`${k}:es`] } : this.doc[`${k}:${lang}`] || this.doc[`${k}:en`] || "");
    return { object: this.id, name: this.tw.B.name, summary: pick("summary"), howto: this.doc.howto || "", states: this.doc.states || "",
      laws: this.doc.laws || "", limits: this.doc.limits || "", prelude: this.doc.prelude || "", ports: Object.values(this.ports) };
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

// ------------------------------------------------------------------ the world: twins, links, one clock
export class World {
  constructor() { this.sessions = new Map(); this.links = []; this.t = 0; this.frame = 0; this.fps = 30; this.substeps = 20; this.history = []; }

  add(tw) {
    if (this.sessions.size && (tw.B.fps !== this.fps || tw.B.substeps !== this.substeps)) {
      console.warn(`${tw.id}: ${tw.B.fps}x${tw.B.substeps} differs from the world's ${this.fps}x${this.substeps}`);
    }
    if (!this.sessions.size) { this.fps = tw.B.fps; this.substeps = tw.B.substeps; }
    const s = new Session(this, tw);
    this.sessions.set(tw.id, s);
    s.hold = Object.fromEntries(tw.B.controls.map((c) => [c.id, c.default]));
    tw.S = tw.fn.init();
    tw.t = this.t;
    this.stepAll([s], 0, 1 / (this.fps * this.substeps));   // its frame 0 = one step
    this.finishFrame([s]);
    tw.apply();
    this.paintScreens();
    return s;
  }

  get(id) {
    const s = this.sessions.get(id);
    if (!s) throw new InputError(`object ${id} is not loaded (select_object / twin_open first)`);
    return s;
  }

  reset() {
    this.t = 0; this.frame = 0; this.history = [];
    const all = [...this.sessions.values()];
    for (const s of all) {
      s.keys = {}; s.channel = {};
      s.hold = Object.fromEntries(s.tw.B.controls.map((c) => [c.id, c.default]));
      s.tw.S = s.tw.fn.init(); s.tw.t = 0;
    }
    this.copyLinks();
    this.stepAll(all, 0, 1 / (this.fps * this.substeps));
    this.finishFrame(all);
  }

  copyLinks() {
    const vals = this.links.map((l) => [l.dst, l.fieldMap.map(([f, st]) => [`${l.dport.name}.${f}`, Number(l.src.tw.S[st] ?? 0)])]);
    for (const [dst, kv] of vals) for (const [k, v] of kv) dst.channel[k] = v;
  }

  stepAll(list, t, dt) {
    for (const s of list) s.tw.S = s.tw.fn.step(s.tw.S, s.controls(t), t, dt);
  }

  finishFrame(list) {
    for (const s of list) {
      s.tw.t = this.t;
      s.tw.cv = s.controls(this.t);
      s.tw.ev = s.tw.fn.effects(s.tw.S, s.tw.cv, this.t);
    }
    this.record();
  }

  drives() {
    for (const l of this.links) {
      if (!l.dport.drive) continue;
      const names = Object.fromEntries(Object.entries(l.sport.fields || {}).map(([f, d]) => [f, Number(l.src.tw.S[d.state] ?? 0)]));
      names.active = this.payload(l.src, l.sport).active ? 1 : 0;
      for (const [cid, ex] of Object.entries(l.dport.drive)) {
        const c = l.dst.ctl[cid], lo = Math.min(...c.range), hi = Math.max(...c.range);
        const v = Math.min(Math.max(compileExpr(ex)(names), lo), hi);
        l.dst.keys[cid] = [[this.t, v]]; l.dst.hold[cid] = v;
      }
    }
  }

  /** n frames of every twin in lockstep, substep by substep, links copied before each substep. */
  run(n) {
    const all = [...this.sessions.values()];
    const dt = 1 / (this.fps * this.substeps);
    for (let f = 0; f < n; f++) {
      this.drives();
      let t = this.t;
      for (let k = 0; k < this.substeps; k++) {
        this.copyLinks();
        this.stepAll(all, t, dt);
        t += dt;
      }
      this.frame += 1;
      this.t = this.frame / this.fps;
      this.finishFrame(all);
    }
    for (const s of all) {     // keys in the past: keep the control where they left it
      for (const [k, v] of Object.entries(s.keys)) {
        if (v.length && v[v.length - 1][0] <= this.t) { s.hold[k] = v[v.length - 1][1]; delete s.keys[k]; }
      }
    }
    for (const s of all) s.tw.apply();
    this.paintScreens();
  }

  operating(sess, action, body, extra) {
    const before = sess.states();
    const t0 = this.t;
    body();
    const after = sess.states();
    const changed = [];
    for (const [k, v] of Object.entries(after)) {
      const a = before[k];
      if (Math.abs(v - a) > 1e-12 * Math.max(1, Math.abs(v))) changed.push([k, a, v, Math.abs(v - a) / Math.max(Math.abs(a), Math.abs(v), 1e-12)]);
    }
    changed.sort((x, y) => y[3] - x[3]);
    const out = { object: sess.id, action, t: +this.t.toFixed(9), ...extra, seconds: +(this.t - t0).toFixed(6), changed: {}, readout: sess.readoutBoth() };
    for (const [k, a, v] of changed.slice(0, 40)) out.changed[k] = { from: a, to: v, unit: sess.sid[k]?.unit, desc: sess.sid[k]?.desc };
    const pv = this.portViews(sess);
    if (Object.keys(pv).length) out.ports = pv;
    return out;
  }

  record() {
    const h = { t: this.t, tw: {} };
    for (const [id, s] of this.sessions) h.tw[id] = { C: { ...s.tw.cv }, X: s.states(), E: { ...s.tw.ev } };
    this.history.push(h);
  }

  // ---- ports
  portRef(ref) {
    const i = String(ref).lastIndexOf(".");
    if (i < 0) throw new InputError(`'${ref}': expected "<object id>.<port>"`);
    const s = this.get(ref.slice(0, i)), p = s.ports[ref.slice(i + 1)];
    if (!p) throw new InputError(`${s.id} has no port '${ref.slice(i + 1)}' (ports: ${Object.keys(s.ports).join(", ") || "none"})`);
    return [s, p];
  }

  connect(from, to) {
    const [src, sport] = this.portRef(from), [dst, dport] = this.portRef(to);
    if (sport.direction !== "out") throw new InputError(`${from} is an ${sport.direction}-port: the source must be an out-port`);
    if (dport.direction !== "in") throw new InputError(`${to} is an ${dport.direction}-port: the receiver must be an in-port`);
    if (sport.kind !== dport.kind) throw new InputError(`kinds differ: ${from} is ${sport.kind}, ${to} is ${dport.kind}`);
    if (this.links.some((l) => l.dst === dst && l.dport.name === dport.name)) throw new InputError(`${to} is already connected (twin_disconnect first)`);
    if (src.tw.B.fps !== dst.tw.B.fps || src.tw.B.substeps !== dst.tw.B.substeps) throw new InputError("linked twins must step at the same rate");
    const want = dport.reads;
    const fieldMap = Object.entries(sport.fields || {}).filter(([f]) => !want || want.includes(f)).map(([f, d]) => [f, d.state]);
    const l = { src, sport, dst, dport, fieldMap };
    this.links.push(l);
    this.paintScreens();
    return { connected: this.describeLink(l), links: this.links.map((x) => this.describeLink(x)), receiver: this.inView(dst, dport) };
  }

  disconnect(to) {
    const [dst, dport] = this.portRef(to);
    const n = this.links.length;
    this.links = this.links.filter((l) => !(l.dst === dst && l.dport.name === dport.name));
    if (n === this.links.length) throw new InputError(`${to} is not connected`);
    for (const k of Object.keys(dst.channel)) if (k.startsWith(dport.name + ".")) delete dst.channel[k];
    this.paintScreens();
    return { disconnected: to, links: this.links.map((x) => this.describeLink(x)) };
  }

  describeLink(l) {
    return { from: `${l.src.id}.${l.sport.name}`, to: `${l.dst.id}.${l.dport.name}`, kind: l.sport.kind,
      channel: l.fieldMap.map(([f]) => `${l.dport.name}.${f}`), drive: Object.keys(l.dport.drive || {}), peer: null };
  }

  driven(sess) {
    const out = new Set();
    for (const l of this.links) if (l.dst === sess) for (const c of Object.keys(l.dport.drive || {})) out.add(c);
    return out;
  }

  cells(src, arr) {
    const rx = new RegExp(arr.states);
    const out = [];
    for (const s of src.tw.B.states) {
      const m = rx.exec(s.id);
      if (m) out.push([m.slice(1).map(Number), Number(src.tw.S[s.id])]);
    }
    return out;
  }

  payload(src, port) {
    const S = src.tw.S;
    const pl = { from: `${src.id}.${port.name}`, kind: port.kind, carrier: port.carrier || {},
      active: port.active ? Number(S[port.active]) > 0.5 : true,
      fields: Object.fromEntries(Object.entries(port.fields || {}).map(([f, d]) => [f, Number(S[d.state])])) };
    if (port.layer_set) pl.layer_set = port.layer_set;
    const arrs = {};
    for (const [k, d] of Object.entries(port.arrays || {})) {
      const cells = this.cells(src, d);
      const a = { shape: d.shape, encoding: d.encoding, count: cells.length,
        nonzero: Object.fromEntries(cells.filter(([, v]) => v).map(([i, v]) => [i.join("_"), v])) };
      if (ENCODINGS[d.encoding]) a.text = ENCODINGS[d.encoding](cells);
      arrs[k] = a;
    }
    if (Object.keys(arrs).length) pl.arrays = arrs;
    return pl;
  }

  inView(dst, port) {
    const links = this.links.filter((l) => l.dst === dst && l.dport.name === port.name);
    const v = { port: port.name, kind: port.kind, direction: "in", linked: links.map((l) => `${l.src.id}.${l.sport.name}`) };
    if (!links.length) { v.receiving = false; v.why = "not connected"; return v; }
    const l = links[0], pl = this.payload(l.src, l.sport), S = dst.tw.S, why = [];
    if (!pl.active) why.push(`${pl.from} is not transmitting`);
    const tu = port.tuning;
    if (tu) {
      const want = (pl.carrier || {})[tu.carrier_key || "mhz"], have = Number(S[tu.state]);
      v.tuned = { state: tu.state, value: have, carrier: want, tolerance: tu.tolerance || 0 };
      if (want == null || !Number.isFinite(have) || Math.abs(have - want) > +(tu.tolerance || 0)) why.push(`tuned to ${+have.toPrecision(7)}, the signal is at ${want}`);
    }
    if (port.accept) {
      let ok = false;
      try { ok = !!compileExpr(port.accept)(Object.fromEntries(Object.keys(S).map((k) => [k, Number(S[k])]))); }
      catch (e) { why.push(String(e.message)); }
      if (!ok) why.push(`${port.accept} is false here`);
    }
    v.receiving = !why.length;
    if (why.length) v.why = why.join("; ");
    else {
      v.payload = pl;
      const texts = Object.values(pl.arrays || {}).flatMap((a) => (a.text || []).map((x) => x.text));
      if (texts.length) v.shows = texts;
    }
    return v;
  }

  portViews(sess) {
    const out = {};
    for (const [n, p] of Object.entries(sess.ports)) {
      if (p.direction === "in") {
        if (this.links.some((l) => l.dst === sess && l.dport.name === n)) out[n] = this.inView(sess, p);
      } else {
        const ls = this.links.filter((l) => l.src === sess && l.sport.name === n);
        if (ls.length) { const pl = this.payload(sess, p); out[n] = { port: n, kind: p.kind, direction: "out", active: pl.active, to: ls.map((l) => `${l.dst.id}.${l.dport.name}`), fields: pl.fields }; }
      }
    }
    return out;
  }

  portsInfo(id) {
    const list = id ? [this.get(id)] : [...this.sessions.values()];
    return list.map((s) => ({ object: s.id, fps: s.tw.B.fps, substeps: s.tw.B.substeps, ports: Object.values(s.ports),
      links: this.links.filter((l) => l.src === s || l.dst === s).map((l) => this.describeLink(l)) }));
  }

  // ---- the picture: a receiving rf_video / composite / rgb in-port gets the source's frame on its screen material
  paintScreens() {
    for (const s of this.sessions.values()) {
      for (const p of Object.values(s.ports)) {
        if (p.direction !== "in" || !["rf_video", "composite", "rgb"].includes(p.kind)) continue;
        const scr = (s.screen ||= this.findScreen(s));
        if (!scr) continue;
        const v = this.inView(s, p);
        const l = this.links.find((x) => x.dst === s && x.dport.name === p.name);
        const draw = v.receiving && l && LAYER_SETS[l.sport.layer_set];
        for (const m of scr.mats) {
          if (draw) {
            if (m.emissiveMap !== scr.tex) { m.emissiveMap = scr.tex; m.emissive.setRGB(1, 1, 1); m.needsUpdate = true; }   // emission only: the base stays the dark glass
          } else if (m.emissiveMap === scr.tex) {
            m.emissiveMap = m.userData.origEmissiveMap;
            m.emissive.copy(m.userData.base.emissive); m.needsUpdate = true;
          }
        }
        if (draw) {
          const pl = this.payload(l.src, l.sport);
          const arr = Object.values(l.sport.arrays || {})[0];
          LAYER_SETS[l.sport.layer_set](scr.canvas, pl, arr ? this.cells(l.src, arr) : []);
          scr.tex.needsUpdate = true;
        }
      }
    }
  }

  findScreen(s) {
    const e = s.tw.B.effects.find((x) => x.kind === "emissive_texture" && x.target) || s.tw.B.effects.find((x) => /screen|crt|display/i.test(x.target || ""));
    const mats = e ? s.tw.mats.get(e.target) : null;
    if (!mats || !mats.length) return null;
    const canvas = document.createElement("canvas"); canvas.width = 1024; canvas.height = 768;
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.channel = 1;      // the screen's own uv1: a planar projection over the tube face (its uv0 tiles the raster)
    s.tw.group.traverse((o) => {
      if (o.isMesh && (Array.isArray(o.material) ? o.material : [o.material]).some((m) => mats.includes(m))) planarUV(o);
    });
    for (const m of mats) { m.userData.origEmissiveMap = m.emissiveMap; m.userData.origMap = m.map; }
    return { mats, canvas, tex };
  }

  /** The history from frame `from` as per-twin timelines (for filming). */
  timeline(from = 0) {
    const H = this.history.slice(from), out = {};
    for (const [id, s] of this.sessions) {
      const B = s.tw.B, R = { T: H.map((h) => h.t), C: {}, X: {}, E: {} };
      for (const c of B.controls) R.C[c.id] = H.map((h) => h.tw[id]?.C[c.id] ?? c.default);
      for (const st of B.states) R.X[st.id] = H.map((h) => h.tw[id]?.X[st.id] ?? 0);
      for (const e of B.effects) R.E[e.name] = H.map((h) => h.tw[id]?.E[e.name] ?? 0);
      out[id] = R;
    }
    return out;
  }
}
