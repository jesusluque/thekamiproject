// Flow: the flow engine's node graphs (.arch scripts) in the centre of the page. Open one of the flow engine's examples or one of
// kami's own flows, see its nodes and wires, move nodes, wire and unwire them, edit their parameters, add and delete
// nodes, check the script with the flow engine's own CLI, and save it (kami's flows/, or back into the flow engine when the person
// confirms). A Twin Function node runs its object live in the scene: the bridge between a flow and the twins.
// The same model is driven by automation (window.kami.flow, kami-mcp's flow_* tools, the chat).
import { ArchDoc } from "/core/arch.js";
import { parseActions } from "/core/script.js";
import { flowPlan, packageOf, portLines, timed } from "/core/flowscene.js";
import { esc } from "../hud.js";
import { actionText } from "../names.js";

let NW = 204, NH = 72;                           // a node's box; the small one for a graph whose nodes stand closer (F.open)
const SVGNS = "http://www.w3.org/2000/svg";

const cut = (s, n) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
/** A name on one line, or on two when it is long. */
const lines = (s, n) => {
  if (s.length <= n) return [s];
  const at = s.lastIndexOf(" ", n); return at < 1 ? [cut(s, n)] : [s.slice(0, at), cut(s.slice(at + 1), n)];
};
const sig = (acts) => acts.map((a) => `${(+a.t).toFixed(2)} ${a.action === "type" ? "press" : a.action} ${a.control}`).join("|");

