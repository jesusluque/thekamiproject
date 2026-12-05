// Paths and ports, overridable from the environment.
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const FLEXO = process.env.KAMI_FLEXO || "/Volumes/extern/luc/flexo";
export const PORT = +(process.env.KAMI_PORT || 8791);
export const CHROME = process.env.KAMI_CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
export const TELEGRAM = process.env.KAMI_TG || path.join(process.env.HOME || "", "bin", "tg");
export const OUT = path.join(ROOT, "out");
/** Packages kami does not offer (too large to read in a browser). */
export const SKIP = new Set((process.env.KAMI_SKIP || "aeron_b").split(",").filter(Boolean));
