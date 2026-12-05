#!/usr/bin/env node
// kami-mcp: flexo's twins as MCP objects in ONE three.js world (headless Chrome), MCP stdio (JSON-RPC 2.0).
// Laid out like flexo's multiplexer (fab/SCHEMA.md «MCP per object», `--all`): fixed tools, each with an optional
// `object` (default: the selected one), plus «Ports and connections» (twin_ports / twin_connect / twin_disconnect /
// twin_links) and kami's own: twin_view (a three.js picture) and twin_video (film the session, optional Telegram).
// Every twin is read from package/<id>/<id>.usda by three.js; its tools come from its USD manifest (twin:mcp:manifest).
// All loaded twins share one clock (a room); linked twins exchange port fields every substep (one-substep latency).
//
//   claude mcp add kami -- node /Volumes/extern/spe/kami/kami-mcp.mjs
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { spawn, execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PORT = 8791;
const FLEXO = "/Volumes/extern/luc/flexo";
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const W = 1280, H = 720;
const log = (...a) => process.stderr.write(`[kami-mcp] ${a.join(" ")}\n`);

class InputError extends Error {}
let browser = null, page = null;

async function ensureServer() {
  try { await fetch(`http://127.0.0.1:${PORT}/api/twins`); return; } catch { /* start it here */ }
  const { start } = await import("./server.mjs");
  await start(PORT);
}

async function world() {
  if (page) return page;
  await ensureServer();
  browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] });
  page = await browser.newPage();
  await page.setViewport({ width: W, height: H });
  page.on("pageerror", (e) => log("pageerror", e.message));
  await page.goto(`http://127.0.0.1:${PORT}/world.html?headless=1&w=${W}&h=${H}`, { timeout: 0 });
  await page.waitForFunction("window.kami && window.kami.ready", { timeout: 0, polling: 300 });
  return page;
}

/** kami.<fn>(...args) in the page; {ok, result} | {ok: false, input, error}. */
async function k(fn, ...args) {
  const p = await world();
  const r = await p.evaluate((fn, args) => window.kami[fn](...args), fn, args);
  if (r && r.ok === false) throw r.input ? new InputError(r.error) : new Error(r.error);
  return r && typeof r === "object" && "result" in r ? r.result : r;
}

async function ensureObject(id) {
  if (!id) {
    const sel = await k("selected");
    if (!sel) throw new InputError("no object selected: select_object(id) first (list_objects gives the ids)");
    return sel;
  }
  const objs = await k("objects");
  if (!objs.includes(id)) await k("open", id);
  return id;
}

async function twinsAvailable() {
  await ensureServer();
  return (await fetch(`http://127.0.0.1:${PORT}/api/twins`)).json();
}

function ask(id, question) {
  const py = path.join(FLEXO, "fab/.venv/bin/python"), tool = path.join(FLEXO, "tools/twin_ask.py");
  const usd = path.join(FLEXO, "package", id, `${id}.usda`);
  return new Promise((ok, ko) => execFile(py, [tool, usd, question, "--json"], { timeout: 600000, maxBuffer: 1 << 26 },
    (e, so, se) => (e ? ko(new Error((se || e.message).slice(-800))) : ok(JSON.parse(so)))));
}

async function film(from = 0, out = null, focus = null, focusAt = 0.5) {
  const p = await world();
  const n = await p.evaluate((f, o, a) => kami.film(f, o, a), from, focus, focusAt);
  out ||= path.join(HERE, "out", `world_${Date.now()}.mp4`);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const ff = spawn("ffmpeg", ["-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", "30", "-c:v", "mjpeg", "-i", "-",
    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "20", "-movflags", "+faststart", out], { stdio: ["pipe", "ignore", "inherit"] });
  for (let i = 0; i < n; i++) {
    await p.evaluate((i) => kami.seek(i), i);
    const jpg = await p.screenshot({ type: "jpeg", quality: 92 });
    if (!ff.stdin.write(jpg)) await new Promise((r) => ff.stdin.once("drain", r));
  }
  ff.stdin.end();
  await new Promise((r) => ff.on("close", r));
  await p.evaluate("kami.view()");
  return { path: out, frames: n, seconds: +(n / 30).toFixed(3) };
}

