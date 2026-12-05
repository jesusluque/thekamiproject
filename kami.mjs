#!/usr/bin/env node
// kami: drive a flexo twin in the three.js viewer (headless Chrome): read it, run it, film it.
//   node kami.mjs info  <id>                         the Function block three.js read from the USD
//   node kami.mjs run   <id> [scenario.json] [--at 0,5,10]   states over time (the twin's own demo by default)
//   node kami.mjs shot  <id> [--frame N] [-o out.png]
//   node kami.mjs video <id> [scenario.json] [--seconds S] [--w 1280 --h 720] [--orbit DEG] [--show a,b]
//                            [-o out.mp4] [--tg "caption"]
// A scenario is [{t, control, value}] (spec.json's own "scenario" when none is given).
import fs from "node:fs";
import path from "node:path";
import { spawn, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PORT = 8791;
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const argv = process.argv.slice(2);
const cmd = argv[0], id = argv[1];
const opt = (k, d) => { const i = argv.indexOf(k); return i > 0 ? argv[i + 1] : d; };
const positional = argv.slice(2).filter((a, i, A) => !a.startsWith("-") && !(i > 0 && A[i - 1].startsWith("-")));

async function ensureServer() {
  try { await fetch(`http://127.0.0.1:${PORT}/api/twins`); return; } catch { /* start it */ }
  const { start } = await import("./server.mjs");
  await start(PORT);
}

async function open(extra = "") {
  await ensureServer();
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: true,
    args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist", "--enable-unsafe-swiftshader"] });
  const page = await browser.newPage();
  const w = +opt("--w", 1280), h = +opt("--h", 720);
  await page.setViewport({ width: w, height: h });
  page.on("console", (m) => { if (m.type() === "error" || m.type() === "warn") console.error("[page]", m.text().slice(0, 300)); });
  page.on("pageerror", (e) => console.error("[pageerror]", e.message));
  const q = new URLSearchParams({ id, w, h, orbit: opt("--orbit", "26"), show: opt("--show", ""), zoom: opt("--zoom", "") });
  if (extra) { q.set(extra, "1"); }
  await page.goto(`http://127.0.0.1:${PORT}/twin.html?${q}`, { timeout: 0 });
  const t0 = Date.now();
  await page.waitForFunction("window.kami && (window.kami.ready || window.kami.error)", { timeout: 0, polling: 500 });
  const err = await page.evaluate("window.kami.error");
  if (err) { throw new Error(err); }
  console.error(`kami: ${id} cargado por three.js en ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  return { browser, page };
}

function scenario() {
  const f = positional[0];
  return f ? JSON.parse(fs.readFileSync(f, "utf8")) : null;
}

const fmt = (v) => (Math.abs(v) >= 1000 || (v && Math.abs(v) < 0.01) ? v.toExponential(3) : +v.toFixed(4));

if (cmd === "info") {
  const { browser, page } = await open();
  const b = await page.evaluate("window.kami.block()");
  const info = await page.evaluate("({name: kami.info.name, brand: kami.info.brand, model: kami.info.model, behaviors: (kami.info.behaviors||[]).length, scenario: (kami.info.scenario||[]).length})");
  console.log(JSON.stringify(info));
  console.log("CONTROLES"); for (const c of b.controls) console.log(`  ${c.id.padEnd(16)} ${c.kind.padEnd(8)} ${String(c.label).padEnd(10)} [${c.range}] ${c.desc.slice(0, 80)}`);
  console.log("ESTADOS"); for (const s of b.states) console.log(`  ${s.id.padEnd(16)} ${s.unit.padEnd(6)} ${s.desc.slice(0, 90)}`);
  console.log("EFECTOS"); for (const e of b.effects) console.log(`  ${e.name.padEnd(22)} ${e.kind.padEnd(16)} ${e.state || ""} -> ${e.target}`);
  console.log("ARTICULACIONES"); for (const j of b.joints) console.log(`  ${j.id.padEnd(16)} ${j.type} ${j.parent}->${j.child} axis ${j.axis.map((x) => +x.toFixed(3))} range ${j.range}`);
  await browser.close();
} else if (cmd === "run") {
  const { browser, page } = await open();
  const n = await page.evaluate((s, sec) => kami.prepare(s, sec), scenario(), +opt("--seconds", 0) || undefined);
  const at = (opt("--at", "") || "").split(",").filter(Boolean).map(Number);
  const fps = await page.evaluate("kami.twin.B.fps");
  const frames = at.length ? at.map((t) => Math.round(t * fps)) : [0, Math.floor((n - 1) / 4), Math.floor((n - 1) / 2), Math.floor(3 * (n - 1) / 4), n - 1];
  for (const f of frames) {
    const s = await page.evaluate((f) => { kami.seek(f); return kami.state(); }, Math.min(f, n - 1));
    console.log(`t=${s.t.toFixed(2)}s  ` + Object.entries(s.S).map(([k, v]) => `${k}=${fmt(Number(v))}`).join(" "));
  }
  await browser.close();
} else if (cmd === "shot") {
  const { browser, page } = await open("video");
  const n = await page.evaluate((s) => kami.prepare(s), scenario());
  const f = Math.min(+opt("--frame", n - 1), n - 1);
  await page.evaluate((f) => kami.seek(f), f);
  const out = opt("-o", path.join(HERE, "out", `${id}_shot.png`));
  fs.mkdirSync(path.dirname(out), { recursive: true });
  await page.screenshot({ path: out });
  console.log(out);
  await browser.close();
} else if (cmd === "video") {
  const { browser, page } = await open("video");
  const n = await page.evaluate((s, sec) => kami.prepare(s, sec), scenario(), +opt("--seconds", 0) || undefined);
  const fps = await page.evaluate("kami.twin.B.fps");
  const out = opt("-o", path.join(HERE, "out", `${id}.mp4`));
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const ff = spawn("ffmpeg", ["-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", String(fps), "-c:v", "mjpeg", "-i", "-",
    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "medium", "-crf", "20", "-movflags", "+faststart", out], { stdio: ["pipe", "inherit", "inherit"] });
  const t0 = Date.now();
  for (let i = 0; i < n; i++) {
    await page.evaluate((i) => kami.seek(i), i);
    const jpg = await page.screenshot({ type: "jpeg", quality: 92 });
    if (!ff.stdin.write(jpg)) { await new Promise((r) => ff.stdin.once("drain", r)); }
    if (i % 60 === 0) { console.error(`kami: frame ${i}/${n} ${((Date.now() - t0) / 1000).toFixed(0)} s`); }
  }
  ff.stdin.end();
  await new Promise((r) => ff.on("close", r));
  await browser.close();
  console.log(out);
  const cap = opt("--tg", null);
  if (cap !== null) {
    execFileSync("/Users/muriel/bin/tg", ["--from", "kami", "-f", out, cap], { stdio: "inherit" });
    console.error("kami: enviado a Telegram");
  }
} else {
  console.log(fs.readFileSync(fileURLToPath(import.meta.url), "utf8").split("\n").slice(1, 8).join("\n"));
}
