// Flow: Archetype's node graphs (.arch scripts) in the centre of the page. Open one of Archetype's examples or one of
// kami's own flows, see its nodes and wires, move nodes, wire and unwire them, edit their parameters, add and delete
// nodes, check the script with Archetype's own CLI, and save it (kami's flows/, or back into Archetype when the person
// confirms). A Twin Function node runs its object live in the scene: the bridge between a flow and the twins.
// The same model is driven by automation (window.kami.flow, kami-mcp's flow_* tools, the chat).
import { ArchDoc } from "/core/arch.js";
import { esc } from "../hud.js";

const NW = 156, NH = 42;                         // a node's box
const SVGNS = "http://www.w3.org/2000/svg";

export default (app) => {
  const F = {
    doc: null, path: null, dirty: false, level: null, sel: null, selEdge: null, msg: "", check: null,
    files: [], plugins: [], kinds: ["viewer", "dot", "backdrop"], desc: new Map(), view: { x: 0, y: 0, k: 1 },
  };
  const m = { id: "flow", title: "Flow", dock: "center" };
  app.flow = F;

  // ---------------------------------------------------------------- the model (also the automation API)
  const changed = (what = "flow") => { F.dirty = true; F.check = null; m.render(); app.emit(what); };
  const need = () => { if (!F.doc) throw new Error("no flow open: flow_open or flow_new first"); return F.doc; };
  Object.assign(F, {
    async list() { const r = await (await fetch("/api/arch/list")).json(); F.files = r.flows; m.renderFiles(); return r.flows; },
    async open(path) {
      const r = await fetch(`/api/arch/file?path=${encodeURIComponent(path)}`);
      if (!r.ok) throw new Error(`cannot open ${path}`);
      F.mtime = await F.stat(path);
      F.doc = new ArchDoc(await r.text()); F.path = path; F.dirty = false; F.level = null; F.sel = null; F.selEdge = null; F.check = null;
      F.fit(); m.render(); app.emit("flow");
      return F.summary();
    },
    create(name = "untitled") {
      F.doc = ArchDoc.empty(); F.path = `kami:${String(name).replace(/[^\w. -]/g, "_").replace(/\.arch$/, "")}.arch`;
      F.dirty = true; F.level = null; F.sel = null; F.check = null; F.view = { x: 0, y: 0, k: 1 };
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
      app.shell?.setCenter("scene");
      await app.open(pk[1], true);
      if (script.trim()) await app.call(pk[1], "run_script", { script, settle: 1 });
      return { object: pk[1], script };
    },
    fit() {
      const lv = F.doc ? F.doc.level(F.level) : [];
      const host = m.svg?.getBoundingClientRect();
      if (!lv.length || !host || !host.width) { F.view = { x: (host?.width || 800) / 2, y: (host?.height || 600) / 2, k: 1 }; return; }
      const xs = lv.map((n) => n.pos[0]), ys = lv.map((n) => n.pos[1]);
      const x0 = Math.min(...xs) - NW, x1 = Math.max(...xs) + NW, y0 = Math.min(...ys) - NH * 2, y1 = Math.max(...ys) + NH * 2;
      const k = Math.min(1.4, Math.max(0.15, Math.min(host.width / (x1 - x0), host.height / (y1 - y0))));
      F.view = { k, x: host.width / 2 - ((x0 + x1) / 2) * k, y: host.height / 2 - ((y0 + y1) / 2) * k };
    },
  });

  // ---------------------------------------------------------------- the view
  m.mount = (el) => {
    m.el = el;
    el.innerHTML = `<div class="flow">
      <aside class="fl-files"><div class="fl-h"><b>Flows</b><button class="btn" data-new title="A new, empty flow in kami's flows/">New</button></div>
        <input type="search" placeholder="Filter…" data-filter><ul></ul></aside>
      <div class="fl-main">
        <div class="fl-bar"><span class="fl-path"></span><span class="grow"></span>
          <select data-add title="Add a node"></select>
          <button class="btn" data-fit title="Fit the graph in view">Fit</button>
          <button class="btn" data-check title="Check the script with Archetype's CLI">Check</button>
          <button class="btn primary" data-save title="Save (a flow from Archetype is saved as a copy in kami's flows/)">Save</button>
          <button class="btn" data-save-arch title="Write it back into Archetype's checkout" hidden>Save to Archetype…</button></div>
        <div class="fl-crumbs"></div>
        <svg class="fl-svg"><g class="vp"></g></svg>
        <div class="fl-msg"></div>
      </div>
      <aside class="fl-props"></aside></div>`;
    m.svg = el.querySelector("svg"); m.vp = el.querySelector(".vp");
    el.addEventListener("click", (e) => m.onClick(e).catch((x) => { F.msg = String(x.message || x); m.render(); }));
    el.querySelector("[data-filter]").addEventListener("input", () => m.renderFiles());
    el.querySelector("[data-add]").addEventListener("change", (e) => {
      const v = e.target.value; e.target.value = "";
      if (!v || !F.doc) return;
      const [k, id] = v.split(":");
      F.describe(id).finally(() => F.addNode(k === "kind" ? { kind: id, name: null } : { plugin: id }));
    });
    el.querySelector(".fl-props").addEventListener("change", (e) => m.onProp(e));
    m.svgEvents();
    addEventListener("keydown", (e) => {
      if (!m.el?.isConnected || m.el.hidden || /input|textarea|select/i.test(document.activeElement?.tagName)) return;
      if ((e.key === "Delete" || e.key === "Backspace") && F.doc) {
        if (F.selEdge) { F.disconnect(F.selEdge.to, F.selEdge.input); F.selEdge = null; }
        else if (F.sel) F.remove(F.sel);
      }
    });
    F.list().catch(() => {});
    setInterval(() => { if (!m.el.hidden && m.el.isConnected) F.follow(); }, 1500);
    fetch("/api/arch/plugins").then((r) => r.json()).then((j) => { F.plugins = j.plugins || []; F.kinds = j.kinds || F.kinds; m.renderAdd(); m.draw(); m.renderProps(); }).catch(() => {});
    new ResizeObserver(() => { if (F.doc && !m.fitted) { F.fit(); m.fitted = true; } m.draw(); }).observe(m.svg);
    m.render();
  };
  m.update = (what) => { if (what === "flow-ext") m.render(); };

  m.renderFiles = () => {
    if (!m.el) return;
    const q = m.el.querySelector("[data-filter]").value.trim().toLowerCase();
    const fs = F.files.filter((f) => !q || f.name.toLowerCase().includes(q));
    const group = (w, t) => { const xs = fs.filter((f) => f.where === w); return xs.length ? `<li class="h">${t}</li>` + xs.map((f) => `<li data-open="${esc(f.path)}" class="${f.path === F.path ? "on" : ""}">${esc(f.name.replace(/^examples\//, ""))}</li>`).join("") : ""; };
    m.el.querySelector(".fl-files ul").innerHTML = group("kami", "kami's flows") + group("archetype", "Archetype examples") || `<li class="h">No flows found.</li>`;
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
    m.el.querySelector(".fl-path").innerHTML = d ? `<code>${esc(F.path)}</code>${F.dirty ? ' <span class="dirty">● unsaved</span>' : ""}${d.errors.length ? ` <span class="err">${d.errors.length} problem(s)</span>` : ""}` : `<span class="dim">Open a flow on the left, or make a new one.</span>`;
    for (const b of m.el.querySelectorAll(".fl-bar button, .fl-bar select")) b.disabled = !d;
    m.el.querySelector("[data-save-arch]").hidden = !(d && F.path?.startsWith("archetype:"));
    const crumbs = [];
    for (let g = F.level; g; g = d.nodes.get(g)?.group) crumbs.unshift(g);
    m.el.querySelector(".fl-crumbs").innerHTML = d && F.level ? [`<button data-level="">root</button>`, ...crumbs.map((g) => `<button data-level="${g}">${esc(d.info(g).name)}</button>`)].join(" › ") : "";
    const chk = F.check;
    m.el.querySelector(".fl-msg").innerHTML = (chk ? `<span class="${chk.ok ? "ok" : "err"}">${chk.ok ? "✓ " : "✗ "}${esc(chk.out)}</span>` : "") + (F.msg ? ` <span class="dim">${esc(F.msg)}</span>` : "")
      + (d?.errors.length ? `<span class="err"> ${d.errors.map((e) => `line ${e.line}: ${esc(e.error)}`).join(" · ")}</span>` : "");
    m.renderFiles();
    m.draw();
    m.renderProps();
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
    const known = F.plugins.length ? new Set(F.plugins.map((p) => p.id)) : null;    // the types this Archetype build loads
    let h = "";
    for (const e of d.edgesOf(F.level)) {
      const a = by.get(e.from), b = by.get(e.to); if (!a || !b) continue;
      const [x1, y1] = at(a, pinOut), [x2, y2] = at(b, pinIn(b, e.input));
      const on = F.selEdge && F.selEdge.to === e.to && F.selEdge.input === e.input;
      const c = lr ? Math.max(40, Math.abs(x2 - x1) / 2) : Math.max(40, Math.abs(y2 - y1) / 2);
      const dpath = lr ? `M${x1},${y1} C${x1 + c},${y1} ${x2 - c},${y2} ${x2},${y2}` : `M${x1},${y1} C${x1},${y1 + c} ${x2},${y2 - c} ${x2},${y2}`;
      h += `<path class="edge${on ? " on" : ""}" data-edge="${e.to}:${e.input}" d="${dpath}"/>`;
    }
    for (const n of nodes) {
      const x = n.pos[0] - NW / 2, y = n.pos[1] - NH / 2, type = n.plugin ? n.plugin.split(".").pop() : n.kind || "?";
      const twin = /twin/.test(n.plugin || "") || n.params.twin, unknown = known && n.plugin && !known.has(n.plugin);
      h += `<g class="node${F.sel === n.id ? " on" : ""}${n.disabled ? " off" : ""}${n.isGroup ? " grp" : ""}${n.unresolved ? " bad" : ""}${twin ? " twin" : ""}${unknown ? " unknown" : ""}" data-node="${n.id}" transform="translate(${x},${y})">
        <rect width="${NW}" height="${NH}" rx="7"/><text x="10" y="17" class="nm">${esc(n.name.slice(0, 22))}</text><text x="10" y="33" class="ty">${esc(type)}${n.isGroup ? " · double-click to enter" : ""}</text>${unknown ? `<title>This Archetype build does not load ${esc(n.plugin)}: the node is shown and kept as it is, with its saved parameters.</title>` : ""}
        ${Array.from({ length: n.inputs }, (_, i) => { const [cx, cy] = pinIn(n, i); return `<circle class="pin in" data-in="${n.id}:${i}" cx="${cx}" cy="${cy}" r="5"><title>input ${i}</title></circle>`; }).join("")}
        ${n.kind === "viewer" ? "" : `<circle class="pin out" data-out="${n.id}" cx="${pinOut[0]}" cy="${pinOut[1]}" r="5"><title>output: drag to an input</title></circle>`}</g>`;
    }
    vp.innerHTML = h + `<path class="edge temp" d="" />`;
  };

  m.svgEvents = () => {
    const svg = m.svg, toWorld = (e) => { const r = svg.getBoundingClientRect(); return [(e.clientX - r.left - F.view.x) / F.view.k, (e.clientY - r.top - F.view.y) / F.view.k]; };
    let act = null;
    svg.addEventListener("pointerdown", (e) => {
      if (!F.doc) return;
      svg.setPointerCapture(e.pointerId);
      const out = e.target.closest("[data-out]"), node = e.target.closest("[data-node]"), edge = e.target.closest("[data-edge]");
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
      box.innerHTML = `<h3>Project</h3>${p.fps ? `<div class="kv"><span>Frame rate</span><code>${p.fps[0] / (p.fps[1] || 1)} fps</code></div>` : ""}${p.range ? `<div class="kv"><span>Frames</span><code>${p.range.join(" … ")}</code></div>` : ""}${p.format ? `<div class="kv"><span>Format</span><code>${esc(p.format.name || "")} ${p.format.w}×${p.format.h}</code></div>` : ""}
        <div class="kv"><span>Nodes</span><code>${d.nodes.size}</code></div><p class="note legend"><span class="sw twin"></span> runs a twin · <span class="sw unknown"></span> a type this Archetype build does not load (shown and kept as it is) · <span class="sw bad"></span> no payload</p><p class="note">Click a node to edit it. Drag from a node's output dot to another's input dot to wire them. Delete removes the selection. Double-click a group to go inside.</p>`;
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
    const twin = n.params.twin?.v && /\/package\/([^/]+)\//.test(n.params.twin.v);
    box.innerHTML = `<h3><input type="text" data-rename value="${esc(n.name)}"></h3>
      <p class="dim">${esc(n.plugin || n.kind || "")} · ${n.id}${n.unresolved ? " · no payload (unresolved)" : ""}</p>
      ${n.plugin && F.plugins.length && !F.plugins.some((p) => p.id === n.plugin) ? `<p class="note unknown-note">This Archetype build does not load this type, so kami knows only the parameters saved in the file. They can still be edited, and the node is kept as it is.</p>` : ""}
      ${desc?.description ? `<details class="sec"><summary>What it does</summary><p class="note">${esc(desc.description)}</p></details>` : ""}
      ${twin ? `<button class="btn primary" data-run-twin title="Open its object in the scene and run its script live">▶ Run the twin in the scene</button>` : ""}
      <label class="f"><span>Bypassed</span><input type="checkbox" data-disabled ${n.disabled ? "checked" : ""}></label>
      ${names.map(field).join("")}
      <button class="btn" data-delete>Delete the node</button>`;
  };

  m.onProp = (e) => {
    const f = e.target, d = F.doc, id = F.sel;
    if (!d || !id) return;
    if (f.matches("[data-rename]")) { F.rename(id, f.value); return; }
    if (f.matches("[data-disabled]")) { d.setDisabled(id, f.checked); changed(); return; }
    const k = f.dataset.p; if (!k) return;
    let v = f.value;
    if (f.dataset.ty === "bool") v = f.checked;
    else if (f.dataset.ty === "num") v = +v;
    else if (f.dataset.ty === "json") { try { v = JSON.parse(v); } catch { F.msg = `${k}: not valid JSON`; m.render(); return; } }
    F.setParam(id, k, v);
  };

  m.onClick = async (e) => {
    const b = e.target.closest("button, li[data-open]"); if (!b) return;
    if (b.dataset.open) {
      if (F.dirty && F.doc && !(await m.ask(`Discard the unsaved changes to ${F.path}?`))) return;
      await F.open(b.dataset.open); m.fitted = true; return;
    }
    if ("new" in b.dataset) {
      if (F.dirty && F.doc && !(await m.ask(`Discard the unsaved changes to ${F.path}?`))) return;
      F.create(`flow-${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "")}`); F.fit(); m.draw(); return;
    }
    if (b.dataset.level !== undefined) { F.level = b.dataset.level || null; F.sel = null; F.fit(); m.render(); return; }
    if ("fit" in b.dataset) { F.fit(); m.draw(); return; }
    if ("check" in b.dataset) { F.msg = "Checking…"; m.render(); await F.validate(); F.msg = ""; m.render(); return; }
    if ("save" in b.dataset) { await F.save(); return; }
    if ("saveArch" in b.dataset) { if (await m.ask(`Write this flow into Archetype's checkout (${F.path.slice(10)})? It replaces the file there.`)) await F.save(F.path, true); return; }
    if ("delete" in b.dataset && F.sel) { F.remove(F.sel); return; }
    if ("unwire" in b.dataset && F.selEdge) { F.disconnect(F.selEdge.to, F.selEdge.input); F.selEdge = null; m.renderProps(); return; }
    if ("runTwin" in b.dataset && F.sel) { await F.runTwin(F.sel); }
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
