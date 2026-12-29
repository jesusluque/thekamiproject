// The objects open in Blender as an MCP server (streamable HTTP, JSON answers) on the loopback interface, so an agent
// works the same objects the person sees. Off until it is switched on in the panel.
import http from "node:http";
import { serial_ } from "./engine.mjs";

const S = (props = {}, required = []) => ({ type: "object", properties: props, required });
const str = (d) => ({ type: "string", description: d }), num = (d) => ({ type: "number", description: d }), obj = str("the object's id (list_objects)");
const TOOLS = {
  list_packages: ["The kami objects that can be opened.", S({ query: str("part of an id or title") }), (M, a) => M.catalog().filter((x) => !a.query || `${x.id} ${x.title}`.toLowerCase().includes(a.query.toLowerCase())).map(({ id, title }) => ({ id, title }))],
  list_objects: ["The objects open in the Blender scene.", S(), (M, a, ids) => ids()],
  open_object: ["Open an object in the Blender scene.", S({ id: str("package id") }, ["id"]), async (M, a) => { const d = await M.open(a); return { id: d.id, title: d.title, controls: d.controls, ports: d.ports }; }],
  close_object: ["Take an object out of the scene.", S({ id: obj }, ["id"]), (M, a) => M.close(a)],
  object_tools: ["The object's own tools (from its USD), to call with object_call.", S({ object: obj }, ["object"]), (M, a) => M.describe({ id: a.object }).tools],
  object_call: ["Call one of the object's own tools.", S({ object: obj, name: str("tool"), arguments: { type: "object" } }, ["object", "name"]), (M, a) => M.tool({ id: a.object, name: a.name, arguments: a.arguments })],
  run_script: ["Run a timed script on an object: one action per line, '<s> press|hold|set|toggle|type|wait <control> [value] [over <s>]'.", S({ object: obj, script: str("the script"), settle: num("seconds to wait after it") }, ["object", "script"]), (M, a) => M.tool({ id: a.object, name: "run_script", arguments: { script: a.script, settle: a.settle ?? 1 } })],
  get_state: ["An object's states, controls, readout and ports.", S({ object: obj }, ["object"]), (M, a) => M.tool({ id: a.object, name: "get_state" })],
  describe: ["What the object is and how it works.", S({ object: obj }, ["object"]), (M, a) => M.tool({ id: a.object, name: "describe" })],
  advance: ["Let time pass for every object.", S({ seconds: num("seconds") }, ["seconds"]), (M, a) => { const v = M.step({ frames: Math.max(0, Math.round(30 * a.seconds)) }); return { t: v.t }; }],
  reset: ["Every object back to its start.", S(), (M) => ({ t: M.reset().t })],
  twin_ports: ["The ports of the open objects and what each receives.", S({ object: obj }), (M, a) => M.ports({ id: a.object })],
  twin_connect: ["Plug an output port into an input port.", S({ from: str("<object>.<port>"), to: str("<object>.<port>") }, ["from", "to"]), (M, a) => M.connect(a)],
  twin_disconnect: ["Unplug an input port.", S({ to: str("<object>.<port>") }, ["to"]), (M, a) => M.disconnect(a)],
  flow_list: ["The example flows.", S(), (M) => M.flow_list({}).map(({ path, name, description }) => ({ path, name, description }))],
  flow_run: ["Open and run one of the flows of flow_list from start to end.", S({ path: str("its path from flow_list") }, ["path"]), async (M, a) => {
    if (!M.flow_list({}).some((f) => f.path === a.path)) throw new Error("not one of flow_list's flows");
    const r = await M.flow_start({ nodes: M.flow_read(a).nodes.filter((n) => n.pkg) }); M.step({ frames: Math.ceil(30 * r.seconds) }); return r; }],
};
let server = null;
export function stopMcp() { server?.close(); server?.closeAllConnections?.(); server = null; return {}; }
export async function startMcp(port, M, ids) {
  stopMcp();
  const answer = async (q) => {
    if (q.method === "initialize") return { protocolVersion: q.params?.protocolVersion || "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "kami-blender", version: "1.0.0" } };
    if (q.method === "ping") return {};
    if (q.method === "tools/list") return { tools: Object.entries(TOOLS).map(([name, [description, inputSchema]]) => ({ name, description, inputSchema })) };
    if (q.method === "tools/call") {
      const t = Object.hasOwn(TOOLS, q.params?.name) ? TOOLS[q.params.name] : null;
      if (!t) throw Object.assign(new Error(`unknown tool ${q.params?.name}`), { code: -32602 });
      try { return { content: [{ type: "text", text: JSON.stringify(await serial_(() => t[2](M, q.params.arguments || {}, ids)) ?? {}) }] }; }
      catch (e) { return { isError: true, content: [{ type: "text", text: String(e.message || e) }] }; }
    }
    throw Object.assign(new Error(`unknown method ${q.method}`), { code: -32601 });
  };
  const s = http.createServer((req, res) => {
    const end = (code, o) => { res.writeHead(code, { "content-type": "application/json" }); res.end(o ? JSON.stringify(o) : ""); };
    // only programs on this computer: no web page, whatever name it reaches this port by
    if (req.headers.origin || !/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host || "")) return end(403);
    if (req.method !== "POST" || !req.url.startsWith("/mcp")) return end(405);
    let body = "";
    req.on("data", (d) => { body += d; if (body.length > 4e6) req.destroy(); }).on("end", async () => {
      let q; try { q = JSON.parse(body); } catch { return end(400); }
      if (q.id === undefined) return end(202);
      try { end(200, { jsonrpc: "2.0", id: q.id, result: await answer(q) }); }
      catch (e) { end(200, { jsonrpc: "2.0", id: q.id, error: { code: e.code || -32603, message: String(e.message || e) } }); }
    });
  });
  await new Promise((ok, ko) => s.once("error", ko).listen(port, "127.0.0.1", ok));
  server = s;
  return `http://127.0.0.1:${port}/mcp`;
}
