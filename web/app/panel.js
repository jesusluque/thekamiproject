// The side panel: view settings, the loaded objects, and the selected object's MCP server rendered from its manifest
// (one widget per control tool, a form per other tool), its ports and the last result. Every widget makes a real
// tool call through app.call(). Also the object picker (a gallery of flexo's packages).
import { HDRIS } from "./stage.js";
import { esc, linkLine } from "./hud.js";
import { TOOLS, ENUM, controlName, physicsNote } from "./names.js";

const NOT_HERE = {
  ask: "Needs flexo's Python (tools/twin_ask.py): available in kami's MCP server.",
  render_state: "Writes USD files: only in flexo's MCP.",
  twin_declare_port: "Only in flexo's MCP.",
  port_step: "Only in flexo's MCP.",
};
const num = (v) => +(+v).toFixed(4);
const HDRI_NAMES = { interior: "Room (as in flexo's renders)", studio: "Studio", room: "Neutral room" };

export class Panel {
  constructor(app, el, picker) {
    this.app = app; this.el = el; this.picker = picker;
    el.addEventListener("click", (e) => this.onClick(e));
    el.addEventListener("input", (e) => this.onInput(e));
    el.addEventListener("change", (e) => this.onChange(e));
    // live: a button is down while the pointer holds it
    el.addEventListener("pointerdown", (e) => this.onHold(e, 1));
    for (const ev of ["pointerup", "pointerleave", "pointercancel"]) el.addEventListener(ev, (e) => this.onHold(e, 0), true);
    this.open = new Set();   // the collapsible sections the person has opened
    el.addEventListener("toggle", (e) => { const k = e.target.dataset?.sec; if (k) e.target.open ? this.open.add(k) : this.open.delete(k); }, true);
    picker.addEventListener("click", (e) => this.onPick(e));
    picker.querySelector("input").addEventListener("input", () => this.renderPicker());
    addEventListener("keydown", (e) => { if (e.key === "Escape" && !this.picker.hidden && this.app.world.sessions.size) this.closePicker(); });
  }

