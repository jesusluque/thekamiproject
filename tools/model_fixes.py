"""Fixes to the packages themselves, on copies (flexo is never written).

    PY=/Volumes/extern/luc/flexo/.venv/bin/python
    $PY tools/model_fixes.py <id> <package dir> <out dir> [<facts.json>]

What it writes in <out>/<id>/ (<id>.usda, <id>.usdz, spec.json when it changes; the other files are the package's own):
- soft parts (SOFT): cloth, bellows and chain bound to the rigid parts that carry them, as UsdSkel: skinning weights on
  the mesh, a Skeleton whose joints are the twin's bodies (rel kami:skel:bodies) and the recorded demo as SkelAnimation;
- facts.json ({excluded: [[body, body]], parent: {child: parent}, over: {joint: {range, min, max}}}, read off the model in
  kami web): body pairs that overlap in poses the twin's own logic asks for are declared with PhysicsFilteredPairsAPI,
  and a joint whose logic asks for more travel than its limits gets it;
- lettering on a part the logic hides gets the part's own visibility effect (it used to float in the air);
- twin:script:sha256, twin:version (patch + 1), twin:version_date and twin:content_sha256, by flexo's own rules.
"""
import hashlib, json, math, os, re, sys, tempfile, zipfile
sys.dont_write_bytecode = True
import numpy as np
from pxr import Gf, Sdf, Usd, UsdGeom, Vt
FLEXO = os.environ.get("KAMI_FLEXO", "/Volumes/extern/luc/flexo")
sys.path.insert(0, os.path.join(FLEXO, "tools"))
import twin_version as TV

ss = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(min(max((x - a) / (b - a), 0), 1))


def gore(i, p, R, n=8):
    """A canopy gore between rib chains i and i + 1: hub, main rib, middle rib, tip rod by distance from the shaft."""
    r = math.hypot(p[0], p[1]); t = math.atan2(p[1], p[0]) * n / (2 * math.pi) - i
    t -= n * round((t - 0.5) / n); t = min(max(t, 0), 1); soft = (R[2] - R[1]) * 0.04
    hub = 1 - ss(R[0] * 0.9, R[0] * 1.6, r); a = ss(R[1] - soft, R[1] + soft, r); b = ss(R[2] - soft, R[2] + soft, r)
    W = [("top_tube", hub)]
    for nm, w in zip(("rib", "mid", "tip"), (1 - a, a * (1 - b), a * b)):
        W += [(f"{nm}_{i}", w * (1 - t) * (1 - hub)), (f"{nm}_{(i + 1) % n}", w * t * (1 - hub))]
    return W


def bellows(p):
    x, y, z = p * 1000
    return [("base" if z < 22.5 else "rear_cover" if y > -10 else "front_cover" if z > 60 else "housing", 1.0)]


def hood(p):
    x, y, z = p * 1000
    return [("front_cover" if -45 < y < 5 and z < 92 else "vf_cap", 1.0)]


def chain(p):
    w = min(max((-215 - p[0] * 1000) / 235, 0), 1)
    return [("frame_main", 1 - w), ("frame_rear", w)]


# mesh: which parts, weights(name, point), vis: {effect target regex: new expression}
SOFT = {
    "compact_umbrella": dict(
        mesh=r"canopy_s8_\d$", weights=lambda nm, p, A: gore(int(nm[-1]), p, A),
        anchors=lambda J: [math.hypot(*J[f"j_{k}_0"][:2]) for k in ("rib", "mid", "tip")],
        vis=[(r"canopy_s8_\d$", "1 if abs(x - 8) < 0.5 else 0", "1 if x > 0.5 else 0"),
             (r"canopy_(s[1-7]|inv)", None, "0")]),
    "polaroid_sx70": dict(
        mesh=r"(bellows|hood)_", weights=lambda nm, p, A: bellows(p) if nm.startswith("bellows") else hood(p),
        vis=[(r"(bellows|hood)_", "1 if x > 0.995 else 0", "1 if x > 0.02 else 0")]),
    "brompton_m6l": dict(mesh=r"chain_ride$", weights=lambda nm, p, A: chain(p), vis=[]),
}
KID = {"1 if x > 0.5 else 0": "((x > 0.5) ? 1 : 0)", "1 if x > 0.02 else 0": "((x > 0.02) ? 1 : 0)", "0": "0"}


