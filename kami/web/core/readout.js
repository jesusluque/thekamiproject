// twin:doc:readout: the twin's own sentences for its state (python format subset: {x:.8g} {m:02.0f} {d:+.2f} {n:,.0f} {p:.0%}).
function pyfmt(v, spec) {
  const m = /^([+\- ]?)(0?)(\d*)(,?)(?:\.(\d+))?([fgd%]?)$/.exec(spec || "");
  if (!m) { return String(v); }
  const [, sign, zero, width, comma, prec, type0] = m;
  let type = type0;
  if (type === "%") { v *= 100; type = "f"; }
  let out;
  if (type === "f") { out = v.toFixed(+(prec || 6)); }
  else if (type === "g") { out = String(+v.toPrecision(+(prec || 6))); }
  else if (type === "d") { out = String(Math.round(v)); }
  else { out = String(v); }
  if (comma) { const [i, f] = out.split("."); out = i.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + (f != null ? "." + f : ""); }
  if (type0 === "%") { out += "%"; }
  if ((sign === "+" || sign === " ") && !out.startsWith("-")) { out = sign + out; }
  if (width) { out = /^[+\- ]/.test(out) && zero ? out[0] + out.slice(1).padStart(+width - 1, "0") : out.padStart(+width, zero ? "0" : " "); }
  return out;
}
export function readout(B, S, lang = "es") {
  const names = Object.keys(S);
  const vals = names.map((k) => Number(S[k]));
  const lines = [], used = new Set();
  for (const r of B.readout || []) {
    let ok = true;
    if (r.if) {
      try { ok = !!new Function(...names, `return (${r.if.replace(/\band\b/g, "&&").replace(/\bor\b/g, "||").replace(/\bnot\b/g, "!")});`)(...vals); }
      catch { ok = false; }
    }
    if (!ok) { continue; }
    const text = (r[lang] || r.en || "").replace(/\{(\w+)(?::([^}]*))?\}/g, (_, k, sp) => { used.add(k); return k in S ? pyfmt(Number(S[k]), sp) : "?"; });
    if (r.state) { used.add(r.state); }
    lines.push(text);
    if (r.stop) { break; }
  }
  return { text: lines.join(" "), used: [...used], lines };
}
