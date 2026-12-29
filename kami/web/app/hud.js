// The overlay on the stage: each object's own sentence (twin:doc:readout), the links, the clock and the last action.
export const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

export function linkLine(world, l) {
  const v = world.inView(l.dst, l.dport);
  const what = v.receiving ? "receiving" + (v.shows ? ` “${v.shows.join(" / ")}”` : "") : `not receiving (${v.why})`;
  return `${l.src.id}.${l.sport.name} → ${l.dst.id}.${l.dport.name}: ${what}`;
}

export function renderHud(root, world, act, rate = null) {
  root.querySelector(".hud-objs").innerHTML = [...world.sessions.values()].map((s) =>
    `<p class="hud-obj"><b>${esc(s.title)}</b> ${esc(s.readoutBoth().en.join(" "))}</p>`).join("");
  root.querySelector(".hud-links").innerHTML = world.links.map((l) => `<p class="hud-link">${esc(linkLine(world, l))}</p>`).join("");
  root.querySelector(".hud-t").textContent = `t = ${world.t.toFixed(2)} s` + (rate === null ? "" : rate > 0.97 ? " · live" : ` · live ×${rate.toFixed(2)}`);
  const a = root.querySelector(".hud-act");
  a.textContent = act; a.classList.toggle("on", !!act);
}
