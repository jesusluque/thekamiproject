# SPDX-License-Identifier: GPL-3.0-or-later
"""Everything the Kami tab's buttons do."""
import json
import math
import urllib.parse

import bpy
from bpy.props import BoolProperty, EnumProperty, FloatProperty, IntProperty, StringProperty
from mathutils import Euler, Vector

from . import live
from .engine import ENGINE, KamiError
from .live import ST, ask, bring, prefs
from .scene import OBJS


class Op:
    """An operator whose errors are told, not thrown."""
    bl_options = {"REGISTER"}

    def execute(self, context):
        context.window_manager.progress_begin(0, 1) if context.window_manager else None
        try:
            r = self.run(context)
            return r if isinstance(r, set) else {"FINISHED"}
        except (KamiError, RuntimeError, OSError, ValueError) as e:
            self.report({"ERROR"}, str(e))
            return {"CANCELLED"}
        finally:
            context.window_manager.progress_end()
            live.redraw()


def current(context):
    k = OBJS.get(context.scene.kami.active)
    if not k:
        raise KamiError("Open a kami first")
    return k


def text(name, body, show=True):
    t = bpy.data.texts.get(name) or bpy.data.texts.new(name)
    t.clear()
    t.write(body)
    if show:
        for a in bpy.context.screen.areas:
            if a.type == "TEXT_EDITOR":
                a.spaces.active.text = t
    return t


class KAMI_OT_connect(Op, bpy.types.Operator):
    bl_idname, bl_label, bl_description = "kami.connect", "Start kami", "Start kami's engine and read the catalogue"

    def run(self, context):
        live.connect()


class KAMI_OT_disconnect(Op, bpy.types.Operator):
    bl_idname, bl_label, bl_description = "kami.stop_engine", "Stop kami", "Stop the engine. The objects stay in the scene as they are; Start kami brings them back to life"

    def run(self, context):
        ENGINE.stop()
        ST.error, ST.mcp = "", ""


def catalog_items(self, context):
    KAMI_OT_open.items = [(c["id"], c["title"], c["id"]) for c in ST.catalog] or [("", "(no packages)", "")]
    return KAMI_OT_open.items


class KAMI_OT_open(Op, bpy.types.Operator):
    bl_idname, bl_label, bl_description = "kami.open", "Open a kami", "Choose a kami and bring it into the scene"
    bl_property = "pick"
    pick: EnumProperty(name="Kami", items=catalog_items)
    id: StringProperty(options={"SKIP_SAVE"})

    def invoke(self, context, event):
        if self.id:
            return self.execute(context)
        try:
            live.connect()
        except KamiError as e:
            self.report({"ERROR"}, str(e))
            return {"CANCELLED"}
        context.window_manager.invoke_search_popup(self)
        return {"RUNNING_MODAL"}

    def run(self, context):
        k = bring(self.id or self.pick)
        frame_view(context, first=len(OBJS) == 1)
        self.report({"INFO"}, f"{k.d['title']} is in the scene")


def frame_view(context, first=False):
    """The 3D views on every kami; near things are not cut."""
    if bpy.app.background:
        return
    b = [k.bounds() for k in OBJS.values() if k.ok]
    b = [x for x in b if x]
    if not b:
        return
    lo, hi = Vector([min(x[0][i] for x in b) for i in range(3)]), Vector([max(x[1][i] for x in b) for i in range(3)])
    for w in context.window_manager.windows:
        for a in w.screen.areas:
            if a.type == "VIEW_3D":
                s = a.spaces.active
                s.clip_start = min(s.clip_start, 0.002)
                s.region_3d.view_location = (lo + hi) / 2
                if first:                         # from the front, a little to the right and above
                    s.region_3d.view_perspective = "PERSP"
                    s.region_3d.view_rotation = Euler((math.radians(72), 0, math.radians(24))).to_quaternion()
                s.region_3d.view_distance = max((hi - lo).length * 1.4, 0.05)


class KAMI_OT_frame(Op, bpy.types.Operator):
    bl_idname, bl_label, bl_description = "kami.frame", "Frame", "Point the 3D view at every kami"

    def run(self, context):
        frame_view(context)


class KAMI_OT_select(Op, bpy.types.Operator):
    bl_idname, bl_label, bl_description = "kami.select", "Select", "Work with this kami"
    id: StringProperty()

    def run(self, context):
        context.scene.kami.active = self.id


class KAMI_OT_remove(Op, bpy.types.Operator):
    bl_idname, bl_label, bl_description = "kami.remove", "Take out", "Take this kami out of the scene, with its links"
    id: StringProperty()

    def run(self, context):
        ask("close", id=self.id)
        live.drop(self.id)
        live.refresh()


