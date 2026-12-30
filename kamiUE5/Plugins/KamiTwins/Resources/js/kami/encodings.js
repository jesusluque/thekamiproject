// The encodings of an out-port's arrays as text, for the MCP views (the pictures themselves are drawn in pictures.js).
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
/** Screen RAM of n columns: cells [[k], code] -> [{row, text}], ch(code) the character. */
const page = (ch) => (cells) => zxText(cells.map(([[k], v]) => [[Math.floor(k / 40), k % 40], ch(Math.round(v))]));
/** A C64 screen code (0 @, 1..26 A..Z, 32..63 as ASCII; +128 reversed). */
const c64 = (v) => { const c = v & 127; return c < 32 ? c + 64 : c < 64 ? c : 32; };
export const ENCODINGS = { zx_spectrum_char: zxText, ascii: zxText, c64_screen_code: page(c64), apple_ii_ascii: page((v) => v) };
