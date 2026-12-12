#!/usr/bin/env node
// kami-views: a twin from fixed views, for a reviewer who sees only these images and the object's own description
// (as PRIMA's reviewer, arXiv 2612.17240 App. A: fixed viewpoints, judged apart from whoever built it). One 3x2 sheet
// at rest and one after the twin's first example has run, so a moving part is seen moved:
//   front (az 0, el 15) · front-right (35, 25) · front-left (-45, 25) · right (90, 10) · back (180, 25) · top (0, 75)
// Writes out/views/<id>_rest.jpg and out/views/<id>_operated.jpg, and prints their paths.
//   node bin/kami-views.mjs <id> [more ids…] [--size 512]
import { openPage, ensureServer } from "../lib/browser.mjs";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

const args = process.argv.slice(2), si = args.indexOf("--size"), S = si >= 0 ? +args[si + 1] : 512;
const ids = args.filter((a, i) => !a.startsWith("--") && (si < 0 || i !== si + 1));
if (!ids.length) { console.error("usage: kami-views <id> [more…] [--size 512]"); process.exit(2); }
const VIEWS = [[0, 15], [35, 25], [-45, 25], [90, 10], [180, 25], [0, 75]];
const out = path.resolve("out/views"); fs.mkdirSync(out, { recursive: true });
await ensureServer();
for (const id of ids) {
  const { page, browser } = await openPage(`headless=1&live=0&w=${S}&h=${S}&ids=${id}`, { width: S, height: S });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "kami-views-"));
  const sheet = async (tag) => {
    for (const [i, [az, el]] of VIEWS.entries()) {
      await page.evaluate((az, el) => kami.camera(az, el, 1.2, false), az, el);
      await page.screenshot({ path: path.join(tmp, `${tag}${i}.png`) });
    }
    const f = path.join(out, `${id}_${tag}.jpg`);
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", path.join(tmp, `${tag}%d.png`), "-vf", "tile=3x2", "-frames:v", "1", "-q:v", "3", f]);
    console.log(f);
  };
  await sheet("rest");
  const ex = await page.evaluate(async (id) => {
    const r = await kami.resource(`twin://${id}/examples`);
    const list = JSON.parse(r.result?.text ?? r.result ?? "[]");
    const e = (Array.isArray(list) ? list : list.examples || []).find((x) => x.script);
    if (!e) return null;
    await kami.call(id, "run_script", { script: e.script, settle: 1 });
    return e.script;
  }, id).catch(() => null);
  if (ex) await sheet("operated");
  fs.rmSync(tmp, { recursive: true, force: true });
  await browser.close();
}
