// The pictures carried by video out-ports, drawn as plain pixels (no canvas, no three.js: the browser, Blender's engine and
// Unreal's QuickJS can all run this). picture(source) picks who draws an out-port:
//   a port's own `layer_set` (Commodore 64, Apple II, Atari 2600, ZX Spectrum), or the console's screen code (NES, Mega
//   Drive, PlayStation): their twins say which screen is up, and what is on it is drawn here, in our own graphics.
// draw(im, fields, cells, t): im = {w, h, px: Uint8Array RGBA}, fields = the port's fields, cells = its array, t = seconds.
import { C64, APPLE, ZX } from "./screen_fonts.js";

const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const on = (v) => Number(v ?? 0) > 0.5, int = (v) => Math.round(Number(v ?? 0)) || 0, mod = (a, n) => ((a % n) + n) % n;

export const image = (w, h) => ({ w, h, px: new Uint8Array(w * h * 4).fill(255) });
function rect(im, x, y, w, h, c) {
  const x0 = Math.max(0, Math.round(x)), x1 = Math.min(im.w, Math.round(x + w)), y0 = Math.max(0, Math.round(y)), y1 = Math.min(im.h, Math.round(y + h));
  for (let j = y0; j < y1; j++) for (let i = x0, k = (j * im.w + x0) * 4; i < x1; i++, k += 4) { im.px[k] = c[0]; im.px[k + 1] = c[1]; im.px[k + 2] = c[2]; }
}
/** A glyph of n rows of `bits` dots (the most significant bit on the left), each dot s pixels. */
function glyph(im, font, at, n, bits, x, y, ink, paper = null, s = 1) {
  for (let j = 0; j < n; j++) for (let q = 0; q < bits; q++) {
    const c = (font[at + j] >> (bits - 1 - q)) & 1 ? ink : paper;
    if (c) rect(im, x + q * s, y + j * s, s, s, c);
  }
}
/** ASCII text in the ZX's 8 x 8 letters. */
function text(im, str, x, y, ink, s = 1, step = 8) {
  [...str].forEach((ch, i) => { const c = ch.charCodeAt(0); if (c > 32 && c < 127) glyph(im, ZX, (c - 32) * 8, 8, 8, x + i * step * s, y, ink, null, s); });
}
const centred = (im, str, y, ink, s = 1, step = 8) => text(im, str, (im.w - str.length * step * s) / 2, y, ink, s, step);
/** A flat triangle. */
function tri(im, a, b, c, col) {
  const e = (p, q, x, y) => (q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0]);
  const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]))), x1 = Math.min(im.w - 1, Math.ceil(Math.max(a[0], b[0], c[0])));
  const y0 = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))), y1 = Math.min(im.h - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
  const A = e(a, b, c[0], c[1]); if (!A) return;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const u = e(a, b, x + 0.5, y + 0.5) / A, v = e(b, c, x + 0.5, y + 0.5) / A, w = e(c, a, x + 0.5, y + 0.5) / A;
    if (u >= 0 && v >= 0 && w >= 0) { const k = (y * im.w + x) * 4; im.px[k] = col[0]; im.px[k + 1] = col[1]; im.px[k + 2] = col[2]; }
  }
}
const noise = (n) => { let v = (n ^ 0x9e3779b9) >>> 0; v = Math.imul(v ^ (v >>> 16), 0x45d9f3b); v = Math.imul(v ^ (v >>> 16), 0x45d9f3b); return ((v ^ (v >>> 16)) >>> 0) / 4294967296; };
const BLACK = [0, 0, 0], WHITE = [235, 235, 235];

// ---- Commodore 64: 320 x 200 of 8 x 8 characters in a border (Pepto's palette), the cursor a reversed cell
const PEPTO = ["#000000", "#ffffff", "#68372b", "#70a4b2", "#6f3d86", "#588d43", "#352879", "#b8c76f", "#6f4f25", "#433900", "#9a6759", "#444444", "#6c6c6c", "#9ad284", "#6c5eb5", "#959595"].map(hex);
function c64(im, f, cells) {
  rect(im, 0, 0, im.w, im.h, BLACK);
  if (!on(f.video)) return;
  rect(im, 0, 0, im.w, im.h, PEPTO[mod(int(f.border), 16)]);
  const paper = PEPTO[mod(int(f.background), 16)], ink = PEPTO[14], cur = on(f.cursor_on) ? int(f.cursor_row) * 40 + int(f.cursor_col) : -1;
  rect(im, 32, 23, 320, 200, paper);
  for (const [[k], v] of cells) {
    const code = int(v); if (k >= 1000 || (code === 32 && k !== cur)) continue;
    const rev = (code >= 128) !== (k === cur);
    glyph(im, C64, (code & 127) * 8, 8, 8, 32 + (k % 40) * 8, 23 + Math.floor(k / 40) * 8, rev ? paper : ink, rev ? ink : paper);
  }
}