class KAMI_OT_clear(Op, bpy.types.Operator):
    bl_idname, bl_label, bl_description = "kami.clear", "Clear", "Take every kami out of the scene"

    def invoke(self, context, event):
        return context.window_manager.invoke_confirm(self, event)

    def run(self, context):
        ask("clear")
        for i in list(OBJS):
            live.drop(i)
        live.refresh()


class KAMI_OT_reset(Op, bpy.types.Operator):
    bl_idname, bl_label, bl_description = "kami.reset", "Reset", "Every kami back to its start, at t = 0"

    def run(self, context):
        ask("reset")
        live.refresh(full=True)


class KAMI_OT_press(Op, bpy.types.Operator):
    bl_idname, bl_label, bl_description = "kami.press", "Press", "Press this button"
    object: StringProperty()
    control: StringProperty()
    toggle: BoolProperty()

    @classmethod
    def description(cls, context, p):
        k = OBJS.get(p.object)
        c = next((c for c in k.d["controls"] if c["id"] == p.control), None) if k else None
        return (c and (c.get("desc") or c["label"])) or "Press"

    def run(self, context):
        k = OBJS[self.object]
        c = next(c for c in k.d["controls"] if c["id"] == self.control)
        if context.scene.kami.follow:             # animating: the action is written on the timeline, where it is
            f = context.scene.frame_current
            if self.toggle:
                lo, hi = sorted(c["range"])
                live.key(k.root, self.control, f, lo if k.root[f"ctl_{self.control}"] > (lo + hi) / 2 else hi, True)
            else:
                live.key_press(k, c, f)
            live.seek(context.scene)
            return
        if self.toggle:
            lo, hi = sorted(c["range"])
            v = lo if k.root[f"ctl_{self.control}"] > (lo + hi) / 2 else hi
            ask("operate", id=self.object, control=self.control, value=v)
            k.root[f"ctl_{self.control}"] = k.known[self.control] = float(v)
        else:
            ask("operate", id=self.object, control=self.control, verb="press")
        if not context.scene.kami.live:
            live.apply(ENGINE.call("step", frames=9, info=True))


class KAMI_OT_step(Op, bpy.types.Operator):
    bl_idname, bl_label, bl_description = "kami.step", "Advance", "Let this much time pass"
    seconds: FloatProperty(name="Seconds", default=1.0, min=0.0, max=600.0)

    def run(self, context):
        live.connect()
        live.settle()
        live.push_controls()
        live.apply(ENGINE.call("step", frames=round(self.seconds * 30)))
        live.refresh()


class KAMI_OT_script(Op, bpy.types.Operator):
    bl_idname, bl_label = "kami.script", "Run script"
    bl_description = "Run the script on the active kami: '<s> press|hold|set|toggle|type|wait <control> [value] [over <s>]', separated by ';'"
    script: StringProperty(options={"SKIP_SAVE"})

    def run(self, context):
        k = current(context)
        s = self.script or context.scene.kami.script
        context.scene.kami.follow = False
        ask("schedule", id=k.id, script=s)
        if not context.scene.kami.live:
            r = ENGINE.call("tool", id=k.id, name="run_script", arguments={"script": s, "settle": 1})
            self.report({"INFO"}, f"{r['seconds']:.1f} s")
        live.refresh()


class KAMI_OT_variant(Op, bpy.types.Operator):
    bl_idname, bl_label, bl_description = "kami.variant", "Finish", "Show this factory finish"
    name: StringProperty()

    def run(self, context):
        ask("tool", id=current(context).id, name="set_variant", arguments={"name": self.name})
        live.refresh()


class KAMI_OT_plug(Op, bpy.types.Operator):
    bl_idname, bl_label, bl_description = "kami.plug", "Connect", "Plug this output into this input"
    a: StringProperty()
    b: StringProperty()

    def run(self, context):
        ask("connect", **{"from": self.a, "to": self.b})
        live.refresh()


class KAMI_OT_unplug(Op, bpy.types.Operator):
    bl_idname, bl_label, bl_description = "kami.unplug", "Unplug", "Take this link out"
    b: StringProperty()

    def run(self, context):
        ask("disconnect", to=self.b)
        live.refresh()


def tool_items(self, context):
    k = OBJS.get(context.scene.kami.active)
    KAMI_OT_tool.items = [(t["name"], t["name"], t["description"][:200]) for t in (k.d["tools"] if k else [])] or [("", "-", "")]
    return KAMI_OT_tool.items