def attr(prim, name, typ, val=None, custom=False, var=Sdf.VariabilityVarying):
    a = prim.attributes.get(name) or Sdf.AttributeSpec(prim, name, typ, var, custom)
    if val is not None: a.default = val
    return a


def rel(prim, name, targets, custom=False):
    r = prim.relationships.get(name) or Sdf.RelationshipSpec(prim, name, custom)
    r.targetPathList.explicitItems = [Sdf.Path(t) for t in targets]


def api(prim, name):
    op = prim.GetInfo("apiSchemas") if prim.HasInfo("apiSchemas") else Sdf.TokenListOp()
    items = list(op.explicitItems) or list(op.prependedItems)
    if name in items: return
    items.append(name); new = Sdf.TokenListOp()
    if op.isExplicit: new.explicitItems = items
    else: new.prependedItems = items
    prim.SetInfo("apiSchemas", new)


def bodies(L, root): return {c.name: c for c in L.GetPrimAtPath(f"/{root}/Bodies").nameChildren}


def filtered(L, root, facts, log):
    B = bodies(L, root); par = facts.get("parent", {}); weld = facts.get("fixed", {}); by = {}
    jam = {tuple(sorted(x)) for x in facts.get("jam", [])}      # seen sinking into each other along the demo, a joint between them or not
    for a, b in [*facts.get("excluded", []), *jam]:
        if a not in B or b not in B: continue
        if tuple(sorted((a, b))) in jam: by.setdefault(min(a, b), set()).add(max(a, b)); continue
        if par.get(a) == b or par.get(b) == a or weld.get(a) == b or weld.get(b) == a: continue   # a joint already keeps them apart
        by.setdefault(min(a, b), set()).add(max(a, b))
    for a, S in by.items():
        r = B[a].relationships.get("physics:filteredPairs"); old = {str(t) for t in r.targetPathList.GetAddedOrExplicitItems()} if r else set()
        new = sorted(old | {f"/{root}/Bodies/{b}" for b in S})
        if set(new) == old: continue
        api(B[a], "PhysicsFilteredPairsAPI"); rel(B[a], "physics:filteredPairs", new); log["pairs"] = log.get("pairs", 0) + len(new) - len(old)


def limits(L, root, facts, spec, log):
    J = L.GetPrimAtPath(f"/{root}/Joints")
    for j, o in facts.get("over", {}).items():
        p = J.nameChildren.get(j) if J else None
        if not p: continue
        k = 0.001 if p.typeName == "PhysicsPrismaticJoint" else 1
        lo, hi = sorted(o["range"]); lo2, hi2 = min(lo, math.floor(o["min"] * 100) / 100), max(hi, math.ceil(o["max"] * 100) / 100)
        for n, a, b in (("physics:lowerLimit", lo, lo2), ("physics:upperLimit", hi, hi2)):
            if a != b: p.attributes[n].default = b * k; log.setdefault("limits", []).append([j, n[8:], a, b])
        for s in spec.get("joints", []):
            if s["id"] == j: s["range"] = [lo2, hi2]


# slips in the logic itself: (text in the js, text in the python, its replacement), each exactly once
SCRIPT = {"yamaha_dx7": [(f"r[{k}] = {q}34.0 * clamp", f"r[{k}] = {q}26.0 * clamp") for k in ("FX_VOL", "FX_DE") for q in ("",)]}   # the faders' slots are 26 mm


