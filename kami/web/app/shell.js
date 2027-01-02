// The page's frame: a top bar, the centre (the 3D scene, or a module that takes the centre such as the flow editor),
// and three docks (left, right, bottom) holding modules. A module is a small panel with its own code
// (web/app/modules/*.js): create(app) -> {id, title, dock, mount(body), update(what, data), point?, hit?, ...}.
// The person shows, hides, folds and moves modules and resizes the docks; the layout is kept in the browser.
// URL: ?modules=a,b shows only those; ?layout=reset forgets the saved layout.
import { creditOf, packObject, shareUrl } from "/core/share.js";
import { esc } from "./hud.js";

const KEY = "kami.layout.v2";
// Panels with the objects' inner names, data and tools: out of sight until somebody asks for them (Panels > Technical details)
const TECH = ["inspector", "connections", "mcp", "timeline", "plots", "log", "chat"];
const DOCKS = ["left", "right", "bottom"];
const MOVE = { left: "◧", right: "◨", bottom: "⬓" };

// Objects download from the project's public datasets on Hugging Face, one ZIP per object: kami's own from kami-objects, the
// converted NVIDIA SimReady ones from kami-simready. Those in neither (printed pieces without a known free licence) keep the ZIP made here.
const hfSet = (id) => (id.startsWith("simready_") ? "kami-simready" : "kami-objects");
const NOT_IN_HF = new Set(("bic_cristal channellock_420 comandante_c40 commodore_c64 dualit_classic2 duncan_imperial " +
  "hohner_marine_band ibm_model_m koss_portapro maglite_2d master_lock_3 mitutoyo_500_196 moka_express6 mondaine_classic " +
  "motorola_startac rancilio_silvia roberts_revival silva_ranger stanley_powerlock swatch_gent swingline_747 weber_original57 wittner_taktell zassenhaus_brasilia").split(" "));
const hfUrl = (id) => (/^[a-z0-9_]+$/.test(id) && !NOT_IN_HF.has(id) ? `https://huggingface.co/datasets/jesusluque/${hfSet(id)}/resolve/main/objects/${id}.zip` : "");

export class Shell {
  constructor(app, factories, Q) {
    this.app = app;
    this.mods = new Map();
    for (const f of factories) { const m = f(app); this.mods.set(m.id, m); }
    const saved = Q.get("layout") === "reset" ? null : load();
    const only = (Q.get("modules") || "").split(",").filter(Boolean);
    this.L = { docks: { left: [], right: [], bottom: [] }, hidden: [...TECH], folded: [], size: { left: 300, right: 360, bottom: 210 }, ...(saved || {}) };
    // every module has a place: the saved one, else its own dock (new modules appear where they belong)
    const placed = new Set(DOCKS.flatMap((d) => this.L.docks[d] || []));
    for (const d of DOCKS) this.L.docks[d] = (this.L.docks[d] || []).filter((id) => this.mods.has(id));
    for (const m of this.mods.values()) if (!placed.has(m.id) && m.dock !== "center") this.L.docks[m.dock].push(m.id);
    this.keep = !only.length;            // a page asked for some modules only does not change the saved layout
    if (only.length) this.L.hidden = [...this.mods.keys()].filter((id) => !only.includes(id));
    this.el = { top: document.getElementById("top"), center: document.getElementById("center") };
    for (const d of DOCKS) this.el[d] = document.getElementById(`dock-${d}`);
    this.bodies = new Map();
    this.buildTop();
    this.render();
    for (const d of DOCKS) this.splitter(d);
  }

  /** Tell every visible module that something changed: world, select, busy, call, tick, frame, view, log. */
  emit(what, data) {
    if (what === "select" || what === "world") this.renderCredit();
    // a folded or hidden Controls panel still answers a touched part, with the card over the scene
    for (const [id, m] of this.mods) if ((this.bodies.has(id) && !this.L.folded.includes(id)) || (id === "controls" && (what === "pick" || m.touched)) || (id === "inspector" && (what === "part" || m.marking))) { try { m.update?.(what, data); } catch (e) { console.error(`module ${id}:`, e); } }
  }
  /** The first module that answers fn(...args) with something truthy. */
  ask(fn, ...args) {
    for (const [id, m] of this.mods) if (this.bodies.has(id) && m[fn]) { const r = m[fn](...args); if (r) return r; }
    return null;
  }
  show(id, on = true) {
    this.L.hidden = this.L.hidden.filter((x) => x !== id);
    if (!on) this.L.hidden.push(id);
    this.L.folded = this.L.folded.filter((x) => x !== id);
    this.save(); this.render();
  }

