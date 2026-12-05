# kami

flexo's executable USD twins in three.js, each object an MCP server.

kami reads a twin's package (`flexo/package/<id>/<id>.usda`) directly with three.js. There is no export and no
conversion. It runs the JavaScript the twin carries (`/<obj>/Function` `twin:script:js`, through flexo's
`tools/twin_runtime.mjs`) and applies its effects to the scene. It exposes the twin's tools exactly as its USD manifest
declares them (`twin:mcp:manifest`, fab/SCHEMA.md «MCP per object»). Several twins share one world and one clock, and
can be linked port to port (fab/SCHEMA.md «Ports and connections»).

## Use

```sh
npm install
npm start                       # http://127.0.0.1:8791/
```

- `/`: the app. Pick objects from the gallery. The panel shows the selected object's MCP server: one widget per control
  tool, a form for every other tool, its ports and links, and the last result. Every widget makes a real tool call, and
  the scene replays what happened.
- `/?ids=zx_spectrum,jvc_c1455`: opens objects directly.
- View (panel, or URL): `hdri=interior|studio|room`, `bg=1` (HDRI background, `blur`, `bgi`), `ao=1` (ambient
  occlusion, `aoi`, `aor`), `env` (light intensity). The default HDRI is the one flexo's renders use (Poly Haven
  hotel_room, CC0).
- The old addresses `/world.html?ids=…` and `/twin.html?id=…` redirect to `/`.

### MCP server

```sh
claude mcp add kami -- node /Volumes/extern/spe/kami/bin/kami-mcp.mjs
```

The MCP server drives the same app headless. It offers `list_objects`, `select_object`, `operate`, `advance`,
`run_script`, `type_keys`, `get_state`, `ask` (flexo's `twin_ask.py`), `reset`, `describe` and `list_controls`, the
port tools `twin_ports`, `twin_connect`, `twin_disconnect` and `twin_links`, and `twin_view` (a picture) and
`twin_video` (a film, optionally sent to Telegram). Each object's documentation and manifest are MCP resources
(`twin://<id>/…`).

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
| `lib/` | configuration (`KAMI_FLEXO`, `KAMI_PORT`, `KAMI_CHROME`, `KAMI_TG`, `KAMI_SKIP`) and headless-Chrome / mp4 helpers |
| `bin/kami-mcp.mjs` | the MCP server (stdio) |
| `bin/kami-film.mjs` | films of the app playing an object's demo |
| `web/core/usda.js` | USDA text to layer to twin block; includes a fix for three's parser with `'''` inside strings |
| `web/core/twin.js` | the twin in three.js: scene, effects, forward kinematics |
| `web/core/script.js` | twin_runtime's input-script grammar |
| `web/core/expr.js` | the port-expression evaluator |
| `web/core/session.js` | one object's MCP session: its manifest, tools and docs |
| `web/core/world.js` | the shared clock, links and port views |
| `web/core/screens.js` | pictures over ports (encodings, layer sets, screen textures) |
| `web/core/readout.js` | the twin's readout sentences (`twin:doc:readout`) |
| `web/app/` | the page: stage (render, HDRI, AO, camera), HUD, panel, and `window.kami` (automation API) |
| `out/` | films (not versioned) |

flexo's folder is only ever read.
