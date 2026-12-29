// What kami's core asks of a browser, in Node: files instead of fetch, and pictures that are never decoded (Blender
// draws the scene; here only the twins' logic, physics and poses run). Imported before anything else.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const cfg = { packages: "" };
const HERE = path.dirname(fileURLToPath(import.meta.url));
const web = globalThis.fetch;

/** The file of one of the core's addresses, or null when it is outside the packages folder. */
function fileOf(u) {
  const m = /^\/pkg\/([\w.-]+)\/([^?]+)/.exec(u), p = /^\/flexo\/physics\/([\w.-]+)\.json/.exec(u);
  if (m) {
    const base = path.resolve(cfg.packages, m[1]), f = path.resolve(base, decodeURIComponent(m[2]));
    return f.startsWith(base + path.sep) ? f : null;
  }
  return p ? path.resolve(cfg.packages, "..", "fab", "objects", p[1], "twin_physics.json") : null;
}
globalThis.fetch = async (u, o) => {
  if (u instanceof URL || !String(u).startsWith("/")) return web(u, o);
  const f = fileOf(String(u));
  try {
    const st = await fs.promises.stat(f);
    return new Response(await fs.promises.readFile(f), { headers: { "content-length": String(st.size), "last-modified": st.mtime.toUTCString() } });
  } catch { return new Response("", { status: 404 }); }
};

const ctx = () => new Proxy({}, { get: (t, k) => (k in t ? t[k] : k === "getImageData" || k === "createImageData"
  ? (...a) => { const w = a.at(-2) || 1, h = a.at(-1) || 1; return { width: w, height: h, data: new Uint8ClampedArray(4 * w * h) }; } : () => ({ width: 0, addColorStop() {} })), set: (t, k, v) => { t[k] = v; return true; } });
const element = () => {
  const on = {};
  return { width: 1, height: 1, naturalWidth: 1, naturalHeight: 1, complete: true, style: {}, getContext: ctx,
    addEventListener(k, f) { (on[k] ||= []).push(f); }, removeEventListener(k, f) { on[k] = (on[k] || []).filter((x) => x !== f); },
    set src(v) { this._src = v; queueMicrotask(() => { for (const f of on.load || []) f.call(this, {}); this.onload?.({}); }); }, get src() { return this._src; } };
};
globalThis.document ||= { createElement: element, createElementNS: element };
globalThis.self ||= globalThis;
globalThis.indexedDB ||= { open() { const r = {}; queueMicrotask(() => r.onerror?.({})); return r; } };

/** MuJoCo's WASM, beside this file. */
export const wasm = () => fs.readFileSync(path.join(HERE, "mujoco.wasm"));