# whose motion the logic solves by itself: twin:physics tells the players so
PHYSICS = {"anglepoise1227": {"mode": "kinematic", "why": "The lamp's own function solves the balance of its springs, friction and hands and drives the kin_* joints. The rig's physics joints (fork_yaw, lower_pivot, ...) are a separate description that nothing drives: simulating them drops the arms and leaves the visible lamp still."}}


def script(L, root, id, log):
    fn = L.GetPrimAtPath(f"/{root}/Function"); T = [fn.attributes[f"twin:script:{k}"].default for k in ("python", "js")]
    for a, b in SCRIPT[id]:
        for i in (0, 1):
            x, y = (a, b) if i == 0 else (a.replace("= ", "= ("), b.replace("= ", "= ("))
            if T[i].count(x) != 1: raise SystemExit(f"{id}: {x!r} found {T[i].count(x)} times")
            T[i] = T[i].replace(x, y)
    fn.attributes["twin:script:python"].default, fn.attributes["twin:script:js"].default = T
    fn.attributes["twin:script:sha256"].default = hashlib.sha256("\n".join(T).encode()).hexdigest(); log["script"] = len(SCRIPT[id])


def labels(L, root, log):
    """<part>_labels beside a part with a visibility effect: the same effect, in both scripts and in the recorded demo."""
    fn = L.GetPrimAtPath(f"/{root}/Function"); E = L.GetPrimAtPath(f"/{root}/Function/Effects")
    if not E: return
    V = {}
    for e in E.nameChildren:
        if e.attributes["fab:kind"].default == "visibility" and "fab:target" in e.relationships:
            V[str(list(e.relationships["fab:target"].targetPathList.GetAddedOrExplicitItems())[0])] = e
    js, py = fn.attributes["twin:script:js"].default, fn.attributes["twin:script:python"].default; n = len(E.nameChildren); made = []; add = []
    for t, e in V.items():
        lab = L.GetPrimAtPath(t + "_labels")
        if not lab or t + "_labels" in V: continue
        name = f"e{n}_visibility_{lab.name}"; n += 1; k = re.escape(e.name)
        add.append((name, e.name))
        Sdf.CopySpec(L, e.path, L, E.path.AppendChild(name)); rel(L.GetPrimAtPath(E.path.AppendChild(name)), "fab:target", [t + "_labels"], True)
        o = L.GetPrimAtPath(t).attributes.get("visibility")
        if o and "visibility" not in lab.attributes: Sdf.CopySpec(L, o.path, L, lab.path.AppendProperty("visibility"))
        made.append(lab.name)
    if made:                                   # at the end of effects(), generated or handwritten
        def tail(t, head, ret, line):
            i = t.index(head); j = t.index(ret, i)
            return t[:j] + "".join(line % x for x in add) + t[j:]
        js = tail(js, "function effects(", "\n  return r;", '\n  r["%s"] = r["%s"];')
        py = tail(py, "def effects(", "\n    return r\n" if "\n    return r\n" in py else "\n    return r", '\n    r["%s"] = r["%s"]')
        fn.attributes["twin:script:js"].default = js; fn.attributes["twin:script:python"].default = py
        fn.attributes["twin:script:sha256"].default = hashlib.sha256((py + "\n" + js).encode()).hexdigest(); log["labels"] = len(made)


def mats(prim, frames):
    """The body's world matrices, one per frame (row vectors, as USD has them)."""
    a = prim.attributes.get("xformOp:transform"); L = prim.layer; T = L.ListTimeSamplesForPath(a.path) if a else []
    one = lambda t: np.array(L.QueryTimeSample(a.path, t)) if T else np.array(a.default) if a and a.default else np.eye(4)
    if not T: return [one(0)] * len(frames)
    out = []; i = 0
    for f in frames:
        while i + 1 < len(T) and T[i + 1] <= f: i += 1
        out.append(one(T[i]))
    return out


