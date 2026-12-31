// the flow engine's script format (`.arch`, archetype docs/script-format.md): a Mermaid flowchart whose `%%@` comment lines
// carry the payload. Read and edited LINE BY LINE: the file's own lines are the truth, and an edit changes only the
// lines it must (a node's payload line, an edge line, a new node's two lines). So an unedited file is written back
// byte for byte, and an edit is the one-line diff the format is designed for. Pure: no DOM, no three.js.

const RX = {
  node: /^(\s*)([ng]\d+)\[(.*)\]\s*$/,
  edge: /^(\s*)([ng]\d+)\s*-->\s*\|([^|]*)\|\s*([ng]\d+)\s*$/,
  sub: /^(\s*)subgraph\s+(g\d+)(?:\[(.*)\])?\s*$/,
  end: /^\s*end\s*$/,
  meta: /^(\s*)%%@(\w+)(?:\s+([ng]\d+))?\s*(.*)$/,
};

export class ArchDoc {
  constructor(text = "") {
    this.eol = /\r\n/.test(text) ? "\r\n" : "\n";
    this.lines = text.split(/\r?\n/);
    this.parse();
  }

  /** A new, empty script (what the flow engine writes for a new project). */
  static empty(fps = 30, range = [1, 100]) {
    return new ArchDoc(['%%{init: {"flowchart": {"curve": "linear"}}}%%',
      '%%@archetype {"format":"archetype-mermaid/1","app":"kami"}',
      `%%@project ${JSON.stringify({ fps: [fps, 1], range, format: { w: 1920, h: 1080, par: 1.0, name: "HD_1080" }, colorspace: "sRGB", orientation: "lr" })}`,
      "flowchart LR", ""].join("\n"));
  }

  /** Index the lines: nodes (declaration, payload), groups, edges, header. Errors as the format's rules say. */
  parse() {
    const L = this.lines;
    this.nodes = new Map(); this.edges = []; this.errors = []; this.header = null; this.project = null;
    this.flowLine = -1;
    const stack = [];                           // open subgraphs
    for (let i = 0; i < L.length; i++) {
      const s = L[i];
      let m;
      if ((m = RX.meta.exec(s))) {
        const [, , verb, id, rest] = m;
        let j = null;
        try { j = rest ? JSON.parse(rest) : null; } catch { this.errors.push({ line: i + 1, error: `bad JSON after %%@${verb}` }); }
        if (verb === "archetype") this.header = j;
        else if (verb === "project") { this.project = j; this.projectLine = i; }
        else if (verb === "node" || verb === "group") {
          const n = this.nodes.get(id);
          if (!n) { this.errors.push({ line: i + 1, error: `%%@${verb} ${id} for a node that does not exist` }); continue; }
          if (verb === "node") { n.payload = j || {}; n.payloadLine = i; }
          else { n.groupPayload = j || {}; n.groupLine = i; }
        }
        continue;
      }
      if (/^\s*%%/.test(s)) continue;
      if (/^\s*flowchart\s/.test(s)) { this.flowLine = i; continue; }
      if ((m = RX.sub.exec(s))) {
        const id = m[2];
        this.nodes.set(id, { id, group: stack.at(-1) || null, label: m[3] || "", declLine: i, isGroup: true, payload: {}, payloadLine: -1, indent: m[1] });
        stack.push(id);
        continue;
      }
      if (RX.end.test(s)) { const g = stack.pop(); if (g) this.nodes.get(g).endLine = i; continue; }
      if ((m = RX.edge.exec(s))) {
        this.edges.push({ from: m[2], to: m[4], input: parseInt(m[3], 10) || 0, line: i, group: stack.at(-1) || null });
        continue;
      }
      if ((m = RX.node.exec(s))) {
        if (this.nodes.has(m[2])) { this.errors.push({ line: i + 1, error: `${m[2]} declared twice` }); continue; }
        this.nodes.set(m[2], { id: m[2], group: stack.at(-1) || null, label: m[3], declLine: i, payload: null, payloadLine: -1, indent: m[1] });
      }
    }
    for (const e of this.edges) {
      for (const k of ["from", "to"]) if (!this.nodes.has(e[k])) this.errors.push({ line: e.line + 1, error: `edge names ${e[k]}, which is not declared` });
      const a = this.nodes.get(e.from), b = this.nodes.get(e.to);
      if (a && b && (a.group !== e.group || b.group !== e.group)) this.errors.push({ line: e.line + 1, error: "an edge crosses a group boundary" });
    }
    for (const n of this.nodes.values()) if (!n.payload && !n.isGroup) n.unresolved = true;
  }