def tool_changed(self, context):
    k = OBJS.get(context.scene.kami.active)
    t = next((t for t in (k.d["tools"] if k else []) if t["name"] == self.tool), None)
    props = (t or {}).get("input", {}).get("properties", {})
    need = (t or {}).get("input", {}).get("required", [])
    blank = {"number": 0, "integer": 0, "boolean": True, "string": "", "array": [], "object": {}}
    self.args = json.dumps({n: props[n].get("default", blank.get(props[n].get("type"), "")) for n in need if n in props}, ensure_ascii=False)


class KAMI_OT_tool(Op, bpy.types.Operator):
    bl_idname, bl_label = "kami.tool", "Call a tool"
    bl_description = "Call one of the object's own MCP tools, with its arguments, and write the answer in a text"
    tool: EnumProperty(name="Tool", items=tool_items, update=tool_changed)
    args: StringProperty(name="Arguments (JSON)", default="{}")

    def invoke(self, context, event):
        if context.scene.kami.active not in OBJS:
            self.report({"ERROR"}, "Open a kami first")
            return {"CANCELLED"}
        tool_changed(self, context)
        return context.window_manager.invoke_props_dialog(self, width=460)

    def draw(self, context):
        c = self.layout.column()
        c.prop(self, "tool")
        t = next((t for t in OBJS[context.scene.kami.active].d["tools"] if t["name"] == self.tool), None)
        if t:
            for line in wrap(t["description"], 70)[:5]:
                c.label(text=line)
            for n, p in t["input"].get("properties", {}).items():
                c.label(text=f"{n}: {p.get('type', '')}  {str(p.get('description', ''))[:60]}", icon="DOT")
        c.prop(self, "args")

    def run(self, context):
        k = current(context)
        r = ask("tool", id=k.id, name=self.tool, arguments=json.loads(self.args or "{}"))
        text("kami answer", f"{k.id}.{self.tool}({self.args})\n\n{json.dumps(r, indent=1, ensure_ascii=False)}")
        live.refresh()
        self.report({"INFO"}, "The answer is in the text 'kami answer'")


def example_items(self, context):
    k = OBJS.get(context.scene.kami.active)
    KAMI_OT_example.items = [(str(i), (e["title"] or e["script"].replace("\n", "; "))[:80], e["script"][:300]) for i, e in enumerate(k.d["examples"] if k else [])] or [("", "-", "")]
    return KAMI_OT_example.items


class KAMI_OT_example(Op, bpy.types.Operator):
    bl_idname, bl_label, bl_description = "kami.example", "Examples", "Run one of the object's own examples, from its start"
    bl_property = "pick"
    pick: EnumProperty(name="Example", items=example_items)

    def invoke(self, context, event):
        context.window_manager.invoke_search_popup(self)
        return {"RUNNING_MODAL"}

    def run(self, context):
        k = current(context)
        context.scene.kami.follow = False
        e = k.d["examples"][int(self.pick)]
        ask("reset")
        context.scene.kami.script = e["script"].replace("\n", "; ")
        ENGINE.call("schedule", id=k.id, script=e["script"])
        context.scene.kami.live = True
        live.refresh(full=True)


class KAMI_OT_describe(Op, bpy.types.Operator):
    bl_idname, bl_label, bl_description = "kami.describe", "Read about it", "What the object is, how it works, its states, ports and limits, as a text"

    def run(self, context):
        k = current(context)
        d = k.d["doc"]
        s = d.get("summary") or ""
        out = [k.d["title"], "=" * len(k.d["title"]), ""]
        out += [x for x in (s.values() if isinstance(s, dict) else [s]) if x]
        for key in ("howto", "states", "laws", "limits"):
            if d.get(key):
                out += ["", key.upper(), "", str(d[key])]
        out += ["", "PORTS", ""] + [f"{p['direction']:>3}  {p['name']}  ({p['kind']}, {p['interface']})  {p['desc']}" for p in k.d["ports"]]
        out += ["", "CONTROLS", ""] + [f"{c['id']}  [{c['range'][0]} .. {c['range'][1]}]  {c['label']}  {c.get('desc') or ''}" for c in k.d["controls"]]
        text(f"kami {k.id}", "\n".join(out))
        self.report({"INFO"}, f"See the text 'kami {k.id}' in a Text Editor")


def part_control(context):
    """(kami, body, control) of the part selected in the 3D view."""
    o = context.object
    k = OBJS.get(o.get("kami", "")) if o else None
    if not k:
        return None, "", None
    m = o["kami_path"].split("/Bodies/")
    b = m[1].split("/")[0] if len(m) > 1 else ""
    return k, b, next((c for c in k.d["controls"] if c.get("body") == b), None)