def soft(L, root, K, spec, log):
    import itertools
    R = L.GetPrimAtPath(f"/{root}"); B = bodies(L, root); used = []; todo = []
    A = K["anchors"]({c.name: c.attributes["physics:localPos0"].default for c in L.GetPrimAtPath(f"/{root}/Joints").nameChildren if "physics:localPos0" in c.attributes}) if "anchors" in K else None
    for b in B.values():
        for m in b.nameChildren:
            if m.typeName == "Mesh" and re.match(K["mesh"], m.name): todo.append(m)
    W = {}
    for m in todo:
        if any(n.startswith("xformOp") for n in m.attributes.keys()): raise SystemExit(f"{m.path}: has its own transform")
        W[m.path] = []
        for p in np.array(m.attributes["points"].default, float):
            w = sorted([x for x in K["weights"](m.name, p, A) if x[1] > 1e-6], key=lambda x: -x[1])[:4]; s = sum(x[1] for x in w)
            W[m.path].append([(n, v / s) for n, v in w])
            for n, _ in w:
                if n not in used: used.append(n)
    R.typeName = "SkelRoot"
    S = Sdf.PrimSpec(R, "Soft", Sdf.SpecifierDef, "Scope")
    S.documentation = "Soft parts: skinned to the bodies that carry them. A player with live logic poses the skeleton from kami:skel:bodies; the animation is the recorded demo."
    sk = Sdf.PrimSpec(S, "Skeleton", Sdf.SpecifierDef, "Skeleton"); an = Sdf.PrimSpec(S, "Demo", Sdf.SpecifierDef, "SkelAnimation")
    U = Sdf.VariabilityUniform; I = Gf.Matrix4d(1)
    attr(sk, "joints", Sdf.ValueTypeNames.TokenArray, Vt.TokenArray(used), var=U)
    attr(sk, "bindTransforms", Sdf.ValueTypeNames.Matrix4dArray, Vt.Matrix4dArray([I] * len(used)), var=U)
    attr(sk, "restTransforms", Sdf.ValueTypeNames.Matrix4dArray, Vt.Matrix4dArray([I] * len(used)), var=U)
    rel(sk, "kami:skel:bodies", [f"/{root}/Bodies/{n}" for n in used], True)
    api(sk, "SkelBindingAPI"); rel(sk, "skel:animationSource", [an.path])
    frames = sorted({t for n in used if "xformOp:transform" in B[n].attributes for t in L.ListTimeSamplesForPath(B[n].attributes["xformOp:transform"].path)})
    M = [mats(B[n], frames) for n in used]; V = Sdf.ValueTypeNames
    attr(an, "joints", V.TokenArray, Vt.TokenArray(used), var=U)
    t = attr(an, "translations", V.Float3Array); r = attr(an, "rotations", V.QuatfArray); s = attr(an, "scales", V.Half3Array, Vt.Vec3hArray([Gf.Vec3h(1)] * len(used)))
    t.default = Vt.Vec3fArray([Gf.Vec3f(0)] * len(used)); r.default = Vt.QuatfArray([Gf.Quatf(1)] * len(used))
    for q, f in enumerate(frames):
        P, Q = [], []
        for m in M:
            g = Gf.Matrix4d(m[q].tolist()); P.append(Gf.Vec3f(g.ExtractTranslation())); Q.append(Gf.Quatf(g.ExtractRotationQuat()))
        L.SetTimeSample(t.path, f, Vt.Vec3fArray(P)); L.SetTimeSample(r.path, f, Vt.QuatfArray(Q))
    for m in todo:
        api(m, "SkelBindingAPI"); idx, wt = [], []
        for w in W[m.path]:
            w = w + [(used[0], 0.0)] * (4 - len(w)); idx += [used.index(n) for n, _ in w]; wt += [v for _, v in w]
        for n, ty, v in (("primvars:skel:jointIndices", V.IntArray, Vt.IntArray(idx)), ("primvars:skel:jointWeights", V.FloatArray, Vt.FloatArray(wt))):
            a = attr(m, n, ty, v); a.SetInfo("interpolation", "vertex"); a.SetInfo("elementSize", 4)
        attr(m, "primvars:skel:geomBindTransform", V.Matrix4d, I); rel(m, "skel:skeleton", [sk.path])
    log["soft"] = len(todo)
    # when each one shows: the effect, both scripts, the recorded demo and the source specification
    fn = L.GetPrimAtPath(f"/{root}/Function"); E = L.GetPrimAtPath(f"/{root}/Function/Effects")
    js, py = fn.attributes["twin:script:js"].default, fn.attributes["twin:script:python"].default; ch = {}
    for e in E.nameChildren:
        if e.attributes["fab:kind"].default != "visibility": continue
        tgt = str(list(e.relationships["fab:target"].targetPathList.GetAddedOrExplicitItems())[0]).split("/")[-1]
        for rx, was, new in K["vis"]:
            if not re.match(rx, tgt): continue
            if was and e.attributes["fab:expr"].default != was: raise SystemExit(f"{tgt}: unexpected expression {e.attributes['fab:expr'].default}")
            e.attributes["fab:expr"].default = new; ch[tgt] = new; k = re.escape(e.name)
            js, a = re.subn(r'(r\["' + k + r'"\] = num\().*(\);)', lambda m: m[1] + KID[new] + m[2], js)
            py, b = re.subn(r'(r\["' + k + r'"\] = num\().*(\))(?=\n)', lambda m: m[1] + ("(" + new + ")" if new != "0" else "0") + m[2], py)
            if (a, b) != (1, 1): raise SystemExit(f"{e.name}: {a} lines in js, {b} in python")
            break
    if ch:
        fn.attributes["twin:script:js"].default = js; fn.attributes["twin:script:python"].default = py
        fn.attributes["twin:script:sha256"].default = hashlib.sha256((py + "\n" + js).encode()).hexdigest()
        for e in spec.get("effects", []):
            if e["kind"] == "visibility" and e["target"] in ch: e["expr"] = ch[e["target"]]
        demo_visibility(L, root, B, ch, frames, log)
        for b in B.values():                  # the rigid stages it replaces: off for every reader, also those that ignore animated visibility
            for m in b.nameChildren:
                if ch.get(m.name) == "0": m.active = False


