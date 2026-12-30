# SPDX-License-Identifier: GPL-3.0-or-later
"""The Kami tab of the 3D view and of the Kami Flow editor."""
import bpy

from .engine import ENGINE
from .flow import TREE
from .live import ST
from .ops import part_control, wrap
from .scene import OBJS


class Panel:
    bl_space_type, bl_region_type, bl_category = "VIEW_3D", "UI", "Kami"

    @classmethod
    def poll(cls, context):
        return ENGINE.alive


class Closed(Panel):
    bl_options = {"DEFAULT_CLOSED"}


def active(context):
    k = OBJS.get(context.scene.kami.active)
    return k if k and k.ok else None


def paragraph(layout, s, context, icon="NONE", most=8):
    c = layout.column(align=True)
    c.scale_y = 0.8
    n = max(24, int(context.region.width / context.preferences.system.ui_scale / 6.6))
    for i, x in enumerate(wrap(s, n)[:most]):
        c.label(text=x, icon=icon if i == 0 else "NONE")


class KAMI_PT_main(Panel, bpy.types.Panel):
    bl_label = "kami"

    @classmethod
    def poll(cls, context):
        return True

    def draw(self, context):
        c, s = self.layout.column(), context.scene.kami
        if ST.error:
            b = c.box()
            b.alert = True
            paragraph(b, ST.error, context, "ERROR")
        if not ENGINE.alive:
            c.scale_y = 1.3
            c.operator("kami.connect", icon="PLAY")
            r = c.row(align=True)
            r.operator("kami.web", text="kami web", icon="URL").page = ""
            r.operator("kami.web", text="Flow web", icon="URL").page = "flow"
            return
        r = c.row(align=True)
        r.scale_y = 1.2
        r.operator("kami.open", icon="ADD")
        r.operator("kami_flow.editor", text="Kami Flow", icon="NODETREE")
        for i, k in OBJS.items():
            if not k.ok:
                continue
            r = c.row(align=True)
            r.operator("kami.select", text=k.d["title"], depress=i == s.active).id = i
            r.operator("kami.remove", text="", icon="X").id = i
        if OBJS:
            r = c.row(align=True)
            r.operator("kami.frame", icon="VIEWZOOM")
            r.operator("kami.studio", icon="LIGHT_AREA")
            r.operator("kami.clear", icon="TRASH")
            for x in [k for k in OBJS.values() if k.ok]:
                line = x.info.get("readout", {}).get(s.lang) or x.info.get("readout", {}).get("en") or []
                if line:
                    b = c.box()
                    b.label(text=x.d["title"])
                    paragraph(b, " ".join(line), context)


class KAMI_PT_time(Panel, bpy.types.Panel):
    bl_label = "Time"

    def draw(self, context):
        c, s = self.layout.column(), context.scene.kami
        r = c.row(align=True)
        r.prop(s, "live", toggle=True, icon="PAUSE" if s.live else "PLAY", text="Live" if s.live else "Paused")
        r.prop(s, "speed", text="")
        r = c.row(align=True)
        r.label(text=f"t = {ST.t:.2f} s")
        for x in (0.1, 1, 10):
            r.operator("kami.step", text=f"+{x:g} s").seconds = x
        c.operator("kami.reset", icon="FILE_REFRESH")


class KAMI_PT_animate(Panel, bpy.types.Panel):
    bl_label = "Animation"

    def draw(self, context):
        c, s = self.layout.column(), context.scene.kami
        r = c.row()
        r.scale_y = 1.3
        r.operator("kami.animate", text="Animating on the timeline" if s.follow else "Animate", depress=s.follow, icon="KEYFRAME_HLT")
        if s.follow:
            paragraph(c, "Buttons and switches write keyframes at the current frame. Sliders: move them and press the diamond.", context)
        c.operator("kami.to_keys", icon="ACTION")
        r = c.row(align=True)
        r.operator("kami.bake", icon="RENDER_ANIMATION")
        r.operator("kami.unbake", text="", icon="X")


