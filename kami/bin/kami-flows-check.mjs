#!/usr/bin/env node
// kami-flows-check: every flow kami lists (the flow engine's examples and kami's own flows/) opened in the page's Flow tab,
// as a person would: parsed, re-written byte-identical when unedited, its node types known to the flow engine's CLI, and
// every twin node's package opened in kami web. Prints one line per flow with a problem and a total.
//   node bin/kami-flows-check.mjs [filter]
import { openPage, ensureServer } from "../lib/browser.mjs";

await ensureServer();
const filter = process.argv[2] || "";
const errs = [];
const { page, browser } = await openPage("live=0&layout=reset", { width: 1280, height: 800, onError: (e) => errs.push(String(e)) });
page.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); });
const list = await page.evaluate(() => kami.flow.list());
const flows = (list.result?.flows || list.result || []).filter((f) => f.path.includes(filter));
let ok = 0;
const bad = [], twins = new Set();
for (const f of flows) {
  errs.length = 0;
  const r = await page.evaluate(async (p) => {
    const raw = await (await fetch(`/api/arch/file?path=${encodeURIComponent(p)}`)).text();
    const o = await kami.flow.open(p);
    if (!o.ok) return { error: o.error };
    const s = o.result, v = await kami.flow.validate(), t = await kami.flow.text();
    const issues = [...(s.errors || []).map(String)];
    if (!v.ok) issues.push(v.error); else if (!v.result.ok) issues.push(`archetype-cli: ${v.result.out || v.result.error}`);
    if (t.ok && t.result !== raw) issues.push("not byte-identical when re-written");
    return { nodes: s.nodes.length, twins: s.nodes.map((n) => n.params?.twin).filter((x) => typeof x === "string" && x.includes("/package/")), issues };
  }, f.path).catch((e) => ({ error: String(e.message || e) }));
  for (const tw of r.twins || []) twins.add(String(tw).split("/").slice(-2, -1)[0]);
  const probs = [r.error, ...(r.issues || []).map((x) => (typeof x === "string" ? x : JSON.stringify(x))), ...errs.slice(0, 3)].filter(Boolean);
  if (probs.length) bad.push(`${f.path}: ${probs.join(" | ").slice(0, 300)}`); else ok++;
}
// every twin a flow names opens in kami web
const tbad = [];
for (const id of twins) {
  const r = await page.evaluate((id) => kami.select(id), id).catch((e) => ({ ok: false, error: e.message }));
  if (!r.ok) tbad.push(`${id}: ${r.error}`);
}
await browser.close();
for (const b of bad) console.log("✗", b);
for (const b of tbad) console.log("✗ twin", b);
console.log(`flows: ${ok}/${flows.length} open clean; twins named by them: ${twins.size - tbad.length}/${twins.size} open in kami web`);
process.exit(bad.length || tbad.length ? 1 : 0);
