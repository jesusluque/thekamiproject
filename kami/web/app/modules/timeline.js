// Timeline: the world's recent history (the last two minutes live). Pause or speed up the clock, drag over the bar to
// look at any past frame (the scene, the controls and the plots follow), every action marked; "Now" comes back.
export default (app) => {
  const SPEEDS = [0.25, 0.5, 1, 2, 4];
  const m = {
    id: "timeline", title: "Timeline", dock: "bottom",
    mount(el) {
      m.el = el;
      el.innerHTML = `<div class="tl-bar">
          <button class="btn" data-pause title="Pause or run the clock (live)">⏸</button>
          <select data-speed title="How fast the clock runs (live)">${SPEEDS.map((s) => `<option value="${s}" ${s === app.speed ? "selected" : ""}>×${s}</option>`).join("")}</select>
          <button class="btn" data-now hidden>Now</button>
          <span class="tl-t"></span></div>
        <canvas class="tl" height="44"></canvas>`;
      m.cv = el.querySelector("canvas");
      el.addEventListener("click", (e) => {
        if (e.target.closest("[data-pause]")) app.setPaused(!app.paused);
        else if (e.target.closest("[data-now]")) app.toNow();
      });
      el.querySelector("[data-speed]").addEventListener("change", (e) => { app.speed = +e.target.value; });
      const at = (e) => {
        const r = m.cv.getBoundingClientRect(), H = app.world.history, n = H.length;
        if (n < 2) return;
        app.scrub(Math.round(Math.min(Math.max((e.clientX - r.left) / r.width, 0), 1) * (n - 1)));
      };
      m.cv.addEventListener("pointerdown", (e) => { m.cv.setPointerCapture(e.pointerId); m.drag = true; at(e); });
      m.cv.addEventListener("pointermove", (e) => { if (m.drag) at(e); });
      m.cv.addEventListener("pointerup", () => { m.drag = false; });
      m.draw();
    },
    update(what) { if (["tick", "frame", "call", "log", "world", "live", "layout", "paused"].includes(what)) m.draw(); },
    draw() {
      if (!m.el) return;
      const H = app.world.history, n = H.length, past = app.past;
      const cv = m.cv, W = (cv.width = Math.max(100, cv.clientWidth)), Hh = cv.height, g = cv.getContext("2d");
      g.clearRect(0, 0, W, Hh);
      g.fillStyle = "#1b1f27"; g.fillRect(0, 14, W, 16);
      const t0 = n ? H[0].t : 0, t1 = n ? (past ? past.t1 : H[n - 1].t) : 0, span = Math.max(t1 - t0, 1e-6);
      const x = (t) => ((t - t0) / span) * (W - 1);
      g.fillStyle = "#f2b33d";
      for (const e of app.log) if (e.t >= t0 && e.t <= t1) g.fillRect(Math.round(x(e.t)), e.kind === "read" ? 22 : 10, 2, e.kind === "read" ? 8 : 12);
      const cur = past ? H[past.i]?.t ?? t1 : t1;
      g.fillStyle = past ? "#9fd3ff" : "#e9e7e2"; g.fillRect(Math.round(x(cur)) - 1, 4, 3, 36);
      g.fillStyle = "#8b919c"; g.font = "11px ui-monospace, Menlo, monospace";
      g.fillText(`${t0.toFixed(1)} s`, 2, 42); const s1 = `${t1.toFixed(1)} s`; g.fillText(s1, W - g.measureText(s1).width - 2, 42);
      m.el.querySelector("[data-now]").hidden = !past;
      const pb = m.el.querySelector("[data-pause]"); pb.textContent = app.paused ? "▶" : "⏸"; pb.disabled = !app.live;
      m.el.querySelector("[data-speed]").disabled = !app.live;
      m.el.querySelector(".tl-t").textContent = past ? `looking at ${cur.toFixed(2)} s (${(cur - t1).toFixed(2)} s) · drag, or Now to come back`
        : `t = ${t1.toFixed(2)} s${app.live ? (app.paused ? " · paused" : app.speed !== 1 ? ` · ×${app.speed}` : " · live") : ""}${n ? ` · ${n} frames kept` : ""}`;
    },
  };
  return m;
};