// ---- Apple II: the 40 x 24 text page, 5 x 7 dots in 7 x 8 cells, white on black; the cursor flashes
function apple(im, f, cells) {
  rect(im, 0, 0, im.w, im.h, BLACK);
  if (!on(f.video)) return;
  const W = [233, 238, 245];
  for (const [[k], v] of cells) {
    const code = int(v); if (code <= 32 || code > 95 || k >= 960) continue;
    glyph(im, APPLE, (code - 32) * 7, 7, 5, 20 + (k % 40) * 7 + 1, 24 + Math.floor(k / 40) * 8, W);
  }
  if (on(f.flash)) rect(im, 20 + int(f.cursor_col) * 7, 24 + int(f.cursor_line) * 8, 7, 8, W);
}

// ---- ZX Spectrum: 256 x 192 of 8 x 8 characters in a border; the two lower rows on the border's colour
const ULA = ["#000000", "#0000d7", "#d70000", "#d700d7", "#00d700", "#00d7d7", "#d7d700", "#d7d7d7"].map(hex);
function zx(im, f, cells) {
  rect(im, 0, 0, im.w, im.h, BLACK);
  if (!on(f.video)) return;
  const b = ULA[int(f.border) & 7];
  rect(im, 0, 0, im.w, im.h, b); rect(im, 32, 24, 256, 176, ULA[7]);
  for (const [[r, c], v0] of cells) {
    const v = int(v0), code = v % 256; if (v <= 0 || r >= 24 || c >= 32) continue;
    let ink = r < 22 ? ULA[0] : on(f.ink_lower) ? ULA[7] : ULA[0], paper = r < 22 ? ULA[7] : b;
    if (v >= 256) [ink, paper] = [paper, ink];
    glyph(im, ZX, (code >= 32 && code < 144 ? code - 32 : 0) * 8, 8, 8, 32 + c * 8, 24 + r * 8, ink, paper);
  }
}

// ---- Atari 2600: the test cartridge's frame (kami engine's atari_2600_test_pattern): bars, the game's number, two players
function ntsc(hue, lum, colour) {
  const y = 0.08 + 0.115 * lum, u8 = (v) => Math.round(255 * Math.min(Math.max(v, 0), 1));
  if (!hue || !colour) return [u8(y), u8(y), u8(y)];
  const p = (180 - 24 * (hue - 1)) * Math.PI / 180, i = 0.32 * Math.cos(p), q = 0.32 * Math.sin(p);
  return [u8(y + 0.956 * i + 0.621 * q), u8(y - 0.272 * i - 0.647 * q), u8(y - 1.106 * i + 1.703 * q)];
}
const DIGIT = [, "010110010010111", "111001111100111", "111001011001111", "101101111001001", "111100111001111", "111100111101111", "111001010010010", "111101111101111"];
const PLAYER = [0b00111100, 0b01111110, 0b11011011, 0b11111111, 0b11111111, 0b00100100, 0b01011010, 0b10100101];
function atari(im, f) {
  const s = int(f.screen); rect(im, 0, 0, im.w, im.h, BLACK);
  if (s <= 0 || !on(f.powered ?? 1)) return;
  if (s === 1) { for (let r = 0; r < 48; r++) for (let c = 0; c < 40; c++) if (noise(r * 40 + c) < 0.5) rect(im, c * 4, r * 4, 4, 4, ntsc(Math.floor(noise(r * 97 + c * 7 + 5) * 16), Math.floor(noise(r * 31 + c * 13 + 9) * 8), true)); return; }
  const g = (s - 2) % 8 + 1, col = s < 10, edge = ntsc(0, 2, col);
  rect(im, 0, 0, 160, 4, edge); rect(im, 0, 188, 160, 4, edge); rect(im, 0, 0, 4, 192, edge); rect(im, 156, 0, 4, 192, edge);
  for (let k = 0; k < 8; k++) { rect(im, 4 + k * 19, 12, 19, 40, ntsc(((g - 1) * 2 + k) % 15 + 1, 4, col)); rect(im, 8 + k * 18, 160, 18, 20, ntsc(g % 15 + 1, k, col)); }
  for (let k = 0; k < 15; k++) if (DIGIT[g][k] === "1") rect(im, 62 + (k % 3) * 12, 64 + Math.floor(k / 3) * 12, 12, 12, ntsc(g * 3 % 15 + 1, 6, col));
  for (const [x, single, y, hue] of [[f.p0_x, f.p0_single, 140, 4], [f.p1_x, f.p1_single, 150, 9]]) {
    const w = on(single) ? 1 : 2;
    for (let j = 0; j < 8; j++) for (let q = 0; q < 8; q++) if ((PLAYER[j] >> (7 - q)) & 1) rect(im, 8 + int(x) + q * w, y + j, w, 1, ntsc(hue, 6, col));
  }
}

