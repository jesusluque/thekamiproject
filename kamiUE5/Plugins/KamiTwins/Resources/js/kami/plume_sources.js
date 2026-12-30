// What burns, smokes and steams, by the names of the fixed shapes the twins show, and what those cannot say.
// No three.js here: the Unreal plugin runs this file too.
export const SHAPE = /^(steam|drop_steam|smoke|flame|plume|vapou?r)/;
export const kindOf = (name) => (/^flame/.test(name) ? "fire" : /^smoke/.test(name) ? "smoke" : "steam");

// What the shapes cannot say: objects that burn or smoke without one, and sizes. W: width of the simulated air (m); r: source radius (m)
export const SOURCES = {
  zippo_classic: { "fire": { W: 0.07, r: 0.0044, flat: 1, power: (S) => S.flame } },
  // the last of the water comes over as steam and spurts; the coffee in the pot goes on steaming
  moka_express6: { steam_spout: { power: (S) => Math.max(S.sputter, S.coffee_ml > 60 && S.water_C > 90 ? 0.55 : 0) } },
  weber_original57: { extra: [
    { name: "coals", kind: "coals", part: /^briquette_/, W: 0.95, r: 0.19, flat: 3, power: (S, C) => (C.lid_lift > 0.4 ? Math.min(1, S.lit * 1.2) : 0) },
    { name: "vent", kind: "smoke", part: /^damper_disc$/, W: 0.7, r: 0.03, power: (S, C) => (C.lid_lift > 0.4 ? 0 : S.lit > 0.02 ? Math.min(1, 0.35 + S.burn_g_s * 5) : 0) },
  ] },
};

/** The smoke and the steam of a twin for an engine that measures the shapes itself (Unreal), from its effects' paths:
 *  [{name, kind, shapes: [prim paths]} | {name, kind, part: pattern of the parts it comes out of}, + r, W, flat, power()]. */
export function airOf(id, effects) {
  const spec = SOURCES[id] || {}, groups = new Map();
  for (const e of effects) {
    const name = e.kind === "visibility" && e.target?.split("/").pop();
    if (!name || !SHAPE.test(name) || kindOf(name) === "fire") continue;
    const key = name.replace(/_\d+[a-z]?$/, "");
    if (!groups.has(key)) groups.set(key, { name, kind: kindOf(name), shapes: [], ...(spec[name] || {}) });
    groups.get(key).shapes.push(e.target);
  }
  return [...groups.values(), ...(spec.extra || []).filter((x) => x.kind === "smoke").map((x) => ({ ...x, part: x.part.source }))];
}
