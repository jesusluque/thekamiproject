// MCP tools: what an agent connected to the object's MCP server sees, as forms, and the last call with its result.
import { esc } from "../hud.js";
import { TOOLS, ENUM } from "../names.js";

const NOT_HERE = {
  ask: "Needs flexo's Python (tools/twin_ask.py): available in kami's MCP server.",
  render_state: "Writes USD files: only in flexo's MCP.",
  twin_declare_port: "Only in flexo's MCP.",
  port_step: "Only in flexo's MCP.",
};

export default (app) => {
  const m = {
    id: "mcp", title: "MCP tools", dock: "right",
    mount(el) {
      m.el = el;
      el.addEventListener("click", (e) => m.onClick(e));
      m.render();
    },
    update(what) { if (["world", "select", "busy", "call"].includes(what)) m.render(); },
    render() {
      if (!m.el) return;
      const s = app.world.sessions.get(app.selected), r = app.last;
      let h = "";
      if (r) h += `<details class="sec last" ${m.lastOpen ? "open" : ""}><summary>Last call · ${esc(r.text || r.call.split("(")[0])}${r.ok ? "" : " · error"}</summary>
        <p class="call"><code>${esc(r.call)}</code></p><pre class="${r.ok ? "" : "err"}">${esc(typeof r.r === "string" ? r.r : JSON.stringify(r.r, null, 1))}</pre></details>`;
      if (s) {
        const mf = s.manifest, tools = mf.tools.filter((t) => !t._meta?.["twin/control"]), usable = tools.filter((t) => !NOT_HERE[t.name]);
        h += `<p class="note">What an agent connected to the MCP server <code>${esc(mf.server || s.id)}</code> sees. The controls already call these tools.${tools.length > usable.length ? ` ${tools.length - usable.length} more only work in flexo's MCP.` : ""}</p>
          ${usable.map((t) => m.toolForm(t)).join("")}`;
      } else h += `<p class="note">No object yet.</p>`;
      const opened = new Set([...m.el.querySelectorAll("details[open][data-tool]")].map((d) => d.dataset.tool));
      const lo = m.el.querySelector("details.last"); if (lo) m.lastOpen = lo.open;
      m.el.innerHTML = h;
      for (const d of m.el.querySelectorAll("details[data-tool]")) if (opened.has(d.dataset.tool)) d.open = true;
      m.el.querySelector("details.last")?.addEventListener("toggle", (e) => { m.lastOpen = e.target.open; });
      if (app.busy) for (const b of m.el.querySelectorAll("[data-form]")) b.disabled = true;
    },
    toolForm(tool) {
      const props = tool.inputSchema?.properties || {}, x = TOOLS[tool._meta?.["twin/compat"] || tool.name] || {};
      const field = (name, sc) => {
        const t = Array.isArray(sc.type) ? sc.type[0] : sc.type;
        const ph = sc.default !== undefined ? `placeholder="${esc(JSON.stringify(sc.default))}"` : "";
        if (t === "boolean") return `<input type="checkbox" data-f="${name}" data-ty="boolean" ${sc.default !== false ? "checked" : ""}>`;
        if (t === "number" || t === "integer") return `<input type="number" step="any" data-f="${name}" data-ty="number" ${ph}>`;
        if (sc.enum) return `<select data-f="${name}" data-ty="string"><option value=""></option>${sc.enum.map((e) => `<option value="${esc(e)}">${esc(ENUM[e] || e)}</option>`).join("")}</select>`;
        if (t === "string" && /script|keys|question/.test(name)) return `<textarea data-f="${name}" data-ty="string" rows="3" ${ph}></textarea>`;
        if (t === "string") return `<input type="text" data-f="${name}" data-ty="string" ${ph}>`;
        return `<input type="text" data-f="${name}" data-ty="json" ${ph || 'placeholder="JSON"'}>`;
      };
      return `<details class="tool-form" data-tool="${tool.name}"><summary>${esc(x.t || tool.name)} <code>${esc(tool.name)}</code></summary>
        <p class="desc">${esc(tool.description || "")}</p>
        ${Object.entries(props).map(([k, sc]) => `<label class="f"><span title="${esc(sc.description || "")}">${esc(x.p?.[k] || k)}</span>${field(k, sc)}</label>`).join("")}
        <button class="btn primary" data-form="${tool.name}">Call</button></details>`;
    },
    onClick(e) {
      const b = e.target.closest("button[data-form]"); if (!b || app.busy) return;
      const args = {};
      for (const f of b.closest("details").querySelectorAll("[data-f]")) {
        const k = f.dataset.f, ty = f.dataset.ty;
        if (ty === "boolean") { args[k] = f.checked; continue; }
        if (f.value === "") continue;
        if (ty === "number") args[k] = +f.value;
        else if (ty === "json") { try { args[k] = JSON.parse(f.value); } catch { args[k] = f.value; } }
        else args[k] = f.value;
      }
      app.call(app.selected, b.dataset.form, args).catch(() => {});
    },
    /** Films: open a tool's form and fill it with args. */
    point(tool, args = {}) {
      const box = m.el?.querySelector(`details[data-tool="${tool}"]`);
      if (!box) return false;
      box.open = true;
      for (const [k, v] of Object.entries(args)) {
        const f = box.querySelector(`[data-f="${k}"]`);
        if (f) { if (f.type === "checkbox") f.checked = !!v; else f.value = typeof v === "object" ? JSON.stringify(v) : v; }
      }
      return box;
    },
  };
  return m;
};
