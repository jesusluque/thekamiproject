// Objects: the loaded twins (pick one to work on) and the gallery of flexo's packages to add more.
import { esc } from "../hud.js";

export default (app) => {
  const picker = document.getElementById("picker");
  const m = {
    id: "objects", title: "Objects", dock: "left",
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
    openPicker() { picker.hidden = false; m.renderPicker(); picker.querySelector("input").focus(); },
    closePicker() { picker.hidden = true; },
    renderPicker() {
      const q = picker.querySelector("input").value.trim().toLowerCase();
      const loaded = new Set(app.world.sessions.keys());
      const list = app.available.filter((t) => !q || t.id.includes(q));
      picker.querySelector(".grid").innerHTML = list.length ? list.map((t) => `<button class="card ${loaded.has(t.id) ? "loaded" : ""}" data-pick="${t.id}">
        ${t.hero ? `<img loading="lazy" src="/thumb/${t.id}.jpg" alt="">` : `<span class="noimg"></span>`}
        <span class="name">${esc(t.id)}</span><span class="size">${t.usda_mb} MB${loaded.has(t.id) ? " · in the scene" : ""}</span></button>`).join("")
        : `<p class="empty">${app.available.length ? "No object matches." : "Loading the list…"}</p>`;
      picker.querySelector(".close").hidden = !loaded.size;
    },
  };
  picker.addEventListener("click", (e) => {
    if (e.target.closest(".close") || e.target === picker) { if (app.world.sessions.size) m.closePicker(); return; }
    const c = e.target.closest("[data-pick]"); if (!c) return;
    m.closePicker();
    app.open(c.dataset.pick, true);
  });
  picker.querySelector("input").addEventListener("input", () => m.renderPicker());
  addEventListener("keydown", (e) => { if (e.key === "Escape" && !picker.hidden && app.world.sessions.size) m.closePicker(); });
  app.picker = m;
  return m;
};