// ------------------------------------------------------------------ tools
const OBJ = { object: { type: "string", description: "object id (default: the selected one)" } };
const SETTLE = { type: "number", minimum: 0, maximum: 60, default: 0.5, description: "seconds the session runs on after the action" };
const TOOLS = [
  { name: "list_objects", description: "flexo's twin packages (id, USD size) and which are loaded in kami's three.js world.", inputSchema: { type: "object", properties: {} } },
  { name: "select_object", description: "Load an object into the world (three.js reads package/<id>/<id>.usda) and make it the default for the other tools.", inputSchema: { type: "object", required: ["id"], properties: { id: { type: "string" } } } },
  { name: "operate", description: "Operate one control: press (button), set (slider/rotary/…: value, over), toggle (on omitted = flip), release.", inputSchema: { type: "object", required: ["control"], properties: { ...OBJ, control: { type: "string" }, action: { type: "string", enum: ["press", "set", "toggle", "release"] }, value: { type: "number" }, over: { type: "number", minimum: 0 }, on: { type: "boolean" }, hold_seconds: { type: "number", minimum: 0.01, maximum: 600, default: 0.15 }, settle: SETTLE } } },
  { name: "advance", description: "Let time run (all objects in the world), controls held.", inputSchema: { type: "object", required: ["seconds"], properties: { ...OBJ, seconds: { type: "number", minimum: 0, maximum: 3600 } } } },
  { name: "run_script", description: "Actions in twin_runtime's grammar, from now: '[t|+dt] press|hold|set|toggle|release|type|wait|key …' (lines or ';').", inputSchema: { type: "object", required: ["script"], properties: { ...OBJ, script: { type: "string" }, settle: { ...SETTLE, default: 1 }, duration: { type: "number", minimum: 0 } } } },
  { name: "type_keys", description: "Type keys on an object with buttons (type <keys>).", inputSchema: { type: "object", required: ["keys"], properties: { ...OBJ, keys: { type: "string" }, settle: SETTLE } } },
  { name: "get_state", description: "States (all or the names given), controls, readout, active effects and port views.", inputSchema: { type: "object", properties: { ...OBJ, names: { type: "array", items: { type: "string" } }, effects: { type: "boolean", default: true } } } },
  { name: "ask", description: "Ask the object (flexo tools/twin_ask.py from a fresh start, from its USD); apply = also run its script live here.", inputSchema: { type: "object", required: ["question"], properties: { ...OBJ, question: { type: "string" }, apply: { type: "boolean", default: false } } } },
  { name: "reset", description: "Back to init() for every object in the world (t = 0, links kept).", inputSchema: { type: "object", properties: {} } },
  { name: "describe", description: "What the object is and how to operate it (twin:doc:*), and its ports.", inputSchema: { type: "object", properties: { ...OBJ, lang: { type: "string", enum: ["en", "es", "both"], default: "en" } } } },
  { name: "list_controls", description: "The object's controls with their per-object tool and inputSchema (from its USD manifest).", inputSchema: { type: "object", properties: { ...OBJ } } },
  { name: "twin_ports", description: "Ports declared by an object (twin:port:*) or by all loaded objects, and their links.", inputSchema: { type: "object", properties: { ...OBJ } } },
  { name: "twin_connect", description: "Link an out-port to an in-port of the same kind: from \"<id>.<port>\" to \"<id>.<port>\" (both objects are loaded if needed).", inputSchema: { type: "object", required: ["from", "to"], properties: { from: { type: "string" }, to: { type: "string" } } } },
  { name: "twin_disconnect", description: "Remove the link into an in-port \"<id>.<port>\".", inputSchema: { type: "object", required: ["to"], properties: { to: { type: "string" } } } },
  { name: "twin_links", description: "Current links with what each receiver makes of them (receiving, why, shows).", inputSchema: { type: "object", properties: {} } },
  { name: "twin_view", description: "A three.js picture of the world now (every loaded object, readouts, links).", inputSchema: { type: "object", properties: {} } },
  { name: "twin_video", description: "Film the session from a frame of its history as mp4 (three.js); telegram = caption to send it to the user.", inputSchema: { type: "object", properties: { from: { type: "integer", minimum: 0, default: 0 }, focus: { type: "string", description: "object whose screen the camera closes in on" }, focus_at: { type: "number", minimum: 0, maximum: 1, default: 0.5, description: "fraction of the film where the close-up starts" }, telegram: { type: "string" } } } },
];

