"""Braun ET66: lay each key legend onto its domed cap (instead of a flat card in front of it) and make the strokes bolder.

Usage: python3 tools/et66_labels.py <copy of package/braun_et66>   (needs numpy and Pillow; edits it in place; run it once, on a fresh copy).
The published package has this applied; the one in flexo does not, so a rebuild there needs it again. Rebuild the .usdz after.
"""
import re, sys, numpy as np
from PIL import Image, ImageFilter
D = sys.argv[1]; F = f"{D}/braun_et66.usda"
s = open(F).read()
if "fab:conform" in s: sys.exit("already applied")
def nums(t): return [tuple(map(float, x)) for x in re.findall(r'\(([-\d.e]+), ([-\d.e]+), ([-\d.e]+)\)', t)]
def cap_tris(key):
    i = s.index(f'def Mesh "{key}_cap"'); j = s.index(f'def Xform "{key}_cap_labels"'); b = s[i:j]
    P = np.array(nums(re.search(r'point3f\[\] points = \[(.*?)\]\n', b, re.S).group(1)))
    C = list(map(int, re.search(r'int\[\] faceVertexCounts = \[(.*?)\]', b, re.S).group(1).split(',')))
    I = list(map(int, re.search(r'int\[\] faceVertexIndices = \[(.*?)\]', b, re.S).group(1).split(',')))
    T, k = [], 0
    for c in C:
        f = I[k:k + c]; k += c
        for q in range(1, c - 1): T.append((f[0], f[q], f[q + 1]))
    return P[np.array(T)]
def front_y(tris, x, z):
    a, b, c = tris[:, 0], tris[:, 1], tris[:, 2]
    v0 = c[:, [0, 2]] - a[:, [0, 2]]; v1 = b[:, [0, 2]] - a[:, [0, 2]]; v2 = np.array([x, z]) - a[:, [0, 2]]
    d00 = (v0 * v0).sum(1); d01 = (v0 * v1).sum(1); d11 = (v1 * v1).sum(1); d02 = (v0 * v2).sum(1); d12 = (v1 * v2).sum(1)
    den = d00 * d11 - d01 * d01; ok = np.abs(den) > 1e-20; den[~ok] = 1
    u = (d11 * d02 - d01 * d12) / den; v = (d00 * d12 - d01 * d02) / den
    m = ok & (u >= -1e-9) & (v >= -1e-9) & (u + v <= 1 + 1e-9)
    if not m.any(): return None
    y = a[m, 1] + u[m] * (c[m, 1] - a[m, 1]) + v[m] * (b[m, 1] - a[m, 1])
    return y.min()                       # the face looking at -y
NX, NZ, LIFT = 12, 16, 0.00002            # 20 µm over the surface: printed on it, no z-fighting
out, done = s, 0
jobs = []                                 # every piece of every legend ("+/-" has three), each a hair above the one before
for m in re.finditer(r'def Xform "(\w+)_cap_labels"', s):
    x1 = s.find('def Xform "', m.end()); x1 = len(s) if x1 < 0 else x1
    jobs += [(m.group(1), m.start() + p.start(), n) for n, p in enumerate(re.finditer(r'def Mesh "lg_', s[m.start():x1]))]
for key, b0, n in jobs:
    tris = cap_tris(key); lift = LIFT + n * 0.00001
    b1 = s.index('def Material', b0); blk = s[b0:b1]
    pts = nums(re.search(r'point3f\[\] points = \[(.*?)\]\n', blk, re.S).group(1))
    x0, x1 = min(p[0] for p in pts), max(p[0] for p in pts); z0, z1 = min(p[2] for p in pts), max(p[2] for p in pts)
    G = np.zeros((NZ + 1, NX + 1, 3)); UV = []
    for j in range(NZ + 1):
        for i in range(NX + 1):
            x = x0 + (x1 - x0) * i / NX; z = z0 + (z1 - z0) * j / NZ
            y = front_y(tris, x, z); y = (pts[0][1] if y is None else y) - lift
            G[j, i] = (x, y, z); UV.append((i / NX, j / NZ))
    # normals from the grid
    gx = np.gradient(G, axis=1); gz = np.gradient(G, axis=0); N = np.cross(gx, gz)
    N /= np.linalg.norm(N, axis=2, keepdims=True); N[N[..., 1] > 0] *= -1
    P = G.reshape(-1, 3); N = N.reshape(-1, 3)
    faces = [(j * (NX + 1) + i, j * (NX + 1) + i + 1, (j + 1) * (NX + 1) + i + 1, (j + 1) * (NX + 1) + i) for j in range(NZ) for i in range(NX)]
    f3 = lambda a: "[" + ", ".join(f"({x:.7g}, {y:.7g}, {z:.7g})" for x, y, z in a) + "]"
    nb = blk
    nb = re.sub(r'float3\[\] extent = \[.*?\]', f"float3[] extent = [({P[:,0].min():.7g}, {P[:,1].min():.7g}, {P[:,2].min():.7g}), ({P[:,0].max():.7g}, {P[:,1].max():.7g}, {P[:,2].max():.7g})]", nb, count=1)
    nb = re.sub(r'int\[\] faceVertexCounts = \[.*?\]', "int[] faceVertexCounts = [" + ", ".join(["4"] * len(faces)) + "]", nb, count=1)
    nb = re.sub(r'int\[\] faceVertexIndices = \[.*?\]', "int[] faceVertexIndices = [" + ", ".join(str(v) for f in faces for v in f) + "]", nb, count=1)
    nb = re.sub(r'normal3f\[\] normals = \[.*?\]', "normal3f[] normals = " + f3(N), nb, count=1, flags=re.S)
    nb = re.sub(r'point3f\[\] points = \[.*?\]\n', "point3f[] points = " + f3(P) + "\n", nb, count=1, flags=re.S)
    nb = re.sub(r'texCoord2f\[\] primvars:st = \[.*?\]', "texCoord2f[] primvars:st = [" + ", ".join(f"({u:.6g}, {v:.6g})" for u, v in UV) + "]", nb, count=1)
    nb = nb.replace('custom string fab:labelKind = "print"', 'custom string fab:labelKind = "print"\n                    custom string fab:conform = "on the cap surface, +20 um"', 1)
    out = out.replace(blk, nb, 1); done += 1
    # bolder strokes: grow the glyph's alpha by about one stroke-width fifth
    tex = re.search(r'@(textures/label_lg_[^@]*)@', s[b0:b0 + 4000]).group(1)
    im = Image.open(f"{D}/{tex}").convert("RGBA"); r, g, bl, a = im.split()
    a2 = a.filter(ImageFilter.MaxFilter(3)); rgb = Image.merge("RGB", (r, g, bl))
    # colour of the grown rim: the glyph's own colour
    px = np.array(im); ink = px[px[..., 3] > 200][:, :3].mean(0).astype(np.uint8) if (px[..., 3] > 200).any() else np.array([255, 255, 255], np.uint8)
    base = np.array(rgb); grown = (np.array(a2) > 0) & (px[..., 3] < 200); base[grown] = ink
    Image.merge("RGBA", (*Image.fromarray(base).split(), a2)).save(f"{D}/{tex}")
open(F, "w").write(out); print("labels conformed:", done)
