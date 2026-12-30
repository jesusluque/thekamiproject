# SPDX-License-Identifier: GPL-3.0-or-later
"""The pictures on the kamis' screens: a computer's on a television, a cartridge's on its console.

Live, a picture is an image in the file that the engine paints again when it changes. Baked, it is a numbered sequence
of PNG files, which is what Blender can play without kami."""
import base64
import os
import shutil
import struct
import tempfile
import zlib

import bpy
import numpy as np
from mathutils import Vector

NODE, UV = "kami picture", "kami_screen"
GLOW = 2.2                 # a tube's emission, as in the web viewer


def principled(mat):
    nt = getattr(mat, "node_tree", None)
    return next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None) if nt else None


def pixels(p):
    a = np.frombuffer(base64.b64decode(p["px"]), dtype=np.uint8).reshape(p["h"], p["w"], 3)
    return a                                    # rows from the bottom


def image(name, p):
    """The image `name` with this picture in it."""
    im = bpy.data.images.get(name)
    if im and (im.size[0] != p["w"] or im.size[1] != p["h"]):
        bpy.data.images.remove(im)
        im = None
    if not im:
        im = bpy.data.images.new(name, p["w"], p["h"], alpha=False)
        im["kami_picture"] = True
    a = np.ones((p["h"], p["w"], 4), dtype=np.float32)
    a[..., :3] = pixels(p).astype(np.float32) / 255
    im.pixels.foreach_set(a.ravel())
    im.update()
    return im


def png(path, p):
    a = pixels(p)[::-1]
    raw = np.zeros((p["h"], p["w"] * 3 + 1), dtype=np.uint8)
    raw[:, 1:] = a.reshape(p["h"], -1)

    def chunk(k, d):
        return struct.pack(">I", len(d)) + k + d + struct.pack(">I", zlib.crc32(k + d))
    with open(path, "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", p["w"], p["h"], 8, 2, 0, 0, 0))
                + chunk(b"IDAT", zlib.compress(raw.tobytes(), 6)) + chunk(b"IEND", b""))


def flat_uv(ob, turn):
    """A UV map across a screen's face, left to right as seen from the front, up along Z. turn: the part's 3 x 3 in its object."""
    me = ob.data
    if UV in me.uv_layers or not len(me.vertices):
        return
    co = np.empty(len(me.vertices) * 3, dtype=np.float32)
    me.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3)
    size = co.max(0) - co.min(0)
    thin = int(np.argmin(size))
    n = Vector([float(i == thin) for i in range(3)])
    if sum(f.normal[thin] * f.area for f in me.polygons) < 0:
        n.negate()
    up = Vector((0, 1, 0)) if thin == 2 else Vector((0, 0, 1))
    right = up.cross(n).normalized()
    if (turn @ np.array(right))[0] < 0:
        right.negate()
    q = np.c_[co @ np.array(right), co @ np.array(up)]
    lo, hi = q.min(0), q.max(0)
    q = (q - lo) / np.where(hi > lo, hi - lo, 1)
    at = np.empty(len(me.loops), dtype=np.int32)
    me.loops.foreach_get("vertex_index", at)
    active = me.uv_layers.active
    layer = me.uv_layers.new(name=UV, do_init=False)
    if layer is None:
        return
    layer.data.foreach_set("uv", q[at].astype(np.float32).ravel())
    if active:
        me.uv_layers.active = me.uv_layers[active.name]


def shown(mat):
    nt = getattr(mat, "node_tree", None)
    return nt.nodes.get(NODE) if nt else None


def put(mat, im, name):
    """The image on this input of the material ("Emission Color", "Base Color"); what it had is remembered."""
    nt, b = mat.node_tree, principled(mat)
    t = shown(mat)
    if not t and b:
        t = nt.nodes.new("ShaderNodeTexImage")
        t.name = t.label = NODE
        t.extension = "EXTEND"
        t.location = b.location.x - 320, b.location.y - 520
        u = nt.nodes.new("ShaderNodeUVMap")
        u.name, u.uv_map = NODE + " uv", UV
        u.location = t.location.x - 200, t.location.y
        nt.links.new(u.outputs[0], t.inputs[0])
        s = b.inputs[name]
        if s.is_linked:
            t["was"] = [s.links[0].from_node.name, s.links[0].from_socket.identifier]
        t["input"], t["value"], t["strength"] = name, list(s.default_value), b.inputs["Emission Strength"].default_value
        nt.links.new(t.outputs[0], s)
        if name == "Emission Color":
            b.inputs["Emission Strength"].default_value = GLOW
    if t:
        t.image = im
    return t


def take(mat):
    """The material as it was before put()."""
    t = shown(mat)
    if not t:
        return
    nt, b = mat.node_tree, principled(mat)
    was, name = t.get("was"), t["input"]
    b.inputs[name].default_value = t["value"]
    b.inputs["Emission Strength"].default_value = t["strength"]
    nt.nodes.remove(nt.nodes[NODE + " uv"])
    nt.nodes.remove(t)
    if was and was[0] in nt.nodes:
        o = next((o for o in nt.nodes[was[0]].outputs if o.identifier == was[1]), None)
        if o:
            nt.links.new(o, b.inputs[name])


class Reel:
    """A picture's frames as files, while a recording is baked."""

    def __init__(self, folder, name):
        self.dir, self.last, self.n = os.path.join(folder, name), None, 0
        shutil.rmtree(self.dir, ignore_errors=True)
        os.makedirs(self.dir)

    def path(self, i):
        return os.path.join(self.dir, f"{i:05d}.png")

    def add(self, p):
        """The next frame; p None: as the one before."""
        self.n += 1
        if p is None and self.last:
            shutil.copyfile(self.last, self.path(self.n))
        else:
            png(self.path(self.n), p or {"w": 2, "h": 2, "px": base64.b64encode(bytes(12))})
        self.last = self.path(self.n)

    def play(self, mats, start):
        name = "kami film " + os.path.basename(self.dir)
        im = bpy.data.images.get(name)
        if im:
            bpy.data.images.remove(im)
        im = bpy.data.images.load(self.path(1))
        im.name, im.source = name, "SEQUENCE"
        if bpy.data.filepath:
            im.filepath = bpy.path.relpath(im.filepath)
        for m in mats:
            t = shown(m)
            if t:
                t.image = im
                t.image_user.frame_duration, t.image_user.frame_start, t.image_user.frame_offset = self.n, start, 0
                t.image_user.use_auto_refresh = True


def folder():
    """Where the films go: beside the .blend, or a temporary folder while it has not been saved."""
    f = bpy.data.filepath
    if f:
        return os.path.join(os.path.dirname(f), "kami_pictures", os.path.splitext(os.path.basename(f))[0])
    return os.path.join(tempfile.gettempdir(), f"kami_pictures_{os.getpid()}")


def keep():
    """The live pictures go inside the file that is about to be saved."""
    for im in bpy.data.images:
        if im.get("kami_picture") and im.is_dirty:
            im.pack()
