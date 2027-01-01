// Paths and ports, overridable from the environment.
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
/** The folder that holds the objects, as package/<id>/<id>.usda (README.md, "Use"). */
export const FLEXO = process.env.KAMI_FLEXO || path.join(ROOT, "data");
export const PORT = +(process.env.KAMI_PORT || 8791);
export const CHROME = process.env.KAMI_CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
export const TELEGRAM = process.env.KAMI_TG || path.join(process.env.HOME || "", "bin", "tg");
export const OUT = path.join(ROOT, "out");
/** Packages kami does not offer: too large to read in a browser (aeron_b), or not part of the project (the others). */
export const SKIP = new Set((process.env.KAMI_SKIP || "aeron_b,cash_register_kami,cash_register_real,neon_clock_kami,tricorder_real").split(",").filter(Boolean));
/** the flow engine (flows): its checkout, read; its CLI, to list node types, describe them and check scripts. */
export const ARCHETYPE = process.env.KAMI_ARCHETYPE || path.join(ROOT, "flow-engine");
export const ARCHETYPE_CLI = process.env.KAMI_ARCHETYPE_CLI || path.join(ARCHETYPE, "build", "macos-arm64-debug", "bin", "archetype-cli");
/** kami's own flows (writable). */
export const FLOWS = path.join(ROOT, "flows");
