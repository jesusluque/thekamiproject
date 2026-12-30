# SPDX-License-Identifier: GPL-3.0-or-later
"""A kami in the Blender scene: its USD imported once, then moved, lit and shown as the engine says.

Every imported object and material carries its USD path ("kami_path") and its kami ("kami"), so the link between the two
survives undo, renaming and saving the file."""
import base64
import math
import os
import re
import tempfile

import bpy
import numpy as np
from mathutils import Matrix, Vector

from . import pictures

COLL = "kami"
SKIP = {"Env", "Function", "Joints", "Physics", "PhysicsScene", "PhysicsMaterials", "CollisionGroups"}
LM_PER_W = 20        # how bright the lamps' lumens look beside Blender's watts: an 800 lm bulb as a 40 W light
PARAM = {"roughness": "Roughness", "metallic": "Metallic", "opacity": "Alpha", "coat": "Coat Weight", "transmission": "Transmission Weight"}
OBJS = {}          # id -> Kami


def stem(name):
    return re.sub(r"\.\d{3,}$", "", name)


def principled(mat):
    nt = getattr(mat, "node_tree", None)
    return next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None) if nt else None


def socket(mat, name):
    b = principled(mat)
    return b.inputs.get(name) if b else None


def mat4(v):
    """Column-major 16 numbers (three.js) -> Matrix."""
    return Matrix((v[0::4], v[1::4], v[2::4], v[3::4]))


def collection(scene):
    c = bpy.data.collections.get(COLL) or bpy.data.collections.new(COLL)
    if c.name not in scene.collection.children:
        scene.collection.children.link(c)
    return c


def _import(desc, variant):
    """The package's visible part in the file: its new objects, by USD path."""
    from pxr import Sdf, Usd
    usd, tmp = desc["usd"], None
    stage = Usd.Stage.Open(usd)
    root = stage.GetDefaultPrim()
    v = desc.get("variants")
    finish = v and variant and variant != root.GetVariantSets().GetVariantSelection(v["set"])
    bare = [p.GetPath() for p in stage.Traverse() if not p.GetTypeName() and p.IsDefined()]
    if finish or bare:
        # said in a layer over the package, which is never written: the finish chosen, and a type for the prims that
        # have none (Blender leaves those out, and what hangs from them loses its place)
        fd, tmp = tempfile.mkstemp(suffix=".usda", prefix="kami_")
        os.close(fd)
        layer = Sdf.Layer.CreateAnonymous(".usda")
        layer.subLayerPaths.append(usd.replace("\\", "/"))
        over = Usd.Stage.Open(layer)
        for k in ("metersPerUnit", "upAxis"):
            if stage.HasAuthoredMetadata(k):
                over.SetMetadata(k, stage.GetMetadata(k))
        over.SetDefaultPrim(over.GetPrimAtPath(root.GetPath()))
        for p in bare:
            over.GetPrimAtPath(p).SetTypeName("Xform")
        if finish:
            over.GetPrimAtPath(root.GetPath()).GetVariantSets().SetSelection(v["set"], variant)
        layer.Export(tmp)
    mask = ",".join(str(c.GetPath()) for c in root.GetChildren() if c.GetName() not in SKIP)
    before, mats, caches, sel = set(bpy.data.objects), set(bpy.data.materials), set(bpy.data.cache_files), list(bpy.context.selected_objects)
    want = dict(filepath=tmp or usd, prim_path_mask=mask, merge_parent_xform=False, import_visible_only=False, import_skeletons=False,
                import_cameras=False, set_frame_range=False, create_world_material=False, import_all_materials=False,
                mtl_name_collision_mode="MAKE_UNIQUE", import_subdivision=False, create_collection=False, validate_meshes=False)
    known = bpy.ops.wm.usd_import.get_rna_type().properties.keys()
    try:
        bpy.ops.wm.usd_import(**{k: x for k, x in want.items() if k in known})
    finally:
        if tmp:
            os.unlink(tmp)
    new = [o for o in bpy.data.objects if o not in before]
    # Blender ties the parts whose transform it takes for animated to the file: they are let go where they are
    bpy.context.view_layer.update()
    at = {o: o.matrix_local.copy() for o in new if o.constraints}
    for o, m in at.items():
        for c in list(o.constraints):
            o.constraints.remove(c)
        o.matrix_local = m
    for o in new:
        for x in [x for x in o.modifiers if x.type == "MESH_SEQUENCE_CACHE"]:
            o.modifiers.remove(x)
    for c in [c for c in bpy.data.cache_files if c not in caches]:
        bpy.data.batch_remove([c])
    paths, fresh, below = {}, [m for m in bpy.data.materials if m not in mats], {}
    for o in new:
        if o.parent:
            below.setdefault(o.parent, []).append(o)

    def walk(o, p):
        paths[p] = o
        for c in below.get(o, ()):
            walk(c, f"{p}/{stem(c.name)}")
    for o in new:
        if o.parent is None:
            walk(o, f"/{stem(o.name)}")
    for o in bpy.context.selected_objects:
        o.select_set(o in sel)
    mpath = {p.GetName(): str(p.GetPath()) for p in stage.Traverse() if p.GetTypeName() == "Material"}
    for m in fresh:
        m["kami"], m["kami_path"] = desc["id"], mpath.get(stem(m.name), "")
    return stage, root, paths


