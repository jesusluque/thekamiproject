// Connections: the selected object's ports and every link in the world, with what each receiver makes of it.
import { esc, linkLine } from "../hud.js";

export default (app) => {
  const m = {
    id: "connections", title: "Connections", dock: "right",
    mount(el) { m.el = el; m.render(); },
    update(what) { if (["world", "select", "call", "tick"].includes(what)) m.render(); },
    render() {
      if (!m.el) return;
      const s = app.world.sessions.get(app.selected), ports = Object.values(s?.ports || {}), L = app.world.links;
      const h = (ports.length ? ports.map((p) => `<p class="port"><code>${esc(s.id)}.${esc(p.name)}</code> ${p.direction === "in" ? "input" : "output"} · ${esc(p.kind)}</p>`).join("") : `<p class="note">${s ? "This object has no ports." : "No object yet."}</p>`)
        + (L.length ? L.map((l) => `<p class="link">${esc(linkLine(app.world, l))}</p>`).join("") : "");
      if (h !== m.last) { m.el.innerHTML = h; m.last = h; }
    },
  };
  return m;
};