  buildTop() {
    const top = this.el.top;
    top.innerHTML = `<a class="logo" href="https://thekamiproject.org/" title="The Kami Project: main page">kami<i>.</i></a><span class="sub">gives 3D objects a soul</span>
      <nav class="tabs"></nav><button class="btn objects" data-objects title="Browse every object and add one to the scene">Objects</button><span class="grow"></span>
      <div class="snd"><button class="btn" data-sound></button><input type="range" min="0" max="1" step="0.01" aria-label="Volume" title="Volume"></div>
      <a class="legal" href="/license.html" target="_blank" rel="noopener" title="The products belong to their own brands">Licence &amp; trademarks</a>
      <div class="menu"><button class="btn" data-share title="Share this object: its own link, or its package as a ZIP">Share</button><div class="drop share" hidden></div></div>
      <button class="btn" data-focus title="Hide the docks to give the centre the whole page (again to bring them back)">Focus</button>
      <div class="menu"><button class="btn" data-menu>Panels ▾</button><div class="drop panels" hidden></div></div>`;
    const drop = top.querySelector(".drop.panels"), share = top.querySelector(".drop.share");
    top.addEventListener("click", (e) => {
      if (e.target.closest("[data-sound]")) { this.app.sound.setOn(!this.app.sound.on); this.renderSound(true); return; }
      if (e.target.closest("[data-objects]")) { const p = this.app.picker; if (p) { if (document.getElementById("picker").hidden) p.openPicker(); else p.closePicker(); } return; }
      if (e.target.closest("[data-focus]")) { this.setFocus(!document.body.classList.contains("focus")); return; }
      if (e.target.closest("[data-share]")) { share.hidden = !share.hidden; this.renderShare(); return; }
      if (e.target.closest("[data-copy]")) { this.copyLink(); return; }
      if (e.target.closest("[data-zip]")) { this.downloadZip(); return; }
      if (e.target.closest("[data-menu]")) { drop.hidden = !drop.hidden; this.renderMenu(); return; }
      const t = e.target.closest("[data-tab]");
      if (t) { this.setCenter(t.dataset.tab); return; }
      if (e.target.closest("[data-reset]")) { localStorage.removeItem(KEY); location.search = location.search.replace(/[?&]?layout=reset/, "") + (location.search ? "&" : "?") + "layout=reset"; }
    });
    drop.addEventListener("change", (e) => { const id = e.target.dataset.mod; if (id) this.show(id, e.target.checked);
      if ("tech" in e.target.dataset) { this.L.hidden = [...this.L.hidden.filter((x) => !TECH.includes(x)), ...(e.target.checked ? [] : TECH)]; this.save(); this.render(); }
      if (!drop.hidden) this.renderMenu(); });
    addEventListener("pointerdown", (e) => { if (!drop.parentNode.contains(e.target)) drop.hidden = true; if (!share.parentNode.contains(e.target)) share.hidden = true; });
    const vol = top.querySelector(".snd input"); vol.value = this.app.sound.volume;
    vol.addEventListener("input", () => { this.app.sound.setVolume(+vol.value); if (!this.app.sound.on && +vol.value > 0) this.app.sound.setOn(true); this.renderSound(true); });
    this.renderSound();
    this.center = "scene";
    this.renderTabs();
  }
  /** The speaker: whether the objects are heard (kept in the browser). */
  renderSound(save = false) {
    const s = this.app.sound, b = this.el.top.querySelector("[data-sound]");
    b.innerHTML = `<svg viewBox="0 0 20 16" width="20" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path fill="currentColor" d="M1 5.5h3L8 2v12l-4-3.5H1z"/>${s.on ? `<path d="M11.5 5.2a4 4 0 0 1 0 5.6M14 2.8a7.4 7.4 0 0 1 0 10.4"/>` : `<path d="M12 5.5l5 5M17 5.5l-5 5"/>`}</svg>`;
    b.title = s.on ? "Sound on: click to mute" : "Muted: click to hear the objects"; b.setAttribute("aria-label", b.title); b.setAttribute("aria-pressed", String(s.on));
    if (save) try { localStorage.setItem("kami.sound.v1", JSON.stringify({ on: s.on, volume: s.volume })); } catch { /* private mode */ }
  }
  credit(s = this.app.world.sessions.get(this.app.selected)) { return s?.tw ? creditOf(s.tw.L, s.tw.B.root) : null; }
  creditHtml(c) {
    return [c.attribution && esc(c.attribution), c.license && esc(c.license), c.url && `<a href="${esc(c.url)}" target="_blank" rel="noopener">source</a>`].filter(Boolean).join(" · ");
  }
  /** Under the object's sentence: whose model the selected object is, when it comes from someone else's. */
  renderCredit() {
    let p = document.getElementById("credit"); const c = this.credit();
    if (!p) { p = document.createElement("p"); p.id = "credit"; p.className = "legal"; document.querySelector("#hud .hud-bottom").append(p); }
    p.hidden = !c; p.innerHTML = c ? this.creditHtml(c) : "";
  }
  /** Share: the selected object alone, by its address, or its package: kami's own on Hugging Face, the rest as a ZIP. */
  renderShare(note = "") {
    const s = this.app.world.sessions.get(this.app.selected), box = this.el.top.querySelector(".drop.share");
    box.innerHTML = s ? `<b>${esc(s.title || s.id)}</b><input readonly value="${esc(shareUrl(s.id))}" aria-label="Link to this object">
      <button class="btn" data-copy>Copy link</button>${hfUrl(s.id) ? `<a class="btn" href="${hfUrl(s.id)}" target="_blank" rel="noopener">Download on Hugging Face</a>`
        : `<button class="btn" data-zip ${this.packing ? "disabled" : ""}>Download package (ZIP)</button>`}
      ${this.credit(s) ? `<span class="legal">${this.creditHtml(this.credit(s))}</span>` : ""}<span class="legal" role="status">${esc(note || (hfUrl(s.id) ? `The package as a ZIP, from the ${hfSet(s.id)} dataset, with its licence and this notice. The product belongs to its own brand.` : "The product belongs to its own brand; the ZIP includes the licence and this notice."))}</span>`
      : `<span class="legal">Open an object first.</span>`;
  }
  async copyLink() {
    const i = this.el.top.querySelector(".drop.share input");
    try { await navigator.clipboard.writeText(i.value); this.renderShare("Link copied."); }
    catch { i.select(); this.el.top.querySelector(".drop.share [role=status]").textContent = "Press Ctrl+C or ⌘C to copy the link."; }
  }
  async downloadZip() {
    const s = this.app.world.sessions.get(this.app.selected);
    if (!s || this.packing) return;
    this.packing = true; this.renderShare("Downloading…");
    let note;
    try {
      const r = await packObject(s.id, s.title || s.id, (m) => { const n = this.el.top.querySelector(".drop.share [role=status]"); if (n) n.textContent = m; }, this.credit(s));
      const a = document.createElement("a"), u = URL.createObjectURL(r.blob);
      a.href = u; a.download = r.name; a.click(); setTimeout(() => URL.revokeObjectURL(u), 60000);
      note = `${r.name} ready (${(r.blob.size / 1e6).toFixed(1)} MB).`;
    } catch (e) { note = `Could not make the ZIP: ${e.message || e}`; }
    this.packing = false; this.renderShare(note);
  }
  renderMenu() {
    const drop = this.el.top.querySelector(".drop.panels");
    const row = (m) => `<label><input type="checkbox" data-mod="${m.id}" ${this.L.hidden.includes(m.id) ? "" : "checked"}> ${m.title}</label>`;
    const all = [...this.mods.values()].filter((m) => m.dock !== "center"), tech = all.filter((m) => TECH.includes(m.id)), on = tech.some((m) => !this.L.hidden.includes(m.id));
    drop.innerHTML = all.filter((m) => !TECH.includes(m.id)).map(row).join("")
      + `<label class="tech"><input type="checkbox" data-tech ${on ? "checked" : ""}> Technical details</label>` + (on ? tech.map(row).join("") : "")
      + `<button class="btn" data-reset>Reset the layout</button>`;
  }
  /** Focus: the docks out of the way, the centre takes the page. */
  setFocus(on) {
    document.body.classList.toggle("focus", on);
    this.el.top.querySelector("[data-focus]").classList.toggle("on", on);
    this.app.emit("layout");
  }
  /** The centre: the scene, or a module made for it (dock "center"). */
  renderTabs() {
    const cs = [...this.mods.values()].filter((m) => m.dock === "center");
    this.el.top.querySelector(".tabs").innerHTML = cs.length ? [{ id: "scene", title: "Scene" }, ...cs].map((m) =>
      `<button class="tab ${this.center === m.id ? "on" : ""}" data-tab="${m.id}">${m.title}</button>`).join("") : "";
  }
  setCenter(id) {
    if (this.center === id) return;
    const prev = this.center;
    this.center = id;
    document.getElementById("stage").hidden = id !== "scene";
    for (const m of this.mods.values()) {
      if (m.dock !== "center") continue;
      let box = this.el.center.querySelector(`.centre[data-mod="${m.id}"]`);
      if (m.id === id && !box) {
        box = document.createElement("div"); box.className = "centre"; box.dataset.mod = m.id;
        this.el.center.append(box); m.mount(box); this.bodies.set(m.id, box);
      }
      if (box) box.hidden = m.id !== id;
    }
    this.renderTabs();
    if (id !== "scene") document.getElementById("picker").hidden = true;
    this.app.emit("center", { id, prev });
  }