class Kami:
    """One object of the scene and what the engine moves in it."""

    def __init__(self, desc):
        self.d = desc
        self.id = desc["id"]
        self.fx = {e["name"]: e for e in desc["effects"]}
        self.now = {}            # effect name -> value, as last shown
        self.variant = (desc.get("variants") or {}).get("current") or ""
        self.known = {}          # control -> value the engine and the panel agree on
        self.info = {}
        self.skins = None
        self.last = {}           # "screen", "lcd" -> the picture shown
        self.reels = {}          # the same -> the film being baked
        self.index()

    # ---- finding the parts again
    def index(self):
        self.obs, self.mats, self.root = {}, {}, None
        for o in bpy.data.objects:
            if o.get("kami") == self.id:
                self.obs[o["kami_path"]] = o
        self.root = self.obs.get(self.d["root"])
        for m in bpy.data.materials:
            if m.get("kami") == self.id and m.get("kami_path"):
                self.mats.setdefault(m["kami_path"], []).append(m)
        # Blender hides an object, not what hangs from it: which effects show each part, and which parts each effect
        by, self.under, self.shows = {}, {}, {}
        for e in self.d["effects"]:
            if e["kind"] == "visibility":
                for t in (e["target"], e["target"] + "_labels"):          # its lettering goes with it
                    by.setdefault(t, []).append(e["name"])
        for p in self.obs if by else ():
            q = p
            while q:
                for n in by.get(q, ()):
                    self.under.setdefault(p, []).append(n)
                    self.shows.setdefault(n, []).append(p)
                q = q.rpartition("/")[0]

    @property
    def ok(self):
        try:
            return self.root is not None and self.root.name in bpy.data.objects
        except ReferenceError:
            return False

    # ---- bringing it in
    @classmethod
    def load(cls, scene, desc):
        variant = (desc.get("variants") or {}).get("current") or ""
        stage, root, paths = _import(desc, variant)
        coll = collection(scene)
        targets = {e["target"] for e in desc["effects"] if e["kind"] == "visibility"}
        homes = {c for o in list(paths.values())[:1] for c in o.users_collection if c != coll}
        for p, o in paths.items():
            o["kami"], o["kami_path"] = desc["id"], p
            if o.name not in coll.objects:
                coll.objects.link(o)
            for c in homes:
                if o.name in c.objects:
                    c.objects.unlink(o)
            if o.type == "EMPTY":
                o.empty_display_size = 0.001
            prim = stage.GetPrimAtPath(p)
            a = prim.GetAttribute("visibility") if prim else None
            if a and a.Get() == "invisible" and p not in targets:
                for q, x in paths.items():
                    if q == p or q.startswith(p + "/"):
                        x["kami_hidden"] = True
            if o.type == "LIGHT":
                lm = prim.GetAttribute("twin:light:lumens_per_unit") if prim else None
                o["kami_energy"] = lm.Get() / LM_PER_W if lm and lm.Get() else o.data.energy or 1.0
            if desc["root"] != p:
                o["kami_rest"] = [x for r in o.matrix_local for x in r]
        k = cls(desc)
        if k.root is None:
            raise RuntimeError(f"{desc['id']}: Blender imported nothing from {desc['usd']}")
        for o in k.obs.values():
            if o.get("kami_hidden"):
                o.hide_render = o.hide_viewport = True
        k.controls()
        return k

    def controls(self):
        """The controls as properties of the root object, each with its own range: they can be keyframed like any other."""
        for c in self.d["controls"]:
            n = f"ctl_{c['id']}"
            if n not in self.root:
                self.root[n] = float(c["default"])
            lo, hi = sorted(c["range"])
            self.root.id_properties_ui(n).update(min=lo, max=hi, soft_min=lo, soft_max=hi, default=float(c["default"]),
                                                 description=(c.get("desc") or c["label"])[:200])
            self.known[c["id"]] = float(self.root[n])

    def rest(self, o):
        r = o.get("kami_rest")
        return Matrix((r[0:4], r[4:8], r[8:12], r[12:16])) if r else o.matrix_local.copy()

    def bounds(self, part=None):
        """(low, high) corners in the scene of what is drawn (of one part and what hangs from it)."""
        bpy.context.view_layer.update()
        pts = [o.matrix_world @ Vector(c) for p, o in self.obs.items() if o.type == "MESH" and not o.hide_render and (not part or p == part or p.startswith(part + "/")) for c in o.bound_box]
        if not pts:
            return None
        return [min(p[i] for p in pts) for i in range(3)], [max(p[i] for p in pts) for i in range(3)]

    def remove(self):
        data = set()
        for o in list(self.obs.values()):
            try:
                if o.data:
                    data.add(o.data)
                bpy.data.objects.remove(o)
            except ReferenceError:
                pass
        for ms in self.mats.values():
            for m in ms:
                bpy.data.materials.remove(m)
        for d in data:
            if d.users == 0:
                (bpy.data.meshes if isinstance(d, bpy.types.Mesh) else bpy.data.lights if isinstance(d, bpy.types.Light) else bpy.data.curves).remove(d)

    def set_variant(self, name):
        """Another finish: the package's materials again with that choice, put on the meshes already here."""
        self.variant = name
        self.d["variants"]["current"] = name
        old = [m for ms in self.mats.values() for m in ms]
        _, _, paths = _import(self.d, name)
        for p, t in paths.items():
            o = self.obs.get(p)
            if o and o.type == "MESH" and t.type == "MESH":
                for i, m in enumerate(t.data.materials):
                    if i < len(o.data.materials):
                        o.data.materials[i] = m
        gone = {o.data for o in paths.values() if o.data}
        for o in list(paths.values()):
            bpy.data.objects.remove(o)
        for d in gone:
            if d.users == 0:
                (bpy.data.meshes if isinstance(d, bpy.types.Mesh) else bpy.data.lights).remove(d)
        for m in old:
            bpy.data.materials.remove(m)
        self.index()
        again, self.now = self.now, {}
        self.show({"effects": again, **self.last})

    # ---- what the engine says
    def show(self, o, key=None):
        """Bodies, effects and points as they are now; `key`: the frame to keyframe what changed at."""
        if not self.ok:
            self.index()
            if not self.ok:
                return
        for b, m in o.get("bodies", {}).items():
            ob = self.obs.get(f"{self.d['root']}/Bodies/{b}")
            if ob and not ob.get("kami_free"):
                if key is not None and ob.rotation_mode != "QUATERNION":
                    ob.rotation_mode = "QUATERNION"
                ob.matrix_local = mat4(m)
                if key is not None:
                    for p in ("location", "rotation_quaternion", "scale"):
                        ob.keyframe_insert(p, frame=key)
        shown = set()
        for n, v in o.get("effects", {}).items():
            v = float(v)
            self.now[n] = v
            e = self.fx.get(n)
            if e:
                if e["kind"] == "visibility":
                    shown.update(self.shows.get(n, ()))
                else:
                    self.effect(e, v, key)
        for p in shown:
            ob = self.obs[p]
            hide = bool(ob.get("kami_hidden")) or any(self.now.get(n, 1.0) <= 0.5 for n in self.under[p])
            if ob.hide_render != hide or ob.hide_viewport != hide:      # setting it, even to the same, makes Blender sort everything again
                ob.hide_render = ob.hide_viewport = hide
            if key is not None:
                ob.keyframe_insert("hide_render", frame=key)
                ob.keyframe_insert("hide_viewport", frame=key)
        for p, b in o.get("points", {}).items():
            ob = self.obs.get(p)
            a = np.frombuffer(base64.b64decode(b), dtype=np.float32)
            if ob and ob.type == "MESH" and len(ob.data.vertices) * 3 == len(a):
                self.reshape(ob, a, key)
        if self.d.get("skinned") and o.get("bodies"):
            self.skin(key)
        for what in ("screen", "lcd"):
            if what in o:
                self.picture(what, o[what], key)

    # ---- the pictures on its screens
    def screens(self, what):
        """The materials that carry a picture, on meshes with a flat UV map for it."""
        t = self.d.get(what)
        if not t:
            return []
        if what == "lcd":
            ob = self.obs.get(t)
            if not ob or ob.type != "MESH":
                return []
            if not ob.data.materials:
                ob.data.materials.append(bpy.data.materials.new(f"{self.id} lcd"))
            m = ob.data.materials[0]
            if not m.get("kami_lcd"):                 # a material of its own: others may share the one it came with
                m = ob.data.materials[0] = m.copy()
                m["kami"], m["kami_path"], m["kami_lcd"] = self.id, "", True
                m.use_nodes = True
            meshes, mats = [ob], [m]
        else:
            mats = self.mats.get(t, [])
            meshes = [o for o in self.obs.values() if o.type == "MESH" and any(m in mats for m in o.data.materials)]
        for o in meshes:
            pictures.flat_uv(o, self._local(o["kami_path"])[:3, :3])
        return mats

    def picture(self, what, p, key=None):
        mats = self.screens(what)
        if not mats:
            return
        self.last[what] = p
        name = "Emission Color" if what == "screen" else "Base Color"
        if p:
            im = pictures.image(f"kami {self.id} {what}", p)
            for m in mats:
                pictures.put(m, im, name)
        elif what == "screen" and key is None:
            for m in mats:
                pictures.take(m)
            self.show({"effects": {n: v for n, v in self.now.items() if self.fx.get(n, {}).get("target") == self.d["screen"]}})
        if what == "lcd":
            ob = self.obs[self.d["lcd"]]
            if ob.hide_render != (not p) or ob.hide_viewport != (not p):
                ob.hide_render = ob.hide_viewport = not p
            if key is not None:
                ob.keyframe_insert("hide_render", frame=key)
                ob.keyframe_insert("hide_viewport", frame=key)

    def film(self, o, n, folder):
        """Frame n (from 0) of the films being baked, from what the engine says of it."""
        for what in ("screen", "lcd"):
            if o.get(what) and what not in self.reels:
                r = self.reels[what] = pictures.Reel(folder, f"{self.id}_{what}")
                for _ in range(n):                    # nothing on it until now
                    r.add(None)
            if what in self.reels:
                self.reels[what].add(o.get(what))

    def film_end(self, start):
        for what, r in self.reels.items():
            r.play(self.screens(what), start)
        n, self.reels = len(self.reels), {}
        return n

    def effect(self, e, v, key):
        ob, kind, pos = self.obs.get(e["target"]), e["kind"], max(v, 0.0)
        if kind == "light":
            if ob and ob.type == "LIGHT":
                ob.data.energy = float(ob.get("kami_energy", 1.0)) * pos
                if key is not None:
                    ob.data.keyframe_insert("energy", frame=key)
            return
        if kind == "scale":
            if ob:
                s = max(v, 1e-4)
                ob.matrix_local = self.rest(ob) @ Matrix(((1, 0, 0, 0), (0, 1, 0, 0), (0, 0, s, e["scaleBase"] * (1 - s)), (0, 0, 0, 1)))
                if key is not None:
                    for p in ("location", "scale"):
                        ob.keyframe_insert(p, frame=key)
            return
        col = e.get("color") or [1.0, 1.0, 1.0]
        for m in self.mats.get(e["target"], []):
            if kind == "emissive_texture" and pictures.shown(m):
                continue                                  # the picture's own light
            sets = []
            if kind == "emissive":
                sets = [("Emission Color", (*col[:3], 1.0)), ("Emission Strength", 2.0 * pos)]
            elif kind == "emissive_texture":
                sets = [("Emission Color", (1.0, 1.0, 1.0, 1.0)), ("Emission Strength", pos)]
            elif kind == "color":
                sets = [("Base Color", (col[0] * v, col[1] * v, col[2] * v, 1.0))]
            elif kind == "material_param":
                sets = [(PARAM.get(e.get("param") or "roughness", "Roughness"), v)]
            for name, val in sets:
                s = socket(m, name)
                if s is None or s.is_linked:
                    continue
                s.default_value = val
                if key is not None:
                    s.keyframe_insert("default_value", frame=key)

    def reshape(self, ob, co, key):
        if key is None and ob.data.shape_keys:
            ob.shape_key_clear()                  # baked before: it moves by itself again
        ob.data.vertices.foreach_set("co", co)
        ob.data.update()
        self.shape(ob, key)

    def shape(self, ob, key):
        """A mesh that changes its form, baked: its form at this frame as one more absolute shape key."""
        me = ob.data
        if key is None:
            return
        if not me.shape_keys:
            ob.shape_key_add(name="kami", from_mix=False)
            me.shape_keys.use_relative = False
            b = me.shape_keys.key_blocks[0]
        else:
            b = ob.shape_key_add(name=f"kami {key}", from_mix=False)
            sk = me.shape_keys            # still until the frame before
            sk.keyframe_insert("eval_time", frame=key - 1)
        co = np.empty(len(me.vertices) * 3, dtype=np.float32)
        me.vertices.foreach_get("co", co)
        b.points.foreach_set("co", co)
        b.interpolation = "KEY_LINEAR"
        me.shape_keys.eval_time = b.frame
        me.shape_keys.keyframe_insert("eval_time", frame=key)

    # ---- cloth, bellows, chains: meshes weighted to the moving bodies (UsdSkel)
    def _skins(self):
        from pxr import Usd, UsdGeom
        stage = Usd.Stage.Open(self.d["usd"])
        xf, root = UsdGeom.XformCache(), stage.GetPrimAtPath(self.d["root"])
        bodies = next(([str(t) for t in p.GetRelationship("kami:skel:bodies").GetTargets()] for p in stage.Traverse() if p.HasRelationship("kami:skel:bodies")), [])
        inv = xf.GetLocalToWorldTransform(root).GetInverse()
        # Usd's matrices are for row vectors: transposed here
        at = lambda p: np.array(xf.GetLocalToWorldTransform(stage.GetPrimAtPath(p)) * inv).T
        bind = [np.linalg.inv(at(b)) for b in bodies]
        out = []
        for p in stage.Traverse():
            ji, jw = p.GetAttribute("primvars:skel:jointIndices"), p.GetAttribute("primvars:skel:jointWeights")
            path = str(p.GetPath())
            if not bodies or not ji or not ji.HasAuthoredValue() or path not in self.obs:
                continue
            pts = np.array(UsdGeom.Mesh(p).GetPointsAttr().Get(), dtype=float)
            i, w = np.array(ji.Get()), np.array(jw.Get(), dtype=float)
            if len(pts) and len(i) >= len(pts):
                k = len(i) // len(pts)
                rest = np.c_[pts, np.ones(len(pts))] @ at(path).T
                out.append((path, i.reshape(-1, k), w.reshape(-1, k), rest))
        return bodies, bind, out

    def _local(self, path):
        """A part's transform from the root, from its parents' own (no scene update needed)."""
        m, o = Matrix.Identity(4), self.obs.get(path)
        while o is not None and o != self.root:
            m, o = o.matrix_parent_inverse @ o.matrix_basis @ m, o.parent      # matrix_local waits for the next scene update
        return np.array(m)

    def skin(self, key=None):
        if self.skins is None:
            self.skins = self._skins()
        bodies, bind, meshes = self.skins
        if not meshes:
            return
        T = np.array([self._local(b) @ q for b, q in zip(bodies, bind)])
        for path, i, w, rest in meshes:
            ob = self.obs[path]
            world = np.einsum("vk,vkab,vb->va", w, T[i], rest)
            co = (world @ np.linalg.inv(self._local(path)).T)[:, :3]
            if len(ob.data.vertices) == len(co):
                self.reshape(ob, co.astype(np.float32).ravel(), key)