  // ---------------------------------------------------------------- rendering
  render() {
    const { app } = this, { world, stage } = app, V = stage.V;
    const s = app.selected ? world.sessions.get(app.selected) : null;
    let h = `<header class="brand"><span class="logo">kami</span><span class="sub">flexo twins · three.js · MCP</span></header>`;

    h += `<section><h2>Objects</h2><div class="chips">${[...world.sessions.values()].map((x) =>
      `<button class="chip ${x.id === app.selected ? "on" : ""}" data-sel="${x.id}" title="${esc(x.id)}">${esc(x.title || x.id)}</button>`).join("")}
      <button class="chip add" data-open-picker>+ Add</button></div></section>`;

    const off = (on) => (on ? "" : "disabled");
    h += `<details class="sec" data-sec="view" ${this.open.has("view") ? "open" : ""}><summary>Look</summary>
      <div class="row"><span title="The light the object is lit by">Light</span>
        <select data-hdri>${HDRIS.map((n) => `<option value="${n}" ${n === V.hdri ? "selected" : ""}>${HDRI_NAMES[n] || n}</option>`).join("")}</select></div>
      <div class="row"><label title="Show the 360° photo that gives the light behind the object"><input type="checkbox" data-v="bg" ${V.bg ? "checked" : ""}> Show the surroundings</label></div>
      <div class="sliders ${V.bg ? "" : "off"}"><span>Blur</span><input type="range" min="0" max="1" step="0.01" value="${V.blur}" data-v="blur" ${off(V.bg)}>
        <span>Brightness</span><input type="range" min="0" max="2" step="0.01" value="${V.bgi}" data-v="bgi" ${off(V.bg)}></div>
      <div class="row"><label title="Darkens corners and gaps between parts (ambient occlusion): more realistic, a little slower"><input type="checkbox" data-v="ao" ${V.ao ? "checked" : ""}> Shadows in corners</label></div>
      <div class="sliders ${V.ao ? "" : "off"}"><span>Strength</span><input type="range" min="0" max="2" step="0.01" value="${V.aoi}" data-v="aoi" ${off(V.ao)}>
        <span>Reach</span><input type="range" min="0.02" max="1" step="0.01" value="${V.aor}" data-v="aor" ${off(V.ao)}></div></details>`;

    if (s) {
      const m = s.manifest, ctl = (c) => m.tools.find((t) => t._meta?.["twin/control"] === c.id);
      const nb = s.tw.physicsMode === "dynamic" ? s.tw.phys.bodyNames.length : 0;
      h += `<section class="server"><div class="srv"><b>${esc(s.title || s.id)}</b></div>
        <label class="live"><span class="switch"><input type="checkbox" data-live ${app.live ? "checked" : ""}><span></span></span>
          <span>Live <span class="dim">${app.live ? "Hold a button or drag a control: the object responds at once." : "Each action is computed in full, then played back, as an agent's MCP call would be."}</span></span></label>
        <div class="dim phys" title="${nb ? "MuJoCo, the same physics model flexo uses" : ""}">${nb ? `Real physics: ${nb} parts with mass, springs and contacts` : "No physics: the parts follow the controls directly"}${s.tw.physicsNote ? ` · <span title="${esc(s.tw.physicsNote)}">${esc(physicsNote(s.tw.physicsNote))}</span>` : ""}</div>
        ${s.compat ? `<div class="dim compat" title="The standard view of this object (OmniGibson / AI2-THOR predicates, twin:compat)">${this.compatLine(s)}</div>` : ""}
        ${app.busy ? `<div class="busy">Running…</div>` : ""}</section>`;
      const cs = s.tw.B.controls.filter(ctl), keys = cs.filter((c) => ctl(c)._meta["twin/verb"] === "press"), rest = cs.filter((c) => !keys.includes(c));
      h += `<section><h2>Controls</h2>
        ${keys.length ? `<div class="keys">${keys.map((c) => this.keyButton(s, c, ctl(c))).join("")}</div>` : ""}
        ${rest.map((c) => this.controlRow(s, c, ctl(c))).join("")}</section>`;
      const ports = Object.values(s.ports || {});
      if (ports.length || world.links.length) {
        h += `<section><h2>Connections</h2>${ports.map((p) => `<p class="port"><code>${esc(s.id)}.${esc(p.name)}</code> ${p.direction === "in" ? "input" : "output"} · ${esc(p.kind)}</p>`).join("")}
          ${world.links.map((l) => `<p class="link">${esc(linkLine(world, l))}</p>`).join("")}</section>`;
      }
      const tools = m.tools.filter((t) => !t._meta?.["twin/control"]), usable = tools.filter((t) => !NOT_HERE[t.name]);
      h += `<details class="sec" data-sec="adv" ${this.open.has("adv") ? "open" : ""}><summary>Advanced · MCP tools (${usable.length})</summary>
        <p class="note">What an agent connected to the MCP server <code>${esc(m.server || s.id)}</code> sees. You don't need it to use the object: the controls above already call these tools.${tools.length > usable.length ? ` ${tools.length - usable.length} more only work in flexo's MCP.` : ""}</p>
        ${usable.map((t) => this.toolForm(t)).join("")}</details>`;
    }
    const r = app.last;
    if (r) h += `<details class="sec" data-sec="result" ${this.open.has("result") ? "open" : ""}><summary>Last call · ${esc(r.text || r.call.split("(")[0])}${r.ok ? "" : " · error"}</summary>
      <p class="call"><code>${esc(r.call)}</code></p><pre class="${r.ok ? "" : "err"}">${esc(typeof r.r === "string" ? r.r : JSON.stringify(r.r, null, 1))}</pre></details>`;

    const opened = new Set([...this.el.querySelectorAll("details[open][data-tool]")].map((d) => d.dataset.tool)), top = this.el.scrollTop;
    this.el.innerHTML = h;
    for (const d of this.el.querySelectorAll("details[data-tool]")) if (opened.has(d.dataset.tool)) d.open = true;
    this.el.scrollTop = top;
    if (app.busy) for (const b of this.el.querySelectorAll("[data-t], [data-form]")) b.disabled = true;
  }

  controlRow(s, c, tool) {
    const v = s.ctlAt(c, this.app.world.t), verb = tool._meta["twin/verb"];
    const sc = tool.inputSchema?.properties?.value || {};
    const lo = sc.minimum ?? c.range?.[0] ?? 0, hi = sc.maximum ?? c.range?.[1] ?? 1;
    let w;
    if (verb === "press") w = `<button class="btn" data-t="${tool.name}" data-press="${c.id}">Press</button>`;
    else if (verb === "toggle") w = `<label class="switch"><input type="checkbox" data-t="${tool.name}" data-k="toggle" ${v > 0.5 ? "checked" : ""}><span></span></label>`;
    else w = `<input type="range" min="${lo}" max="${hi}" step="${(hi - lo) / 400}" value="${v}" data-t="${tool.name}" data-k="set">
      <input type="number" min="${lo}" max="${hi}" step="any" value="${num(v)}" data-t="${tool.name}" data-k="setn">`;
    return `<div class="ctl" data-c="${c.id}"><div class="head"><span class="lab" title="${esc([c.desc, tool.name].filter(Boolean).join(" · "))}">${esc(controlName(s, c))}</span><span class="val">${num(v)}</span></div>
      <div class="w">${w}</div></div>`;
  }

  /** The object's standard predicates now: "on · open 0.5 · 21.3 °C". */
  compatLine(s) {
    const { values } = s.compatValues(), out = [];
    for (const [k, v] of Object.entries(values)) {
      if (v === null) continue;
      if (k === "temperature_c") out.push(`${(+v).toFixed(1)} °C`);
      else if (k === "openness") out.push(`openness ${(+v).toFixed(2)}`);
      else if (k === "fill_liquid") { if (v !== "none") out.push(String(v)); }
      else if (k === "toggled_on") out.push(v ? "on" : "off");
      else if (v === true) out.push(k.replace("_", " "));
      else if (k === "open" || k === "filled") out.push(k === "open" ? "closed" : "empty");
    }
    return `State: ${out.join(" · ")}`;
  }

  /** A push button as a key: down while held (live), or one press call. */
  keyButton(s, c, tool) {
    const lab = controlName(s, c);
    return `<button class="btn key${lab.length > 5 ? " wide" : ""}" data-c="${c.id}" data-t="${tool.name}" data-press="${c.id}" title="${esc([c.desc, tool.name].filter(Boolean).join(" · "))}">${esc(lab)}</button>`;
  }

  toolForm(tool) {
    const props = tool.inputSchema?.properties || {}, why = NOT_HERE[tool.name], x = TOOLS[tool._meta?.["twin/compat"] || tool.name] || {};
    const field = (name, sc) => {
      const t = Array.isArray(sc.type) ? sc.type[0] : sc.type;
      const ph = sc.default !== undefined ? `placeholder="${esc(JSON.stringify(sc.default))}"` : "";
      if (t === "boolean") return `<input type="checkbox" data-f="${name}" data-ty="boolean" ${sc.default !== false ? "checked" : ""}>`;
      if (t === "number" || t === "integer") return `<input type="number" step="any" data-f="${name}" data-ty="number" ${ph}>`;
      if (sc.enum) return `<select data-f="${name}" data-ty="string"><option value=""></option>${sc.enum.map((e) => `<option value="${esc(e)}">${esc(ENUM[e] || e)}</option>`).join("")}</select>`;
      if (t === "string" && /script|keys|question/.test(name)) return `<textarea data-f="${name}" data-ty="string" rows="3" ${ph}></textarea>`;
      if (t === "string") return `<input type="text" data-f="${name}" data-ty="string" ${ph}>`;
      return `<input type="text" data-f="${name}" data-ty="json" ${ph || 'placeholder="JSON"'}>`;
    };
    return `<details class="tool-form" data-tool="${tool.name}"><summary>${esc(x.t || tool.name)} <code>${esc(tool.name)}</code></summary>
      <p class="desc">${esc(tool.description || "")}</p>
      ${Object.entries(props).map(([k, sc]) => `<label class="f"><span title="${esc(sc.description || "")}">${esc(x.p?.[k] || k)}</span>${field(k, sc)}</label>`).join("")}
      ${why ? `<p class="note">${esc(why)}</p>` : `<button class="btn primary" data-form="${tool.name}">Call</button>`}</details>`;
  }

  // ---------------------------------------------------------------- events
  onClick(e) {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.sel) { this.app.select(b.dataset.sel); return; }
    if ("openPicker" in b.dataset) { this.openPicker(); return; }
    if (this.app.busy) return;
    if (b.dataset.t) { if (!(this.app.live && b.dataset.press)) this.app.call(this.app.selected, b.dataset.t, {}); return; }
    if (b.dataset.form) {
      const args = {};
      for (const f of b.closest("details").querySelectorAll("[data-f]")) {
        const k = f.dataset.f, ty = f.dataset.ty;
        if (ty === "boolean") { args[k] = f.checked; continue; }
        if (f.value === "") continue;
        if (ty === "number") args[k] = +f.value;
        else if (ty === "json") { try { args[k] = JSON.parse(f.value); } catch { args[k] = f.value; } }
        else args[k] = f.value;
      }
      this.app.call(this.app.selected, b.dataset.form, args);
    }
  }
  onHold(e, v) {
    const b = e.target.closest?.("[data-press]");
    if (!this.app.live || this.app.busy || !b) return;
    if (v) { this.held = b; b.classList.add("down"); }
    else if (this.held !== b) return;
    else { this.held = null; b.classList.remove("down"); }
    this.app.setControl(this.app.selected, b.dataset.press, v);
  }
  /** Live: the controls' values as the clock carries them (no re-render: a slider being dragged stays in the hand). */
  liveValues() {
    const s = this.app.world.sessions.get(this.app.selected);
    if (!s) return;
    const cl = this.el.querySelector(".compat");
    if (cl && s.compat) cl.textContent = this.compatLine(s);
    for (const row of this.el.querySelectorAll(".ctl[data-c], .key[data-c]")) {
      const c = s.ctl[row.dataset.c]; if (!c) continue;
      const v = s.ctlAt(c, this.app.world.t);
      if (row.matches(".key")) { if (row !== this.held) row.classList.toggle("down", v > 0.5); continue; }
      row.querySelector(".val").textContent = num(v);
      const r = row.querySelector('[data-k="set"]'), n = row.querySelector('[data-k="setn"]'), cb = row.querySelector('[data-k="toggle"]');
      if (r && document.activeElement !== r) r.value = v;
      if (n && document.activeElement !== n) n.value = num(v);
      if (cb) cb.checked = v > 0.5;
    }
  }
  onInput(e) {
    const f = e.target;
    if (this.app.live && f.dataset.k === "set" && !this.app.busy) {   // live: the slider moves the control as it is dragged
      const cid = f.closest(".ctl")?.dataset.c;
      if (cid) this.app.setControl(this.app.selected, cid, +f.value);
      return;
    }
    if (!f.dataset.v) return;
    this.app.setView({ [f.dataset.v]: f.type === "checkbox" ? f.checked : +f.value }, f.type === "checkbox");
  }
  onChange(e) {
    const f = e.target;
    if (f.dataset.v) return;
    if (f.matches("[data-hdri]")) { this.app.setView({ hdri: f.value }); return; }
    if (f.matches("[data-live]")) { this.app.setLive(f.checked); return; }
    if (this.app.live && f.dataset.t && !this.app.busy) {
      const cid = f.closest(".ctl")?.dataset.c, c = cid && this.app.world.get(this.app.selected).ctl[cid];
      if (c && f.dataset.k === "toggle") { this.app.setControl(this.app.selected, cid, f.checked ? Math.max(...c.range) : Math.min(...c.range)); return; }
      if (c && f.dataset.k === "setn") { this.app.setControl(this.app.selected, cid, Math.min(Math.max(+f.value, Math.min(...c.range)), Math.max(...c.range))); return; }
      if (f.dataset.k === "set") return;
    }
    if (this.app.busy || !f.dataset.t) return;
    if (f.dataset.k === "toggle") this.app.call(this.app.selected, f.dataset.t, { on: f.checked });
    else if (f.dataset.k === "set" || f.dataset.k === "setn") this.app.call(this.app.selected, f.dataset.t, { value: +f.value, over: 0.3 });
  }

  // ---------------------------------------------------------------- object picker
  openPicker() { this.picker.hidden = false; this.renderPicker(); this.picker.querySelector("input").focus(); }
  closePicker() { this.picker.hidden = true; }
  renderPicker() {
    const q = this.picker.querySelector("input").value.trim().toLowerCase();
    const loaded = new Set(this.app.world.sessions.keys());
    const list = this.app.available.filter((t) => !q || t.id.includes(q));
    this.picker.querySelector(".grid").innerHTML = list.length ? list.map((t) => `<button class="card ${loaded.has(t.id) ? "loaded" : ""}" data-pick="${t.id}">
      ${t.hero ? `<img loading="lazy" src="/thumb/${t.id}.jpg" alt="">` : `<span class="noimg"></span>`}
      <span class="name">${esc(t.id)}</span><span class="size">${t.usda_mb} MB${loaded.has(t.id) ? " · in the scene" : ""}</span></button>`).join("")
      : `<p class="empty">${this.app.available.length ? "No object matches." : "Loading the list…"}</p>`;
    this.picker.querySelector(".close").hidden = !loaded.size;
  }
  onPick(e) {
    if (e.target.closest(".close") || e.target === this.picker) { if (this.app.world.sessions.size) this.closePicker(); return; }
    const c = e.target.closest("[data-pick]"); if (!c) return;
    this.closePicker();
    this.app.open(c.dataset.pick, true);
  }

  // ---------------------------------------------------------------- filming support
  /** Highlight the widget of a tool (scroll it into view; fill a form's fields with args). */
  point(tool, args = {}) {
    for (const x of this.el.querySelectorAll(".hl, .hit")) x.classList.remove("hl", "hit");
    let box = this.el.querySelector(`[data-t="${tool}"]`)?.closest(".ctl, .key");
    if (box) {
      const r = box.querySelector('[data-k="set"]'), n = box.querySelector('[data-k="setn"]'), cb = box.querySelector('[data-k="toggle"]');
      if (args.value !== undefined && r) { r.value = args.value; n.value = args.value; }
      if (cb && args.on !== undefined) cb.checked = args.on;
    } else if ((box = this.el.querySelector(`details[data-tool="${tool}"]`))) {
      for (let d = box; d; d = d.parentElement?.closest("details")) d.open = true;
      for (const [k, v] of Object.entries(args)) {
        const f = box.querySelector(`[data-f="${k}"]`);
        if (f) { if (f.type === "checkbox") f.checked = !!v; else f.value = typeof v === "object" ? JSON.stringify(v) : v; }
      }
    }
    if (!box) return false;
    box.classList.add("hl");
    const r = box.getBoundingClientRect(), pr = this.el.getBoundingClientRect();
    if (r.top < pr.top + 40 || r.bottom > pr.bottom - 40) this.el.scrollTop += r.top - pr.top - pr.height * 0.35;
    return true;
  }
  hit(tool) {
    const b = this.el.querySelector(`.hl[data-t="${tool}"], .hl [data-t="${tool}"], .hl [data-form="${tool}"]`);
    if (b) b.classList.add("hit");
    return !!b;
  }
  /** Show the control values of frame i of a recorded timeline C {control: [v]}. */
  showValues(C, i) {
    for (const row of this.el.querySelectorAll(".ctl[data-c], .key[data-c]")) {
      const v = C[row.dataset.c]?.[i]; if (v === undefined) continue;
      if (row.matches(".key")) { row.classList.toggle("down", v > 0.5); continue; }
      row.querySelector(".val").textContent = num(v);
      const r = row.querySelector('[data-k="set"]'), n = row.querySelector('[data-k="setn"]'), cb = row.querySelector('[data-k="toggle"]');
      if (r) r.value = v; if (n) n.value = num(v); if (cb) cb.checked = v > 0.5;
    }
  }
}
