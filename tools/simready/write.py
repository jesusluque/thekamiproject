#!/usr/bin/env python3
"""Rewrites the function of a published SimReady twin (web variant): real mechanisms instead of one slider per joint.

    fab/.venv/bin/python -B tools/simready/write.py --in DIR --geo DIR --out DIR [--flexo DIR] id [...]

DIR/<id>/ holds <id>.usda, <id>_scene.usdc, spec.json, README_EN.txt (what the viewer serves); geo/<id>.json is
measure.py's output. Writes <out>/<id>/{<id>.usda, spec.json, mcp.json, README_EN.txt}; geometry and textures are not touched.
The engine's own tools (twincode, funcmeta, twin_doc, twin_mcp, twin_version) are imported from a flexo checkout, which
is only read. Every example is run with the embedded Python and the embedded JS before anything is written.
"""
import argparse
import datetime
import json
import os
import re
import shutil
import sys
import tempfile
import time

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
from simready import mech, recipes                       # noqa: E402

VERSION = "2.0.0"
SRC = ("controls and laws written by kami from the kind of object and the asset's joints: what a pedal, a switch or a "
       "motor does is not in NVIDIA's asset")


def fm(unit):
    return {"deg": ".0f", "rpm": ".0f", "%": ".0f", "mm": ".1f", "bool": ".0f"}.get(unit, ".2f")      # a part at rest reads 0, not 6e-231


def scenario(m):
    out, t = [], 0.2
    n = max(1, len(m.controls))
    slot = min(2.5, 18.0 / n)
    for c in m.controls:
        lo, hi = c["range"]
        d = c["default"]
        far = hi if abs(hi - d) >= abs(d - lo) else lo
        if c["kind"] in ("button", "toggle"):
            out += [{"t": round(t, 4), "control": c["id"], "value": 1 - d}, {"t": round(t + 0.7 * slot, 4), "control": c["id"], "value": d}]
        else:
            out += [{"t": round(t, 4), "control": c["id"], "value": d}, {"t": round(t + 0.4 * slot, 4), "control": c["id"], "value": far},
                    {"t": round(t + 0.8 * slot, 4), "control": c["id"], "value": d}]
        t += slot
    return out


def section(text, head, body):
    """Replaces one underlined section of the README (kept as is when there is none)."""
    m = re.search(rf"^{re.escape(head)}[^\n]*\n-+\n", text, re.M)
    if not m:
        return text
    k = re.search(r"^[A-Z][A-Z /()a-z',.-]*\n-{3,}\n", text[m.end():], re.M)
    e = m.end() + k.start() if k else len(text)
    return text[:m.end()] + body.rstrip() + "\n\n" + text[e:]


