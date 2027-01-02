// kami gives 3D objects a soul: flexo's twins in one three.js world, their own logic running live. A person gets the
// scene framed by modules (web/app/shell.js, web/app/modules/*); automation (bin/kami-mcp.mjs, bin/kami-film.mjs)
// drives the same page headless through window.kami.
//
// URL: ?ids=a,b  objects to open · headless  no panel (MCP / films) · w, h  stage size when headless · orbit  film swing
//      modules=a,b  only these panels · layout=reset  forget the saved layout · center=scene|flow  the centre tab
//      flow=<file>.arch  open one of web/flows' examples in the Flow tab · run=1  and run it in the scene
//      live=0  no real-time clock (UI) · physics=auto|kinematic|dynamic · hdri=interior|studio|room · bg=1 blur bgi  HDRI background · ao=1 aoi aor  ambient occlusion · env  light intensity
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { Twin } from "/core/twin.js";
import { World } from "/core/world.js";
import { Sound } from "/core/sound.js";
import { InputError } from "/core/script.js";
import { Stage } from "./stage.js";
import { renderHud } from "./hud.js";
import { Shell } from "./shell.js";
import { MODULES } from "./modules/index.js";
import flowModule from "./modules/flow.js";
import { runFlowTool } from "./flowtools.js";
import { Fluids } from "./fluid.js";
import { objectTitle, controlName, callText } from "./names.js";
import "./ui.js";

const Q = new URLSearchParams(location.search);
const shared = /^\/o\/([\w-]+)\/?$/.exec(location.pathname)?.[1];      // /o/<id>: one object on its own, with its controls
if (shared) { Q.set("ids", shared); if (!Q.has("modules")) Q.set("modules", "controls"); }
const UI = !Q.has("headless");
const $ = (s) => document.querySelector(s);
const fmt = (v) => { if (Math.abs(v) < 1e-9) v = 0; const a = Math.abs(v); return a >= 1e6 || (a > 0 && a < 0.001) ? v.toExponential(2) : String(Math.round(v * 1000) / 1000); };
const num = (k, d) => (Q.has(k) ? +Q.get(k) : d);

document.body.classList.toggle("ui", UI);
const host = $("#stage");
const size = () => (UI ? [Math.max(200, host.clientWidth), Math.max(150, host.clientHeight)] : [num("w", 1280), num("h", 720)]);
if (!UI) { host.style.width = num("w", 1280) + "px"; host.style.height = num("h", 720) + "px"; }
let [W, H] = size();

const stage = new Stage(host, W, H, {
  hdri: Q.get("hdri") || "interior", env: num("env", 1), bg: Q.get("bg") === "1", blur: num("blur", 0.25), bgi: num("bgi", 0.6),
  // the viewer's studio (light sweep, contact shadow, corners; glow=1 adds a glow): look=classic, or films, keep the dark stage
  ...(UI && Q.get("look") !== "classic" ? { studio: true, glow: Q.get("glow") === "1", ao: Q.get("ao") !== "0" && !(Math.min(screen.width, screen.height) < 700), exposure: num("exposure", 0.75) }
    : { ao: Q.get("ao") === "1" }),
  aoi: num("aoi", 1), aor: num("aor", 0.25) }, num("orbit", 14),
  UI ? Math.min(window.devicePixelRatio || 1, 2) : 1);      // sharp on Retina screens and phones
stage.wide = !UI;
await stage.setHdri(stage.V.hdri);

const world = new World();
// fire, smoke and steam, simulated on the graphics card where the browser has WebGPU (fx=0: the fixed shapes instead)
const small = UI && Math.min(screen.width, screen.height) < 700;
stage.fluids = new Fluids(stage, world, { on: Q.get("fx") !== "0", ...(small ? { grid: 48, px: 256, marches: 48 } : {}), ...(UI ? { adapt: true } : { maxStep: 0.6 }) });
stage.V.fx = stage.fluids.on;
const status = {
  show(msg) { const el = $("#status"); el.className = "status loading"; el.querySelector(".msg").textContent = msg; el.hidden = !msg; },
  error(msg) { const el = $("#status"); el.className = "status error"; el.querySelector(".msg").textContent = msg; el.hidden = false; },
  hide() { $("#status").hidden = true; },
};
$("#status .dismiss").addEventListener("click", () => status.hide());

