"""The add-on's own test, without a window:
  KAMI_PACKAGES=<folder> blender -b --factory-startup -P tests/run.py -- <the built kami_blender ZIP> [part]"""
import os
import shutil
import socket
import sys
import tempfile
import time
import traceback

import bpy

args = sys.argv[sys.argv.index("--") + 1:]
part = args[1] if len(args) > 1 else "all"
repo = tempfile.mkdtemp(prefix="kami_ext_")
LEFT = [repo, os.path.join(tempfile.gettempdir(), f"kami_pictures_{os.getpid()}")]        # taken away at the end
r = bpy.context.preferences.extensions.repos.new(name="kamitest", module="kamitest", custom_directory=repo)
bpy.ops.extensions.package_install_files(filepath=os.path.abspath(args[0]), repo="kamitest", enable_on_install=True)
MOD = "bl_ext.kamitest.kami_blender"
import importlib  # noqa: E402
live, scene, flow, engine = (importlib.import_module(f"{MOD}.{m}") for m in ("live", "scene", "flow", "engine"))
O, S = scene.OBJS, bpy.context.scene
bpy.context.preferences.addons[MOD].preferences.packages = os.environ["KAMI_PACKAGES"]
fails = 0


def ok(what, cond, more=""):
    global fails
    fails += not cond
    print(("PASS " if cond else "FAIL ") + what, more, flush=True)


def st(i, s):
    return engine.ENGINE.call("view", info=True)["objects"][i]["states"][s]


def objects():
    bpy.ops.kami.open(id="braun_et66")
    k = O["braun_et66"]
    ok("open: parts in the scene", len(k.obs) > 200 and len(k.d["controls"]) > 20, f"{len(k.obs)} parts")
    S.kami.live = False
    before = {p: o.hide_render for p, o in k.obs.items()}
    bpy.ops.kami.script(script="0 press k_on; 0.5 type 12+3=")
    seen = [p for p, o in k.obs.items() if o.hide_render != before[p]]
    ok("script: the LCD segments change in the scene", len(seen) > 5, f"{len(seen)} parts; {k.info['readout']['en']}")
    ok("the readout says 15", any("15" in x for x in k.info["readout"]["en"]))
    k.root["ctl_case"] = 1.0
    m0 = k.obs["/braun_et66/Bodies/calc"].matrix_local.copy()
    b0 = k.obs["/braun_et66/Bodies/sleeve"].matrix_local.copy()
    bpy.ops.kami.step(seconds=2)
    moved = (k.obs["/braun_et66/Bodies/calc"].matrix_local.translation - m0.translation).length + (k.obs["/braun_et66/Bodies/sleeve"].matrix_local.translation - b0.translation).length
    ok("a slider's property moves the part", moved > 1e-3, f"{moved * 1000:.1f} mm")
    bpy.context.view_layer.objects.active = next(o for p, o in k.obs.items() if p.startswith("/braun_et66/Bodies/calc/"))
    bpy.ops.kami.part()
    bpy.ops.kami.tool(tool="get_state", args="{}")
    ok("a tool's answer in a text", "states" in bpy.data.texts["kami answer"].as_string())
    bpy.ops.kami.describe()
    ok("bake", bpy.ops.kami.bake(states=True) == {"FINISHED"} and k.root.animation_data is not None and S.frame_end > 60, f"{S.frame_end} frames")
    bpy.ops.kami.open(id="compact_umbrella")
    u = O["compact_umbrella"]
    ok("two side by side", u.bounds()[0][0] > k.bounds()[1][0])
    mesh = u.obs["/compact_umbrella/Bodies/top_tube/canopy_s8_0"]
    c0 = [v.co.copy() for v in mesh.data.vertices]
    e = u.d["examples"][0]["script"]
    engine.ENGINE.call("tool", id=u.id, name="run_script", arguments={"script": e, "settle": 1})
    live.refresh()
    mv = max((v.co - c).length for v, c in zip(mesh.data.vertices, c0))
    ok("the canopy follows the ribs", mv > 0.02, f"{mv * 1000:.0f} mm")
    bpy.ops.kami.remove(id="compact_umbrella")
    ok("take out", "compact_umbrella" not in O and not [x for x in bpy.data.objects if x.get("kami") == "compact_umbrella"])
    p = os.path.join(tempfile.gettempdir(), f"kami_{os.getpid()}.blend")
    bpy.ops.wm.save_as_mainfile(filepath=p)
    bpy.ops.wm.open_mainfile(filepath=p)
    bpy.ops.kami.connect()
    ok("a saved file comes back to life", O["braun_et66"].ok and len(O["braun_et66"].obs) == len(k.obs))
    os.unlink(p)


