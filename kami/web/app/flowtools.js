// The tools an agent uses to build flows (and to try twins) in kami: one list for kami's MCP server
// (bin/kami-mcp.mjs: flow_* tools) and for the page's chat (OpenAI-style function calling). Pure data plus one runner
// that works on the page's model (app.flow, app.open, app.call). No DOM.

const S = (props = {}, required = []) => ({ type: "object", properties: props, required });
const str = (d) => ({ type: "string", description: d }), num = (d) => ({ type: "number", description: d }), int = (d) => ({ type: "integer", description: d });

export const FLOW_TOOLS = [
  { name: "flow_list", description: "The flows kami can open: kami's own (kami:<name>.arch, writable) and the flow engine's examples (archetype:examples/…, read only: saving makes a copy in kami).", input: S() },
  { name: "flow_open", description: "Open a flow by its path from flow_list; returns its nodes and edges.", input: S({ path: str("e.g. archetype:examples/twin-calculator.arch or kami:my-flow.arch") }, ["path"]) },
  { name: "flow_new", description: "Start a new, empty flow in kami's flows/ (it is saved at once, and after every change).", input: S({ name: str("file name without .arch") }, ["name"]) },
  { name: "flow_show", description: "The open flow: path, project, nodes (id, name, plugin/kind, inputs, pos, params) and edges.", input: S() },
  { name: "flow_node_types", description: "The node types the flow engine offers (id, label, group, description). Filter with `query`.", input: S({ query: str("words to look for in id, label, group or description") }) },
  { name: "flow_describe_node_type", description: "One node type's inputs (clips) and parameters: name, label, type, default, hint.", input: S({ id: str("e.g. archetype.aofx.twinfunction") }, ["id"]) },
  { name: "flow_add_node", description: "Add a node: a plugin (from flow_node_types) or a built-in kind (viewer, dot, backdrop). Returns its id (n<digits>).",
    input: S({ plugin: str("plugin id, e.g. archetype.aofx.twinfunction"), kind: str("viewer | dot | backdrop, instead of plugin"), name: str("its name (default: from the type)"),
      x: num("position in the graph"), y: num("position in the graph"), params: { type: "object", description: "parameter values by name, e.g. {\"twin\": \"/…/braun_et66.usda\", \"script\": \"0.5 press ON\"}" },
      group: str("a group's id to add it inside (default: the level shown)") }) },
  { name: "flow_connect", description: "Wire node `from`'s output into input `input` of node `to` (replaces what fed that input). Both on the same level.", input: S({ from: str("node id"), to: str("node id"), input: int("input index, 0 first") }, ["from", "to"]) },
  { name: "flow_disconnect", description: "Remove the wire into input `input` of node `to`.", input: S({ to: str("node id"), input: int("input index") }, ["to"]) },
  { name: "flow_set_param", description: "Set a node's parameter to a value (number, text, true/false, or a list for vectors and colours).", input: S({ node: str("node id"), param: str("parameter name"), value: { description: "the value" } }, ["node", "param", "value"]) },
  { name: "flow_move", description: "Move a node in the graph.", input: S({ node: str("node id"), x: num("x"), y: num("y") }, ["node", "x", "y"]) },
  { name: "flow_rename", description: "Rename a node.", input: S({ node: str("node id"), name: str("new name") }, ["node", "name"]) },
  { name: "flow_delete", description: "Delete a node and its wires.", input: S({ node: str("node id") }, ["node"]) },
  { name: "flow_check", description: "Check the open flow with the flow engine's own CLI (archetype-cli script --check).", input: S() },
  { name: "flow_save", description: "Save the open flow into kami's flows/ (optionally under a new name). Never writes into the flow engine.", input: S({ name: str("file name without .arch (default: the current one)") }) },
  { name: "flow_text", description: "The open flow as .arch text (Mermaid + %%@ payload lines).", input: S() },
  { name: "flow_run_twin", description: "Run a Twin Function node's object live in kami's scene: open the flexo package named by its `twin` and run its `script`.", input: S({ node: str("node id") }, ["node"]) },
  { name: "flow_check_script", description: "Check a Twin Function node's script against its object's controls (kami's port of the twin runtime's grammar): ok with the actions, or the first error.", input: S({ node: str("node id") }, ["node"]) },
  { name: "flow_compare_twin", description: "Replay the flow engine's last run of a Twin Function node (its output's state.json: the same actions and duration) in kami, and compare every state at the end. Says when the flow engine's result is from an older version of the object.", input: S({ node: str("node id"), script: str("the script the flow engine ran, when it was not the node's own (e.g. run with --set)") }, ["node"]) },
  { name: "twin_list", description: "flexo's twin packages kami can open (ids). A Twin Function node's `twin` is /Volumes/extern/luc/flexo/package/<id>/<id>.usda.", input: S({ query: str("filter by id") }) },
  { name: "twin_controls", description: "A twin's controls (id, label, kind, range) — what a Twin Function script can press, set or type. Opens the object in the scene.", input: S({ id: str("package id, e.g. braun_et66") }, ["id"]) },
];
const MUTATES = new Set(["flow_add_node", "flow_connect", "flow_disconnect", "flow_set_param", "flow_move", "flow_rename", "flow_delete"]);