  render() {
    for (const d of DOCKS) {
      const host = this.el[d], ids = this.L.docks[d].filter((id) => !this.L.hidden.includes(id));
      for (const sec of [...host.querySelectorAll(":scope > .mod")]) if (!ids.includes(sec.dataset.mod)) { sec.remove(); this.bodies.delete(sec.dataset.mod); this.mods.get(sec.dataset.mod)?.unmount?.(); }
      for (const id of ids) {
        const m = this.mods.get(id);
        let sec = host.querySelector(`:scope > .mod[data-mod="${id}"]`);
        if (!sec) {
          sec = document.createElement("section");
          sec.className = "mod"; sec.dataset.mod = id;
          sec.innerHTML = `<header><button class="title" data-fold>${m.title}</button><span class="acts">${DOCKS.filter((x) => x !== d).map((x) =>
            `<button data-move="${x}" title="Move to the ${x}">${MOVE[x]}</button>`).join("")}<button data-hide title="Hide (Panels menu brings it back)">✕</button></span></header><div class="body"></div>`;
          sec.querySelector("header").addEventListener("click", (e) => this.onHeader(e, id));
          const body = sec.querySelector(".body");
          m.mount(body);
          this.bodies.set(id, body);
        }
        sec.classList.toggle("folded", this.L.folded.includes(id));
        host.append(sec);            // keeps the order
      }
      host.hidden = !ids.length;
      if (this.splits?.[d]) this.splits[d].hidden = !ids.length;
      document.body.style.setProperty(`--${d}`, ids.length ? `${this.L.size[d]}px` : "0px");
    }
    this.app.emit("layout");
  }
  onHeader(e, id) {
    const b = e.target.closest("button"); if (!b) return;
    if ("fold" in b.dataset) {
      const f = this.L.folded;
      this.L.folded = f.includes(id) ? f.filter((x) => x !== id) : [...f, id];
      this.save(); this.render();
      if (!this.L.folded.includes(id)) this.mods.get(id).update?.("select");
      return;
    }
    if ("hide" in b.dataset) { this.show(id, false); return; }
    if (b.dataset.move) {
      for (const d of DOCKS) this.L.docks[d] = this.L.docks[d].filter((x) => x !== id);
      this.L.docks[b.dataset.move].push(id);
      const sec = document.querySelector(`.mod[data-mod="${id}"]`); sec?.remove(); this.bodies.delete(id);
      this.save(); this.render();
      this.mods.get(id).update?.("select");
    }
  }
  /** Drag the inner edge of a dock to resize it. */
  splitter(d) {
    const h = document.createElement("div");
    h.className = `split split-${d}`;
    document.body.append(h);
    this.splits ||= {}; this.splits[d] = h;
    h.hidden = this.el[d].hidden;
    h.addEventListener("pointerdown", (e) => {
      e.preventDefault(); h.setPointerCapture(e.pointerId);
      const x0 = e.clientX, y0 = e.clientY, s0 = this.L.size[d];
      const mv = (ev) => {
        const v = d === "left" ? s0 + ev.clientX - x0 : d === "right" ? s0 - (ev.clientX - x0) : s0 - (ev.clientY - y0);
        this.L.size[d] = Math.round(Math.min(Math.max(v, d === "bottom" ? 90 : 200), d === "bottom" ? innerHeight * 0.7 : innerWidth * 0.5));
        document.body.style.setProperty(`--${d}`, `${this.L.size[d]}px`);
      };
      const up = () => { h.removeEventListener("pointermove", mv); this.save(); };
      h.addEventListener("pointermove", mv);
      h.addEventListener("pointerup", up, { once: true });
    });
  }
  save() { if (this.keep) try { localStorage.setItem(KEY, JSON.stringify(this.L)); } catch { /* private mode */ } }
}

function load() { try { return JSON.parse(localStorage.getItem(KEY) || "null"); } catch { return null; } }
