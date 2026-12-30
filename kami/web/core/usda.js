// USDA text -> layer specs (three's USDAParser) -> the twin's Function block (as flexo's tools/twin_runtime.py reads it).
// A package may be several layers (docs/SPEC.md §3): the root's subLayers, USDA or USDC, are composed here.
import { USDAParser } from "three/addons/loaders/usd/USDAParser.js";
import { USDCParser } from "three/addons/loaders/usd/USDCParser.js";

// ------------------------------------------------------------------ big numeric arrays, outside three's parser
// Most of a package's text is mesh arrays (normals, UVs, indices, points) on single lines of megabytes, which three's
// parser scans character by character and then builds as nested arrays. They are taken out of the text first, read
// natively in one pass into one flat array (same values, same order), and a short placeholder stands in their place.
const BIGARRAY = /^[ \t]*(?:custom |uniform )*(?:point|normal|vector|color|float|double|half|int|uint|texCoord)[\w]*\[\] [\w:]+ = \[/gm;
const MARK = "[9.87654321e+307, ";
let BIG = [];
function extractArrays(text) {
  BIG = [];
  const out = [];
  let last = 0, m;
  BIGARRAY.lastIndex = 0;
  while ((m = BIGARRAY.exec(text))) {
    const a = BIGARRAY.lastIndex - 1, b = text.indexOf("]", a);
    if (b < 0) break;
    if (b - a > 4096 && text.lastIndexOf("\n", b) < a) {          // one line, large
      let body = text.slice(a + 1, b).replace(/[()]/g, "").trimEnd();
      if (body.endsWith(",")) body = body.slice(0, -1);
      let v = null;
      try { v = JSON.parse("[" + body + "]"); } catch { v = null; }
      if (v) { out.push(text.slice(last, a), MARK + BIG.length + "]"); BIG.push(v); last = b + 1; }
    }
    BIGARRAY.lastIndex = b + 1;
  }
  out.push(text.slice(last));
  return out.join("");
}
const parseValue = USDAParser.prototype._parseAttributeValue;
USDAParser.prototype._parseAttributeValue = function (type, raw) {
  if (typeof raw === "string" && raw.length < 40) {
    const s = raw.trim();
    if (s.startsWith(MARK)) { const v = BIG[+s.slice(MARK.length, -1)]; if (v) return v; }
  }
  return parseValue.call(this, type, raw);
};

// ------------------------------------------------------------------ USDA text: triple-quoted strings, done right
// three's USDAParser finds ''' / """ anywhere, even inside another string (a ZX Spectrum key is labelled '''), and
// then mis-reads the rest of the layer. Here every string is scanned in order and each triple-quoted one becomes an
// ordinary "..." string with \n and \" escapes, so the parser never sees a triple quote.
// The parser also counts [ ] ( ) { } inside strings (an unbalanced "[1, 10)" in a script comment swallows the rest of
// the prim), so inside strings they become private-use characters, and Layer.str turns them back.
const BR = { "[": "\uE05B", "]": "\uE05D", "(": "\uE028", ")": "\uE029", "{": "\uE07B", "}": "\uE07D" };
const UNBR = Object.fromEntries(Object.entries(BR).map(([a, b]) => [b, a]));
const hideBr = (s) => s.replace(/[[\](){}]/g, (c) => BR[c]);
export const showBr = (s) => s.replace(/[\uE05B\uE05D\uE028\uE029\uE07B\uE07D]/g, (c) => UNBR[c]);
export function normalizeUsda(text) {
  const out = [];
  let i = 0, last = 0;
  const n = text.length;
  const next = /["'#]/g;                               // only quotes and comments matter: jump between them
  while (i < n) {
    next.lastIndex = i;
    if (!next.test(text)) break;
    i = next.lastIndex - 1;
    const ch = text.charCodeAt(i);
    if (ch === 35) {                                   // # comment to the end of the line
      const e = text.indexOf("\n", i); i = e < 0 ? n : e; continue;
    }
    if (ch === 34 || ch === 39) {                      // " or '
      const q = text[i];
      if (text[i + 1] === q && text[i + 2] === q) {   // triple
        const end = text.indexOf(q + q + q, i + 3);
        const body = text.slice(i + 3, end < 0 ? n : end);
        out.push(text.slice(last, i));
        let b = "";
        for (let k = 0; k < body.length; k++) {
          const c = body[k];
          if (c === "\\") { b += c + (body[k + 1] ?? ""); k++; }
          else if (c === '"') b += '\\"';
          else if (c === "'") b += "\\'";
          else if (c === "\n") b += "\\n";
          else if (c !== "\r") b += BR[c] || c;
        }
        out.push('"' + b + '"');
        i = end < 0 ? n : end + 3; last = i; continue;
      }
      const s0 = i;
      for (i = i + 1; i < n; i++) {                   // single-line string with escapes
        const c = text.charCodeAt(i);
        if (c === 92) i++; else if (text[i] === q || c === 10) break;
      }
      i++;
      const seg = text.slice(s0 + 1, i - 1);
      if (seg.includes("\'\'\'") || seg.includes('"""')) {   // a triple inside: escape its quotes for the parser
        out.push(text.slice(last, s0 + 1));
        out.push(hideBr(seg.replace(/(^|[^\\])(['"])/g, "$1\\$2").replace(/(^|[^\\])(['"])/g, "$1\\$2")));
        last = i - 1;
      } else if (/[[\](){}]/.test(seg)) {
        out.push(text.slice(last, s0 + 1), hideBr(seg));
        last = i - 1;
      }
      continue;
    }
    i++;
  }
  out.push(text.slice(last));
  return out.join("");
}

/** One USDA layer's text -> specsByPath. `over` prims are read as `def` (three's parser skips them); composition
 *  keeps a weaker layer's type when the stronger one has none. */
export function parseUsdaLayer(text) {
  text = text.replace(/^([ \t]*)over(?=[ \t]+(?:[A-Za-z_]\w*[ \t]+)?")/gm, "$1def");
  // an attribute declared with metadata and no value ("asset inputs:file (" … ")", whose value a variant gives) is
  // read by three's parser as a stray ")" that closes the prim: its metadata is dropped here
  text = text.replace(/^([ \t]*(?:custom |uniform )*[A-Za-z]\w*(?:\[\])? [A-Za-z_][\w:]*) \(\n(?:[ \t]+[^\n()]*\n)*?[ \t]*\)[ \t]*$/gm, "$1");
  const data = new USDAParser().parseData(normalizeUsda(extractArrays(text)));
  BIG = [];
  return data.specsByPath;
}
/** A USDC layer (ArrayBuffer) -> specsByPath. */
export const parseUsdcLayer = (buf) => new USDCParser().parseData(buf).specsByPath;
export const isUsdc = (buf) => buf.byteLength >= 8 && new TextDecoder().decode(new Uint8Array(buf, 0, 8)) === "PXR-USDC";

/** The subLayers a USDA layer's header names, strongest first. */
export function subLayersOf(text) {
  const head = text.slice(0, 65536), m = /^\(([\s\S]*?)^\)/m.exec(head.slice(head.indexOf("\n") + 1));
  const sl = m && /subLayers\s*=\s*\[([^\]]*)\]/.exec(m[1]);
  return sl ? [...sl[1].matchAll(/@([^@]+)@/g)].map((x) => x[1]) : [];
}

/** Layers (specsByPath, strongest first) -> one specsByPath: per spec, the strongest opinion of each field; prim
 *  children and property lists united in order; property keys made canonical ("/p.string name" -> "/p.name"). */
export function composeLayers(layers) {
  if (layers.length === 1) return layers[0];
  const out = {};
  const key = (k) => { const d = k.indexOf(".", k.lastIndexOf("/")); if (d < 0) return k; const sp = k.lastIndexOf(" "); return sp > d ? k.slice(0, d + 1) + k.slice(sp + 1) : k; };
  const union = (a, b) => { const s = new Set(a); return [...a, ...b.filter((x) => !s.has(x))]; };
  for (const specs of layers) {
    for (const [k0, spec] of Object.entries(specs)) {
      const k = key(k0), have = out[k];
      if (!have) { out[k] = { specType: spec.specType, fields: { ...spec.fields } }; continue; }
      const F = have.fields;
      for (const [f, v] of Object.entries(spec.fields)) {
        if (!(f in F)) F[f] = v;
        else if ((f === "primChildren" || f === "properties") && Array.isArray(F[f]) && Array.isArray(v)) F[f] = union(F[f], v);
        else if (f === "typeName" && !F[f] && v) F[f] = v;
      }
    }
  }
  return out;
}

/** Internal references ("prepend references = </root/Bodies/a/part>": a part repeated without its points) resolved in
 *  place: the prim gets the fields, properties and children of its target as the weaker opinion, with the paths under
 *  the target renamed. three's composer only follows references to other files, and left those parts empty. */
export function resolveInternalRefs(specs) {
  const inner = (s) => { const r = s.fields?.references; if (!r) return []; return [...JSON.stringify(r).replace(/@[^@]*@(?:<[^>]*>)?/g, "").matchAll(/<(\/[^>]+)>/g)].map((m) => m[1]); };
  const from = Object.keys(specs).filter((k) => inner(specs[k]).length);
  if (!from.length) return specs;
  const under = new Map();                    // prim path -> the specs at it and below it
  const keys = Object.keys(specs), subtree = (p) => { if (!under.has(p)) under.set(p, keys.filter((k) => k === p || k.startsWith(p + "/") || k.startsWith(p + "."))); return under.get(p); };
  const done = new Set(), out = { ...specs };
  const resolve = (k, trail) => {
    if (done.has(k) || trail.includes(k)) return;
    for (const to of inner(specs[k])) {
      if (!specs[to] || k === to || k.startsWith(to + "/")) continue;
      for (const q of subtree(to)) if (q !== k && inner(specs[q]).length) resolve(q, [...trail, k]);
      const re = (v) => typeof v === "string" && (v === to || v.startsWith(to + "/") || v.startsWith(to + ".")) ? k + v.slice(to.length) : Array.isArray(v) && typeof v[0] === "string" ? v.map(re) : v;
      const weak = {};
      for (const q of Object.keys(out)) if (q === to || q.startsWith(to + "/") || q.startsWith(to + ".")) {
        const F = {};
        for (const [f, v] of Object.entries(out[q].fields)) if (f !== "references") F[f] = re(v);
        weak[k + q.slice(to.length)] = { specType: out[q].specType, fields: F };
      }
      const mine = {};
      for (const q of subtree(k)) mine[q] = out[q];
      Object.assign(out, composeLayers([mine, weak]));
    }
    done.add(k);
    const { references, ...rest } = out[k].fields;
    out[k] = { specType: out[k].specType, fields: rest };
  };
  for (const k of from) resolve(k, []);
  return out;
}

// ------------------------------------------------------------------ variantSets (docs/SPEC.md 0.8.1 §4.1: colorway)
// three's parser mis-reads a variantSet block (and loses the prims after it), so each block is cut out of the text
// here and every variant's body kept as its own small layer; the selected variant is composed over the layer as the
// strongest opinion. A colorway variant only overrides material inputs under /<root>/Looks, so a later change of
// finish rebuilds just those materials (Twin.setVariant).
function skipStr(text, k) {                  // k at a quote or @: the index of its closing character
  const q = text[k];
  if (q !== "@" && text.startsWith(q + q + q, k)) { const e = text.indexOf(q + q + q, k + 3); return e < 0 ? text.length : e + 2; }
  for (k++; k < text.length && text[k] !== q; k++) if (q !== "@" && text[k] === "\\") k++;
  return k;
}
function closeBrace(text, i) {               // i at "{": the index of its "}"
  let d = 0;
  for (let k = i; k < text.length; k++) {
    const c = text[k];
    if (c === '"' || c === "'" || c === "@") k = skipStr(text, k);
    else if (c === "#") { k = text.indexOf("\n", k); if (k < 0) return -1; }
    else if (c === "{") d++;
    else if (c === "}" && --d === 0) return k;
  }
  return -1;
}
function primPathAt(text, pos, indent, root) {
  if (indent <= 4) return root;              // on the root prim, as SPEC wants the colorway set
  const re = /^([ \t]*)(?:def|over|class)\b[^\n"]*"([^"]+)"/gm, st = [];
  let m;
  while ((m = re.exec(text)) && m.index < pos) { while (st.length && st[st.length - 1][0] >= m[1].length) st.pop(); st.push([m[1].length, m[2]]); }
  return "/" + st.filter((x) => x[0] < indent).map((x) => x[1]).join("/");
}
/** A USDA root layer's text -> {text without its variantSet blocks, sets: [{prim, set, bodies: {name: text}}]}. */
export function cutVariants(text) {
  const sets = [], re = /^([ \t]*)variantSet "(\w+)" = \{[ \t]*$/gm;
  if (!/^[ \t]*variantSet "/m.test(text)) return { text, sets };
  const dp = /defaultPrim = "([^"]+)"/.exec(text.slice(0, 65536));
  const out = [];
  let last = 0, m;
  while ((m = re.exec(text))) {
    const open = text.indexOf("{", m.index), end = closeBrace(text, open);
    if (end < 0) break;
    const bodies = {}, inner = text.slice(open + 1, end), vr = /"([^"]+)"\s*(?:\([\s\S]*?\)\s*)?\{/g;
    let v;
    while ((v = vr.exec(inner))) {
      const b = inner.indexOf("{", v.index + v[0].length - 1), e = closeBrace(inner, b);
      if (e < 0) break;
      bodies[v[1]] = inner.slice(b + 1, e);
      vr.lastIndex = e + 1;
    }
    sets.push({ prim: primPathAt(text, m.index, m[1].replace(/\t/g, "    ").length, dp ? "/" + dp[1] : null), set: m[2], bodies });
    out.push(text.slice(last, m.index));
    last = end + 1; re.lastIndex = end + 1;
  }
  out.push(text.slice(last));
  return { text: out.join(""), sets };
}
/** One variant's body, placed at its prim -> specsByPath. */
function variantLayer(prim, body) {
  const parts = prim.split("/").filter(Boolean);
  return parseUsdaLayer(`#usda 1.0\n${parts.map((p) => `def "${p}"\n{\n`).join("")}${body}\n${"}\n".repeat(parts.length)}`);
}

/** USDA text -> {data (for USDComposer), L (Layer), B (twin block)}; `more` = the sublayers' specs, strongest first.
 *  opts.variants: {set: name} to select (else each set's default: the prim's `variants` metadata, else the first). */
export function parseUsda(text, more = [], opts = {}) {
  const cut = cutVariants(text);
  const own = parseUsdaLayer(cut.text);
  const base = composeLayers([own, ...more]);
  const sel = [], vs = [];
  for (const s of cut.sets) {
    const names = Object.keys(s.bodies);
    if (!names.length || !s.prim) continue;
    const meta = base[s.prim]?.fields.variantSelection?.[s.set];
    const pick = [opts.variants?.[s.set], meta, names[0]].find((n) => n && n in s.bodies);
    sel.push(variantLayer(s.prim, s.bodies[pick]));
    vs.push({ ...s, names, default: meta && meta in s.bodies ? meta : names[0], current: pick });
  }
  const specsByPath = resolveInternalRefs(sel.length ? composeLayers([...sel, base]) : base);
  const L = new Layer(specsByPath);
  L.variantSets = vs;
  L.baseSpecs = sel.length ? base : null;
  const B = readTwin(L);
  B.variants = readVariants(L, text);
  return { data: { specsByPath }, L, B };
}

/** The colorway declaration as kami engine's load_variants gives it ({set, default, variants: [{slug, name, years,
 *  official, confidence, colour_basis}]}), or null: the root's customData twin:variants, kept to the variants the
 *  variantSet really has. */
function readVariants(L, text) {
  const m = /dictionary twin = \{\s*string variants = (?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)')/.exec(text.slice(0, 1 << 20));
  if (!m) return null;
  try {
    const raw = (m[1] ?? m[2]).replace(/\\(.)/g, (_, c) => (c === "n" ? "\n" : c === "t" ? "\t" : c));
    const meta = JSON.parse(raw);
    const set = meta.set || "colorway", vs = L.variantSets.find((s) => s.set === set);
    if (!vs) return null;
    const keep = ["slug", "name", "years", "official", "confidence", "colour_basis"];
    const out = (meta.variants || []).filter((v) => vs.names.includes(v.slug)).map((v) => Object.fromEntries(keep.filter((k) => k in v).map((k) => [k, v[k]])));
    return out.length ? { set, default: meta.default || out[0].slug, variants: out } : null;
  } catch (e) { console.warn("twin:variants ignored:", e.message); return null; }
}

/** The specs of a set's materials with another variant selected: the base's specs under `<prim>/Looks` (and the
 *  pseudo-root) with that variant over them, for a composer that rebuilds those materials. */
export function variantLooks(L, set, name) {
  const s = L.variantSets.find((x) => x.set === set);
  if (!s || !(name in s.bodies) || !L.baseSpecs) return null;
  const pre = s.prim + "/Looks", base = { "/": L.baseSpecs["/"] };
  for (const k in L.baseSpecs) if (k === pre || k.startsWith(pre + "/") || k.startsWith(pre + ".")) base[k] = L.baseSpecs[k];
  return { specs: composeLayers([variantLayer(s.prim, s.bodies[name]), base]), looks: pre };
}

// ------------------------------------------------------------------ reading the USD layer (specsByPath)
export class Layer {
  constructor(specs) {
    this.specs = specs;
    this.attrs = new Map();        // "/prim/path" -> Map(attrName -> fields)
    for (const key of Object.keys(specs)) {
      const slash = key.lastIndexOf("/");
      const dot = key.indexOf(".", slash);
      if (dot < 0) { continue; }
      const prim = key.slice(0, dot);
      let name = key.slice(dot + 1);
      const sp = name.lastIndexOf(" ");
      if (sp >= 0) { name = name.slice(sp + 1); }   // "string fab:desc" -> "fab:desc"
      if (!this.attrs.has(prim)) { this.attrs.set(prim, new Map()); }
      this.attrs.get(prim).set(name, specs[key].fields);
    }
  }
  prim(p) { return this.specs[p]; }
  children(p) {
    const s = this.specs[p];
    return s && s.fields.primChildren ? s.fields.primChildren.map((c) => (p === "/" ? "/" : p + "/") + c) : [];
  }
  get(p, name, dflt = undefined) {
    const f = this.attrs.get(p)?.get(name);
    if (!f || f.default === undefined) { return dflt; }
    const v = ArrayBuffer.isView(f.default) ? Array.from(f.default) : f.default;    // USDC: typed arrays
    return typeof v === "string" ? showBr(v) : Array.isArray(v) ? v.map((x) => (typeof x === "string" ? showBr(x) : x)) : v;
  }
  num(p, name, dflt = 0) {
    const v = this.get(p, name);
    if (v === undefined || v === null) { return dflt; }
    const x = typeof v === "string"
      ? (/^\s*[([]/.test(v) ? v.replace(/[()[\]\s]/g, "").split(",").filter(Boolean).map(Number) : parseFloat(v))
      : Array.isArray(v) ? v : +v;
    return Array.isArray(x) ? x.map(Number) : Number.isFinite(x) ? x : dflt;
  }
  str(p, name, dflt = "") {
    const v = this.get(p, name);
    if (v === undefined || v === null) { return dflt; }
    let s = String(v);
    for (const q of ['""', "''"]) {   // a """triple""" or '''triple''' string comes back with two quotes left
      if (s.length >= 4 && s.startsWith(q) && s.endsWith(q)) { return s.slice(2, -2); }
    }
    if (s.length >= 2 && s[0] === s[s.length - 1] && (s[0] === '"' || s[0] === "'")) { s = s.slice(1, -1); }
    return s;
  }
  /** Every target of a relationship. three's text parser gives a list as paths, as one string in targetPaths or as the default. */
  rels(p, name) {
    const f = this.attrs.get(p)?.get(name), t = f && (f.targetPaths?.length ? f.targetPaths : f.default);
    return t ? [t].flat().join(" ").match(/\/[^\s<>,\[\]]+/g) || [] : [];
  }
  rel(p, name) {
    const f = this.attrs.get(p)?.get(name);
    const t = f && (f.targetPaths || f.default);
    if (!t) { return null; }
    const first = Array.isArray(t) ? t[0] : t;
    return first ? String(first).replace(/^<|>$/g, "") : null;
  }
}

/** The twin's Function block, read like tools/twin_runtime.py read_twin. */
export function readTwin(L) {
  const dp = L.specs["/"]?.fields.defaultPrim;
  const root = dp && L.prim("/" + dp) ? "/" + dp : L.children("/")[0];
  const fn = root + "/Function";
  if (!L.prim(fn)) { throw new Error(`${root}: no Function prim, not a functional twin`); }
  const B = { root, name: root.slice(1), fps: L.num(fn, "twin:fps", 30) | 0, substeps: L.num(fn, "twin:substeps", 20) | 0,
    js: L.str(fn, "twin:script:js"), python: L.str(fn, "twin:script:python"),
    controls: [], states: [], effects: [], joints: [], bodies: [] };
  const sid = {};
  const core = L.str(fn, "twin:emulator", "");
  if (core) try { B.emulator = { core, sync: JSON.parse(L.str(fn, "twin:emulator:sync", "") || "{}") }; } catch { /* no emulator: its script's own stand-in runs */ }
  const snd = L.str(fn, "twin:sound", "");
  if (snd) try { B.sound = JSON.parse(snd); } catch { /* unreadable: a silent object */ }
  for (const p of L.children(fn + "/State")) {
    const id = L.str(p, "twin:id", p.split("/").pop());
    sid[p] = id;
    B.states.push({ id, prim: p, unit: L.str(p, "fab:unit"), desc: L.str(p, "fab:desc"),
      init: L.num(p, "twin:init", null), min: L.num(p, "twin:min", null), max: L.num(p, "twin:max", null) });
  }
  for (const p of L.children(fn + "/Controls")) {
    const rg = L.num(p, "fab:range", [0, 1]);
    const j = L.rel(p, "fab:joint");
    let d = L.num(p, "twin:default", null);
    if (d === null) { d = L.num(p, "fab:value", 0); }
    B.controls.push({ id: L.str(p, "twin:id", p.split("/").pop()), prim: p, kind: L.str(p, "fab:kind", "slider"),
      label: L.str(p, "fab:label"), desc: L.str(p, "fab:desc"), default: +d || 0,
      range: Array.isArray(rg) ? [+rg[0], +rg[1]] : [0, 1], joint: j ? j.split("/").pop() : null });
  }
  for (const p of L.children(fn + "/Effects")) {
    const st = L.rel(p, "fab:state");
    B.effects.push({ name: p.split("/").pop(), kind: L.str(p, "fab:kind"), target: L.rel(p, "fab:target"),
      state: st ? sid[st] : null, color: L.num(p, "twin:color", null), nits: L.num(p, "twin:nits", null),
      param: L.str(p, "fab:param", "") || null, scaleBase: L.num(p, "twin:scaleBase", 0) });
    const kind = B.effects[B.effects.length - 1].kind;
    if (kind === "cable" || kind === "polyline") {   // a deforming mesh fed by an array in the state (cable nodes, a drawn line)
      let M = null;
      try { M = JSON.parse(L.str(p, `twin:${kind}:mesh`, "") || "null"); } catch { M = null; }
      B.effects[B.effects.length - 1].arr = { key: L.str(p, `twin:${kind}:key`, ""), mesh: M };
    }
  }
  for (const p of L.children(root + "/Joints")) {
    const typ = L.str(p, "fab:type");
    const b0 = L.rel(p, "physics:body0"), b1 = L.rel(p, "physics:body1");
    if (typ === "fixed" && b0 && b1) (B.welds ||= {})[b1.split("/").pop()] = b0.split("/").pop();   // no joint of its own: it goes with its parent
    if (!typ || typ === "fixed" || !b0 || !b1) { continue; }
    const q = L.num(p, "physics:localRot0", null);      // three's USDAParser gives quatf as (x, y, z, w)
    const [x, y, z, w] = Array.isArray(q) ? q : [0, 0, 0, 1];
    let ax = [1 - 2 * (y * y + z * z), 2 * (x * y + w * z), 2 * (x * z - w * y)];
    const n = Math.hypot(...ax) || 1;
    ax = ax.map((a) => a / n);
    const k = typ === "prismatic" ? 1000 : 1;
    const lo = L.num(p, "physics:lowerLimit", null), hi = L.num(p, "physics:upperLimit", null);
    B.joints.push({ id: p.split("/").pop(), type: typ, parent: b0.split("/").pop(), child: b1.split("/").pop(),
      anchor: L.num(p, "physics:localPos0", [0, 0, 0]).map(Number), axis: ax, rest: L.num(p, "fab:rest", 0),
      pitch: L.num(p, "fab:pitch", 0), range: lo !== null && hi !== null ? [lo * k, hi * k] : null });
  }
  try { B.readout = JSON.parse(L.str(fn, "twin:doc:readout", "[]")); } catch { B.readout = []; }
  try { B.view = JSON.parse(L.str(fn, "twin:doc:view", "") || "null"); } catch { B.view = null; }      // where to look from when it is alone
  B.ports = {};                                   // twin:port:<name> (JSON, port_api 1)
  for (const [name] of L.attrs.get(fn) || []) {
    if (!name.startsWith("twin:port:")) continue;
    try { const p = JSON.parse(L.str(fn, name)); if (p && p.name && p.direction) B.ports[p.name] = p; } catch { /* not a port */ }
  }
  for (const p of L.children(root + "/Bodies")) {
    if (L.attrs.get(p)?.has("xformOp:transform")) { B.bodies.push(p.split("/").pop()); }
  }
  return B;
}
