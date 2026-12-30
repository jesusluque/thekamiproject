# SPDX-License-Identifier: GPL-3.0-or-later
"""Fire, smoke and steam with Blender's own fluid simulation, where the kamis say they burn, smoke or steam."""
import os

import bpy
from mathutils import Matrix, Vector

from . import pictures

TAG = "kami_smoke"
# res: cells along the box's height; speed: how fast it goes; beta: rise with heat; vort: curls; out: seconds until it has gone
KIND = {
    "steam": dict(res=96, speed=1.0, alpha=0.0, beta=1.2, vort=0.12, out=1.6, density=0.8, heat=1.0, vel=0.9, look=14.0, colour=(0.95, 0.96, 1.0)),
    "smoke": dict(res=96, speed=0.6, alpha=0.0, beta=0.6, vort=0.2, out=4.0, density=0.6, heat=1.0, vel=0.15, look=12.0, colour=(0.42, 0.42, 0.44)),
    "fire": dict(res=96, speed=0.7, alpha=0.0, beta=0.1, vort=0.0, out=1.0, density=0.0, heat=0.4, vel=0.02, look=1.0, colour=(0.1, 0.1, 0.1)),
    "coals": dict(res=80, speed=0.7, alpha=0.0, beta=0.8, vort=0.3, out=1.5, density=0.1, heat=1.0, vel=0.2, look=4.0, colour=(0.3, 0.3, 0.3)),
}


def remove():
    """Take the simulated air away; the objects' own fixed shapes come back with the next picture."""
    n = 0
    for o in bpy.data.objects:
        if o.get("kami_air"):
            del o["kami_air"], o["kami_hidden"]
    for o in [o for o in bpy.data.objects if o.get(TAG)]:
        d, mats = o.data, list(o.data.materials) if o.data else []
        bpy.data.objects.remove(o)
        n += 1
        if d and d.users == 0:
            bpy.data.meshes.remove(d)
        for m in mats:
            if m and m.users == 0:
                bpy.data.materials.remove(m)
    return n


def box(name, size, at):
    x, y, z = (s / 2 for s in size)
    me = bpy.data.meshes.new(name)
    me.from_pydata([(i * x, j * y, k * z) for k in (-1, 1) for j in (-1, 1) for i in (-1, 1)], [],
                   [(0, 2, 3, 1), (4, 5, 7, 6), (0, 1, 5, 4), (2, 6, 7, 3), (0, 4, 6, 2), (1, 3, 7, 5)])
    o = bpy.data.objects.new(name, me)
    o.location = at
    return o


def ball(name, r, flat):
    import bmesh
    me, bm = bpy.data.meshes.new(name), bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=r)
    bmesh.ops.transform(bm, matrix=Matrix.Diagonal((1, 1, 1 / flat, 1)), verts=bm.verts)
    bm.to_mesh(me)
    bm.free()
    return bpy.data.objects.new(name, me)


