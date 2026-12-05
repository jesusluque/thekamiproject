// kami's server: the three.js app, and flexo's twin packages and runtime, READ ONLY.
//   node server.mjs            (KAMI_PORT, KAMI_FLEXO)
//
//   /                         the app (?ids=a,b opens objects; see README)
//   /world.html, /twin.html   old addresses, redirected to /
//   /api/twins                [{id, usda_mb, hero}]
//   /thumb/<id>.jpg           a small JPEG of the package's renders/hero.png (made once with sips, kept in cache/)
//   /pkg/<id>/<file>          flexo/package/<id>/<file>, kept in RAM after the first read (flexo's disk is slow)
//   /flexo/twin_runtime.mjs   flexo/tools/twin_runtime.mjs, the runner of the JS each twin carries
//   /flexo/twin_compat.mjs    flexo/tools/twin_compat.mjs, the compatibility layer's evaluator (twin:compat)
//   /vendor/three/…           node_modules/three
//   /vendor/mujoco/…          node_modules/@mujoco/mujoco (MuJoCo's official WASM build: the physics layer)
//   /flexo/physics/<id>.json  flexo/fab/objects/<id>/twin_physics.json (a twin's physics declaration, when not in its USD)
//   /out/…                    films
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { execFile } from "node:child_process";
import { ROOT, FLEXO, PORT, OUT, SKIP } from "./lib/config.mjs";

const PKG = path.join(FLEXO, "package");
const WEB = path.join(ROOT, "web");
const THREE_DIR = path.join(ROOT, "node_modules", "three");
const MUJOCO_DIR = path.join(ROOT, "node_modules", "@mujoco", "mujoco");
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css",
  ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".svg": "image/svg+xml",
  ".usda": "text/plain; charset=utf-8", ".usdz": "model/vnd.usdz+zip", ".mp4": "video/mp4", ".exr": "application/octet-stream", ".wasm": "application/wasm" };
const ram = new Map();
const THUMBS = path.join(ROOT, "cache", "thumbs");

// thumbnails: one sips at a time (flexo's disk is the bottleneck), remade when the render changes
let thumbQueue = Promise.resolve();
function thumb(id) {
  const src = path.join(PKG, id, "renders", "hero.png"), dst = path.join(THUMBS, `${id}.jpg`);
  const job = thumbQueue.then(async () => {
    const s = await fs.promises.stat(src);
    const d = await fs.promises.stat(dst).catch(() => null);
    if (d && d.mtimeMs >= s.mtimeMs) return dst;
    await fs.promises.mkdir(THUMBS, { recursive: true });
    await new Promise((ok, ko) => execFile("sips", ["-Z", "360", "-s", "format", "jpeg", "-s", "formatOptions", "80", src, "--out", dst], (e) => (e ? ko(e) : ok())));
    return dst;
  });
  thumbQueue = job.catch(() => {});
  return job;
}

const inside = (base, p) => { const r = path.resolve(base, p); return r === base || r.startsWith(base + path.sep) ? r : null; };

async function readCached(file) {
  const st = await fs.promises.stat(file);
  const hit = ram.get(file);
  if (hit && hit.mtime === st.mtimeMs) return hit;
  const data = await fs.promises.readFile(file);
  const e = { mtime: st.mtimeMs, data };
  if (data.length < 400e6) ram.set(file, e);
  return e;
}

async function send(res, file) {
  if (!file) { res.writeHead(403); return res.end(); }
  try {
    const { data, mtime } = await readCached(file);
    res.writeHead(200, { "Content-Type": MIME[path.extname(file).toLowerCase()] || "application/octet-stream", "Content-Length": data.length, "Cache-Control": "no-cache",
      "Last-Modified": new Date(mtime).toUTCString() });
    res.end(data);
  } catch { res.writeHead(404); res.end("not found"); }
}

function twins() {
  return fs.readdirSync(PKG).filter((d) => !SKIP.has(d) && fs.existsSync(path.join(PKG, d, d + ".usda"))).sort().map((id) => ({
    id, usda_mb: +(fs.statSync(path.join(PKG, id, id + ".usda")).size / 1e6).toFixed(1),
    hero: fs.existsSync(path.join(PKG, id, "renders", "hero.png")) }));
}

export function start(port = PORT) {
  const srv = http.createServer(async (req, res) => {
    const u = new URL(req.url, "http://x");
    const p = decodeURIComponent(u.pathname);
    if (p === "/world.html") { res.writeHead(301, { Location: "/" + u.search }); return res.end(); }
    if (p === "/twin.html") { const id = u.searchParams.get("id"); res.writeHead(301, { Location: id ? `/?ids=${encodeURIComponent(id)}` : "/" }); return res.end(); }
    if (p === "/api/twins") { res.writeHead(200, { "Content-Type": "application/json" }); return res.end(JSON.stringify(twins())); }
    if (p === "/flexo/twin_runtime.mjs") return send(res, path.join(FLEXO, "tools", "twin_runtime.mjs"));
    if (p === "/flexo/twin_compat.mjs") return send(res, path.join(FLEXO, "tools", "twin_compat.mjs"));
    if (p.startsWith("/thumb/")) {
      const id = path.basename(p, ".jpg");
      if (!/^[\w-]+$/.test(id) || SKIP.has(id)) { res.writeHead(404); return res.end(); }
      try { return send(res, await thumb(id)); } catch { res.writeHead(404); return res.end(); }
    }
    if (p.startsWith("/pkg/")) return send(res, SKIP.has(p.split("/")[2]) ? null : inside(PKG, p.slice(5)));
    if (p.startsWith("/vendor/three/")) return send(res, inside(THREE_DIR, p.slice(14)));
    if (p.startsWith("/vendor/mujoco/")) return send(res, inside(MUJOCO_DIR, p.slice(15)));
    if (p.startsWith("/flexo/physics/")) {
      const id = path.basename(p, ".json");
      if (!/^[\w-]+$/.test(id)) { res.writeHead(404); return res.end(); }
      const f = path.join(FLEXO, "fab", "objects", id, "twin_physics.json");
      if (!fs.existsSync(f)) { res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-cache" }); return res.end("{}"); }   // no declaration: defaults
      return send(res, f);
    }
    if (p.startsWith("/out/")) return send(res, inside(OUT, p.slice(5)));
    return send(res, inside(WEB, p === "/" ? "index.html" : p.slice(1)));
  });
  return new Promise((ok, ko) => { srv.once("error", ko); srv.listen(port, "127.0.0.1", () => ok(srv)); });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await start(PORT);
  console.log(`kami: http://127.0.0.1:${PORT}/`);
}
