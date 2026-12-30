#!/usr/bin/env python3
"""Gives the Casio DW-5600E and F-91W a working display and the functions of their Casio guides.

    fab/.venv/bin/python -B tools/casio/write.py --out DIR [--flexo DIR] [casio_dw5600 casio_f91w]

Reads flexo/package/<id> (never written), writes DIR/<id>: the printed picture of the display is replaced by one mesh per
segment and mark, and the function by laws.py. Every example runs in Python and in JavaScript before it is written.
"""
import argparse
import datetime
import json
import os
import shutil
import sys
import tempfile

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.dirname(HERE))
import laws                                             # noqa: E402
import lcd                                              # noqa: E402
import texts                                            # noqa: E402
from simready.write import section                      # noqa: E402

PLANE = {"casio_dw5600": "+z", "casio_f91w": "-y"}


def tri(poly):
    """Ear clipping (the segments are simple, some not convex); counter-clockwise triangles in the drawing's y-up sense."""
    P = list(poly)
    area = sum(P[i][0] * P[(i + 1) % len(P)][1] - P[(i + 1) % len(P)][0] * P[i][1] for i in range(len(P)))
    if area < 0:
        P.reverse()
    I, out = list(range(len(P))), []
    cr = lambda a, b, c: (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])   # noqa: E731
    while len(I) > 3:
        for k in range(len(I)):
            a, b, c = (P[I[(k + d) % len(I)]] for d in (-1, 0, 1))
            if cr(a, b, c) > 1e-12 and not any(cr(a, b, P[j]) >= 0 and cr(b, c, P[j]) >= 0 and cr(c, a, P[j]) >= 0 for j in I if P[j] not in (a, b, c)):
                out.append((I[k - 1], I[k], I[(k + 1) % len(I)]))
                I.pop(k)
                break
        else:
            I.pop(0)
    out.append(tuple(I))
    return P, out