def animate():
    bpy.ops.kami.open(id="braun_et66")
    k, sc = O["braun_et66"], S
    sc.frame_start, sc.frame_end = 1, 120
    sc.frame_set(1)
    bpy.ops.kami.animate()
    calc = k.obs["/braun_et66/Bodies/calc"]
    at = lambda f: (sc.frame_set(f), calc.matrix_local.translation.copy())[1]
    a0 = at(1)
    live.key(k.root, "case", 1, 0.0, False)
    live.key(k.root, "case", 31, 1.0, False)
    a16, a60 = at(16), at(60)
    ok("a keyframed slider moves the part along the timeline", 1e-3 < (a16 - a0).length < (a60 - a0).length, f"{(a16 - a0).length * 1000:.1f} and {(a60 - a0).length * 1000:.1f} mm")
    ok("going back shows the same", (at(16) - a16).length < 1e-6)
    sc.frame_set(40)
    bpy.ops.kami.press(object=k.id, control="k_on")
    for f, c in ((60, "k1"), (70, "k2"), (80, "k_add"), (90, "k3"), (100, "k_eq")):
        sc.frame_set(f)
        bpy.ops.kami.press(object=k.id, control=c)
    sc.frame_set(119)
    ok("keys pressed on the timeline are computed", any("15" in x for x in k.info["readout"]["en"]), str(k.info["readout"]["en"]))
    sc.frame_set(50)
    ok("before them it is not", not any("15" in x for x in k.info["readout"]["en"]), str(k.info["readout"]["en"]))
    f = live.curves(k.root)["k3"]
    for p in f.keyframe_points:
        p.co[0] += 200
    sc.frame_set(119)
    ok("moving a keyframe changes the film", not any("15" in x for x in k.info["readout"]["en"]), str(k.info["readout"]["en"]))
    # by hand, then on the timeline
    bpy.ops.kami.animate()
    bpy.ops.kami.reset()
    S.kami.live = False
    engine.ENGINE.call("tool", id=k.id, name="run_script", arguments={"script": "0 press k_on; 0.5 type 7*6=; 3 set case 1 over 1", "settle": 1})
    live.refresh()
    want = st(k.id, "an")
    bpy.context.view_layer.update()
    end = calc.matrix_local.translation.copy()
    bpy.ops.kami.to_keys()
    sc.frame_set(sc.frame_end)
    ok("actions to keyframes: the same end", any("42" in x for x in k.info["readout"]["en"]) and (calc.matrix_local.translation - end).length < 1e-4, f"{k.info['readout']['en']} {len(live.curves(k.root))} curves")
    # a part of one's own
    bpy.context.view_layer.objects.active = next(o for p, o in k.obs.items() if p.startswith("/braun_et66/Bodies/sleeve/") and o.type == "MESH")
    bpy.ops.kami.free()
    sl = k.obs["/braun_et66/Bodies/sleeve"]
    sl.location.x = 0.05
    sl.keyframe_insert("location", frame=1)
    sc.frame_set(20)
    ok("a part let go is the animator's", abs(sl.location.x - 0.05) < 1e-6)
    bpy.ops.kami.open(id="compact_umbrella")
    u = O["compact_umbrella"]
    if S.kami.follow:
        bpy.ops.kami.animate()
    engine.ENGINE.call("reset")
    engine.ENGINE.call("tool", id=u.id, name="run_script", arguments={"script": u.d["examples"][0]["script"], "settle": 1})
    live.refresh(full=True)
    mesh = u.obs["/compact_umbrella/Bodies/top_tube/canopy_s8_0"]
    shape = lambda: [v.co.copy() for v in mesh.evaluated_get(bpy.context.evaluated_depsgraph_get()).data.vertices]
    now = shape()
    bpy.ops.kami.bake()
    engine.ENGINE.stop()
    sc.frame_set(sc.frame_end)
    e1 = max((a - b).length for a, b in zip(shape(), now))
    sc.frame_set(6)                             # opening: until then the folded cloth is the one shown
    e0 = max((a - b).length for a, b in zip(shape(), now))
    ok("baked: the cloth moves without the engine", e1 < 1e-4 < 0.02 < e0, f"end {e1 * 1000:.3f} mm, opening {e0 * 1000:.0f} mm away")
    seen = lambda f: (sc.frame_set(f), [not u.obs[f"/compact_umbrella/Bodies/top_tube/{n}"].hide_render for n in ("canopy_s0", "canopy_s8_0")])[1]
    ok("baked: the folded cloth gives way to the open one", seen(1) == [True, False] and seen(20) == [False, True])


