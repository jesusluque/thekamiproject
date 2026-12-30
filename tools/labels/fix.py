"""Correct the printed and moulded texts of Kami packages that were wrong on their parts.

    python fix.py <packages> <out> [--tools DIR] [id ...]

Reads each package of FIXES from <packages> (never writes there) and writes the corrected package to <out>/<id>:
usda, usdz, spec.json, README and a new patch version. Needs pxr, numpy and Pillow (macOS fonts).
Sizes are millimetres in the label's own frame: x to the reader's right, y up.
"""
import json, os, re, shutil, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from pxr import Gf, Sdf, Usd, UsdGeom, UsdShade, UsdUtils, Vt
import plate_jvc

HEL = "/System/Library/Fonts/Helvetica.ttc"
unit = lambda v: np.asarray(v, float) / np.linalg.norm(v)
key = lambda s: re.sub(r"[.\-]", "_", s)


class Label:
    "one label: its line in spec.json and its mesh, in world millimetres"
    def __init__(s, pk, d, prim):
        s.pk, s.d, s.prim, s.g = pk, d, prim, UsdGeom.Mesh(prim)
        s.M = np.array(UsdGeom.XformCache().GetLocalToWorldTransform(prim))
        s.p = s.world(s.g.GetPointsAttr().Get())
        s.frame()

    def world(s, q):
        q = np.asarray(q, float)
        return (np.c_[q, np.ones(len(q))] @ s.M)[:, :3] * 1000

    def frame(s):
        s.c, s.n = np.array(s.d["pos"], float), unit(s.d["normal"])
        u = np.array(s.d["up"], float)
        s.u = unit(u - s.n * (u @ s.n))
        s.r = np.cross(s.u, s.n)

    def put(s, p=None, turn=None):
        "store points, extent, normals (turned by a 3x3 matrix) and the line in spec.json"
        if p is not None:
            s.p = p
        q = (np.c_[s.p / 1000, np.ones(len(s.p))] @ np.linalg.inv(s.M))[:, :3]
        s.g.GetPointsAttr().Set(Vt.Vec3fArray.FromNumpy(q.astype(np.float32)))
        s.g.GetExtentAttr().Set([Gf.Vec3f(*map(float, q.min(0))), Gf.Vec3f(*map(float, q.max(0)))])
        if turn is not None:
            n = np.array(s.g.GetNormalsAttr().Get(), float)
            s.g.GetNormalsAttr().Set(Vt.Vec3fArray.FromNumpy((n @ s.M[:3, :3] @ turn.T @ np.linalg.inv(s.M[:3, :3])).astype(np.float32)))
        s.d["pos"] = [round(float(v), 3) for v in s.c]
        s.frame()

    def move(s, x=0., y=0., z=0.):
        v = s.r * x + s.u * y + s.n * z
        s.c = s.c + v
        s.put(s.p + v)

    def scale(s, x, y=None):
        y = x if y is None else y
        a = s.p - s.c
        s.p = s.p + np.outer(a @ s.r, s.r) * (x - 1) + np.outer(a @ s.u, s.u) * (y - 1)
        s.d["height"] = round(s.d["height"] * y, 3)
        k = s.prim.GetAttribute("fab:decalSize")
        if k and k.Get():
            k.Set(Gf.Vec2f(k.Get()[0] * x, k.Get()[1] * y))
        s.put()

    def turn(s, axis, o, a):
        "rotate by a radians about the axis through o"
        R = rot(axis, a)
        s.c = o + R @ (s.c - o)
        s.d["up"] = [round(float(v), 5) for v in R @ s.u]
        s.d["normal"] = [round(float(v), 5) for v in R @ s.n]
        s.put(o + (s.p - o) @ R.T, R)

    def texture(s):
        m = UsdShade.MaterialBindingAPI(s.prim).ComputeBoundMaterial()[0]
        for c in Usd.PrimRange(m.GetPrim()) if m else []:
            a = c.GetAttribute("inputs:file")
            if a and a.Get():
                return a

    def ink(s):
        "outline of what is really printed: points in the label's own frame"
        a = s.texture()
        p = s.p
        if a:
            im = np.array(Image.open(os.path.join(s.pk.dir, a.Get().path)).convert("RGBA"))[..., 3] > 110
            if im.any():
                y, x = np.nonzero(im)
                uv = np.array(UsdGeom.PrimvarsAPI(s.prim).GetPrimvar("st").ComputeFlattened(), float)
                ix = np.array(s.g.GetFaceVertexIndicesAttr().Get())
                q = np.zeros((len(p), 2)); q[ix if len(uv) == len(ix) else np.arange(len(p))] = uv
                S = np.linalg.lstsq(np.c_[q, np.ones(len(q))], p, rcond=None)[0]
                p = np.c_[(x + .5) / im.shape[1], 1 - (y + .5) / im.shape[0], np.ones(len(x))] @ S
        a = p - s.c
        return np.c_[a @ s.r, a @ s.u, a @ s.n]

    def flat(s, z=.05):
        "a print cut in outline that had been bent to another surface: back to its plane"
        s.put(s.p - np.outer((s.p - s.c) @ s.n - z, s.n))
        a = s.g.GetNormalsAttr()
        a.Set(Vt.Vec3fArray.FromNumpy(np.tile(unit(s.n @ np.linalg.inv(s.M[:3, :3])), (len(a.Get()), 1)).astype(np.float32)))

    def relay(s, *parts, gap=.05, x=0., y=0., top=False):
        "lay the print again as a fine sheet: flat on its plane, or following the surface of the given parts"
        s.c = s.c + s.r * x + s.u * y
        w, h = s.prim.GetAttribute("fab:decalSize").Get()
        nx, ny = max(2, int(np.ceil(w / .8))), max(2, int(np.ceil(h / .8)))
        gx, gy = np.meshgrid(np.linspace(-w / 2, w / 2, nx + 1), np.linspace(-h / 2, h / 2, ny + 1))
        z = np.zeros(gx.shape)
        if parts:
            z = s.pk.depth(s, parts, gx, gy) + gap
            if top:                                         # over the ribs of a knurl, not down into them
                z[:] = z.max()
        p = s.c + gx.reshape(-1, 1) * s.r + gy.reshape(-1, 1) * s.u + z.reshape(-1, 1) * s.n
        ty, tx = np.gradient(z, h / ny, w / nx)
        n = s.n - tx.reshape(-1, 1) * s.r - ty.reshape(-1, 1) * s.u
        n = (n / np.linalg.norm(n, axis=1)[:, None]) @ np.linalg.inv(s.M[:3, :3])
        i = np.arange(ny * (nx + 1)).reshape(ny, nx + 1)[:, :-1].ravel()
        f = np.c_[i, i + 1, i + nx + 2, i + nx + 1]
        s.g.GetFaceVertexCountsAttr().Set(Vt.IntArray([4] * len(f)))
        s.g.GetFaceVertexIndicesAttr().Set(Vt.IntArray.FromNumpy(f.ravel().astype(np.int32)))
        s.g.GetNormalsAttr().Set(Vt.Vec3fArray.FromNumpy(n.astype(np.float32)))
        s.g.SetNormalsInterpolation("vertex")
        st = UsdGeom.PrimvarsAPI(s.prim).CreatePrimvar("st", Sdf.ValueTypeNames.TexCoord2fArray, "vertex")
        st.BlockIndices() if st.IsIndexed() else None
        st.Set(Vt.Vec2fArray.FromNumpy(np.c_[(gx / w + .5).ravel(), (gy / h + .5).ravel()].astype(np.float32)))
        s.put(p)


    def aim(s, w):
        "turn the print on its own plane until its line runs along w"
        w = unit(np.asarray(w, float) - s.n * (np.asarray(w, float) @ s.n))
        s.turn(s.n, s.c, np.arctan2(np.cross(s.r, w) @ s.n, s.r @ w))

    def lines(s, rows, w, h, bg=None, px=24, radius=1.):
        "print again as w x h mm: rows of (text, cap height mm, bold), centred"
        k = px * 2
        ink = tuple(int(s.d["color"][i:i + 2], 16) for i in (1, 3, 5))
        back = tuple(int(bg[i:i + 2], 16) for i in (1, 3, 5)) if bg else ink
        im = Image.new("RGBA", (round(w * k), round(h * k)), back + (0,))
        d = ImageDraw.Draw(im)
        if bg:
            d.rounded_rectangle((0, 0, im.width - 1, im.height - 1), radius * k, fill=back + (255,))
        gap = (h - sum(c for _, c, _ in rows)) / (len(rows) + 1) if bg else .5 * rows[0][1]
        y = gap if bg else (h - sum(c for _, c, _ in rows) - gap * (len(rows) - 1)) / 2
        for x, c, b in rows:
            f = ImageFont.truetype(HEL, round(c * k / .72), index=b)
            m = Image.new("L", im.size)
            ImageDraw.Draw(m).text((im.width / 2, (y + c) * k), x, font=f, fill=255, anchor="ms")
            assert f.getlength(x) < im.width * .98, (x, f.getlength(x) / k, w)
            im.paste(Image.new("RGBA", im.size, ink + (255,)), (0, 0), m)
            y += c + gap
        im = im.resize((im.width // 2, im.height // 2), Image.LANCZOS)
        im.save(os.path.join(s.pk.dir, s.texture().Get().path), optimize=True)
        s.prim.GetAttribute("fab:decalSize").Set(Gf.Vec2f(w, h))
        if "size" in s.d:
            s.d["size"] = [w, h]
        s.d["lines"] = [x for x, _, _ in rows]
        s.relay()


def rot(axis, a):
    k = unit(axis)
    K = np.array([[0, -k[2], k[1]], [k[2], 0, -k[0]], [-k[1], k[0], 0]])
    return np.eye(3) + np.sin(a) * K + (1 - np.cos(a)) * K @ K


def inkx(f, c):
    "left and right of the ink of a letter from its origin (getbbox gives the advance)"
    m = Image.new("L", (3000, 2000))
    ImageDraw.Draw(m).text((1000, 1500), c, font=f, fill=255, anchor="ls")
    b = m.getbbox()
    return b[0] - 1000, b[2] - 1000


class Package:
    def __init__(s, src, out, tid):
        s.id, s.dir = tid, os.path.join(out, tid)
        shutil.copytree(os.path.join(src, tid), s.dir, ignore=shutil.ignore_patterns("*.usdz"), dirs_exist_ok=True)
        s.usd = os.path.join(s.dir, tid + ".usda")
        s.stage = Usd.Stage.Open(s.usd)
        s.spec = json.load(open(os.path.join(s.dir, "spec.json"), encoding="utf-8"))
        meshes = [p for p in s.stage.Traverse() if p.IsA(UsdGeom.Mesh)]
        s.parts = {p.GetName(): p for p in meshes if "_labels/" not in str(p.GetPath())}
        at = {p.GetName(): p for p in meshes if p.HasAttribute("fab:text")}
        s.labels = {d["id"]: Label(s, d, at[key(d["id"])]) for d in s.spec["labels"] if key(d["id"]) in at}

    def find(s, rx):
        r = [l for k, l in s.labels.items() if re.fullmatch(rx, k)]
        assert r, (s.id, rx)
        return r

    def tris(s, name):
        g = UsdGeom.Mesh(s.parts[name])
        q = np.array(g.GetPointsAttr().Get(), float)
        q = (np.c_[q, np.ones(len(q))] @ np.array(UsdGeom.XformCache().GetLocalToWorldTransform(s.parts[name])))[:, :3] * 1000
        i, o = np.array(g.GetFaceVertexIndicesAttr().Get()), 0
        f = []
        for m in g.GetFaceVertexCountsAttr().Get():
            f += [(i[o], i[o + j], i[o + j + 1]) for j in range(1, m - 1)]
            o += m
        return q[np.array(f)]

    def depth(s, l, parts, gx, gy):
        "height of the visible surface over the label's plane at each point of the grid"
        T = np.concatenate([s.tris(p) for p in parts]) - l.c
        T = np.stack([T @ l.r, T @ l.u, T @ l.n], -1)
        A, B, C = T[:, 0], T[:, 1], T[:, 2]
        d = (B[:, 0] - A[:, 0]) * (C[:, 1] - A[:, 1]) - (C[:, 0] - A[:, 0]) * (B[:, 1] - A[:, 1])
        k = d > 1e-9                                        # only faces that look at the reader
        A, B, C, d = A[k], B[k], C[k], d[k]
        z = np.full(gx.size, np.nan)
        for i, (x, y) in enumerate(zip(gx.ravel(), gy.ravel())):
            v = ((x - A[:, 0]) * (C[:, 1] - A[:, 1]) - (C[:, 0] - A[:, 0]) * (y - A[:, 1])) / d
            w = ((B[:, 0] - A[:, 0]) * (y - A[:, 1]) - (x - A[:, 0]) * (B[:, 1] - A[:, 1])) / d
            t = (v >= -1e-6) & (w >= -1e-6) & (v + w <= 1 + 1e-6)
            if t.any():
                z[i] = (A[:, 2] + v * (B[:, 2] - A[:, 2]) + w * (C[:, 2] - A[:, 2]))[t].max()
        ok = ~np.isnan(z)
        assert ok.mean() > .7, (s.id, l.d["id"], "no surface under", 1 - ok.mean())
        for i in np.nonzero(~ok)[0]:                        # margins without ink past the edge: nearest height
            j = np.argmin((gx.ravel()[ok] - gx.ravel()[i]) ** 2 + (gy.ravel()[ok] - gy.ravel()[i]) ** 2)
            z[i] = z[ok][j]
        return z.reshape(gx.shape)

    def arc(s, prefix, font=0):
        """letters one by one round a ring: give every pair the gap its font has, and put all on one height.
        A jump in the numbers of the letters is a space between words."""
        L = sorted(((int(re.sub(r"\D", "", k[len(prefix):])), l) for k, l in s.labels.items() if re.fullmatch(re.escape(prefix) + r"\d+", k)), key=lambda t: t[0])
        N, L = [a for a, _ in L], [b for _, b in L]
        ax = unit(sum(l.n for l in L))
        I = np.eye(3) - np.outer(ax, ax)
        A = sum(I - np.outer(l.u, l.u) for l in L) + np.outer(ax, ax)
        o = np.linalg.solve(A, sum((I - np.outer(l.u, l.u)) @ l.c for l in L) + np.outer(ax, ax) @ L[0].c)
        low = min((l.p @ ax).min() for l in L)
        f = ImageFont.truetype(HEL, 1000, index=font)
        cap = -f.getbbox("H", anchor="ls")[1]
        for l in L:
            l.move(z=low - (l.p @ ax).min())
        ink = [l.ink() for l in L]
        capmm = np.median([np.ptp(i[:, 1]) / ((b := f.getbbox(l.d["text"], anchor="ls"))[3] - b[1]) for i, l in zip(ink, L)]) * cap
        outward = np.sign((L[0].c - o) @ L[0].u)
        x = [0.]
        for a in range(len(L) - 1):
            p, q = L[a].d["text"], L[a + 1].d["text"]
            t = p + (" " * (N[a + 1] - N[a] - 1)) + q
            g = f.getlength(t) - f.getlength(q) + inkx(f, q)[0] - inkx(f, p)[1]
            x.append(x[-1] + ink[a][:, 0].max() + g / cap * capmm - ink[a + 1][:, 0].min())
        # letters stand closer on the side of the centre: measure along that side
        side = np.median([i[:, 1].min() if outward > 0 else -i[:, 1].max() for i in ink])
        R = np.median([np.linalg.norm(l.c - o) for l in L]) + side
        want = np.array(x) / R * -outward
        ref = L[0].c - o
        def ang(v):
            return np.arctan2(np.cross(ref, v) @ ax, ref @ v)
        now = np.unwrap([ang(l.c - o) for l in L])
        want += (now[0] + now[-1]) / 2 - (want[0] + want[-1]) / 2
        for l, a, b in zip(L, now, want):
            l.turn(ax, o, b - a)
        return np.degrees(np.abs(want - now)).max()

    def base(s, prefix, font=HEL, index=0):
        "letters one by one that were centred on their own ink (e, commas and hyphens too high): back on the common line"
        L = [l for k, l in s.labels.items() if re.fullmatch(re.escape(prefix) + r"\d+", k)]
        f = ImageFont.truetype(font, 1000, index=index)
        box = []
        for l in L:
            m = Image.new("L", (3000, 2500))
            ImageDraw.Draw(m).text((800, 1500), l.d["text"], font=f, fill=255, anchor="ls")
            b = m.getbbox()
            box.append((1500 - b[3], 1500 - b[1]))          # bottom and top over the line
        ax, o = unit(sum(l.n for l in L)), np.zeros(3)
        if min(l.u @ L[0].u for l in L) < .9999:            # round a ring: heights count from its centre
            I = np.eye(3) - np.outer(ax, ax)
            A = sum(I - np.outer(l.u, l.u) for l in L) + np.outer(ax, ax)
            o = np.linalg.solve(A, sum((I - np.outer(l.u, l.u)) @ l.c for l in L) + np.outer(ax, ax) @ L[0].c)
        ink = [l.ink()[:, 1] + (l.c - o) @ l.u for l in L]
        k = np.median([np.ptp(i) / (b[1] - b[0]) for i, b in zip(ink, box) if b[1] - b[0] > 400])
        d = np.array([i.min() - b[0] * k for i, b in zip(ink, box)])
        want = np.median([v for v, b in zip(d, box) if b[1] - b[0] > 650] or d)
        for l, v in zip(L, d):
            l.move(y=want - v)
        return dict(zip((l.d["text"] for l in L), np.round((d - want) / (1000 * k), 3)))

    def panel(s, rx, panel, *over, margin=1.6):
        "lines of a data panel: one size that fits its width, stacked in what the objects on the panel leave free"
        L = s.find(rx)
        P = s.tris(panel).reshape(-1, 3) - L[0].c
        x, y = P @ L[0].r, P @ L[0].u
        top, low = y.max() - margin, y.min() + margin
        for o in over:
            q = s.tris(o).reshape(-1, 3) - L[0].c
            low = max(low, (q @ L[0].u).max() + margin)
        I = [l.ink() for l in L]
        w = min((x.max() - margin) / I[i][:, 0].max() for i in range(len(L)))
        k = [min(1, (x.max() - margin) / i[:, 0].max()) for i in I]
        h = [np.ptp(i[:, 1]) * j for i, j in zip(I, k)]
        gap = .55 * np.mean(h)
        f = min(1, (top - low) / (sum(h) + gap * (len(L) - 1)))
        used = (sum(h) + gap * (len(L) - 1)) * f
        at = top - max(0, (top - low - used) / 2 if over else min(2.5, top - low - used))
        y0 = L[0].c.copy()
        for l, i, j, a in zip(L, I, k, h):
            l.scale(j * f)
            l.move(y=at - a * f / 2 - (l.c - y0) @ l.u - (i[:, 1].max() + i[:, 1].min()) / 2 * j * f)
            at -= (a + gap) * f

    def column(s, rx, panel, cell, margin=1.6):
        "lines of a data panel whose middle is hidden by what lies on it: up the free strip at the left"
        L = s.find(rx)
        x = lambda p: (s.tris(p).reshape(-1, 3) - L[0].c) @ L[0].r
        y = (s.tris(panel).reshape(-1, 3) - L[0].c) @ L[0].u
        o, r, u = L[0].c.copy(), L[0].r.copy(), L[0].u.copy()
        a, b = x(panel).min() + margin, x(cell).min() - margin
        I = [l.ink() for l in L]
        h = [np.ptp(i[:, 1]) for i in I]
        gap = .5 * np.mean(h)
        f = min(1, (b - a) / (sum(h) + gap * (len(L) - 1)), (np.ptp(y) - 2 * margin) / max(np.ptp(i[:, 0]) for i in I))
        at = (a + b) / 2 - (sum(h) + gap * (len(L) - 1)) * f / 2
        for l, i, v in zip(L, I, h):
            l.scale(f)
            l.aim(u)
            mid = (i[:, 1].max() + i[:, 1].min()) / 2 * f       # the print now looks up: its height runs along r
            l.move(*[(o + r * (at + v * f / 2 + mid) + u * ((y.max() + y.min()) / 2) - l.c) @ w for w in (l.r, l.u)])
            at += (v + gap) * f

    def lift(s, part, v, *labels):
        "two surfaces in one plane flicker: bring the one that must be seen forward, with its prints"
        s.shape(part, lambda q: q + v)
        for k in labels:
            l = s.labels[k]
            l.move(*[np.asarray(v, float) @ w for w in (l.r, l.u, l.n)])

    def window(s, l, radius, *parts):
        "open a round hole in the parts that cover a label, along its normal"
        k = 32
        a = np.arange(k) * 2 * np.pi / k
        edge = np.c_[np.cos(a), np.sin(a)] * radius
        for name in parts:
            g = UsdGeom.Mesh(s.parts[name])
            M = np.array(UsdGeom.XformCache().GetLocalToWorldTransform(s.parts[name]))
            P = np.array(g.GetPointsAttr().Get(), float)
            W = (np.c_[P, np.ones(len(P))] @ M)[:, :3] * 1000 - l.c
            Q = np.c_[W @ l.r, W @ l.u]
            idx, cnt = np.array(g.GetFaceVertexIndicesAttr().Get()), np.array(g.GetFaceVertexCountsAttr().Get())
            pv = UsdGeom.PrimvarsAPI(s.parts[name]).GetPrimvar("st")
            data = {}                                       # per corner: normals, st
            for key_, val, itp in (("n", g.GetNormalsAttr().Get(), g.GetNormalsInterpolation()),
                                   ("st", pv.ComputeFlattened() if pv and pv.HasValue() else None, pv.GetInterpolation() if pv else None)):
                if val is not None and len(val):
                    v = np.array(val, float)
                    data[key_] = v[idx] if len(v) == len(P) and itp in ("vertex", "varying") else v
                    assert len(data[key_]) == len(idx), (name, key_, itp)
            pts, oi, oc, od, o, new = [P], [], [], {q: [] for q in data}, 0, len(P)
            hole = 0
            for m in cnt:
                c = np.arange(o, o + m)
                o += m
                q = Q[idx[c]]
                if (q.min(0) > radius).any() or (q.max(0) < -radius).any() or abs(W[idx[c]] @ l.n).min() > 6:
                    oi += list(idx[c]); oc.append(m)
                    for d in data:
                        od[d].append(data[d][c])
                    continue
                for j in range(1, m - 1):
                    tri = c[[0, j, j + 1]]
                    # each corner: 2D place + weights of the three corners
                    left = [np.r_[Q[idx[tri[e]]], np.eye(3)[e]] for e in range(3)]
                    out = []
                    for e in range(k):
                        p0, p1 = edge[e], edge[(e + 1) % k]
                        side = lambda v: (p1[0] - p0[0]) * (v[1] - p0[1]) - (p1[1] - p0[1]) * (v[0] - p0[0])
                        ins, ext = [], []
                        for h, v in enumerate(left):
                            w = left[(h + 1) % len(left)]
                            a_, b_ = side(v), side(w)
                            (ins if a_ >= 0 else ext).append(v)
                            if a_ * b_ < 0:
                                x = v + (w - v) * a_ / (a_ - b_)
                                ins.append(x); ext.append(x)
                        if len(ext) > 2:
                            out.append(ext)
                        left = ins
                        if len(left) < 3:
                            break
                    hole += len(left) > 2
                    for poly in out:
                        w = np.array(poly)[:, 2:]
                        pts.append(w @ P[idx[tri]])
                        oi += list(range(new, new + len(w))); oc.append(len(w)); new += len(w)
                        for d in data:
                            od[d].append(w @ data[d][tri])
            assert hole, (s.id, name, "nothing to open")
            g.GetPointsAttr().Set(Vt.Vec3fArray.FromNumpy(np.concatenate(pts).astype(np.float32)))
            g.GetFaceVertexIndicesAttr().Set(Vt.IntArray(list(map(int, oi))))
            g.GetFaceVertexCountsAttr().Set(Vt.IntArray(list(map(int, oc))))
            if "n" in od:
                n = np.concatenate(od["n"])
                g.GetNormalsAttr().Set(Vt.Vec3fArray.FromNumpy((n / np.maximum(np.linalg.norm(n, axis=1), 1e-9)[:, None]).astype(np.float32)))
                g.SetNormalsInterpolation("faceVarying")
            if "st" in od:
                x = UsdGeom.PrimvarsAPI(s.parts[name]).CreatePrimvar("st", Sdf.ValueTypeNames.TexCoord2fArray, "faceVarying")
                x.BlockIndices() if x.IsIndexed() else None
                x.Set(Vt.Vec2fArray.FromNumpy(np.concatenate(od["st"]).astype(np.float32)))

    def shape(s, part, fn):
        "change the points of a part, in world millimetres"
        g = UsdGeom.Mesh(s.parts[part])
        M = np.array(UsdGeom.XformCache().GetLocalToWorldTransform(s.parts[part]))
        q = np.array(g.GetPointsAttr().Get(), float)
        w = fn((np.c_[q, np.ones(len(q))] @ M)[:, :3] * 1000)
        q = (np.c_[w / 1000, np.ones(len(w))] @ np.linalg.inv(M))[:, :3]
        g.GetPointsAttr().Set(Vt.Vec3fArray.FromNumpy(q.astype(np.float32)))
        g.GetExtentAttr().Set([Gf.Vec3f(*map(float, q.min(0))), Gf.Vec3f(*map(float, q.max(0)))])

    def clear(s, part, opacity=.1):
        "a window pane that was modelled as a black solid: its own clear material"
        prim, layer = s.parts[part], s.stage.GetRootLayer()
        old = UsdShade.MaterialBindingAPI(prim).ComputeBoundMaterial()[0].GetPath()
        new = old.ReplaceName(old.name + "_window")
        Sdf.CopySpec(layer, old, layer, new)
        for c in Usd.PrimRange(s.stage.GetPrimAtPath(new)):
            for n, v in (("diffuseColor", Gf.Vec3f(.9, .93, .95)), ("opacity", opacity), ("metallic", 0.), ("roughness", .05)):
                a = c.GetAttribute("inputs:" + n)
                if a or c.GetAttribute("info:id").Get() == "UsdPreviewSurface":
                    (a or c.CreateAttribute("inputs:" + n, Sdf.ValueTypeNames.Color3f if n == "diffuseColor" else Sdf.ValueTypeNames.Float)).Set(v)
        UsdShade.MaterialBindingAPI(prim).Bind(UsdShade.Material(s.stage.GetPrimAtPath(new)))

    def paint(s, rx, fn):
        for l in s.find(rx):
            f = os.path.join(s.dir, l.texture().Get().path)
            fn(Image.open(f).convert("RGBA")).save(f, optimize=True)

    def save(s, tools):
        layer = s.stage.GetRootLayer()
        sys.path.insert(0, tools)
        import twin_version as tv
        f = next(p for p in s.stage.Traverse() if p.HasAttribute("twin:version"))
        v = f.GetAttribute("twin:version").Get().split(".")
        nv = ".".join(v[:2] + [str(int(v[2]) + 1)])
        f.GetAttribute("twin:version").Set(nv)
        f.GetAttribute("twin:content_sha256").Set(tv.content_sha(layer))
        layer.Save()
        json.dump(s.spec, open(os.path.join(s.dir, "spec.json"), "w", encoding="utf-8"), indent=1, ensure_ascii=False)
        r = os.path.join(s.dir, "README_EN.txt")
        if os.path.exists(r):
            t = open(r, encoding="utf-8").read()
            open(r, "w", encoding="utf-8").write(t.replace(".".join(v), nv))
        assert UsdUtils.CreateNewUsdzPackage(Sdf.AssetPath(s.usd), s.usd[:-5] + ".usdz")
        print(s.id, ".".join(v), "->", nv, flush=True)


def jvc(p):
    "the 21 loose lines of the rating plate become one print, drawn after the photograph"
    first, L = p.labels["plate_0"], [l for k, l in p.labels.items() if k.startswith("plate_")]
    layer, old = p.stage.GetRootLayer(), first.prim.GetPath()
    new = old.GetParentPath().AppendChild("plate_print")
    q = p.tris("rating_plate").reshape(-1, 3)
    w, h = np.ptp(q @ first.r), np.ptp(q @ first.u)
    mat = UsdShade.MaterialBindingAPI(first.prim).ComputeBoundMaterial()[0].GetPath()
    M = Sdf.Path(str(mat).replace("plate_0", "plate_print"))
    Sdf.CopySpec(layer, old, layer, new)
    Sdf.CopySpec(layer, mat, layer, M)
    for l in L:
        m = UsdShade.MaterialBindingAPI(l.prim).ComputeBoundMaterial()[0].GetPath()
        f = os.path.join(p.dir, l.texture().Get().path)
        p.stage.RemovePrim(l.prim.GetPath()); p.stage.RemovePrim(m)
        os.remove(f)
    prim = p.stage.GetPrimAtPath(new)
    UsdShade.MaterialBindingAPI(prim).Bind(UsdShade.Material(p.stage.GetPrimAtPath(M)))
    d = dict(first.d, id="plate_print", text=plate_jvc.TEXT, font="Helvetica Neue Condensed Bold", height=round(float(h), 3),
             color="#e8ece4", pos=[float(v) for v in (q.min(0) + q.max(0)) / 2], logo_png="textures/label_plate_print.png")
    d["pos"] = [round(float(v), 3) for v in np.array(d["pos"]) + first.n * ((q @ first.n).max() - np.array(d["pos"]) @ first.n + .05)]
    prim.GetAttribute("fab:text").Set(plate_jvc.TEXT)
    prim.GetAttribute("fab:decalSize").Set(Gf.Vec2f(float(w), float(h)))
    l = Label(p, d, prim)
    im = plate_jvc.draw(3072).resize((3072, round(3072 * h / w)), Image.LANCZOS)
    im.save(os.path.join(p.dir, "textures/label_plate_print.png"), optimize=True)
    l.texture().Set(Sdf.AssetPath("textures/label_plate_print.png"))
    l.relay()
    S = p.spec["labels"]
    i = S.index(first.d)
    S[i] = d
    for x in L[1:]:
        S.remove(x.d)
    p.lift("frame_strip_rback", (0, .15, 0))                # its face was the face of the black panel


def romer(im):
    "Silva Ranger: '1:25000' was printed across the 8 of its own scale and '1:50000' against the 14"
    f = ImageFont.truetype(HEL, 100, index=1)
    eight = im.crop((760, 762, 800, 816))
    im.paste((0, 0, 0, 0), (240, 580, 440, 664))
    im.paste((0, 0, 0, 0), (268, 768, 459, 818))
    im.paste(eight, (376, 611))
    im.paste(im.crop((552, 758, 586, 818)), (456, 758))            # the 1 of 14, as the 1 of 12
    for s, x, y, w in (("1:25000", 172, 556, 176), ("1:50000", 268, 782, 160)):
        m = Image.new("L", (700, 200))
        ImageDraw.Draw(m).text((50, 150), s, font=f, fill=255, anchor="ls")
        m = m.crop(m.getbbox())
        m = m.resize((w, round(m.height * w / m.width)), Image.LANCZOS)
        im.paste(Image.new("RGBA", m.size, im.getpixel((780, 716))[:3] + (255,)), (x, y), m)
    return im


def silva(im):
    "red name on the plate: the cut-out of the photograph could not be read"
    w, h = im.size
    k = 2400 / w
    out = Image.new("RGBA", (2400, round(h * k)), (214, 48, 40, 0))
    H = out.height
    for s, y, b, face, line in (("Silva\u00ae", 0, .56, 1, 9), ("MODEL 515", .64, .79, 0, 0), ("RANGER\u00ae", .85, 1, 0, 0)):
        f = ImageFont.truetype(HEL, 600, index=face)
        m = Image.new("L", (6000, 1200))
        ImageDraw.Draw(m).text((60, 900), s, font=f, fill=0 if line else 255, anchor="ls", stroke_width=line * 2, stroke_fill=255)
        m = m.crop(m.getbbox())
        c = m.height * 1.
        m = m.resize((min(2400, round(m.width * (b - y) * H / c)), round((b - y) * H)), Image.LANCZOS)
        out.paste(Image.new("RGBA", m.size, (214, 48, 40, 255)), (0, round(y * H)), m)
    return out.resize((1200, H // 2), Image.LANCZOS)


CELLS = ["cell_0", "cell_1", "cell_2", "cell_3"]
FIXES = {
    "jvc_c1455": jvc,
    "silva_ranger": lambda p: (p.find("print_mm_30")[0].relay(), p.paint("print_romer_black", romer), p.paint("print_silva_logo", silva)),
    "bahco_8070": lambda p: ([l.relay() for l in p.find("scale_num(0|10)")], [p.shape(k, lambda q: q + np.c_[q[:, :2] * 0, np.sign(q[:, 2]) * .05]) for k in ("head_rim0", "jaw_rim0")]),
    "kitchenaid_artisan": lambda p: [l.relay(a, "band_nose") for k, a in (("artisan_l|caution_l", "band_left"), ("artisan_r", "band_right")) for l in p.find(k)],
    "dewalt_dcd771": lambda p: ([l.move(x=2.25) for l in p.find("pack_max_[lr]")], [l.move(y=1.1) for l in p.find("handle_dewalt_[lr]")]),
    "music_box_18": lambda p: [(l.scale(.85), l.move(-3.5, -2.2), l.flat()) for l in p.find("lbl_sankyo")],
    "vise_grip_10wr": lambda p: [(l.scale(.85), l.move(2.6, 7.0), l.flat()) for l in p.find("irwin")] + [p.lift("teeth_fixed_0", (-.036, -.048, 0))],
    "ps1_scph1001": lambda p: (p.find("rear_ser")[0].relay(x=2.1, y=-1.0), p.find("rear_aud_l")[0].relay(y=-.2)),
    "singer_221": lambda p: [(l.scale(.84, 1), l.move(x=-.15 * l.c[1] * l.r[1])) for l in p.find(r"ext_border_e\d")],
    "noguchi_table": lambda p: p.find("glass_signature")[0].relay("glass_top"),
    "mac128k": lambda p: p.find("rear_macintosh")[0].scale(.86),
    "kitchen_timer_lux": lambda p: [l.move(y=.75) for l in p.find(r"txt_min(ute|der)_\d")],
    "nikon_f": lambda p: ([(p.arc(k), p.base(k)) for k in ("name_a_", "name_b_", "name_c_")],
                          [l.scale({1: 1, 2: .85, 3: .62, 4: .5}[len(l.d["text"])], .85) for l in p.find(r"spd_\d+")]),
    "leica_m3": lambda p: ([p.arc(k) for k in ("name_a_", "name_b_")], [p.base(k) for k in ("name_a_", "name_b_", "base_0_", "base_1_")], leica_name(p), [l.relay() for l in p.find(r"count_\d+")], p.clear("counter_glass"),
                           p.shape("counter_index", lambda q: np.c_[q[:, 0], -1.02 + (q[:, 1] + 9.94) * .35, q[:, 2] + .04])),   # at the 0, on the rim
    "hasselblad_500cm": lambda p: ([p.arc(k) for k in ("eng_a_", "eng_b_")], [p.base(k) for k in ("eng_a_", "eng_b_", "eng_c_")], [(l.scale(.8), l.relay()) for l in p.find(r"cnt_\d+")],
                                   [l.relay("speed_grip", top=True) for l in p.find(r"(spd|ev)_\d+") if l.d["part"] == "speed_grip"],
                                   p.window(p.labels["cnt_0"], 4.1, "mag_leather_r", "mag_cap0")),
    "rolleiflex_28f": lambda p: [p.arc(k) for k in ("txt_planar_", "txt_heidosmat_", "txt_fh_", "txt_synchro_", "txt_compur_", "txt_made_")] + [l.relay() for l in p.find(r"count_\d+")] + [l.move(z=.37) for l in p.find("sync_(bolt|x|v)")] + [p.window(p.labels["count_0"], 2.9, "side_leather_crank")]
                                + [p.base(k) for k in ("txt_planar_", "txt_heidosmat_", "txt_synchro_")] + [p.lift("film_type_knob", (.06, 0, 0))],
    "util_plug_nema_to_cee": lambda p: p.panel(r"top_\d", "label_panel"),
    "util_din8_to_rca": lambda p: p.panel(r"top_\d", "label_panel"),
    "util_rca_to_f": lambda p: p.panel(r"top_\d", "label_panel"),
    "util_trs635_to_trs35": lambda p: p.panel(r"top_\d", "label_panel"),
    "util_usb_hid_to_mac_mouse": lambda p: p.panel(r"top_\d", "label_panel"),
    "util_psu_megadrive": lambda p: p.panel(r"top_\d", "label_panel"),
    "util_mains_120v_60hz": lambda p: p.panel(r"top_\d", "label_panel", "stub0_power_out_nema5_15_0"),
    **{k: (lambda p: p.panel(r"top_\d", "label_panel", *[c for c in CELLS if c in p.parts])) for k in
       ("util_battery_lr6", "util_battery_r6", "util_battery_lr03", "util_battery_lr20")},
}


def trinitron(p):
    "names between the jacks in two lines, as on the photograph: in one they ran under the nuts. Certification plate whole again"
    for k, a, b in ((5, "MPX", "OUT"), (6, "MON", "OUT"), (7, "TV", "OUT"), (8, "VIDEO", "IN")):
        p.labels[f"lbl_side_{k}"].lines([(a, 1.35, 0), (b, 1.35, 0)], 6.6, 4.4, px=40)
    p.labels["rear_cert"].lines([("CERTIFICATION", 2.5, 1), ("PRODUCT COMPLIES WITH DHHS RULES 21CFR SUB-", 1.45, 0),
                                 ("CHAPTER J APPLICABLE AT DATE OF MANUFACTURE.", 1.45, 0), ("SONY CORPORATION", 2.1, 1),
                                 ("MANUFACTURED: October 1986", 1.45, 0)], 62, 21, "#111111")


def gameboy(p):
    "'Nintendo' and 'GAME BOY' ran into each other and TM into the Y: places and slant of the photograph"
    n, g, t = (p.labels[k] for k in ("nintendo", "gameboy", "tm"))
    at = lambda l: (lambda i: (l.c @ l.r + i[:, 0].min(), l.c @ l.r + i[:, 0].max()))(l.ink())
    g.scale(.86, 1)
    g.put(g.p + np.outer((g.p - g.c) @ g.u * .2, g.r))
    n.move(x=-38.1 - at(n)[0])
    g.move(x=at(n)[1] + 1.1 - at(g)[0])
    t.scale(.9)
    t.move(x=at(g)[1] + .3 - at(t)[0])


def braun(p):
    "AB 1: the ring of numbers stood 1.55 mm under the centre of the dial, 6 on its tick; 'quartz' touched the name"
    for l in p.find(r"num_\d+"):
        l.move(y=1.55)
        l.move(*[(np.array([0, l.c[1], 28.9]) - l.c) @ v * .055 for v in (l.r, l.u)])
    p.labels["logo_braun"].move(y=1.55)
    p.labels["dial_quartz"].move(y=1.0)


def koss(p):
    "FIRM ran into the first mark, and comfortZone over the edge of its black band"
    for s in "lr":
        a, b = (p.labels[f"cz_{k}_{s}"] for k in ("left", "right"))
        a.move(x=-1.8 if s == "l" else -.8, y=.8)
        b.move(x=.8 if s == "l" else 1.8, y=.8)
        p.labels[f"cz_word_{s}"].move(y=1.45)


def rayban(p):
    "words inside the temples: on one line that follows the arm, with room between them"
    for l in p.find("in_.*"):
        l.aim((0, np.sign(l.r[1]), -.155 * np.sign(l.r[1])))
    p.labels["in_name_r"].move(x=-1.9)
    p.labels["in_ce_r"].move(x=1.5)


def westclox(p):
    "numbers off the five-minute ticks"
    for l in p.find(r"num_\d+"):
        l.scale(.9)
        l.move(*[(np.array([0, l.c[1], 76.1]) - l.c) @ v * .035 for v in (l.r, l.u)])


def littmann(p):
    "not a label: the slider opens the eartips to 170 mm, asin(159.6 / 281.2) = 34.6 degrees; the joint stopped at 28.5"
    for j in p.spec["joints"]:
        if j["id"] in ("j_spread_l", "j_spread_r"):
            j["range"][1] = 34.6
            p.stage.GetPrimAtPath(f"/{p.id}/Joints/{j['id']}").GetAttribute("physics:upperLimit").Set(34.6)
    f = os.path.join(p.dir, "README_EN.txt")
    t = open(f, encoding="utf-8").read()
    open(f, "w", encoding="utf-8").write(t.replace("range [0, 28.5] deg", "range [0, 34.6] deg"))


def leica_name(p):
    "Summicron: the name is white on the black ring inside the bright rim; on the rim half of every letter hung over its edge"
    o = np.array([10.5, 0, 30.9])
    for l in p.find(r"name_[ab]_\d+"):
        l.scale(.88)
        q = (l.c - o) * [-.105, 0, -.105]
        l.move(q @ l.r, q @ l.u, 55.01 + l.c[1])
        l.relay()                                           # some were bent over the edge of the rim: plain sheets again
        l.d["part"] = "lens_cell_dark"
    p.base("name_a_")
    p.base("name_b_")
    p.shape("inner_tube", lambda q: np.c_[q[:, 0], np.maximum(q[:, 1], -50.4), q[:, 2]])    # it came out to the front, over the black ring
    p.shape("front_element", lambda q: np.c_[o[0] + (q[:, 0] - o[0]) * 1.275, q[:, 1], o[2] + (q[:, 2] - o[2]) * 1.275])   # 14.1 mm in a cell of 18


SUP = "/System/Library/Fonts/Supplemental/"
FIXES.update({
    "sony_trinitron": trinitron, "gameboy_dmg01": gameboy, "braun_ab1": braun, "koss_portapro": koss, "rayban_wayfarer": rayban,
    "westclox_big_ben": westclox,
    "littmann_classic3": littmann,
    "iphone_2g": lambda p: p.labels["capacity"].move(y=.7),
    "mx_master3": lambda p: [l.move(y=-1.0) for l in p.find("txt_(rating|made)")],
    "jielde_signal": lambda p: p.base("badge_jielde_", "/System/Library/Fonts/Times.ttc"),
    "canon_ae1": lambda p: p.base("name_"),
    "maglite_2d": lambda p: [p.base(k, SUP + "DIN Condensed Bold.ttf") for k in ("mag_lite_", "california_")],
    "compact_cassette_c60": lambda p: [l.move(y=2.5) for l in p.find("side_[ab]")],
    "door_lever_handle": lambda p: p.labels["forend_mark"].scale(.8),
    "kodak_trix_135": lambda p: (p.labels["bw_neg"].scale(.93), p.labels["bw_neg"].move(x=1.2), p.labels["notes"].move(x=1.6)),
    "probe_thermometer": lambda p: (p.labels["lbl_hold"].scale(.85), p.labels["lbl_hold"].move(x=-.35)),
    "walkman_tpsl2": lambda p: (p.labels["open_mark"].scale(.85), p.labels["open_mark"].move(y=2), p.lift("battery_door", (0, .06, 0), "back_sticker")),
    "motorola_startac": lambda p: (p.lift("plate_motorola", (0, 0, .06), "flip_motorola"), p.lift("plate_startac", (0, 0, .06), "flip_startac")),
    "brompton_m6l": lambda p: (p.lift("pedal_r_reflector", (.06, 0, 0)), p.lift("pedal_l_latch", (0, 0, .06))),
    "kodak_instamatic100": lambda p: (p.lift("side_r", (.06, 0, 0)), p.lift("side_l", (-.06, 0, 0)), p.lift("lever_channel", (-.12, 0, 0))),
    "polaroid_onestep": lambda p: p.lift("eyepiece", (0, .06, 0)),
    "stanley_no4": lambda p: p.lift("knob_bolt", (0, 0, .06)),
    "viewmaster_g": lambda p: [p.lift(k, (0, .06, 0)) for k in ("diffuser_l", "diffuser_r")],
    "util_battery_4lr44": lambda p: p.panel(r"top_\d", "label_panel", "cell_0", "cell_0_nub"),
    **{k: (lambda p: p.column(r"top_\d", "label_panel", "cell_0")) for k in
       ("util_battery_6lr61", "util_battery_pack_82001a", "util_battery_pack_bmc3", "util_battery_pack_startac")},
})


def olympus(p):
    "OM-1: the numbers of the film-speed ring were wider than their places and the word ASA was in a heap"
    for l in p.find(r"asa_\d+"):
        l.scale({2: .72, 3: .64, 4: .5}[len(l.d["text"])], .72)
        l.relay()
    W = sorted(p.find(r"asa_word_.*"), key=lambda l: float(l.d["id"][9:]))
    n = p.find("asa_25")[0]
    o = n.c - n.u * np.linalg.norm(p.find("asa_40")[0].c - p.find("asa_500")[0].c) / 2
    p.base("name_", index=1)
    p.clear("counter_window_frame")
    p.shape("counter_disc", lambda q: q + [0, 0, .08])      # it lay in the same plane as the cover
    for l in p.find(r"count_\d+"):
        l.move(z=.08)
        l.relay()
    for i, l in enumerate(W):
        l.scale(.78)
        a = np.degrees(np.arctan2(l.u[1], l.u[0]))
        l.turn(l.n, o, np.radians(-31 + (1 - i) * 9 - a))
        l.relay()



def we500(p):
    """WE 500: letters and OPERATOR ran over the bevelled edge of the number ring, and the letters over each other.
    Radii, sizes and the step between letters as on the photograph of the dial."""
    O = p.find(r"op_\d")
    n = O[0].n
    I = np.eye(3) - np.outer(n, n)
    o = np.linalg.solve(sum(I - np.outer(l.u, l.u) for l in O) + np.outer(n, n),
                        sum((I - np.outer(l.u, l.u)) @ l.c for l in O) + np.outer(n, n) @ O[0].c)
    x, y = O[0].r * 0 + np.array([1., 0, 0]), np.cross(n, [1., 0, 0])
    at = lambda c: np.arctan2((c - o) @ y, (c - o) @ x)

    def put(l, r, a, k):
        l.scale(k)
        l.move(*[(o + r * (np.cos(a) * x + np.sin(a) * y) - l.c) @ v for v in (l.r, l.u)])
        l.relay()
    for l in p.find(r"num_\d"):
        put(l, 43.2, at(l.c), .86)
    for g in range(2, 10):
        L = p.find(rf"let_{g}_\d")
        a = np.unwrap([at(l.c) for l in L])
        for i, l in enumerate(L):
            put(l, 48.9, a.mean() + (i - 1) * np.radians(5.1) * np.sign(a[-1] - a[0]), .8)
    for l in O:
        l.relay(y=2.4)


FIXES.update(olympus_om1=olympus, we500_phone=we500)

if __name__ == "__main__":
    a = sys.argv[1:]
    tools = a.pop(a.index("--tools") + 1) if "--tools" in a else os.path.join(a[0], "../tools")
    a = [x for x in a if x != "--tools"]
    for tid in a[2:] or FIXES:
        p = Package(a[0], a[1], tid)
        r = FIXES[tid](p)
        p.save(tools)
