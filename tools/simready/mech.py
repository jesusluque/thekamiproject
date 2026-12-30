"""Mechanisms for the SimReady twins: what each moving part of an asset is for, as kami laws.

A SimReady asset gives joints: axes, limits, bodies. It does not say that the pedal opens the lid or that the button
runs the fan. `Mech` holds one asset's joints and offers the usual mechanisms (press, switch, motor, wheels, clock...);
each one takes the joints it moves, adds the controls a person would use, and writes the laws in between. Joints that no
mechanism takes keep a control of their own, with a readable name. recipes.py says which mechanism each asset has.
"""
import math
import re

WORDS = {"swith": "switch", "hanlde": "handle", "rigthswith": "right knob", "leftswith": "left knob", "buttom": "button",
 "botton": "button", "handel": "handle", "drumhandl": "handle", "handlfront": "front handle", "handleleft": "left handle",
 "handleright": "right handle", "loopleft": "left latch", "looopright": "right latch", "frontdoor": "door", "ldoor": "left door",
 "rdoor": "right door", "topcovercap": "lid", "basetop": "platform", "rele": "dial", "ring": "ring", "lefthandle": "left handle",
 "righthandle": "right handle", "armhandle": "handle", "armbase": "head", "armjoint": "joint", "armpin": "pin", "chandle": "handle",
 "mainhandle": "handle", "handlemain": "pump handle", "rotatingpart": "steering", "templeright": "right temple", "templeleft": "left temple",
 "lefthinge": "left temple", "righthinge": "right temple", "maskcap": "mask cap", "dooregg": "door", "lockerdoor": "door", "doorbase": "door",
 "slidingcontainer": "detector unit", "stopvalvehandle": "stop valve", "toiletlid": "lid", "toiletseat": "seat", "sinkcap": "plug",
 "faucethandle": "tap", "cuttercarriage": "cutter", "tooltray": "tool tray", "smallpaperrollleft": "left paper roll",
 "smallpaperrollright": "right paper roll", "rollholderarmleft": "left roll holder", "rollholderarmright": "right roll holder",
 "lockdetailright": "right latch", "lockdetailleft": "left latch", "frontcover": "front cover", "backcover": "back cover", "hand": "handle",
 "top": "top", "frontpanel": "front panel", "clamptop": "jaw", "clampjaw": "jaw", "clampleg": "leg", "clampleg_": "leg", "hande": "handle", "pres": "screw",
 "measureline": "rip fence", "triggerlock": "trigger lock", "bigbutton": "spindle lock", "knurl": "adjuster", "batched": "plunger",
 "basecap": "cap", "counter_top": "worktop height", "lockingpin": "locking pin", "sideladder": "frame", "middleladder": "middle section",
 "topladder": "top section", "drum_handle": "handle", "hanger": "hanger", "handle_main": "wringer lever", "press": "wringer",
 "mop_mechanism": "mop head", "mop_mechania": "mop head", "mop_handle": "mop handle", "door_body": "door", "door_lock": "lock", "door_latch": "latch", "adapterhookup": "shaft",
 "accumulatorbutton": "battery release", "index": "needle", "insidebox": "tray", "platesupport": "plate support", "plateforme": "platform",
 "scissor_01_low": "blades", "scissor__low": "blades", "ventilationgrille": "air grille", "seat": "seat height", "outer": "case lid", "switcher": "switch", "swith": "switch", "lockring": "lock ring", "pumpheadnut": "pump head nut", "swivelhandle": "swivel handle", "powerbutton": "power button", "buttonup": "up", "buttondown": "down", "buttonleft": "left", "buttonright": "right", "buttonback": "back", "buttonok": "OK", "buttonon": "on", "airjack": "air jack", "armpart": "handle", "wheelholder": "caster fork", "leftbrakepedal": "left brake pedal", "rightbrakepedal": "right brake pedal", "locknut": "lock nut", "jumper": "pivot pin", "mainbody": "body", "smallroller": "small roller", "horizontalwheel": "guide wheel", "faucets": "arm joint", "mechanism": "seat lever", "mechania": "seat lever",
 "part": "part", "cylinder": "cylinder", "fauset": "tap", "backwheel": "rear wheel", "loadplatform": "platform", "externalarms": "arms",
 "buttoncenter": "centre button", "buttonlock": "lock button", "powerswitch": "power switch", "directionswitch": "prime / spray", "pressuredial": "pressure knob",
 "valvedial": "valve", "pendolum": "pendulum", "smallknob": "small knob", "bigknob": "big knob", "manipulator": "knob", "bodyglass": "window",
 "handlehot": "hot tap", "handlecold": "cold tap", "rolling_system": "pulley", "carabine": "latch arm", "lholders": "spreaders", "shelf_spreaders": "shelf arms",
 "supportwheel": "support wheel", "supporttable": "table", "leverpole": "pump handle", "hydraulicarm": "hydraulic arm", "liftblock": "saddle",
 "internalspacer": "inner arm", "crane": "boom", "cutter": "cutter", "wh": "wheel", "drawersa": "drawer a", "drawersb": "drawer b", "drawersc": "drawer c", "drawersd": "drawer d",
 "pillowright": "right pad", "pillowleft": "left pad", "back": "back", "arrow": "needle", "presurearrow": "gauge", "pointer": "needle"}