def pictures():
    """The pictures on the screens, live and baked; the effects of a bake."""
    mod = importlib.import_module(f"{MOD}.pictures")
    bpy.ops.kami.open(id="braun_et66")
    k = O["braun_et66"]
    S.kami.live = False
    bpy.ops.kami.script(script="0 press k_on; 0.5 type 12+3=")
    want = {p: o.hide_render for p, o in k.obs.items()}
    bpy.ops.kami.bake()
    seen = {f: (S.frame_set(f), {p: o.hide_render for p, o in k.obs.items()})[1] for f in (1, S.frame_end)}
    ok("baked: the display's segments change", seen[1] != seen[S.frame_end] == want, f"{sum(seen[1][p] != want[p] for p in want)} parts")
    d = tempfile.mkdtemp(prefix="kami_pic_")
    LEFT.append(d)
    for f, i, what in (("twin-c64-1702", "commodore_1702", "screen"), ("twin-gameboy-batch", "gameboy_dmg01", "lcd")):
        for x in list(O):
            bpy.ops.kami.remove(id=x)
        blend = os.path.join(d, f + ".blend")
        bpy.ops.wm.save_as_mainfile(filepath=blend)
        t = next(x for x in live.ask("flow_list") if f in x["path"])
        bpy.ops.kami_flow.open(path=t["path"])
        bpy.ops.kami_flow.run(bake=True)
        k = O[i]
        m = k.screens(what)[0]
        im = mod.shown(m).image
        n = len(os.listdir(os.path.join(d, "kami_pictures", f, f"{i}_{what}")))
        ok(f"{f}: a film of its picture", im.source == "SEQUENCE" and n == S.frame_end, f"{n} files, {im.size[0]} x {im.size[1]}")
        engine.ENGINE.call("show", t=1e9)
        if os.environ.get("KAMI_SHOTS"):
            shot(k, m, os.path.join(os.environ["KAMI_SHOTS"], f + ".png"))