# a cable that is one loose mesh: (metres along it, the body it goes with there), blended in between; `ring`: points per ring
CABLE = {"anglepoise1227": dict(mesh="Cable/Tube", ring=8, rings=1400, along=[
    (0.06, "shade"), (0.25, "upper_arm"), (0.55, "upper_arm"), (0.70, "lower_arm"), (0.86, "lower_arm"), (1.24, "base")])}


def cable(L, root, K, log):
    """Like soft(), read off the composed stage (a layered package) and written as overs in the root layer."""
    st = Usd.Stage.Open(L); m = st.GetPrimAtPath(f"/{root}/{K['mesh']}"); V = Sdf.ValueTypeNames; U = Sdf.VariabilityUniform
    at = lambda p, t=Usd.TimeCode.Default(): UsdGeom.Xformable(p).ComputeLocalToWorldTransform(t)
    P = np.array(m.GetAttribute("points").Get(), float); G = np.array(at(m)); P = P @ G[:3, :3] + G[3, :3]
    C = P[:K["ring"] * K["rings"]].reshape(-1, K["ring"], 3).mean(1); D = np.r_[0, np.cumsum(np.linalg.norm(np.diff(C, axis=0), axis=1))]
    used = list(dict.fromkeys(b for _, b in K["along"])); idx, wt = [], []
    for k in range(0, len(P), 2000):
        for d in D[((P[k:k + 2000, None] - C[None]) ** 2).sum(2).argmin(1)]:
            A = K["along"]; j = next((i for i, (x, _) in enumerate(A) if d <= x), len(A))
            a, b = A[max(j - 1, 0)], A[min(j, len(A) - 1)]; w = ss(a[0], b[0], d) if b[0] > a[0] else 0
            if a[1] == b[1]: w = 0
            idx += [used.index(a[1]), used.index(b[1]), 0, 0]; wt += [1 - w, w, 0, 0]
    B = [st.GetPrimAtPath(f"/{root}/Bodies/{n}") for n in used]; bind = [Gf.Matrix4d(at(b)) for b in B]
    frames = sorted({t for b in B for o in UsdGeom.Xformable(b).GetOrderedXformOps() for t in o.GetTimeSamples()})
    pose = [[Gf.Matrix4d(at(b, f)) for b in B] for f in frames]
    R = L.GetPrimAtPath(f"/{root}"); R.typeName = "SkelRoot"
    S = Sdf.PrimSpec(R, "Soft", Sdf.SpecifierDef, "Scope"); S.documentation = "The cable, skinned to the bodies it runs along. A player with live logic poses the skeleton from kami:skel:bodies; the animation is the recorded demo."
    sk = Sdf.PrimSpec(S, "Skeleton", Sdf.SpecifierDef, "Skeleton"); an = Sdf.PrimSpec(S, "Demo", Sdf.SpecifierDef, "SkelAnimation")
    attr(sk, "joints", V.TokenArray, Vt.TokenArray(used), var=U)
    for n in ("bindTransforms", "restTransforms"): attr(sk, n, V.Matrix4dArray, Vt.Matrix4dArray(bind), var=U)
    rel(sk, "kami:skel:bodies", [b.GetPath() for b in B], True); api(sk, "SkelBindingAPI"); rel(sk, "skel:animationSource", [an.path])
    attr(an, "joints", V.TokenArray, Vt.TokenArray(used), var=U); attr(an, "scales", V.Half3Array, Vt.Vec3hArray([Gf.Vec3h(1)] * len(used)))
    t, r = attr(an, "translations", V.Float3Array), attr(an, "rotations", V.QuatfArray)
    T = lambda M: (Vt.Vec3fArray([Gf.Vec3f(g.ExtractTranslation()) for g in M]), Vt.QuatfArray([Gf.Quatf(g.RemoveScaleShear().ExtractRotationQuat()) for g in M]))
    t.default, r.default = T(bind)
    for f, M in zip(frames, pose):
        a, b = T(M); L.SetTimeSample(t.path, f, a); L.SetTimeSample(r.path, f, b)
    o = L.GetPrimAtPath(m.GetPath()) or Sdf.CreatePrimInLayer(L, m.GetPath()); api(o, "SkelBindingAPI")
    for n, ty, v in (("primvars:skel:jointIndices", V.IntArray, Vt.IntArray(idx)), ("primvars:skel:jointWeights", V.FloatArray, Vt.FloatArray(wt))):
        a = attr(o, n, ty, v); a.SetInfo("interpolation", "vertex"); a.SetInfo("elementSize", 4)
    attr(o, "primvars:skel:geomBindTransform", V.Matrix4d, Gf.Matrix4d(G.tolist())); rel(o, "skel:skeleton", [sk.path]); log["cable"] = f"{len(P)} points, {len(frames)} frames"


