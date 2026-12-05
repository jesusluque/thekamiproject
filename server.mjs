// kami server: serves the three.js twin viewer and, READ ONLY, flexo's twin packages and runtime.
//   node server.mjs [--port 8791]
// /                      -> web/index.html (twin list)      /twin.html?id=<twin>   -> the viewer
// /pkg/<id>/<file>       -> /Volumes/extern/luc/flexo/package/<id>/<file>  (kept in RAM after the first read:
//                           flexo's disk is slow and busy)
// /flexo/twin_runtime.mjs -> flexo tools/twin_runtime.mjs (the embedded-JS runner, used as is)
// /api/twins             -> [{id, usda_mb, hero}]
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const FLEXO = "/Volumes/extern/luc/flexo";
const PKG = path.join(FLEXO, "package");
const WEB = path.join(HERE, "web");
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript",
  ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
  ".usda": "text/plain; charset=utf-8", ".usd": "application/octet-stream", ".usdz": "model/vnd.usdz+zip",
  ".css": "text/css", ".mp4": "video/mp4", ".exr": "application/octet-stream", ".hdr": "application/octet-stream" };
const AVOID = new Set(["aeron_b"]);   // 2.2 GB
const ram = new Map();

function inside(base, p) {
  const r = path.resolve(base, p);
  return r === base || r.startsWith(base + path.sep) ? r : null;
}

async function readCached(file) {
  const st = await fs.promises.stat(file);
  const hit = ram.get(file);
  if (hit && hit.mtime === st.mtimeMs) { return hit.data; }
  const data = await fs.promises.readFile(file);
  if (data.length < 400e6) { ram.set(file, { mtime: st.mtimeMs, data }); }
  return data;
}

async function send(res, file) {
  try {
    const data = await readCached(file);
    res.writeHead(200, { "Content-Type": MIME[path.extname(file).toLowerCase()] || "application/octet-stream",
      "Content-Length": data.length, "Cache-Control": "no-cache" });
    res.end(data);
  } catch (e) {
    res.writeHead(404); res.end("not found");
  }
}

export function start(port = 8791) {
  const srv = http.createServer(async (req, res) => {
    const u = new URL(req.url, "http://x");
    const p = decodeURIComponent(u.pathname);
    if (p === "/api/twins") {
      const ids = fs.readdirSync(PKG).filter((d) => !AVOID.has(d) && fs.existsSync(path.join(PKG, d, d + ".usda")));
      const out = ids.map((id) => ({ id, usda_mb: +(fs.statSync(path.join(PKG, id, id + ".usda")).size / 1e6).toFixed(1),
        hero: fs.existsSync(path.join(PKG, id, "renders", "hero.png")) }));
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify(out));
    }
    if (p === "/flexo/twin_runtime.mjs") { return send(res, path.join(FLEXO, "tools", "twin_runtime.mjs")); }
    if (p.startsWith("/pkg/")) {
      const f = inside(PKG, p.slice(5));
      if (!f || AVOID.has(p.split("/")[2])) { res.writeHead(403); return res.end(); }
      return send(res, f);
    }
    if (p.startsWith("/out/")) {
      const f = inside(path.join(HERE, "out"), p.slice(5));
      return f ? send(res, f) : (res.writeHead(403), res.end());
    }
    const f = inside(WEB, p === "/" ? "index.html" : p.slice(1));
    return f ? send(res, f) : (res.writeHead(403), res.end());
  });
  return new Promise((ok) => srv.listen(port, "127.0.0.1", () => ok(srv)));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const i = process.argv.indexOf("--port");
  const port = i > 0 ? +process.argv[i + 1] : 8791;
  await start(port);
  console.log(`kami: http://127.0.0.1:${port}/`);
}