def air():
    """Smoke over the pan that stands on its hob, going round the detector above it."""
    t = next(x for x in live.ask("flow_list") if "twin-pan-smoke" in x["path"])
    bpy.ops.kami_flow.open(path=t["path"])
    bpy.ops.kami_flow.run(bake=True, air=True)
    b = lambda i: O[i].bounds()
    ok("the pan stands on the hob, the detector over it", abs(b("frying_pan_28")[0][2] - b("induction_hob_2kw")[1][2]) < 0.01 and b("smoke_detector_9v")[0][2] > b("frying_pan_28")[1][2] + 0.2)
    dom = [o for o in bpy.data.objects if o.get("kami_smoke") and o.name.endswith(" air")]
    ok("one box of air, with the detector and the hob in it", len(dom) == 1 and any("wall smoke_detector" in o.name for o in bpy.data.objects))
    f0 = dom[0].modifiers[0].domain_settings.cache_frame_start
    for f in range(f0, f0 + 25):
        S.frame_set(f)
    d = dom[0].evaluated_get(bpy.context.evaluated_depsgraph_get()).modifiers[0].domain_settings
    ok("there is smoke in it", max(d.density_grid) > 0.05, f"from frame {f0}, up to {max(d.density_grid):.2f}")
    bpy.ops.kami.unbake()
    ok("unbake takes it away", not [o for o in bpy.data.objects if o.get("kami_smoke")])


def shot(k, m, path):
    """A look at a screen on the last frame of a bake."""
    from mathutils import Vector
    obs = [o for o in k.obs.values() if o.type == "MESH" and m.name in [x.name for x in o.data.materials if x]]
    S.frame_set(S.frame_end - 10)
    if "Cube" in bpy.data.objects:                # the start-up file's, around everything
        bpy.data.objects.remove(bpy.data.objects["Cube"])
    p = [o.matrix_world @ Vector(c) for o in obs for c in o.bound_box]
    c = sum(p, Vector()) / len(p)
    r = max((a - c).length for a in p)
    cam = bpy.data.objects.new("look", bpy.data.cameras.new("look"))
    S.collection.objects.link(cam)
    cam.location = c + Vector((0.25, -1, 0.2)).normalized() * r * 5
    cam.rotation_euler = (c - cam.location).to_track_quat("-Z", "Y").to_euler()
    cam.data.clip_start = 0.001
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy, sun.rotation_euler = 2, (0.9, 0.2, 0.3)
    S.collection.objects.link(sun)
    S.camera, S.render.filepath = cam, path
    S.render.engine, S.cycles.samples = "CYCLES", 16
    S.render.resolution_x, S.render.resolution_y = 800, 600
    bpy.ops.render.render(write_still=True)