def demo_visibility(L, root, B, ch, frames, log):
    look = {m.name: m for b in B.values() for m in b.nameChildren}
    def shown(m, f):
        a = m.attributes.get("visibility"); T = L.ListTimeSamplesForPath(a.path) if a else []
        if not T: return not a or a.default != "invisible"
        t = [x for x in T if x <= f] or T[:1]; return L.QueryTimeSample(a.path, t[-1]) != "invisible"
    if root == "compact_umbrella": on = [not shown(look["canopy_s0"], f) for f in frames]
    else:                         # the cap turns 19.99 deg on the front cover from folded to erected; modelled erected
        a, b = mats(B["front_cover"], frames), mats(B["vf_cap"], frames)
        ang = [math.degrees(math.acos(min(1, max(-1, (np.trace((y @ np.linalg.inv(x))[:3, :3]) - 1) / 2)))) for x, y in zip(a, b)]
        on = [1 - g / 19.99 > 0.02 for g in ang]
    for tgt, ex in ch.items():
        m = look[tgt]; a = attr(m, "visibility", Sdf.ValueTypeNames.Token)
        for t in L.ListTimeSamplesForPath(a.path): L.EraseTimeSample(a.path, t)
        vals = [("inherited" if v and ex != "0" else "invisible") for v in on]
        for q, f in enumerate(frames): L.SetTimeSample(a.path, f, vals[q])
    log["demo_shown"] = f"{sum(on)}/{len(on)}"


