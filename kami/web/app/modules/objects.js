// Objects: the loaded twins (pick one to work on) and the gallery of flexo's packages to add more.
import { esc } from "../hud.js";

export default (app) => {
  const picker = document.getElementById("picker"), $ = (q) => picker.querySelector(q);
  // Two sets: kami's own objects (/api/twins) and NVIDIA's SimReady ones (/api/twins?set=simready: thousands, so they are
  // asked for when the picker opens and drawn PAGE at a time). A site without the second set shows no tabs.
  const PAGE = 120, BIG = 20;                        // cards at a time; MB from which a second click is asked for
  let set = "", group = "", shown = PAGE, ask = null, simready = null;
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const more = () => simready ??= fetch("/api/twins?set=simready").then((r) => (r.ok ? r.json() : [])).catch(() => [])
    .then((l) => { m.simready = l.filter((t) => t.id.startsWith("simready_")); if (!picker.hidden) m.renderPicker(); });
  const m = {
    id: "objects", title: "Objects", dock: "left", simready: [],
    mount(el) {
      m.el = el;
      el.addEventListener("click", (e) => {
        const x = e.target.closest("[data-close]");
        if (x) { if (!app.busy) app.close(x.dataset.close); return; }
        if (e.target.closest("[data-clear-all]")) { if (!app.busy) app.clear(); return; }
        const b = e.target.closest("button"); if (!b) return;
        if (b.dataset.sel) app.select(b.dataset.sel);
        else if ("openPicker" in b.dataset) m.openPicker();
      });
      m.render();
    },
    update(what) { if (what === "world" || what === "select") m.render(); },
    render() {
      if (!m.el) return;
      m.el.innerHTML = `<div class="chips">${[...app.world.sessions.values()].map((x) =>
        `<span class="chipx"><button class="chip ${x.id === app.selected ? "on" : ""}" data-sel="${x.id}" title="${esc(x.id)}">${esc(x.title || x.id)}</button><button class="x" data-close="${x.id}" title="Take ${esc(x.title || x.id)} out of the scene (its links go)" aria-label="Remove ${esc(x.title || x.id)}">×</button></span>`).join("")}
        <button class="chip add" data-open-picker>+ Add</button>${app.world.sessions.size > 1 ? `<button class="chip clear" data-clear-all title="Take every object out of the scene">Clear</button>` : ""}</div>`;
    },
    openPicker() { picker.hidden = false; ask = null; more(); m.renderPicker(); $("input").focus(); },
    closePicker() { picker.hidden = true; },
    renderPicker() {
      const q = picker.querySelector("input").value.trim().toLowerCase();
      const loaded = new Set(app.world.sessions.keys());
      const all = set ? m.simready : app.available, words = q.split(/\s+/).filter(Boolean);
      const works = all.some((t) => t.controls) && $(".works input").checked;      // the same browser for both sets: kind, "with controls", name, size
      const hit = all.filter((t) => { if (works && !t.controls) return false; const s = `${t.id} ${t.name || ""}`.toLowerCase(); return words.every((w) => s.includes(w)); });
      const groups = new Map();
      for (const t of hit) if (t.group) groups.set(t.group, (groups.get(t.group) || 0) + 1);
      const list = group ? hit.filter((t) => t.group === group) : hit;
      $(".sets").hidden = !m.simready.length;
      for (const b of picker.querySelectorAll("[data-set]")) b.setAttribute("aria-selected", String(b.dataset.set === set));
      $(".credit").hidden = !set; $(".group").hidden = !groups.size; $(".works").hidden = !all.some((t) => t.controls);
      const nc = all.filter((t) => t.controls).length;      // how many move, of how many: the rest only stand there
      $(".works").lastChild.textContent = ` With controls (${nc.toLocaleString("en")} of ${all.length.toLocaleString("en")})`;
      if (groups.size) $(".group").innerHTML = `<option value="">Every kind (${hit.length})</option>` + [...new Set(all.map((t) => t.group).filter(Boolean))].sort()
        .map((g) => `<option value="${esc(g)}" ${g === group ? "selected" : ""}>${esc(cap(g))} (${groups.get(g) || 0})</option>`).join("");
      $(".count").textContent = `${list.length} object${list.length === 1 ? "" : "s"}`;
      picker.querySelector(".grid").innerHTML = list.length ? list.slice(0, shown).map((t) => `<button class="card ${loaded.has(t.id) ? "loaded" : ""} ${ask === t.id ? "ask" : ""}" title="${esc(t.id)}" data-pick="${t.id}">
        ${t.hero ? `<img loading="lazy" src="/thumb/${t.id}.jpg" alt="">` : `<span class="noimg"></span>`}
        <span class="name">${esc(t.name || t.id)}</span><span class="size">${ask === t.id ? `${t.mb} MB to download: click again to open` : `${esc(cap(t.group || ""))}${t.group ? " · " : ""}${t.mb ?? t.usda_mb} MB${t.controls ? ` · ${t.controls} control${t.controls === 1 ? "" : "s"}` : ""}${loaded.has(t.id) ? " · in the scene" : ""}`}</span></button>`).join("")
          + (list.length > shown ? `<button class="more" type="button" data-more>Show more (${list.length - shown} left)</button>` : "")
        : `<p class="empty">${app.available.length ? "No object matches." : "Loading the list…"}</p>`;
      picker.querySelector(".close").hidden = !loaded.size;
    },
  };
  picker.addEventListener("click", (e) => {
    if (e.target.closest(".close") || e.target === picker) { if (app.world.sessions.size) m.closePicker(); return; }
    const tab = e.target.closest("[data-set]");
    if (tab) { set = tab.dataset.set; group = ""; shown = PAGE; ask = null; $(".grid").scrollTop = 0; m.renderPicker(); return; }
    if (e.target.closest("[data-more]")) { const y = $(".grid").scrollTop; shown += PAGE; m.renderPicker(); $(".grid").scrollTop = y; return; }
    const c = e.target.closest("[data-pick]"); if (!c) return;
    const t = set && m.simready.find((x) => x.id === c.dataset.pick);
    if (t && t.mb > BIG && ask !== t.id && !app.world.sessions.has(t.id)) { ask = t.id; const y = $(".grid").scrollTop; m.renderPicker(); $(".grid").scrollTop = y; return; }
    m.closePicker();
    app.open(c.dataset.pick, true);
  });
  $("input").addEventListener("input", () => { shown = PAGE; ask = null; m.renderPicker(); });
  $(".works input").addEventListener("change", () => { shown = PAGE; ask = null; $(".grid").scrollTop = 0; m.renderPicker(); });
  $(".group").addEventListener("change", (e) => { group = e.target.value; shown = PAGE; ask = null; $(".grid").scrollTop = 0; m.renderPicker(); });
  addEventListener("keydown", (e) => { if (e.key === "Escape" && !picker.hidden && app.world.sessions.size) m.closePicker(); });
  app.picker = m;
  return m;
};
