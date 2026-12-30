#!/usr/bin/env python3
"""Operates every control of every rewritten twin and reports what moves: check.py --in DIR --out DIR --geo DIR [id ...]

A control must change some state; what it moves must stay within the asset's limits (joints that turn freely aside);
nothing may be NaN; a joint that no control can move is listed. Runs the embedded Python (write.py already checked that
it agrees with the embedded JS on the examples)."""
import argparse
import json
import os
import re
import sys

sys.dont_write_bytecode = True


def one(a):
    tid, out, geo, din = a
    import tempfile
    import twin_runtime as tr
    tmp = tempfile.mkdtemp(prefix="src_")                 # the layer next to the scene it sublayers
    for d, f in ((out, f"{tid}.usda"), (din, f"{tid}_scene.usdc")):
        os.symlink(os.path.abspath(os.path.join(d, tid, f)), os.path.join(tmp, f))
    g = json.load(open(os.path.join(geo, tid + ".json")))
    spec = json.load(open(os.path.join(out, tid, "spec.json")))
    _, B = tr.read_twin(os.path.join(tmp, tid + ".usda"))
    J = {j["id"]: j for j in g["joints"]}
    lim = {j["id"]: j.get("range") for j in spec.get("joints", [])}
    eff = {e["name"]: e["target"].split("/")[-1] for e in B["effects"]}
    C = B["controls"]
    bad, dead, invisible, moved = [], [], [], {}

    def go(script):
        k, end, _ = tr.parse_actions(B, script)
        R = tr.run_python(B, k, tr.frames_for(end, 10) + 1, 10, 6)
        return R

    far_ = lambda c: max(c["range"], key=lambda v: abs(v - c["default"]))      # noqa: E731
    stop = ("Emergency", "Brake", "Release", "Cancel", "Safety", "Stop")
    on = [c for c in C if c["kind"] != "button" and not c["label"].startswith(stop)][:12]
    pre = "".join(f"set {c['id']} {far_(c)}; " for c in on)       # the same, with everything else in use
    base = {}
    for pr in ("", pre):
        base[pr] = go(pr + "wait 6")
    for c in C:
        lo, hi = c["range"]
        d = c["default"]
        far = hi if abs(hi - d) >= abs(d - lo) else lo
        ch, vis = set(), set()
        vals = [far] if c["kind"] in ("button", "toggle") else [far, lo if far == hi else hi]
        if c["kind"] in ("button", "toggle"):
            vals = [1 - d]
        extra = {"Lever": f"set pin_01 {next(max(x['range']) for x in C if x['id'] == 'pin_01')}; "}.get(c["label"], "") if "extinguisher" in tid or "suppression" in tid else ""
        for p in ([""] if not pre else ["", pre]):
            ref = base[p]
            for v in vals:
                p2 = "".join(x + "; " for x in p.split("; ") if x and not x.startswith(f"set {c['id']} "))
                try:
                    R = go(p2 + extra + f"set {c['id']} {v}; wait 6")
                except Exception as e:                    # noqa: BLE001
                    bad.append(f"{c['id']}: {e}")
                    continue
                for s, x in R["X"].items():
                    if any(q != q for q in x):
                        bad.append(f"NaN {s}")
                    y = ref["X"][s]
                    if any(abs(a - b) > 1e-6 for a, b in zip(x, y)):
                        ch.add(s)
                for e, x in R["E"].items():
                    y = ref["E"][e]
                    if max(abs(a - b) for a, b in zip(x, y)) > 1e-4:
                        vis.add(eff[e])
                    r = lim.get(eff[e])
                    if r and r[1] - r[0] < 350:
                        t = 0.02 * (r[1] - r[0]) + 0.01
                        w = [min(x), max(x)]
                        if w[0] < min(r[0], 0) - t or w[1] > max(r[1], 0) + t:
                            bad.append(f"{eff[e]} {w[0]:.1f}..{w[1]:.1f} outside {r[0]:.1f}..{r[1]:.1f} with {c['id']}={v}")
        if not ch:
            dead.append(c["id"])
        elif not vis:
            invisible.append(c["id"])
        moved[c["id"]] = sorted(vis)
    still = sorted(set(J) - set().union(*moved.values()) if moved else set(J))
    for e, x in base[""]["E"].items():                   # at rest the object is as modelled; switches, dials and running motors aside
        if abs(x[0]) > 0.05 and not re.search("button|switch|knob|dial|selector|valve|arrow|roller|ventil|hand", eff[e].lower()) and "clock" not in tid:
            bad.append(f"rest pose moved: {eff[e]} = {x[0]:.2f}")
    return {"id": tid, "bad": sorted(set(bad))[:6], "dead": dead, "invisible": invisible, "still": still, "controls": len(C)}


def job(a):
    try:
        return one(a)
    except Exception as e:                                # noqa: BLE001
        return {"id": a[0], "bad": [f"{type(e).__name__}: {e}"], "dead": [], "invisible": [], "still": [], "controls": 0}


def setup(flexo):
    sys.path[:0] = [os.path.join(flexo, "tools"), os.path.join(flexo, "fab")]
    os.dup2(os.open(os.devnull, os.O_WRONLY), 2)


if __name__ == "__main__":
    from concurrent.futures import ProcessPoolExecutor
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--in", required=True, dest="din")
    ap.add_argument("--geo", required=True)
    ap.add_argument("--flexo", default="/Volumes/extern/luc/flexo")
    ap.add_argument("--jobs", type=int, default=6)
    ap.add_argument("ids", nargs="*")
    a = ap.parse_args()
    ids = a.ids or sorted(os.listdir(a.out))
    n = dict(bad=0, dead=0, invisible=0, still=0, controls=0)
    with ProcessPoolExecutor(a.jobs, initializer=setup, initargs=(a.flexo,)) as X:
        for r in X.map(job, [(i, a.out, a.geo, a.din) for i in ids]):
            for k in n:
                n[k] += r[k] if k == "controls" else len(r[k])
            if r["bad"] or r["dead"] or r["still"] or r["invisible"]:
                print(json.dumps({k: v for k, v in r.items() if v}), flush=True)
    print(len(ids), n)
