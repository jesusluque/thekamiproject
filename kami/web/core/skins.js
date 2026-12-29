// Cloth, bellows and chains that hang from moving parts. The package says how: UsdSkel weights on the mesh and a Skeleton whose
// joints are the twin's own bodies (rel kami:skel:bodies). three's composer builds the skinned meshes; here their bones become
// those bodies, so they follow wherever the logic, the physics or the hand takes them.
import * as THREE from "three";

/** Bind the soft parts of a twin; `specs` is its composed layer. The number of meshes bound. */
export function bindSkin(tw, specs, bodyMatrices) {
  const meshes = [];
  tw.group.traverse((m) => { if (m.isSkinnedMesh) meshes.push(m); });
  if (!meshes.length) return 0;
  const key = Object.keys(specs).find((k) => /[. ]kami:skel:bodies$/.test(k));
  const F = key && specs[key].fields, to = F?.targetPaths?.length ? F.targetPaths : String(F?.default ?? "").match(/<[^>]+>/g) || [];   // three's text parser leaves a custom rel's targets as one string
  const bones = to.map((p) => tw.byPath.get(String(p).replace(/[<>]/g, "")));
  if (!bones.length || bones.some((b) => !b)) { console.warn(`${tw.id}: its skeleton names no bodies (kami:skel:bodies); soft parts stay as modelled`); return 0; }
  // every body at the pose the package is modelled in: there the weights leave each vertex where it is
  const B = tw.B, T = bodyMatrices(B, Object.fromEntries(B.joints.map((j) => [j.id, j.rest ?? 0])));
  for (const b of B.bodies) { const o = tw.byPath.get(`${B.root}/Bodies/${b}`); if (o) o.matrix.copy(T[b]).multiply(tw.rest[b]); }
  tw.group.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones, bones.map((x) => x.matrixWorld.clone().invert()));
  for (const m of meshes) {
    for (const c of [...m.children]) if (c.isBone) m.remove(c);      // the composer's own bones: the bodies take their place
    m.frustumCulled = false;
    m.bind(skeleton, m.matrixWorld.clone());
  }
  return meshes.length;
}