def run(tid, din, dgeo, dout, flexo):
    from pxr import Gf, Sdf, Usd, UsdGeom
    import simready_import as si
    import twin_doc as td
    import twin_mcp as tm
    import twin_version as tv
    from fablib import funcmeta, twincode
    t0 = time.time()
    src = os.path.join(din, tid)
    spec = json.load(open(os.path.join(src, "spec.json"), encoding="utf-8"))
    m = recipes.build(mech.Mech(tid, json.load(open(os.path.join(dgeo, tid + ".json"))), spec))
    const = [s for s in spec["state"] if s["id"] in ("mass_kg", "extent_x_m", "extent_y_m", "extent_z_m")]
    states = m.states + const
    work = tempfile.mkdtemp(prefix="srw_")
    pkg = os.path.join(work, tid)
    os.makedirs(pkg)
    try:
        for f in (f"{tid}.usda", "README_EN.txt"):
            shutil.copy(os.path.join(src, f), pkg)
        os.symlink(os.path.abspath(os.path.join(src, f"{tid}_scene.usdc")), os.path.join(pkg, f"{tid}_scene.usdc"))
        usd = os.path.join(pkg, f"{tid}.usda")
        stage = Usd.Stage.Open(usd)
        lay, root, T, ident = stage.GetRootLayer(), f"/{tid}", Sdf.ValueTypeNames, twincode.ident
        f = f"{root}/Function"
        fs = lay.GetPrimAtPath(f)
        for k in ("Controls", "State", "Behaviors", "Effects"):
            if k in fs.nameChildren:
                del fs.nameChildren[k]
        for a in [a.name for a in fs.properties if a.name in ("twin:sound", "twin:compat") or a.name.startswith("twin:port:")]:
            del fs.properties[a]
        old = spec.get("modified") or ""
        new = (old.rstrip(".") + "; the twin's function (controls, laws, sound) rewritten so that the parts work each other"
               + (f"; the limits of {len(m.fixes)} joints, written in radians in the asset's degree fields, read as such" if m.fixes else ""))
        for k in ("Controls", "State", "Behaviors", "Effects"):
            UsdGeom.Scope.Define(stage, f"{f}/{k}")
        for c in m.controls:
            p = stage.DefinePrim(f"{f}/Controls/{ident(c['id'])}", "Scope")
            for k in ("kind", "label", "desc"):
                p.CreateAttribute(f"fab:{k}", T.String).Set(str(c[k]))
            p.CreateAttribute("fab:range", T.Float2).Set(Gf.Vec2f(*c["range"]))
            p.CreateAttribute("fab:value", T.Float).Set(float(c["default"]))
        for s in states:
            p = stage.DefinePrim(f"{f}/State/{ident(s['id'])}", "Scope")
            p.CreateAttribute("fab:unit", T.String).Set(str(s.get("unit", "")))
            p.CreateAttribute("fab:desc", T.String).Set(str(s.get("desc", "")))
            p.CreateAttribute("fab:value", T.Float)
        for b in m.beh:
            p = stage.DefinePrim(f"{f}/Behaviors/{ident(b['id'])}", "Scope")
            for k in ("kind", "expr", "desc", "src"):
                if b.get(k) is not None:
                    p.CreateAttribute(f"fab:{k}", T.String).Set(str(b[k]))
            p.CreateRelationship("fab:target").SetTargets([Sdf.Path(f"{f}/State/{ident(b['target'])}")])
        fnspec = {"id": tid, "name": spec["name"], "controls": [{k: v for k, v in c.items() if k != "_joint"} for c in m.controls],
                  "state": states, "behaviors": m.beh, "effects": m.eff}
        for nm, e in zip(twincode.effect_names(fnspec), m.eff):
            p = stage.DefinePrim(f"{f}/Effects/{nm}", "Scope")
            p.CreateAttribute("fab:kind", T.String).Set(e["kind"])
            p.CreateAttribute("fab:expr", T.String).Set(e["expr"])
            p.CreateRelationship("fab:state").SetTargets([Sdf.Path(f"{f}/State/{ident(e['state'])}")])
            p.CreateRelationship("fab:target").SetTargets([Sdf.Path(f"{root}/Joints/{e['target']}")])
        for c in stage.GetPrimAtPath(f"{root}/Joints").GetChildren():      # an `over` must not change the joints' order (readers let the last one of a body win)
            stage.OverridePrim(c.GetPath())
        for cid, _, _, lo, hi in m.fixes:                 # the kinematic copy of the joint, with its limits in degrees
            j = m.C[cid]["j"]
            if j:
                p = stage.OverridePrim(f"{root}/Joints/{j['id']}")
                p.CreateAttribute("physics:lowerLimit", T.Float, custom=True).Set(lo)
                p.CreateAttribute("physics:upperLimit", T.Float, custom=True).Set(hi)
        free = set()                                      # what turns without end: no stop at half a turn (±180 in the asset)
        for cid, e in m.C.items():
            j = e["j"]
            if j and e["turns"] and cid not in m.retype and any(x["target"] == j["id"] for x in m.eff) and (e["hi"] - e["lo"] >= 359 or "roller" in e["base"]):
                free.add(j["id"])
                p = stage.OverridePrim(f"{root}/Joints/{j['id']}")
                p.CreateAttribute("physics:lowerLimit", T.Float, custom=True).Set(-1e9)
                p.CreateAttribute("physics:upperLimit", T.Float, custom=True).Set(1e9)
        for cid, e in m.C.items():                        # stops that leave the modelled pose outside: opened to it
            j = e["j"]
            if j and j["id"] not in free and cid not in m.retype and any(x["target"] == j["id"] for x in m.eff) and (e["lo"] > 0 or e["hi"] < 0):
                q, k = stage.OverridePrim(f"{root}/Joints/{j['id']}"), 1.0 if e["rev"] else 0.001
                q.CreateAttribute("physics:lowerLimit", T.Float, custom=True).Set(min(e["lo"], 0.0) * k)
                q.CreateAttribute("physics:upperLimit", T.Float, custom=True).Set(max(e["hi"], 0.0) * k)
        for cid, r in m.retype.items():
            p = stage.OverridePrim(f"{root}/Joints/{m.C[cid]['j']['id']}")
            p.CreateAttribute("fab:type", T.String, custom=True).Set(r["type"])
            q = Gf.Rotation(Gf.Vec3d(1, 0, 0), Gf.Vec3d(*r["axis"])).GetQuat()
            p.CreateAttribute("physics:localRot0", T.Quatf, custom=True).Set(Gf.Quatf(q.GetReal(), Gf.Vec3f(q.GetImaginary())))
            p.CreateAttribute("physics:lowerLimit", T.Float, custom=True).Set(r["lo"] / 1000)
            p.CreateAttribute("physics:upperLimit", T.Float, custom=True).Set(r["hi"] / 1000)
            p.CreateRelationship("physics:body0", custom=True).SetTargets([Sdf.Path(root)])
        fp = stage.GetPrimAtPath(f)
        if m.sounds:
            fp.CreateAttribute("twin:sound", T.String).Set(json.dumps({"sound_api": 0, "sources": m.sounds}, ensure_ascii=False, separators=(",", ":")))
        funcmeta.write_function_meta(stage, root, fnspec, fps=si.FPS, substeps=si.SUBSTEPS)
        # what changed, wherever it is stated
        rep = lambda s: s.replace(old, new) if old else s              # noqa: E731
        cld = dict(lay.customLayerData)
        if isinstance(cld.get("kami_provenance"), dict):
            cld["kami_provenance"] = dict(cld["kami_provenance"], modified=new)
            lay.customLayerData = cld
        lay.documentation = rep(lay.documentation or "")
        fp.CreateAttribute("twin:modified", T.String).Set(new)
        lay.Save()
        del stage
        sc = scenario(m)
        bake = si.bake_demo(usd, sc, work)
        # the texts
        logic = " ".join(m.logic)
        osum = spec.get("summary", "")
        k = osum.find(" Its kami function")
        e = osum.find(" Source and licence:")
        head = osum[:k] if k > 0 else osum.split(" Source and licence:")[0]
        tail = rep(osum[e:]) if e > 0 else ""
        summary = f"{head} {logic}{tail}"
        lfix = [f"joint limits of {', '.join(x[0] for x in m.fixes[:8])}{' and others' if len(m.fixes) > 8 else ''}: the asset writes them in radians in fields that are in degrees; read as radians (3.1416 = 180 degrees)"] if m.fixes else []
        main = [s for s in m.states if not re.search(r"^memory|_angle$|_pos$", s["desc"].split(" of ")[0] + " " + s["id"]) and "memory" not in s["desc"]]
        ro = [{"state": s["id"], "en": f"{s['desc'][0].upper() + s['desc'][1:]}: {{{s['id']}:{fm(s['unit'])}}}{' ' + s['unit'] if s['unit'] not in ('-', 'bool', '') else ''}.",
               "es": f"{s['id']}: {{{s['id']}:{fm(s['unit'])}}}{' ' + s['unit'] if s['unit'] not in ('-', 'bool', '') else ''}."} for s in main[:8]]
        for c in m.controls:
            if len(ro) >= 8:
                break
            sid = c["id"] + "_pos"
            if any(s["id"] == sid for s in m.states):
                u = next(s["unit"] for s in m.states if s["id"] == sid)
                ro.append({"state": sid, "en": f"{c['label']} at {{{sid}:{fm(u)}}} {u}.", "es": f"{c['label']} en {{{sid}:{fm(u)}}} {u}."})
        how = [f"Source and licence: {spec['attribution']}. Original: {spec['source']['url']} (package {spec['source'].get('package_id', '')}). Changes: {new}.",
               logic, "0 is the pose in which NVIDIA modelled the asset."]
        url = spec["source"]["url"]
        cur = {"summary_en": summary, "howto_notes": how,
               "summary_es": f"{spec['name']}. Activo 3D '{tid[9:]}' de la colección SimReady de NVIDIA, envuelto como gemelo kami con {len(m.controls)} mandos cuyos mecanismos ha escrito kami. Origen y licencia: {spec['attribution']} ({url}). Cambios: {new}.",
               "law_notes": [f"[S1] = the asset's own physics layer and metadata ({url}).", "est. = " + SRC + "; figures are typical ones for that kind of object."],
               "limits": ["Forces, friction and contacts: the parts are moved by the laws, not by simulated forces (the asset's physics layer and its MuJoCo / Newton / PhysX variants model those).",
                          "The original's per-engine overrides address the original prim paths and do not reach the parts re-homed under /Bodies."] + m.notes + lfix,
               "readout": ro, "sources": spec["sources"], "aliases": {}}
        if m.fixes or m.notes:
            pass
        td.load_curated = lambda pid: cur
        td.package_usdz = lambda u: False
        spec2 = dict(spec, summary=summary, modified=new, controls=fnspec["controls"], state=states, behaviors=m.beh, effects=m.eff, scenario=sc,
                     assumptions=[SRC + "."] + m.notes + lfix)
        if m.sounds:
            spec2["sound"] = {"sound_api": 0, "sources": m.sounds}
        for j in spec2.get("joints", []):
            for x in m.fixes:
                jj = m.C[x[0]]["j"]
                if jj and j.get("id") == jj["id"]:
                    j["range"] = [x[3], x[4]]
        for j in spec2.get("joints", []):
            if j.get("id") in free:
                j["range"] = [-360, 360]
                j["free"] = True
            for c, x in m.retype.items():
                if j.get("id") == m.C[c]["j"]["id"]:
                    j.update(type=x["type"], range=[x["lo"], x["hi"]])
        json.dump(spec2, open(os.path.join(pkg, "spec.json"), "w"), indent=1, ensure_ascii=False)
        _, B = td.tr.read_twin(usd)
        ex = td.auto_examples(B, "", limit=4)
        c0 = {s["id"]: s["init"] for s in const}
        ex += [{"question_en": "How heavy is it?", "script": "wait 0.5", "expect": {"mass_kg": c0["mass_kg"]}}] if "mass_kg" in c0 else []
        ex += [{"question_en": "How tall is it?", "script": "wait 0.5", "expect": {"extent_z_m": c0["extent_z_m"]}},
               {"question_en": "How wide is it?", "script": "wait 0.5", "expect": {"extent_x_m": c0["extent_x_m"]}}] if "extent_z_m" in c0 else []
        cur["examples"] = ex
        r = td.process(pkg)
        if not r["written"]:
            raise RuntimeError(f"examples: {[x for x in r['report'] if not x['ok']][:2]}")
        date = datetime.datetime.now().strftime("%Y-%m-%dT%H:%M")
        tv.version_of = lambda pid, _d=date: (VERSION, _d)
        tv._record_sha = lambda pid, ver, sha: None
        tm.write_manifest(pkg)
        sha = tv.content_sha(Sdf.Layer.FindOrOpen(usd))
        spec2["version"] = VERSION
        spec2["version_history"] = (spec.get("version_history") or []) + [{"version": VERSION, "date": date, "kind": "rework", "content_sha": sha,
                                    "summary": "function rewritten: the parts work each other as in the real object (one slider per joint before)" + ("; joint limits written in radians corrected" if m.fixes else "")}]
        if isinstance(spec2.get("web"), dict):
            spec2["web"] = dict(spec2["web"], modified=new)
        rd = rep(open(os.path.join(pkg, "README_EN.txt"), encoding="utf-8").read())
        rd = section(rd, "CONTROLS", logic + "\n\n" + "\n".join(f"* {c['label']} [{c['id']}, {c['kind']}]: {c['range'][0]:.6g} .. {c['range'][1]:.6g}, default {c['default']:.6g}. {c['desc']}" for c in m.controls))
        rd = section(rd, "STATES", "\n".join(f"* {s['id']} [{s['unit']}]: {s['desc']} (init {s['init']:.6g})" for s in states))
        rd = section(rd, "NOT MODELLED", "\n".join(f"* {x}" for x in [SRC + "; figures are typical ones (estimated)."] + m.notes + lfix + cur["limits"][:2]))
        o = os.path.join(dout, tid)
        os.makedirs(o, exist_ok=True)
        json.dump(spec2, open(os.path.join(o, "spec.json"), "w"), indent=1, ensure_ascii=False)
        open(os.path.join(o, "README_EN.txt"), "w", encoding="utf-8").write(rd)
        shutil.copy(usd, os.path.join(o, f"{tid}.usda"))
        shutil.copy(os.path.join(pkg, "mcp.json"), os.path.join(o, "mcp.json"))
        return {"id": tid, "ok": True, "controls": len(m.controls), "joints": len(m.eff), "examples": r["examples"], "frames": bake["frames"], "s": round(time.time() - t0, 1)}
    finally:
        shutil.rmtree(work, ignore_errors=True)


