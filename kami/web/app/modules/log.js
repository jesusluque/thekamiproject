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
      // the list is painted again many times a second: not under a finger that is about to click a line
      el.addEventListener("pointerdown", () => { m.held = true; });
      for (const ev of ["pointerup", "pointercancel"]) addEventListener(ev, () => { if (m.held) { m.held = false; setTimeout(m.render); } });
      m.render();
    },
    update(what) { if (what === "log" || what === "world") m.render(); },
    render() {
      if (!m.el || m.held) return;
      const L = [...app.log].reverse();                                  // newest first; main.js keeps the last ones only
      const old = m.el.querySelector("ol.log"), top = old?.scrollTop || 0, high = old?.scrollHeight || 0;
      m.el.innerHTML = `<div class="log-bar"><span class="dim">${L.length ? `last ${L.length} event${L.length > 1 ? "s" : ""}` : "no events"}</span><button class="btn" data-clear>Clear</button></div>
        ${L.length ? "" : `<p class="note">Operate an object: each action and what it caused appears here.</p>`}
        <ol class="log">${L.map((e) => `<li class="${e.kind}" data-t="${e.t}" title="Look at this moment"><span class="lt">${e.t.toFixed(2)} s</span>
          <span class="lo">${esc(e.title || e.id)}</span> ${esc(e.text)}${e.detail ? `<span class="ld">${esc(e.detail)}</span>` : ""}</li>`).join("")}</ol>`;
      const ol = m.el.querySelector("ol.log");
      if (top) ol.scrollTop = top + Math.max(0, ol.scrollHeight - high);  // someone reading further down keeps their place
    },
  };
  return m;
};
