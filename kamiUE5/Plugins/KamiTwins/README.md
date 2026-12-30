# kami twins for Unreal Engine

kami for Unreal brings flexo's executable USD twins into an Unreal level. A twin is one `package/<id>/<id>.usda`. The
plugin runs the twin's own logic (`twin:script:js`) through flexo's runtime, which is the same code kami web runs.
All twins in a world share one clock. Each twin's effects (emission, colour, visibility, fills, moving bodies) show on
its actor, and the plugin serves the twin's MCP tools over HTTP, so an agent can work the objects inside the level.

The JavaScript runs unchanged in QuickJS. This includes flexo's `twin_runtime.mjs` and `twin_compat.mjs` and kami's
`script`, `world` and `ports` modules. Given the same inputs, an object in Unreal therefore reaches the same states as
in kami web: the examples and the kami scenes were checked against kami's own results (see Results).

## Requirements

- Unreal Engine 5.8 or 5.9 on Windows (Win64). The code also targets 5.3 but has not been built there yet.
- The engine's **USD Core** and **Procedural Mesh Component** plugins, which this plugin enables.
- flexo twin packages (`<id>/<id>.usda`, with their `textures/`).

## Install

Download `KamiTwins-0.3.0-UE5.8-Win64.zip` or `KamiTwins-0.3.0-UE5.9-Win64.zip` from the repository's **Releases** (already built;
to build it yourself, take this folder), and copy `KamiTwins` into your project's `Plugins/` folder (or into the engine's `Plugins/Marketplace`), then open the
project. Choose the folder that holds the packages in the panel's **Library**, in **Project Settings > Plugins > kami twins > Packages Dir**, or with
the `KAMI_PACKAGES` environment variable.

## In the editor

![The Kami panel](../../../docs/img/unreal_objects.jpg)

**Step by step: the [Unreal tutorial](../../../docs/UNREAL.md).**

The **Kami** button of the toolbar (or **Tools > Kami > Kami panel**) opens the panel beside the Details:

- **Objects**: the kamis of the level. For the one chosen: what it shows, in words; every key, switch and knob; its
  finishes; its own examples; its sockets, each with what fits it; its states with their units. The clock: pause, speed,
  steps, reset. *Frame*, *Animate* (a new Level Sequence with its Kami Twin track) and *Remove*.
- **Library**: every object of the packages folder, with its picture and a search. A double click adds it to the level.
- **Flows**: the example flows, and any `.arch` of yours, played live.
- *Click works parts*: a click on a key or a switch in the viewport works it.

Besides the panel:

- **Tools > Kami > Add kami twin...** asks for a `<id>.usda` and places the twin in front of the camera.
- A **Kami Twin Actor** can also be dragged in directly: set its *Package*, and the twin opens.
- **Tools > Kami > Kami console** runs kami scene lines on the twins of the world (the editor world, or PIE while it
  plays):
  - `ph5: switch on, +2 wait` runs a kami script (`run_script`);
  - `ph5.get_state {}` calls one of the twin's tools with JSON arguments;
  - `wait 3` advances the clock 3 s.
- *live clock* (on by default) makes the twins' clock follow the wall clock, like kami web's live mode.

## MCP

While the editor or a game runs, the plugin serves MCP (streamable HTTP, JSON responses) at
`http://127.0.0.1:8792/mcp`. It listens on the loopback interface only. Change the port in the settings or with
`KAMI_MCP_PORT`. A client entry:

```json
{ "mcpServers": { "kami-unreal": { "type": "http", "url": "http://127.0.0.1:8792/mcp" } } }
```

The tools are kami's MCP tools, all acting on the Unreal world:

- objects: `list_objects`, `select_object`, `remove_object`;
- operating: `operate`, `run_script`, `type_keys`, `advance`, `reset`;
- reading: `get_state`, `describe`, `list_controls`;
- variants: `list_variants`, `set_variant`;
- ports: `twin_ports`, `twin_connect`, `twin_disconnect`, `twin_links`;
- `tool`, which calls one of the twin's own tools by name.

On top of these:

- `load_scene` places a kami scene (its objects, positions, links and script);
- `list_flows` and `load_flow` play an Archetype flow (`.arch`) as kami web's Flow tab does: its Twin Function nodes
  become objects in a row, or one on another where a flow played from the panel says `# stand on`, linked by their `# port` lines, every script on one clock (kami web's `flowscene.js`). The
  plugin ships kami web's 35 example flows;
- `editor_panel` works the Kami panel (only in the editor): add an object, choose one, play a flow live;
- `live` switches the clock between live and stepped;
- `twin_view` returns a PNG of the twins as they are now. It needs a renderer, so it does not work under `-nullrhi`.
  `object` frames one twin, `focus` frames only the meshes under some of its USD prims (a comma list; the rest still
  shows), `elevation` sets the camera height in degrees (negative looks up), and `unlit` drops the lighting. For example,
  `{"object":"ph5","focus":"top_shade,main_shade,lower_shade,bottom_cone","elevation":-20}` shows the PH 5 lit
  or dark (`docs/ph5_onoff_ue58.png`).

Each twin's documents, examples and manifest are served as resources (`twin://<id>/doc/...`).

## Commandlets (CI, no window)

```
UnrealEditor-Cmd <project> -run=KamiExamples -packages=<dir> [-ids=a,b] [-out=report.json]
UnrealEditor-Cmd <project> -run=KamiScene    -packages=<dir> -scenes=<dir> [-out=report.json]
UnrealEditor-Cmd <project> -run=KamiFlow      -packages=<dir> -flows=<dir or .arch> -out=<dir>
UnrealEditor-Cmd <project> -run=KamiMaterials
```

- **KamiExamples** runs each twin's `twin:examples`, as kami's `check_examples` does.
- **KamiScene** plays kami scenes (`<name>.json`) and compares every state with kami web's own record (`<name>.kami.json`).
- **KamiFlow** writes Archetype flows as kami scenes, as kami web's `bin/kami-arch-scene.mjs` does.
- **KamiMaterials** makes the plugin's surfaces (`Content/M_KamiTwin*.uasset`) with the running engine; one that
  is there already is kept (delete it to make it again).

## What differs from kami web

- **Physics is kinematic.** Bodies follow their joints and the twin's logic, but there is no MuJoCo, and soft parts
  (an umbrella's canopy, a chain) stay at rest; a twin's state
  says so in `physicsNote`.
- **Smoke and steam are puffs, not a fluid.** They come from the same places, as strongly, as in kami web
  (`core/plume_sources.js`), and are a function of the twin's clock: a sequence shows the same smoke at the same frame.
  They do not go round obstacles. Flames keep the package's fixed shapes. *Moving Smoke* on the actor turns them off.
- **Sound is not played.** The sound tools answer, but nothing is heard.
- **Lighting.** If the level has no light of its own, a key and fill light are added (transient, never saved).
  Emission strength is scaled by the actor's *Emissive Scale*. The twins' own lamps are Unreal lights in lumens, scaled
  by *Light Scale*.

## Results

Version 0.3.0, 30 December 2026, UE 5.8 on Windows: the C64 on its 1702 monitor and a PlayStation on a Trinitron show their
picture, 2048 runs on the Game Boy, the pan stands on its hob and smokes under the detector, the kettle and the barbecue
steam and smoke; a sequence taken to a frame, back and there again gives the same picture, pixel by pixel. 27/27 examples of
four objects pass in UE 5.8 and 5.9. The 35 example flows convert in both; played as scenes in UE 5.9 (36 scenes, 6738 states, kami web
without physics), every state is kami web's but those of the Game Boy's sound, which kami web's emulator does not make.
The older checks below were not repeated.

Version 0.2.0, 29 December 2026, with the released ZIPs in an empty project of UE 5.8 and of UE 5.9: the panel adds an
object, works it, tells which control a part works, plays a flow live and shows a Sequencer track; 31/31 examples of four
objects pass. The full checks below are version 0.1.0's and were not repeated.

Version 0.1.0, checked on 16 December 2026 against kami web's own results (Win64):

| check | UE 5.8 | UE 5.9 |
|---|---|---|
| builds (editor) and packages (BuildPlugin: editor and game) | yes | yes |
| examples of 41 objects (the scene objects and four test objects) | 264/264 | 264/264 |
| examples of the whole catalogue (318 objects) | — | 2070/2070 |
| kami scenes, every state against kami web | 22/22 scenes, 1955 states, 0 differences | 22/22 scenes, 1955 states, 0 differences |
| Archetype flows as scenes (16), identical to kami web's conversion | 16/16 | 16/16 |
| those with a kami web record (14), every state against it | 1239 states, 0 differences | 1239 states, 0 differences |
| MCP over HTTP (initialize, tools, a scene, ports) | yes | — |

QuickJS is slower than a browser's JavaScript: most objects check their examples in seconds, the slowest (kendama)
in 15 minutes.

## Layout

- `Source/KamiTwin`: the runtime module.
  - the USD reader (the engine's OpenUSD);
  - the QuickJS host and kami's door, `Resources/js/kami_twin.mjs`;
  - the actor, the world subsystem, the MCP server, the commandlets.
- `Source/KamiTwinEditor`: the panel (`KamiPanel.cpp`), the menu, the console and the Sequencer track.
- `Source/ThirdParty/KamiQuickJS`: quickjs-ng 0.18.0 (MIT), prebuilt for Win64.
- `Resources/js`: flexo's and kami's modules, unchanged (see `SOURCES.txt` for where each comes from).

## Licence

MIT (`LICENSE`), copyright (c) 2026 jesus luque. quickjs-ng, nlohmann/json and gboy.ts keep their own licences. The twins
portray real products: names, logos and designs belong to their respective owners, with no affiliation or endorsement.