def material(name, kind, W):
    """What the box shows: grey or white vapour, and the flame's own light. W: the box's width, which its thickness goes with."""
    K = KIND[kind]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out, vol = nt.nodes.new("ShaderNodeOutputMaterial"), nt.nodes.new("ShaderNodeVolumePrincipled")
    nt.links.new(vol.outputs[0], out.inputs["Volume"])
    vol.inputs["Color"].default_value = (*K["colour"], 1)
    vol.inputs["Density"].default_value = K["look"] / W
    vol.inputs["Anisotropy"].default_value = 0.2
    # towards the box's end it thins out, instead of being cut there
    den, pos, sep, fade, dim = (nt.nodes.new(f"ShaderNode{x}") for x in ("Attribute", "TexCoord", "SeparateXYZ", "MapRange", "Math"))
    den.attribute_name = "density"
    vol.inputs["Density Attribute"].default_value = ""
    fade.interpolation_type = "SMOOTHSTEP"
    for q, v in (("From Min", 0.55), ("From Max", 0.98), ("To Min", K["look"] / W), ("To Max", 0.0)):
        fade.inputs[q].default_value = v
    dim.operation = "MULTIPLY"
    for a, b in ((pos.outputs["Generated"], sep.inputs[0]), (sep.outputs["Z"], fade.inputs[0]), (fade.outputs[0], dim.inputs[0]),
                 (den.outputs["Fac"], dim.inputs[1]), (dim.outputs[0], vol.inputs["Density"])):
        nt.links.new(a, b)
    if kind in ("fire", "coals"):
        at, ramp, mul = nt.nodes.new("ShaderNodeAttribute"), nt.nodes.new("ShaderNodeValToRGB"), nt.nodes.new("ShaderNodeMath")
        at.attribute_name = "flame"
        e = ramp.color_ramp.elements
        e[0].color, e[1].color = (0, 0, 0, 1), (1.0, 0.62, 0.22, 1)
        x = e.new(0.35)
        x.color = (0.9, 0.16, 0.02, 1)
        mul.operation = "MULTIPLY"
        mul.inputs[1].default_value = 30.0 / W
        nt.links.new(at.outputs["Fac"], ramp.inputs[0])
        nt.links.new(at.outputs["Fac"], mul.inputs[0])
        nt.links.new(ramp.outputs[0], vol.inputs["Emission Color"])
        thin, end = nt.nodes.new("ShaderNodeMapRange"), nt.nodes.new("ShaderNodeMath")
        thin.interpolation_type = "SMOOTHSTEP"
        for q, v in (("From Min", 0.4), ("From Max", 0.95), ("To Min", 1.0), ("To Max", 0.0)):
            thin.inputs[q].default_value = v
        end.operation = "MULTIPLY"
        nt.links.new(sep.outputs["Z"], thin.inputs[0])
        nt.links.new(mul.outputs[0], end.inputs[0])
        nt.links.new(thin.outputs[0], end.inputs[1])
        nt.links.new(end.outputs[0], vol.inputs["Emission Strength"])
    return m


