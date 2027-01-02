# kami

kami gives 3D objects a soul: flexo's executable USD twins come alive in three.js, each one running its own logic in
real time and serving as an MCP server.

kami reads a twin's package (`flexo/package/<id>/<id>.usda`) directly with three.js. There is no export and no
conversion. It runs the JavaScript the twin carries (`/<obj>/Function` `twin:script:js`, through flexo's
`tools/twin_runtime.mjs`) and applies its effects to the scene. It exposes the twin's tools exactly as its USD manifest
declares them (`twin:mcp:manifest`, fab/SCHEMA.md «MCP per object»). Several twins share one world and one clock, and
can be linked port to port (fab/SCHEMA.md «Ports and connections»). Their bodies move under real physics: the same
MuJoCo model flexo builds from the package's UsdPhysics data (fab/SCHEMA.md «Physics layer»), running in the browser
(MuJoCo's official WASM build), in real time.

## Use

```sh
npm install
npm start                       # http://127.0.0.1:8791/
```

The objects are not in git. Download the ones you want from
[kami-objects](https://huggingface.co/datasets/jesusluque/kami-objects) (one ZIP each, `objects/<id>.zip`) and unpack them into
`data/package/`, so that `data/package/braun_et66/braun_et66.usda` exists. `KAMI_FLEXO=<folder>` reads them from another folder
that holds `package/`. Needs Node.js 20 or later.

- `/`: the app, a viewer of processes. The scene sits in the middle, framed by modules (panels) in three docks:
  - left: **Objects** (the gallery), **Inspector** (click a part to see its prim, body, joints and effects), **Look**;
  - right: **Controls** (the selected object as a keypad, switches and sliders), **Connections**, **MCP tools** (a form per tool, and the last call);
  - bottom: **Timeline** (pause, speed, drag to look at any past frame, every action marked), **Plots** (pinned states over time), **Log** (every action and every change of an object's own sentence, in words; click a line to go to that moment).

  Every widget makes a real tool call. Each module can be folded, hidden (the Panels menu brings it back), moved to another dock, and the docks resized. The layout is kept in the browser. `?modules=controls,timeline` shows only those, and `?layout=reset` forgets the saved layout.
- The page opens with the object, its controls and the light. The panels with inner names, data and tools (Inspector, Connections, MCP tools, Timeline, Plots, Log, Chat) are off until asked for: **Panels > Technical details**. Touching a part shows its controls in a bar at the foot of the scene.
- **Flow** (the tab next to Scene; `?center=flow` opens on it): the flow engine's node graphs, the `.arch` scripts
  (the flow engine's `docs/script-format.md`: a Mermaid flowchart whose `%%@` lines carry the payload).
  - The tab starts with a card per flow. An open flow shows the scene above and its graph below, played together: the object that acts is marked and the links that carry something move. Its address is the flow's own link (`?flow=twin-espresso-lever`). **Edit** brings the editor and the panels.
  - Open one of the flow engine's examples (read from `KAMI_ARCHETYPE`, a checkout of it; without one, the examples shipped here) or one of kami's own flows (`flows/`).
  - Move nodes, wire them (drag from an output dot to an input dot), remove wires and nodes (Delete), add nodes (every type the flow engine's CLI lists, plus viewer, dot, backdrop), edit parameters (their labels, hints and defaults come from `archetype-cli describe`), go into groups.
  - **Check** runs `archetype-cli script --check`. **Save** writes into `flows/`; a flow from the flow engine is saved there as a copy. **Save to the flow engine…** writes it back into the flow engine's checkout, after a yes.
  - Edits are line by line: an unedited file is written back byte for byte, and an edit changes only its own lines (all 87 of the flow engine's examples round-trip).
  - A **Twin Function** node (any node whose `twin` is a flexo package) gets **▶ Run the twin in the scene**, which opens the object and runs the node's script live.
  - **▶ Run flow** plays the whole flow in the scene: every Twin Function node's object, in its finish, linked as the scripts' `# port` lines say, every action at its own time on one clock (`flowPlan` in `web/core/flowscene.js`; `flowScene` there writes scene files, whose lines go one after another, for `bin/kami-arch-scene.mjs`).
  - Without a flow engine checkout (the public site), the tab offers the 35 examples shipped with kami web (`web/flows/`: twelve from the flow engine's `examples/`, four of them changed, and kami's own; listed in `web/flows/index.json` with what each must end as). They open read-only: Check, Save and New are hidden, Run flow and Run the twin work.
  - **Focus** (top bar) hides the docks so the centre takes the page.
  - Object nodes are worked in full. A **Twin Function** node shows its object (picked from flexo's packages) and its script, checked as you type against the object's controls, which can be clicked to add lines. "Run live in the scene" plays it in kami; "Compare with the flow engine's last run" replays the actions the flow engine recorded (state.json) and compares every state at the end, warning when that result is from an older version of the object. A **Rig Physics** node shows the object its rig belongs to, its scenarios as toggles, the flow engine's last metrics, and opens the object live with physics. Other settings are folded under "More settings". Node types this flow engine build does not load are drawn in violet and kept as they are.
  - The Flow tab follows its file on disk: when an agent changes it (kami-mcp's `flow_*` tools), the graph updates unless you have unsaved edits.
- **Chat** (a module, left dock): ask for a flow in words.
  - A language model behind kami's server (`lib/llm.mjs`), any OpenAI-compatible API with tool calling, DeepSeek by default, uses the same tools as an agent over MCP. They run on the page's own model, so the Flow tab shows the flow being built, and every change is saved into `flows/`.
  - Configure it where the server runs: `DEEPSEEK_API_KEY` (or `KAMI_LLM_KEY`, with `KAMI_LLM_BASE` and `KAMI_LLM_MODEL` for another provider). The key never reaches the page. Without one, the module says so.
  - `KAMI_LLM=mock` is a scripted stand-in for tests.
  - Your messages and the open flow go to the provider.
- `/?ids=zx_spectrum,jvc_c1455`: opens objects directly.
- **Live** (default in the app; `live=0` turns it off): the world runs on the wall clock. A button is down while you hold
  it, a slider acts as you drag it, and what happens next (a pendulum swinging, a key springing back) plays out
  live. With live off, each widget is an MCP tool call whose frames are replayed. The HUD shows `live`, or the rate
  (`×0.8`) when the machine cannot keep up.
- **Physics** (`physics=auto|dynamic|kinematic`): `auto` builds the MuJoCo model wherever the package's rig allows, and
  falls back to kinematic with the reason (panel, `describe`, every result's `physics`). The function stays the logic:
  each substep its joint targets drive position servos with a hand's or a finger's force, MuJoCo steps, and
  `phys.<joint>.q/.qd/.f` and `phys.<body>.contact_N` return through the port channel when the script reads them.
  Compiled models are cached in the browser (IndexedDB), keyed by the package version, so reopening takes milliseconds.
  Cables are not simulated yet.
- **Layers** (docs/SPEC.md §3): a package's root `subLayers`, USDA or USDC (three's `USDCParser`), each with its own
  subLayers, are composed strongest first before the scene and the twin are read (`over` prims included). A body with a
  rest transform (a layered package models each body in its own frame) moves from it: pose = joints · rest.
- **Cables and drawn lines**: a `cable` or `polyline` effect's mesh follows the array the twin keeps in its state
  (`twin:cable:key`, `twin:polyline:key`), through flexo's `cableMesh` / `polylineMesh`, live and in replays.
- **Compatibility layer** (`twin:compat`, compat_api 1, fab/SCHEMA.md «Compatibility layer»): for a twin that declares
  it, the standard predicates (`toggled_on`, `open`, `openness`, `temperature_c`, `filled`, `fill_liquid`…, OmniGibson /
  AI2-THOR names) are evaluated with flexo's `tools/twin_compat.mjs` and shown in the panel (`State: …`), in
  `get_state.compat` and in `describe.compat`. The generic actions `toggle_on`, `toggle_off`, `open`, `close`, `fill`,
  `empty` run the twin's declared steps on its real controls, and return `compat {before, after}`. Twins without the
  layer refuse them with a clear error.
- View (panel, or URL): `hdri=interior|studio|room`, `bg=1` (HDRI background, `blur`, `bgi`), `ao=1` (ambient
  occlusion, `aoi`, `aor`), `env` (light intensity). The default HDRI is the one flexo's renders use (Poly Haven
  hotel_room, CC0).
- The old addresses `/world.html?ids=…` and `/twin.html?id=…` redirect to `/`.

### MCP server

```sh
claude mcp add kami -- node <this folder>/bin/kami-mcp.mjs
```

The MCP server drives the same app headless. It offers `list_objects`, `select_object`, `operate`, `advance`,
`run_script`, `type_keys`, `get_state`, `ask` (flexo's `twin_ask.py`), `reset`, `describe` and `list_controls`, the
port tools `twin_ports`, `twin_connect`, `twin_disconnect` and `twin_links`, and `twin_view` (a picture) and
`twin_video` (a film, optionally sent to Telegram). For flows it offers `flow_list`, `flow_open`, `flow_new`, `flow_show`,
`flow_node_types`, `flow_describe_node_type`, `flow_add_node`, `flow_connect`, `flow_disconnect`, `flow_set_param`,
`flow_move`, `flow_rename`, `flow_delete`, `flow_check`, `flow_save`, `flow_text`, `flow_run_twin`, `flow_check_script`, `flow_compare_twin`, `twin_list` and
`twin_controls` (one list, `web/app/flowtools.js`, shared with the chat). Every change is saved into `flows/` at once;
nothing is ever written into the flow engine from MCP. Each object's documentation and manifest are MCP resources
(`twin://<id>/…`).

### Scenes

A scene is the format kami and the flow engine exchange: `{objects: [{package, position, yaw}], links: ["a.port -> b.port"],
script: ["<id>.<tool> {json}", "<id>: <script line>", "wait <seconds>"], settle?}`. `settle` is the seconds every action
runs on after its own end before the next line: kami's default is 0; the flow engine's run_script defaults to 1, so a scene
meant for both should say `"settle": 0`.

```sh
node bin/kami-scene.mjs flows/scenes/zx_on_jvc.json [more.json…]     # writes <name>.kami.json beside each
node bin/kami-scene.mjs flows/scenes/zx_on_jvc.json --film out/zx.mp4  # one scene, filmed with the app
node bin/kami-arch-scene.mjs flows/scenes <archetype>/examples/twin-util-*.arch   # twinfunction chains as scenes
```

`flows/scenes/twin_util_*.json` are the flow engine's ten utility-twin examples (supplies, batteries, adapters, RF switch,
PAL→NTSC, the telephone exchange) converted this way: objects in a row by their size, links from the nodes'
`# port` lines, the nodes' timed scripts on one clock.

The result has every step (frames, time, readout), the links, each object's final states and readout, and the page's
console errors. `flows/scenes/` holds kami's own; `flows/kami-night-twins.arch` is the same objects as Twin Function
nodes for the flow engine (`archetype-cli batch`), whose results the Flow tab compares with kami.

### Films

```sh
node bin/kami-film.mjs braun_et66 [--tg "caption"] [--hdri studio] [--bg] [--ao]
```

This plays the object's own demo (`spec.json` scenario) as the tool calls a person would make in the panel, and
films the app with the panel visible to `out/<id>_ui.mp4`.

## Layout

| path | what |
|---|---|
| `server.mjs` | serves the app, plus flexo's packages and runtime read-only (`/pkg`, `/flexo`), and three (`/vendor/three`) |
| `lib/` | configuration (`KAMI_FLEXO`, `KAMI_PORT`, `KAMI_CHROME`, `KAMI_TG`, `KAMI_SKIP`, `KAMI_ARCHETYPE`, `KAMI_ARCHETYPE_CLI`) and headless-Chrome / mp4 helpers |
| `bin/kami-mcp.mjs` | the MCP server (stdio) |
| `bin/kami-film.mjs` | films of the app playing an object's demo |
| `bin/kami-scene.mjs` | runs (and films) a scene shared with the flow engine |
| `bin/kami-arch-scene.mjs` | a flow of twinfunction nodes as a kami scene |
| `bin/kami-flows-run.mjs` | plays every flow of `web/flows/` with the page's own player and checks what `index.json` expects of it (28/28, 29 Dec) |
| `bin/kami-examples.mjs` | every twin's own `twin:examples` run in kami web, as kami engine's `twin_doc` runs them; each twin is closed after its examples (1865/1865, 289 twins, 8 Dec) |
| `bin/kami-flows-check.mjs` | every flow kami lists (the flow engine's examples, kami's `flows/`) opened in the Flow tab: parsed, re-written byte-identical, passed by `archetype-cli script --check`, and every twin it names opened (101/101, 34 twins) |
| `web/core/usda.js` | USDA / USDC layers, composed, to twin block; works around three's parser (`'''` and brackets inside strings) and reads the big mesh arrays itself, about twice as fast |
| `web/core/twin.js` | the twin in three.js: scene, effects, forward kinematics |
| `web/core/script.js` | twin_runtime's input-script grammar |
| `web/core/expr.js` | the port-expression evaluator |
| `web/core/session.js` | one object's MCP session: its manifest, tools and docs |
| `web/core/world.js` | the shared clock, links and port views |
| `web/core/physics.js` | the physics layer: flexo's `twin_physics.py` model built as MJCF for MuJoCo WASM, servos, contacts, cache |
| `web/core/encodings.js` | pictures over ports without three.js: encodings (text for MCP views) and layer sets (2D canvas) |
| `web/core/screens.js` | a receiver's screen texture (three.js) |
| `web/core/readout.js` | the twin's readout sentences (`twin:doc:readout`) |
| `web/app/main.js` | the app: loading, calls, the live clock, the history (scrub / now), the log, and `window.kami` (automation API) |
| `web/app/shell.js` | the frame: top bar, centre, docks of modules, layout kept in the browser |
| `web/core/arch.js` | the flow engine's `.arch` format, read and edited line by line (no DOM, no three.js) |
| `flows/` | kami's own flows |
| `web/app/flowtools.js` | the flow tools for agents (kami-mcp's `flow_*`, the chat) and their runner |
| `lib/llm.mjs` | the chat's model: an OpenAI-compatible API behind the server (DeepSeek by default), and a scripted stand-in |
| `web/app/fluid.js`, `fluid_shaders.js` | fire, smoke and steam simulated on the graphics card (WebGPU), started by the twins' own effects |
| `web/core/emulator.js`, `gboy/` | the Game Boy's processor (gboy.ts, MIT), which runs the linked cartridge's ROM |
| `web/core/pictures.js` | the pictures computers and consoles send to a television |
| `web/app/modules/` | one file per module (objects, inspector, look, controls, connections, mcp, timeline, plots, log, and flow, which takes the centre); each is `create(app) -> {id, title, dock, mount, update}` and hears the app's events (world, select, busy, call, tick, frame, view, log) |
| `web/app/stage.js`, `hud.js`, `names.js` | the three.js stage (render, HDRI, AO, camera), the overlay on it, the plain names |
| `out/` | films (not versioned) |

flexo's folder is only ever read.
