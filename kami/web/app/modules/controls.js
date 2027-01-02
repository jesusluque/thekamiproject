// Controls: the selected object as a person meets it. Its name, live or not, its physics, its standard state, then its
// controls: push buttons as a keypad, the rest as switches and sliders. Every widget makes a real tool call (or, live,
// moves the control as the hand does).
import { esc } from "../hud.js";
import { controlName, physicsNote } from "../names.js";
import { controlsOf } from "/core/touch.js";

const num = (v) => +(+v).toFixed(4);

/** The object's standard predicates now: "on · open 0.5 · 21.3 °C". */
export function compatLine(s) {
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

/** Seconds a key has to be held for its long press, as its description says ("hold 2 s with the phone off"); 0 = none. */
export const holdOf = (c) => Math.max(0, ...[...String(c.desc || "").matchAll(/\bhold ~?(\d+(?:\.\d+)?) s\b/gi)].map((x) => +x[1]));
/** A power key that only answers a long press while the object is off. */
const holdsOn = (s, c) => /\bhold ~?[\d.]+ s (with the \w+ off|to switch on)/i.test(c.desc || "") && s.compat && s.compatValues().values.toggled_on === false;

export default (app) => {
  const tool = (s, c) => s.manifest.tools.find((t) => t._meta?.["twin/control"] === c.id);
  const m = {
    id: "controls", title: "Controls", dock: "right",
    mount(el) { m.el = el; m.wire(el); m.render(); },
    wire(el) {
      el.addEventListener("click", (e) => m.onClick(e));
      el.addEventListener("input", (e) => m.onInput(e));
      el.addEventListener("change", (e) => m.onChange(e));
      el.addEventListener("pointerdown", (e) => { const r = e.target.closest?.("[data-c]"); if (r) app.emit("part", { id: el === m.card ? m.touched?.id : app.selected, cid: r.dataset.c }); m.onHold(e, 1); });
      for (const ev of ["pointerup", "pointerleave", "pointercancel"]) el.addEventListener(ev, (e) => m.onHold(e, 0), true);
    },
    update(what, d) {
      if (what === "pick") { m.touch(d); return; }
      if (what === "world" || (what === "select" && m.touched && m.touched.id !== app.selected)) m.touch(null);
      if (["world", "select", "busy", "call", "live"].includes(what)) { m.render(); m.renderCard(); }
      else if (what === "tick") m.liveValues();
      else if (what === "frame" && d?.C) m.showValues(d.C, d.i);
    },
    render() {
      if (!m.el) return;
      const s = app.world.sessions.get(app.selected);
      if (!s) { m.el.innerHTML = `<p class="note">Add an object to see its controls.</p>`; return; }
      const nb = s.tw.physicsMode === "dynamic" ? s.tw.phys.bodyNames.length : 0;
      const cs = s.tw.B.controls.filter((c) => tool(s, c)), keys = cs.filter((c) => tool(s, c)._meta["twin/verb"] === "press" && !(c.range?.[1] > 1)), rest = cs.filter((c) => !keys.includes(c));
      m.el.innerHTML = `<div class="server"><div class="srv"><b>${esc(s.title || s.id)}</b></div>
        <label class="live"><span class="switch"><input type="checkbox" data-live ${app.live ? "checked" : ""}><span></span></span>
          <span>Live <span class="dim">${app.live ? "Hold a button or drag a control: the object responds at once." : "Each action is computed in full, then played back, as an agent's MCP call would be."}</span></span></label>
        <div class="dim phys" title="${nb ? "MuJoCo, the same physics model flexo uses" : ""}">${nb ? `Real physics: ${nb} parts with mass, springs and contacts` : "No physics: the parts follow the controls directly"}${s.tw.physicsNote ? ` · <span title="${esc(s.tw.physicsNote)}">${esc(physicsNote(s.tw.physicsNote))}</span>` : ""}</div>
        ${(s.tw.B.variants?.variants.length || 0) > 1 ? `<label class="finish" title="Factory finishes of this model (the colorway variantSet): same geometry and logic, other colours or materials"><span class="dim">Finish</span>
          <select data-variant>${s.tw.B.variants.variants.map((v) => `<option value="${esc(v.slug)}" ${v.slug === s.tw.variant ? "selected" : ""} title="${esc([v.years, v.confidence && `confidence ${v.confidence}`].filter(Boolean).join(" · "))}">${esc(v.name || v.slug)}</option>`).join("")}</select></label>` : ""}
        ${m.pakRow(s)}
        ${s.compat ? `<div class="dim compat" title="The standard view of this object (OmniGibson / AI2-THOR predicates, twin:compat)">${compatLine(s)}</div>` : ""}
        ${app.busy ? `<div class="busy">Running…</div>` : ""}</div>
        ${keys.length ? `<div class="keys">${keys.map((c) => m.keyButton(s, c, tool(s, c))).join("")}</div>` : ""}
        ${rest.map((c) => m.controlRow(s, c, tool(s, c))).join("")}
        ${cs.length ? "" : `<p class="note">This object has no controls.</p>`}`;
      if (app.busy) for (const b of m.el.querySelectorAll("[data-t]")) b.disabled = true;
      m.mark();
    },
    /** A console with a cartridge slot: the games that fit it. */
    pakRow(s) {
      const slot = app.slotOf?.(s); if (!slot) return "";
      const paks = (app.available || []).filter((x) => /^gb_cart_/.test(x.id));
      if (!paks.length && !m.asked) { m.asked = true; fetch("/api/twins").then((r) => r.json()).then((t) => { app.available ||= t; m.render(); }).catch(() => {}); }
      const name = (x) => { const t = x.id.slice(8).replaceAll("_", " "); return t[0].toUpperCase() + t.slice(1); };
      return `<label class="finish" title="Put a game in the slot. Then switch the console on: with no game its screen stops at a black block, as the real one does"><span class="dim">Game</span>
          <select data-pak><option value="">None</option>${paks.map((x) => `<option value="${esc(x.id)}" ${x.id === slot.id ? "selected" : ""}>${esc(name(x))}</option>`).join("")}</select></label>`;
    },
    /** A part touched in the scene: the controls that move it, on a card over the picture and marked in the list. */
    touch(d) {
      const s = d && app.world.sessions.get(d.id);
      const ids = s ? controlsOf(s.tw, d.body, d.prims).filter((id) => s.ctl[id] && tool(s, s.ctl[id])).slice(0, 4) : [];
      m.touched = ids.length ? { id: d.id, ids } : null;
      m.renderCard();
      m.mark();
      const row = m.touched && m.el?.querySelector(`[data-c="${CSS.escape(ids[0])}"]`), box = row?.closest(".dock");
      if (row && box) {                                  // only the list scrolls, never the page
        const a = row.getBoundingClientRect(), b = box.getBoundingClientRect();
        if (a.top < b.top || a.bottom > b.bottom) for (let x = row.parentElement; x && box.contains(x); x = x.parentElement) if (x.scrollHeight > x.clientHeight + 1 && getComputedStyle(x).overflowY !== "visible") { x.scrollTop += a.top - x.getBoundingClientRect().top - x.clientHeight / 2; break; }
      }
    },
    mark() {
      if (!m.el) return;
      for (const r of m.el.querySelectorAll("[data-c]")) r.classList.toggle("touched", !!m.touched?.ids.includes(r.dataset.c) && m.touched.id === app.selected);
    },
    renderCard() {
      if (!m.card) {
        if (!m.touched) return;
        m.card = document.createElement("div"); m.card.className = "touch-card"; m.card.setAttribute("role", "group"); m.card.setAttribute("aria-label", "Controls of the part you touched");
        document.querySelector("#stage").append(m.card); m.wire(m.card);
        new ResizeObserver(() => document.querySelector("#stage").style.setProperty("--bar", `${m.card.hidden ? 0 : m.card.offsetHeight}px`)).observe(m.card);
        m.card.addEventListener("click", (e) => { if (e.target.closest("[data-close]")) m.touch(null); });
      }
      const s = m.touched && app.world.sessions.get(m.touched.id);
      m.card.hidden = !s;
      if (!s) { m.card.innerHTML = ""; return; }
      m.card.innerHTML = `<button type="button" class="x" data-close aria-label="Close">✕</button>` + m.touched.ids.map((id) => m.controlRow(s, s.ctl[id], tool(s, s.ctl[id]))).join("");
      if (app.busy) for (const b of m.card.querySelectorAll("[data-t]")) b.disabled = true;
    },
    rows() { return [m.el, m.card].flatMap((x) => x ? [...x.querySelectorAll(".ctl[data-c], .key[data-c]")] : []); },
    controlRow(s, c, t) {
      const v = s.ctlAt(c, app.world.t), verb = t._meta["twin/verb"];
      const sc = t.inputSchema?.properties?.value || {};
      const lo = sc.minimum ?? c.range?.[0] ?? 0, hi = sc.maximum ?? c.range?.[1] ?? 1;
      let w;
      if (verb === "press" && c.range?.[1] > 1) w = `<div class="keys nums">${Array.from({ length: c.range[1] }, (_, i) => `<button class="btn key" data-t="${t.name}" data-press="${c.id}" data-v="${i + 1}">${i + 1}</button>`).join("")}</div>`;
      else if (verb === "press") w = `<button class="btn" data-t="${t.name}" data-press="${c.id}">Press</button>${m.holdKey(c, t)}`;
      else if (verb === "toggle") w = `<label class="switch"><input type="checkbox" data-t="${t.name}" data-k="toggle" ${v > 0.5 ? "checked" : ""}><span></span></label>`;
      else w = `<input type="range" min="${lo}" max="${hi}" step="${(hi - lo) / 400}" value="${v}" data-t="${t.name}" data-k="set">
        <input type="number" min="${lo}" max="${hi}" step="any" value="${num(v)}" data-t="${t.name}" data-k="setn">`;
      return `<div class="ctl" data-c="${c.id}"><div class="head"><span class="lab" title="${esc(c.desc || "")}">${esc(controlName(s, c))}</span><span class="val">${num(v)}</span></div>
        <div class="w">${w}</div>${c.desc && (holdOf(c) || c.range?.[1] > 1) ? `<p class="dim say">${esc(c.desc)}</p>` : ""}</div>`;
    },
    /** The long press of a key, as a key of its own: held for as long as it takes. */
    holdKey(c, t) { const n = holdOf(c); return n ? `<button class="btn key wide" data-t="${t.name}" data-press="${c.id}" data-for="${n}" title="${esc(c.desc)}">Hold ${n} s</button>` : ""; },
    /** A push button as a key: down while held (live), or one press call. */
    keyButton(s, c, t) {
      const lab = controlName(s, c);
      return `<button class="btn key${lab.length > 5 ? " wide" : ""}" data-c="${c.id}" data-t="${t.name}" data-press="${c.id}" title="${esc(c.desc || "")}">${esc(lab)}</button>${m.holdKey(c, t)}`;
    },
    onClick(e) {
      const b = e.target.closest("button"); if (!b || app.busy) return;
      if (!b.dataset.t || (app.live && b.dataset.press)) return;
      const s = app.world.get(app.selected), c = s.ctl[b.dataset.press], P = c ? tool(s, c)?.inputSchema?.properties || {} : {}, a = {};
      if (c && b.dataset.v) { app.call(app.selected, "run_script", { script: `0 key ${c.id} ${b.dataset.v}\n0.15 key ${c.id} 0`, settle: 0.5 }); return; }
      const n = c && (+b.dataset.for || (holdsOn(s, c) ? holdOf(c) : 0)); if (n && P.hold_seconds) a.hold_seconds = n + 0.2;
      app.call(app.selected, b.dataset.t, a);
    },
    onHold(e, v) {
      const b = e.target.closest?.("[data-press]");
      if (!app.live || app.busy || !b) return;
      const id = v ? app.selected : m.heldId, s = app.world.sessions.get(id), c = s?.ctl[b.dataset.press]; if (!c) return;
      if (v) {
        const n = +b.dataset.for || (holdsOn(s, c) ? holdOf(c) : 0);
        m.held = b; m.heldId = id; m.until = app.world.t + (n ? n + 0.2 : 0.1);      // a quick tap still lasts 0.1 s: never lost between two frames
        b.classList.add("down");
      } else if (m.held !== b) return;
      else { m.held = null; b.classList.remove("down"); }
      if (!v && m.until > app.world.t) { m.late = { id, cid: c.id, at: m.until }; return; }      // a long press goes on by itself
      if (v && m.late) { if (m.late.cid !== c.id || m.late.id !== id) app.setControl(m.late.id, m.late.cid, 0); m.late = null; }
      app.setControl(id, c.id, v ? +b.dataset.v || 1 : 0);
    },
    onInput(e) {
      const f = e.target;
      if (app.live && f.dataset.k === "set" && !app.busy) {
        const cid = f.closest(".ctl")?.dataset.c;
        if (cid) app.setControl(app.selected, cid, +f.value);
      }
    },
    onChange(e) {
      const f = e.target;
      if (f.matches("[data-live]")) { app.setLive(f.checked); return; }
      if (f.matches("[data-pak]")) { f.disabled = true; app.insertPak(app.selected, f.value || null).catch((x) => { console.warn(x.message); m.render(); }); return; }
      if (f.matches("[data-variant]")) { if (!app.busy) app.call(app.selected, "set_variant", { name: f.value }); return; }
      if (app.live && f.dataset.t && !app.busy) {
        const cid = f.closest(".ctl")?.dataset.c, c = cid && app.world.get(app.selected).ctl[cid];
        if (c && f.dataset.k === "toggle") { app.setControl(app.selected, cid, f.checked ? Math.max(...c.range) : Math.min(...c.range)); return; }
        if (c && f.dataset.k === "setn") { app.setControl(app.selected, cid, Math.min(Math.max(+f.value, Math.min(...c.range)), Math.max(...c.range))); return; }
        if (f.dataset.k === "set") {      // a finger on the glass is lifted when the slider is let go
          const id = app.selected;
          if (c && /^finger position/i.test(c.desc || "")) setTimeout(() => { if (app.world.sessions.has(id) && document.activeElement?.matches?.(":active") !== true) { f.blur(); app.setControl(id, cid, Math.min(...c.range)); } }, 400);
          return;
        }
      }
      if (app.busy || !f.dataset.t) return;
      if (f.dataset.k === "toggle") app.call(app.selected, f.dataset.t, { on: f.checked });
      else if (f.dataset.k === "set" || f.dataset.k === "setn") app.call(app.selected, f.dataset.t, { value: +f.value, over: 0.3 });
    },
    /** Live: the values as the clock carries them (no re-render: a slider being dragged stays in the hand). */
    liveValues() {
      if (m.late && app.world.t >= m.late.at) { const l = m.late; m.late = null; if (app.world.sessions.has(l.id)) app.setControl(l.id, l.cid, 0); }
      const s = app.world.sessions.get(app.selected);
      if (!s || !m.el) return;
      const cl = m.el.querySelector(".compat");
      if (cl && s.compat) cl.textContent = compatLine(s);
      for (const row of m.rows()) {
        const c = s.ctl[row.dataset.c]; if (!c) continue;
        const v = s.ctlAt(c, app.world.t);
        if (row.matches(".key")) { if (row !== m.held) row.classList.toggle("down", v > 0.5); continue; }
        row.querySelector(".val").textContent = num(v);
        const r = row.querySelector('[data-k="set"]'), n = row.querySelector('[data-k="setn"]'), cb = row.querySelector('[data-k="toggle"]');
        if (r && document.activeElement !== r) r.value = v;
        if (n && document.activeElement !== n) n.value = num(v);
        if (cb) cb.checked = v > 0.5;
      }
    },
    /** The control values of frame i of a recorded timeline C {control: [v]}. */
    showValues(C, i) {
      if (!m.el) return;
      for (const row of m.rows()) {
        const v = C[row.dataset.c]?.[i]; if (v === undefined) continue;
        if (row.matches(".key")) { row.classList.toggle("down", v > 0.5); continue; }
        row.querySelector(".val").textContent = num(v);
        const r = row.querySelector('[data-k="set"]'), n = row.querySelector('[data-k="setn"]'), cb = row.querySelector('[data-k="toggle"]');
        if (r) r.value = v; if (n) n.value = num(v); if (cb) cb.checked = v > 0.5;
      }
    },
    /** Films: highlight a control tool's widget. */
    point(t, args = {}) {
      if (!m.el) return false;
      const box = m.el.querySelector(`[data-t="${t}"]`)?.closest(".ctl, .key");
      if (!box) return false;
      const r = box.querySelector('[data-k="set"]'), n = box.querySelector('[data-k="setn"]'), cb = box.querySelector('[data-k="toggle"]');
      if (args.value !== undefined && r) { r.value = args.value; n.value = args.value; }
      if (cb && args.on !== undefined) cb.checked = args.on;
      return box;
    },
  };
  return m;
};