INF = 350.0                                              # a revolute joint with a turn or more: it goes round


def unit(v):
    n = math.sqrt(sum(x * x for x in v)) or 1.0
    return [x / n for x in v]


def dot(a, b):
    return sum(x * y for x, y in zip(a, b))


def cross(a, b):
    return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]


def n(v):
    """A number for an expression."""
    return repr(round(float(v), 6))


def short(cid, asset):
    """('drawer', 5) from 'drawer_05', 'sm_wheel2_a02', 'sm_kitchenware_kettle_a01_lid', 'part_roller_09_b'."""
    s = re.sub(r"^sm_", "", cid)
    base = asset
    for k in (base + "_", re.sub(r"_[a-z]\d+$", "", base) + "_"):
        s = s.replace(k, "")
    s = re.sub(r"^(kitchenware|cleaning|utensils?|misc|food|labware|grocery)_\w*?_[a-z]\d\d_", "", s)
    s = re.sub(r"^part_", "", s)
    s = re.sub(r"_[a-z]\d\d(?=_|$)", "", s)
    v = re.search(r"_([a-z])$", s)
    s = re.sub(r"_[a-z]$", "", s)
    m = re.match(r"^(.*?)_?(\d*)(?:_(\d+))?((?:_b)*)$", s)
    b, i = m[1], m[2] or m[3] or ""
    if m[2] and m[3] and int(m[3]) > 1:
        i = m[2] + "_" + m[3]
    return b or "part", i.lstrip("0") + (v[1] if v else "")


