#!/usr/bin/env node
// kami-flows-run: plays every example flow of web/flows with the Flow tab's own "Run flow", and checks what happened.
//   - every object opens, every link is accepted, every action runs, no console errors;
//   - every link receives at some moment;
//   - each line of the flow's "expect" in web/flows/index.json holds: "<seconds> <object>.<state> <op> <number>", or
//     "<seconds> <object>.<in-port> receives" / "… silent", or "<seconds> <set> shows <object>" (a television or
//     monitor has that object's picture on its screen; "shows nothing": snow or black), read at that time of the flow's clock (`end`: its last frame).
//   node bin/kami-flows-run.mjs [filter] [--part k/n] [--dump out.json] [--shots dir]
import fs from "node:fs";
import path from "node:path";
import { openPage } from "../lib/browser.mjs";
import { ROOT } from "../lib/config.mjs";

const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i < 0 ? null : args.splice(i, 2)[1]; };
const part = opt("--part"), dump = opt("--dump"), shots = opt("--shots"), filter = args[0] || "";
const DIR = path.join(ROOT, "web", "flows"), [k, n] = (part || "0/1").split("/").map(Number);
const flows = JSON.parse(fs.readFileSync(path.join(DIR, "index.json"), "utf8")).flows.filter((f) => f.file.includes(filter)).filter((_, i) => i % n === k);
const OPS = { "=": (a, b) => Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(b)), ">": (a, b) => a > b, "<": (a, b) => a < b };

const errs = [];
const { page, browser } = await openPage("headless=1&live=0&modules=log&w=960&h=600", { width: 960, height: 600, onError: (e) => errs.push(String(e)) });
page.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); });
let good = 0;
const all = [];
for (const f of flows) {
  errs.length = 0;
  const bad = [];
  const must = (r, what) => { if (!r.ok) bad.push(`${what}: ${r.error}`); return r.result; };
  must(await page.evaluate((p) => kami.flow.open(p), `web:${f.file}`), "open the flow");
  const sc = must(await page.evaluate(() => kami.flow.startFlow()), "start") || { objects: [], links: [], seconds: 0 };
  // played in steps of half a second at most, stopping where an expectation looks
  const want = (f.expect || []).map((e) => { const [t, ref, op, v] = e.split(/\s+/); return { e, t: t === "end" ? Infinity : +t, ref, op, v: +v }; });
  const looks = [...new Set(want.map((w) => w.t).filter(Number.isFinite))].sort((a, b) => a - b);
  const heard = new Set(), track = [];
  let t = 0;
  const look = async () => {
    const s = await page.evaluate((ids) => {
      const st = {};
      for (const id of ids) { const g = kami.twin(id).S; st[id] = Object.fromEntries(Object.entries(g).filter(([, v]) => typeof v === "number")); }
      return { t: Math.max(...ids.map((id) => kami.twin(id).t)), st };
    }, sc.objects);
    s.links = Object.fromEntries(((await page.evaluate(() => kami.links())).result?.links || []).map((x) => [x.to, !!x.receiver?.receiving]));
    s.shows = await page.evaluate(() => kami.shows());
    for (const [to, on] of Object.entries(s.links)) if (on) heard.add(to);
    t = s.t; track.push(s);
  };
  const shoot = async (tag) => { if (shots) { fs.mkdirSync(shots, { recursive: true }); await page.screenshot({ path: path.join(shots, `${f.file.replace(".arch", "")}_${tag}.jpg`), type: "jpeg", quality: 85 }); } };
  if (!bad.length) await look();
  let shot = 0;
  for (let done = bad.length > 0; !done;) {
    const now = Math.round(t * 30), next = looks.map((x) => Math.round(x * 30)).find((x) => x > now) ?? Infinity;
    const r = must(await page.evaluate((n) => kami.flow.stepFlow(n, true), Math.min(15, next - now)), `at ${t.toFixed(2)} s`);
    done = !r || r.done;
    await look();
    if (t >= sc.seconds * [0.35, 0.65][shot]) await shoot(++shot);
  }
  await shoot(3);
  for (const l of sc.links) { const to = l.split("->")[1].trim(); if (!heard.has(to)) bad.push(`${l} never receives`); }
  for (const w of bad.length ? [] : want) {
    const s = w.t === Infinity ? track.at(-1) : track.filter((x) => x.t <= w.t + 1e-6).at(-1), i = w.ref.indexOf("."), id = w.ref.slice(0, i), key = w.ref.slice(i + 1);
    if (w.op === "shows") { const got = s.shows[w.ref], to = w.e.split(/\s+/)[3]; if (got !== to) bad.push(`${w.e}: it shows ${got}`); continue; }
    if (w.op === "receives" || w.op === "silent") { if (s.links[w.ref] !== (w.op === "receives")) bad.push(`${w.e}: it does not hold`); continue; }
    const v = s.st[id]?.[key];
    if (v === undefined || !OPS[w.op]?.(v, w.v)) bad.push(`${w.e}: it is ${v}`);
  }
  bad.push(...[...new Set(errs)].slice(0, 3));
  if (!bad.length) good++;
  console.log(`${bad.length ? "✗" : "✓"} ${f.file}: ${sc.objects.length} objects, ${sc.links.length} links, ${want.length} checks, ${t.toFixed(1)} s${bad.map((b) => `\n    ${b}`).join("")}`);
  all.push({ file: f.file, bad, track });
  await page.reload(); await page.waitForFunction("window.kami && window.kami.ready", { polling: 200 });
}
if (dump) fs.writeFileSync(dump, JSON.stringify(all));
await browser.close();
console.log(`flows: ${good}/${flows.length} do what they say`);
process.exit(good === flows.length ? 0 : 1);