  text() { return this.lines.join(this.eol); }

  // ---------------------------------------------------------------- reading
  /** The nodes of one level (null = the root): {id, name, plugin, kind, pos, inputs, params, disabled, isGroup}. */
  level(group = null) { return [...this.nodes.values()].filter((n) => n.group === group).map((n) => this.info(n.id)); }
  info(id) {
    const n = this.nodes.get(id); if (!n) return null;
    const p = n.payload || {}, label = String(n.label || "").replace(/^"|"$/g, "");
    const name = p.name || n.groupPayload?.name || label.split("<br/>")[0] || id;
    let pos = Array.isArray(p.pos) ? p.pos : null;
    if (!pos && n.isGroup) {          // a group without a position: the middle of its children
      const ch = [...this.nodes.values()].filter((x) => x.group === id && Array.isArray(x.payload?.pos));
      pos = ch.length ? [ch.reduce((a, x) => a + x.payload.pos[0], 0) / ch.length, ch.reduce((a, x) => a + x.payload.pos[1], 0) / ch.length] : [0, 0];
    }
    const inputs = p.inputs ?? (n.isGroup ? [...this.nodes.values()].filter((x) => x.group === id && x.payload?.kind === "groupInput").length : 1);
    return { id, name, plugin: p.plugin || null, kind: p.kind || (n.isGroup ? "group" : null), pos: pos || [0, 0], inputs, params: p.params || {},
      disabled: !!p.disabled, isGroup: !!n.isGroup, group: n.group, unresolved: !!n.unresolved };
  }
  edgesOf(group = null) { return this.edges.filter((e) => e.group === group).map(({ from, to, input }) => ({ from, to, input })); }

  // ---------------------------------------------------------------- editing (each changes only its own lines)
  writePayload(id) {
    const n = this.nodes.get(id), line = `${n.indent || "  "}%%@node ${id} ${JSON.stringify(n.payload)}`;
    if (n.payloadLine >= 0) this.lines[n.payloadLine] = line;
    else { this.insert(n.isGroup ? n.declLine + 1 : n.declLine + 1, [line]); }
  }
  setParam(id, name, value) {
    const n = this.need(id);
    n.payload ||= {}; n.payload.params ||= {};
    const old = n.payload.params[name];
    n.payload.params[name] = Array.isArray(value) ? { d: value.length, v: value } : { v: value };
    if (old && old.d !== undefined && !Array.isArray(value)) delete n.payload.params[name].d;
    this.writePayload(id);
  }
  setPos(id, x, y) { const n = this.need(id); n.payload ||= {}; n.payload.pos = [round(x), round(y)]; this.writePayload(id); }
  rename(id, name) { const n = this.need(id); n.payload ||= {}; n.payload.name = name; this.writePayload(id); }
  setDisabled(id, on) { const n = this.need(id); n.payload ||= {}; if (on) n.payload.disabled = true; else delete n.payload.disabled; this.writePayload(id); }