class KAMI_PT_controls(Panel, bpy.types.Panel):
    bl_label = "Controls"

    def draw(self, context):
        c, k = self.layout.column(), active(context)
        if not k:
            c.label(text="Open a kami")
            return
        driven = set(k.info.get("driven", ()))
        keys = [x for x in k.d["controls"] if x["kind"] == "button"]
        if keys:
            g = c.grid_flow(row_major=True, columns=4 if len(keys) > 8 else 3 if len(keys) > 2 else 2, even_columns=True, align=True)
            for x in keys:
                o = g.operator("kami.press", text=x["label"] or x["id"])
                o.object, o.control = k.id, x["id"]
        for x in k.d["controls"]:
            if x["kind"] == "button":
                continue
            n, lo, hi = f"ctl_{x['id']}", *sorted(x["range"])
            r = c.row(align=True)
            r.enabled = x["id"] not in driven
            if x["kind"] == "toggle":
                on = k.root.get(n, lo) > (lo + hi) / 2
                o = r.operator("kami.press", text=x["label"] or x["id"], depress=on, icon="CHECKBOX_HLT" if on else "CHECKBOX_DEHLT")
                o.object, o.control, o.toggle = k.id, x["id"], True
            else:
                r.prop(k.root, f'["{n}"]', text=x["label"] or x["id"], slider=True)
            if x["id"] in driven:
                r.label(text="", icon="LINKED")
            else:
                o = r.operator("kami.key", text="", icon="KEYTYPE_KEYFRAME_VEC", emboss=False)
                o.object, o.control = k.id, x["id"]


class KAMI_PT_part(Panel, bpy.types.Panel):
    bl_label = "Selected part"

    @classmethod
    def poll(cls, context):
        return ENGINE.alive and context.object is not None and context.object.get("kami") in OBJS

    def draw(self, context):
        k, body, ctl = part_control(context)
        c = self.layout.column()
        c.label(text=f"{k.d['title']}: {body or context.object.name}")
        paragraph(c, context.object["kami_path"], context)
        if ctl:
            c.operator("kami.part", text=f"{'Press' if ctl['kind'] == 'button' else 'Move'} {ctl['label'] or ctl['id']}", icon="RESTRICT_SELECT_OFF")
        if body:
            free = bool(k.obs.get(f"{k.d['root']}/Bodies/{body}", {}).get("kami_free"))
            c.operator("kami.free", text="Give it back to the kami" if free else "Move it by hand", depress=free, icon="HAND")


class KAMI_PT_ports(Panel, bpy.types.Panel):
    bl_label = "Connections"

    def draw(self, context):
        c, k = self.layout.column(), active(context)
        for l in ST.links:
            b = c.box().column(align=True)
            r = b.row()
            on = l["receiver"].get("receiving")
            r.label(text=l["from"], icon="LINKED" if on else "UNLINKED")
            r.operator("kami.unplug", text="", icon="X").b = l["to"]
            b.label(text=f"→ {l['to']}")
            if not on and l["receiver"].get("why"):
                paragraph(b, l["receiver"]["why"], context, most=3)
        fits = [m for m in ST.matches if not k or k.id in (m["from"].split(".")[0], m["to"].split(".")[0])]
        if fits:
            c.label(text="These fit:")
        for m in fits[:14]:
            r = c.row(align=True)
            o = r.operator("kami.plug", text=f"{m['from'].split('.')[1]} → {m['to']}", icon="ADD")
            o.a, o.b = m["from"], m["to"]
        if k and not ST.links and not fits:
            for p in k.d["ports"]:
                c.label(text=f"{p['name']}  ({p['kind']})", icon="IMPORT" if p["direction"] == "in" else "EXPORT")


class KAMI_PT_script(Panel, bpy.types.Panel):
    bl_label = "Script, examples and tools"

    def draw(self, context):
        c, s, k = self.layout.column(), context.scene.kami, active(context)
        c.enabled = bool(k)
        r = c.row(align=True)
        r.prop(s, "script", text="")
        r.operator("kami.script", text="", icon="PLAY")
        r = c.row(align=True)
        r.operator("kami.example", icon="PRESET")
        r.operator("kami.tool", icon="TOOL_SETTINGS")
        c.operator("kami.describe", icon="HELP")


class KAMI_PT_finish(Closed, bpy.types.Panel):
    bl_label = "Finish"

    @classmethod
    def poll(cls, context):
        return ENGINE.alive and bool(active(context)) and bool(active(context).d.get("variants"))

    def draw(self, context):
        k = active(context)
        c = self.layout.column(align=True)
        for v in k.d["variants"]["list"]:
            c.operator("kami.variant", text=v["name"], depress=v["slug"] == k.variant).name = v["slug"]