class KAMI_OT_part(Op, bpy.types.Operator):
    bl_idname, bl_label, bl_description = "kami.part", "Work this part", "Press the button, or flip the switch, that is selected in the 3D view"

    def run(self, context):
        k, _, c = part_control(context)
        if not c:
            raise KamiError("Select a part with a control (a key, a switch, a knob)")
        context.scene.kami.active = k.id
        if c["kind"] == "button":
            bpy.ops.kami.press(object=k.id, control=c["id"])
        else:
            bpy.ops.kami.press(object=k.id, control=c["id"], toggle=True)


class KAMI_OT_bake(Op, bpy.types.Operator):
    bl_idname, bl_label = "kami.bake", "Bake to keyframes"
    bl_description = "Everything that happened since t = 0 as keyframes, to render it, edit it or send the file without kami"
    start: IntProperty(name="First frame", default=1)
    states: BoolProperty(name="The states too", description="Every state as an animated property of the object, to plot it in the Graph Editor", default=False)
    air: BoolProperty(name="Fire, smoke and steam", description="Blender's fluid simulation where the objects burned, smoked or steamed: it is computed as the timeline plays, from its start", default=False)

    def invoke(self, context, event):
        return context.window_manager.invoke_props_dialog(self)

    def run(self, context):
        live.connect()
        s = context.scene.kami
        if s.follow:                              # the animation, to its last frame
            live.seek(context.scene, frame=context.scene.frame_end)
        s.live = s.follow = False
        n = live.bake(context, self.start, self.states, context.window_manager.progress_update)
        more = ""
        if self.air:
            a = live.air(context.scene, self.start)
            more = f", {a} with fire, smoke or steam: play from the start to compute them" if a else ", nothing burned, smoked or steamed"
        self.report({"INFO"}, f"{n} frames baked ({n / 30:.1f} s)" + more + live.film_note())


class KAMI_OT_unbake(Op, bpy.types.Operator):
    bl_idname, bl_label, bl_description = "kami.unbake", "Unbake", "Take the baked keyframes of the parts away. The controls keep theirs"

    def run(self, context):
        live.connect()
        for k in OBJS.values():
            live.clear(k)
        live.smoke.remove()
        live.refresh(full=True)


class KAMI_OT_animate(Op, bpy.types.Operator):
    bl_idname, bl_label = "kami.animate", "Animate"
    bl_description = "Keyframe the controls on Blender's timeline: the kamis' own logic and physics do the rest, at every frame"

    def run(self, context):
        s = context.scene.kami
        live.connect()
        if s.follow:
            s.follow = False
            ST.sig = None
            return
        if not OBJS:
            raise KamiError("Open a kami first")
        for k in OBJS.values():
            live.clear(k)
        context.scene.render.fps, context.scene.render.fps_base = 30, 1.0
        s.live, s.follow = False, True
        live.seek(context.scene, force=True)


class KAMI_OT_to_keys(Op, bpy.types.Operator):
    bl_idname, bl_label = "kami.to_keys", "Actions to keyframes"
    bl_description = "Everything done since t = 0 (by hand, by a script or by a flow) as keyframes of the controls, to retime and edit on the timeline"

    def run(self, context):
        live.connect()
        live.settle()
        s = context.scene.kami
        s.live = False
        n = live.to_keys(context.scene)
        ENGINE.call("flow_stop")
        s.follow = False
        bpy.ops.kami.animate()
        self.report({"INFO"}, f"{n} keyframes")


class KAMI_OT_key(Op, bpy.types.Operator):
    bl_idname, bl_label, bl_description = "kami.key", "Keyframe", "A keyframe of this control here, at its value now"
    object: StringProperty()
    control: StringProperty()

    def run(self, context):
        k = OBJS[self.object]
        c = next(c for c in k.d["controls"] if c["id"] == self.control)
        live.key(k.root, self.control, context.scene.frame_current, k.root[f"ctl_{self.control}"], c["kind"] in {"button", "toggle"})


class KAMI_OT_free(Op, bpy.types.Operator):
    bl_idname, bl_label = "kami.free", "Move it by hand"
    bl_description = "Let go of this part: you place and keyframe it like any other object. Again to give it back to the kami"

    def run(self, context):
        k, body, _ = part_control(context)
        o = k and k.obs.get(f"{k.d['root']}/Bodies/{body}")
        if not o:
            raise KamiError("Select a moving part of a kami")
        if o.get("kami_free"):
            del o["kami_free"]
            o.animation_data_clear()
            live.refresh(full=True)
        else:
            o["kami_free"] = True
            o.empty_display_type, o.empty_display_size = "ARROWS", max(k.obs[k.d["root"]].empty_display_size, 0.02)
            for x in context.selected_objects:
                x.select_set(False)
            o.select_set(True)
            context.view_layer.objects.active = o


