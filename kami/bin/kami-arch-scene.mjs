#!/usr/bin/env node
// kami-arch-scene: an Archetype flow of twinfunction nodes (e.g. examples/twin-util-*.arch) as a kami scene, so the
// same chain runs in kami web (bin/kami-scene.mjs) and in Archetype.
//   - objects: one per node, in a row along x by their spec overall_mm, 8 cm apart; a node's finish is its variant;
//   - links: from the nodes' "# port <in> <- <upstream output> <out>" lines;
//   - script: every node's timed lines ("<t> <action>") on one clock, counted in frames: an action runs to its end
//     before the next line, so the waits between them are what is left; settle 0, stated in the scene.
//   node bin/kami-arch-scene.mjs out_dir flow.arch [more.arch…]      writes out_dir/<flow name>.json
import fs from "node:fs";
import path from "node:path";
import { FLEXO } from "../lib/config.mjs";
import { flowScene } from "../web/core/flowscene.js";

const [outDir, ...files] = process.argv.slice(2);
if (!outDir || !files.length) { console.error("usage: kami-arch-scene.mjs out_dir flow.arch […]"); process.exit(2); }
const r3 = (x) => Math.round(x * 1000) / 1000;

for (const src of files) {
  const nodes = [];
  for (const line of fs.readFileSync(src, "utf8").split("\n")) {
    const m = /^\s*%%@node (\w+) (\{.*\})\s*$/.exec(line);
    if (!m) continue;
    const p = JSON.parse(m[2]).params || {};
    if (!p.twin) continue;
    nodes.push({ pkg: path.basename(path.dirname(p.twin.v)), out: p.output?.v, script: p.script?.v || "", dur: +(p.duration?.v ?? 6), finish: p.finish?.v || "" });
  }
  const { links, script } = flowScene(nodes);
  const widths = nodes.map((n) => JSON.parse(fs.readFileSync(path.join(FLEXO, "package", n.pkg, "spec.json"), "utf8")).overall_mm).map((o) => { const w = o?.[0] ?? o?.x ?? o?.width ?? o?.w; return (Number.isFinite(w) ? w : 400) / 1000; });   // some do not say it: room for 40 cm
  const gap = 0.08;
  let x = -(widths.reduce((a, b) => a + b, 0) + gap * (widths.length - 1)) / 2;
  // a node's finish (the colorway slug) is the object's variant, set at t = 0
  const objects = nodes.map((n, i) => { const o = { package: n.pkg, position: [r3(x + widths[i] / 2), 0, 0], yaw: 0, ...(n.finish ? { variant: n.finish } : {}) }; x += widths[i] + gap; return o; });
  const name = path.basename(src, ".arch").replaceAll("-", "_");
  const scene = { objects, links, settle: 0, script, from: `archetype examples/${path.basename(src)}` };
  fs.writeFileSync(path.join(outDir, name + ".json"),
    "{" + Object.entries(scene).map(([k, v]) => `"${k}":${JSON.stringify(v)}`).join(",\n ") + "}\n");
  console.log(`${name}: ${objects.length} objects, ${links.length} links, ${script.length} steps`);
}