function line(r) {
  if (!r || typeof r !== "object") return String(r);
  const ro = r.readout?.es?.length ? r.readout.es.join(" ") : r.readout?.en?.join(" ");
  const parts = [];
  if (r.object) parts.push(r.object);
  if (r.action) parts.push(r.action);
  if (r.t !== undefined) parts.push(`t=${(+r.t).toFixed(3)} s`);
  if (ro) parts.push(ro);
  if (r.ports) for (const v of Object.values(r.ports)) if (v.direction === "in") parts.push(`${v.port}: ${v.receiving ? "receiving" + (v.shows ? ` «${v.shows.join(" / ")}»` : "") : "not receiving (" + v.why + ")"}`);
  if (r.answer) parts.push(String(r.answer).split("\n")[0]);
  return parts.join(" · ") || JSON.stringify(r).slice(0, 200);
}
const result = (r) => ({ content: [{ type: "text", text: line(r) }, { type: "text", text: JSON.stringify(r) }], structuredContent: r });

async function callTool(name, a = {}) {
  switch (name) {
    case "list_objects": {
      const all = await twinsAvailable(); const loaded = page ? await k("objects") : [];
      const sel = page ? await k("selected") : null;
      return result({ objects: all.map((x) => ({ ...x, loaded: loaded.includes(x.id) })), loaded, selected: sel });
    }
    case "select_object": { await k("select", a.id); const m = await k("manifest", a.id); return result({ selected: a.id, server: m.server, from_usd: !m.derived, tools: m.tools.length, title: m.title }); }
    case "operate": {
      const id = await ensureObject(a.object);
      const m = await k("manifest", id);
      const want = a.action || null;
      const t = m.tools.find((x) => x._meta?.["twin/control"] === a.control && (!want || x._meta["twin/verb"] === want || want === "release"));
      if (!t) throw new InputError(`${id} has no control ${a.control}${want ? ` to ${want}` : ""} (list_controls)`);
      const args = { ...a }; delete args.object; delete args.control; delete args.action;
      if (want === "release") return result(await k("call", id, "run_script", { script: `release ${a.control}`, settle: a.settle ?? 0.5 }));
      return result(await k("call", id, t.name, args));
    }
    case "advance": case "run_script": case "type_keys": case "get_state": case "describe": case "list_controls": {
      const id = await ensureObject(a.object);
      const args = { ...a }; delete args.object;
      return result(await k("call", id, name, args));
    }
    case "reset": { const id = await ensureObject(a.object); return result(await k("call", id, "reset", {})); }
    case "ask": {
      const id = await ensureObject(a.object);
      const ans = await ask(id, a.question);
      const out = { object: id, question: a.question, lang: ans.lang, mode: ans.mode, answer: ans.answer };
      for (const x of ["script", "actions", "readout", "changed", "section", "expect", "expect_ok", "seconds"]) if (x in ans) out[x] = ans[x];
      if (a.apply && ans.script) out.applied = await k("call", id, "run_script", { script: ans.script, settle: 1 });
      return result(out);
    }
    case "twin_ports": { if (a.object) await ensureObject(a.object); return result({ objects: await k("ports", a.object || null) }); }
    case "twin_connect": {
      for (const ref of [a.from, a.to]) { const i = String(ref).lastIndexOf("."); if (i < 0) throw new InputError(`'${ref}': expected "<object id>.<port>"`); await ensureObject(ref.slice(0, i)); }
      return result(await k("connect", a.from, a.to));
    }
    case "twin_disconnect": return result(await k("disconnect", a.to));
    case "twin_links": return result(await k("links"));
    case "twin_view": {
      const p = await world(); await p.evaluate("kami.view()");
      const png = await p.screenshot({ type: "png" });
      const objs = await k("objects");
      return { content: [{ type: "image", data: Buffer.from(png).toString("base64"), mimeType: "image/png" }, { type: "text", text: `objects: ${objs.join(", ") || "none"}` }] };
    }
    case "twin_video": {
      const v = await film(a.from || 0, null, a.focus || null, a.focus_at ?? 0.5);
      if (a.telegram) {
        await new Promise((ok, ko) => execFile("/Users/muriel/bin/tg", ["--from", "kami", "-f", v.path, a.telegram], (e) => (e ? ko(e) : ok())));
        v.telegram = "sent";
      }
      return result(v);
    }
    default: throw new InputError(`unknown tool '${name}'`);
  }
}

