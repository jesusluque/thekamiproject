// Pictures carried by ports: the encodings of an out-port's arrays (text for the MCP views) and the layer sets that
// draw them on a receiver's screen (a canvas texture emitted by the screen material).
import * as THREE from "three";
import { planarUV } from "./twin.js";

const ZX = ["#000000", "#0000d7", "#d70000", "#d700d7", "#00d700", "#00d7d7", "#d7d700", "#d7d7d7"];
function zxText(cells) {
  const rows = {};
  for (const [[r, c], v0] of cells) {
    const v = Math.round(v0) % 256;
    const ch = v === 127 ? "©" : v >= 32 && v < 127 ? String.fromCharCode(v) : " ";
    (rows[r] ||= {})[c] = ch;
  }
  const lines = [];
  for (const r of Object.keys(rows).map(Number).sort((a, b) => a - b)) {
    const cols = rows[r], n = Math.max(...Object.keys(cols).map(Number)) + 1;
    const line = Array.from({ length: n }, (_, c) => cols[c] ?? " ").join("").trimEnd();
    if (line) lines.push({ row: r, text: line });
  }
  return lines;
}
export const ENCODINGS = { zx_spectrum_char: zxText, ascii: zxText };

/** A layer set draws an out-port's frame description on a canvas (the receiver's screen). */
export const LAYER_SETS = {
  zx_spectrum_text(cv, pl, cells) {
    const g = cv.getContext("2d"), W = cv.width, H = cv.height;
    const bx = W * 32 / 320, by = H * 24 / 240, cw = (W - 2 * bx) / 32, ch = (H - 2 * by) / 24;
    g.fillStyle = ZX[Math.round(pl.fields.border ?? 7) & 7]; g.fillRect(0, 0, W, H);
    g.fillStyle = ZX[7]; g.fillRect(bx, by, W - 2 * bx, H - 2 * by);
    g.font = `900 ${Math.round(Math.min(ch * 1.1, cw / 0.62))}px "Menlo", "Courier New", monospace`; g.textBaseline = "middle"; g.textAlign = "center";
    const flash = (pl.fields.flash ?? 0) > 0.5;
    for (const [[r, c], v0] of cells) {
      if (r >= 24 || c >= 32) continue;
      const v = Math.round(v0), code = v % 256;
      const inv = (v >= 256) !== flash && v >= 256;
      if (code <= 32 && !inv) continue;
      const x = bx + c * cw, y = by + r * ch;
      if (inv) { g.fillStyle = ZX[0]; g.fillRect(x, y, cw, ch); }
      g.fillStyle = inv ? ZX[7] : ZX[0];
      const s = code === 127 ? "©" : code >= 32 && code < 127 ? String.fromCharCode(code) : "";
      if (s) g.fillText(s, x + cw / 2, y + ch / 2 + 1);
    }
  },
};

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