def write(tid, out, flexo):
    from pxr import Gf, Sdf, Usd, UsdGeom, UsdShade, UsdUtils, Vt
    import simready_import as si
    import twin_doc as td
    import twin_mcp as tm
    import twin_runtime as tr
    import twin_version as tv
    from fablib import funcmeta, twincode
    src, pkg = os.path.join(flexo, "package", tid), os.path.join(out, tid)
    shutil.rmtree(pkg, ignore_errors=True)                 # DIR/<id> is this tool's own output
    shutil.copytree(src, pkg)
    usd = os.path.join(pkg, f"{tid}.usda")
    spec = json.load(open(os.path.join(pkg, "spec.json"), encoding="utf-8"))
    L, ctl = getattr(laws, tid[6:])()
    TX = getattr(texts, tid[6:])()
    seg, fixed, (W, H) = getattr(lcd, tid[6:])()
    stage = Usd.Stage.Open(usd)
    lay, root, T, ident = stage.GetRootLayer(), f"/{tid}", Sdf.ValueTypeNames, twincode.ident
    old = f"{root}/Bodies/watch/lcd_labels/lcd_segments"
    bb = UsdGeom.Mesh(stage.GetPrimAtPath(old)).GetExtentAttr().Get()
    ver0 = stage.GetPrimAtPath(f"{root}/Function").GetAttribute("twin:version").Get() or "1.0.0"
    up = PLANE[tid]
    sx, sy = (bb[1][0] - bb[0][0]) / W, (bb[1][2 if up == "-y" else 1] - bb[0][2 if up == "-y" else 1]) / H

    def at(x, y):
        X, Y = bb[0][0] + x * sx, (H - y) * sy
        return Gf.Vec3f(X, bb[0][1], bb[0][2] + Y) if up == "-y" else Gf.Vec3f(X, bb[0][1] + Y, bb[0][2])
    # the baked demo of the old function goes: every time sample in the layer is of that demo
    def clear(ps):
        for a in ps.attributes:
            if lay.ListTimeSamplesForPath(a.path):
                a.ClearInfo("timeSamples")
        for c in ps.nameChildren:
            clear(c)
    for ps in lay.rootPrims:
        clear(ps)
    lab = lay.GetPrimAtPath(os.path.dirname(old))
    for n in ("lcd_segments", "lcd_segments_mat"):
        del lab.nameChildren[n]
    # ink of the segments: the CA-53W's own segment material
    ink = f"{root}/Looks/lcd_ink"
    ca = Sdf.Layer.FindOrOpen(os.path.join(flexo, "package", "casio_ca53w", "casio_ca53w.usda"))
    Sdf.CopySpec(ca, "/casio_ca53w/Looks/lcd_seg", lay, ink)
    n = Gf.Vec3f(0, -1, 0) if up == "-y" else Gf.Vec3f(0, 0, 1)
    DESC = {"wave": "alarm on mark (sound wave)", "bell": "hourly time signal mark (bell)", "flash": "Flash Alert mark", "pm": "PM mark", "auto": "AUTO: countdown auto repeat",
            "dash": "dash of the date", "wcolon": "colon of the window", "colon": "colon of the time", "min_l": "minutes tick of the stopwatch", "min_r": "minutes / seconds tick",
            "sec_r": "seconds tick", "h24": "24H mark", "lap": "LAP: split time shown", "window": "printed outline of the window"}
    for name, polys in {**seg, **fixed}.items():
        pts, idx = [], []
        for p in polys:
            q, t = tri([(x, -y) for x, y in p])
            idx += [len(pts) + i for a in t for i in a]
            pts += [at(x, -y) for x, y in q]
        m = UsdGeom.Mesh.Define(stage, f"{root}/Bodies/watch/{name}")
        m.CreatePointsAttr(Vt.Vec3fArray(pts))
        m.CreateFaceVertexCountsAttr([3] * (len(idx) // 3))
        m.CreateFaceVertexIndicesAttr(idx)
        m.CreateNormalsAttr([n] * len(pts))
        m.SetNormalsInterpolation("vertex")
        m.CreateSubdivisionSchemeAttr("none")
        m.CreateExtentAttr(UsdGeom.PointBased.ComputeExtent(m.GetPointsAttr().Get()))
        p, k = m.GetPrim(), name[4:]
        p.CreateAttribute("fab:collide", T.Bool, custom=True).Set(False)
        p.CreateAttribute("fab:desc", T.String, custom=True).Set(DESC.get(k) or f"display cell {k.split('_')[0]}, segment {k.split('_')[1]}")
        p.CreateAttribute("fab:role", T.String, custom=True).Set("display")
        p.CreateAttribute("fab:mass_g", T.Float, custom=True).Set(0.0)
        p.CreateAttribute("fab:material", T.String, custom=True).Set("lcd_ink")
        UsdShade.MaterialBindingAPI.Apply(p).Bind(UsdShade.Material(stage.GetPrimAtPath(ink)))
    miss = [e["target"] for e in L.eff if e["kind"] == "visibility" and e["target"] not in seg]
    L.eff = [e for e in L.eff if e["kind"] != "visibility" or e["target"] in seg]
    assert not miss, miss
    for name in seg:                                       # a segment no digit or letter ever uses is not drawn
        if not any(e["target"] == name for e in L.eff):
            stage.RemovePrim(f"{root}/Bodies/watch/{name}")
    # the function
    f = f"{root}/Function"
    fs = lay.GetPrimAtPath(f)
    for k in ("State", "Behaviors", "Effects"):
        del fs.nameChildren[k]
        UsdGeom.Scope.Define(stage, f"{f}/{k}")
    controls = spec["controls"]
    for c in controls:
        if c["id"] in ctl:
            c["desc"] = ctl[c["id"]]
            stage.GetPrimAtPath(f"{f}/Controls/{ident(c['id'])}").GetAttribute("fab:desc").Set(c["desc"])
    for s in L.state:
        p = stage.DefinePrim(f"{f}/State/{ident(s['id'])}", "Scope")
        p.CreateAttribute("fab:unit", T.String).Set(s["unit"])
        p.CreateAttribute("fab:desc", T.String).Set(s["desc"])
        p.CreateAttribute("fab:value", T.Float)
    for b in L.beh:
        p = stage.DefinePrim(f"{f}/Behaviors/{ident(b['id'])}", "Scope")
        for k in ("kind", "expr", "desc", "src"):
            if b.get(k):
                p.CreateAttribute(f"fab:{k}", T.String).Set(str(b[k]))
        if "tau" in b:
            p.CreateAttribute("fab:tau", T.Float).Set(b["tau"])
        p.CreateRelationship("fab:target").SetTargets([Sdf.Path(f"{f}/State/{ident(b['target'])}")])
    fn = dict(spec, controls=controls, state=L.state, behaviors=L.beh, effects=L.eff)
    for nm, e in zip(twincode.effect_names(fn), L.eff):
        p = stage.DefinePrim(f"{f}/Effects/{nm}", "Scope")
        p.CreateAttribute("fab:kind", T.String).Set(e["kind"])
        p.CreateAttribute("fab:expr", T.String).Set(e["expr"])
        p.CreateRelationship("fab:state").SetTargets([Sdf.Path(f"{f}/State/{ident(e['state'])}")])
        p.CreateRelationship("fab:target").SetTargets([Sdf.Path(f"{root}/Bodies/watch/{e['target']}" if e["kind"] == "visibility" else f"{root}/Looks/{e['target']}")])
    funcmeta.write_function_meta(stage, root, fn)
    if TX.get("view"):                                     # a viewer opens on this part, seen from there (the object's own axes)
        stage.GetPrimAtPath(f).CreateAttribute("twin:doc:view", T.String).Set(json.dumps(TX["view"]))
    lay.Save()
    del stage
    work = tempfile.mkdtemp(prefix="casio_")
    sc = []
    for t, c, d in TX["demo"]:
        d0 = next(x["default"] for x in controls if x["id"] == c)
        sc += [{"t": t, "control": c, "value": 1 if isinstance(d, float) else d[0]}, {"t": round(t + (d if isinstance(d, float) else d[1]), 3), "control": c, "value": d0}]
    first = {}
    for k in sc:
        first.setdefault(k["control"], next(x["default"] for x in controls if x["id"] == k["control"]))
    sc = [{"t": 0, "control": c, "value": v} for c, v in first.items()] + sc
    bake = si.bake_demo(usd, sorted(sc, key=lambda k: k["t"]), work)
    shutil.rmtree(work, ignore_errors=True)
    # texts, examples, manifest
    cur0 = td.load_curated(tid)
    cur = dict(cur0, **TX["doc"])
    td.load_curated = lambda pid: cur
    td.package_usdz = lambda u: True
    spec2 = dict(spec, controls=controls, state=L.state, behaviors=L.beh, effects=L.eff, scenario=sc, sources=spec["sources"] + TX["sources"],
                 assumptions=[x for x in spec["assumptions"] if not TX["drop"](x)] + TX["assumptions"])
    spec2["labels"] = [x for x in spec["labels"] if x.get("text") != TX["print"]]
    spec2["parts"] = spec["parts"]
    json.dump(spec2, open(os.path.join(pkg, "spec.json"), "w"), indent=1, ensure_ascii=False)
    r = td.process(pkg)
    if not r["written"]:
        for x in r["report"]:
            if not x["ok"]:
                print("EXAMPLE", json.dumps(x, ensure_ascii=False)[:700])
        raise SystemExit("examples do not hold")
    date = datetime.datetime.now().strftime("%Y-%m-%dT%H:%M")
    a = [int(x) for x in ver0.split(".")]
    ver = f"{a[0] + 1}.0.0"                                # states and laws change: a new major version
    tv.version_of = lambda pid: (ver, date)
    tv._record_sha = lambda *k: None
    tm.write_manifest(pkg)
    t = os.path.join(pkg, "textures", "label_lcd_segments.png")
    if os.path.exists(t):
        os.remove(t)                                       # in this copy; nothing uses it now
    ok = UsdUtils.CreateNewUsdzPackage(Sdf.AssetPath(usd), usd[:-5] + ".usdz")
    rd = open(os.path.join(pkg, "README_EN.txt"), encoding="utf-8").read()
    g = lambda v: f"{v:.6g}"                              # noqa: E731
    rd = "\n".join(x for x in rd.split("\n") if TX["print"] not in x)
    rd = section(rd, "CONTROLS", "\n".join(f"* {c['id']} ({c['kind']}, label '{c['label']}'): range [{c['range'][0]}, {c['range'][1]}], default {c['default']}, moves joint {c['joint']}. {c['desc']}" for c in controls))
    rd = section(rd, "FUNCTIONAL MODEL", "\n".join([f"* state {s['id']} ({s['unit']}): {s['desc']}, starts at {g(s['init'])}" for s in L.state] + [f"* {b['target']} {'=' if b['kind'] == 'set' else 'd/dt =' if b['kind'] == 'ode' else '-> (lag, tau ' + g(b['tau']) + ' s)'} {b['expr']}   -- {b['desc']}{' (' + b['src'] + ')' if b.get('src') else ''}" for b in L.beh] + [f"* effect: {e['state']} drives {e['kind']} of {e['target']} via {e['expr']}" for e in L.eff]))
    rd = section(rd, "DEMO SCENARIO", "\n".join(f"* t={k['t']} s: {k['control']} -> {k['value']}" for k in sc))
    rd = section(rd, "ASSUMPTIONS AND ESTIMATES", "\n".join("* " + x for x in spec2["assumptions"]))
    rd = rd.rstrip() + "\n" + "\n".join(f"[{s['id']}] {s['url']} -- {s['what']}" for s in TX["sources"]) + "\n"
    open(os.path.join(pkg, "README_EN.txt"), "w", encoding="utf-8").write(rd)
    print(tid, ver0, "->", ver, "examples", r["examples"], "frames", bake["frames"], "baked", bake["baked_attributes"], "segments", len(seg), "usdz", ok)
    del tr


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--flexo", default="/Volumes/extern/luc/flexo")
    ap.add_argument("ids", nargs="*")
    a = ap.parse_args()
    sys.path[:0] = [os.path.join(a.flexo, "tools"), os.path.join(a.flexo, "fab")]
    import twin_doc                                      # noqa: E402
    lc, pz = twin_doc.load_curated, twin_doc.package_usdz
    for i in a.ids or ("casio_dw5600", "casio_f91w"):
        twin_doc.load_curated, twin_doc.package_usdz = lc, pz
        write(i, a.out, a.flexo)