// ---- NES: video 0 a grey screen, 1 garbled tiles, 2 a clean game (a side-scroller of our own)
function nes(im, f, _, t) {
  const v = int(f.video);
  if (!on(f.powered ?? 1)) return rect(im, 0, 0, im.w, im.h, BLACK);
  if (v === 0) return rect(im, 0, 0, im.w, im.h, [124, 124, 124]);
  const sky = [92, 148, 252], hill = [0, 168, 0], brick = [104, 88, 168], dark = [40, 32, 88], sand = [188, 184, 252], x0 = Math.floor(t * 48);
  rect(im, 0, 0, 256, 240, sky);
  for (let k = 0; k < 6; k++) { const x = mod(k * 90 - x0 / 4, 540) - 90; rect(im, x + 8, 48 + (k % 3) * 18, 32, 8, WHITE); rect(im, x, 56 + (k % 3) * 18, 48, 8, WHITE); }
  for (let k = 0; k < 6; k++) { const x = mod(k * 110 - x0 / 2, 660) - 110; for (let j = 0; j < 6; j++) rect(im, x + j * 8, 200 - (j + 1) * 8, 96 - j * 16, 8, hill); }
  for (let c = Math.floor(x0 / 16); c * 16 - x0 < 256; c++) {
    const x = c * 16 - x0;
    for (let r = 0; r < 2; r++) { rect(im, x, 200 + r * 16, 16, 16, brick); rect(im, x, 200 + r * 16, 16, 1, sand); rect(im, x, 200 + r * 16, 1, 16, sand); rect(im, x + 7, 208 + r * 16, 9, 1, dark); rect(im, x + 15, 200 + r * 16, 1, 16, dark); }
    if (mod(c, 9) < 3) { rect(im, x, 136, 16, 16, brick); rect(im, x, 143, 16, 1, dark); rect(im, x + 7, 136, 1, 16, dark); }
    if (mod(c, 9) === 6) { const s = Math.abs(Math.sin(t * 5)) * 4 + 1; rect(im, x + 8 - s, 152, 2 * s, 14, [252, 160, 68]); }
  }
  const hop = Math.max(0, Math.sin(t * 2.6)) * 44, y = 184 - hop, leg = Math.floor(t * 9) % 2;
  // a little box robot with an aerial
  rect(im, 93, y - 14, 1, 4, dark); rect(im, 92, y - 16, 3, 3, [252, 116, 96]); rect(im, 85, y - 10, 17, 11, [240, 240, 240]); rect(im, 89, y - 7, 11, 5, [0, 64, 88]);
  rect(im, 91, y - 6, 2, 3, [88, 248, 152]); rect(im, 96, y - 6, 2, 3, [88, 248, 152]); rect(im, 86, y + 2, 15, 8, [248, 164, 60]); rect(im, 87 + leg * 3, y + 10, 4, 6, dark); rect(im, 96 - leg * 3, y + 10, 4, 6, dark);
  text(im, "SCORE", 24, 16, WHITE); text(im, String(Math.floor(t * 10) * 10).padStart(6, "0"), 24, 26, WHITE); text(im, "KAMI", 176, 16, WHITE); text(im, "1-1", 184, 26, WHITE);
  if (v === 1) {      // marginal contacts: tiles of the wrong bank, changing every few frames
    const src = im.px.slice(), n = Math.floor(t * 8);
    for (let r = 0; r < 30; r++) for (let c = 0; c < 32; c++) if (noise(r * 32 + c + n * 977) < 0.45) {
      const a = Math.floor(noise(r * 71 + c + n) * 32), b = Math.floor(noise(r * 13 + c * 5 + n) * 30);
      for (let j = 0; j < 8; j++) for (let q = 0; q < 8; q++) { const d = ((r * 8 + j) * 256 + c * 8 + q) * 4, e = ((b * 8 + j) * 256 + a * 8 + q) * 4; im.px[d] = src[e + 2]; im.px[d + 1] = src[e]; im.px[d + 2] = src[e + 1]; }
    }
  }
}

