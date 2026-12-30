#!/usr/bin/env python3
"""Game Boy DMG-01: the boot picture as solid as the real one.

    fab/.venv/bin/python -B tools/gameboy_lcd.py SRC_PACKAGE OUT_PACKAGE [FLEXO]

The LCD cells left a gap of 0.05 mm (9 % of the pitch) and their darkness was applied to a linear colour, so the logo
and the black block of a console without a Game Pak looked like an olive grid. The cells now fill 98.5 % of the pitch and
the darkness is the picture's (squared: linear light), the same rule the emulated framebuffer follows afterwards.
"""
import hashlib
import json
import os
import shutil
import sys

from pxr import Gf, Usd, UsdGeom, UsdUtils, Sdf, Vt

src, out = sys.argv[1:3]
tid = "gameboy_dmg01"
shutil.copytree(src, out, ignore=shutil.ignore_patterns("*.usdz"), dirs_exist_ok=True)
usd = os.path.join(out, tid + ".usda")
st = Usd.Stage.Open(usd)
sh = f"/{tid}/Bodies/shell/"
P = lambda n: UsdGeom.Mesh(st.GetPrimAtPath(sh + n))              # noqa: E731
px = P("pxa_00_01").GetPointsAttr().Get()[0][0] - P("pxa_00_00").GetPointsAttr().Get()[0][0]
pz = P("pxa_00_00").GetPointsAttr().Get()[0][2] - P("pxa_01_00").GetPointsAttr().Get()[0][2]
n = 0
for p in st.GetPrimAtPath(sh[:-1]).GetChildren():
    if not p.GetName().startswith("pxa_"):
        continue
    a = UsdGeom.Mesh(p).GetPointsAttr()
    v = a.Get()
    lo = [min(q[i] for q in v) for i in range(3)]
    hi = [max(q[i] for q in v) for i in range(3)]
    grow = {0: (abs(px) * 0.985 - (hi[0] - lo[0])) / 2, 2: (abs(pz) * 0.985 - (hi[2] - lo[2])) / 2}
    w = []
    for q in v:
        q = Gf.Vec3f(q)
        for i, g in grow.items():
            if abs(q[i] - lo[i]) < 1e-7 and any(abs(q[k] - e[k]) < 1e-7 for k in (0, 2) for e in (lo, hi)):
                q[i] -= g
            elif abs(q[i] - hi[i]) < 1e-7:
                q[i] += g
        w.append(q)
    a.Set(Vt.Vec3fArray(w))
    UsdGeom.Mesh(p).GetExtentAttr().Set(UsdGeom.PointBased.ComputeExtent(a.Get()))
    n += 1
f = st.GetPrimAtPath(f"/{tid}/Function")
py, js = (f.GetAttribute("twin:script:" + k).Get() for k in ("python", "js"))
a0, b0 = 'r[FX_PX] = (1.0 - s["lcd_bg"]) * (1.0 - 0.82 * s["lcd_dark"])', 'r[FX_PX] = ((1.0 - s["lcd_bg"]) * (1.0 - (0.82 * s["lcd_dark"])));'
assert py.count(a0) == 1 and js.count(b0) == 1
py = py.replace(a0, a0 + '\n    r[FX_PX] = r[FX_PX] * r[FX_PX]')
js = js.replace(b0, b0 + '\n  r[FX_PX] = (r[FX_PX] * r[FX_PX]);')
f.GetAttribute("twin:script:python").Set(py)
f.GetAttribute("twin:script:js").Set(js)
f.GetAttribute("twin:script:sha256").Set(hashlib.sha256((py + "\n" + js).encode()).hexdigest())
old, new = "1 - 0.82 * x", "(1 - 0.82 * x) * (1 - 0.82 * x)"
for e in st.GetPrimAtPath(f"/{tid}/Function/Effects").GetChildren():
    if e.GetName() == "e0_color_lcd_px":
        e.GetAttribute("fab:expr").Set(new)
        v = e.GetAttribute("fab:value")
        if v:
            for t in v.GetTimeSamples():
                v.Set(v.Get(t) ** 2, t)
for k in ("laws", "howto"):
    a = f.GetAttribute("twin:doc:" + k)
    if a and old in a.Get():
        a.Set(a.Get().replace(old, new))
# the package's own version stamp: flexo's rule (twin_version.content_sha), 1.x.y -> 1.x.y+1
if len(sys.argv) > 3:
    sys.path.insert(0, os.path.join(sys.argv[3], "tools"))
    import twin_version as tv
    v = f.GetAttribute("twin:version").Get()
    nv = ".".join(v.split(".")[:2] + [str(int(v.split(".")[2]) + 1)])
    f.GetAttribute("twin:version").Set(nv)
    f.GetAttribute("twin:content_sha256").Set(tv.content_sha(st.GetRootLayer()))
    print(v, "->", nv)
st.GetRootLayer().Save()
s = json.load(open(os.path.join(out, "spec.json"), encoding="utf-8"))
s["effects"][0]["expr"] = new
json.dump(s, open(os.path.join(out, "spec.json"), "w"), indent=1, ensure_ascii=False)
r = open(os.path.join(out, "README_EN.txt"), encoding="utf-8").read()
open(os.path.join(out, "README_EN.txt"), "w", encoding="utf-8").write(r.replace(old, new))
print(n, "cells; usdz", UsdUtils.CreateNewUsdzPackage(Sdf.AssetPath(usd), usd[:-5] + ".usdz"))
