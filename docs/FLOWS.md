# Kami Flow: tutorial

A flow joins several objects and says what is done to each, and when. The same `.arch` file plays in kami web, Blender,
Unreal and Archetype.

## Play one

- **Web**: [kami.lucab.co.uk](https://kami.lucab.co.uk) > **Flow** > choose an example > **▶ Run flow**.
- **Blender**: **Kami Flow > Examples > Run flow** ([tutorial](BLENDER.html)).
- **Unreal**: **Kami** panel > **Flows > Play** ([tutorial](UNREAL.html)).

There are 35 examples (28 in the published Blender 1.0.0 and Unreal 0.2.0 plugins): a Game Boy with its batteries, cartridge and headphones; a Commodore 64 running a program; a turntable
through its RIAA stage into a radio; a torch that drains its batteries; a coffee poured on a scale;
a pan that burns its oil until the smoke alarm sounds; a guitar through a pedal into an amplifier…

## What a node says

Each node is one object:

| Field | |
|---|---|
| `twin` | its package |
| `script` | what is done to it, a line per action, starting with its second |
| `duration` | seconds the flow lasts for it (6 if it is not said) |
| `finish` | its factory finish, if it has several |
| `output` | a name of its own: the links use it |

```
# port rom_in_gb_cart_slot_32 <- flexo/sim/cart rom_out_gb_cart_edge_32
1.0 set power 1
9 press btn_start 0.2
```

A line `# port <my socket> <- <output of the other node> <its socket>` is a cable. The rest are actions:

| Action | |
|---|---|
| `2 press k_on` | presses it for 0.15 s; a number after it is how long |
| `2 hold k_on 3` | holds it for 3 s |
| `2 set volume 0.8 over 1.5` | takes it there in 1.5 s |
| `2 toggle power` | to the other position |
| `2 type 12+3=` | types |
| `+0.5 press k_eq` | half a second after the action before it ends |

One more comment line says where an object goes in the web viewer, instead of beside the others:

```
# stand on scale_1/bowl 0 0 0 turn 0 0 90
```

It stands on that object (or on that part of it), moved by so many millimetres and turned by so many degrees.

All the scripts share one clock: what starts at second 2 in two nodes starts together.

## Make a good one

1. Start from what the objects need in real life: power, then the signal, then the hands.
2. Use the sockets the objects have. If two do not fit there is an adapter for it (`util_…`).
3. Give things their time: a Game Boy takes about 7 s to reach the game.
4. **Check** before running: it reads every script and cable.

`node kami/bin/kami-flows-run.mjs` plays all the examples and checks that each one ends as `kami/web/flows/index.json`
says it must (`expect`): `8 gameboy_dmg01.emu_run = 1` is a state at a second, and `5 jvc_c1455 shows atari_2600` is
whose picture is on a screen.

## What you see in the web viewer

- **Pictures.** A television shows what reaches its input: the computer's or console's own picture, snow with an aerial
  and no signal, black with a silent video lead. The Game Boy runs its cartridge's program.
- **Fire, smoke and steam** are a fluid simulation on the graphics card (WebGPU): they rise from the object as its own
  states say, and go round what is in the way. **Look > Moving fire, smoke and steam** turns them off, and so does
  `fx=0` in the address. Without WebGPU the object's own still shapes are shown.