const LOG_MAX = 50;                       // the log keeps and shows the last ones; the timeline keeps the history itself
const app = {
  world, stage, selected: null, busy: false, last: null, act: "", available: [],
  live: UI && Q.get("live") !== "0",      // real time: the world runs on the wall clock and the controls act as touched
  rate: 1,                                // simulated seconds per wall second, measured (1 = real time)
  speed: 1, paused: false,                // the live clock: how fast it runs, and whether it stands still
  past: null,                             // looking at a past frame: {i, R, t1} (the timeline); null = now
  log: [],                                // what happened: {t, id, title, kind: call|live|read|err, text, detail}
  render() { app.hud(); stage.draw(); },
  hud() {
    if (app.act && UI && app.live && performance.now() - app.actAt > 3500) app.did(null);     // what was just done, not the last thing ever done
    renderHud($("#hud"), world, app.act, app.live ? app.rate : null);
  },
  /** The action shown over the scene: what was just done to object `id` (null = none). */
  did(id, text = "") { app.actOf = id; app.actAt = performance.now(); app.act = id ? `${world.sessions.get(id)?.title || id}: ${text}` : ""; },
  /** Tell the modules what changed (world, select, busy, call, tick, frame, view, log, live, paused). */
  emit(what, data) { shell?.emit(what, data); },
  refresh(what = "world") { app.render(); app.emit(what); },

  /** Load an object into the world (once); select = make it the panel's object. */
  async open(id, select = false) {
    if (world.sessions.has(id)) { if (select) app.select(id); return world.get(id); }
    status.show(`Loading ${id}…`);
    try {
      const tw = await Twin.load(id, (m) => status.show(m), { physics: Q.get("physics") || "auto" });
      let title = id;
      try { const sp = await (await fetch(`/pkg/${id}/spec.json`)).json(); title = String(sp.name || id).split("(")[0].trim(); } catch { /* no spec.json */ }
      tw.onRedraw = () => app.render();        // textures that arrive later (a finish changed) are drawn
      stage.add(tw.group);
      const s = world.add(tw);
      s.title = objectTitle(s, title);
      if (select || !app.selected) app.selected = id;
      app.arrange();
      status.hide();
      app.readouts();
      app.refresh("world");
      return s;
    } catch (e) {
      if (UI) status.error(`Could not open ${id}: ${e.message}`); else status.hide();
      throw e;
    }
  },
  /** Everything in its place: side by side, and what a flow stands on something else (app.stands), there. */
  arrange() {
    const S = world.sessions, on = [];
    for (const [id, q] of Object.entries(app.stands || {})) {
      const s = S.get(id), b = S.get(q.on); if (!s || !b) continue;
      const part = q.part && [...b.tw.byPath].find(([p]) => /\/(Bodies|Env)\//.test(p) && p.split("/").pop() === q.part)?.[1];
      on.push({ group: s.tw.group, on: b.tw.group, part: part || b.tw.group, off: q.off, turn: q.turn });
    }
    stage.layout([...S.values()].map((x) => x.tw.group), on);
    if (!orbit) return;
    const one = S.size === 1 ? [...S.values()][0].tw : null, at = one?.B.view && stage.openOn(one, one.B.view);
    orbit.target.copy(at || stage.ctr); orbit.update(); app.framed(!!at);
  },
  /** Take an object out of the world and free it (its links go; its MuJoCo model and GPU memory are given back).
   *  choose: an emptied scene asks what to add (not when something else is about to fill it, as a flow). */
  close(id, choose = true) {
    if (!world.sessions.has(id)) return false;
    if (app.past) app.toNow?.();
    const s = world.remove(id);
    stage.remove(s.tw.group);
    s.tw.dispose();
    if (app.selected === id) app.selected = world.sessions.keys().next().value ?? null;
    if (app.actOf === id) app.did(null);                    // its last action goes with it
    if (world.sessions.size) { app.arrange(); app.note({ id, title: s.title, kind: "live", text: "taken out of the world" }); }
    else { app.did(null); app.log.length = 0; app.emit("log"); }      // an empty scene starts over: the clock is at 0 again
    app.refresh("world");
    app.emit("select");
    if (UI && choose && !world.sessions.size) app.picker?.openPicker();     // an empty scene: choose what to add, as at the start
    return true;
  },
  /** Every object out of the world (the clock back to 0). */
  clear() { for (const id of [...world.sessions.keys()]) app.close(id); return true; },
  select(id) { app.selected = id; app.emit("select"); },
  /** A line in the log (and a mark on the timeline). */
  note(e) {
    const s = world.sessions.get(e.id);
    const t = +world.t.toFixed(4);
    if (e.kind === "read") {              // a value that keeps running (a clock's hands, a counter): one line, updated
      const same = (x) => x.replace(/\d+/g, "#"), last = app.log.findLast((x) => x.id === e.id);
      if (last?.kind === "read" && t >= last.t && t - last.t < 1.5 && same(last.text) === same(e.text)) { last.text = e.text; last.t = t; app.emit("log"); return; }
    }
    app.log.push({ t, title: s?.title || e.id, ...e });
    if (app.log.length > LOG_MAX) app.log.splice(0, app.log.length - LOG_MAX);
    app.emit("log");
  },
  /** Log every object whose own sentence (twin:doc:readout) changed since the last look. */
  readouts() {
    for (const s of world.sessions.values()) {
      const r = s.readoutBoth().en.join(" ");
      if (s._readout !== undefined && r !== s._readout && r) app.note({ id: s.id, kind: "read", text: r });
      s._readout = r;
    }
  },
  /** Look at frame i of the kept history (the scene, controls and plots follow); the live state is kept aside. */
  scrub(i) {
    if (!world.history.length) return;
    if (!app.past) app.past = { R: world.timeline(0), t1: world.t };
    const ids = [...world.sessions.keys()], R = app.past.R, n = R[ids[0]].T.length;
    i = Math.min(Math.max(i | 0, 0), n - 1);
    app.past.i = i;
    world.showFrame(R, i);
    world.t = R[ids[0]].T[i];
    app.render();
    app.emit("frame", { C: R[app.selected]?.C, i, past: true });
  },
  /** Back from the past to the present. */
  toNow() {
    if (!app.past) return;
    for (const s of world.sessions.values()) s.tw.apply();
    world.t = app.past.t1; app.past = null;
    world.paintScreens();
    clock.reset();
    app.render();
    app.emit("frame", { now: true });
    app.emit("tick");
  },
  setPaused(on) { app.paused = !!on; clock.reset(); app.sound.quiet(); app.emit("paused"); },
  /** Live: a control takes the value now (a hand on it); the clock carries it on. */
  setControl(id, cid, v) {
    const s = world.get(id), c = s.ctl[cid];
    if (!c || world.driven(s).has(cid)) return;
    app.toNow();
    delete s.keys[cid]; s.hold[cid] = v;
    const text = `${controlName(s, c)}${c.kind === "button" ? "" : " → " + fmt(v)}`;
    app.did(id, `${controlName(s, c)}${c.kind === "button" ? (v > 0.5 ? " ↓" : " ↑") : " → " + fmt(v)}`);
    if (c.kind === "button") { if (v > 0.5) app.note({ id, kind: "live", text: `press ${controlName(s, c)}` }); return; }
    const last = app.log.at(-1);        // a slider being dragged: one line, updated
    if (last && last.kind === "live" && last.cid === cid && last.id === id && world.t - last.t < 2) { last.text = text; app.emit("log"); }
    else app.note({ id, kind: "live", cid, text });
  },
  setLive(on) { app.live = !!on; app.toNow(); clock.reset(); app.sound.quiet(); app.emit("live"); },
  setView(o) {
    const hdri = o.hdri; delete o.hdri;
    Object.assign(stage.V, o);
    if ("fx" in o) stage.fluids.setOn(!!o.fx);
    const done = hdri && hdri !== stage.V.hdri ? stage.setHdri(hdri) : Promise.resolve(stage.applyView());
    return done.then(() => { app.render(); app.emit("view"); return { ...stage.V }; });
  },

  /** The free slot of a console in the world for a Game Pak, or the Game Pak in it: {port, from, id}. */
  slotOf(s) {
    const port = Object.values(s?.ports || {}).find((p) => p.direction === "in" && p.emulator_rom); if (!port) return null;
    const l = world.links.find((x) => x.dst === s && x.dport.name === port.name);
    return { port, id: l?.src.id || null };
  },
  /** A Game Pak in the hand: into the console's slot, pushed home (console off: its slide locks the slot). null = taken out. */
  async insertPak(console_, pak) {
    const s = world.get(console_), slot = app.slotOf(s); if (!slot || slot.id === pak) return;
    const wait = (ms) => new Promise((r) => setTimeout(r, ms)), was = app.selected;
    if (s.ctl.power) { app.setControl(console_, "power", 0); if (app.live) await wait(400); else await app.advance(10, null, true); }
    if (slot.id) { world.disconnect(`${console_}.${slot.port.name}`); app.close(slot.id); }
    if (pak) {
      const c = await app.open(pak), out = Object.values(c.ports).find((p) => p.direction === "out" && p.signal === slot.port.signal);
      world.connect(`${pak}.${out.name}`, `${console_}.${slot.port.name}`);
      app.pushHome(c);
      if (!app.live) await app.advance(30, null, true);
      app.note({ id: console_, kind: "live", text: `${c.title || pak} in the slot: switch it on` });
    }
    app.selected = was; app.refresh("world"); app.emit("select");
  },
  /** A cartridge that is connected is in the slot: its INSERT goes to the end (from out). */
  pushHome(c) { const i = c?.ctl.insert; if (i && !(c.ctlAt(i, world.t) > 0)) app.setControl(c.id, "insert", Math.max(...i.range)); },

  /** One tool call: the object's own tools, or the world's port tools. Animated unless `still`. */
  async call(id, name, args = {}, still = false) {
    if (app.busy) return null;
    app.toNow();
    app.busy = true; app.emit("busy");
    const f0 = world.history.length, t0 = +world.t.toFixed(4);
    const label = `${id}.${name}(${JSON.stringify(args)})`, text = callText(world.sessions.get(id), name, args);
    try {
      let r;
      if (name === "twin_ports") r = { objects: world.portsInfo(args.object || null) };
      else if (name === "twin_connect") { r = world.connect(args.from, args.to); const [c, p] = world.portRef(args.from); if (UI && p.rom) app.pushHome(c); }
      else if (name === "twin_disconnect") r = world.disconnect(args.to);
      else if (name === "twin_links") r = links();
      else r = world.get(id).call(name, args);
      app.did(id, text);
      app.last = { call: label, text, ok: true, r };
      const ch = Object.entries(r?.changed || {}).slice(0, 3).map(([k, v]) => `${k} ${fmt(+v.from)} → ${fmt(+v.to)}`).join(" · ");
      app.note({ id, kind: "call", t: t0, text, detail: ch });
      if (!still) await play(Math.max(0, f0 - 1));
      return r;
    } catch (e) {
      app.last = { call: label, text, ok: false, r: String(e.message || e) };
      app.note({ id, kind: "err", t: t0, text: `${text}: ${e.message || e}` });
      throw e;
    } finally {
      app.busy = false; app.readouts(); app.render(); app.emit("busy"); app.emit("call");
    }
  },
};
/** n frames on, played in real time (or not, `still`); `act`: what the person sees as the action being done. */
app.advance = async (n, act = null, still = false) => {
  if (app.busy) return;
  app.toNow();
  app.busy = true; app.emit("busy");
  const f0 = world.history.length;
  try { world.run(n); if (act) { app.act = act; app.actAt = performance.now(); } if (!still) await play(Math.max(0, f0 - 1)); }
  finally { app.busy = false; app.readouts(); app.render(); app.emit("busy"); app.emit("call"); }
};
const links = () => ({ links: world.links.map((l) => ({ ...world.describeLink(l), receiver: world.inView(l.dst, l.dport) })) });

/** The frames a call added, in real time; the scene ends at the present. */
async function play(f0) {
  const n = world.history.length - f0;
  if (n <= 1) return;
  const R = world.timeline(f0), t1 = world.t, ids = [...world.sessions.keys()], t0 = performance.now();
  for (;;) {
    const i = Math.min(n - 1, Math.floor((performance.now() - t0) / 1000 * world.fps));
    world.showFrame(R, i);
    world.t = R[ids[0]].T[i];
    app.render();
    if (i >= n - 1) break;
    await new Promise((r) => requestAnimationFrame(r));
  }
  world.t = t1;
}

// ------------------------------------------------------------------ the real-time clock
// Every display frame the world catches up with the wall clock (whole twin frames, at most MAX_CATCHUP at once: if
// the machine cannot keep up, time slows down instead of piling up). The HUD and the panel's values refresh at 10 Hz.
const MAX_CATCHUP = 4, KEEP = 30 * 120;
// ------------------------------------------------------------------ sound: heard from where the camera is
const ear = new THREE.Vector3();
app.sound = new Sound(world, (s, pos) => {
  const o = (pos && s.tw.byPath.get(`${s.tw.B.root}/${pos}`)) || s.tw.group;
  o.getWorldPosition(ear);
  const d = ear.distanceTo(stage.camera.position); ear.project(stage.camera);
  return { pan: Math.max(-0.8, Math.min(0.8, ear.x * 0.7)) || 0, near: Math.min(Math.max(stage.dist / Math.max(d, 1e-3), 0.3), 1.6) || 1 };
});
if (UI) {
  try { const v = JSON.parse(localStorage.getItem("kami.sound.v1") || "null"); if (v) { app.sound.on = v.on !== false; app.sound.volume = v.volume ?? 0.8; } } catch { /* private mode */ }
  for (const e of ["pointerdown", "pointerup", "keydown"]) addEventListener(e, () => app.sound.start(), { capture: true, passive: true });
  document.addEventListener("visibilitychange", () => { if (document.hidden) app.sound.quiet(); });
}
const clock = {
  acc: 0, last: 0, win: [], uiAt: 0,
  reset() { this.acc = 0; this.last = performance.now(); this.win = []; },
  tick(now) {
    const wall = Math.min((now - this.last) / 1000, 0.25);
    this.last = now;
    if (!app.live || app.busy || app.paused || app.past || !world.sessions.size) return false;
    this.acc += wall * world.fps * app.speed;
    let n = Math.floor(this.acc);
    this.acc -= n;
    if (n > MAX_CATCHUP) { n = MAX_CATCHUP; this.acc = 0; }
    this.win.push([now, n / world.fps, wall]);
    while (this.win.length && now - this.win[0][0] > 1000) this.win.shift();
    if (!n) return false;
    app.sound.live = true; app.sound.speed = app.speed;
    world.run(n);
    app.sound.live = false;
    if (world.history.length > 2 * KEEP) world.history.splice(0, world.history.length - KEEP);
    const sim = this.win.reduce((a, w) => a + w[1], 0), wl = this.win.reduce((a, w) => a + w[2], 0);
    app.rate = wl > 0.3 ? sim / wl / app.speed : 1;
    return true;
  },
};

// ------------------------------------------------------------------ interactive: shell and modules, orbit, resize
let shell = null, orbit = null;
if (UI) {
  shell = new Shell(app, MODULES, Q);
  app.shell = shell;
  if (Q.get("center")) shell.setCenter(Q.get("center"));
  orbit = new OrbitControls(stage.camera, stage.renderer.domElement);
  orbit.enableDamping = true;
  // until the person takes the camera, it goes after parts that move out of the picture and backs away to hold them all
  let mine = false, aim = null, at = 0, lock = null;      // lock: a thing that flies off; the camera travels with it until it stops
  orbit.addEventListener("start", () => { mine = true; });
  app.framed = (still = false) => { mine = still; aim = lock = null; };      // still: a view the object asked for stays
  const follow = (now) => {
    if (mine || !world.sessions.size) return false;
    if (lock || now - at > (aim ? 30 : 100)) {
      at = now;
      const s = stage.spill([...world.sessions.values()].map((x) => x.tw.group));
      if (s.out > 0.98 || (lock && s.ctr)) aim = s;
    }
    if (!aim) return false;
    const cam = stage.camera, off = cam.position.clone().sub(orbit.target), d = off.length(), to = Math.max(aim.dist, d), away = orbit.target.distanceTo(aim.ctr);
    if (away > 0.5 * to && !lock) lock = { p: aim.ctr.clone(), still: 0 };
    if (lock) { lock.still = lock.p.distanceTo(aim.ctr) < 0.002 * to ? lock.still + 1 : 0; lock.p.copy(aim.ctr); if (lock.still > 20) lock = null; }
    if (away + (to - d) < 0.004 * to && !lock) { aim = null; return false; }
    const k = lock ? 1 : 0.12;
    orbit.target.lerp(aim.ctr, k);
    cam.position.copy(orbit.target).addScaledVector(off, (d + (to - d) * 0.12) / d);
    if (cam.far < d * 6) { cam.far = d * 12; cam.updateProjectionMatrix(); }
    return true;
  };
  clock.reset();
  const loop = (now) => {
    const stepped = clock.tick(now), moved = follow(now) | orbit.update();     // the camera after the world: it looks at this frame, not the last
    if (stepped && now - clock.uiAt > 100) {
      clock.uiAt = now;
      app.hud();
      app.readouts();
      app.emit("tick");
    }
    if (!stepped) app.sound.idle();
    if (moved || stepped) stage.draw();
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  new ResizeObserver(() => {
    if (host.hidden) return;
    const [w, h] = size(); if (w === W && h === H) return;
    [W, H] = [w, h]; stage.resize(W, H); app.render();
  }).observe(host);
  fetch("/api/twins").then((r) => r.json()).then((t) => { app.available = t; app.emit("available"); if (!$("#picker").hidden) app.picker?.renderPicker(); });
} else flowModule(app);           // headless: the flow model without its view (kami-mcp's flow_* tools)

// ------------------------------------------------------------------ automation API (MCP server, films)
const wrap = (f) => async (...a) => {
  try { return { ok: true, result: await f(...a) }; }
  catch (e) { return { ok: false, input: e instanceof InputError, error: String(e.message || e) }; }
};
const sess = (id) => world.get(id || app.selected);
let film = null, seg = null;

/** The caption of frame i: the last control change of the second before it. */
function caption(R, i) {
  for (const [id, s] of world.sessions) {
    const C = R[id].C;
    for (let k = i; k > Math.max(0, i - world.fps); k--) {
      for (const c of s.tw.B.controls) {
        const v = C[c.id];
        if (Math.abs(v[k] - v[k - 1]) > 1e-9 && (c.kind !== "button" || v[k] > v[k - 1])) return `${s.title || id}: ${controlName(s, c)}${c.kind === "button" ? "" : " → " + fmt(v[k])}`;
      }
    }
  }
  return "";
}

window.kami = {
  /** What each television or monitor has on its screen: {id: the object whose picture it is, or "nothing"}. */
  shows: () => Object.fromEntries([...world.sessions.values()].filter((s) => s.screen).map((s) => [s.id, world.pictureOf(s)?.from || "nothing"])),
  ready: false,
  open: wrap(async (id) => { const s = await app.open(id); return { object: id, manifest: s.manifest, ports: Object.values(s.ports) }; }),
  select: wrap(async (id) => { await app.open(id, true); return { selected: id }; }),
  close: wrap((id) => ({ closed: app.close(id) })),
  clear: wrap(() => ({ cleared: app.clear() })),
  objects: () => [...world.sessions.keys()],
  selected: () => app.selected,
  twin: (id) => sess(id || app.selected).tw,
  /** Rest-pose check of an object's collision shapes (core/physics.js audit): would it stand on its own, and does each moving part touch its neighbour without sinking into it. Needs dynamic physics. */
  audit: wrap((id, tol, current) => { const tw = sess(id || app.selected).tw; if (!tw.phys) throw new Error(`${tw.id}: no physics (${tw.physicsMode})`); return { object: tw.id, pose: current ? "now" : "rest", ...tw.phys.audit(tol ?? 0.002, !!current) }; }),     // for checks from a headless page (materials, variants)
  manifest: (id) => sess(id).manifest,
  /** control id -> {kind, default, tool, verb} (from the manifest) */
  controls: (id) => Object.fromEntries(sess(id).tw.B.controls.map((c) => {
    const t = sess(id).manifest.tools.find((x) => x._meta?.["twin/control"] === c.id);
    return [c.id, { kind: c.kind, default: c.default, tool: t?.name, verb: t?._meta?.["twin/verb"] }];
  })),
  call: wrap((id, name, args) => app.call(id || app.selected, name, args || {}, true)),
  resource: wrap((uri) => sess(/^twin:\/\/([^/]+)/.exec(uri)?.[1]).resource(uri)),
  ports: wrap((id) => world.portsInfo(id)),
  connect: wrap((from, to) => app.call(app.selected, "twin_connect", { from, to }, true)),
  disconnect: wrap((to) => app.call(app.selected, "twin_disconnect", { to }, true)),
  links: wrap(() => links()),
  frames: () => world.history.length,
  /** The history from frame `from` per object: {T, C, X, E} (time, controls, states, effects per frame). */
  timeline: (from = 0) => world.timeline(from),
  view: () => { stage.place(0.5); app.render(); return true; },
  /** The camera on a fixed view for reviews: azimuth from the front (degrees, + to the right), elevation (degrees),
   * distance as a multiple of the framing distance; the HUD can be hidden; up and right move the aimed point by those
   * fractions of the framing distance (room for a part that will rise or swing out of the rest framing). */
  camera: (az = 0, el = 20, k = 1, hud = true, up = 0, right = 0) => {
    const a = az * Math.PI / 180, e = el * Math.PI / 180, d = stage.dist * k;
    const c = stage.ctr.clone().add(new THREE.Vector3(Math.cos(a), 0, -Math.sin(a)).multiplyScalar(right * stage.dist)).add(new THREE.Vector3(0, up * stage.dist, 0));
    stage.camera.position.set(c.x + d * Math.cos(e) * Math.sin(a), c.y + d * Math.sin(e), c.z + d * Math.cos(e) * Math.cos(a));
    stage.camera.lookAt(c);
    if (orbit) { orbit.target.copy(c); orbit.update(); }      // the orbit aims where the camera was put
    const h = document.getElementById("hud"); if (h) h.style.visibility = hud ? "" : "hidden";
    app.render(); return true;
  },
  settings: (o = {}) => app.setView({ ...o }),

  /** Film the history from frame `from`: n = film(); then seek(i) for i < n. focus = an object whose screen the camera closes in on;
   *  still = the camera stays where it is (set it first with camera()), with no orbit and no close-up. */
  film(from = 0, focus = null, focusAt = 0.5, still = false) {
    film = { R: world.timeline(from), focus, focusAt, still };
    return film.R[[...world.sessions.keys()][0]].T.length;
  },
  seek(i) {
    const ids = [...world.sessions.keys()], R = film.R, n = R[ids[0]].T.length;
    world.showFrame(R, i);
    world.t = R[ids[0]].T[i];
    app.act = caption(R, i);
    if (film.still) { app.render(); return true; }
    const u = i / Math.max(n - 1, 1), s = film.focus && world.sessions.get(film.focus);
    const close = s?.screen ? stage.closeUp(s.tw.group, s.screen.mats) : null;
    stage.place(u, close ? Math.min(1, Math.max(0, (u - film.focusAt) / 0.12)) : 0, close);
    app.render();
    return true;
  },

  /** flows: the same model the Flow tab edits (web/app/modules/flow.js); the page shows every change. */
  flow: Object.fromEntries(["list", "open", "create", "summary", "addNode", "connect", "disconnect", "setParam", "setPos", "rename", "remove", "text", "save", "validate", "describe", "runTwin", "select", "checkScript", "compareTwin", "runFlow", "startFlow", "stepFlow"]
    .map((k) => [k, wrap(async (...a) => { if (UI && shell.center !== "flow" && k !== "runTwin" && k !== "compareTwin" && !/^(run|start|step)Flow$/.test(k)) shell.setCenter("flow"); return app.flow[k](...a); })])),

  /** One of the agents' flow tools (web/app/flowtools.js: kami-mcp's flow_*, the chat). */
  flowTool: wrap((name, args) => runFlowTool(app, name, args || {})),

  /** Filming the panel: point at a tool's widget, press it, run the call still, then show its frames one by one. */
  ui: {
    point: (tool, args) => point(tool, args),
    hit(tool) {
      const b = document.querySelector(`.hl[data-t="${tool}"], .hl [data-t="${tool}"], .hl [data-form="${tool}"]`);
      if (b) b.classList.add("hit");
      return !!b;
    },
    async call(id, tool, args) {
      const f0 = world.history.length;
      let error = null;
      try { await app.call(id, tool, args, true); } catch (e) { error = String(e.message || e); }
      const n = world.history.length - f0;
      seg = n > 0 ? { R: world.timeline(f0), n, t1: world.t } : null;
      point(tool, args);
      return { frames: n, ok: !error, error };
    },
    frame(i) {
      if (!seg) return false;
      world.showFrame(seg.R, i);
      world.t = i === seg.n - 1 ? seg.t1 : seg.R[[...world.sessions.keys()][0]].T[i];
      const C = seg.R[app.selected]?.C;
      if (C) app.emit("frame", { C, i });
      app.render();
      return true;
    },
  },
};

/** Films: highlight the widget of a tool in whichever module shows it, scrolled into view. */
function point(tool, args = {}) {
  for (const x of document.querySelectorAll(".hl, .hit")) x.classList.remove("hl", "hit");
  const box = shell?.ask("point", tool, args);
  if (!box) return false;
  box.classList.add("hl");
  const sc = box.closest(".body"), r = box.getBoundingClientRect(), pr = sc?.getBoundingClientRect();
  if (sc && (r.top < pr.top + 30 || r.bottom > pr.bottom - 30)) sc.scrollTop += r.top - pr.top - pr.height * 0.35;
  return true;
}

// ------------------------------------------------------------------ start
const ids = (Q.get("ids") || "").split(",").filter(Boolean);
for (const id of ids) { try { await app.open(id); } catch { /* shown in the status card */ } }
const flowQ = Q.get("flow");                 // a link to one of the shipped example flows, opened (and run with run=1)
if (flowQ && /^[\w.-]+$/.test(flowQ)) {
  try {
    await app.flow.open(`web:${flowQ.replace(/\.arch$/, "")}.arch`);
    if (UI) shell.setCenter("flow");
    if (Q.get("run") === "1") await app.flow.runFlow();
  } catch (e) { console.warn(`flow ${flowQ}: ${e.message || e}`); }
}
if (UI && !world.sessions.size && shell.center === "scene") app.picker?.openPicker();
app.emit("world");
app.render();
window.kami.ready = true;