def wall(k, dom, name):
    """Another object standing in this air, as one solid the smoke goes round (its convex hull)."""
    import bmesh
    b = k.bounds()
    size = dom.dimensions if dom.dimensions.length else Vector([max(v.co[i] for v in dom.data.vertices) * 2 for i in range(3)])
    if not b or any(b[1][i] < dom.location[i] - size[i] / 2 or b[0][i] > dom.location[i] + size[i] / 2 for i in range(3)):
        return None
    bm = bmesh.new()
    for o in k.obs.values():
        if o.type == "MESH" and not o.hide_render:
            n = len(o.data.vertices)
            for i in range(0, n, max(1, n // 400)):
                bm.verts.new(o.matrix_world @ o.data.vertices[i].co)
    if len(bm.verts) < 4:
        bm.free()
        return None
    r = bmesh.ops.convex_hull(bm, input=bm.verts)
    bmesh.ops.delete(bm, geom=[v for v in {*r["geom_interior"], *r["geom_unused"]} if isinstance(v, bmesh.types.BMVert)], context="VERTS")
    me = bpy.data.meshes.new(f"{name} wall {k.id}")
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(me.name, me)
    o.hide_render, o.display_type = True, "BOUNDS"
    m = o.modifiers.new("Fluid", "FLUID")
    m.fluid_type = "EFFECTOR"
    m.effector_settings.effector_type = "COLLISION"
    return o


def make(scene, k, p, start, coll, kamis=()):
    """One source: its box of air and what comes into it."""
    kind, W, K = p["kind"], p["W"], KIND[p["kind"]]
    name = f"{k.id} {p['name']}"
    node = k.obs.get(p["node"])
    if node is None:
        return None
    H = 1.5 * W
    scene.frame_set(start + next(i for i, v in enumerate(p["power"]) if v > 0.01))
    at = node.matrix_world @ Vector(p["pos"])
    way = Vector((0, 0, 1)) if p["up"] else (node.matrix_world.to_3x3() @ Vector(p["dir"])).normalized()
    cell = H / K["res"]
    r = max(p["r"], 1.6 * cell)
    src = ball(name + " source", r, p["flat"])
    dom = box(name + " air", (W, W, H), at + Vector((0, 0, H * 0.5 - p["foot"] * W)))
    walls = [w for q in kamis if q is not k for w in [wall(q, dom, name)] if w]
    for o in (src, dom, *walls):
        o[TAG] = k.id
        coll.objects.link(o)
    src.parent = node
    src.matrix_parent_inverse = Matrix.Identity(4)
    src.matrix_basis = node.matrix_world.inverted() @ Matrix.Translation(at)
    src.hide_render, src.display_type = True, "WIRE"
    dom.display_type = "BOUNDS"
    dom.data.materials.append(material(name, kind, W))
    last = start + len(p["power"]) - 1

    f = src.modifiers.new("Fluid", "FLUID")
    f.fluid_type = "FLOW"
    f = f.flow_settings
    f.flow_type = "FIRE" if kind in ("fire", "coals") else "SMOKE"
    f.flow_behavior, f.flow_source = "INFLOW", "MESH"
    f.surface_distance, f.volume_density = 0.0, 1.0
    f.use_absolute, f.subframes = True, 3 if kind == "fire" else 1
    f.temperature = K["heat"]
    f.use_initial_velocity = True
    f.velocity_normal = 0
    was = None
    for i, v in enumerate(p["power"]):
        nxt = p["power"][i + 1] if i + 1 < len(p["power"]) else None
        if v == was and v == nxt:
            continue
        on = v > 0.01
        f.use_inflow = on
        f.density = K["density"] * (0.3 + 0.7 * v) if on else 0
        f.fuel_amount = (0.4 + 0.6 * v) if on else 0
        for q in range(3):
            f.velocity_coord[q] = way[q] * K["vel"] * (0.4 + 0.6 * v)
        for q in ("use_inflow", "density", "fuel_amount", "velocity_coord"):
            f.keyframe_insert(q, frame=start + i)
        was = v

    d = dom.modifiers.new("Fluid", "FLUID")
    d.fluid_type = "DOMAIN"
    d = d.domain_settings
    d.domain_type = "GAS"
    d.resolution_max = K["res"]
    d.use_adaptive_domain = False
    for q in ("back", "front", "left", "right", "top", "bottom"):
        setattr(d, f"use_collision_border_{q}", False)
    d.time_scale = K["speed"]
    d.timesteps_min, d.timesteps_max = (4, 8) if kind == "fire" else (1, 4)
    d.alpha, d.beta, d.vorticity = K["alpha"], K["beta"], K["vort"]
    d.use_dissolve_smoke, d.use_dissolve_smoke_log = True, True
    d.dissolve_speed = max(1, round(K["out"] * 30))
    if kind in ("fire", "coals"):
        d.burning_rate, d.flame_smoke, d.flame_vorticity, d.flame_max_temp, d.flame_ignition = (4.0, 0.0, 0.0, 1.6, 1.0) if kind == "fire" else (1.2, 0.1, 0.4, 2.0, 1.2)
    d.cache_directory = os.path.join(pictures.folder(), "fluid_" + name.replace(" ", "_"))
    d.cache_frame_end = last                        # first: Blender keeps the start before it
    d.cache_frame_start = start + next(i for i, v in enumerate(p["power"]) if v > 0.01)
    d.cache_type = "REPLAY"
    return dom


def add(scene, kamis, plumes, start, coll):
    """The air of every source, over a recording baked from frame `start`. Returns how many."""
    remove()
    was, n = scene.frame_current, 0
    for p in plumes:
        k = kamis.get(p["id"])
        if k and make(scene, k, p, start, coll, list(kamis.values())):
            hide_shapes(k, p)
            n += 1
    scene.frame_set(was)
    return n


def hide_shapes(k, p):
    """The fixed shape the object shows by itself gives way to the simulated one."""
    for q in p["shapes"]:
        for path, o in k.obs.items():
            if path == q or path.startswith(q + "/"):
                o["kami_hidden"] = o["kami_air"] = True
                o.animation_data_clear()
                o.hide_render = o.hide_viewport = True
