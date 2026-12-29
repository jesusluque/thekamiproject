// Builds the add-on: the engine (kami web's core, three.js and MuJoCo in one file) and the ZIPs Blender installs.
//   node build.mjs                    dist/kami_blender/ and dist/kami_blender-<version>.zip (needs Node on the computer that runs it)
//   node build.mjs --node <folder>    also one ZIP per system with Node inside, from <folder>/<platform>/node[.exe] + LICENSE
// Needs esbuild, three and @mujoco/mujoco: `npm install` here, or KAMI_NODE_MODULES=<a node_modules with them>.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url)), KAMI = path.join(HERE, "..", "kami", "web"), RT = path.join(HERE, "..", "kamiUE5", "Plugins", "KamiTwins", "Resources", "js", "flexo");
const MODS = [process.env.KAMI_NODE_MODULES, path.join(HERE, "node_modules")].filter(Boolean);
const mod = (n) => { const m = MODS.map((d) => path.join(d, n)).find((f) => fs.existsSync(f)); if (!m) throw new Error(`${n} not found: npm install`); return m; };
const { build } = createRequire(import.meta.url)(mod("esbuild"));
const three = mod("three"), mujoco = mod("@mujoco/mujoco"), flexo = process.env.KAMI_FLEXO_TOOLS || RT;
const D = path.join(HERE, "dist"), OUT = path.join(D, "kami_blender");
fs.rmSync(OUT, { recursive: true, force: true });
fs.cpSync(path.join(HERE, "kami_blender"), OUT, { recursive: true, filter: (f) => !f.includes("__pycache__") });
const E = path.join(OUT, "engine");
await build({ entryPoints: [path.join(HERE, "engine", "engine.mjs")], outfile: path.join(E, "engine.mjs"), bundle: true, platform: "node", format: "esm", target: "node20", minify: true, legalComments: "eof",
  banner: { js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' },
  plugins: [{ name: "kami", setup(b) {
    b.onResolve({ filter: /^\/flexo\// }, (a) => ({ path: path.join(flexo, a.path.slice(7)) }));
    // flexo's modules are also command-line tools when they are the file being run: inside this bundle they never are
    b.onLoad({ filter: /twin_\w+\.mjs$/ }, (a) => ({ contents: fs.readFileSync(a.path, "utf8").replaceAll("import.meta.url", '"file:///flexo/module.mjs"') }));
    b.onResolve({ filter: /^three\/addons\// }, (a) => ({ path: path.join(three, "examples", "jsm", a.path.slice(13)) }));
    b.onResolve({ filter: /^three$/ }, () => ({ path: path.join(three, "build", "three.module.js") }));
    b.onResolve({ filter: /^\/vendor\/mujoco\/mujoco\.js$/ }, () => ({ path: "mujoco", namespace: "mj" }));
    b.onLoad({ filter: /.*/, namespace: "mj" }, () => ({ resolveDir: HERE, contents: `import load from ${JSON.stringify(path.join(mujoco, "mujoco.js"))}; import { wasm } from ${JSON.stringify(path.join(HERE, "engine", "dom.mjs"))}; export default () => load({ wasmBinary: wasm() });` }));
  } }] });
fs.copyFileSync(path.join(mujoco, "mujoco.wasm"), path.join(E, "mujoco.wasm"));
fs.cpSync(path.join(KAMI, "flows"), path.join(E, "flows"), { recursive: true });
fs.copyFileSync(path.join(HERE, "..", "LICENSE"), path.join(OUT, "LICENSE"));
fs.cpSync(path.join(HERE, "licenses"), path.join(OUT, "licenses"), { recursive: true });

const manifest = fs.readFileSync(path.join(OUT, "blender_manifest.toml"), "utf8"), version = /^version = "(.+)"/m.exec(manifest)[1];
const zip = (name) => { const z = path.join(D, name); fs.rmSync(z, { force: true }); execFileSync("zip", ["-q", "-r", "-X", z, "."], { cwd: OUT }); console.log(name, (fs.statSync(z).size / 1e6).toFixed(1), "MB"); };
zip(`kami_blender-${version}.zip`);
const i = process.argv.indexOf("--node");
if (i > 0) for (const p of fs.readdirSync(process.argv[i + 1]).sort()) {
  const src = path.join(process.argv[i + 1], p);
  if (!fs.statSync(src).isDirectory()) continue;
  fs.rmSync(path.join(OUT, "node"), { recursive: true, force: true });
  fs.cpSync(src, path.join(OUT, "node"), { recursive: true });
  fs.writeFileSync(path.join(OUT, "blender_manifest.toml"), manifest.replace(/^(blender_version_min = .*)$/m, `$1\nplatforms = ["${p}"]`));
  zip(`kami_blender-${version}-${p}.zip`);
}
fs.rmSync(path.join(OUT, "node"), { recursive: true, force: true });
fs.writeFileSync(path.join(OUT, "blender_manifest.toml"), manifest);
