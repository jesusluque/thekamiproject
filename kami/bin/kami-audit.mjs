#!/usr/bin/env node
// kami-audit: every twin's collision shapes at rest, checked in the manner of PRIMA's contact test (arXiv 2612.17240,
// Eq. 2: gap and penetration within τ = 2 mm here, objects being smaller than rooms) plus the support test it leaves
// to future work (web/core/physics.js audit):
//   - would the object stand on its own: centre of mass over the support polygon, margin (mm) and tipping tilt;
//   - does every moving part, at rest and after the twin's first example, touch a neighbour (a part touching nothing floats) without sinking more than τ into its
//     parent (pairs already overlapping at rest are left out by the physics and reported as such, not as faults).
// Prints one line per twin with a finding and a total; --json writes every result to out/audit.json.
//   node bin/kami-audit.mjs [id …] [--json]
import { openPage, ensureServer } from "../lib/browser.mjs";
import { PORT } from "../lib/config.mjs";
import fs from "node:fs";

const args = process.argv.slice(2), json = args.includes("--json");
let ids = args.filter((a) => !a.startsWith("--"));
await ensureServer();
const base = `http://127.0.0.1:${PORT}`;
if (!ids.length) ids = (await (await fetch(`${base}/api/twins`)).json()).map((t) => t.id);
const all = {}, findings = [];
let n = 0;
for (let i = 0; i < ids.length; i += 6) {
  const { page, browser } = await openPage("headless=1&live=0&physics=dynamic&modules=log", { width: 480, height: 360 });
  for (const id of ids.slice(i, i + 6)) {
    const r = await page.evaluate(async (id) => {
      const o = await kami.select(id); if (!o.ok) return { error: o.error };
      const a = await kami.audit(id); if (!a.ok) { await kami.close(id); return { error: a.error }; }
      // and again in the pose its first example leaves it in, where a moving part is seen moved
      let op = null;
      try {
        const r = await kami.resource(`twin://${id}/examples`), list = JSON.parse(r.result?.text ?? r.result ?? "[]");
        const e = (Array.isArray(list) ? list : list.examples || []).find((x) => x.script);
        if (e) { await kami.call(id, "run_script", { script: e.script, settle: 1 }); const b = await kami.audit(id, 0.002, true); if (b.ok) op = b.result.parts; }
      } catch { /* no examples */ }
      await kami.close(id);
      return { ...a.result, operated: op };
    }, id).catch((e) => ({ error: e.message }));
    all[id] = r; n++;
    const f = [];
    if (r.error) f.push(`error: ${r.error.slice(0, 120)}`);
    else {
      if (r.stand.verdict === "falls") f.push(`falls over on its own (centre of mass outside its whole outline)`);
      else if (r.stand.verdict === "rocks") f.push(`rocks onto another point before it rests (centre of mass ${-r.stand.margin_mm} mm outside the points it stands on)`);
      for (const [pose, parts] of [["at rest", r.parts], ["operated", r.operated || []]]) for (const p of parts) {
        if (p.floats) f.push(`${p.part} floats ${pose} (${p.gap_mm} mm from ${p.nearest})`);
        if (p.overlaps) f.push(`${p.part} sinks ${p.into_parent_mm} mm into its parent ${pose}`);
      }
    }
    if (f.length) { findings.push(id); console.log(`${id}: ${f.join("; ")}`); }
    process.stderr.write(`\r${n}/${ids.length}`);
  }
  await browser.close();
}
process.stderr.write("\n");
if (json) { fs.mkdirSync("out", { recursive: true }); fs.writeFileSync("out/audit.json", JSON.stringify(all, null, 1)); }
console.log(`kami-audit: ${ids.length - findings.length}/${ids.length} twins with no finding (τ = 2 mm)`);