def job(a):
    try:
        return run(*a)
    except Exception as e:                                # noqa: BLE001  one asset must not stop the rest
        import traceback
        return {"id": a[0], "ok": False, "error": f"{type(e).__name__}: {e}"[:400], "at": traceback.format_exc().strip().splitlines()[-3][:160]}


def setup(flexo):
    sys.path[:0] = [os.path.join(flexo, "tools"), os.path.join(flexo, "fab")]
    fd = os.open(os.devnull, os.O_WRONLY)
    os.dup2(fd, 2)


if __name__ == "__main__":
    from concurrent.futures import ProcessPoolExecutor
    ap = argparse.ArgumentParser()
    for k in ("in", "geo", "out"):
        ap.add_argument("--" + k, required=True, dest="d" + k)
    ap.add_argument("--flexo", default="/Volumes/extern/luc/flexo")
    ap.add_argument("--jobs", type=int, default=6)
    ap.add_argument("ids", nargs="*")
    a = ap.parse_args()
    ids = a.ids or sorted(f[:-5] for f in os.listdir(a.dgeo) if f.endswith(".json"))
    with ProcessPoolExecutor(a.jobs, initializer=setup, initargs=(a.flexo,)) as X:
        for r in X.map(job, [(i, a.din, a.dgeo, a.dout, a.flexo) for i in ids]):
            print(json.dumps(r, ensure_ascii=False), flush=True)