// ---- Mega Drive: 0 none, 1 a black raster, 2 the licence text, 3 / 4 the cartridge's test pattern at 50 / 60 Hz
function megadrive(im, f, _, t) {
  const s = int(f.screen); rect(im, 0, 0, im.w, im.h, BLACK);
  if (s === 2) { centred(im, "PRODUCED BY OR", 88, WHITE); centred(im, "UNDER LICENSE FROM", 104, WHITE); centred(im, "SEGA ENTERPRISES LTD.", 120, WHITE); }
  if (s < 3) return;
  for (let x = 0; x <= 320; x += 16) rect(im, x, 0, 1, 224, [72, 72, 72]);
  for (let y = 0; y <= 224; y += 16) rect(im, 0, y, 320, 1, [72, 72, 72]);
  [[219, 219, 219], [219, 219, 0], [0, 219, 219], [0, 219, 0], [219, 0, 219], [219, 0, 0], [0, 0, 219]].forEach((c, i) => rect(im, 48 + i * 32, 40, 32, 72, c));
  for (let i = 0; i < 8; i++) rect(im, 48 + i * 28, 120, 28, 24, [i * 36, i * 36, i * 36]);
  rect(im, 88, 156, 144, 28, BLACK); centred(im, s === 3 ? "PAL 50 Hz" : "NTSC 60 Hz", 162, WHITE, 2, 7);
  rect(im, 48 + mod(t * 60, 216), 192, 8, 8, [255, 109, 0]);      // a block that moves: the machine is running
}