def edit(L, id, facts, spec, log):
    root = L.defaultPrim
    if id in PHYSICS:
        fn = L.GetPrimAtPath(f"/{root}/Function"); attr(fn, "twin:physics", Sdf.ValueTypeNames.String, json.dumps(PHYSICS[id]), custom=True); log["physics"] = "kinematic"
    if id in SCRIPT: script(L, root, id, log); facts = {**facts, "over": {}}
    filtered(L, root, facts, log); limits(L, root, facts, spec, log); labels(L, root, log)
    if id in CABLE: cable(L, root, CABLE[id], log)
    if id in SOFT: soft(L, root, SOFT[id], spec, log)


def main(id, src, out, facts=None):
    F = json.load(open(facts)) if facts else {}; D = os.path.join(out, id); os.makedirs(D, exist_ok=True)
    spec0 = open(f"{src}/spec.json", encoding="utf-8").read(); spec = json.loads(spec0); log = {}
    L = Sdf.Layer.FindOrOpen(f"{src}/{id}.usda")
    L.SetPermissionToSave(False)
    edit(L, id, F, spec, log)
    if not log: os.rmdir(D); print(json.dumps({"id": id, "same": True})); return
    fn = L.GetPrimAtPath(f"/{L.defaultPrim}/Function"); host = fn if fn and "twin:version" in fn.attributes else L.GetPrimAtPath(f"/{L.defaultPrim}")
    old = host.attributes["twin:version"].default if "twin:version" in host.attributes else TV.DEFAULT
    sha = TV.content_sha(L); ver = dict(zip(TV.ATTRS, (TV.bumped(old, "patch"), TV.now(), sha)))
    def stamp(X):
        h = X.GetPrimAtPath(host.path)
        for a, v in ver.items(): attr(h, a, Sdf.ValueTypeNames.String, custom=True).default = v
        f = X.GetPrimAtPath(f"/{X.defaultPrim}/Function"); m = f.attributes.get("twin:mcp:manifest") if f else None
        if m and m.default:
            j = json.loads(m.default); j.update(twin_version=ver["twin:version"], twin_version_date=ver["twin:version_date"], twin_content_sha256=sha)
            m.default = json.dumps(j, ensure_ascii=False, separators=(",", ":"))
    stamp(L); L.Export(f"{D}/{id}.usda")
    if spec != json.loads(spec0): json.dump(spec, open(f"{D}/spec.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1 if spec0[1:3] == "\n " else None)
    # the .usdz: the same edits on its own root layer (its texture paths differ), everything else byte for byte
    with tempfile.TemporaryDirectory(dir=D) as T, zipfile.ZipFile(f"{src}/{id}.usdz") as z:
        names = z.namelist(); z.extractall(T); X = Sdf.Layer.FindOrOpen(f"{T}/{names[0]}"); X.SetPermissionToSave(False)
        edit(X, id, F, json.loads(spec0), {}); stamp(X); new = f"{T}/_new{os.path.splitext(names[0])[1]}"; X.Export(new)
        with Sdf.ZipFileWriter.CreateNew(f"{D}/{id}.usdz") as w:
            for n in names: w.AddFile(new if n == names[0] else f"{T}/{n}", n)
    print(json.dumps({"id": id, "version": f"{old} -> {ver['twin:version']}", **log}))


if __name__ == "__main__": main(*sys.argv[1:])