async function listResources() {
  if (!page) return [];
  const out = [];
  for (const id of await k("objects")) {
    for (const d of ["summary", "howto", "states", "laws", "limits", "sources"]) out.push({ uri: `twin://${id}/doc/${d}`, name: `${id} ${d}`, mimeType: d === "sources" ? "application/json" : "text/plain" });
    out.push({ uri: `twin://${id}/examples`, name: `${id} examples`, mimeType: "application/json" }, { uri: `twin://${id}/manifest`, name: `${id} manifest`, mimeType: "application/json" },
      { uri: `twin://${id}/usd`, name: `${id} usd`, mimeType: "text/plain" });
  }
  return out;
}

// ------------------------------------------------------------------ JSON-RPC over stdio
function send(o) { process.stdout.write(JSON.stringify(o) + "\n"); }
const rl = readline.createInterface({ input: process.stdin, terminal: false });
let queue = Promise.resolve();     // one call at a time: the world has one clock
rl.on("line", (l) => {
  if (!l.trim()) return;
  let msg; try { msg = JSON.parse(l); } catch { return; }
  queue = queue.then(() => handle(msg));
});
async function handle({ id, method, params = {} }) {
  if (id === undefined) return;
  try {
    let res;
    if (method === "initialize") {
      const v = ["2025-06-18", "2025-03-26", "2024-11-05"].includes(params.protocolVersion) ? params.protocolVersion : "2025-06-18";
      res = { protocolVersion: v, serverInfo: { name: "kami", version: "0.2.0" }, capabilities: { tools: {}, resources: {} },
        instructions: "flexo's executable twins in one three.js world. list_objects, select_object(id), then operate / run_script / get_state / ask (object defaults to the selected one). Ports: twin_ports, twin_connect(from \"<id>.<port>\", to \"<id>.<port>\"), twin_links. twin_view shows the world; twin_video films the session." };
    } else if (method === "ping") res = {};
    else if (method === "tools/list") res = { tools: TOOLS };
    else if (method === "tools/call") {
      try { res = await callTool(params.name, params.arguments || {}); }
      catch (e) {
        if (e instanceof InputError) { send({ jsonrpc: "2.0", id, error: { code: -32602, message: e.message } }); return; }
        res = { isError: true, content: [{ type: "text", text: String(e.message || e) }] };
      }
    } else if (method === "resources/list") res = { resources: await listResources() };
    else if (method === "resources/read") {
      const uri = params.uri, oid = /^twin:\/\/([^/]+)\//.exec(uri)?.[1];
      await ensureObject(oid);
      res = { contents: [{ uri, mimeType: /examples|manifest|sources/.test(uri) ? "application/json" : "text/plain", text: String(await k("resource", uri)) }] };
    } else { send({ jsonrpc: "2.0", id, error: { code: -32601, message: `no method ${method}` } }); return; }
    send({ jsonrpc: "2.0", id, result: res });
  } catch (e) {
    send({ jsonrpc: "2.0", id, error: { code: e instanceof InputError ? -32602 : -32000, message: String(e.message || e) } });
  }
}
rl.on("close", () => { queue.then(async () => { if (browser) await browser.close(); process.exit(0); }); });
