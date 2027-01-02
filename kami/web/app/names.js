// What the page calls things, for a person: object names, control names, what a tool call did, and plain titles for
// the MCP tools (the same in every twin). The MCP server itself keeps the twin's own texts.

/** The object's name as its summary opens: "The Braun ET66 (type 4776) is the pocket calculator…" -> "Braun ET66". */
export function objectTitle(s, fallback) {
  let t = String(s.doc?.["summary:en"] || "").slice(0, 200).replace(/^Utility twin:\s*/i, "").replace(/\s*\([^)]*\)/g, "").replace(/\s*[«“"][^»”"]*[»”"]/g, "");
  const m = /^(?:(?:the|a|an)\s+)?(.+?)(?:\s+(?:is|are|was|were)\s|,\s|\.\s+[A-Z]|$)/i.exec(t);
  t = m?.[1]?.trim();
  return t && t.length <= 60 && !/^generic$/i.test(t) ? t[0].toUpperCase() + t.slice(1) : fallback;
}

/** A control's name: its printed label (M+, 7, shutter speed), else its id. */
export const controlName = (s, c) => c.label || c.id;

/** What a tool call did, for the HUD: "press 7", "shutter speed → 0.5", "Type keys 12+3". */
export function callText(s, name, args = {}) {
  const t = s?.manifest.tools.find((x) => x.name === name), cid = t?._meta?.["twin/control"];
  if (cid) {
    const c = s.ctl[cid], n = c ? controlName(s, c) : cid, verb = t._meta["twin/verb"];
    if (verb === "press") return `press ${n}`;
    if (verb === "toggle") return `${n} ${args.on === undefined ? "toggled" : args.on ? "on" : "off"}`;
    return `${n} → ${+(+args.value).toFixed(3)}`;
  }
  const x = TOOLS[t?._meta?.["twin/compat"] || name];
  return x ? `${x.t}${args.keys ? " " + args.keys : args.seconds ? ` ${args.seconds} s` : ""}` : name;
}

/** A line of a flow's script, for a person: "set crank 0.17 over 10" -> "crank → 0.17", "press k3" -> "press 3". */
export function actionText(s, line) {
  const [verb, id = "", ...rest] = String(line).trim().split(/\s+/), v = verb.toLowerCase(), c = s?.ctl?.[id];
  const n = (c ? controlName(s, c) : id).replace(/_/g, " ");
  if (v === "set" && c?.kind === "toggle") return `${n} ${+rest[0] > 0.5 ? "on" : "off"}`;
  if (v === "set") return `${n} → ${Number.isFinite(+rest[0]) ? +(+rest[0]).toFixed(3) : rest[0] ?? ""}`;
  return `${v} ${v === "type" ? [id, ...rest].join(" ") : n}`;
}

/** Plain titles and field names for the MCP tools; their descriptions come from the twin's manifest. */
export const TOOLS = {
  advance: { t: "Let time run", p: { seconds: "Seconds" } },
  run_script: { t: "Run a script", p: { script: "Script", settle: "Settle time", duration: "Duration" } },
  type_keys: { t: "Type keys", p: { keys: "Keys", settle: "Settle time" } },
  get_state: { t: "Get the state", p: { names: "Only these", effects: "With effects" } },
  reset: { t: "Reset" },
  describe: { t: "Describe", p: { lang: "Language" } },
  list_controls: { t: "List the controls" },
  list_variants: { t: "List the finishes" },
  remove_object: { t: "Remove an object", p: { id: "Object" } },
  set_variant: { t: "Show a finish", p: { name: "Finish" } },
  ask: { t: "Ask" },
  toggle_on: { t: "Switch on" }, toggle_off: { t: "Switch off" }, open: { t: "Open", p: { openness: "Openness" } },
  close: { t: "Close" }, fill: { t: "Fill", p: { liquid: "Liquid" } }, empty: { t: "Empty" },
  twin_ports: { t: "Ports", p: { object: "Object" } },
  twin_connect: { t: "Connect", p: { from: "From", to: "To", peer: "Peer" } },
  twin_disconnect: { t: "Disconnect", p: { to: "Input" } },
  twin_links: { t: "Links" },
};
export const ENUM = { en: "English", es: "Spanish", both: "both" };

/** The physics note, said plainly. */
export function physicsNote(n) {
  if (!n) return "";
  if (n === "physics off") return "turned off in the address (physics=kinematic)";
  if (n === "no bodies") return "the package has no physical bodies";
  if (/^cables are not simulated/.test(n)) return "cables are not simulated yet";
  if (/^kinematic fallback: /.test(n)) return "the physics model could not be built";
  return "the package declares no physics";
}
