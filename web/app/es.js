// The page in Spanish. A twin's texts come from its USD (labels, tool descriptions: written in English, for agents);
// for a person kami shows the Spanish the package itself carries (twin:doc:summary:es, twin:doc:aliases) and its own
// translations of the MCP tools, which are the same in every twin. The MCP server keeps the English.

/** The object's name as its Spanish summary opens: "La Braun ET66 (tipo 4776) es la calculadora…" -> "Braun ET66". */
export function objectTitle(s, fallback) {
  let t = String(s.doc?.["summary:es"] || "").slice(0, 200).replace(/\s*\([^)]*\)/g, "").replace(/\s*«[^»]*»/g, "");
  const m = /^(?:(?:el|la|los|las|un|una)\s+)?(.+?)(?:\s+(?:es|son|fue|era)\s|,\s|\.\s+[A-ZÁÉÍÓÚ]|$)/i.exec(t);
  t = m?.[1]?.trim();
  return t && t.length <= 60 ? t[0].toUpperCase() + t.slice(1) : fallback;
}

/** A control's name for a person: its printed label (M+, 7, ASA), or, when the label is a word (English), the twin's
 *  own first Spanish alias for it ("shutter speed" -> "Velocidad"). */
export function controlName(s, c) {
  const lab = c.label || c.id;
  if (lab.length <= 3 || !/[a-z]{3}/i.test(lab)) return lab;   // M+, 7, CE, ON, ASA: what is printed on the object
  if (!s._aliasOf) {
    s._aliasOf = {};
    try { for (const [w, id] of Object.entries(JSON.parse(s.doc?.aliases || "{}"))) s._aliasOf[id] ??= w; } catch { /* none */ }
  }
  const w = s._aliasOf[c.id];
  return w ? w[0].toUpperCase() + w.slice(1) : lab;
}

/** What a tool call did, for the HUD: "pulsa 7", "Velocidad → 0.5", "Teclear 12+3". */
export function callText(s, name, args = {}) {
  const t = s?.manifest.tools.find((x) => x.name === name), cid = t?._meta?.["twin/control"];
  if (cid) {
    const c = s.ctl[cid], n = c ? controlName(s, c) : cid, verb = t._meta["twin/verb"];
    if (verb === "press") return `pulsa ${n}`;
    if (verb === "toggle") return `${n} ${args.on === undefined ? "cambia" : args.on ? "encendido" : "apagado"}`;
    return `${n} → ${+(+args.value).toFixed(3)}`;
  }
  const es = TOOLS[name];
  return es ? `${es.t}${args.keys ? " " + args.keys : args.seconds ? ` ${args.seconds} s` : ""}` : name;
}

const SETTLE = "Segundos que sigue corriendo después de la última acción";
export const TOOLS = {
  advance: { t: "Dejar correr el tiempo", d: "Deja pasar los segundos indicados sin tocar nada: el reloj avanza, las cosas se calientan, oscilan o se paran. Devuelve los estados que cambian.",
    p: { seconds: ["Segundos", "Segundos simulados"] } },
  run_script: { t: "Ejecutar un guion", d: "Una acción por línea (o separadas por «;»), con un tiempo opcional delante («2» o «+0.5»): press <mando> [s] · hold <mando> <s> · set <mando> <valor> [over <s>] · toggle <mando> · release <mando> · type <teclas> · wait <s>. Un mando se nombra por su id o por su etiqueta.",
    p: { script: ["Guion", "p. ej. press ON; +1 type 12+3="], settle: ["Espera final", SETTLE], duration: ["Duración", "Segundos totales desde el principio (sustituye a la espera final)"] } },
  type_keys: { t: "Teclear", d: "Pulsa las teclas por lo que llevan impreso, una tras otra (0,15 s cada una), p. ej. «7×8=» o «12+3=».",
    p: { keys: ["Teclas", "p. ej. 12+3="], settle: ["Espera final", SETTLE] } },
  get_state: { t: "Ver el estado", d: "Los estados actuales (valor, unidad y significado), la posición de los mandos, lo que se vería en el objeto y los efectos activos.",
    p: { names: ["Solo estos", "ids de estados, en JSON; vacío = todos"], effects: ["Con efectos", "Incluir los efectos activos"] } },
  reset: { t: "Reiniciar", d: "Vuelve a empezar: los mandos a su posición inicial y el tiempo a 0." },
  describe: { t: "Describir", d: "Qué es el objeto, cómo se usa, qué no modela el gemelo y preguntas de ejemplo.",
    p: { lang: ["Idioma", ""] } },
  list_controls: { t: "Lista de mandos", d: "Cada mando: id, tipo, etiqueta, rango, valor inicial y actual, y la herramienta que lo maneja." },
  ask: { t: "Preguntar", d: "Pregunta al gemelo en español o inglés." },
  twin_ports: { t: "Puertos", d: "Las entradas y salidas de los objetos en escena (por dónde se pueden conectar).", p: { object: ["Objeto", ""] } },
  twin_connect: { t: "Conectar", d: "Une una salida de un objeto con una entrada de otro, p. ej. la antena de una consola con la tele.",
    p: { from: ["Desde", "objeto.puerto de salida"], to: ["Hasta", "objeto.puerto de entrada"], peer: ["Otro objeto", ""] } },
  twin_disconnect: { t: "Desconectar", d: "Quita la conexión que llega a una entrada.", p: { to: ["Entrada", "objeto.puerto de entrada"] } },
  twin_links: { t: "Conexiones", d: "Las conexiones activas y lo que recibe cada entrada." },
};
export const ENUM = { en: "inglés", es: "español", both: "los dos" };

/** The physics note (English for the MCP) as the panel says it. */
export function physicsNote(n) {
  if (!n) return "";
  if (n === "physics off") return "desactivada en la dirección (physics=kinematic)";
  if (n === "no bodies") return "el paquete no trae cuerpos físicos";
  if (/^cables are not simulated/.test(n)) return "los cables aún no se simulan";
  if (/^kinematic fallback: /.test(n)) return "no se pudo construir el modelo físico";
  return "el paquete la declara sin física";
}
