# kami skill for Claude or OpenAI Codex: any USD into a kami object

`usd-to-kami` is a skill for [Claude](https://claude.com) or [OpenAI Codex](https://developers.openai.com/codex/skills).
Give the agent a USD file and it turns it into a kami object: the same model, now with the parts that move, its controls, the laws that join them, its documentation and
its MCP tools, all inside the USD.

**[Download usd-to-kami.skill](skill/usd-to-kami.skill)** (206 KB)

![A pedal bin before and after: stepping on the pedal lifts the lid](img/skill_pedal_bin.jpg)

*A pedal bin from NVIDIA SimReady, converted with the skill. The source file has a pedal and a lid as two loose
hinges; the skill keeps them and adds what joins them: holding the pedal lifts the lid, letting go lets it fall back.
The meshes, materials and textures are the ones in the source file. SimReady asset by NVIDIA, CC BY 4.0.*

## What it does, and what it does not

- **It adds function.** The agent looks at the parts of the file, works out how the real thing works and writes that:
  a pedal that lifts a lid, a switch that lights a bulb, a door that only opens once unlatched, a motor with inertia.
  Not one slider per joint.
- **It does not touch the look.** Meshes, UVs, materials and textures go through as they are. The file is brought to
  metres and Z up with one matrix, flattened, and the moving parts are regrouped so they can move. Every change is
  written in the result's README.
- **It checks itself.** The object's logic is stored as Python and as JavaScript; the converter refuses to write an
  object whose examples do not give the same numbers in both. A checker then makes sure every control does something,
  no joint leaves its limits and the shape at rest is still the source's.
- **It keeps the origin.** Author, licence and attribution of the source are recorded in the object. If you do not
  know the licence, the object says so.

It reads `.usd`, `.usda`, `.usdc` and `.usdz`: assets with physics joints (NVIDIA SimReady, Omniverse), plain exports
from Blender, Maya or Houdini, scans, downloads. Files in any unit, Y up or Z up, with references, variants or
instances. What it cannot carry it tells you: skinned characters keep their rest shape, animation is replaced by
joints and laws, MDL-only materials get a plain preview material.

## Install

**Claude apps (claude.ai, desktop):** Settings → Capabilities → Skills → upload `usd-to-kami.skill`.

**Claude Code:** unzip it into your skills folder.

```bash
mkdir -p ~/.claude/skills && unzip usd-to-kami.skill -d ~/.claude/skills/
```

(For one project only, unzip into `.claude/skills/` inside the project.)

**OpenAI Codex:** the same file; unzip it into Codex's skills folder and start Codex again.

```bash
mkdir -p ~/.codex/skills && unzip usd-to-kami.skill -d ~/.codex/skills/
```

(For one project only, unzip into `.agents/skills/` inside the project.) Ask for it by name with `$usd-to-kami`, or just
describe the task.

The skill's scripts need Python 3.9 or later with OpenUSD, and Node.js 18 or later:

```bash
pip install usd-core numpy pillow
```

## Use

Just ask, with the file at hand:

> Convert `toaster.usdz` into a kami object. The lever goes down and pops back up when the timer ends.

> This cabinet from our library already has physics joints. Make it a kami; licence is CC BY 4.0, by Studio Norte.

The agent inspects the file, proposes how the object works, converts it and checks it. You get a folder:

| File | What it is |
|---|---|
| `<id>.usda` + `<id>_scene.usdc` + `textures/` | the kami object |
| `<id>.usdz` | the same in one file |
| `README_EN.txt` | origin, licence, changes made, controls, states, laws |
| `spec.json` | the same, for programs |
| `mcp.json` | starts the object as an MCP server, so an agent can operate it |

Open it in the [kami viewer](https://viewer.thekamiproject.org), in [Blender](BLENDER.md) or in [Unreal](UNREAL.md),
or in any USD tool, where it is a normal asset in its rest pose.

## Inside the skill

| | |
|---|---|
| `SKILL.md` | the method: look, plan the mechanism, convert, check, look at it moving |
| `scripts/inspect_usd.py` | what a USD holds, in metres and Z up: parts, materials, joints, warnings |
| `scripts/convert.py` | USD + plan → kami package |
| `scripts/check.py` | does it work, and is the shape still the source's |
| `scripts/pose.py` | where each part ends up after an action, as numbers |
| `scripts/engine/` | the kami engine: runs and documents the object's logic, in Python and JavaScript |
| `references/` | the kami specification, the plan's fields, recipes for real mechanisms, the package layout, two complete examples |

The format the objects are written in is the [kami specification](SPEC.md). Code: MIT.
