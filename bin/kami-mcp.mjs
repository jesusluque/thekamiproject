#!/usr/bin/env node
// kami-mcp: flexo's twins as MCP objects in one three.js world (headless Chrome on kami's app), MCP over stdio.
// Laid out like flexo's multiplexer (fab/SCHEMA.md «MCP per object»): fixed tools with an optional `object` (default:
// the selected one), the port tools («Ports and connections»), and kami's own: twin_view (a picture) and twin_video
// (a film of the session). Each twin's tools come from its USD manifest (twin:mcp:manifest). And the flow_* tools:
// Archetype flows (.arch) built, edited, checked and saved into kami's flows/ (web/app/flowtools.js); a kami page with
// that flow open in its Flow tab follows every change.
//
//   claude mcp add kami -- node /Volumes/extern/spe/kami/bin/kami-mcp.mjs
import path from "node:path";
import readline from "node:readline";
import { execFile } from "node:child_process";
import { FLEXO, OUT, PORT } from "../lib/config.mjs";
import { ensureServer, openPage, mp4, telegram } from "../lib/browser.mjs";
import { FLOW_TOOLS } from "../web/app/flowtools.js";

const W = 1280, H = 720;
const log = (...a) => process.stderr.write(`[kami-mcp] ${a.join(" ")}\n`);

class InputError extends Error {}
let browser = null, page = null;

