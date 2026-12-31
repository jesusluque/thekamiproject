// A flow of Twin Function nodes: the objects, the links between them, and every node's timed script.
//   - flowPlan: each action at its own time on one clock, overlapping where the scripts do. The Flow tab's "Run flow"
//     (web/app/modules/flow.js) and bin/kami-flows-run.mjs play this.
//   - flowScene: the same as a scene file's lines, one after another (bin/kami-arch-scene.mjs; run by kami web and
//     the flow engine alike). An action there waits for the one before it to end, so overlapping scripts come out later.
//   nodes: [{pkg, out, script, dur, finish}] (a node's flexo package, its output folder, its script, duration, finish)
//   -> {links: ["a.out -> b.in"], script: ["wait 0.3334", "pkg: press k1", …], variants: {pkg: slug}}
// The clock counts frames as both engines do (kami engine's frames_for: floor(seconds * fps)): an action runs
// frames_for(its end) frames (`over d` = d, a press = PRESS 0.15 s, a set = 0), and each wait is written a little over
// its frame count so that floor gives exactly the frames it means (10 frames = 0.3334, not 0.333 = 9).
export const FPS = 30, PRESS = 0.15;
const ff = (s) => Math.floor(s * FPS + 1e-6);
const waitFor = (n) => {        // the shortest decimal whose floor(x * fps) is n frames
  for (const k of [10, 100, 1000, 1e4]) for (const x of [Math.round((n / FPS) * k) / k, Math.ceil((n / FPS) * k) / k]) if (ff(x) === n) return `wait ${x}`;
  return `wait ${(n + 0.5) / FPS}`;
};

/** A twin node's package from its `twin` param (<any folder>/<id>/<id>.usda, with / or \), or null. */
export const packageOf = (twin) => /(?:^|[\\/])([^\\/]+)[\\/]\1\.usd[acz]?$/.exec(String(twin || ""))?.[1] || null;

// A node's script as [[t, action]] on the runtime's clock (web/core/script.js parseActions): "<t> act" at t, "+dt act"
// dt after the previous action's end, a bare "act" PRESS after it (at 0 for the first); `wait s` only moves the clock.
// An action's end is reckoned as for a button control (a press its hold, a set its `over` or 0, a type its keys).
const typeArgs = (a) => {
  const w = a.trim().split(/\s+/).slice(1);
  let gap = PRESS;
  if (w.length > 1 && Number.isFinite(+w[w.length - 1])) gap = +w.pop();
  return { keys: [...w.join(" ").replace(/^["']|["']$/g, "")].filter((c) => !/\s/.test(c)).length, gap };
};
const typeLength = (a) => { if (!/^type\s/i.test(a)) return 0; const { keys, gap } = typeArgs(a); return keys * (PRESS + gap); };
export function timed(script) {
  const out = [];
  let cursor = 0, acted = false;
  for (const raw of String(script || "").replace(/;/g, "\n").split("\n")) {
    const l = raw.trim().startsWith("type") || raw.includes(" type ") ? raw.trim() : raw.split("#")[0].trim();
    if (!l) continue;
    let m, t, a;
    if ((m = /^\+([\d.]+)\s+(.+)$/.exec(l))) { t = cursor + +m[1]; a = m[2]; }
    else if ((m = /^([\d.]+)\s+(.+)$/.exec(l))) { t = +m[1]; a = m[2]; }
    else { t = cursor + (acted ? PRESS : 0); a = l; }
    const [verb, ...args] = a.split(/\s+/), v = verb.toLowerCase();
    if (v === "wait") { cursor = t + (args.length ? +args[0] : 0); continue; }
    const over = /\bover\s+([\d.]+)/i.exec(a);
    const d = ["press", "hold", "tap"].includes(v) ? (args.length > 1 ? +args[1] : PRESS) : over ? +over[1] : v === "type" ? typeLength(a) : 0;
    out.push([+t.toFixed(6), a]); cursor = t + d; acted = true;
  }
  return out;
}

/** A node script's "# port <in> <- <upstream output> <out>" lines. */
export const portLines = (script) => String(script || "").split("\n").map((l) => /^# port (\w+) <- (\S+) (\w+)$/.exec(l.trim()))
  .filter(Boolean).map(([, to, out, from]) => ({ to, out, from }));

/** A node script's "# stand on <object>[/<part>] [dx dy dz] [turn rx ry rz]" line: where the object goes in the scene, on
 *  another one (mm from the middle of the part's top, x right, y up, z to the front; turned in degrees), or null. */
export function standOf(script) {
  const m = /^# stand on ([\w-]+)(?:\/(\w+))?((?:\s+-?[\d.]+){3})?(?:\s+turn((?:\s+-?[\d.]+){3}))?\s*$/m.exec(String(script || ""));
  const n = (t) => (t ? t.trim().split(/\s+/).map(Number) : [0, 0, 0]);
  return m && { on: m[1], part: m[2] || null, off: n(m[3]), turn: n(m[4]) };
}

/** {links: ["a.out -> b.in"], variants: {pkg: finish}, acts: [[t, pkg, action]] by time, end: seconds}. */
export function flowPlan(nodes) {
  const byOut = Object.fromEntries(nodes.map((n) => [n.out, n.pkg]));
  const links = nodes.flatMap((n) => portLines(n.script).map((p) => `${byOut[p.out]}.${p.from} -> ${n.pkg}.${p.to}`));
  const acts = nodes.flatMap((n) => timed(n.script).map(([t, a]) => [t, n.pkg, a])).sort((a, b) => a[0] - b[0]);
  const variants = Object.fromEntries(nodes.filter((n) => n.finish).map((n) => [n.pkg, n.finish]));
  const stands = Object.fromEntries(nodes.map((n) => [n.pkg, standOf(n.script)]).filter(([, s]) => s));
  return { links, variants, stands, acts, end: Math.max(...nodes.map((n) => n.dur)) };
}

export function flowScene(nodes) {
  const { links, variants, acts, end: last } = flowPlan(nodes);
  const script = [];
  let f = 0;
  for (const [at, pkg, a] of acts) {
    const target = Math.round(at * FPS);
    if (target > f) { script.push(waitFor(target - f)); f = target; }
    script.push(`${pkg}: ${a}`);
    const over = /\bover\s+([\d.]+)/.exec(a);
    f += ff(over ? +over[1] : a.startsWith("press") ? PRESS : typeLength(a));
  }
  const end = Math.round(last * FPS);
  if (end > f) script.push(waitFor(end - f));
  return { links, script, variants };
}
