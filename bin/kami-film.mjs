#!/usr/bin/env node
// kami-film: a film of kami's app, panel included, playing an object's own demo (spec.json "scenario") as the MCP tool
// calls a person would make (press_* / toggle_* / set_* from its manifest, `advance` for the waits). Each call is
// pointed at in the panel, pressed, and its frames are shown one by one (30 fps, deterministic).
//
//   node bin/kami-film.mjs <id> [--tg "caption"] [--w 1600 --h 900] [--hdri studio] [--bg] [--ao]
import fs from "node:fs";
import path from "node:path";
import { FLEXO, OUT } from "../lib/config.mjs";
import { openPage, mp4, telegram } from "../lib/browser.mjs";

const args = process.argv.slice(2);
const id = args[0];
const opt = (k, d) => { const i = args.indexOf(k); return i > 0 ? args[i + 1] : d; };
if (!id || id.startsWith("-")) { console.error("usage: kami-film.mjs <id> [--tg caption] [--w 1600 --h 900] [--hdri name] [--bg] [--ao]"); process.exit(2); }
const W = +opt("--w", 1600), H = +opt("--h", 900);
const spec = JSON.parse(fs.readFileSync(path.join(FLEXO, "package", id, "spec.json"), "utf8"));

const q = new URLSearchParams({ ids: id, live: "0" });   // deterministic: the clock moves only with the calls
if (opt("--hdri")) q.set("hdri", opt("--hdri"));
if (args.includes("--bg")) q.set("bg", "1");
if (args.includes("--ao")) q.set("ao", "1");
const { browser, page } = await openPage(q.toString(), { width: W, height: H, onError: (m) => console.error("page error:", m) });
const ctl = await page.evaluate((id) => kami.controls(id), id);

// ---- the scenario's keys -> tool calls {t, dur, tool, args}
const keys = {};
for (const it of spec.scenario || []) (keys[it.control] ||= []).push([+it.t, +it.value]);
const calls = [];
for (const [c, k] of Object.entries(keys)) {
  const C = ctl[c];
  if (!C?.tool) { console.error(`${id}: no tool for control ${c}`); continue; }
  k.sort((a, b) => a[0] - b[0]);
  if (C.verb === "press") {
    for (let i = 0; i < k.length; i++) if (k[i][1] > 0.5 && (i === 0 || k[i - 1][1] <= 0.5)) {
      const up = k.slice(i + 1).find((x) => x[1] <= 0.5), hold = Math.max(0.05, (up ? up[0] : k[i][0] + 0.15) - k[i][0]);
      calls.push({ t: k[i][0], dur: hold, tool: C.tool, args: { hold_seconds: +hold.toFixed(3) } });
    }
  } else if (C.verb === "toggle") {
    let prev = C.default;
    for (const [t, v] of k) { if ((v > 0.5) !== (prev > 0.5)) calls.push({ t, dur: 0, tool: C.tool, args: { on: v > 0.5 } }); prev = v; }
  } else {
    let prev = C.default, pt = 0;
    k.forEach(([t, v], i) => {
      if (Math.abs(v - prev) > 1e-9) calls.push(i === 0 ? { t, dur: 0, tool: C.tool, args: { value: v } }
        : { t: pt, dur: t - pt, tool: C.tool, args: { value: v, over: +(t - pt).toFixed(3) } });
      prev = v; pt = t;
    });
  }
}
calls.sort((a, b) => a.t - b.t);
if (!calls.length || calls[0].t > 0.05) {          // the wait before the first action: `advance`, as a person would
  const sec = calls.length ? calls[0].t : Math.max(5, ...Object.values(keys).flat().map((x) => x[0]));
  calls.unshift({ t: 0, dur: sec, tool: "advance", args: { seconds: +sec.toFixed(3) } });
}
calls.forEach((c, i) => {
  if (c.tool === "advance") return;
  const next = calls[i + 1];
  c.args.settle = +Math.max(0, next ? next.t - c.t - c.dur : 1.5).toFixed(3);
});
console.error(`${id}: ${calls.length} tool calls`);

// ---- film
const enc = mp4(path.join(OUT, `${id}_ui.mp4`));
const shot = async (n = 1) => enc.frame(await page.screenshot({ type: "jpeg", quality: 88 }), n);
let failed = 0;
await shot(20);
for (const c of calls) {
  await page.evaluate((t, a) => kami.ui.point(t, a), c.tool, c.args); await shot(4);
  await page.evaluate((t) => kami.ui.hit(t), c.tool); await shot(2);
  const r = await page.evaluate((id, t, a) => kami.ui.call(id, t, a), id, c.tool, c.args);
  if (!r.ok) { failed++; console.error(`${c.tool} ${JSON.stringify(c.args)}: ${r.error}`); }
  for (let i = 0; i < r.frames; i++) { await page.evaluate((i) => kami.ui.frame(i), i); await shot(); }
}
await shot(30);
const v = await enc.close();
await browser.close();
console.log(JSON.stringify({ ...v, calls: calls.length, failed }));
if (opt("--tg")) await telegram(v.path, opt("--tg"));
process.exit(0);