  /** A new node (plugin id, or kind viewer/dot), in a level; returns its id. */
  addNode({ plugin = null, kind = null, name = null, pos = [0, 0], inputs = 1, params = {}, group = null } = {}) {
    const id = this.nextId("n");
    const short = plugin ? plugin.split(".").pop() : kind || "node";
    name ||= this.uniqueName(short[0].toUpperCase() + short.slice(1));
    const payload = { ...(plugin ? { plugin } : {}), ...(kind ? { kind } : {}), name, pos: [round(pos[0]), round(pos[1])], inputs, ...(Object.keys(params).length ? { params } : {}) };
    const g = group ? this.nodes.get(group) : null, ind = g ? (g.indent || "  ") + "  " : "  ";
    const label = plugin ? `${name}<br/><small>${short}</small>` : name;
    const at = this.insertPoint(group);
    this.insert(at, [`${ind}${id}["${label.replace(/"/g, "#quot;")}"]`, `${ind}%%@node ${id} ${JSON.stringify(payload)}`]);
    this.parse();
    return id;
  }
  /** input `input` of `to` comes from `from` (replacing what fed that input). */
  connect(from, to, input = 0) {
    const a = this.need(from), b = this.need(to);
    if (a.group !== b.group) throw new Error("edges never cross a group boundary: connect to the group node itself");
    if (from === to) throw new Error("a node cannot feed itself");
    const old = this.edges.find((e) => e.to === to && e.input === input);
    const ind = a.group ? (this.nodes.get(a.group).indent || "  ") + "  " : "  ";
    const line = `${ind}${from} -->|${input}| ${to}`;
    if (old) this.lines[old.line] = line;
    else this.insert(a.group ? this.nodes.get(a.group).endLine : this.lines.length - (this.lines.at(-1) === "" ? 1 : 0), [line]);
    this.parse();
  }
  disconnect(to, input = 0) {
    const e = this.edges.find((x) => x.to === to && x.input === input);
    if (!e) return false;
    this.remove([e.line]); this.parse(); return true;
  }
  /** Delete a node with its lines and every edge touching it (a group with everything inside it). */
  deleteNode(id) {
    const n = this.need(id), drop = [];
    if (n.isGroup) { for (let i = n.declLine; i <= (n.endLine ?? n.declLine); i++) drop.push(i); if (n.groupLine >= 0) drop.push(n.groupLine); }
    else { drop.push(n.declLine); if (n.payloadLine >= 0) drop.push(n.payloadLine); }
    for (const e of this.edges) if (e.from === id || e.to === id) drop.push(e.line);
    this.remove(drop); this.parse();
  }

  // ---------------------------------------------------------------- helpers
  need(id) { const n = this.nodes.get(id); if (!n) throw new Error(`no node ${id}`); return n; }
  nextId() {
    let max = 0;
    for (const id of this.nodes.keys()) max = Math.max(max, +id.slice(1));
    // ids are never reused: also those named only in lines this model does not index (outside JSON strings)
    for (const s of this.lines) {
      const m = /^\s*(?:%%@\w+\s+)?(?:subgraph\s+)?([ng])(\d+)\b/.exec(s), e = RX.edge.exec(s);
      if (m) max = Math.max(max, +m[2]);
      if (e) max = Math.max(max, +e[2].slice(1), +e[4].slice(1));
    }
    return `n${max + 1}`;
  }
  uniqueName(base) {
    const names = new Set([...this.nodes.keys()].map((id) => this.info(id).name));
    for (let i = 1; ; i++) if (!names.has(`${base}${i}`)) return `${base}${i}`;
  }
  /** Where a new node's lines go: after the last node of its level, before the edges. */
  insertPoint(group) {
    if (group) return this.nodes.get(group).endLine;
    let at = this.flowLine + 1;
    for (const n of this.nodes.values()) if (!n.group) at = Math.max(at, (n.isGroup ? (n.groupLine >= 0 ? n.groupLine : n.endLine) : Math.max(n.declLine, n.payloadLine)) + 1);
    if (this.flowLine < 0) { this.lines.push("flowchart LR"); this.flowLine = this.lines.length - 1; at = this.lines.length; }
    return at;
  }
  insert(at, add) { this.lines.splice(at, 0, ...add); this.parse(); }
  remove(idx) { const set = new Set(idx); this.lines = this.lines.filter((_, i) => !set.has(i)); }
}

const round = (v) => Math.round(v * 10) / 10;
