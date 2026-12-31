# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (c) 2026 jesus luque.
"""kami for Blender: working digital twins and their flows, in the scene."""
import atexit
import os

import bpy
from bpy.props import BoolProperty, EnumProperty, FloatProperty, IntProperty, PointerProperty, StringProperty

from . import flow, live, ops, ui
from .engine import ENGINE, find_node
from .scene import OBJS


def packages_default():
    return next((p for p in (os.environ.get("KAMI_PACKAGES", ""), os.path.join(os.path.expanduser("~"), "kami", "package")) if p and os.path.isdir(p)), "")


class KamiPreferences(bpy.types.AddonPreferences):
    bl_idname = __package__
    packages: StringProperty(name="Packages", subtype="DIR_PATH", default=packages_default(), description="The folder with the kami packages: <id>/<id>.usda in each", update=lambda s, c: ENGINE.stop())
    node: StringProperty(name="Node.js", subtype="FILE_PATH", description="Leave it empty to use the one the add-on finds", update=lambda s, c: ENGINE.stop())
    flows: StringProperty(name="My flows", subtype="DIR_PATH", description="A folder with your .arch files, offered beside the examples")
    web: StringProperty(name="kami web", default="https://viewer.thekamiproject.org", description="The web viewer the buttons open")
    mcp_port: IntProperty(name="MCP port", default=8793, min=1024, max=65535)

    def draw(self, context):
        c = self.layout.column()
        for p in ("packages", "node", "flows", "web", "mcp_port"):
            c.prop(self, p)
        n = find_node(bpy.path.abspath(self.node))
        c.label(text=f"Node.js: {n}" if n else "Node.js was not found: install it from nodejs.org (20 or later)", icon="CHECKMARK" if n else "ERROR")


class KamiScene(bpy.types.PropertyGroup):
    active: StringProperty()
    live: BoolProperty(name="Live", default=True, description="Time passes for the kamis, at the pace of the clock",
                       update=lambda s, c: setattr(s, "follow", False) if s.live else None)
    speed: FloatProperty(name="Speed", default=1.0, min=0.1, max=4.0, description="How fast time passes")
    follow: BoolProperty(name="Animate", description="The kamis follow the keyframes of their controls on Blender's timeline")
    script: StringProperty(name="Script", description="Actions separated by ';': 0 press k_on; 0.5 type 12+3=")
    find: StringProperty(name="Find", options={"TEXTEDIT_UPDATE"})
    lang: EnumProperty(name="Language", items=[("en", "English", ""), ("es", "Español", "")], description="The language the objects speak")
    flow: PointerProperty(type=bpy.types.NodeTree, poll=lambda s, t: t.bl_idname == flow.TREE)


CLASSES = [KamiPreferences, *ops.CLASSES, *flow.CLASSES, KamiScene, *ui.CLASSES]
HANDLERS = [("frame_change_post", live.on_frame), ("undo_post", live.on_undo), ("redo_post", live.on_undo), ("load_pre", live.on_load), ("save_pre", live.on_save)]


def register():
    for c in CLASSES:
        bpy.utils.register_class(c)
    bpy.types.Scene.kami = PointerProperty(type=KamiScene)
    for n, f in HANDLERS:
        getattr(bpy.app.handlers, n).append(f)
    bpy.types.NODE_MT_add.append(flow.add_menu)
    bpy.types.NODE_HT_header.append(ui.header)
    atexit.register(ENGINE.stop)


def unregister():
    atexit.unregister(ENGINE.stop)
    if bpy.app.timers.is_registered(live.tick):
        bpy.app.timers.unregister(live.tick)
    ENGINE.stop()
    OBJS.clear()
    bpy.types.NODE_HT_header.remove(ui.header)
    bpy.types.NODE_MT_add.remove(flow.add_menu)
    for n, f in HANDLERS:
        getattr(bpy.app.handlers, n).remove(f)
    del bpy.types.Scene.kami
    for c in reversed(CLASSES):
        bpy.utils.unregister_class(c)