def finishes():
    c = live.ask("catalog")
    ok("catalogue", len(c) > 0, f"{len(c)} packages")
    i = "eames_dsw" if any(x["id"] == "eames_dsw" for x in c) else None
    f = next(f for f in live.ask("flow_list") if "eames" in f["path"])
    i = next(n["pkg"] for n in live.ask("flow_read", path=f["path"])["nodes"] if n["pkg"])
    bpy.ops.kami.open(id=i)
    k = O[i]
    was = {m.name for ms in k.mats.values() for m in ms}
    v = next(x["slug"] for x in k.d["variants"]["list"] if x["slug"] != k.variant)
    n = len(bpy.data.objects)
    bpy.ops.kami.variant(name=v)
    ok("another finish", k.variant == v and len(bpy.data.objects) == n and all(m for o in k.obs.values() if o.type == "MESH" for m in o.data.materials), v)
    bpy.ops.kami.studio()
    ok("studio", S.camera is not None)
    with socket.socket() as free:        # any port nobody has
        free.bind(("127.0.0.1", 0))
        port = free.getsockname()[1]
    url = live.ask("mcp", on=True, port=port)["url"]
    import json
    import urllib.request

    def rpc(method, params, **h):
        q = urllib.request.Request(url, json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": params}).encode(), {"content-type": "application/json", **h})
        return json.load(urllib.request.urlopen(q, timeout=60))
    ok("MCP lists its tools", len(rpc("tools/list", {})["result"]["tools"]) > 10)
    rpc("tools/call", {"name": "open_object", "arguments": {"id": "anglepoise1227"}})
    live.refresh()
    ok("what an agent opens comes into the scene", "anglepoise1227" in O)
    try:
        rpc("tools/list", {}, Origin="https://example.com")
        ok("a web page is refused", False)
    except urllib.error.HTTPError as e:
        ok("a web page is refused", e.code == 403)
    live.ask("mcp", on=False)


def flows():
    L = live.ask("flow_list")
    ok("example flows", len(L) == 35, str(len(L)))
    same = 0
    for f in L:
        d = live.ask("flow_read", path=f["path"])
        t = flow.build(f["name"], d, f["path"])
        r = live.ask("flow_write", text=t.source, **flow.graph(t))
        same += r["text"] == d["text"]
        if r["text"] != d["text"]:
            a, b = d["text"].split("\n"), r["text"].split("\n")
            print("  changed", f["name"], next(((x[:300], y[:300]) for x, y in zip(a, b) if x != y), (len(a), len(b))))
        bpy.data.node_groups.remove(t)
    ok("every flow is written back byte for byte", same == len(L), f"{same}/{len(L)}")


def run():
    f = next(f for f in live.ask("flow_list") if "c64" in f["path"])
    bpy.ops.kami_flow.open(path=f["path"])
    t = S.kami.flow
    ok("check", bpy.ops.kami_flow.check() == {"FINISHED"} and not flow.CHECKED[t.name])
    t0 = time.time()
    ok("run and bake", bpy.ops.kami_flow.run(bake=True) == {"FINISHED"}, f"{S.frame_end} frames in {time.time() - t0:.0f} s, {len(O)} objects, {len(live.ST.links)} links")
    ok("every link receives", all(l["receiver"]["receiving"] for l in live.ST.links))
    end = {i: engine.ENGINE.call("view", info=True)["objects"][i]["states"] for i in O}
    bpy.ops.kami_flow.to_keys()
    S.frame_set(S.frame_end)
    now = {i: engine.ENGINE.call("view", info=True)["objects"][i]["states"] for i in O}
    off = [(i, q, v, now[i][q]) for i, t in end.items() for q, v in t.items() if isinstance(v, (int, float)) and abs(v - now[i][q]) > 1e-3 + 2e-2 * abs(v)]
    ok("the flow as keyframes ends the same", not off, f"{sum(len(t) for t in end.values())} states; {off[:4]}")
    # one made here from nothing: the lamp lights the thermometer's neighbour
    n = bpy.data.node_groups.new("Mine", flow.TREE)
    S.kami.flow = n
    a, b = n.nodes.new(flow.TWIN), n.nodes.new(flow.TWIN)
    a.pkg, b.pkg = "util_battery_lr6", "gameboy_dmg01"
    n.links.new(a.outputs["power_out_lr6"], b.inputs["power_in_lr6"])
    bpy.ops.kami_flow.add_action(node=b.name, at=0.5, verb="set", control=b.controls.split("\n")[0].split("\t")[0], value=0)
    p = os.path.join(tempfile.gettempdir(), f"mine_{os.getpid()}.arch")
    bpy.ops.kami_flow.save(filepath=p)
    d = live.ask("flow_read", path=p)
    ok("a flow made here is saved", "# port power_in_lr6 <- " in d["text"] and len(d["edges"]) == 1 and not d["errors"])
    os.unlink(p)
    b.script.write("\n1 press nothing_like_this")
    try:
        r = bpy.ops.kami_flow.run()
    except RuntimeError as e:
        r = str(e)
    ok("a wrong script is told", "nothing_like_this" in str(r) or bool(flow.CHECKED["Mine"]), str(r)[:120])


try:
    for f in ([objects, animate, pictures, air, finishes, flows, run] if part == "all" else [globals()[part]]):
        f()
except Exception:
    traceback.print_exc()
    fails += 1
engine.ENGINE.stop()
print("RESULT", part, "failures:", fails, flush=True)
bpy.ops.preferences.addon_disable(module=MOD)
for d in LEFT:
    shutil.rmtree(d, ignore_errors=True)
sys.exit(1 if fails else 0)
