// A set's screen in three.js: the picture of pictures.js, emitted by the screen material.
import * as THREE from "three";
import { planarUV } from "./twin.js";
import { image } from "./pictures.js";

/** The screen of a receiver: the material of its emissive_texture effect with a planar uv1, and show(picture | null). */
export function findScreen(s) {
  const e = s.tw.B.effects.find((x) => x.kind === "emissive_texture" && x.target) || s.tw.B.effects.find((x) => /screen|crt|display/i.test(x.target || ""));
  const mats = e ? s.tw.mats.get(e.target) : null;
  if (!mats || !mats.length) return null;
  s.tw.group.traverse((o) => {
    if (o.isMesh && (Array.isArray(o.material) ? o.material : [o.material]).some((m) => mats.includes(m))) planarUV(o);
  });
  for (const m of mats) { m.userData.origEmissiveMap = m.emissiveMap; m.userData.origMap = m.map; }
  const sheets = new Map();
  const sheet = (w, h) => {
    const k = `${w}x${h}`;
    if (!sheets.has(k)) {
      const canvas = document.createElement("canvas"); canvas.width = w; canvas.height = h;
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
      tex.channel = 1;      // the screen's own uv1: a planar projection over the tube face (its uv0 tiles the raster)
      sheets.set(k, { tex, g: canvas.getContext("2d"), im: image(w, h) });
    }
    return sheets.get(k);
  };
  let shown = null;
  return {
    mats,
    /** Paint a World.pictureOf(); null gives the set back its own test card. */
    show(p) {
      const sh = p && sheet(p.w, p.h), tex = sh?.tex || null;
      if (tex !== shown) {
        for (const m of mats) {
          m.emissiveMap = tex || m.userData.origEmissiveMap;     // emission only: the base stays the dark glass
          if (tex) m.emissive.setScalar(2.2); else m.emissive.copy(m.userData.base.emissive);
          m.needsUpdate = true;
        }
        shown = tex;
      }
      if (!sh) return;
      p.draw(sh.im, p.fields, p.cells, p.t);
      sh.g.putImageData(new ImageData(new Uint8ClampedArray(sh.im.px.buffer), p.w, p.h), 0, 0);
      tex.needsUpdate = true;
    },
  };
}
