#!/usr/bin/env node
// kami-scene: run a scene in kami's page and write what happened beside it (<name>.kami.json).
// A scene (the format shared with the flow engine): {objects:[{package, position, yaw, variant?}], links:["a.port -> b.port"], settle?,
//   script:["<id>.<tool> {json args}", "<id>: <a script line, e.g. press key_60 0.8>", "wait <seconds>"]}
//   node bin/kami-scene.mjs scene.json [more.json…] [--film out.mp4]   (--film: one scene, filmed with the app)
import fs from "node:fs";
import path from "node:path";
import { openPage, mp4 } from "../lib/browser.mjs";

const args = process.argv.slice(2), fi = args.indexOf("--film");
const film = fi >= 0 ? args.splice(fi, 2)[1] : null;
const files = args;
if (!files.length) { console.error("usage: kami-scene.mjs scene.json […] [--film out.mp4]"); process.exit(2); }

const errs = [];
const { page, browser } = await openPage(film ? "live=0&layout=reset&modules=controls,timeline,plots,log" : "headless=1&live=0&modules=log",
  { width: film ? 1600 : 640, height: film ? 900 : 480, onError: (e) => errs.push(e) });
page.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); });
const video = film ? mp4(film) : null;
const shoot = async (n = 1) => { if (video) await video.frame(await page.screenshot({ type: "jpeg", quality: 85 }), n); };

for (const file of files) {
  const scene = JSON.parse(fs.readFileSync(file, "utf8")), steps = [], t0 = Date.now();
  // seconds every action runs on after its own end before the next line: 0 unless the scene says (the flow engine's
  // run_script defaults to 1, so a scene shared with it should state it)
  const settle = scene.settle;
  errs.length = 0;
  const run = (fn, ...a) => page.evaluate(fn, ...a);
  for (const o of scene.objects || []) {
    const r = await run((id) => kami.select(id), o.package);
    steps.push({ step: `open ${o.package}`, ok: r.ok, ...(r.ok ? {} : { error: r.error }) });
  }
  await run(() => kami.call(null, "reset", {}));
  for (const o of scene.objects || []) {           // variant: the colorway slug, set at t = 0 (absent: the factory default)
    if (!o.variant) continue;
    const r = await run((id, name) => kami.call(id, "set_variant", { name }), o.package, o.variant);
    steps.push({ step: `${o.package}.set_variant ${o.variant}`, ok: r.ok, ...(r.ok ? {} : { error: r.error }) });
  }
  for (const l of scene.links || []) {
    const [from, to] = l.split("->").map((x) => x.trim());
    const r = await run((from, to) => kami.call(from.split(".")[0], "twin_connect", { from, to }), from, to);
    steps.push({ step: `link ${l}`, ok: r.ok, ...(r.ok ? {} : { error: r.error }) });
  }
  await run(() => { const p = document.getElementById("picker"); if (p) p.hidden = true; return kami.view(); });
  await shoot(15);
  for (const line of scene.script || []) {
    const w = /^wait\s+([\d.]+)/.exec(line), m = /^([\w-]+)\.(\w+)\s*(\{.*\})?\s*$/.exec(line), sl = /^([\w-]+):\s*([\s\S]+)$/.exec(line);
    const [id, tool, a] = w ? [scene.objects?.[0]?.package, "advance", { seconds: +w[1] }] : m ? [m[1], m[2], JSON.parse(m[3] || "{}")]
      : sl ? [sl[1], "run_script", { script: /^[+\d]/.test(sl[2]) ? sl[2] : `+0 ${sl[2]}`, settle: settle ?? 0 }] : [null, null, null];
    if (m && settle != null && !("settle" in a) && /^(press|set|toggle|hold|release|type)_?/.test(tool)) a.settle = settle;
    if (!tool) { steps.push({ step: line, ok: false, error: "not a step" }); continue; }
    const s0 = Date.now();
    const f0 = await run(() => kami.frames());
    const r = await run((id, tool, a) => kami.call(id, tool, a), id, tool, a);
    const f1 = await run(() => kami.frames());
    steps.push({ step: line, ok: r.ok, ms: Date.now() - s0, frames: f1 - f0, ...(r.ok ? { readout: r.result?.readout, t: r.result?.t } : { error: r.error }) });
    if (video && f1 > f0) {               // the frames this step made, played back at the film's rate
      const n = await run((f0) => kami.film(f0), f0);
      for (let i = 0; i < n; i++) { await run((i) => kami.seek(i), i); await shoot(1); }
      await run(() => kami.call(null, "advance", { seconds: 0 }));
    }
  }
  const objects = {};
  for (const o of scene.objects || []) {
    const g = await run((id) => kami.call(id, "get_state", {}), o.package);
    if (g.ok) objects[o.package] = { t: g.result.t, readout: g.result.readout, states: g.result.states ?? g.result.state, ...(g.result.variant ? { variant: g.result.variant } : {}) };
  }
  const links = await run(() => kami.links());
  await shoot(30);
  const out = { scene: path.basename(file), engine: "kami web (three.js + MuJoCo wasm)", seconds: (Date.now() - t0) / 1000,
    ok: steps.every((s) => s.ok), steps, links: links.ok ? links.result : null, objects, console_errors: errs.slice(0, 10) };
  const dst = file.replace(/\.json$/, ".kami.json");
  fs.writeFileSync(dst, JSON.stringify(out, null, 1));
  console.log(`${path.basename(file)}: ${out.ok ? "ok" : "FAILED"} in ${out.seconds.toFixed(1)} s -> ${dst}`);
  for (const s of steps.filter((s) => !s.ok)) console.log("  ✗", s.step, s.error);
  if (files.length > 1) { await page.reload(); await page.waitForFunction("window.kami && window.kami.ready", { polling: 300 }); }
}
if (video) console.log(JSON.stringify(await video.close()));
await browser.close();
