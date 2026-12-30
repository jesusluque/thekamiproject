// Which controls move a part: the ones tied to its joint, and those whose laws reach it (a pedal and the lid it opens).
// The laws are asked, not read: each control is moved on a copy of the twin's state and what changes is noted.

const FRAMES = 6, far = (c, v) => { const [a, b] = c.range || [0, 1]; return Math.abs(b - v) >= Math.abs(v - a) ? b : a; };

/** {control id: Set(effect names)} from the twin's rest state; kept on the twin. */
function reach(tw) {
  if (tw._reach) return tw._reach;
  const B = tw.B, sub = Math.min(B.substeps || 20, 20), dt = 1 / ((B.fps || 30) * sub), map = {};
  const run = (cv) => {
    let S = tw.fn.init(), t = 0; const out = [];
    for (let k = 0; k < FRAMES; k++) { for (let i = 0; i < sub; i++) { S = tw.fn.step(S, cv, t, dt); t += dt; } out.push(tw.fn.effects(S, cv, t)); }
    return out;
  };
  const cv0 = Object.fromEntries(B.controls.map((c) => [c.id, c.default]));
  try {
    const t0 = performance.now(), base = run(cv0);
    for (const c of B.controls) {
      if (performance.now() - t0 > 400) break;           // a heavy twin: the joints of the controls still answer
      const e = run({ ...cv0, [c.id]: far(c, c.default) });
      map[c.id] = new Set(B.effects.filter((x) => e.some((f, k) => Math.abs((+f[x.name] || 0) - (+base[k][x.name] || 0)) > 1e-6)).map((x) => x.name));
    }
  } catch (err) { console.warn(`${tw.id}: controls of a part: ${err.message}`); }
  return (tw._reach = map);
}

/** Control ids for a picked part, the most direct first. body: its body; prims: its prims, from the part up to the root. */
export function controlsOf(tw, body, prims = []) {
  const B = tw.B, out = new Set(), last = (p) => p.split("/").pop();
  const chain = [];                                      // the body and what carries it
  for (let b = body; b && chain.length < 8; ) { chain.push(b); b = B.joints.find((j) => j.child === b && j.parent !== b && !chain.includes(j.parent))?.parent; }
  const has = (e, joints, b) => (e.kind === "joint" ? joints.includes(last(e.target)) : prims.includes(e.target) && (!b || e.target.includes(`/Bodies/${b}`)));
  for (const b of chain.length ? chain : [null]) {
    const js = b ? B.joints.filter((j) => j.child === b).map((j) => j.id) : [];
    for (const c of B.controls) if (c.joint && js.includes(c.joint)) out.add(c.id);
    const fx = B.effects.filter((e) => e.target && has(e, js, b));
    if (fx.length) {
      const R = reach(tw), own = js.concat(b || []).map((x) => x.toLowerCase()), named = (c) => +own.some((x) => x.includes(c.id.toLowerCase()));
      const hits = B.controls.filter((c) => fx.some((e) => R[c.id]?.has(e.name)));
      // first the control named after the part, then the ones that move the fewest things
      hits.sort((x, y) => (named(y) - named(x)) || R[x.id].size - R[y.id].size);
      for (const c of hits) out.add(c.id);
    }
    if (out.size) break;
  }
  return [...out];
}

/** The body a control is on: its own joint's, else the one its law moves that goes by its name, else the first it moves. */
export function partOf(tw, cid) {
  const B = tw.B, c = B.controls.find((x) => x.id === cid), jt = new Map(B.joints.map((j) => [j.id, j]));
  if (c?.joint && jt.has(c.joint)) return jt.get(c.joint).child;
  const R = reach(tw)[cid];
  const js = B.effects.filter((e) => R?.has(e.name) && e.kind === "joint" && e.target).map((e) => jt.get(e.target.split("/").pop())).filter(Boolean);
  const k = cid.toLowerCase();
  return (js.find((j) => j.id.toLowerCase().includes(k)) || js[0])?.child || (tw.byPath.has(`${B.root}/Bodies/${cid}`) ? cid : null);
}
