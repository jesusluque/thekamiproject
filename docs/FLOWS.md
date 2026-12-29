# Kami Flow: tutorial

A flow joins several objects and says what is done to each, and when. The same `.arch` file plays in kami web, Blender,
Unreal and Archetype.

## Play one

- **Web**: [kami.lucab.co.uk](https://kami.lucab.co.uk) > **Flow** > choose an example > **▶ Run flow**.
- **Blender**: **Kami Flow > Examples > Run flow** ([tutorial](BLENDER.html)).
- **Unreal**: **Kami** panel > **Flows > Play** ([tutorial](UNREAL.html)).

There are 28 examples: a Game Boy with its batteries, cartridge and headphones; a Commodore 64 running a program; a turntable
through its RIAA stage into a radio; a torch that drains its batteries; a coffee poured on a scale…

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

All the scripts share one clock: what starts at second 2 in two nodes starts together.

## Make a good one

1. Start from what the objects need in real life: power, then the signal, then the hands.
2. Use the sockets the objects have. If two do not fit there is an adapter for it (`util_…`).
3. Give things their time: a Game Boy takes about 7 s to reach the game.
4. **Check** before running: it reads every script and cable.

`node kami/bin/kami-flows-run.mjs` plays all the examples and checks that each one ends as `kami/web/flows/index.json`
says it must (`expect`).
