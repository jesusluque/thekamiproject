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
  const byOut = Object.fromEntries(nodes.map((n) => [n.out, n.pkg]));
  const links = [], acts = [];
  for (const n of nodes) for (const raw of n.script.split("\n")) {
    const l = raw.trim();
    let m = /^# port (\w+) <- (\S+) (\w+)$/.exec(l);
    if (m) { links.push(`${byOut[m[2]]}.${m[3]} -> ${n.pkg}.${m[1]}`); continue; }
    m = /^([\d.]+)\s+(.+)$/.exec(l);
    if (m) acts.push([+m[1], n.pkg, m[2]]);
  }
  acts.sort((a, b) => a[0] - b[0]);
  // the clock in frames, as both engines count them (kami engine's frames_for: floor(seconds * fps)): an action runs
  // frames_for(its end) frames (`over d` = d, a press = PRESS 0.15 s, a set = 0), and each wait is written a little
  // over its frame count so that floor gives exactly the frames it means (10 frames = 0.3334, not 0.333 = 9)
  const FPS = 30, PRESS = 0.15, ff = (s) => Math.floor(s * FPS + 1e-6);
  const waitFor = (n) => {        // the shortest decimal whose floor(x * fps) is n frames
    for (const k of [10, 100, 1000, 1e4]) for (const x of [Math.round((n / FPS) * k) / k, Math.ceil((n / FPS) * k) / k]) if (ff(x) === n) return `wait ${x}`;
    return `wait ${(n + 0.5) / FPS}`;
  };
  const script = [];
  let f = 0;
  for (const [at, pkg, a] of acts) {
    const target = Math.round(at * FPS);
    if (target > f) { script.push(waitFor(target - f)); f = target; }
    script.push(`${pkg}: ${a}`);
    const over = /\bover\s+([\d.]+)/.exec(a);
    f += ff(over ? +over[1] : a.startsWith("press") ? PRESS : 0);
  }
  const end = Math.round(Math.max(...nodes.map((n) => n.dur)) * FPS);
  if (end > f) script.push(waitFor(end - f));
  const widths = nodes.map((n) => JSON.parse(fs.readFileSync(path.join(FLEXO, "package", n.pkg, "spec.json"), "utf8")).overall_mm[0] / 1000);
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