/** OpenAI-style function list (the chat). */
export const chatTools = () => FLOW_TOOLS.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.input } }));

/** Run one tool on the page's model. Every change an agent makes is saved into kami's flows/ at once. */
export async function runFlowTool(app, name, a = {}) {
  const F = app.flow;
  if (!F) throw new Error("no flow model in this page");
  const save = async () => { if (F.doc) await F.save(F.path?.startsWith("kami:") ? F.path : null); };
  let r;
  switch (name) {
    case "flow_list": r = (await F.list()).map((f) => f.path); break;
    case "flow_open": r = await F.open(a.path); break;
    case "flow_new": F.create(a.name || "untitled"); await save(); r = F.summary(); break;
    case "flow_show": r = F.summary(); break;
    case "flow_node_types": {
      const j = await (await fetch("/api/arch/plugins")).json(), q = String(a.query || "").toLowerCase();
      r = { kinds: j.kinds, plugins: (j.plugins || []).filter((p) => !q || `${p.id} ${p.label} ${p.group} ${p.description}`.toLowerCase().includes(q))
        .map((p) => ({ id: p.id, label: p.label, group: p.group, description: String(p.description || "").split("\n")[0].slice(0, 240) })) };
      break;
    }
    case "flow_describe_node_type": {
      const d = await F.describe(a.id);
      if (!d || d.error) throw new Error(`no node type ${a.id}`);
      r = { id: d.id, label: d.label, description: d.description, inputs: (d.clips || []).filter((c) => !c.output).map((c) => c.name),
        params: (d.params || []).filter((p) => !p.name.startsWith("aofx.") && !/Group|Page|PushButton/.test(p.type)).map((p) => ({ name: p.name, label: p.label, type: p.type.replace("OfxParamType", ""), default: p.default, hint: p.hint })) };
      break;
    }
    case "flow_add_node": {
      if (!F.doc) throw new Error("no flow open: flow_new or flow_open first");
      if (a.plugin) await F.describe(a.plugin);
      const id = F.addNode({ plugin: a.plugin || null, kind: a.plugin ? null : a.kind || "viewer", name: a.name || null, ...(a.x !== undefined ? { pos: [+a.x || 0, +a.y || 0] } : {}), ...(a.group ? { group: a.group } : {}) });
      for (const [k, v] of Object.entries(a.params || {})) F.setParam(id, k, v);
      r = { id, node: F.doc.info(id) };
      break;
    }
    case "flow_connect": F.connect(a.from, a.to, +a.input || 0); r = { ok: true }; break;
    case "flow_disconnect": r = { removed: F.disconnect(a.to, +a.input || 0) }; break;
    case "flow_set_param": F.setParam(a.node, a.param, a.value); r = { ok: true, node: F.doc.info(a.node) }; break;
    case "flow_move": F.setPos(a.node, +a.x, +a.y); r = { ok: true }; break;
    case "flow_rename": F.rename(a.node, a.name); r = { ok: true }; break;
    case "flow_delete": F.remove(a.node); r = { ok: true }; break;
    case "flow_check": r = await F.validate(); break;
    case "flow_save": r = await F.save(a.name ? `kami:${String(a.name).replace(/\.arch$/, "")}.arch` : F.path?.startsWith("kami:") ? F.path : null); break;
    case "flow_text": r = F.text(); break;
    case "flow_run_twin": r = await F.runTwin(a.node); break;
    case "flow_check_script": { const c = await F.checkScript(a.node); delete c.log; r = c; break; }
    case "flow_compare_twin": r = await F.compareTwin(a.node, a.script ?? null); break;
    case "twin_list": {
      const t = app.available?.length ? app.available : await (await fetch("/api/twins")).json(), q = String(a.query || "").toLowerCase();
      r = t.filter((x) => !q || x.id.includes(q)).map((x) => x.id);
      break;
    }
    case "twin_controls": {
      const s = await app.open(a.id, true);
      r = { id: a.id, title: s.title, controls: s.tw.B.controls.map((c) => ({ id: c.id, label: c.label, kind: c.kind, range: c.range })),
        script: "one action per line: <seconds or +seconds> press|hold|set|toggle|release|type|wait <control or keys> [value] [over <seconds>]" };
      break;
    }
    default: throw new Error(`unknown tool ${name}`);
  }
  if (MUTATES.has(name)) await save();
  return r;
}
