"""Opens every package in Blender and checks that what the engine moves, lights and shows is there:
  KAMI_PACKAGES=<folder> blender -b --factory-startup -P tests/sweep.py -- <ZIP> <part>/<parts> [seconds]"""
import os
import sys
import time

src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "run.py")).read().split("\ntry:\n")[0]
args_ = sys.argv[sys.argv.index("--") + 1:]
sys.argv = [sys.argv[0], "--", args_[0], "x"]
exec(src)
from pxr import Usd  # noqa: E402
part, parts = map(int, args_[1].split("/"))
until = time.time() + float(args_[2] if len(args_) > 2 else 1e9)
S.kami.live = False
done = os.environ.get("KAMI_SWEEP_DONE", "")
seen = set(open(done).read().split()) if done and os.path.exists(done) else set()
for n, c in enumerate(live.ask("catalog")):
    i = c["id"]
    if n % parts != part or i in seen:
        continue
    if time.time() > until:
        break
    try:
        t0 = time.time()
        d = live.ask("open", id=i)
        k = O[i] = scene.Kami.load(S, d)
        live.refresh(full=True)
        bad = [f"no body {b}" for b in d["bodies"] if f"{d['root']}/Bodies/{b}" not in k.obs]
        stage = Usd.Stage.Open(d["usd"])
        for e in d["effects"]:
            t = e["target"]
            if not stage.GetPrimAtPath(t) or not stage.GetPrimAtPath(t).IsActive():        # the package itself has it off
                continue
            if e["kind"] in {"visibility", "scale", "light", "cable", "polyline"} and t not in k.obs or e["kind"] in {"emissive", "color", "material_param", "emissive_texture"} and t not in k.mats:
                bad.append(f"{e['kind']} {t}")
        bad += [f"points {p}" for p in d["points"] if p not in k.obs]
        bad += [f"no material: {p}" for p, o in k.obs.items() if o.type == "MESH" and not any(o.data.materials) and not o.hide_render][:3]
        if len(d["examples"]):
            engine.ENGINE.call("tool", id=i, name="run_script", arguments={"script": d["examples"][0]["script"], "settle": 0.2})
            live.refresh()
        bpy.context.view_layer.update()
        v = engine.ENGINE.call("view", full=True)["objects"][i]
        for b, m in v["bodies"].items():
            o = k.obs.get(f"{d['root']}/Bodies/{b}")
            if o and max(abs(x - y) for r, q in zip(o.matrix_local, scene.mat4(m)) for x, y in zip(r, q)) > 1e-4:
                bad.append(f"{b} is not where the engine has it")
        print("SWEEP", i, "ok" if not bad else "BAD " + "; ".join(bad[:4]) + f" ({len(bad)})", f"{time.time() - t0:.1f}s", flush=True)
        if done:
            open(done, "a").write(i + "\n")
        live.ask("close", id=i)
        live.drop(i)
        bpy.ops.outliner.orphans_purge(do_recursive=True)
    except Exception as e:
        print("SWEEP", i, "ERROR", str(e)[:200], flush=True)
        if i in O:
            live.drop(i)
engine.ENGINE.stop()
