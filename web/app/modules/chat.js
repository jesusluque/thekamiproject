// Chat: ask for a flow in words. A language model (behind kami's server: lib/llm.mjs) answers with the same tools an
// agent has over MCP (web/app/flowtools.js), run here on the page's own model, so the Flow tab shows the flow being
// built, and every change is saved into kami's flows/.
import { esc } from "../hud.js";
import { chatTools, runFlowTool } from "../flowtools.js";

const SYSTEM = `You are kami's flow assistant. kami gives USD objects a soul: flexo's twins (USD packages that carry their own logic) run live in a three.js page. You build and edit Archetype flows: node graphs saved as .arch scripts.
Work with the tools only; do not write .arch text by hand. A new flow: flow_new, then flow_add_node for each node, flow_connect to wire output -> input, flow_check at the end. Every change is saved into kami's flows/.
Find node types with flow_node_types and their parameters with flow_describe_node_type before setting parameters you are not sure of.
To make a twin act: a node archetype.aofx.twinfunction with params twin = /Volumes/extern/luc/flexo/package/<id>/<id>.usda (ids from twin_list) and script = one action per line, "<seconds or +seconds> press|hold|set|toggle|release|type|wait ...". Read the twin's controls with twin_controls first. flow_run_twin shows it live in the scene.
To render with Athenea: archetype.aofx.athenea. Place nodes left to right, about 300 apart. Answer briefly, in the user's language, and say what you built and whether the check passed.`;

export default (app) => {
  const m = {
    id: "chat", title: "Chat", dock: "left", msgs: [], busy: false, status: null,
    mount(el) {
      m.el = el;
      el.innerHTML = `<div class="chat"><div class="chat-st dim"></div><ol class="chat-log"></ol>
        <form class="chat-in"><textarea rows="3" placeholder="e.g. make a flow that runs the Braun calculator typing 12+3= and renders it with Athenea"></textarea>
        <div class="row"><button class="btn" type="button" data-clear>New chat</button><button class="btn primary" type="submit">Send</button></div></form></div>`;
      el.querySelector("form").addEventListener("submit", (e) => { e.preventDefault(); m.send(); });
      el.querySelector("textarea").addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); m.send(); } });
      el.querySelector("[data-clear]").addEventListener("click", () => { m.msgs = []; m.render(); });
      fetch("/api/chat").then((r) => r.json()).then((s) => { m.status = s; m.render(); }).catch(() => {});
      m.render();
    },
    render() {
      if (!m.el) return;
      const s = m.status;
      m.el.querySelector(".chat-st").textContent = !s ? "…" : s.ready ? `${s.provider} · ${s.model}. Your messages and the open flow go to this provider.` : s.why;
      m.el.querySelector(".chat-log").innerHTML = m.msgs.filter((x) => x.show).map((x) =>
        `<li class="${x.cls}">${x.cls === "tool" ? `→ ${esc(x.show)}` : esc(x.show).replace(/\n/g, "<br>")}</li>`).join("")
        + (m.busy ? `<li class="tool">…</li>` : "");
      const log = m.el.querySelector(".chat-log"); log.scrollTop = log.scrollHeight;
      for (const b of m.el.querySelectorAll("form button, textarea")) b.disabled = m.busy || !s?.ready;
    },
    /** One request: the model and the tools take turns until the model answers in words (at most 24 tool rounds). */
    async send(text = null) {
      const ta = m.el?.querySelector("textarea");
      text ??= ta?.value.trim();
      if (!text || m.busy) return;
      if (ta) ta.value = "";
      m.msgs.push({ role: "user", content: text, show: text, cls: "me" });
      m.busy = true; m.render();
      try {
        for (let round = 0; round < 24; round++) {
          const history = [{ role: "system", content: SYSTEM + (app.flow?.doc ? `\nOpen flow: ${app.flow.path}` : "") }, ...m.msgs.map(({ role, content, tool_calls, tool_call_id }) => ({ role, content, ...(tool_calls ? { tool_calls } : {}), ...(tool_call_id ? { tool_call_id } : {}) }))];
          const r = await (await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messages: history, tools: chatTools() }) })).json();
          if (r.error) throw new Error(r.error);
          const msg = r.message;
          m.msgs.push({ role: "assistant", content: msg.content || "", tool_calls: msg.tool_calls, show: msg.content || "", cls: "ai" });
          if (!msg.tool_calls?.length) break;
          for (const tc of msg.tool_calls) {
            let args = {}, out, ok = true;
            try {
              args = JSON.parse(tc.function.arguments || "{}");
              if (/^flow_/.test(tc.function.name) && tc.function.name !== "flow_run_twin") app.shell?.setCenter("flow");
              out = await runFlowTool(app, tc.function.name, args);
            }
            catch (e) { ok = false; out = { error: String(e.message || e) }; }
            const brief = args.name || args.plugin || args.kind || args.path || args.node || args.id || "";
            m.msgs.push({ role: "tool", tool_call_id: tc.id, content: JSON.stringify(out).slice(0, 12000), show: `${tc.function.name}${brief ? " " + brief : ""} ${ok ? "✓" : "✗ " + out.error}`, cls: "tool" });
            m.render();
          }
        }
      } catch (e) {
        m.msgs.push({ role: "assistant", content: "", show: `Error: ${e.message || e}`, cls: "err" });
      } finally { m.busy = false; m.render(); }
    },
  };
  app.chat = m;
  return m;
};