async function world() {
  if (!page) ({ browser, page } = await openPage(`headless=1&w=${W}&h=${H}`, { width: W, height: H, onError: (m) => log("page error:", m) }));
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

async function film(from = 0, focus = null, focusAt = 0.5) {
  const p = await world();
  const n = await p.evaluate((f, o, a) => kami.film(f, o, a), from, focus, focusAt);
  const enc = mp4(path.join(OUT, `session_${Date.now()}.mp4`));
  for (let i = 0; i < n; i++) {
    await p.evaluate((i) => kami.seek(i), i);
    await enc.frame(await p.screenshot({ type: "jpeg", quality: 92 }));
  }
  await p.evaluate("kami.view()");
  return enc.close();
}

// ------------------------------------------------------------------ tools
const OBJ = { object: { type: "string", description: "object id (default: the selected one)" } };
const SETTLE = { type: "number", minimum: 0, maximum: 60, default: 0.5, description: "seconds the session runs on after the action" };
const TOOLS = [
  { name: "list_objects", description: "flexo's twin packages (id, USD size) and which are loaded in kami's three.js world.", inputSchema: { type: "object", properties: {} } },
  { name: "remove_object", description: "Take an object out of the world: its links go, and its physics and GPU memory are freed.", inputSchema: { type: "object", required: ["id"], properties: { id: { type: "string" } } } },
  { name: "select_object", description: "Load an object into the world (three.js reads package/<id>/<id>.usda) and make it the default for the other tools.", inputSchema: { type: "object", required: ["id"], properties: { id: { type: "string" } } } },
  { name: "operate", description: "Operate one control: press (button), set (slider/rotary/…: value, over), toggle (on omitted = flip), release.", inputSchema: { type: "object", required: ["control"], properties: { ...OBJ, control: { type: "string" }, action: { type: "string", enum: ["press", "set", "toggle", "release"] }, value: { type: "number" }, over: { type: "number", minimum: 0 }, on: { type: "boolean" }, hold_seconds: { type: "number", minimum: 0.01, maximum: 600, default: 0.15 }, settle: SETTLE } } },
  { name: "advance", description: "Let time run (all objects in the world), controls held.", inputSchema: { type: "object", required: ["seconds"], properties: { ...OBJ, seconds: { type: "number", minimum: 0, maximum: 3600 } } } },
  { name: "run_script", description: "Actions in twin_runtime's grammar, from now: '[t|+dt] press|hold|set|toggle|release|type|wait|key …' (lines or ';').", inputSchema: { type: "object", required: ["script"], properties: { ...OBJ, script: { type: "string" }, settle: { ...SETTLE, default: 1 }, duration: { type: "number", minimum: 0 } } } },
  { name: "type_keys", description: "Type keys on an object with buttons (type <keys>).", inputSchema: { type: "object", required: ["keys"], properties: { ...OBJ, keys: { type: "string" }, settle: SETTLE } } },
  { name: "get_state", description: "States (all or the names given), controls, readout, active effects and port views.", inputSchema: { type: "object", properties: { ...OBJ, names: { type: "array", items: { type: "string" } }, effects: { type: "boolean", default: true } } } },
  { name: "ask", description: "Ask the object in words (flexo's tools/twin_ask.py on its USD); apply = also run the script it answers with, live here.", inputSchema: { type: "object", required: ["question"], properties: { ...OBJ, question: { type: "string" }, apply: { type: "boolean", default: false } } } },
  { name: "reset", description: "Back to init() for every object in the world (t = 0, links kept).", inputSchema: { type: "object", properties: {} } },
  { name: "describe", description: "What the object is and how to operate it (twin:doc:*), and its ports.", inputSchema: { type: "object", properties: { ...OBJ, lang: { type: "string", enum: ["en", "es", "both"], default: "en" } } } },
  { name: "list_controls", description: "The object's controls with their per-object tool and inputSchema (from its USD manifest).", inputSchema: { type: "object", properties: { ...OBJ } } },
  { name: "list_variants", description: "The object's factory finishes (colorway variantSet: same geometry, other colours or materials): slug, name, years, confidence, colour_basis, the default and the current one. Visual only.", inputSchema: { type: "object", properties: { ...OBJ } } },
  { name: "set_variant", description: "Show the object in another factory finish (a slug from list_variants). Visual only: states, controls and logic are unchanged; get_state reports it as `variant`.", inputSchema: { type: "object", required: ["name"], properties: { ...OBJ, name: { type: "string", maxLength: 64 } } } },
  ...[["toggle_on", "Switch the object on (generic action, AI2-THOR ToggleObjectOn / OmniGibson ToggledOn), mapped onto its real controls.", {}],
    ["toggle_off", "Switch the object off (generic action, ToggleObjectOff), mapped onto its real controls.", {}],
    ["open", "Open its lid / door / drawer to `openness` 0..1 (generic action, OpenObject).", { openness: { type: "number", minimum: 0, maximum: 1, description: "0 closed .. 1 fully open (default 1)" } }],
    ["close", "Close its lid / door / drawer (generic action, CloseObject).", {}],
    ["fill", "Fill it with `liquid` (generic action, FillObjectWithLiquid / Filled).", { liquid: { type: "string", maxLength: 64, description: "the liquid (describe lists them)" } }],
    ["empty", "Empty its liquid (generic action, EmptyLiquidFromObject).", {}],
  ].map(([name, d, props]) => ({ name, description: `${d} Objects that do not declare it (twin:compat) return an error naming what they support. Returns the changed states and compat {before, after}.`,
    inputSchema: { type: "object", properties: { ...OBJ, ...props, settle: SETTLE } } })),
  { name: "twin_ports", description: "Ports declared by an object (twin:port:*) or by all loaded objects, and their links.", inputSchema: { type: "object", properties: { ...OBJ } } },
  { name: "twin_connect", description: "Link an out-port to an in-port of the same kind: from \"<id>.<port>\" to \"<id>.<port>\" (both objects are loaded if needed).", inputSchema: { type: "object", required: ["from", "to"], properties: { from: { type: "string" }, to: { type: "string" } } } },
  { name: "twin_disconnect", description: "Remove the link into an in-port \"<id>.<port>\".", inputSchema: { type: "object", required: ["to"], properties: { to: { type: "string" } } } },
  { name: "twin_links", description: "Current links with what each receiver makes of them (receiving, why, shows).", inputSchema: { type: "object", properties: {} } },
  { name: "twin_view", description: "A three.js picture of the world now (every loaded object, readouts, links).", inputSchema: { type: "object", properties: {} } },
  { name: "twin_video", description: "Film the session from a frame of its history as mp4 (three.js); telegram = caption to send it to the user.", inputSchema: { type: "object", properties: { from: { type: "integer", minimum: 0, default: 0 }, focus: { type: "string", description: "object whose screen the camera closes in on" }, focus_at: { type: "number", minimum: 0, maximum: 1, default: 0.5, description: "fraction of the film where the close-up starts" }, telegram: { type: "string" } } } },
  ...FLOW_TOOLS.map((t) => ({ name: t.name, description: t.description, inputSchema: t.input })),
];

function line(r) {
  if (!r || typeof r !== "object") return String(r);
  const ro = r.readout?.es?.length ? r.readout.es.join(" ") : r.readout?.en?.join(" ");
  const parts = [];
  if (r.object) parts.push(r.object);
  if (r.action) parts.push(r.action);
  if (r.t !== undefined) parts.push(`t=${(+r.t).toFixed(3)} s`);
  if (ro) parts.push(ro);
  if (r.ports && !Array.isArray(r.ports)) for (const v of Object.values(r.ports)) if (v.direction === "in" && "receiving" in v) parts.push(`${v.port}: ${v.receiving ? "receiving" + (v.shows ? ` «${v.shows.join(" / ")}»` : "") : "not receiving (" + v.why + ")"}`);
  if (r.answer) parts.push(String(r.answer).split("\n")[0]);
  if (!parts.length || (parts.length === 1 && r.summary)) parts.push(String(r.summary || "").slice(0, 200));
  return parts.join(" · ") || JSON.stringify(r).slice(0, 200);
}
const result = (r) => ({ content: [{ type: "text", text: line(r) }, { type: "text", text: JSON.stringify(r) }], structuredContent: r });

async function callTool(name, a = {}) {
  if (FLOW_TOOLS.some((t) => t.name === name)) {
    const p = await world();
    const r = await p.evaluate((n, x) => window.kami.flowTool(n, x), name, a);
    if (!r.ok) throw r.input ? new InputError(r.error) : new Error(r.error);
    return { content: [{ type: "text", text: typeof r.result === "string" ? r.result : JSON.stringify(r.result) }], structuredContent: typeof r.result === "object" && !Array.isArray(r.result) ? r.result : { result: r.result } };
  }
  switch (name) {
    case "list_objects": {
      const all = await twinsAvailable(); const loaded = page ? await k("objects") : [];
      const sel = page ? await k("selected") : null;
      return result({ objects: all.map((x) => ({ ...x, loaded: loaded.includes(x.id) })), loaded, selected: sel });
    }
    case "remove_object": { const objs = await k("objects"); if (!objs.includes(a.id)) throw new InputError(`${a.id} is not in the world`); await k("close", a.id); return result({ removed: a.id, objects: await k("objects") }); }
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
    case "advance": case "run_script": case "type_keys": case "get_state": case "describe": case "list_controls": case "list_variants": case "set_variant": {
      const id = await ensureObject(a.object);
      const args = { ...a }; delete args.object;
      return result(await k("call", id, name, args));
    }
    case "reset": { const id = await ensureObject(a.object); return result(await k("call", id, "reset", {})); }
    case "toggle_on": case "toggle_off": case "open": case "close": case "fill": case "empty": {   // compat layer
      const id = await ensureObject(a.object), m = await k("manifest", id);
      const t = m.tools.find((x) => x._meta?.["twin/compat"] === name);
      const args = { ...a }; delete args.object;
      return result(await k("call", id, t ? t.name : name, args));
    }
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
      const v = await film(a.from || 0, a.focus || null, a.focus_at ?? 0.5);
      if (a.telegram) { await telegram(v.path, a.telegram); v.telegram = "sent"; }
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
      res = { protocolVersion: v, serverInfo: { name: "kami", version: "1.0.0" }, capabilities: { tools: {}, resources: {} },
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
