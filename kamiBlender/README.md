# kami for Blender

Opens kami objects inside Blender as they are: they work. Press the keys of a calculator and its display changes; open
an umbrella and its canopy follows the ribs; plug a console into a TV. Everything can be animated, baked to keyframes
and rendered. **Kami Flow**, the node editor where several objects are linked and scripted, is included.

![Kami Flow in Blender: batteries, cartridge, Game Boy and headphones, with the flow running](../docs/img/blender_flow.jpg)

**New here? Follow the [Blender tutorial](../docs/BLENDER.md).** It goes from the first object to a render in seven steps.

## Install

1. Download the ZIP for your system from the repository's **Releases**:

   | ZIP | for |
   |---|---|
   | `kami_blender-1.1.0-windows-x64.zip` | Windows |
   | `kami_blender-1.1.0-macos-arm64.zip` | Mac with Apple silicon |
   | `kami_blender-1.1.0-macos-x64.zip` | Mac with Intel |
   | `kami_blender-1.1.0-linux-x64.zip` | Linux |
   | `kami_blender-1.1.0.zip` | any of them, if you have Node.js 20 or later installed |

2. In Blender (5.2 or later): *Edit > Preferences > Add-ons > ⌄ > Install from Disk…* and choose the ZIP, without unpacking it.
3. In the add-on's preferences set **Packages**: the folder that holds your kami objects, one folder each
   (`braun_et66/braun_et66.usda`…). The ZIPs carry no objects; the **Share** button of
   [viewer.thekamiproject.org](https://viewer.thekamiproject.org) downloads any of them.

## What it does

In the 3D view, press `N` and choose the **Kami** tab:

| Panel | |
|---|---|
| kami | open objects, frame them, a studio with lights and camera, and what each one shows, in words |
| Controls | every key, switch and knob. Each is also a property of the object, so it can be keyframed or driven |
| Time | live, paused, faster or slower, forward by steps, back to the start |
| Animation | animate on the timeline, turn what you did into keyframes, bake (with fire, smoke and steam if you want) |
| Selected part | select a part in the view: work it, or let go of it and move it by hand |
| Connections | the object's sockets: plug and unplug |
| Script, examples and tools | a line of script, the object's own examples, its MCP tools |
| Finish, States, Log | its factory finishes, every internal value with its unit, what happened |
| Web and agents | open the same objects in kami web; let AI agents in (off until you turn it on) |

The **Kami Flow** editor opens, edits, checks, runs and saves `.arch` flows, the format of kami web and Archetype. A
flow that is not edited is saved back byte for byte.

Screens show their picture: a television, the computer or console plugged into it; the Game Boy, its cartridge's program.
A bake writes those pictures as PNG files in `kami_pictures/`, beside the `.blend`: send that folder with it.

Agents: *Let agents in (MCP)* starts a server at `http://127.0.0.1:8793/mcp`, for this computer only. It copies to the
clipboard the command that adds it to Claude Code.

## How it works

The add-on is Python; the objects run in an engine beside it: kami web's own code (`kami/web/core`) with MuJoCo, on
Node.js. Blender imports the USD once. After that the engine says where each part is and what each material shows, and
Blender never waits for it. Objects therefore reach the same states as in kami web.

## What it does not do

- No sound: objects report their sound in their states, but nothing is heard.
- Fire, smoke and steam move only in a bake, with Blender's own fluid simulation; live, the objects show their fixed shapes.
- The table some objects stand on in the web viewer is not brought in.
- The web viewer's chat is not here; agents come in through MCP.

## Checked

| | Blender | tests |
|---|---|---|
| macOS (Apple silicon) | 5.3 alpha | all seven parts pass; the 317 objects open with every part, light and material in place |
| Windows | 5.2 | all seven parts pass |
| Linux (Ubuntu 24.04) | 5.2.6 | version 1.0.0 passed its five parts, without a window; 1.1.0 is built, not tried |
| macOS (Intel) | — | built, not tried |

## Build and test

```sh
npm install && node build.mjs                 # dist/kami_blender-<version>.zip
node build.mjs --node <folder>                # also one ZIP per system, with <folder>/<platform>/node inside
KAMI_PACKAGES=<folder> blender -b --factory-startup -P tests/run.py -- dist/kami_blender-1.1.0.zip objects
```

The parts of `tests/run.py` are `objects`, `animate`, `pictures`, `air`, `finishes`, `flows` and `run`. `tests/sweep.py` opens the whole catalogue.

## Licence

MIT. three.js, MuJoCo and Node.js keep theirs (`licenses/`). The objects portray real products: see
[Licence and trademarks](../docs/LICENSES.md).
