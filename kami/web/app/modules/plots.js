// Plots: how chosen states change over the kept history, one small graph each with its unit and range. Pin a state
// from the list; the pins are kept per object in the browser.
import { esc } from "../hud.js";

const KEY = "kami.pins.v1";
const fmt = (v) => { const a = Math.abs(v); return a >= 1e5 || (a > 0 && a < 1e-3) ? v.toExponential(2) : String(+v.toFixed(3)); };

export default (app) => {
  let pins = (() => { try { return JSON.parse(localStorage.getItem(KEY) || "null"); } catch { return null; } })() || {};
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(pins)); } catch { /* private mode */ } };
  const m = {
    id: "plots", title: "Plots", dock: "bottom",
    mount(el) {
      m.el = el;
      el.addEventListener("change", (e) => {
        const f = e.target.closest("[data-pin]"); if (!f || !f.value) return;
        const id = app.selected; (pins[id] ||= []).push(f.value); save(); m.render();
      });
      el.addEventListener("click", (e) => {
        const b = e.target.closest("[data-unpin]"); if (!b) return;
        const id = app.selected; pins[id] = (pins[id] || []).filter((x) => x !== b.dataset.unpin); save(); m.render();
      });
      m.render();
    },
    update(what) {
      if (["world", "select"].includes(what)) m.render();
      else if (["tick", "frame", "call", "layout"].includes(what)) m.draw();
    },
    list(s) {
      if (!pins[s.id]) {       // a first look: a few states with units (the ones that tell the story)
        const st = s.tw.B.states;
        const rank = (x) => (x.unit && x.unit !== "bool" ? 0 : x.unit === "bool" ? 2 : 1);
        pins[s.id] = [...st].sort((a, b) => rank(a) - rank(b)).slice(0, 3).map((x) => x.id);
      }
      return pins[s.id].filter((k) => s.tw.B.states.some((x) => x.id === k));
    },
    render() {
      if (!m.el) return;
      const s = app.world.sessions.get(app.selected);
      if (!s) { m.el.innerHTML = `<p class="note">No object yet.</p>`; return; }
      const ps = m.list(s), free = s.tw.B.states.filter((x) => !ps.includes(x.id));
      m.el.innerHTML = `<div class="plots">${ps.map((k) => {
        const d = s.tw.B.states.find((x) => x.id === k);
        return `<div class="plot" data-k="${esc(k)}"><div class="ph"><span title="${esc(d.desc || "")}">${esc(k)}</span><b class="pv"></b><button class="x" data-unpin="${esc(k)}" title="Unpin">✕</button></div><canvas height="54"></canvas></div>`;
      }).join("")}</div>
        <select data-pin><option value="">+ Pin a state of ${esc(s.title || s.id)}…</option>${free.map((x) => `<option value="${esc(x.id)}">${esc(x.id)}${x.unit ? ` (${esc(x.unit)})` : ""}</option>`).join("")}</select>`;
      m.draw();
    },
    draw() {
      const s = app.world.sessions.get(app.selected);
      if (!m.el || !s) return;
      const H = app.world.history, n = H.length, past = app.past;
      for (const box of m.el.querySelectorAll(".plot")) {
        const k = box.dataset.k, d = s.tw.B.states.find((x) => x.id === k), cv = box.querySelector("canvas");
        const W = (cv.width = Math.max(60, cv.clientWidth)), Hh = cv.height, g = cv.getContext("2d");
        const val = (i) => Number(H[i]?.tw[s.id]?.X[k]);
        let lo = Infinity, hi = -Infinity;
        for (let i = 0; i < n; i++) { const v = val(i); if (Number.isFinite(v)) { lo = Math.min(lo, v); hi = Math.max(hi, v); } }
        if (d.min !== null && d.min !== undefined && d.max !== null && d.max !== undefined && hi - lo < 1e-9) { lo = Math.min(lo, d.min); hi = Math.max(hi, d.max); }
        if (!(hi > lo)) { hi = (Number.isFinite(lo) ? lo : 0) + 1; lo = hi - 2; }
        g.clearRect(0, 0, W, Hh);
        g.strokeStyle = "#d0021b"; g.lineWidth = 1.5; g.beginPath();
        const step = Math.max(1, Math.floor(n / W));
        for (let i = 0; i < n; i += step) {
          const v = val(i); if (!Number.isFinite(v)) continue;
          const X = (i / Math.max(n - 1, 1)) * (W - 1), Y = Hh - 4 - ((v - lo) / (hi - lo)) * (Hh - 8);
          i ? g.lineTo(X, Y) : g.moveTo(X, Y);
        }
        g.stroke();
        g.fillStyle = "#8a8a8a"; g.font = "10px ui-monospace, Menlo, monospace";
        g.fillText(fmt(hi), 2, 10); g.fillText(fmt(lo), 2, Hh - 2);
        const at = past ? past.i : n - 1;
        if (past) { g.fillStyle = "#ffffff"; g.fillRect(Math.round((at / Math.max(n - 1, 1)) * (W - 1)), 0, 2, Hh); }
        const v = past ? val(at) : Number(s.tw.S[k]);
        box.querySelector(".pv").textContent = Number.isFinite(v) ? `${fmt(v)}${d.unit ? " " + d.unit : ""}` : "";
      }
    },
  };
  return m;
};
