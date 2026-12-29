// Log: what happened, in words and in order: every action (yours, an agent's, a script's), and every time an object's
// own sentence changed. Click a line to look at that moment on the timeline.
import { esc } from "../hud.js";

export default (app) => {
  const m = {
    id: "log", title: "Log", dock: "bottom",
    mount(el) {
      m.el = el;
      el.addEventListener("click", (e) => {
        if (e.target.closest("[data-clear]")) { app.log.length = 0; m.render(); app.emit("log"); return; }
        const li = e.target.closest("[data-t]"); if (!li) return;
        const t = +li.dataset.t, H = app.world.history;
        let i = H.findIndex((h) => h.t >= t - 1e-9);
        if (i < 0) return;
        app.scrub(i);
      });
      m.render();
    },
    update(what) { if (what === "log" || what === "world") m.render(); },
    render() {
      if (!m.el) return;
      const L = app.log.slice(-300).reverse();
      m.el.innerHTML = `<div class="log-bar"><span class="dim">${app.log.length} events</span><button class="btn" data-clear>Clear</button></div>
        <ol class="log">${L.map((e) => `<li class="${e.kind}" data-t="${e.t}" title="Look at this moment"><span class="lt">${e.t.toFixed(2)} s</span>
          <span class="lo">${esc(e.title || e.id)}</span> ${esc(e.text)}${e.detail ? `<span class="ld">${esc(e.detail)}</span>` : ""}</li>`).join("")}</ol>
        ${L.length ? "" : `<p class="note">Operate an object: each action and what it caused appears here.</p>`}`;
    },
  };
  return m;
};
