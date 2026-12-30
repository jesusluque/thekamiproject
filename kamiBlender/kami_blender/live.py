# SPDX-License-Identifier: GPL-3.0-or-later
"""The live link: one clock for every kami, a timer that never waits for the engine, and the recording."""
import os
import time

import bpy
from bpy.app.handlers import persistent

from .engine import ENGINE, KamiError
from . import pictures, smoke
from .scene import OBJS, Kami, arrange, collection

TICK = 1 / 30


class State:
    pending = None         # the live request on its way
    last = 0.0
    acc = 0.0
    info_at = 0.0
    t = 0.0
    flow = None
    links, matches, log = [], [], []
    logged = 0
    catalog = []
    error = ""
    mcp = ""
    baking = False
    films = 0              # screens whose picture the last bake wrote as files
    sig = None             # the animation the engine has computed


ST = State()


def prefs(context=None):
    return (context or bpy.context).preferences.addons[__package__].preferences


def redraw():
    for w in bpy.context.window_manager.windows:
        for a in w.screen.areas:
            if a.type in {"VIEW_3D", "NODE_EDITOR"}:
                a.tag_redraw()


def connect():
    """The engine, started when it is not running (and the scene's kamis opened in it again)."""
    p = prefs()
    if ENGINE.alive:
        return
    folder = bpy.path.abspath(p.packages)
    if not folder or not os.path.isdir(folder):
        raise KamiError("Choose the folder with the kami packages in the add-on's preferences")
    ENGINE.start(bpy.path.abspath(p.node), folder)
    ST.pending, ST.t, ST.flow, ST.logged, ST.mcp, ST.sig = None, 0.0, None, 0, "", None
    ST.catalog = ENGINE.call("catalog")
    OBJS.clear()
    for i in sorted({o["kami"] for o in bpy.data.objects if o.get("kami") and o.get("kami_path", "").count("/") == 1}):
        k = Kami(ENGINE.call("open", id=i))
        OBJS[i] = k
        k.controls()
        for c, v in k.known.items():
            if abs(v - next(x["default"] for x in k.d["controls"] if x["id"] == c)) > 1e-9:
                ENGINE.call("operate", id=i, control=c, value=v)
    if OBJS:
        apply(ENGINE.call("view", full=True, info=True))
    if not bpy.app.timers.is_registered(tick):
        bpy.app.timers.register(tick, first_interval=TICK)


def settle():
    """Wait for the live request on its way, so that the next one is answered on a scene that is up to date."""
    i, ST.pending = ST.pending, None
    if i is not None:
        while True:
            ok, v = ENGINE.take(i)
            if ok:
                apply(v)
                return
            time.sleep(0.001)


def ask(method, **args):
    connect()
    settle()
    return ENGINE.call(method, **args)


def bring(i, select=True):
    """Open a kami in the engine and in the scene."""
    d = ask("open", id=i)
    scene = bpy.context.scene
    if i not in OBJS or not OBJS[i].ok:
        OBJS[i] = Kami.load(scene, d)
        arrange(OBJS[i])
    if select:
        scene.kami.active = i
        for o in bpy.context.selected_objects:
            o.select_set(False)
        OBJS[i].root.select_set(True)             # its keyframes are the ones the timeline shows
        bpy.context.view_layer.objects.active = OBJS[i].root
    refresh(full=True)
    return OBJS[i]


def drop(i):
    k = OBJS.pop(i, None)
    if k:
        k.remove()
    if bpy.context.scene.kami.active == i:
        bpy.context.scene.kami.active = next(iter(OBJS), "")