class KAMI_PT_states(Closed, bpy.types.Panel):
    bl_label = "States"

    def draw(self, context):
        c, k, s = self.layout.column(), active(context), context.scene.kami
        if not k:
            return
        c.prop(s, "find", text="", icon="VIEWZOOM")
        g, n = c.column(align=True), 0
        g.scale_y = 0.8
        for x in k.d["states"]:
            if s.find.lower() not in f"{x['id']} {x['desc']}".lower() or n > 60:
                continue
            n += 1
            v = k.info.get("states", {}).get(x["id"])
            r = g.split(factor=0.6)
            r.label(text=x["id"])
            r.label(text=(f"{v:.5g}" if isinstance(v, (int, float)) else str(v)) + f" {x['unit']}")


class KAMI_PT_log(Closed, bpy.types.Panel):
    bl_label = "Log"

    def draw(self, context):
        c = self.layout.column(align=True)
        c.scale_y = 0.8
        for x in reversed(ST.log[-25:]):
            c.label(text=f"{x['t']:7.2f}  {x['id']}  {x['text']}")


class KAMI_PT_agents(Closed, bpy.types.Panel):
    bl_label = "Web and agents"

    def draw(self, context):
        c = self.layout.column()
        r = c.row(align=True)
        r.operator("kami.web", text="Open in kami web", icon="URL").page = ""
        r.operator("kami.web", text="Flow web", icon="URL").page = "flow"
        c.operator("kami.mcp", text=f"Agents on: {ST.mcp}" if ST.mcp else "Let agents in (MCP)", depress=bool(ST.mcp), icon="LINKED" if ST.mcp else "UNLINKED")
        c.prop(context.scene.kami, "lang")
        c.operator("kami.stop_engine", icon="QUIT")


def flow_buttons(c, context):
    t = context.scene.kami.flow
    s = context.space_data
    if s and s.type == "NODE_EDITOR":
        t = s.edit_tree or t
    r = c.row(align=True)
    r.operator("kami_flow.open", text="Examples", icon="PRESET")
    r.operator("kami_flow.load", text="Open", icon="FILE_FOLDER")
    r.operator("kami_flow.new", text="New", icon="FILE_NEW")
    if not t:
        return
    r = c.row(align=True)
    r.operator("kami_flow.check", icon="CHECKMARK")
    r.operator("kami_flow.save", text="Save", icon="FILE_TICK")
    r = c.row(align=True)
    r.scale_y = 1.3
    if ST.flow and not ST.flow["done"] and context.scene.kami.live:
        r.operator("kami_flow.stop", icon="PAUSE")
    else:
        r.operator("kami_flow.run", icon="PLAY").bake = False
    r.operator("kami_flow.run", text="Bake", icon="RENDER_ANIMATION").bake = True
    o = r.operator("kami_flow.run", text="", icon="MOD_FLUIDSIM")
    o.bake = o.air = True
    c.operator("kami_flow.to_keys", icon="ACTION")
    if ST.flow:
        c.progress(factor=min(1.0, ST.t / max(ST.flow["end"], 0.01)), text=f"{ST.t:.1f} / {ST.flow['end']:g} s")
        if ST.flow["act"]:
            c.label(text=ST.flow["act"], icon="RIGHTARROW")
    c.label(text=t.name)
    if t.about:
        paragraph(c, t.about, context, most=12)


class KAMI_PT_flow(Panel, bpy.types.Panel):
    bl_label = "Kami Flow"

    def draw(self, context):
        flow_buttons(self.layout.column(), context)


class KAMI_PT_flow_editor(bpy.types.Panel):
    bl_label, bl_space_type, bl_region_type, bl_category = "Kami Flow", "NODE_EDITOR", "UI", "Kami"

    @classmethod
    def poll(cls, context):
        return context.space_data.tree_type == TREE

    def draw(self, context):
        c = self.layout.column()
        if ST.error:
            c.alert = True
            paragraph(c, ST.error, context, "ERROR")
            c.alert = False
        flow_buttons(c, context)


def header(self, context):
    if context.space_data.tree_type == TREE:
        r = self.layout.row(align=True)
        r.operator("kami_flow.open", text="Examples")
        r.operator("kami_flow.run", icon="PLAY").bake = False


CLASSES = [KAMI_PT_main, KAMI_PT_controls, KAMI_PT_time, KAMI_PT_animate, KAMI_PT_part, KAMI_PT_ports, KAMI_PT_script, KAMI_PT_flow, KAMI_PT_finish, KAMI_PT_states,
           KAMI_PT_log, KAMI_PT_agents, KAMI_PT_flow_editor]