class Mech:
    def __init__(s, tid, geo, spec):
        s.tid, s.asset, s.geo = tid, tid[9:], geo
        s.J = {j["id"]: j for j in geo["joints"]}
        s.controls, s.states, s.beh, s.eff, s.sounds, s.fixes, s.notes, s.done = [], [], [], [], [], [], [], {}
        s.C, s.order, s.logic, s.retype = {}, [], [], {}
        s.mid = [(a + b) / 2 for a, b in zip(geo["lo"], geo["hi"])]
        s.size = [b - a for a, b in zip(geo["lo"], geo["hi"])]
        sc = {c["id"]: c for c in spec["controls"]}
        for c in geo["ctl"]:
            o = sc.get(c["id"])
            j = s.J.get(c["j"])
            lo, hi = (o or c).get("range") or c["rg"]
            e = {"id": c["id"], "j": j, "lo": float(lo), "hi": float(hi), "rev": (o or {}).get("kind") in ("hinge", "rotary")}
            e["base"], e["ix"] = short(c["id"], s.asset)
            if e["rev"]:
                a, b = e["lo"], e["hi"]
                if max(abs(a), abs(b)) > 1000:
                    e["lo"], e["hi"] = -180.0, 180.0                 # n turns written in radians: it goes round
                elif max(abs(a), abs(b)) <= 6.4 and any(abs(x - round(x)) > 1e-3 for x in (a, b)):
                    d = [math.degrees(x) for x in (a, b)]
                    if all(abs(x - round(x)) < 0.05 for x, r in zip(d, (a, b)) if abs(r - round(r)) > 1e-3):
                        e["lo"], e["hi"] = [float(round(x)) for x in d]
                        s.fixes.append((c["id"], a, b, e["lo"], e["hi"]))
            e["turns"] = e["rev"] and e["hi"] - e["lo"] >= INF
            a, b = e["lo"], e["hi"]
            e["far"] = b if abs(b) >= abs(a) else a
            e["one"] = min(abs(a), abs(b)) < 0.13 * max(abs(a), abs(b)) or a * b > 0
            s.C[c["id"]] = e
            s.order.append(c["id"])

    # ---------------------------------------------------------------- finding parts
    def free(s, rx=None):
        return [c for c in s.order if c not in s.done and (rx is None or re.fullmatch(rx, s.C[c]["base"] + s.C[c]["ix"]) or
                                                           re.fullmatch(rx, s.C[c]["base"]))]

    def f(s, name):
        """The free part called so ('button4', 'lid')."""
        r = [c for c in s.free() if s.C[c]["base"] + s.C[c]["ix"] == name] or [c for c in s.free() if s.C[c]["base"] == name]
        if not r:
            raise KeyError(f"{s.asset}: no part {name!r} among {[s.C[c]['base'] + s.C[c]['ix'] for c in s.free()]}")
        return r[0]

    def pos(s, c):
        j = s.C[c]["j"]
        if not j or "lo" not in j:
            return [0, 0, 0]
        return [(a + b) / 2 for a, b in zip(j["lo"], j["hi"])]

    def across(s, cs, axis=None):
        """Parts ordered along the direction they spread in (top to bottom, or left to right seen from the front, +X)."""
        if not cs:
            return []
        P = {c: s.pos(c) for c in cs}
        if axis is None:
            sp = [max(p[k] for p in P.values()) - min(p[k] for p in P.values()) for k in range(3)]
            axis = 2 if sp[2] > 0.6 * max(sp) else sp.index(max(sp))
        return sorted(cs, key=lambda c: (-P[c][2] if axis == 2 else round(P[c][axis], 3), P[c][1], P[c][0]))

    def label(s, c):
        b = s.C[c]["base"]
        return WORDS.get(b, b).replace("_", " ").strip().capitalize()

    def names(s, cs):
        """{part: label}, numbered by place when several share a name."""
        g, out = {}, {}
        for c in cs:
            g.setdefault(s.label(c), []).append(c)
        for lab, m in g.items():
            if len(m) == 1:
                out[m[0]] = lab
                continue
            if len(m) == 2:
                a, b = s.pos(m[0]), s.pos(m[1])
                d = [abs(x - y) for x, y in zip(a, b)]
                k = d.index(max(d))
                if d[k] > 0.015 and k > 0:
                    lo, hi = (m[0], m[1]) if (a[k] < b[k]) else (m[1], m[0])
                    w = ("left", "right") if k == 1 else ("lower", "upper")
                    out[lo], out[hi] = f"{w[0]} {lab.lower()}".capitalize(), f"{w[1]} {lab.lower()}".capitalize()
                    continue
            for i, c in enumerate(s.across(m)):
                out[c] = f"{lab} {i + 1}"
        return out

    # ---------------------------------------------------------------- writing laws
    def control(s, cid, kind, label, lo, hi, d, desc, part=None):
        if any(x["id"] == cid for x in s.controls):
            raise ValueError(f"{s.asset}: control {cid} twice")
        j = s.C[part]["j"] if part and s.C[part]["j"] else None
        s.controls.append({"id": cid, "kind": kind, "label": label, "range": [float(lo), float(hi)], "default": float(d),
                           "desc": desc, **({"_joint": j["id"]} if j else {})})
        return cid

    def state(s, sid, u, desc, init=0.0, lo=None, hi=None):
        s.states.append({"id": sid, "unit": u, "init": float(init), "desc": desc, **({"min": lo} if lo is not None else {}),
                         **({"max": hi} if hi is not None else {})})
        return sid

    def law(s, target, kind, expr, desc, est=True, **k):
        s.beh.append({"id": f"b{len(s.beh)}_{target}", "target": target, "kind": kind, "expr": expr, "desc": desc,
                      **({"est": True} if est else {"src": "S1"}), **k})

    def moves(s, c, st, expr="x"):
        """The joint of a part takes its position from a state."""
        s.done[c] = st
        j = s.C[c]["j"]
        if j:
            s.eff.append({"state": st, "kind": "joint", "target": j["id"], "expr": expr})

    def say(s, text):
        s.logic.append(text)

    def u(s, c):
        return "deg" if s.C[c]["rev"] else "mm"

    def place(s, c, expr, desc, tau=0.0, est=True):
        """A part's position, in its joint's units: expression, optionally with a time constant."""
        e = s.C[c]
        st = s.state(c + "_pos", s.u(c), f"{s.label(c).lower()}: {'angle' if e['rev'] else 'travel'} of its joint (0 = as modelled)")
        s.law(st, "lag" if tau else "set", expr, desc, est, **({"tau": tau} if tau else {}))
        s.moves(c, st)
        return st

    def inward(s, c):
        """The end of the travel that pushes the part into the object."""
        e = s.C[c]
        if e["one"] or e["rev"] or not e["j"]:
            return e["far"]
        d = dot(e["j"]["ax"], [a - b for a, b in zip(s.mid, s.pos(c))])
        return e["hi"] if d > 0 else e["lo"]

    # ---------------------------------------------------------------- mechanisms
    def direct(s, c, label=None, desc=None, lim=None):
        """Moved by hand: 0 = as modelled, up to the asset's own limit."""
        e, u = s.C[c], s.u(c)
        lab = label or s._lab(c)
        src = "limits of the asset's joint"
        if any(f[0] == c for f in s.fixes):
            src = "limits of the asset's joint, which writes them in radians"
        if e["turns"]:
            lo, hi = lim or (-180, 180)
            s.control(c, "rotary", lab, lo, hi, 0, desc or f"turns it by hand, in degrees ({'no limits in the asset' if not lim else 'range estimated'})", c)
            return s.place(c, c, "turned by hand", 0, False)
        if e["one"]:
            far = lim if isinstance(lim, (int, float)) else e["far"]
            s.control(c, "hinge" if e["rev"] else "slider", lab, 0, abs(far), 0,
                      desc or f"{'opening angle' if e['rev'] else 'travel'} in {u} from the modelled position ({src})", c)
            return s.place(c, c if far > 0 else f"-{c}", "moved by hand", 0, False)
        s.control(c, "hinge" if e["rev"] else "slider", lab, e["lo"], e["hi"], 0, desc or f"{'angle' if e['rev'] else 'travel'} in {u}, 0 = as modelled ({src})", c)
        return s.place(c, c, "moved by hand", 0, False)

    def _lab(s, c):
        return s._names.get(c) or s.label(c)

    def press(s, c, label=None, desc="press it", tau=0.03):
        """A push button that springs back. Returns the expression 'pressed' (0/1)."""
        s.control(c, "button", label or s._lab(c), 0, 1, 0, desc, c)
        s.place(c, f"{c} * {n(s.inward(c))}", "goes in while it is pressed and springs back", tau)
        return f"({c} > 0.5)"

    def toggle(s, c, label=None, desc="switches it on and off", d=0):
        e = s.C[c]
        a, b = (0.0, e["far"]) if e["one"] else (e["lo"], e["hi"])
        if e["turns"]:
            a, b = 0.0, 90.0
        s.control(c, "toggle", label or s._lab(c), 0, 1, d, desc, c)
        s.place(c, f"{n(a)} + {n(b - a)} * {c}", "two positions", 0.03)
        return f"({c} > 0.5)"

    def trigger(s, c, label=None, desc="how far the trigger is pulled, in %"):
        s.control(c, "slider", label or "Trigger", 0, 100, 0, desc, c)
        s.place(c, f"{c} / 100 * {n(s.inward(c))}", "pulled by the finger", 0.03)
        return f"({c} / 100)"

    def param(s, cid, kind, label, lo, hi, d, desc):
        return s.control(cid, kind, label, lo, hi, d, desc)

    def follow(s, c, frac, desc, tau=0.08, far=None):
        """A part moved by the mechanism: `frac` 0..1 of its travel."""
        return s.place(c, f"{n(s.C[c]['far'] if far is None else far)} * {frac}", desc, tau)

    def motor(s, name, outs, rpm, up=0.4, down=1.2, desc="speed", noise=None, hum=None):
        """A shaft: speed reaches `rpm` (expression) with a lag, the angle integrates it; outs: parts or (part, ratio)."""
        sp = s.state(f"{name}_rpm", "rpm", f"{desc}", 0)
        s.law(sp, "lag", rpm, f"{desc}: run-up {up} s, run-down {down} s", True, tau=up, tau_off=down)
        outs = [(o if isinstance(o, tuple) else (o, 1.0)) for o in outs]
        if outs:
            an = s.state(f"{name}_angle", "deg", f"angle turned by it ({desc})")
            s.law(an, "ode", f"6 * {sp}", "one turn per minute is 6 degrees per second", False)
            for o, r in outs:
                s.moves(o, an, "x" if r == 1 else f"x * {n(r)}")
        if noise:
            hz, db, full = noise
            s.sound(name + "_air", "pink", hz, f"{db} + 40 * log10(max({sp}, 1) / {full})", f"{sp} > {0.08 * full}", outs[0][0] if outs else None)
        if hum:
            mult, db, full = hum
            s.sound(name + "_motor", "saw", f"max({sp}, 1) / 60 * {mult}", f"{db} + 30 * log10(max({sp}, 1) / {full})", f"{sp} > {0.08 * full}", outs[0][0] if outs else None)
        return sp

    def sound(s, sid, wave, freq, db, on, part=None, env=None, partials=None):
        ids = {x["id"] for x in s.states}                 # sounds hear states only: a control gets one that copies it
        for c in s.controls:
            if re.search(rf"\b{re.escape(c['id'])}\b", f"{on} {freq} {db}") and c["id"] not in ids:
                k = c["id"] + "_on"
                if k not in ids:
                    s.state(k, "-", f"value of the control «{c['label']}» (memory)", c["default"])
                    s.law(k, "set", c["id"], "what the hand is doing")
                on, freq, db = (re.sub(rf"\b{re.escape(c['id'])}\b", k, x) if isinstance(x, str) else x for x in (on, freq, db))
        e = {"id": sid, "wave": wave, "freq": freq, "level_db": db, "on": on, "env": env or {"a": 0.05, "d": 0.05, "s": 1, "r": 0.1}}
        if partials:
            e["partials"] = partials
        if part and s.C[part]["j"]:
            e["pos"] = "Bodies/" + s.C[part]["j"]["b1"]
        s.sounds.append(e)

    def speed(s, outs, label, top, desc, name="shaft", up=0.4, down=1.5, d=0):
        """Nothing in the asset drives it: the engine or motor it belongs to is a control."""
        s.param("speed", "slider", label, 0, top, d, desc)
        s.say(f"{label} turns {', '.join(s._lab(o[0] if isinstance(o, tuple) else o).lower() for o in outs[:6])}.")
        return s.motor(name, outs, "speed", up, down, "speed of the shaft")

    def power(s, label="Power", desc="switches it on (the asset has no switch part)", d=0):
        s.param("power", "toggle", label, 0, 1, d, desc)
        return "(power > 0.5)"

    def latch(s, sid, up, off, desc, init=0):
        """1 from `up` until `off` (off wins)."""
        s.state(sid, "bool", desc, init)
        s.law(sid, "set", f"0 if {off} else (1 if {up} else {sid})", desc)
        return f"({sid} > 0.5)"

    def keys(s, cs, values, sid, desc, labels=None, u="-"):
        """Interlocked keys: the last one pressed stays in and gives its value."""
        s.state(sid, u, desc, values[0])
        e = sid
        for c, v in reversed(list(zip(cs, values))):
            e = f"({n(v)} if {c} > 0.5 else {e})"
        s.law(sid, "set", e, f"{desc}: the last key pressed")
        for i, (c, v) in enumerate(zip(cs, values)):
            s.control(c, "button", labels[i] if labels else s._lab(c), 0, 1, 0, f"press it: {desc} = {v:g}", c)
            s.place(c, f"{n(s.inward(c))} * max({c}, 0.6 if abs({sid} - {n(v)}) < 0.01 else 0)", "the key chosen stays half in", 0.03)
        return sid

    def latched(s, door, locks, frac=0.04):
        """Opening the door by hand works its latch first."""
        d = s.direct(door)
        top = abs(s.C[door]["far"]) or 90
        for k in locks:
            e = s.C[k]
            far = e["far"] if not e["turns"] else 90
            s.control(k, "toggle", s._lab(k), 0, 1, 0, "releases it; opening the door also does", k)
            s.place(k, f"{n(far)} * max({k}, min(1, abs({d}) / {n(top * frac)}))", "released by hand or by opening the door", 0.05)
        s.say(f"{s._lab(door)}: its {' and '.join(s._lab(k).lower() for k in locks)} let{'s' if len(locks) == 1 else ''} go before it opens.")
        return d

    def opened_by(s, lid, cond, tau=0.18):
        """A lid with a control of its own that a pedal or button also opens (cond: 0..1)."""
        e = s.C[lid]
        s.control(lid, "hinge", s._lab(lid), 0, abs(e["far"]), 0, "opens it by hand, in degrees", lid)
        return s.place(lid, f"{'-' if e['far'] < 0 else ''}max({lid}, {n(abs(e['far']))} * {cond})", "opened by hand or by the mechanism; closes softly", tau)

    def roll(s, wheels, extra=None):
        """Wheels on the ground: one control moves the object along, each wheel turns by distance / radius."""
        if not wheels:
            return
        brakes = [c for c in s.free() if re.search("brake", s.C[c]["base"]) and s.C[c]["rev"]]
        for b, lab in s.names(brakes).items():
            s.toggle(b, lab, "locks the wheels")
        s.param("roll", "slider", "Push it along", -2000, 2000, 0, "distance pushed, in mm; the wheels turn with it (the object itself stays in place)")
        st = s.state("rolled", "mm", "distance rolled")
        if brakes:
            s.state("roll_before", "mm", "memory of the push control")
            s.law(st, "set", f"rolled + (roll - roll_before) * (0 if {' or '.join(f'{b} > 0.5' for b in brakes)} else 1)", "rolls with the push unless a brake is on")
            s.law("roll_before", "set", "roll", "bookkeeping", False)
            s.say("The wheels turn when it is pushed, unless a brake is on.")
        else:
            s.law(st, "set", "roll", "rolls with the push", False)
            s.say("All the wheels turn together when it is pushed, each at the rate of its own radius.")
        ref = s.C[wheels[0]]["j"]["ax"] if s.C[wheels[0]]["j"] else [0, 1, 0]
        for w in wheels:
            j = s.C[w]["j"]
            r = s.wheel_radius(j) if j else 0.05
            s.moves(w, st, f"x * {n((1 if not j or dot(j['ax'], ref) >= 0 else -1) * 180 / math.pi / (1000 * r))}")

    def wheel_radius(s, j):
        ax = [abs(x) for x in j["ax"]]
        k = ax.index(max(ax))
        d = [b - a for i, (a, b) in enumerate(zip(j["lo"], j["hi"])) if i != k]
        return max(sum(d) / 4, 0.003)

    def swivel(s, cs):
        if not cs:
            return
        s.param("swivel", "rotary", "Swivel the casters", -180, 180, 0, "turns all the caster forks, in degrees")
        st = s.state("swivelled", "deg", "angle of the caster forks")
        s.law(st, "set", "swivel", "all together", False)
        for c in cs:
            e = s.C[c]
            s.moves(c, st, "x" if e["turns"] else f"min(max(x, {n(e['lo'])}), {n(e['hi'])})")

    def rollers(s, cs, on, top=0.5, name="belt", label="Belt speed", desc="speed of the goods on the rollers, m/s; negative = backwards (estimated range)"):
        """A conveyor: every roller turns so that its top moves the same way as its neighbour's."""
        P = {c: s.pos(c) for c in cs}
        sign, todo = {}, list(cs)
        # follow the line of rollers: the next one is the nearest to any already signed
        first = min(todo, key=lambda c: (P[c][0] + P[c][1]))
        sign[first] = 1
        todo.remove(first)
        near = {c: (sum((a - b) ** 2 for a, b in zip(P[c], P[first])), first) for c in todo}
        while todo:
            c = min(todo, key=lambda c: near[c][0])
            q = near[c][1]
            sign[c] = sign[q] * (1 if dot(s.C[c]["j"]["ax"], s.C[q]["j"]["ax"]) >= 0 else -1)
            todo.remove(c)
            for o in todo:
                d = sum((a - b) ** 2 for a, b in zip(P[o], P[c]))
                if d < near[o][0]:
                    near[o] = (d, c)
        s.param(f"{name}_speed", "slider", label, -top, top, round(top * 0.6, 2) if name == "belt" else 0, desc)
        v = s.state(f"{name}_mps", "m/s", f"surface speed ({name})")
        s.law(v, "lag", f"{name}_speed if {on} else 0", "starts and stops smoothly", True, tau=0.4)
        d = s.state(f"{name}_mm", "mm", f"distance carried ({name})")
        s.law(d, "ode", f"1000 * {v}", "integral of the speed", False)
        for c in cs:
            s.moves(c, d, f"x * {n(sign[c] * 180 / math.pi / (1000 * s.wheel_radius(s.C[c]['j'])))}")
        s.sound(f"{name}_rollers", "pink", "220", f"58 + 40 * log10(max(abs({v}), 0.01) / 0.3)", f"abs({v}) > 0.02")
        s.say(f"The motor turns the {len(cs)} {'rollers' if name == 'belt' else 'cross rollers'} together: the same surface speed for all.")

    def gauge(s, c, frac, desc, tau=0.25, lim=None):
        e = s.C[c]
        far = lim if lim is not None else ((240.0 if e["lo"] > -1 else -240.0) if e["turns"] else e["far"])
        return s.place(c, f"{n(far)} * min(max({frac}, 0), 1)", desc, tau)

    def reading(s, c, label=None, top=100, u="%", lim=None):
        """A needle whose cause is outside the object: its reading is a control."""
        lab = label or s._lab(c)
        s.control(c, "slider", lab, 0, top, 0, f"what the instrument is measuring, in {u} (scale estimated)", c)
        s.gauge(c, f"{c} / {top}", "the needle follows the reading", lim=lim)

    def down(s, c):
        """+1 / -1: the turn that lowers the tip of a lever."""
        j = s.C[c]["j"]
        return -1 if cross(j["ax"], j["tip"])[2] > 0 else 1

    def pair(s, cs, cid, label, desc):
        """Parts that open together, each over its own travel."""
        s.param(cid, "slider", label, 0, 100, 0, desc)
        for c in cs:
            s.follow(c, f"({cid} / 100)", "opens with the rest", 0.05)

    def screw(s, slide, turn, lead, label, desc, bars=()):
        """A lead screw: the jaw moves `lead` mm per turn."""
        d = s.direct(slide, label, desc)
        s.place(turn, f"{d} * {n(360 / lead)}", f"the screw turns once every {lead:g} mm of travel")
        s.say(f"The screw and the jaw move together ({lead:g} mm per turn, estimated).")
        return d
