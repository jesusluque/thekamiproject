// kami's server: the three.js app, and flexo's twin packages and runtime, READ ONLY.
//   node server.mjs            (KAMI_PORT, KAMI_FLEXO)
//
//   /                         the app (?ids=a,b opens objects; see README)
//   /o/<id>                   one object on its own, to share; /api/files?id= its package's files (for the ZIP)
//   /world.html, /twin.html   old addresses, redirected to /
//   /api/twins                [{id, usda_mb, hero}], best first (web/ranking.json); ?set=simready: NVIDIA's SimReady objects, apart: [{id, name, group, mb, hero, controls}]
//   /thumb/<id>.jpg           a small JPEG of the package's renders/hero.png (made once with sips, kept in cache/)
//   /pkg/<id>/<file>          flexo/package/<id>/<file>, kept in RAM after the first read (flexo's disk is slow)
//   /flexo/twin_runtime.mjs   flexo/tools/twin_runtime.mjs, the runner of the JS each twin carries
//   /flexo/twin_compat.mjs    flexo/tools/twin_compat.mjs, the compatibility layer's evaluator (twin:compat)
//   /vendor/three/…           node_modules/three
//   /vendor/mujoco/…          node_modules/@mujoco/mujoco (MuJoCo's official WASM build: the physics layer)
//   /flexo/physics/<id>.json  flexo/fab/objects/<id>/twin_physics.json (a twin's physics declaration, when not in its USD)
//   /out/…                    films
//   /api/arch/list            flows: the checkout's examples (read) and kami's flows/ (read and write)
//   /api/arch/file?path=      a flow's text ("archetype:examples/x.arch" or "kami:x.arch"); PUT writes kami:… only,
//                             or archetype:… with the header X-Kami-Confirm: archetype (the person said yes)
//   /api/arch/plugins         the node types (archetype-cli plugins --json), /api/arch/describe?id= one type's params
//   /api/arch/check           POST a flow's text: archetype-cli script --check
//   /api/arch/stat?path=      {mtime}: the Flow tab follows a file an agent is editing
//   /api/sim?path=            a file the flow engine's twin nodes wrote under flexo/sim or kami's out/ (state.json, metrics.json), read only
//   /api/rig?path=            the flexo package whose layers include this rig (by file name), for Rig Physics nodes
//   /api/twinsha?id=          {sha256}: the twin's script hash (twin:script:sha256), to tell whether a result is from today's twin
//   /api/chat                 GET: is a model configured; POST {messages, tools}: one turn of the chat (lib/llm.mjs)
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { execFile } from "node:child_process";
import os from "node:os";
import { ROOT, FLEXO, PORT, OUT, SKIP, ARCHETYPE, ARCHETYPE_CLI, FLOWS } from "./lib/config.mjs";
import * as llm from "./lib/llm.mjs";

const PKG = path.join(FLEXO, "package");
const packages = () => (fs.existsSync(PKG) ? fs.readdirSync(PKG) : []);
/** The runner of the twins' JavaScript: the objects folder's own copy, else the one this repository ships with the Unreal plugin. */
const TOOLS = path.join(ROOT, "..", "kamiUE5", "Plugins", "KamiTwins", "Resources", "js", "flexo");
const tool = (f) => { const own = path.join(FLEXO, "tools", f); return fs.existsSync(own) ? own : path.join(TOOLS, f); };
const WEB = path.join(ROOT, "web");
const THREE_DIR = path.join(ROOT, "node_modules", "three");
const MUJOCO_DIR = path.join(ROOT, "node_modules", "@mujoco", "mujoco");
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css",
  ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".svg": "image/svg+xml",
  ".usda": "text/plain; charset=utf-8", ".usdz": "model/vnd.usdz+zip", ".mp4": "video/mp4", ".exr": "application/octet-stream", ".wasm": "application/wasm" };
// files kept in RAM, least recently used dropped first past KAMI_RAM_MB (default 1500): unbounded, a catalogue sweep
// kept every package ever served (12 GB after five days)
const ram = new Map(), RAM_MAX = (+process.env.KAMI_RAM_MB || 1500) * 1e6;
let ramBytes = 0;
const THUMBS = path.join(ROOT, "cache", "thumbs");
const shot = (id) => path.join(ROOT, "..", "deploy", "kami", "thumbs", `${id}.jpg`);   // made with the viewer, for packages without a hero render

