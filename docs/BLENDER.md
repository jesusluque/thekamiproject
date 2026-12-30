# kami in Blender: tutorial

From nothing to an animated render. Install the add-on first: [kami for Blender](https://github.com/jesusluque/thekamiproject/tree/main/kamiBlender#install).

![A calculator animated on Blender's timeline](img/blender_animate.jpg)

## 1. Your first object

1. In the 3D view press `N` and open the **Kami** tab.
2. **Open a kami**, search for `braun`, choose the *Braun ET66 pocket calculator*.
3. In **Controls** press `ON`, `1`, `2`, `+`, `3`, `=`. The display shows `15.` and the panel says so in words.

The keys move, and the numbers are computed by the calculator's own logic. Select a key in the 3D view and
**Selected part** offers to press it.

## 2. Time

The clock runs by itself. Press **Live** to pause it; `+0.1 s`, `+1 s` and `+10 s` move it by hand. **Reset** takes every
object back to its first instant.

A line of script does several things in order. Write this in **Script** and press play:

```
0 press k_on; 0.5 type 12+3=
```

Each action starts with its second. `press`, `hold`, `set <control> <value> over <seconds>`, `toggle` and `type` are the
usual verbs. **Example** offers the ones each object brings.

## 3. Plug two objects

1. Open `zx_spectrum`, `util_rca_to_f` (an adapter) and `jvc_c1455` (a TV).
2. In **Connections**, plug the computer into the adapter and the adapter into the TV. Only sockets that fit are offered.

As in real life, a plug that does not fit needs an adapter.

## 4. Animate with keyframes

1. Reset, then press **Animate** in the **Animation** panel. Time now belongs to Blender's timeline.
2. Go to frame 1 and press the diamond beside `CASE`. Go to frame 30, take `CASE` to 1 and press the diamond again.
3. Go to frame 45 and press `ON`; at 60 press `7`; at 72 `×`; at 84 `6`; at 100 `=`. In this mode each button writes its
   own keyframes.
4. Play. The case slides and the display ends at `42.`

You animate the **controls**; the object works out the rest at every frame, logic and physics included. Move a keyframe
and the result changes: move the `6` after the `=` and the calculator shows something else.

**Actions to keyframes** does it the other way round: play with the object live, press the button, and everything you
did becomes keyframes.

## 5. Move a part your way

Select any moving part, then **Selected part > Move it by hand**. That part stops obeying the object and is keyframed
like anything else in Blender. Press it again to give it back. Materials, lights, camera and the whole object (its
root) can be animated as usual.

## 6. Flows

1. **Kami Flow** opens the node editor under the 3D view.
2. **Examples** > *Game Boy: Tobu Tobu Girl*. Each node is an object with its script; orange cables join sockets, white
   ones only say what goes first.
3. **Run flow** brings the objects in, plugs them and plays every script on one clock.
4. **Flow to keyframes** leaves the whole flow on the timeline, ready to edit.

To write your own: **New**, add nodes from *Add > Kami*, press the **+** of a node to add an action with its second, join
the sockets, **Check**, **Save**. The file opens in kami web too.

## 7. Bake and render

1. **Bake to keyframes** writes the position of every part, the materials, the lights and the cloth at every frame. The
   file no longer needs kami: send it to anyone, or to a render farm. Save the `.blend` first if there is a television or
   a Game Boy: their pictures go to the folder `kami_pictures` beside it, which must travel with the file.
   Tick **Fire, smoke and steam** to have Blender simulate them where the objects burn, smoke or steam (in a flow, the
   button beside **Bake**). Play from the first frame once: the simulation is computed as it plays.
2. **Studio** adds a floor, lights and a camera around the objects.
3. Render with Eevee or Cycles as usual.

## 8. Let an agent in

**Web and agents > Let agents in (MCP)**. Paste in a terminal the command it leaves in the clipboard and ask, for
instance: *"open the Braun ET66 and work out 12 × 7"*. The agent works the same objects you see.

## If something fails

| | |
|---|---|
| The list of objects is empty | Set **Packages** in the add-on's preferences: the folder that contains the folders of the objects |
| "Node.js…" | You installed the ZIP without Node: use the one for your system, or install Node 20 or later |
| A flow says an object is missing | Download it from [viewer.thekamiproject.org](https://viewer.thekamiproject.org) into the packages folder |
| An animation does not react | Press **Animate** again: it is off after a bake or a reset |