export default (app) => {
  const F = {
    doc: null, path: null, dirty: false, level: null, sel: null, selEdge: null, msg: "", check: null,
    edit: false, stage: false, running: null, turn: 0,      // editing; the scene beside the graph; a run in progress and its number
    files: [], plugins: [], kinds: ["viewer", "dot", "backdrop"], desc: new Map(), view: { x: 0, y: 0, k: 1 }, cache: new Map(),
  };
  const m = { id: "flow", title: "Flow", dock: "center" };
  app.flow = F;

  // ---------------------------------------------------------------- the model (also the automation API)
  const changed = (what = "flow") => { F.dirty = true; F.check = null; m.render(); app.emit(what); };
  const need = () => { if (!F.doc) throw new Error("no flow open: flow_open or flow_new first"); return F.doc; };
  Object.assign(F, {
    async list() {
      const r = await (await fetch("/api/arch/list")).json();
      const files = r.flows || [];
      // Without a flow engine checkout (the public site), the examples shipped with kami web, opened read-only
      F.readOnly = !r.archetype;
      if (F.readOnly) {
        const ex = await fetch("/flows/index.json").then((x) => x.json()).catch(() => ({ flows: [] }));
        files.push(...ex.flows.map((f) => ({ name: f.title, path: `web:${f.file}`, where: "examples", description: f.description, twins: f.twins })));
      }
      F.files = files; m.renderCover(); return files;
    },
    async open(path) {
      await F.stopFlow();
      const r = await fetch(path.startsWith("web:") ? `/flows/${encodeURIComponent(path.slice(4))}` : `/api/arch/file?path=${encodeURIComponent(path)}`);
      if (!r.ok) throw new Error(`cannot open ${path}`);
      F.mtime = await F.stat(path);
      F.doc = new ArchDoc(await r.text()); F.path = path; F.dirty = false; F.level = null; F.sel = null; F.selEdge = null; F.check = null;
      F.stage = false; F.run = null; F.edit = false; m.size();
      m.render(); F.fit(); m.draw(); m.address(); app.emit("flow");
      return F.summary();
    },
    /** Back to the cards: no flow open. */
    async shut() { await F.stopFlow(); F.doc = null; F.path = null; F.dirty = false; F.run = null; F.stage = false; F.edit = false; F.sel = null; m.render(); m.address(); return true; },
    create(name = "untitled") {
      F.doc = ArchDoc.empty(); F.path = `kami:${String(name).replace(/[^\w. -]/g, "_").replace(/\.arch$/, "")}.arch`;
      F.dirty = true; F.level = null; F.sel = null; F.check = null; F.view = { x: 0, y: 0, k: 1 };
      F.stage = false; F.run = null; F.edit = true; m.size();
      m.render(); app.emit("flow");
      return F.summary();
    },
    summary() {
      const d = need();
      return { path: F.path, dirty: F.dirty, errors: d.errors, project: d.project,
        nodes: [...d.nodes.keys()].map((id) => { const n = d.info(id); return { id, name: n.name, plugin: n.plugin, kind: n.kind, group: n.group, inputs: n.inputs, pos: n.pos, params: Object.fromEntries(Object.entries(n.params).map(([k, v]) => [k, v.v ?? (v.anim ? "(animated)" : v.expr ? `= ${v.expr}` : null)])) }; }),
        edges: d.edges.map(({ from, to, input, group }) => ({ from, to, input, group })) };
    },
    addNode(o = {}) {
      const d = need();
      if (!o.pos) {        // to the right of the selection, or of everything
        const lv = d.level(o.group ?? F.level), ref = F.sel && d.info(F.sel);
        o.pos = ref ? [ref.pos[0] + 220, ref.pos[1]] : lv.length ? [Math.max(...lv.map((n) => n.pos[0])) + 220, lv[0].pos[1]] : [0, 0];
      }
      if (o.inputs === undefined) o.inputs = o.kind === "viewer" ? 1 : o.kind === "dot" ? 1 : F.describeNow(o.plugin)?.clips?.filter((c) => !c.output).length ?? 1;
      const id = d.addNode({ ...o, group: o.group ?? F.level });
      F.sel = id; changed();
      const r = m.svg?.getBoundingClientRect(), p = d.info(id).pos, X = p[0] * F.view.k + F.view.x, Y = p[1] * F.view.k + F.view.y;
      if (r && r.width && (X < NW / 2 || Y < NH || X > r.width - NW / 2 || Y > r.height - NH)) { F.fit(); m.draw(); }    // keep what was added in view
      return id;
    },
    connect(from, to, input = 0) { need().connect(from, to, input); changed(); return true; },
    disconnect(to, input = 0) { const ok = need().disconnect(to, input); if (ok) changed(); return ok; },
    setParam(id, name, value) { need().setParam(id, name, value); changed(); return true; },
    setPos(id, x, y) { need().setPos(id, x, y); changed(); return true; },
    rename(id, name) { need().rename(id, name); changed(); return true; },
    remove(id) { need().deleteNode(id); if (F.sel === id) F.sel = null; changed(); return true; },
    text() { return need().text(); },
    /** Select a node (its panel opens on the right). */
    select(id) { if (!need().info(id)) throw new Error(`no node ${id}`); F.sel = id; F.selEdge = null; m.draw?.(); m.renderProps?.(); return need().info(id); },
    async save(path = null, confirmArchetype = false) {
      const d = need();
      path ||= F.path;
      if (path.startsWith("archetype:") && !confirmArchetype) path = `kami:${path.split("/").pop()}`;    // a copy, unless the person said yes
      const r = await fetch(`/api/arch/file?path=${encodeURIComponent(path)}`, { method: "PUT", body: d.text(), headers: confirmArchetype ? { "X-Kami-Confirm": "archetype" } : {} });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "not saved");
      F.path = path; F.dirty = false; F.msg = `Saved ${path}`; F.mtime = await F.stat(path);
      m.render(); F.list().catch(() => {}); app.emit("flow");
      return j;
    },
    async validate() {
      const r = await (await fetch("/api/arch/check", { method: "POST", body: need().text() })).json();
      F.check = r; m.render();
      return r;
    },
    async describe(id) {
      if (!id) return null;
      if (F.readOnly) return null;      // the public site has no flow engine to ask
      if (!F.desc.has(id)) F.desc.set(id, fetch(`/api/arch/describe?id=${encodeURIComponent(id)}`).then((r) => r.json()).catch(() => null));
      const d = await F.desc.get(id);
      F.desc.set(id, Promise.resolve(d)); F.descNow ||= new Map(); F.descNow.set(id, d);
      return d;
    },
    async stat(path) { try { return (await (await fetch(`/api/arch/stat?path=${encodeURIComponent(path)}`)).json()).mtime; } catch { return 0; } },
    /** Someone else (an agent through kami-mcp) changed the open file: take their version if ours has no edits. */
    async follow() {
      if (!F.path || F.dirty || m.following) return;
      m.following = true;
      try {
        const t = await F.stat(F.path);
        if (t && F.mtime && t > F.mtime + 1) { const keep = { level: F.level, sel: F.sel, view: { ...F.view } }; await F.open(F.path); Object.assign(F, keep); F.msg = "Updated: the file changed on disk"; m.render(); }
      } finally { m.following = false; }
    },
    describeNow(id) { return F.descNow?.get(id) || null; },
    /** The project's orientation: lr (inputs on the left, output on the right) or tb (top to bottom). */
    lr() { return (F.doc?.project?.orientation || "lr") !== "tb"; },
    /** A Twin Function node (or any node whose `twin` is a flexo package): open the object, run the node's script live. */
    async runTwin(id) {
      const n = need().info(id), tw = String(n.params.twin?.v || ""), pk = /\/package\/([^/]+)\/\1\.usd[acz]?$/.exec(tw);
      if (!pk) throw new Error(`${n.name}: its twin (${tw || "none"}) is not a flexo package`);
      const script = String(n.params.script?.v || "");
      m.showScene();
      app.picker?.closePicker();
      await app.open(pk[1], true);
      const finish = String(n.params.finish?.v || "");
      if (finish) await app.call(pk[1], "set_variant", { name: finish });
      if (script.trim()) await app.call(pk[1], "run_script", { script, settle: 1 });
      return { object: pk[1], script };
    },
    /** The flow's twin nodes as flowScene wants them (web/core/flowscene.js). */
    twinNodes() {
      const d = need();
      return [...d.nodes.keys()].map((id) => d.info(id)).filter((n) => !n.isGroup && packageOf(n.params.twin?.v))
        .map((n) => ({ pkg: packageOf(n.params.twin.v), out: n.params.output?.v, script: String(n.params.script?.v || ""),
          dur: +(n.params.duration?.v ?? 6), finish: String(n.params.finish?.v || "") }));
    },
    /** Every twin node's object in an emptied scene, in its finish, linked as the scripts' "# port" lines say, at t = 0. */
    async startFlow(go = () => true) {
      const nodes = F.twinNodes();
      if (!nodes.length) throw new Error("this flow has no twin nodes to run");
      const p = flowPlan(nodes);
      m.showScene();
      app.picker?.closePicker();
      app.stands = null;
      for (const id of [...app.world.sessions.keys()]) app.close(id, false);
      if (app.live) { F.wasLive = true; app.setLive(false); }      // the flow's own clock, not the wall's
      for (const n of nodes) { await app.open(n.pkg, true); if (!go()) return null; }
      app.world.reset();
      app.stands = p.stands; app.arrange();
      for (const [pkg, name] of Object.entries(p.variants)) await app.call(pkg, "set_variant", { name }, true);
      for (const l of p.links) { const [from, to] = l.split("->").map((x) => x.trim()); await app.call(from.split(".")[0], "twin_connect", { from, to }, true); }
      F.run = { ...p, i: 0, last: {} };
      return { objects: nodes.map((n) => n.pkg), links: p.links, actions: p.acts.length, seconds: p.end };
    },
    /** The actions that are due now, then the world on to the next one (at most `max` frames): {t, done}. */
    async stepFlow(max = 30, still = false) {
      const r = F.run, w = app.world, fr = (t) => Math.round(t * w.fps), end = fr(r.end);
      let act = null;
      for (; r.i < r.acts.length && fr(r.acts[r.i][0]) <= w.frame; r.i++) {
        const [, pkg, a] = r.acts[r.i];
        w.get(pkg).schedule(`+0 ${a}`);
        const s = w.get(pkg), say = actionText(s, a);
        act = `${s.title || pkg}: ${say}`; r.last[pkg] = say; r.now = pkg; app.note({ id: pkg, kind: "call", t: w.t, text: say });
      }
      if (act && w.frame === 0) w.reset(true);       // frame 0 under the script's t = 0 controls, as a script alone does
      const next = r.i < r.acts.length ? fr(r.acts[r.i][0]) : end;
      await app.advance(Math.max(0, Math.min(next, end, w.frame + max) - w.frame), act, still);
      return { t: w.t, done: w.frame >= end };
    },
    /** Run the whole flow in the scene: every script on one clock, each action at its own time. */
    async runFlow() {
      const me = ++F.turn, mine = () => me === F.turn;           // a newer run, or Stop, ends this one at its next step
      await F.running?.catch(() => {});
      if (!mine()) return null;
      F.running = (async () => {
        while (app.busy) await new Promise((r) => setTimeout(r, 50));
        const s = await F.startFlow(mine);
        m.render();
        while (s && mine() && !(await F.stepFlow()).done);
        return s;
      })();
      m.render();
      try { return await F.running; } finally { F.running = null; m.render(); }
    },
    /** Stop the flow being played, where it is. */
    async stopFlow() { F.turn++; await F.running?.catch(() => {}); return true; },
    /** The flexo package a twin node names ({id} or null): Twin Function by its `twin`, Rig Physics by its rig's file. */
    async twinOf(id) {
      const n = need().info(id);
      if (n.params.twin?.v) { const pk = /\/package\/([^/]+)\/\1\.usd[acz]?$/.exec(String(n.params.twin.v)); return pk ? pk[1] : null; }
      if (n.params.rig?.v) {
        const k = `rig:${n.params.rig.v}`;
        if (!F.cache.has(k)) F.cache.set(k, fetch(`/api/rig?path=${encodeURIComponent(n.params.rig.v)}`).then((r) => r.json()).then((j) => (F.cache.get(k).value = j.package)).catch(() => null));
        return F.cache.get(k);
      }
      return null;
    },
    /** A package's controls (its spec.json), for writing and checking a Twin Function script. */
    async controlsOf(pkg) {
      const k = `ctl:${pkg}`;
      if (!F.cache.has(k)) F.cache.set(k, fetch(`/pkg/${pkg}/spec.json`).then((r) => r.json()).then((j) => (j.controls || []).map((c) => ({ id: c.id, label: c.label || "", kind: c.kind || "slider", range: c.range || [0, 1], default: +c.default || 0 }))).catch(() => []));
      return F.cache.get(k);
    },
    /** A result the node's tool left under flexo/sim (state.json, metrics.json), or null. */
    async result(dir, file) {
      if (!dir) return null;
      if (F.readOnly) return null;
      try { const r = await fetch(`/api/sim?path=${encodeURIComponent(String(dir).replace(/\/$/, "") + "/" + file)}`); return r.ok ? await r.json() : null; } catch { return null; }
    },
    /** The twin's function hash today (twin:script:sha256), as the flow engine's state.json records it. */
    async twinSha(pkg) {
      const k = `sha:${pkg}`;
      if (!F.cache.has(k)) F.cache.set(k, fetch(`/api/twinsha?id=${pkg}`).then((r) => r.json()).then((j) => j.sha256).catch(() => null));
      return F.cache.get(k);
    },
    /** Check a Twin Function script against its object's controls (kami's port of twin_runtime's grammar). */
    async checkScript(id) {
      const n = need().info(id), pkg = await F.twinOf(id);
      if (!pkg) return { ok: false, error: "the twin is not a flexo package" };
      const controls = await F.controlsOf(pkg);
      try { const { end, log } = parseActions({ controls }, String(n.params.script?.v || "")); return { ok: true, actions: log.length, ends: +end.toFixed(3), log }; }
      catch (e) { return { ok: false, error: String(e.message || e) }; }
    },
    /** Replay the flow engine's last run of a Twin Function node (its state.json: the exact actions and duration) in kami,
     *  from the twin's start, and compare every state at the end. */
    async compareTwin(id, scriptText = null) {
      const n = need().info(id), pkg = await F.twinOf(id);
      if (!pkg) throw new Error(`${n.name}: its twin is not a flexo package`);
      const st = await F.result(n.params.output?.v, "state.json");
      if (!st) throw new Error(`${n.name}: no state.json in its output directory yet (the flow engine has not run it)`);
      const now = await F.twinSha(pkg);
      const older = !!(st.sha256 && now && st.sha256 !== now);
      // the node's own script when it is what the flow engine ran (state.json does not record ramps: "over <s>"), else a
      // rebuild from state.json's actions (ramps then default to 0.1 s, and the comparison says so)
      const own = scriptText ?? String(n.params.script?.v || "");
      let mine = null;
      try { mine = parseActions({ controls: await F.controlsOf(pkg) }, own).log; } catch { /* not this object's script */ }
      const exact = !!mine && sig(mine) === sig(st.actions);
      const script = exact ? own : st.actions.map((a) => a.action === "press" ? `${a.t} press ${a.control} ${a.duration ?? 0.15}`
        : a.action === "hold" ? `${a.t} hold ${a.control} ${a.duration}` : a.action === "release" ? `${a.t} release ${a.control}`
        : `${a.t} set ${a.control} ${a.value}${a.over ? ` over ${a.over}` : ""}`).join("\n");
      const tEnd = st.T.at(-1);
      app.shell?.setCenter("scene");
      const s = await app.open(pkg, true);
      const wasPaused = app.paused;
      app.setPaused?.(true);                    // the live clock must not add frames between the run and the reading
      await app.call(pkg, "reset", {}, true);
      try { await app.call(pkg, "run_script", { script, settle: 0, duration: tEnd }, true); }
      catch (e) {
        app.setPaused?.(wasPaused);
        if (!older) throw e;
        const r = { object: pkg, stale: true, why: `The flow engine ran an older version of ${pkg}, whose controls differ (${e.message || e}). Run the node in the flow engine again, then compare.` };
        F.compared ||= {}; F.compared[id] = r; m.renderProps(); return r;
      }
      const S = { ...s.tw.S }, t = s.world?.t ?? null;
      app.setPaused?.(wasPaused);
      const differ = [];
      let same = 0;
      for (const [k, a] of Object.entries(st.final || {})) {
        const b = Number(S[k]);
        if (!Number.isFinite(b)) continue;
        if (Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a))) same++; else differ.push({ state: k, archetype: a, kami: b });
      }
      const r = { object: pkg, older, exact, actions: st.actions.length, seconds: +tEnd.toFixed(3), runtime: st.runtime, same, differ,
        physics: s.tw.physicsMode, readout: s.readoutBoth().en.join(" ") };
      F.compared ||= {}; F.compared[id] = r; m.renderProps();
      return r;
    },
    fit() {
      const lv = F.doc ? F.doc.level(F.level) : [];
      const host = m.svg?.getBoundingClientRect();
      if (!lv.length || !host || !host.width) { F.view = { x: (host?.width || 800) / 2, y: (host?.height || 600) / 2, k: 1 }; return; }
      const xs = lv.map((n) => n.pos[0]), ys = lv.map((n) => n.pos[1]);
      const x0 = Math.min(...xs) - NW, x1 = Math.max(...xs) + NW, y0 = Math.min(...ys) - NH * 2, y1 = Math.max(...ys) + NH * 2;
      if (!F.edit) {        // beside the scene: as large as the strip allows, still legible on a phone (then it starts at the first node)
        const [l, r, u, d] = [Math.min(...xs) - NW / 2 - 14, Math.max(...xs) + NW / 2 + 14, Math.min(...ys) - NH / 2 - 14, Math.max(...ys) + NH / 2 + (m.plugged ? 46 : 14)];
        const k = Math.min(1.5, host.height / (d - u), Math.max(0.72, host.width / (r - l))), wide = (r - l) * k > host.width + 1;
        F.view = { k, x: wide ? -l * k : host.width / 2 - ((l + r) / 2) * k, y: host.height / 2 - ((u + d) / 2) * k };
        return;
      }
      const k = Math.min(1.4, Math.max(0.15, Math.min(host.width / (x1 - x0), host.height / (y1 - y0))));
      F.view = { k, x: host.width / 2 - ((x0 + x1) / 2) * k, y: host.height / 2 - ((y0 + y1) / 2) * k };
    },
  });

  // ---------------------------------------------------------------- the view
  m.mount = (el) => {
    m.el = el;
    el.innerHTML = `<div class="flow">
      <div class="fl-cover"><header><div><h1>Objects that work together</h1><p>Each flow joins real objects and plays what happens between them. Pick one and press Run.</p></div>
        <span class="grow"></span><input type="search" placeholder="Search…" aria-label="Search flows" data-filter><button class="btn" data-new title="A new, empty flow in kami's flows/">New flow</button></header>
        <div class="fl-cards"></div></div>
      <div class="fl-main">
        <div class="fl-bar"><button class="btn" data-cover title="Back to every flow">← All flows</button><div class="fl-name"></div><span class="grow"></span>
          <select data-add class="ed" title="Add a node"></select>
          <button class="btn ed" data-fit title="Fit the graph in view">Fit</button>
          <button class="btn ed" data-check title="Check the script with the flow engine's CLI">Check</button>
          <button class="btn ed" data-save title="Save (a flow from the flow engine is saved as a copy in kami's flows/)">Save</button>
          <button class="btn ed" data-save-arch title="Write it back into the flow engine's checkout" hidden>Save to the flow engine…</button>
          <button class="btn" data-edit title="Move, wire and edit the nodes"></button>
          <button class="btn primary run" data-run-flow></button></div>
        <div class="fl-scene"><div class="fl-poster"></div></div>
        <div class="fl-now"><i></i><span></span></div>
        <div class="fl-crumbs"></div>
        <svg class="fl-svg"><g class="vp"></g></svg>
        <div class="fl-msg"></div>
      </div>
      <aside class="fl-props"></aside></div>`;
    m.svg = el.querySelector("svg"); m.vp = el.querySelector(".vp");
    el.addEventListener("click", (e) => m.onClick(e).catch((x) => { F.msg = String(x.message || x); m.render(); }));
    el.querySelector("[data-filter]").addEventListener("input", () => m.renderCover());
    el.querySelector("[data-add]").addEventListener("change", (e) => {
      const v = e.target.value; e.target.value = "";
      if (!v || !F.doc) return;
      const [k, id] = v.split(":");
      F.describe(id).finally(() => F.addNode(k === "kind" ? { kind: id, name: null } : { plugin: id }));
    });
    el.querySelector(".fl-props").addEventListener("change", (e) => m.onProp(e));
    m.svgEvents();
    addEventListener("keydown", (e) => {
      if (!F.edit || !m.el?.isConnected || m.el.hidden || /input|textarea|select/i.test(document.activeElement?.tagName)) return;
      if ((e.key === "Delete" || e.key === "Backspace") && F.doc) {
        if (F.selEdge) { F.disconnect(F.selEdge.to, F.selEdge.input); F.selEdge = null; }
        else if (F.sel) F.remove(F.sel);
      }
    });
    F.list().catch(() => {});
    setInterval(() => { if (!m.el.hidden && m.el.isConnected) F.follow(); }, 1500);
    fetch("/api/arch/plugins").then((r) => r.json()).then((j) => { F.plugins = j.plugins || []; F.kinds = j.kinds || F.kinds; m.renderAdd(); m.draw(); m.renderProps(); }).catch(() => {});
    new ResizeObserver(() => { if (F.doc && (!m.fitted || !F.edit)) { F.fit(); m.fitted = true; } m.draw(); }).observe(m.svg);
    new ResizeObserver(() => m.place()).observe(el.querySelector(".fl-scene"));
    addEventListener("scroll", () => m.place(), { passive: true });
    m.render();
  };
  m.update = (what, data) => {
    if (what === "flow-ext") m.render();
    if (what === "available") { m.renderCover(); m.render(); }
    if (what === "center") {
      m.place(); m.address();
      if (data.id === "scene" && F.wasLive && !F.running) { F.wasLive = false; app.setLive(true); }      // out of the flow: the objects answer in real time again
    }
    if (F.run && F.stage && (what === "call" || what === "busy")) m.mark();
  };
  /** The node's box: the large one, unless nodes of this graph would overlap with it. */
  m.size = () => {
    const ns = F.doc ? [...F.doc.nodes.keys()].map((id) => F.doc.info(id)) : [];
    const tight = ns.some((a, i) => ns.some((b, j) => j > i && a.group === b.group && Math.abs(a.pos[0] - b.pos[0]) < 214 && Math.abs(a.pos[1] - b.pos[1]) < 84));
    [NW, NH] = tight ? [156, 42] : [204, 72];
  };
  /** The scene for a flow that runs: over the graph when the Flow tab is open, else the Scene tab, as it was. */
  m.showScene = () => {
    if (!app.shell) return;
    if (app.shell.center !== "flow") { app.shell.setCenter("scene"); return; }
    F.edit = false; F.stage = true; m.render(); F.fit(); m.draw();
  };
  /** Puts the one 3D view of the page where the Flow tab wants it, and the panels out of the way while it is not editing. */
  m.place = () => {
    const st = document.getElementById("stage"), on = app.shell?.center === "flow", see = on && !F.edit;
    if (!st || !m.el) return;
    document.body.classList.toggle("flowing", see);
    if (!on) { for (const k of ["left", "top", "right", "bottom", "width", "height", "zIndex"]) st.style[k] = ""; return; }
    st.hidden = !(see && F.doc && F.stage);
    if (st.hidden) return;
    const r = m.el.querySelector(".fl-scene").getBoundingClientRect(), c = st.parentNode.getBoundingClientRect();
    Object.assign(st.style, { left: `${r.left - c.left}px`, top: `${r.top - c.top}px`, right: "auto", bottom: "auto", width: `${r.width}px`, height: `${r.height}px`, zIndex: 1 });
  };
  /** The page's address is the open flow's own link. */
  m.address = () => {
    if (!m.el || !app.shell) return;
    const q = new URLSearchParams(location.search), on = app.shell.center === "flow";
    for (const k of ["flow", "run", "center"]) q.delete(k);
    if (on) { if (F.path?.startsWith("web:")) q.set("flow", F.path.slice(4).replace(/\.arch$/, "")); else q.set("center", "flow"); }
    try { history.replaceState(null, "", location.pathname + (q.size ? `?${q}` : "") + location.hash); } catch { /* a sandboxed page */ }
  };

  const nameOf = (pkg) => (app.available || []).find((x) => x.id === pkg)?.name || pkg;
  const photo = (pkg) => `<img loading="lazy" src="/thumb/${esc(pkg)}.jpg" alt="${esc(nameOf(pkg))}">`;
  const titleOf = (f) => f.name.replace(/^examples\//, "");
  m.renderCover = () => {
    if (!m.el) return;
    const q = m.el.querySelector("[data-filter]").value.trim().toLowerCase();
    const fs = F.files.filter((f) => `${f.name} ${f.description || ""} ${(f.twins || []).map(nameOf).join(" ")}`.toLowerCase().includes(q));
    const card = (f) => {        // the products first, the adapters and leads after them; three photos at most
      const tw = [...(f.twins || [])].sort((a, b) => /^util_/.test(a) - /^util_/.test(b)), n = Math.min(tw.length, 3);
      return `<button class="card" data-open="${esc(f.path)}">${n ? `<span class="pics n${n}">${tw.slice(0, 3).map(photo).join("")}</span>` : ""}
        <span class="name">${esc(titleOf(f))}</span>${f.description ? `<span class="size">${esc(f.description)}</span>` : ""}</button>`;
    };
    const sets = [["examples", "Examples"], ["kami", "kami's flows"], ["archetype", "Flow engine examples"]].map(([w, h]) => [h, fs.filter((f) => f.where === w)]).filter(([, x]) => x.length);
    m.el.querySelector(".fl-cards").innerHTML = sets.map(([h, x]) => (sets.length > 1 ? `<h2>${h}</h2>` : "") + x.map(card).join("")).join("")
      || `<p class="dim">${F.files.length ? "No flow matches." : "Loading the flows…"}</p>`;
  };
  m.renderAdd = () => {
    if (!m.el) return;
    const byGroup = {};
    for (const p of F.plugins) (byGroup[p.group || "Other"] ||= []).push(p);
    m.el.querySelector("[data-add]").innerHTML = `<option value="">+ Node…</option><optgroup label="Built in">${F.kinds.map((k) => `<option value="kind:${k}">${k}</option>`).join("")}</optgroup>`
      + Object.entries(byGroup).sort().map(([g, ps]) => `<optgroup label="${esc(g)}">${ps.map((p) => `<option value="plugin:${esc(p.id)}" title="${esc(p.description || "")}">${esc(p.label || p.id)}</option>`).join("")}</optgroup>`).join("");
  };

  m.render = () => {
    if (!m.el) return;
    const d = F.doc;
    const flow = m.el.querySelector(".flow"), file = F.files.find((f) => f.path === F.path), twins = d ? F.twinNodes() : [], play = m.el.querySelector("[data-run-flow]");
    flow.classList.toggle("open", !!d); flow.classList.toggle("edit", !!d && F.edit); flow.classList.toggle("shown", F.stage);
    m.el.querySelector(".fl-name").innerHTML = !d ? "" : `<b>${esc(file ? titleOf(file) : F.path)}</b>`
      + (F.edit && !F.readOnly ? `<code>${esc(F.path)}</code>` : `<span class="dim">${esc(file?.description || "")}</span>`)
      + `${F.dirty ? ' <span class="dirty">● unsaved</span>' : ""}${d.errors.length ? ` <span class="err">${d.errors.length} problem(s)</span>` : ""}`;
    for (const b of m.el.querySelectorAll("[data-save], [data-check], [data-new]")) b.hidden = !!F.readOnly;      // nowhere to save or check on the public site
    m.el.querySelector("[data-edit]").textContent = F.edit ? "Done" : "Edit";
    play.hidden = !twins.length;
    play.textContent = F.running ? "■ Stop" : F.stage && F.run ? "↻ Run again" : "▶ Run";
    play.title = F.running ? "Stop here" : "Open every object of the flow, link them, and play their scripts together";
    m.el.querySelector(".fl-poster").innerHTML = d && !F.stage && twins.length ? `<div class="pics">${[...new Set(twins.map((n) => n.pkg))].slice(0, 6).map(photo).join("")}</div><button class="btn primary run" data-run-flow>▶ Run</button>` : "";
    m.place();
    m.el.querySelector("[data-save-arch]").hidden = !(d && F.path?.startsWith("archetype:"));
    const crumbs = [];
    for (let g = F.level; g; g = d.nodes.get(g)?.group) crumbs.unshift(g);
    m.el.querySelector(".fl-crumbs").innerHTML = d && F.level ? [`<button data-level="">root</button>`, ...crumbs.map((g) => `<button data-level="${g}">${esc(d.info(g).name)}</button>`)].join(" › ") : "";
    const chk = F.check;
    m.el.querySelector(".fl-msg").innerHTML = (chk ? `<span class="${chk.ok ? "ok" : "err"}">${chk.ok ? "✓ " : "✗ "}${esc(chk.out)}</span>` : "") + (F.msg ? ` <span class="dim">${esc(F.msg)}</span>` : "")
      + (d?.errors.length ? `<span class="err"> ${d.errors.map((e) => `line ${e.line}: ${esc(e.error)}`).join(" · ")}</span>` : "");
    m.draw();
    m.renderProps();
    m.mark();
  };
  /** What the run is doing, on the graph and under the scene: the object that acts, the links that carry something, the time. */
  m.mark = () => {
    if (!m.el || !F.doc) return;
    const r = F.stage && F.run, w = app.world, now = m.el.querySelector(".fl-now span"), plan = r || (F.twinNodes().length ? flowPlan(F.twinNodes()) : null);
    for (const g of m.vp.querySelectorAll("[data-pkg-node]")) {
      const id = g.dataset.pkgNode;
      g.classList.toggle("now", !!F.running && r?.now === id);
      if (r?.last?.[id]) g.querySelector(".ty").textContent = cut(r.last[id], 20);
    }
    const on = new Set(r ? w.links.filter((l) => w.inView(l.dst, l.dport).receiving).map((l) => `${l.src.id}>${l.dst.id}`) : []);
    for (const e of m.vp.querySelectorAll("[data-link]")) e.classList.toggle("live", on.has(e.dataset.link));
    const secs = (x) => (x < 60 ? `${Math.round(x)} s` : `${Math.floor(x / 60)} min ${Math.round(x % 60)} s`);
    now.textContent = !plan ? "" : !r ? `${F.twinNodes().length} object${F.twinNodes().length > 1 ? "s" : ""} · ${plan.acts.length} step${plan.acts.length === 1 ? "" : "s"} · ${secs(plan.end)}`
      : F.running ? `Step ${Math.min(r.i, r.acts.length)} of ${r.acts.length}${r.now ? ` · ${w.sessions.get(r.now)?.title || r.now}: ${r.last[r.now]}` : ""}` : w.t >= r.end - 0.05 ? "Done. Turn the objects around with the mouse, or run it again." : "Stopped.";
    if (F.running && !m.ticking) {
      const bar = m.el.querySelector(".fl-now i"), t = () => { m.ticking = !!F.running; bar.style.width = `${F.run ? Math.min(100, (100 * w.t) / F.run.end) : 0}%`; if (m.ticking) requestAnimationFrame(t); };
      m.ticking = true; t();
    } else if (!r) m.el.querySelector(".fl-now i").style.width = "0";
  };

  m.draw = () => {
    if (!m.vp) return;
    const d = F.doc, vp = m.vp;
    vp.setAttribute("transform", `translate(${F.view.x},${F.view.y}) scale(${F.view.k})`);
    if (!d) { vp.innerHTML = ""; return; }
    const nodes = d.level(F.level), by = new Map(nodes.map((n) => [n.id, n])), lr = F.lr();
    // where a node's pins sit, in its own box: inputs along the top and the output at the bottom (tb), or left and right (lr)
    const pinIn = (n, i) => (lr ? [0, (NH * (i + 1)) / (Math.max(n.inputs, 1) + 1)] : [(NW * (i + 1)) / (Math.max(n.inputs, 1) + 1), 0]);
    const pinOut = lr ? [NW, NH / 2] : [NW / 2, NH];
    const at = (n, [px, py]) => [n.pos[0] - NW / 2 + px, n.pos[1] - NH / 2 + py];
    const known = F.plugins.length ? new Set(F.plugins.map((p) => p.id)) : null;    // the types this flow engine build loads
    // the ports the scripts link: a wire between two nodes gives the order they run in, a "# port" line what is plugged in
    const out = new Map(nodes.filter((n) => n.params.output?.v).map((n) => [n.params.output.v, n]));
    const plugs = nodes.flatMap((b) => portLines(b.params.script?.v).filter((p) => out.has(p.out)).map((p) => ({ a: out.get(p.out), b, p })));
    const wires = d.edgesOf(F.level), wired = (a, b) => wires.some((e) => e.from === a.id && e.to === b.id);
    const pk = (n) => packageOf(n.params.twin?.v) || "", link = (a, b) => ` data-link="${esc(`${pk(a)}>${pk(b)}`)}"`;
    m.plugged = plugs.some(({ a, b }) => !wired(a, b));
    let h = "";
    for (const { a, b, p } of plugs) {
      if (wired(a, b)) continue;
      const [x1, y1] = [a.pos[0], a.pos[1] + (lr ? NH / 2 : 0)], [x2, y2] = [b.pos[0], b.pos[1] + (lr ? NH / 2 : 0)], k = 24 + 0.16 * Math.hypot(x2 - x1, y2 - y1);
      h += `<path class="plug"${link(a, b)} d="${lr ? `M${x1},${y1} C${x1},${y1 + k} ${x2},${y2 + k} ${x2},${y2}` : `M${x1 + NW / 2},${y1} C${x1 + NW / 2 + k},${y1} ${x2 + NW / 2 + k},${y2} ${x2 + NW / 2},${y2}`}"><title>${esc(`${a.name} ${p.from} → ${b.name} ${p.to}`)}</title></path>`;
    }
    for (const e of wires) {
      const a = by.get(e.from), b = by.get(e.to); if (!a || !b) continue;
      const [x1, y1] = at(a, pinOut), [x2, y2] = at(b, pinIn(b, e.input));
      const on = F.selEdge && F.selEdge.to === e.to && F.selEdge.input === e.input;
      const c = lr ? Math.max(40, Math.abs(x2 - x1) / 2) : Math.max(40, Math.abs(y2 - y1) / 2);
      const dpath = lr ? `M${x1},${y1} C${x1 + c},${y1} ${x2 - c},${y2} ${x2},${y2}` : `M${x1},${y1} C${x1},${y1 + c} ${x2},${y2 - c} ${x2},${y2}`;
      const via = plugs.filter((q) => q.a === a && q.b === b), order = plugs.length && !via.length;
      h += `<path class="edge${on ? " on" : ""}${order ? " order" : ""}" data-edge="${e.to}:${e.input}"${via.length ? link(a, b) : ""} d="${dpath}"><title>${esc(via.map((q) => `${a.name} ${q.p.from} → ${b.name} ${q.p.to}`).join("\n") || `${a.name} runs before ${b.name}`)}</title></path>`;
    }
    for (const n of nodes) {
      const tv = String(n.params.twin?.v || ""), pm = /\/package\/([^/]+)\/\1\.usd[acz]?$/.exec(tv);
      const rk = n.params.rig?.v ? F.cache.get(`rig:${n.params.rig.v}`) : null;
      if (n.params.rig?.v && !rk) F.twinOf(n.id).then(() => m.draw()).catch(() => {});
      const pid = pm ? pm[1] : rk?.value;
      n.pkg = pid && (app.available || []).find((t) => t.id === pid)?.hero ? pid : null;
      const x = n.pos[0] - NW / 2, y = n.pos[1] - NH / 2, type = n.plugin ? n.plugin.split(".").pop() : n.kind || "?";
      const twin = /twin/.test(n.plugin || "") || n.params.twin, unknown = known && n.plugin && !known.has(n.plugin);
      const big = NH > 60, tx = n.pkg ? 76 : 12, nm = lines(n.name, n.pkg ? 17 : 26), acts = twin && !F.edit ? timed(n.params.script?.v).length : 0;
      const sub = n.isGroup ? `${type} · double-click to enter` : twin && !F.edit ? (acts ? `${acts} step${acts > 1 ? "s" : ""}` : "connected") : twin ? "object" : { athenea: "makes a picture", viewer: "shows the result" }[type] || type;
      h += `<g${pk(n) ? ` data-pkg-node="${esc(pk(n))}"` : ""} class="node${F.sel === n.id ? " on" : ""}${n.disabled ? " off" : ""}${n.isGroup ? " grp" : ""}${n.unresolved ? " bad" : ""}${twin ? " twin" : ""}${unknown ? " unknown" : ""}" data-node="${n.id}" transform="translate(${x},${y})">
        <rect width="${NW}" height="${NH}"/>${n.pkg ? (big ? `<image href="/thumb/${n.pkg}.jpg" x="6" y="6" width="60" height="60" preserveAspectRatio="xMidYMid slice"/>` : `<image href="/thumb/${n.pkg}.jpg" x="${NW - 44}" y="4" width="40" height="34" preserveAspectRatio="xMidYMid slice"/>`) : ""}${big
          ? `${nm.map((s, i) => `<text x="${tx}" y="${(nm.length > 1 ? 23 : 32) + 16 * i}" class="nm">${esc(s)}</text>`).join("")}<text x="${tx}" y="${nm.length > 1 ? 57 : 50}" class="ty">${esc(cut(sub, n.pkg ? 20 : 30))}</text>`
          : `<text x="10" y="17" class="nm">${esc(n.name.slice(0, n.pkg ? 15 : 22))}</text><text x="10" y="33" class="ty">${esc(sub)}</text>`}${unknown ? `<title>This flow engine build does not load ${esc(n.plugin)}: the node is shown and kept as it is, with its saved parameters.</title>` : ""}
        ${Array.from({ length: n.inputs }, (_, i) => { const [cx, cy] = pinIn(n, i); return `<circle class="pin in" data-in="${n.id}:${i}" cx="${cx}" cy="${cy}" r="5"><title>input ${i}</title></circle>`; }).join("")}
        ${n.kind === "viewer" ? "" : `<circle class="pin out" data-out="${n.id}" cx="${pinOut[0]}" cy="${pinOut[1]}" r="5"><title>output: drag to an input</title></circle>`}</g>`;
    }
    vp.innerHTML = h + `<path class="edge temp" d="" />`;
    if (F.run) m.mark();
  };

  m.svgEvents = () => {
    const svg = m.svg, toWorld = (e) => { const r = svg.getBoundingClientRect(); return [(e.clientX - r.left - F.view.x) / F.view.k, (e.clientY - r.top - F.view.y) / F.view.k]; };
    let act = null;
    svg.addEventListener("pointerdown", (e) => {
      if (!F.doc) return;
      svg.setPointerCapture(e.pointerId);
      const out = e.target.closest("[data-out]"), node = e.target.closest("[data-node]"), edge = e.target.closest("[data-edge]");
      if (!F.edit) { act = { kind: "pan", x: e.clientX - F.view.x, y: e.clientY - F.view.y }; return; }
      if (out) { act = { kind: "wire", from: out.dataset.out }; return; }
      if (edge) { const [to, i] = edge.dataset.edge.split(":"); F.selEdge = { to, input: +i }; F.sel = null; m.draw(); m.renderProps(); act = null; return; }
      if (node) {
        const n = F.doc.info(node.dataset.node), w = toWorld(e);
        F.sel = n.id; F.selEdge = null; m.draw(); m.renderProps();
        act = { kind: "move", id: n.id, dx: w[0] - n.pos[0], dy: w[1] - n.pos[1], moved: false };
        return;
      }
      F.sel = null; F.selEdge = null; m.draw(); m.renderProps();
      act = { kind: "pan", x: e.clientX - F.view.x, y: e.clientY - F.view.y };
    });
    svg.addEventListener("pointermove", (e) => {
      if (!act) return;
      if (act.kind === "pan") { F.view.x = e.clientX - act.x; F.view.y = e.clientY - act.y; m.vp.setAttribute("transform", `translate(${F.view.x},${F.view.y}) scale(${F.view.k})`); }
      else if (act.kind === "move") {
        const w = toWorld(e), g = m.vp.querySelector(`[data-node="${act.id}"]`);
        act.x = w[0] - act.dx; act.y = w[1] - act.dy; act.moved = true;
        g?.setAttribute("transform", `translate(${act.x - NW / 2},${act.y - NH / 2})`);
      } else if (act.kind === "wire") {
        const a = F.doc.info(act.from), w = toWorld(e), o = F.lr() ? [a.pos[0] + NW / 2, a.pos[1]] : [a.pos[0], a.pos[1] + NH / 2];
        m.vp.querySelector(".temp").setAttribute("d", `M${o[0]},${o[1]} L${w[0]},${w[1]}`);
      }
    });
    svg.addEventListener("pointerup", (e) => {
      const a = act; act = null;
      if (!a) return;
      if (a.kind === "move" && a.moved) F.setPos(a.id, a.x, a.y);
      else if (a.kind === "wire") {
        const t = document.elementFromPoint(e.clientX, e.clientY)?.closest?.("[data-in]");
        if (t) { const [to, i] = t.dataset.in.split(":"); try { F.connect(a.from, to, +i); } catch (x) { F.msg = x.message; m.render(); } }
        else m.draw();
      }
    });
    svg.addEventListener("dblclick", (e) => {
      const node = e.target.closest("[data-node]"); if (!node || !F.doc) return;
      const n = F.doc.info(node.dataset.node);
      if (n.isGroup) { F.level = n.id; F.sel = null; F.fit(); m.render(); }
    });
    svg.addEventListener("wheel", (e) => {
      e.preventDefault();
      const r = svg.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top, k0 = F.view.k;
      const k = Math.min(3, Math.max(0.08, k0 * Math.exp(-e.deltaY * 0.0015)));
      F.view.x = px - ((px - F.view.x) * k) / k0; F.view.y = py - ((py - F.view.y) * k) / k0; F.view.k = k;
      m.vp.setAttribute("transform", `translate(${F.view.x},${F.view.y}) scale(${F.view.k})`);
    }, { passive: false });
  };

  m.renderProps = () => {
    if (!m.el) return;
    const box = m.el.querySelector(".fl-props"), d = F.doc;
    if (!d) { box.innerHTML = ""; return; }
    if (F.selEdge) {
      const e = d.edges.find((x) => x.to === F.selEdge.to && x.input === F.selEdge.input);
      box.innerHTML = e ? `<h3>Wire</h3><p>${esc(d.info(e.from).name)} → ${esc(d.info(e.to).name)}, input ${e.input}</p><button class="btn" data-unwire>Remove the wire</button>` : "";
      return;
    }
    if (!F.sel || !d.nodes.has(F.sel)) {
      const p = d.project || {};
      box.innerHTML = F.readOnly ? `<h3>Edit the flow</h3><p class="note">Click a node to change what its object does. Drag from a node's right dot to another's left dot to join them. Delete removes what is selected. Your changes stay in this page: press Run to see them.</p>` : `<h3>Project</h3>${p.fps ? `<div class="kv"><span>Frame rate</span><code>${p.fps[0] / (p.fps[1] || 1)} fps</code></div>` : ""}${p.range ? `<div class="kv"><span>Frames</span><code>${p.range.join(" … ")}</code></div>` : ""}${p.format ? `<div class="kv"><span>Format</span><code>${esc(p.format.name || "")} ${p.format.w}×${p.format.h}</code></div>` : ""}
        <div class="kv"><span>Nodes</span><code>${d.nodes.size}</code></div><p class="note legend"><span class="sw twin"></span> runs a twin · <span class="sw unknown"></span> a type this flow engine build does not load (shown and kept as it is) · <span class="sw bad"></span> no payload</p><p class="note">Click a node to edit it. Drag from a node's output dot to another's input dot to wire them. Delete removes the selection. Double-click a group to go inside.</p>`;
      return;
    }
    const n = d.info(F.sel), desc = F.describeNow(n.plugin);
    if (n.plugin && !desc && !m.asked?.has(n.plugin)) { (m.asked ||= new Set()).add(n.plugin); F.describe(n.plugin).then(() => m.renderProps()); }
    const decl = (desc?.params || []).filter((p) => !p.name.startsWith("aofx.") && p.type !== "OfxParamTypeGroup" && p.type !== "OfxParamTypePage" && p.type !== "OfxParamTypePushButton");
    const names = [...new Set([...decl.map((p) => p.name), ...Object.keys(n.params)])];
    const field = (k) => {
      const p = decl.find((x) => x.name === k), cur = n.params[k], t = p?.type || "";
      const v = cur?.v !== undefined ? cur.v : p?.default !== undefined ? parseDefault(p.default, t) : "";
      const lab = `<span title="${esc(p?.hint || "")}">${esc(p?.label || k)}</span>`;
      if (cur?.anim) return `<label class="f">${lab}<code class="dim">animated · ${cur.anim.length} keys</code></label>`;
      if (cur?.expr) return `<label class="f">${lab}<code class="dim">= ${esc(cur.expr)}</code></label>`;
      if (t.includes("Boolean") || typeof v === "boolean") return `<label class="f">${lab}<input type="checkbox" data-p="${esc(k)}" data-ty="bool" ${v === true || v === "true" ? "checked" : ""}></label>`;
      if (p?.options?.length || p?.choices?.length) { const os = p.options || p.choices; return `<label class="f">${lab}<select data-p="${esc(k)}" data-ty="num">${os.map((o, i) => `<option value="${i}" ${+v === i ? "selected" : ""}>${esc(o.label || o)}</option>`).join("")}</select></label>`; }
      if (Array.isArray(v) || /2D|3D|RGB/.test(t)) return `<label class="f">${lab}<input type="text" data-p="${esc(k)}" data-ty="json" value="${esc(JSON.stringify(v))}"></label>`;
      if (typeof v === "number" || /Double|Integer|Int/.test(t)) return `<label class="f">${lab}<input type="number" step="any" data-p="${esc(k)}" data-ty="num" value="${esc(v)}"></label>`;
      if (/script|text|note|command/i.test(k) || String(v).includes("\n")) return `<label class="f col">${lab}<textarea rows="4" data-p="${esc(k)}" data-ty="str">${esc(v)}</textarea></label>`;
      return `<label class="f">${lab}<input type="text" data-p="${esc(k)}" data-ty="str" value="${esc(v)}"></label>`;
    };
    const special = SPECIAL[n.plugin], own = special ? names.filter((k) => special.fields.includes(k)) : [], rest = names.filter((k) => !own.includes(k));
    const twin = !special && n.params.twin?.v && /\/package\/([^/]+)\//.test(n.params.twin.v);
    box.innerHTML = `<h3><input type="text" data-rename value="${esc(n.name)}"></h3>
      <p class="dim"${F.readOnly ? " hidden" : ""}>${esc(n.plugin || n.kind || "")} · ${n.id}${n.unresolved ? " · no payload (unresolved)" : ""}</p>
      ${special ? `<div class="twin-sec" data-sec-of="${n.id}"><p class="dim">Loading…</p></div>` : ""}
      ${n.plugin && F.plugins.length && !F.plugins.some((p) => p.id === n.plugin) ? `<p class="note unknown-note">This flow engine build does not load this type, so kami knows only the parameters saved in the file. They can still be edited, and the node is kept as it is.</p>` : ""}
      ${desc?.description ? `<details class="sec"><summary>What it does</summary><p class="note">${esc(desc.description)}</p></details>` : ""}
      ${twin ? `<button class="btn primary" data-run-twin title="Open its object in the scene and run its script live">▶ Run the twin in the scene</button>` : ""}
      <label class="f"><span>Bypassed</span><input type="checkbox" data-disabled ${n.disabled ? "checked" : ""}></label>
      ${special ? `<details class="sec"><summary>More settings (${rest.length})</summary>${rest.map(field).join("")}</details>`.repeat(F.readOnly ? 0 : 1) : rest.map(field).join("")}
      <button class="btn" data-delete>Delete the node</button>`;
    if (special) special.render(n, box.querySelector(".twin-sec"), field).catch((e) => { const el = box.querySelector(`[data-sec-of="${n.id}"]`); if (el) el.innerHTML = `<p class="err">${esc(e.message || e)}</p>`; });
  };

  // ---------------------------------------------------------------- the twin nodes, worked in full
  const pkgSelect = (cur) => `<select data-pkg>${cur ? "" : `<option value="">Choose an object…</option>`}${[...(app.available || [])].sort((a, b) => F.readOnly ? (a.name || a.id).localeCompare(b.name || b.id) : a.id.localeCompare(b.id)).map((t) => `<option value="${esc(t.id)}" ${t.id === cur ? "selected" : ""}>${esc(F.readOnly ? t.name || t.id : t.id)}</option>`).join("")}</select>`;
  const thumb = (pkg) => (pkg && (app.available || []).find((t) => t.id === pkg)?.hero ? `<img class="twin-thumb" src="/thumb/${pkg}.jpg" alt="">` : "");
  const num = (v, d = 3) => (Number.isFinite(+v) ? String(+(+v).toFixed(d)) : "–");
  const SPECIAL = {
    "archetype.aofx.twinfunction": {
      fields: ["twin", "script"],
      async render(n, el, field) {
        const pkg = await F.twinOf(n.id), controls = pkg ? await F.controlsOf(pkg) : [], chk = pkg ? await F.checkScript(n.id) : null;
        const cmp = F.compared?.[n.id], st = await F.result(n.params.output?.v, "state.json"), sha = pkg ? await F.twinSha(pkg) : null;
        const stale = st && st.sha256 && sha && st.sha256 !== sha;
        if (!el.isConnected || F.sel !== n.id) return;
        el.innerHTML = `<div class="twin-obj">${thumb(pkg)}<div><span class="dim">Object</span>${pkgSelect(pkg)}</div></div>
          ${pkg ? `${F.readOnly ? `<details class="sec" data-steps ${m.stepsOpen ? "open" : ""}><summary>Its steps, as text (${chk.ok ? chk.actions : "!"})</summary>` : ""}<div class="f col"><span>Script <span class="dim">· one action per line: <code>+0.3 press 7</code>, <code>set vol 0.8 over 1</code>, <code>type 12+3=</code></span></span>
            <textarea rows="6" data-p="script" data-ty="str">${esc(n.params.script?.v || "")}</textarea></div>
            <p class="${chk.ok ? "ok" : "err"} small">${chk.ok ? `✓ ${chk.actions} actions, the last at ${chk.ends} s` : `✗ ${esc(chk.error)}`}</p>${F.readOnly ? "</details>" : ""}
            <details class="sec"><summary>Its controls (${controls.length}): click one to add it</summary><div class="chips small">${controls.map((c) =>
              `<button class="chip" data-addline="${esc(c.kind === "button" ? `press ${c.label || c.id}` : c.kind === "toggle" ? `toggle ${c.id}` : `set ${c.id} ${num((c.range[0] + c.range[1]) / 2)} over 0.5`)}" title="${esc(`${c.id} · ${c.kind} · ${c.range.join("…")}`)}">${esc(c.label || c.id)}</button>`).join("")}</div></details>
            <button class="btn primary" data-run-twin title="Open the object in the scene and run this script live">▶ Run live in the scene</button>
            ${stale ? `<p class="warn small">The flow engine's last result is from an older version of this object (its function has changed since): differences may come from that. Run the node in the flow engine again for a fair comparison.</p>` : ""}
            ${st ? `<button class="btn" data-compare title="Replay the flow engine's last run (its state.json: the same actions and duration) in kami and compare every state at the end">Compare with the flow engine's last run</button>
              ${chk.ok && sig(chk.log) !== sig(st.actions) ? `<p class="warn small">The flow engine's last run used another script than the one above: run the node in the flow engine again to compare this one.</p>` : ""}
              <p class="dim small">The flow engine ran it: ${st.actions.length} actions, ${st.frames} frames, ${esc(st.runtime)}${st.actions.length ? ` (${esc(st.actions.slice(0, 6).map((a) => `${a.action} ${a.control}`).join(", "))}${st.actions.length > 6 ? "…" : ""})` : ""}</p>`
              : F.readOnly ? "" : `<p class="dim small">No result from the flow engine in its output directory yet.</p>`}
            ${cmp?.stale ? `<p class="warn small">${esc(cmp.why)}</p>` : ""}
            ${cmp && !cmp.stale ? `<div class="cmp ${cmp.differ.length ? "err" : "ok"}">${cmp.differ.length ? `✗ ${cmp.differ.length} of ${cmp.same + cmp.differ.length} states differ` : `✓ all ${cmp.same} states match`} after ${cmp.seconds} s (kami: ${esc(cmp.physics)} physics; the flow engine: ${esc(cmp.runtime)})${cmp.exact ? "" : `<p class="warn small">Rebuilt from the flow engine's record, which keeps no ramps ("over"): set actions ran over 0.1 s, so small differences are expected.</p>`}
              ${cmp.differ.slice(0, 12).map((d) => `<div class="kv"><span>${esc(d.state)}</span><code>${num(d.archetype, 6)} vs ${num(d.kami, 6)}</code></div>`).join("")}
              <p class="dim small">${esc(cmp.readout)}</p></div>` : ""}` : `<p class="note">Pick the object this node runs.</p>`}`;
        el.querySelector("[data-steps]")?.addEventListener("toggle", (e) => { m.stepsOpen = e.target.open; });
      },
    },
    "archetype.aofx.rigphysics": {
      fields: ["rig", "scenarios"],
      async render(n, el, field) {
        const pkg = await F.twinOf(n.id), met = await F.result(n.params.output?.v, "metrics.json");
        const on = new Set(String(n.params.scenarios?.v ?? "hold,nudge,drag,nosprings,balance").split(",").map((x) => x.trim()).filter(Boolean));
        if (!el.isConnected || F.sel !== n.id) return;
        const row = (k, v) => `<div class="kv"><span>${k}</span><code>${v}</code></div>`;
        el.innerHTML = `<div class="twin-obj">${thumb(pkg)}<div><span class="dim">Rig</span><code class="small">${esc(String(n.params.rig?.v || "none").split("/").slice(-2).join("/"))}</code>
            <span class="dim small">${pkg ? `the rig of ${esc(pkg)}` : "no flexo object carries this rig"}</span></div></div>
          <div class="f col"><span>Scenarios</span><div class="chips small">${RIG_SCENARIOS.map(([k, t]) => `<label class="chip ${on.has(k) ? "on" : ""}" title="${esc(t)}"><input type="checkbox" data-scn="${k}" ${on.has(k) ? "checked" : ""} hidden>${k}</label>`).join("")}</div></div>
          ${pkg ? `<button class="btn primary" data-open-rig title="Open the object in the scene with its MuJoCo physics, live: drag its controls and watch it hold">▶ Open it live with physics</button>` : ""}
          ${met ? `<p class="dim small">The flow engine's last run (metrics.json):</p>` + Object.entries(met).map(([k, v]) => `<details class="sec"><summary>${esc(k)} · ${num(v.sim_s, 2)} s simulated, ×${num(v.realtime_factor, 2)} real time</summary>
              ${v.end_deg ? row("End pose", `${v.end_deg.map((x) => num(x, 2)).join(", ")}°`) : ""}${v.drift_deg ? row("Drift", `${v.drift_deg.map((x) => num(x, 3)).join(", ")}°`) : ""}
              ${v.motion_last_second_deg ? row("Still moving", `${v.motion_last_second_deg.map((x) => num(x, 3)).join(", ")}° in the last second`) : ""}
              ${v.shade_z_start !== undefined ? row("Shade height", `${num(v.shade_z_start)} → ${num(v.shade_z_end)} m`) : ""}${v.base_tilt_max_deg !== undefined ? row("Base tilt", `max ${num(v.base_tilt_max_deg, 3)}°`) : ""}
              ${v.eq_err_max_m !== undefined ? row("Joint error", `${num(v.eq_err_max_m * 1000, 3)} mm`) : ""}</details>`).join("") : `<p class="dim small">No metrics from the flow engine in its output directory yet.</p>`}`;
      },
    },
  };
  const RIG_SCENARIOS = [["hold", "holds its pose"], ["nudge", "a nudge"], ["drag", "a drag to a new pose"], ["nosprings", "without its springs"], ["balance", "the balance sweep"]];

  m.onProp = (e) => {
    const f = e.target, d = F.doc, id = F.sel;
    if (!d || !id) return;
    if (f.matches("[data-rename]")) { F.rename(id, f.value); return; }
    if (f.matches("[data-pkg]")) { if (f.value) F.setParam(id, "twin", `${app.flexo || ""}/package/${f.value}/${f.value}.usda`); return; }
    if (f.matches("[data-scn]")) {
      const on = [...f.closest(".chips").querySelectorAll("[data-scn]")].filter((x) => x.checked).map((x) => x.dataset.scn);
      F.setParam(id, "scenarios", on.join(",")); return;
    }
    if (f.matches("[data-disabled]")) { d.setDisabled(id, f.checked); changed(); return; }
    const k = f.dataset.p; if (!k) return;
    let v = f.value;
    if (f.dataset.ty === "bool") v = f.checked;
    else if (f.dataset.ty === "num") v = +v;
    else if (f.dataset.ty === "json") { try { v = JSON.parse(v); } catch { F.msg = `${k}: not valid JSON`; m.render(); return; } }
    F.setParam(id, k, v);
  };

  m.onClick = async (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.open) {
      if (F.dirty && F.doc && !(await m.ask(`Discard the unsaved changes to ${F.path}?`))) return;
      await F.open(b.dataset.open); m.fitted = true; return;
    }
    if ("cover" in b.dataset) {
      if (F.dirty && F.doc && !F.readOnly && !(await m.ask(`Discard the unsaved changes to ${F.path}?`))) return;
      await F.shut(); F.list().catch(() => {}); return;
    }
    if ("edit" in b.dataset) { await F.stopFlow(); F.edit = !F.edit; if (F.edit) F.stage = false; else F.sel = F.selEdge = null; F.msg = ""; m.render(); F.fit(); m.draw(); return; }
    if ("new" in b.dataset) {
      if (F.dirty && F.doc && !(await m.ask(`Discard the unsaved changes to ${F.path}?`))) return;
      F.create(`flow-${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "")}`); F.fit(); m.draw(); return;
    }
    if (b.dataset.level !== undefined) { F.level = b.dataset.level || null; F.sel = null; F.fit(); m.render(); return; }
    if ("runFlow" in b.dataset) { F.msg = ""; if (F.running) await F.stopFlow(); else await F.runFlow(); return; }
    if ("fit" in b.dataset) { F.fit(); m.draw(); return; }
    if ("check" in b.dataset) { F.msg = "Checking…"; m.render(); await F.validate(); F.msg = ""; m.render(); return; }
    if ("save" in b.dataset) { await F.save(); return; }
    if ("saveArch" in b.dataset) { if (await m.ask(`Write this flow into the flow engine's checkout (${F.path.slice(10)})? It replaces the file there.`)) await F.save(F.path, true); return; }
    if ("delete" in b.dataset && F.sel) { F.remove(F.sel); return; }
    if ("unwire" in b.dataset && F.selEdge) { F.disconnect(F.selEdge.to, F.selEdge.input); F.selEdge = null; m.renderProps(); return; }
    if ("runTwin" in b.dataset && F.sel) { await F.runTwin(F.sel); return; }
    if ("compare" in b.dataset && F.sel) { const id = F.sel; b.disabled = true; b.textContent = "Comparing…"; try { await F.compareTwin(id); } finally { app.shell?.setCenter("flow"); F.sel = id; m.renderProps(); } return; }
    if ("openRig" in b.dataset && F.sel) { const pkg = await F.twinOf(F.sel); if (pkg) { app.shell?.setCenter("scene"); await app.open(pkg, true); if (!app.live) app.setLive(true); } return; }
    if (b.dataset.addline && F.sel) {
      const cur = String(F.doc.info(F.sel).params.script?.v || "").replace(/\s+$/, "");
      F.setParam(F.sel, "script", `${cur}${cur ? "\n" : ""}+0.3 ${b.dataset.addline}`); return;
    }
  };
  /** A yes/no question inside the page (no browser dialogs). */
  m.ask = (q) => new Promise((ok) => {
    const d = document.createElement("div");
    d.className = "fl-ask";
    d.innerHTML = `<p>${esc(q)}</p><button class="btn primary" data-y>Yes</button> <button class="btn" data-n>No</button>`;
    m.el.querySelector(".fl-main").append(d);
    d.addEventListener("click", (e) => { const y = e.target.closest("[data-y]"), n = e.target.closest("[data-n]"); if (y || n) { d.remove(); ok(!!y); } });
  });
  return m;
};

function parseDefault(s, t) {
  if (/Boolean/.test(t)) return s === "true";
  if (/Double|Int/.test(t) && !/2D|3D|RGB/.test(t)) return +s;
  if (/2D|3D|RGB/.test(t)) return String(s).split(/[ ,]+/).filter(Boolean).map(Number);
  return s;
}