// thumbnails: one sips at a time (flexo's disk is the bottleneck), remade when the render changes
let thumbQueue = Promise.resolve();
function thumb(id) {
  const src = path.join(PKG, id, "renders", "hero.png"), dst = path.join(THUMBS, `${id}.jpg`);
  if (!fs.existsSync(src) && fs.existsSync(shot(id))) return Promise.resolve(shot(id));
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
  if (hit && hit.mtime === st.mtimeMs) { ram.delete(file); ram.set(file, hit); return hit; }   // most recent last
  if (hit) { ram.delete(file); ramBytes -= hit.data.length; }
  const data = await fs.promises.readFile(file);
  const e = { mtime: st.mtimeMs, data };
  if (data.length <= RAM_MAX / 4) {
    ram.set(file, e); ramBytes += data.length;
    for (const [k, v] of ram) { if (ramBytes <= RAM_MAX) break; ram.delete(k); ramBytes -= v.data.length; }
  }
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

// Best first: web/ranking.json, set by hand (finish and what the object does); an object that is not in it goes last.
const RANK = new Map(JSON.parse(fs.readFileSync(path.join(WEB, "ranking.json"), "utf8")).map((id, i) => [id, i]));
const rank = (id) => RANK.get(id) ?? Infinity;
function twins() {
  return packages().filter((d) => !SKIP.has(d) && !d.startsWith("simready_") && fs.existsSync(path.join(PKG, d, d + ".usda"))).sort().sort((a, b) => (rank(a) === rank(b) ? 0 : rank(a) - rank(b))).map((id) => ({
    id, usda_mb: +(fs.statSync(path.join(PKG, id, id + ".usda")).size / 1e6).toFixed(1),
    hero: fs.existsSync(path.join(PKG, id, "renders", "hero.png")) || fs.existsSync(shot(id)) }));
}

function simready() {
  const mb = (dir) => fs.readdirSync(dir, { recursive: true }).filter((f) => !f.startsWith("renders")).reduce((n, f) => { const s = fs.statSync(path.join(dir, f)); return n + (s.isFile() ? s.size : 0); }, 0) / 1e6;
  return packages().filter((d) => d.startsWith("simready_") && !SKIP.has(d) && fs.existsSync(path.join(PKG, d, "spec.json"))).sort().map((id) => [id, JSON.parse(fs.readFileSync(path.join(PKG, id, "spec.json"), "utf8"))]).map(([id, spec]) => ({
    id, controls: (spec.controls || []).length, name: String(spec.name || id).replace(/\s*\(NVIDIA SimReady\)$/, ""),
    group: id.split("_")[1], mb: +mb(path.join(PKG, id)).toFixed(1), hero: fs.existsSync(path.join(PKG, id, "renders", "hero.png")) }));
}

// ------------------------------------------------------------------ flows
const ARCH_EX = path.join(ARCHETYPE, "examples");
const cli = (args, opt = {}) => new Promise((ok) => execFile(ARCHETYPE_CLI, args, { maxBuffer: 64e6, timeout: 120000, ...opt },
  (e, out, err) => ok({ ok: !e, out: String(out || ""), err: String(err || "").split("\n").filter((l) => l && !/^AOFX: .* was not loaded|^\[info \]/.test(l)).join("\n") })));
const cliCache = new Map();
async function cliJson(key, args) {
  if (!cliCache.has(key)) cliCache.set(key, cli(args).then((r) => { try { return JSON.parse(r.out); } catch { cliCache.delete(key); return null; } }));
  return cliCache.get(key);
}
/** "archetype:examples/x.arch" | "kami:x.arch" -> an absolute path inside the allowed roots, or null. */
function flowPath(p, write = false) {
  const m = /^(archetype|kami):(.+)$/.exec(p || "");
  if (!m || !m[2].endsWith(".arch")) return null;
  if (m[1] === "kami") return /^[\w. -]+\.arch$/.test(m[2]) ? path.join(FLOWS, m[2]) : null;
  const f = inside(ARCHETYPE, m[2]);
  return write && f && !f.startsWith(ARCH_EX + path.sep) ? null : f;      // the flow engine is written only in its examples/
}
function listFlows() {
  const out = [];
  const walk = (dir, rel, where, depth) => {
    let es = []; try { es = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of es) {
      if (e.isDirectory() && depth > 0 && !e.name.startsWith(".")) walk(path.join(dir, e.name), `${rel}${e.name}/`, where, depth - 1);
      else if (e.name.endsWith(".arch")) { const st = fs.statSync(path.join(dir, e.name)); out.push({ path: `${where}:${rel}${e.name}`, name: `${rel}${e.name}`, where, bytes: st.size, mtime: st.mtimeMs }); }
    }
  };
  walk(FLOWS, "", "kami", 1);
  walk(ARCH_EX, "examples/", "archetype", 1);
  return out;
}
const body = (req) => new Promise((ok, ko) => { const b = []; req.on("data", (c) => b.push(c)); req.on("end", () => ok(Buffer.concat(b).toString("utf8"))); req.on("error", ko); });
const json = (res, o, code = 200) => { res.writeHead(code, { "Content-Type": "application/json", "Cache-Control": "no-cache" }); res.end(JSON.stringify(o)); };

async function archApi(req, res, p, u) {
  if (p === "/api/arch/list") return json(res, { archetype: ARCHETYPE, flows: listFlows() });
  if (p === "/api/arch/plugins") {
    const list = await cliJson("plugins", ["plugins", "--json"]);
    return json(res, { plugins: list || [], kinds: ["viewer", "dot", "backdrop"], cli: !!list });
  }
  if (p === "/api/arch/describe") {
    const id = u.searchParams.get("id") || "";
    if (!/^[\w.]+$/.test(id)) return json(res, { error: "bad id" }, 400);
    return json(res, (await cliJson(`d:${id}`, ["describe", id, "--json"])) || { error: "not described" });
  }
  if (p === "/api/arch/stat") {
    const f = flowPath(u.searchParams.get("path"));
    try { return json(res, { mtime: (await fs.promises.stat(f)).mtimeMs }); } catch { return json(res, { mtime: 0 }); }
  }
  if (p === "/api/arch/file") {
    const f = flowPath(u.searchParams.get("path"), req.method === "PUT");
    if (!f) return json(res, { error: "not a flow path" }, 403);
    if (req.method === "PUT") {
      if (!f.startsWith(FLOWS + path.sep) && req.headers["x-kami-confirm"] !== "archetype") return json(res, { error: "writing into the flow engine needs the person's confirmation" }, 403);
      const text = await body(req);
      await fs.promises.mkdir(path.dirname(f), { recursive: true });
      await fs.promises.writeFile(f + ".tmp", text); await fs.promises.rename(f + ".tmp", f);
      return json(res, { ok: true, path: u.searchParams.get("path"), bytes: Buffer.byteLength(text) });
    }
    try { const t = await fs.promises.readFile(f, "utf8"); res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-cache" }); return res.end(t); }
    catch { return json(res, { error: "not found" }, 404); }
  }
  if (p === "/api/arch/check" && req.method === "POST") {
    const text = await body(req), dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "kami-arch-")), f = path.join(dir, "check.arch");
    await fs.promises.writeFile(f, text);
    const r = await cli(["script", f, "--check"], { cwd: dir });
    fs.promises.rm(dir, { recursive: true, force: true });
    return json(res, { ok: r.ok, out: (r.out + "\n" + r.err).replaceAll(f, "flow").trim() });
  }
  return json(res, { error: "unknown" }, 404);
}