// ---- PlayStation: 1 the start-up screen, 2 the disc's licence screen, 3 the game (flat polygons of our own), 4 the menu
function ps1(im, f, _, t) {
  const s = int(f.screen); rect(im, 0, 0, im.w, im.h, BLACK);
  if (s === 1) {
    rect(im, 0, 0, 320, 240, [180, 180, 180]);
    const o = [160, 98], d = 44; tri(im, [o[0], o[1] - d], [o[0] + d, o[1]], [o[0] - d, o[1]], [240, 160, 32]); tri(im, [o[0], o[1] + d], [o[0] + d, o[1]], [o[0] - d, o[1]], [212, 84, 16]);
    tri(im, [o[0] - 14, o[1]], [o[0] + 14, o[1] - 14], [o[0] + 14, o[1] + 14], [250, 214, 90]);
    centred(im, "SONY", 160, [40, 40, 40], 2); centred(im, "COMPUTER ENTERTAINMENT", 184, [40, 40, 40]);
  } else if (s === 2) {
    centred(im, "PlayStation", 96, WHITE, 3, 7); centred(im, "Licensed by", 150, [170, 170, 170]); centred(im, "Sony Computer Entertainment", 162, [170, 170, 170]);
  } else if (s === 4) {
    rect(im, 0, 0, 320, 240, [40, 32, 104]); rect(im, 40, 64, 240, 40, [88, 72, 176]); rect(im, 40, 128, 240, 40, [88, 72, 176]);
    centred(im, "MEMORY CARD", 76, WHITE, 2); centred(im, "CD PLAYER", 140, WHITE, 2);
  } else if (s === 3) {
    for (let y = 0; y < 120; y += 4) rect(im, 0, y, 320, 4, [24 + y * 0.7, 40 + y * 0.9, 110 + y]);
    rect(im, 0, 120, 320, 120, [52, 140, 58]);
    for (let r = 0; r < 14; r++) {      // the road: bands that come nearer
      const z0 = 14 - r - mod(t * 5, 1), z1 = z0 - 1, y = (z) => 120 + 110 / Math.max(z, 0.35), w = (z) => 210 / Math.max(z, 0.35), n = mod(Math.floor(t * 5) + 14 - r, 2), bend = (z) => 160 + Math.sin(t * 0.7) * z * z * 1.6;
      if (z0 < 0.35) continue;
      rect(im, 0, y(z0), 320, y(z1) - y(z0) + 1, n ? [40, 120, 48] : [52, 140, 58]);
      const a = [bend(z0) - w(z0), y(z0)], b = [bend(z0) + w(z0), y(z0)], c = [bend(z1) + w(z1), y(z1) + 1], d = [bend(z1) - w(z1), y(z1) + 1], g = n ? [96, 96, 104] : [108, 108, 116];
      tri(im, a, b, c, g); tri(im, a, c, d, g);
      if (n) { const e = [bend(z0) - w(z0) * 0.03, y(z0)], h = [bend(z0) + w(z0) * 0.03, y(z0)], i = [bend(z1) + w(z1) * 0.03, y(z1)], j = [bend(z1) - w(z1) * 0.03, y(z1)]; tri(im, e, h, i, WHITE); tri(im, e, i, j, WHITE); }
    }
    const a = Math.sin(t * 0.7) * 0.35, V = [[-1, -0.35, -1.6], [1, -0.35, -1.6], [1, -0.35, 1.6], [-1, -0.35, 1.6], [-0.7, 0.5, -0.8], [0.7, 0.5, -0.8], [0.7, 0.5, 0.5], [-0.7, 0.5, 0.5]].map(([x, y, z]) => {
      const X = x * Math.cos(a) + z * Math.sin(a), Z = z * Math.cos(a) - x * Math.sin(a) + 5.4; return [160 + 150 * X / Z, 196 - 150 * (y - 0.1) / Z - Math.sin(t * 30) * 0.6, Z]; });
    const F = [[4, 5, 6, 7, [232, 40, 48]], [0, 1, 5, 4, [150, 16, 28]], [1, 2, 6, 5, [190, 24, 36]], [3, 0, 4, 7, [190, 24, 36]], [2, 3, 7, 6, [60, 90, 130]]];
    F.sort((p, q) => q.slice(0, 4).reduce((n, i) => n + V[i][2], 0) - p.slice(0, 4).reduce((n, i) => n + V[i][2], 0));
    for (const [i, j, k, l, c] of F) { tri(im, V[i], V[j], V[k], c); tri(im, V[i], V[k], V[l], c); }
    text(im, `LAP 1/3`, 16, 14, WHITE); text(im, `${(120 + 18 * Math.sin(t)).toFixed(0)} km/h`, 232, 14, [250, 214, 90]);
  }
}

/** What a set shows on an input that is linked but brings nothing: snow on the aerial, black on a video input. */
export const NOTHING = {
  rf_video: { w: 160, h: 120, draw(im, _, __, t) { const n = Math.floor(t * 30) * 7919; for (let k = 0; k < im.w * im.h; k++) { const v = 24 + 180 * noise(k + n) ** 2; im.px[4 * k] = im.px[4 * k + 1] = im.px[4 * k + 2] = v; } } },
  composite: { w: 16, h: 12, draw(im) { rect(im, 0, 0, im.w, im.h, BLACK); } },
};
NOTHING.rgb = NOTHING.composite;

const BY_SET = { commodore_c64_text: { w: 384, h: 247, draw: c64 }, apple_ii_text: { w: 320, h: 240, draw: apple }, zx_spectrum_text: { w: 320, h: 240, draw: zx }, atari_2600_test_pattern: { w: 160, h: 192, draw: atari } };
const BY_TWIN = { nes_001: { w: 256, h: 240, draw: nes }, megadrive_1601: { w: 320, h: 224, draw: megadrive }, ps1_scph1001: { w: 320, h: 240, draw: ps1 } };

/** Who draws what an out-port sends: {w, h, draw}, or null where nobody can. */
export const picture = (twin, port) => BY_SET[port.layer_set] || (["rf_video", "composite", "rgb"].includes(port.kind) ? BY_TWIN[twin] : null) || null;
