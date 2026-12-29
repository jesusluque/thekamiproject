#!/usr/bin/env node
// kami-examples: every twin's own twin:examples run in kami web, as kami engine's twin_doc.verify_examples runs them:
// reset, run_script(script) to its end + 1 s settle (or the example's duration), then each expected state compared
// (|a - e| <= 1e-6 + 1e-3 |e|, or the example's tol). Prints one line per twin that fails and a total.
//   node bin/kami-examples.mjs [id …]      (no id: every package the server offers)
import { openPage, ensureServer } from "../lib/browser.mjs";
import { PORT } from "../lib/config.mjs";

await ensureServer();
let ids = process.argv.slice(2);
if (!ids.length) ids = (await (await fetch(`http://127.0.0.1:${PORT}/api/twins`)).json()).map((t) => t.id);

const BATCH = +(process.env.KAMI_BATCH || 8);   // a fresh page every few twins (each is closed after its examples)
let pass = 0, total = 0, twinsOk = 0;
const bad = [];
for (let i = 0; i < ids.length; i += BATCH) {
  let pb = null;            // a busy machine can be slow to start Chrome: try again before giving up
  for (let k = 0; k < 3 && !pb; k++) pb = await openPage("headless=1&live=0&modules=log", { width: 640, height: 480 }).catch((e) => (k === 2 ? Promise.reject(e) : null));
  const { page, browser } = pb;
  for (const id of ids.slice(i, i + BATCH)) {
    const r = await page.evaluate(async (id) => {
      const o = await kami.select(id);
      if (!o.ok) return { error: o.error };
      const ex = JSON.parse((await kami.resource(`twin://${id}/examples`)).result || "[]");
      const close = (a, e, tol) => (e !== e ? a !== a : tol == null ? Math.abs(a - e) <= 1e-6 + 1e-3 * Math.abs(e) : Math.abs(a - e) <= +tol);
      const out = [];
      for (const [k, x] of ex.entries()) {
        await kami.call(id, "reset", {});
        const args = { script: x.script || "" };
        if (x.duration > 0) args.duration = +x.duration; else args.settle = 1;
        const run = await kami.call(id, "run_script", args);
        if (!run.ok) { out.push({ k, fail: [`run_script: ${run.error}`] }); continue; }
        const st = (await kami.call(id, "get_state", {})).result.states;
        const fail = [];
        for (const [s, v] of Object.entries(x.expect || {})) {
          if (!st[s]) fail.push(`no state ${s}`);
          else if (!close(+st[s].value, +v, x.tol)) fail.push(`${s} = ${+(+st[s].value).toPrecision(6)}, expected ${v}`);
        }
        out.push({ k, fail });
      }
      await kami.close(id);            // its MuJoCo model and GPU memory back before the next one
      return { out };
    }, id).catch((e) => ({ error: String(e.message || e) }));
    if (r.error) { bad.push(`${id}: ${r.error}`); console.log("✗", bad.at(-1)); continue; }
    const f = r.out.filter((x) => x.fail.length);
    total += r.out.length; pass += r.out.length - f.length;
    if (f.length) { bad.push(`${id}: ${f.map((x) => `#${x.k} ${x.fail.join("; ")}`).join(" | ")}`); console.log("✗", bad.at(-1)); }
    else twinsOk += 1;
  }
  await browser.close();
  process.stderr.write(`\r${Math.min(i + BATCH, ids.length)}/${ids.length} twins, ${pass}/${total} examples`);
}
process.stderr.write("\n");
console.log(`twin:examples in kami web: ${pass}/${total} pass; ${twinsOk}/${ids.length} twins all pass`);
process.exit(pass === total && !bad.length ? 0 : 1);