def apply(v):
    """The engine's view on the scene."""
    ST.t = v["t"]
    follow = bpy.context.scene.kami.follow        # there the controls are the animation's, not the engine's
    ST.flow = v.get("flow")
    for i, o in v["objects"].items():
        k = OBJS.get(i)
        if k is None or not k.ok:
            if k is not None:
                k.index()
            if k is None or not k.ok:         # opened by an agent (or its parts were deleted by hand): bring it in
                OBJS[i] = k = Kami.load(bpy.context.scene, ENGINE.call("describe", id=i))
                arrange(k)
                o = ENGINE.call("view", full=True)["objects"][i]
        if o.get("variant") and k.variant and o["variant"] != k.variant:
            k.set_variant(o["variant"])
        k.show(o)
        if "controls" in o:
            k.info = o
            for c, x in o["controls"].items():
                n = f"ctl_{c}"
                # the person's own change not sent yet wins over the engine's value
                if not follow and n in k.root and abs(k.root[n] - k.known.get(c, x)) < 1e-6:
                    if abs(k.root[n] - x) > 1e-6:
                        k.root[n] = float(x)
                    k.known[c] = float(k.root[n])
    if v["objects"].keys() != OBJS.keys():
        for i in [i for i in OBJS if i not in v["objects"]]:
            drop(i)


def refresh(full=False):
    apply(ENGINE.call("view", full=full, info=True))
    ST.links, ST.matches = ENGINE.call("links"), ENGINE.call("matches")
    more = ENGINE.call("log", since=ST.logged)
    if more:
        ST.log = (ST.log + more)[-60:]
        ST.logged = more[-1]["n"]
    redraw()


def push_controls():
    """Sliders and switches the person (or an animation) moved, to the engine."""
    for i, k in OBJS.items():
        if not k.ok:
            continue
        driven = set(k.info.get("driven", ()))
        for c in k.d["controls"]:
            n, cid = f"ctl_{c['id']}", c["id"]
            v = float(k.root.get(n, 0.0))
            if abs(v - k.known.get(cid, v)) > 1e-6:
                k.known[cid] = v
                if cid not in driven:
                    ENGINE.call("operate", id=i, control=cid, value=v, over=0 if c["kind"] in {"button", "toggle"} else 0.05)


def tick():
    """30 times a second: show the last answer, send the next request. Never waits."""
    try:
        if not ENGINE.alive:
            if ENGINE.p is not None:
                ENGINE.p = None
                ST.error = "kami's engine stopped" + ENGINE.tail()
                redraw()
            return None
        s = bpy.context.scene.kami
        now = time.perf_counter()
        dt, ST.last = min(now - ST.last, 0.25), now
        if ST.baking:
            return TICK
        if ST.pending is not None:
            ok, v = ENGINE.take(ST.pending)
            if not ok:
                return 0.005
            ST.pending = None
            apply(v)
        if not OBJS and not ST.mcp:
            return 0.2
        if s.live:
            push_controls()
            ST.acc = min(ST.acc + dt * 30 * s.speed, 6)
            n = int(ST.acc)
            if n:
                ST.acc -= n
                ST.pending = ENGINE.send("step", frames=n)
        elif s.follow:
            if now - ST.info_at > 0.2 and not bpy.context.screen.is_animation_playing:
                ST.info_at = now
                if animation(bpy.context.scene)[0] != ST.sig:      # a key moved, a slider changed: the film again
                    seek(bpy.context.scene)
                    redraw()
            return TICK
        elif ST.mcp and now - ST.info_at > 0.3:
            ST.pending = ENGINE.send("view")
        if now - ST.info_at > 0.4 and ST.pending is None or now - ST.info_at > 1.0:
            settle()
            ST.info_at = now
            refresh()
        ST.error = ""
    except (KamiError, ReferenceError, RuntimeError, KeyError) as e:
        ST.pending, ST.error = None, str(e)
        redraw()
        return 0.5
    return TICK


# ---- animation: the controls' keyframes, played by the kamis' own logic and physics
FPS = 30
PRESSED = 5            # frames a key press lasts


