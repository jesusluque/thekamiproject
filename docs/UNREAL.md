# kami in Unreal Engine: tutorial

Objects that work, inside an Unreal level: press their keys, link them, play flows and animate them in Sequencer.

![The Kami panel in Unreal: a calculator and its controls](img/unreal_objects.jpg)

## 1. Install (Windows)

1. Download from the repository's **Releases** the ZIP of your engine: `KamiTwins-0.3.1-UE5.8-Win64.zip` or
   `KamiTwins-0.3.1-UE5.9-Win64.zip`. They are already built: no Visual Studio needed.
2. Close Unreal. Unpack it inside the `Plugins` folder of your project (create it if there is none), so that
   `YourProject/Plugins/KamiTwins/KamiTwins.uplugin` exists.
3. Open the project and press **Kami** on the toolbar. The panel opens beside the Details.
4. The first time, **Choose the packages folder**: the one that holds your kami objects, a folder each
   (`braun_et66/braun_et66.usda`…). The plugin carries none; the **Share** button of
   [viewer.thekamiproject.org](https://viewer.thekamiproject.org) downloads any of them.

## 2. Your first object

1. **Library**: search for `braun` and double-click the *Braun ET66 pocket calculator*. It lands in front of the camera.
2. **Objects** shows its controls. Press `ON`, `1`, `2`, `+`, `3`, `=`: the display shows `15.` and the panel says it in words.
3. Hold `Shift` as you press a key to keep it down for 2 s.
4. **Try it** lists the object's own examples: one click plays each.

With **Click works parts** on, the keys work from the viewport too: the first click selects the object, the next ones
its parts. The control that the selected part works is lit in the panel.

![The library](img/unreal_library.jpg)

## 3. Time

**Pause** holds the clock of every kami; `+0.1`, `+1` and `+10` move it on by hand, and the number beside it is the speed.
**Reset** takes them all back to their first instant; the cables stay.

## 4. Plug objects

Add `zx_spectrum`, `util_rca_to_f` and `jvc_c1455`. Under **Connections**, each free socket has **Plug in…** with only what
fits it. A control that a cable moves says *(linked)* and stops answering to you until you unplug it.

## 5. Flows

![A flow playing](img/unreal_flow.jpg)

**Flows** lists the 35 example scenes with several objects; the ones you have the objects for come first. **Play** adds what is
missing to the level (beside what is there, never on it), leaves what is there where it is, stands one object on another when the flow says so (the pan on its hob), plugs everything and plays the scripts live. The progress and
the action of the moment show under the clock. **Open…** plays a `.arch` of your own ([how to write one](FLOWS.html)).

![A console's game on the television it is plugged into](img/unreal_tv.jpg)

- **Televisions** show what reaches their input: the picture of the computer or console, a cartridge's game, snow with an aerial.
- **Smoke and steam** move: out of the pan, the kettle's spout, the barbecue's vent. Turn it off with **Moving Smoke** in
  the actor's Details; the object then shows its own fixed shapes.

## 6. Animate in Sequencer

1. Choose the object and press **Animate**: a new Level Sequence opens in `/Game/Kami/`, with a *Kami Twin* track that has a
   channel for each control.
2. Add keys to the channels. The object works out the rest at every frame, also when you go back: the smoke of a frame is the same every time.
3. Render with Movie Render Queue as usual.

## 7. Agents

While the editor is open the plugin serves MCP at `http://127.0.0.1:8792/mcp`, for this computer only. In Claude Code:

```
claude mcp add --transport http kami-unreal http://127.0.0.1:8792/mcp
```

It can be turned off in *Project Settings > Plugins > Kami Twins*.

## What it does not do

- Objects are not simulated with physics: parts follow their joints and the object's logic. Cloth and chains therefore stay
  at rest (in kami web and Blender they move).
- No sound.
- Smoke does not go round other objects, as it does in kami web and Blender, and flames keep their fixed shape.
- An emulated console (Game Boy) runs far slower than real time, about a tenth, because its processor is interpreted: its
  game is slow while live, and a flow loaded with it through MCP keeps the editor busy for minutes.
- A level holds one of each object.
- A level with many objects needs a lot of memory: all 293 take about 21 GB, on a computer of 32 GB. When a level is opened its
  objects come in one after another, which for that many takes some seven minutes; the clock and the flows wait for the last.
  Pictures larger than 2048 pixels are made smaller as they load (*Project Settings > Plugins > Kami Twins > Max Texture Size*; 0 leaves them as they are).
- Windows only.

## If something fails

| | |
|---|---|
| "The following modules are missing or built with a different engine version" | The ZIP is not the one of your engine |
| The library is empty | **Folder…**: choose the folder that contains the folders of the objects |
| A flow says *Needs…* | Download those objects into the packages folder |
| The library shows letters instead of pictures | The package has no `renders/hero.png`; the object works all the same |
