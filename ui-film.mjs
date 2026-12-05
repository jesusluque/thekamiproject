// node ui-film.mjs <id> [--tg "caption"] [--w 1600 --h 900]
// Films kami's world page *with its MCP panel*: the twin's own demo (spec.json scenario) is turned into the MCP tool
// calls a person would make (press_* / toggle_* / set_* from the manifest); each call is pointed at in the panel,
// pressed, and its frames are shown one by one (30 fps, deterministic).
import fs from "node:fs";
import path from "node:path";
import { spawn, execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const id = process.argv[2];
const opt = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const W = +opt("--w", 1600), H = +opt("--h", 900);
const spec = JSON.parse(fs.readFileSync(`/Volumes/extern/luc/flexo/package/${id}/spec.json`, "utf8"));

const b = await puppeteer.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--use-angle=metal"] });
const p = await b.newPage(); await p.setViewport({ width: W, height: H });
p.on("pageerror", (e) => console.error("pageerror", e.message));
await p.goto(`http://127.0.0.1:8791/world.html?ids=${id}`, { timeout: 0 });
await p.waitForFunction("window.kami && window.kami.ready", { timeout: 0 });

// controls -> their tool (name, verb) and kind
const ctl = await p.evaluate((id) => {
  const s = __k.world.get(id);
  return Object.fromEntries(s.tw.B.controls.map((c) => {
    const t = s.manifest.tools.find((t) => t._meta?.["twin/control"] === c.id);
    return [c.id, { kind: c.kind, def: c.default, tool: t?.name, verb: t?._meta?.["twin/verb"] }];
  }));
}, id);

// scenario keys -> calls {t, dur, tool, args}
const keys = {};
for (const it of spec.scenario || []) (keys[it.control] ||= []).push([+it.t, +it.value]);
const calls = [];
for (const [c, k] of Object.entries(keys)) {
  const C = ctl[c]; if (!C?.tool) { console.error("no tool for", c); continue; }
  k.sort((a, b) => a[0] - b[0]);
  if (C.verb === "press") {
    for (let i = 0; i < k.length; i++) if (k[i][1] > 0.5 && (i === 0 || k[i - 1][1] <= 0.5)) {
      const up = k.slice(i + 1).find((x) => x[1] <= 0.5); const hold = Math.max(0.05, (up ? up[0] : k[i][0] + 0.15) - k[i][0]);
      calls.push({ t: k[i][0], dur: hold, tool: C.tool, args: { hold_seconds: +hold.toFixed(3) } });
    }
  } else if (C.verb === "toggle") {
    let prev = C.def;
    for (const [t, v] of k) { if ((v > 0.5) !== (prev > 0.5)) calls.push({ t, dur: 0, tool: C.tool, args: { on: v > 0.5 } }); prev = v; }
  } else {
    let prev = C.def, pt = 0;
    k.forEach(([t, v], i) => {
      if (i === 0) { if (Math.abs(v - prev) > 1e-9) calls.push({ t, dur: 0, tool: C.tool, args: { value: v } }); }
      else if (Math.abs(v - prev) > 1e-9) calls.push({ t: pt, dur: t - pt, tool: C.tool, args: { value: v, over: +(t - pt).toFixed(3) } });
      prev = v; pt = t;
    });
  }
}
calls.sort((a, b) => a.t - b.t);
// time before the first action: the generic advance tool, as a person would
if (!calls.length || calls[0].t > 0.05) {
  const sec = calls.length ? calls[0].t : Math.max(...Object.values(keys).flat().map((x) => x[0]), 5);
  calls.unshift({ t: 0, dur: sec, tool: "advance", args: { seconds: +sec.toFixed(3) } });
}
calls.forEach((c, i) => {
  if (c.tool === "advance") return;
  const next = calls[i + 1]; c.args.settle = +Math.max(0, next ? next.t - c.t - c.dur : 1.5).toFixed(3);
});
console.error(`${id}: ${calls.length} MCP calls`);

const out = path.join(HERE, "out", `${id}_ui.mp4`);
const ff = spawn("ffmpeg", ["-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", "30", "-c:v", "mjpeg", "-i", "-",
  "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "21", "-movflags", "+faststart", out], { stdio: ["pipe", "ignore", "inherit"] });
let frames = 0;
const shot = async (n = 1) => {
  const jpg = await p.screenshot({ type: "jpeg", quality: 88 });
  for (let i = 0; i < n; i++) { frames++; if (!ff.stdin.write(jpg)) await new Promise((r) => ff.stdin.once("drain", r)); }
};
await shot(20);
for (const c of calls) {
  await p.evaluate((t, a) => kami.ui.point(t, a), c.tool, c.args); await shot(4);
  await p.evaluate((t) => kami.ui.hit(t), c.tool); await shot(2);
  const r = await p.evaluate((id, t, a) => kami.ui.call(id, t, a), id, c.tool, c.args);
  if (!r.ok) console.error(c.tool, JSON.stringify(c.args), r.result, process.env.STACK ? r.stack : "");
  for (let i = 0; i < r.frames; i++) { await p.evaluate((i) => kami.ui.frame(i), i); await shot(1); }
}
await shot(30);
ff.stdin.end(); await new Promise((r) => ff.on("close", r));
await b.close();
console.log(JSON.stringify({ path: out, frames, seconds: +(frames / 30).toFixed(1), calls: calls.length }));
const cap = opt("--tg", null);
if (cap) await new Promise((ok, ko) => execFile("/Users/muriel/bin/tg", ["--from", "kami", "-f", out, cap], (e) => (e ? ko(e) : ok())));
