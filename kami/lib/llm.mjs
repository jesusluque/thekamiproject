// The chat's model, behind kami's server: any OpenAI-compatible chat-completions API with tool calling (DeepSeek by
// default). The key stays here, read from the environment; the page never sees it.
//   KAMI_LLM_KEY or DEEPSEEK_API_KEY   the key
//   KAMI_LLM_BASE                      default https://api.deepseek.com
//   KAMI_LLM_MODEL                     default deepseek-chat
//   KAMI_LLM=mock                      a scripted stand-in (tests): builds the Braun calculator flow, no network
const env = process.env;
export const LLM = {
  key: env.KAMI_LLM_KEY || env.DEEPSEEK_API_KEY || "",
  base: (env.KAMI_LLM_BASE || "https://api.deepseek.com").replace(/\/$/, ""),
  model: env.KAMI_LLM_MODEL || "deepseek-chat",
};
LLM.provider = env.KAMI_LLM === "mock" ? "mock" : LLM.key ? new URL(LLM.base).hostname : null;

export function status() {
  return LLM.provider ? { ready: true, provider: LLM.provider, model: LLM.provider === "mock" ? "scripted" : LLM.model }
    : { ready: false, why: "No model configured. Set DEEPSEEK_API_KEY (or KAMI_LLM_KEY, with KAMI_LLM_BASE and KAMI_LLM_MODEL for another OpenAI-compatible provider) where kami's server runs, and restart it." };
}

/** One turn: {messages, tools} -> the assistant's message ({content, tool_calls?}). */
export async function complete({ messages, tools }) {
  if (LLM.provider === "mock") return mock(messages);
  if (!LLM.provider) throw new Error(status().why);
  const r = await fetch(`${LLM.base}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${LLM.key}` },
    body: JSON.stringify({ model: LLM.model, messages, tools, tool_choice: "auto", temperature: 0.2 }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${LLM.provider}: ${j.error?.message || r.status}`);
  return j.choices?.[0]?.message || { content: "(no answer)" };
}

// ---------------------------------------------------------------- the scripted stand-in
const PKG = "/Volumes/extern/luc/flexo/package/braun_et66/braun_et66.usda";
const STEPS = [
  ["flow_new", { name: "braun-12plus3" }],
  ["twin_controls", { id: "braun_et66" }],
  ["flow_add_node", { plugin: "archetype.aofx.twinfunction", name: "Calculator", x: -300, y: 0, params: { twin: PKG, script: "0.5 press ON\n+0.3 type 12+3=" } }],
  ["flow_add_node", { plugin: "archetype.aofx.athenea", name: "Render", x: 0, y: 0, params: { splats: "/Volumes/extern/luc/flexo/sim/twin/calculator/twin_final_yup.usda" } }],
  ["flow_add_node", { kind: "viewer", name: "Viewer1", x: 300, y: 0 }],
  ["flow_connect", { from: "n2", to: "n3", input: 0 }],
  ["flow_check", {}],
];
function mock(messages) {
  const done = messages.filter((m) => m.role === "assistant" && m.tool_calls).length;
  if (done < STEPS.length) {
    const [name, args] = STEPS[done];
    return { role: "assistant", content: "", tool_calls: [{ id: `mock${done}`, type: "function", function: { name, arguments: JSON.stringify(args) } }] };
  }
  return { role: "assistant", content: "Done: kami:braun-12plus3.arch runs the Braun ET66 typing 12+3= (Twin Function) and renders with Athenea into a viewer. The flow engine's check passed." };
}
