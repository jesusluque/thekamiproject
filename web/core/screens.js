// Pictures carried by ports on a receiver's screen: a canvas texture emitted by the screen material (three.js).
// The encodings and layer sets themselves are in encodings.js (no three.js).
import * as THREE from "three";
import { planarUV } from "./twin.js";
export { ENCODINGS, LAYER_SETS } from "./encodings.js";

/** The screen of a receiver: the material of its emissive_texture effect, with a canvas to paint and a planar uv1. */
export function findScreen(s) {
  const e = s.tw.B.effects.find((x) => x.kind === "emissive_texture" && x.target) || s.tw.B.effects.find((x) => /screen|crt|display/i.test(x.target || ""));
  const mats = e ? s.tw.mats.get(e.target) : null;
  if (!mats || !mats.length) return null;
  const canvas = document.createElement("canvas"); canvas.width = 1024; canvas.height = 768;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.channel = 1;      // the screen's own uv1: a planar projection over the tube face (its uv0 tiles the raster)
  s.tw.group.traverse((o) => {
    if (o.isMesh && (Array.isArray(o.material) ? o.material : [o.material]).some((m) => mats.includes(m))) planarUV(o);
  });
  for (const m of mats) { m.userData.origEmissiveMap = m.emissiveMap; m.userData.origMap = m.map; }
  return { mats, canvas, tex };
}