def arrange(k):
    """A new object beside the ones already in the scene, along X."""
    b = k.bounds()
    others = [x.bounds() for x in OBJS.values() if x is not k and x.ok]
    others = [x for x in others if x]
    if b and others:
        gap = 0.15 * max(b[1][0] - b[0][0], 0.1)
        k.root.location.x += max(o[1][0] for o in others) + gap - b[0][0]


def stand(stands):
    """What a flow stands on something else ("# stand on scale/bowl 0 0 0 turn 0 0 90"): the middle of its base on the
    middle of that part's top. Said in the web viewer's axes (Y up, mm); a guest's host may be a guest too."""
    left = {i: s for i, s in stands.items() if i in OBJS and s["on"] in OBJS}
    axes = Matrix(((1, 0, 0), (0, 0, -1), (0, 1, 0)))              # (x, y, z) with Y up -> with Z up
    while left:
        i = next((i for i, s in left.items() if s["on"] not in left), None)
        if i is None:
            return
        s, k = left.pop(i), OBJS[i]
        host, at = OBJS[s["on"]], None
        if s["part"]:
            at = next((p for p in host.obs if "/Bodies/" in p and p.endswith("/" + s["part"])), None)
            if at is None:                                          # a part Blender does not bring in (a table): beside it
                continue
        top, up = host.bounds(at), k.root.get("kami_upright")
        if up is None:
            up = k.root["kami_upright"] = [x for r in k.root.matrix_world.to_3x3() for x in r]
        rx, ry, rz = (math.radians(x) for x in s["turn"])
        turn = Matrix.Rotation(ry, 3, "Y") @ Matrix.Rotation(rx, 3, "X") @ Matrix.Rotation(rz, 3, "Z")
        rest = Matrix((up[0:3], up[3:6], up[6:9]))
        m = (axes @ turn @ axes.transposed() @ rest).to_4x4()
        m.translation = k.root.matrix_world.translation
        k.root.matrix_world = m
        b = k.bounds()
        if not top or not b:
            continue
        off = axes @ Vector([x / 1000 for x in s["off"]])
        mid = lambda q, j: (q[0][j] + q[1][j]) / 2
        k.root.location += Vector((mid(top, 0) - mid(b, 0), mid(top, 1) - mid(b, 1), top[1][2] - b[0][2])) + off
    bpy.context.view_layer.update()


def reindex():
    for k in list(OBJS.values()):
        k.index()