class KAMI_OT_mcp(Op, bpy.types.Operator):
    bl_idname, bl_label = "kami.mcp", "Agents (MCP)"
    bl_description = "Let AI agents on this computer work these objects: an MCP server at 127.0.0.1"

    def run(self, context):
        if ST.mcp:
            ask("mcp", on=False)
            ST.mcp = ""
        else:
            ST.mcp = ask("mcp", on=True, port=prefs(context).mcp_port)["url"]
            context.window_manager.clipboard = f"claude mcp add --transport http kami-blender {ST.mcp}"
            self.report({"INFO"}, "On. The command that adds it to Claude Code is in the clipboard")


class KAMI_OT_web(Op, bpy.types.Operator):
    bl_idname, bl_label, bl_description = "kami.web", "Open in kami web", "Open these objects in kami's web viewer"
    page: StringProperty()

    def run(self, context):
        base, q = prefs(context).web.rstrip("/"), {}
        if self.page.startswith("flow"):
            q = {"center": "flow"}
            if ":" in self.page:
                q["flow"] = self.page.split(":", 1)[1]
        elif OBJS:
            q = {"ids": ",".join(OBJS)}
        bpy.ops.wm.url_open(url=f"{base}/" + ("?" + urllib.parse.urlencode(q, safe=",") if q else ""))


class KAMI_OT_studio(Op, bpy.types.Operator):
    bl_idname, bl_label, bl_description = "kami.studio", "Studio", "A floor, a camera and soft lights around the kamis, ready to render"

    def run(self, context):
        b = [x for x in (k.bounds() for k in OBJS.values() if k.ok) if x]
        if not b:
            raise KamiError("Open a kami first")
        lo, hi = Vector([min(x[0][i] for x in b) for i in range(3)]), Vector([max(x[1][i] for x in b) for i in range(3)])
        c, r, sc = (lo + hi) / 2, max((hi - lo).length / 2, 0.02), context.scene
        for o in [o for o in bpy.data.objects if o.get("kami_studio")]:
            bpy.data.objects.remove(o)
        coll = bpy.data.collections.get("kami studio") or bpy.data.collections.new("kami studio")
        if coll.name not in sc.collection.children:
            sc.collection.children.link(coll)

        def add(name, data, at, look=True):
            o = bpy.data.objects.new(name, data)
            o["kami_studio"] = True
            o.location = at
            if look:
                o.rotation_euler = (c - Vector(at)).to_track_quat("-Z", "Y").to_euler()
            coll.objects.link(o)
            return o
        for name, d, watts, size in (("Key", (-1.6, -1.8, 2.2), 60, 1.6), ("Fill", (2.2, -1.2, 1.0), 18, 2.2), ("Rim", (0.6, 2.2, 1.8), 30, 1.2)):
            li = bpy.data.lights.new(name, "AREA")
            li.size, li.energy = size * r, watts * r * r
            add(name, li, c + Vector(d) * r)
        me = bpy.data.meshes.new("Floor")
        g = 12 * r
        me.from_pydata([(-g, -g, 0), (g, -g, 0), (g, g, 0), (-g, g, 0)], [], [(0, 1, 2, 3)])
        m = bpy.data.materials.new("Floor")
        m.use_nodes = True
        n = next(x for x in m.node_tree.nodes if x.type == "BSDF_PRINCIPLED")
        n.inputs["Base Color"].default_value, n.inputs["Roughness"].default_value = (0.32, 0.32, 0.33, 1), 0.6
        me.materials.append(m)
        add("Floor", me, (c.x, c.y, lo.z - 0.0005), look=False)
        cam = bpy.data.cameras.new("Camera")
        cam.lens, cam.clip_start = 60, r * 0.01
        d = Vector((0.55, -1.0, 0.55)).normalized()
        aspect = sc.render.resolution_x / max(sc.render.resolution_y, 1)
        fov = 2 * math.atan(cam.sensor_width / 2 / cam.lens / max(aspect, 1))
        sc.camera = add("Camera", cam, c + d * r / math.sin(fov / 2) * 0.95)
        if not sc.world:
            sc.world = bpy.data.worlds.new("World")
            sc.world.color = (0.05, 0.05, 0.055)


def wrap(s, n):
    import textwrap
    return textwrap.wrap(" ".join(str(s).split()), n)


CLASSES = [c for c in list(globals().values()) if isinstance(c, type) and issubclass(c, bpy.types.Operator) and c is not bpy.types.Operator]