def curves(ob):
    """{control: F-Curve} of a kami's root."""
    ad = ob.animation_data
    if not ad or not ad.action:
        return {}
    a = ad.action
    if hasattr(a, "fcurves"):
        fs = a.fcurves
    else:
        fs = [f for layer in a.layers for st in layer.strips for b in st.channelbags if b.slot == ad.action_slot for f in b.fcurves]
    return {f.data_path[6:-2]: f for f in fs if f.data_path.startswith('["ctl_')}


def animation(scene):
    """What decides the film: every control's curve, or its value where it has none."""
    rate, out = scene.render.fps / scene.render.fps_base, {}
    for i, k in OBJS.items():
        cs = curves(k.root)
        out[i] = {}
        for c in k.d["controls"]:
            f = cs.get(c["id"])
            if f and not f.mute and len(f.keyframe_points):
                out[i][c["id"]] = (f, tuple((*p.co, *p.handle_left, *p.handle_right, p.interpolation, p.easing) for p in f.keyframe_points),
                                   len(f.modifiers), c["kind"] in {"button", "toggle"}, c)
            else:
                out[i][c["id"]] = float(k.root.get(f"ctl_{c['id']}", c["default"]))
    sig = (rate, scene.frame_start, tuple(sorted((o["to"], o["from"]) for o in ST.links)),
           tuple((i, c, v if isinstance(v, float) else v[1:4]) for i, t in out.items() for c, v in t.items()))
    return sig, out, rate


def sampled(scene, anim, rate):
    """The curves as the engine's keys: whatever interpolation, modifiers or easing they have."""
    first, tracks = scene.frame_start, {}
    for i, t in anim.items():
        tracks[i] = {}
        for c, v in t.items():
            if isinstance(v, float):
                tracks[i][c] = [[0, v]]
                continue
            f, _, mods, step, d = v
            lo, hi = sorted(d["range"])
            last = max(p.co[0] for p in f.keyframe_points)
            if mods:
                last = max(last, scene.frame_end)
            ks = []
            for n in range(int(max(0, last - first) / rate * FPS) + 2):
                x = f.evaluate(first + n / FPS * rate)
                if step:
                    x = hi if x > (lo + hi) / 2 else lo
                if len(ks) > 1 and ks[-1][1] == ks[-2][1] == x:
                    ks[-1][0] = n / FPS             # a held value: its first and last moment are enough
                else:
                    ks.append([n / FPS, x])
            tracks[i][c] = [[t0, x] for t0, x in ks]
    return tracks


def seek(scene, frame=None, force=False):
    """The scene as the animation has it at this frame."""
    settle()
    sig, anim, rate = animation(scene)
    args = {"t": max(0.0, ((scene.frame_current if frame is None else frame) - scene.frame_start) / rate)}
    if force or sig != ST.sig:
        ST.sig = None
        args.update(tracks=sampled(scene, anim, rate), full=True)
    apply(ENGINE.call("seek", info=True, **args))
    ST.sig = sig


def key(ob, control, frame, value, step):
    """A keyframe of a control; the ones of a key or a switch hold until the next."""
    path = f'["ctl_{control}"]'
    ob[f"ctl_{control}"] = float(value)
    ob.keyframe_insert(path, frame=frame)
    f = curves(ob).get(control)
    if f:
        for p in f.keyframe_points:
            if abs(p.co[0] - frame) < 1e-3:
                p.interpolation = "CONSTANT" if step else "LINEAR"


def key_press(k, c, frame):
    lo, hi = sorted(c["range"])
    f = curves(k.root).get(c["id"])
    if not f or not len(f.keyframe_points):
        key(k.root, c["id"], frame - 1, lo, True)
    key(k.root, c["id"], frame, hi, True)
    key(k.root, c["id"], frame + PRESSED, lo, True)


