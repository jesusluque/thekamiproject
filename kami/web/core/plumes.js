// Where the twins burn, smoke and steam, and how strongly: read from the small fixed shapes they show (steam_spout,
// flame_core, smoke_plume...). The web viewer simulates the air there (app/fluid.js); Blender does it with its own fluids.
import * as THREE from "three";

export const SHAPE = /^(steam|drop_steam|smoke|flame|plume|vapou?r)/;
const kindOf = (name) => (/^flame/.test(name) ? "fire" : /^smoke/.test(name) ? "smoke" : "steam");


// What the shapes cannot say: objects that burn or smoke without one, and sizes. W: width of the simulated air (m); r: source radius (m)
const SOURCES = {
  zippo_classic: { "fire": { W: 0.07, r: 0.0044, flat: 1, power: (S) => S.flame } },
  // the last of the water comes over as steam and spurts; the coffee in the pot goes on steaming
  moka_express6: { steam_spout: { power: (S) => Math.max(S.sputter, S.coffee_ml > 60 && S.water_C > 90 ? 0.55 : 0) } },
  weber_original57: { extra: [
    { name: "coals", kind: "coals", part: /^briquette_/, W: 0.95, r: 0.19, flat: 3, power: (S, C) => (C.lid_lift > 0.4 ? Math.min(1, S.lit * 1.2) : 0) },
    { name: "vent", kind: "smoke", part: /^damper_disc$/, W: 0.7, r: 0.03, power: (S, C) => (C.lid_lift > 0.4 ? 0 : S.lit > 0.02 ? Math.min(1, 0.35 + S.burn_g_s * 5) : 0) },
  ] },
};

/** The end a fixed shape comes out of, its direction and its radius there, in the shape's own frame. */
function mouth(o) {
  const pts = [], inv = o.matrixWorld.clone().invert(), v = new THREE.Vector3();
  o.traverse((m) => { const P = m.isMesh && m.geometry.attributes.position; if (P) for (let i = 0; i < P.count; i += Math.max(1, P.count >> 10)) pts.push(v.fromBufferAttribute(P, i).applyMatrix4(m.matrixWorld).clone()); });
  if (pts.length < 4) return null;
  const b = new THREE.Box3().setFromPoints(pts), size = b.getSize(new THREE.Vector3());
  // along its longest side; one that is wider than tall rises from its whole base
  let ax = new THREE.Vector3(0, 1, 0);
  if (size.y < 0.95 * Math.max(size.x, size.z)) { if (size.y < 0.6 * Math.min(size.x, size.z) + 1e-9 || Math.abs(size.x - size.z) < 0.15 * size.x) ax = null; else ax.set(size.x > size.z ? 1 : 0, 0, size.x > size.z ? 0 : 1); }
  if (ax) {      // refine: the line through the centres of the two halves (slanted jets)
    for (let k = 0; k < 3; k++) { const c = b.getCenter(new THREE.Vector3()), lo = new THREE.Vector3(), hi = new THREE.Vector3(); let a = 0, z = 0; for (const p of pts) if (p.clone().sub(c).dot(ax) < 0) { lo.add(p); a++; } else { hi.add(p); z++; } if (!a || !z) break; ax = hi.divideScalar(z).sub(lo.divideScalar(a)).normalize(); }
  }
  const dir = ax || new THREE.Vector3(0, 1, 0), t = pts.map((p) => p.dot(dir)), t0 = Math.min(...t), t1 = Math.max(...t), L = t1 - t0;
  const end = (f) => { const q = pts.filter((_, i) => f(t[i])), c = q.reduce((a, p) => a.add(p), new THREE.Vector3()).divideScalar(q.length); return { c, r: q.reduce((a, p) => Math.max(a, p.clone().sub(c).projectOnPlane(dir).length()), 0) }; };
  let A = end((x) => x < t0 + 0.12 * L); const Z = end((x) => x > t1 - 0.12 * L);
  if (ax && Z.r < 0.75 * A.r && !(dir.y > 0.8 && Z.r > 0.3 * A.r)) { A = Z; dir.negate(); }
  return { pos: A.c.applyMatrix4(inv), dir: dir.clone().transformDirection(inv), r: Math.min(A.r, 0.35 * Math.max(size.x, size.z)), L: Math.max(size.x, size.y, size.z), flat: ax ? 1 : 3 };
}

/** Where this object can burn, smoke or steam: [{s, name, kind, node, local: {pos, dir, r, flat}, r, W, foot, shapes}]. */
export function plumesOf(s) {
  const tw = s.tw, spec = SOURCES[s.id] || {}, list = [], groups = new Map();
  tw.group.updateMatrixWorld(true);
  for (const e of tw.B.effects) {
    const o = e.kind === "visibility" && tw.byPath.get(e.target), name = e.target?.split("/").pop();
    if (!o || !SHAPE.test(name)) continue;
    const kind = kindOf(name), key = kind === "fire" ? "fire:" + o.parent?.uuid : name.replace(/_\d+[a-z]?$/, "");   // steam_0a, steam_0b...: the wisps of one cloud
    if (groups.has(key)) { groups.get(key).shapes.push(o); continue; }
    const src = { s, name, kind, shapes: [o], ...(spec[kind] || spec[name] || {}) }; groups.set(key, src); list.push(src);
  }
  for (const x of spec.extra || []) { const at = [...tw.byPath].filter(([p]) => p.includes("/Bodies/") && x.part.test(p.split("/").pop())).map(([, o]) => o); if (at.length) list.push({ s, shapes: [], at, ...x }); }
  for (const src of [...list]) {
    const o = src.at?.[0] || src.shapes.find((q) => /core|outer/.test(q.name)) || src.shapes[0], was = o.scale.clone(), m = mouth(o); o.scale.copy(was);
    if (!m) { list.splice(list.indexOf(src), 1); continue; }
    src.node = o; src.local = m; src.foot = src.kind === "fire" ? 0.235 : 0.14;      // how high in its box of air the source is
    const r = src.r, W = src.W, flat = src.flat;
    src.r = r ?? m.r; src.W = W ?? Math.min(1.4, Math.max(0.12, src.kind === "steam" ? 5 * m.L : 3 * m.L)); src.flat = flat ?? m.flat;
    if (src.at) { const b = new THREE.Box3(); for (const q of src.at) b.expandByObject(q); const c = b.getCenter(new THREE.Vector3()); c.y = b.max.y + (src.lift ?? 0.01); m.pos = o.worldToLocal(c); m.up = true; }
    src.pos = new THREE.Vector3(); src.dir = new THREE.Vector3(0, 1, 0);
  }
  return list;
}
/** How strongly a source gives now (0 = not at all). */
export function powerOf(src) {
  if (src.power) return Math.max(0, Math.min(1, src.power(src.s.tw.S, src.s.tw.cv || {}) || 0));
  for (let o = src.node; o; o = o.parent) if (!o.visible) return 0;
  return 1;
}