/** Which package carries a rig file (its root layer names it among its subLayers): read the heads only, once. */
const rigCache = new Map(), shaCache = new Map();
async function rigPackage(base) {
  if (!/^[\w.-]+\.usd[ac]?$/.test(base)) return null;
  if (rigCache.has(base)) return rigCache.get(base);
  let hit = null;
  for (const { id } of twins()) {
    const fh = await fs.promises.open(path.join(PKG, id, id + ".usda")).catch(() => null);
    if (!fh) continue;
    const { bytesRead, buffer } = await fh.read(Buffer.alloc(4096), 0, 4096, 0); await fh.close();
    const head = buffer.subarray(0, bytesRead).toString("utf8");
    if (new RegExp(`@[^@]*/${base.replace(/\./g, "\\.")}@`).test(head)) { hit = id; break; }
  }
  rigCache.set(base, hit);
  return hit;
}

export function start(port = PORT) {
  const srv = http.createServer(async (req, res) => {
    const u = new URL(req.url, "http://x");
    const p = decodeURIComponent(u.pathname);
    if (p === "/world.html") { res.writeHead(301, { Location: "/" + u.search }); return res.end(); }
    if (p === "/twin.html") { const id = u.searchParams.get("id"); res.writeHead(301, { Location: id ? `/?ids=${encodeURIComponent(id)}` : "/" }); return res.end(); }
    if (p === "/api/sim") {
      const want = path.resolve(u.searchParams.get("path") || "/");
      const f = [path.join(FLEXO, "sim"), OUT].map((root) => want.startsWith(root + path.sep) ? inside(root, path.relative(root, want)) : null).find(Boolean);
      if (!f || !/\.(json|csv|log)$/.test(f)) return json(res, { error: "not a flexo/sim result" }, 403);
      try { res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-cache" }); return res.end(await fs.promises.readFile(f)); }
      catch { res.writeHead(404); return res.end(); }
    }
    if (p === "/api/rig") return json(res, { package: await rigPackage(path.basename(u.searchParams.get("path") || "")) });
    if (p === "/api/twinsha") {
      const id = u.searchParams.get("id") || "", f = /^[\w-]+$/.test(id) ? path.join(PKG, id, id + ".usda") : null;
      if (!f || !fs.existsSync(f)) return json(res, { sha256: null });
      const st = fs.statSync(f), k = `${f}:${st.mtimeMs}`;
      if (!shaCache.has(k)) shaCache.set(k, (/twin:script:sha256\s*=\s*"([0-9a-f]+)"/.exec(await fs.promises.readFile(f, "utf8")) || [])[1] || null);
      return json(res, { sha256: shaCache.get(k) });
    }
    if (p === "/api/chat") {
      if (req.method !== "POST") return json(res, llm.status());
      try { return json(res, { message: await llm.complete(JSON.parse(await body(req))) }); } catch (e) { return json(res, { error: String(e.message || e) }, 502); }
    }
    if (p.startsWith("/api/arch/")) { try { return await archApi(req, res, p, u); } catch (e) { return json(res, { error: String(e.message || e) }, 500); } }
    if (p === "/api/twins") { res.writeHead(200, { "Content-Type": "application/json" }); return res.end(JSON.stringify(u.searchParams.get("set") === "simready" ? simready() : twins())); }
    if (p === "/flexo/twin_runtime.mjs") return send(res, tool("twin_runtime.mjs"));
    if (p === "/flexo/twin_compat.mjs") return send(res, tool("twin_compat.mjs"));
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
    if (p === "/api/files") {              // a package's files (not its renders or .usdz), for the ZIP of Share
      const id = u.searchParams.get("id") || "";
      if (!/^[\w-]+$/.test(id) || SKIP.has(id)) return json(res, { error: "not found" }, 404);
      const dir = path.join(PKG, id);
      try {
        const es = await fs.promises.readdir(dir, { recursive: true, withFileTypes: true });
        return json(res, { files: es.filter((e) => e.isFile() && !e.name.startsWith(".")).map((e) => path.relative(dir, path.join(e.parentPath, e.name)).split(path.sep).join("/"))
          .filter((f) => !f.startsWith("renders/") && !f.endsWith(".usdz")).sort() });
      } catch { return json(res, { error: "not found" }, 404); }
    }
    if (p.startsWith("/o/")) return send(res, path.join(WEB, "index.html"));      // one object on its own (web/app/main.js)
    if (p.startsWith("/out/")) return send(res, inside(OUT, p.slice(5)));
    return send(res, inside(WEB, p === "/" ? "index.html" : p.slice(1)));
  });
  return new Promise((ok, ko) => { srv.once("error", ko); srv.listen(port, "127.0.0.1", () => ok(srv)); });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await start(PORT);
  console.log(`kami: http://127.0.0.1:${PORT}/`);
}