def to_keys(scene):
    """What was done since t = 0 (by hand, by a script, by a flow) as keyframes of the controls. Returns how many."""
    r, n = ENGINE.call("tracks"), 0
    scene.render.fps, scene.render.fps_base = FPS, 1.0
    for i, t in r["tracks"].items():
        k = OBJS[i]
        k.root.animation_data_clear()
        for c, o in t.items():
            for at, v in o["keys"]:
                key(k.root, c, scene.frame_start + at * FPS, v, o["step"])
                n += 1
    for i, k in OBJS.items():
        if i not in r["tracks"]:
            k.root.animation_data_clear()
        for c in k.d["controls"]:             # what was never touched starts from its rest value
            if c["id"] not in r["tracks"].get(i, {}):
                k.root[f"ctl_{c['id']}"] = k.known[c["id"]] = float(c["default"])
    for k in OBJS.values():
        k.root.select_set(True)
    scene.frame_end = max(scene.frame_start + round(r["seconds"] * FPS), scene.frame_start + 1)
    return n


# ---- the recording
def bake(context, start, states=False, progress=None):
    """What happened since t = 0 as keyframes of every part from frame `start`, at 30 fps. Returns the number of frames."""
    sc, n, folder = context.scene, 0, pictures.folder()
    smoke.remove()
    ST.films = 0
    settle()
    ST.baking = True
    try:
        while True:
            r = ENGINE.call("record", **{"from": n, "count": 60, "states": states})
            for i, objs in enumerate(r["frames"]):
                for oid, o in objs.items():
                    k = OBJS[oid]
                    if n + i == 0:
                        clear(k)
                    k.show(o, start + n + i)
                    k.film(o, n + i, folder)
                    for q, v in (o.get("states") or {}).items():
                        if isinstance(v, (int, float)):
                            k.root[f"st_{q}"] = float(v)
                            k.root.keyframe_insert(f'["st_{q}"]', frame=start + n + i)
            n += len(r["frames"])
            if progress:
                progress(n / max(r["total"], 1))
            if n >= r["total"] or not r["frames"]:
                break
        ST.films = sum(k.film_end(start) for k in OBJS.values())
    finally:
        ST.baking = False
    sc.render.fps, sc.render.fps_base = FPS, 1.0
    sc.frame_start, sc.frame_end = start, start + max(n - 1, 0)
    return n


def air(scene, start):
    """Blender's fluid simulation where the kamis burned, smoked or steamed in the recording just baked. Returns how many."""
    settle()
    return smoke.add(scene, OBJS, ENGINE.call("plumes")["plumes"], start, collection(scene))


def film_note():
    """What to tell the person about the screens' pictures, which are files."""
    if not ST.films:
        return ""
    return f". The screens' pictures are in {pictures.folder()}" + ("" if bpy.data.filepath else ": save the .blend and bake again to keep them beside it")


def clear(k):
    """Take a kami's baked keyframes away; the controls' own stay."""
    for ob in k.obs.values():
        if ob == k.root or ob.get("kami_free"):
            continue
        ob.animation_data_clear()
        if ob.type == "LIGHT":
            ob.data.animation_data_clear()
        if ob.type == "MESH":
            if ob.data.shape_keys:
                ob.shape_key_clear()
            for m in ob.data.materials:
                if m and m.get("kami") and m.node_tree:
                    m.node_tree.animation_data_clear()


@persistent
def on_frame(scene, *_):
    if not scene.kami.follow or not ENGINE.alive or ST.baking or not OBJS:
        return
    try:
        seek(scene)
    except (KamiError, ReferenceError) as e:
        ST.error = str(e)


@persistent
def on_save(*_):
    pictures.keep()


@persistent
def on_undo(*_):
    for k in OBJS.values():
        k.index()
    if ENGINE.alive and OBJS:
        try:
            settle()
            for i in [i for i, k in OBJS.items() if not k.ok]:       # undone: its coming into the scene
                ENGINE.call("close", id=i)
                OBJS.pop(i)
            apply(ENGINE.call("view", full=True, info=True))
        except KamiError as e:
            ST.error = str(e)


@persistent
def on_load(*_):
    ENGINE.stop()
    OBJS.clear()
    ST.pending, ST.links, ST.matches, ST.log, ST.flow, ST.mcp = None, [], [], [], None, ""
