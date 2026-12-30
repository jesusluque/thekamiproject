# SPDX-License-Identifier: GPL-3.0-or-later
"""Kami Flow: a node editor whose nodes are kamis. Each node has its script; a link between two ports is a cable; the
white links give the order. Files are Archetype's .arch, the ones kami web opens."""
import colorsys
import os
import re
import zlib

import bpy
from bpy.props import BoolProperty, EnumProperty, FloatProperty, FloatVectorProperty, PointerProperty, StringProperty
from bpy_extras.io_utils import ExportHelper, ImportHelper

from . import live
from .engine import ENGINE, KamiError
from .live import ST, ask
from .ops import Op, frame_view, wrap
from .scene import OBJS, stand

TREE, TWIN, OTHER = "KamiFlowTree", "KamiTwinNode", "KamiOtherNode"
SX, SY = 1.7, 2.6
PORT = re.compile(r"^# port (\w+) <- (\S+) (\w+)$")
CHECKED = {}         # tree name -> {node name: [errors]}
QUIET = [False]      # while a file is being read, nodes do not look their packages up


class KamiFlowTree(bpy.types.NodeTree):
    """Kamis that work together: who is plugged into whom, and what is done to each and when"""
    bl_idname, bl_label, bl_icon = TREE, "Kami Flow", "NODETREE"
    source: StringProperty()         # the .arch text it came from: what is not touched is written back as it was
    path: StringProperty(subtype="FILE_PATH")
    about: StringProperty()


class KamiOrderSocket(bpy.types.NodeSocket):
    bl_idname, bl_label = "KamiOrderSocket", "Order"

    def draw(self, context, layout, node, text):
        layout.label(text=text)

    @classmethod
    def draw_color_simple(cls):
        return (0.8, 0.8, 0.8, 1)

    def draw_color(self, context, node):
        return (0.8, 0.8, 0.8, 1)


class KamiPortSocket(bpy.types.NodeSocket):
    bl_idname, bl_label = "KamiPortSocket", "Port"
    kind: StringProperty()

    def draw(self, context, layout, node, text):
        layout.label(text=f"{text}" + (f"  · {self.kind}" if self.kind else ""))

    def draw_color(self, context, node):
        h = (zlib.crc32(self.kind.encode()) % 360) / 360 if self.kind else 0.1
        return (*colorsys.hsv_to_rgb(h, 0.65, 0.9), 1)


def packages(self, context, edit):
    e = edit.lower()
    return [(c["id"], c["title"]) for c in ST.catalog if e in c["id"] or e in c["title"].lower()]


def look_up(node):
    """The node's object read from its package: its ports as sockets, its controls for the actions."""
    p = ask("probe", id=node.pkg)
    node.controls = "\n".join(f"{c['id']}\t{c['label']}\t{c['kind']}\t{c['range'][0]}\t{c['range'][1]}" for c in p["controls"])
    for q in p["ports"]:
        socks = node.inputs if q["direction"] == "in" else node.outputs
        s = socks.get(q["name"]) or socks.new("KamiPortSocket", q["name"])
        s.kind = q["kind"]
    return p


def picked(self, context):
    if QUIET[0] or not self.pkg:
        return
    try:
        for socks in (self.inputs, self.outputs):
            for s in [s for s in socks if s.bl_idname == "KamiPortSocket"]:
                socks.remove(s)
        self.name = self.label = look_up(self)["title"]
        if not self.output:
            self.output = f"~/archetype-twins/{re.sub(r'[^a-z0-9]+', '-', self.id_data.name.lower()).strip('-')}/{self.pkg}"
    except KamiError as e:
        ST.error = str(e)


class Base:
    nid: StringProperty()
    plugin: StringProperty()

    @classmethod
    def poll(cls, tree):
        return tree.bl_idname == TREE

    def init(self, context):
        self.inputs.new("KamiOrderSocket", "after")
        self.outputs.new("KamiOrderSocket", "then")
        self.width = 250


class KamiTwinNode(Base, bpy.types.Node):
    """A kami with the script of what is done to it"""
    bl_idname, bl_label, bl_icon = TWIN, "Kami", "OUTLINER_OB_EMPTY"
    nid: StringProperty()
    plugin: StringProperty()
    pkg: StringProperty(name="Kami", description="The object's package", search=packages, search_options={"SORT"}, update=picked)
    output: StringProperty(name="Output", description="The name the other nodes know it by (Archetype writes its result there)")
    duration: FloatProperty(name="Seconds", default=5.0, min=0.0, max=3600.0)
    finish: StringProperty(name="Finish")
    script: PointerProperty(type=bpy.types.Text, name="Script")
    raw: StringProperty()
    controls: StringProperty()

    def init(self, context):
        Base.init(self, context)
        self.script = bpy.data.texts.new("kami script")

    def copy(self, node):
        self.nid = ""
        self.output = ""
        if node.script:
            self.script = node.script.copy()

    def draw_buttons(self, context, layout):
        c = layout.column(align=True)
        c.prop(self, "pkg", text="")
        r = c.row(align=True)
        r.prop(self, "duration")
        r.operator("kami_flow.edit_script", text="", icon="TEXT").node = self.name
        r.operator("kami_flow.add_action", text="", icon="ADD").node = self.name
        r.operator("kami_flow.look_up", text="", icon="LINKED").node = self.name
        lines = [x.body for x in self.script.lines if x.body.strip()] if self.script else []
        if lines:
            b = layout.box().column(align=True)
            b.scale_y = 0.75
            for x in lines[:12]:
                b.label(text=x[:60])
            if len(lines) > 12:
                b.label(text=f"… {len(lines) - 12} more")
        for e in CHECKED.get(self.id_data.name, {}).get(self.name, []):
            col = layout.column(align=True)
            col.alert = True
            for x in wrap(e, 40)[:4]:
                col.label(text=x)

    def draw_buttons_ext(self, context, layout):
        self.draw_buttons(context, layout)
        layout.prop(self, "finish")
        layout.prop(self, "output")
        layout.prop(self, "script")

    def draw_label(self):
        return self.label or self.pkg or "Kami"


class KamiOtherNode(Base, bpy.types.Node):
    """A node of Archetype's that kami does not run: shown, and kept as it is when the flow is saved"""
    bl_idname, bl_label = OTHER, "Archetype node"
    nid: StringProperty()
    plugin: StringProperty()

    def draw_buttons(self, context, layout):
        layout.label(text=self.plugin.split(".")[-1] or "node", icon="INFO")


# ------------------------------------------------------------------ .arch <-> nodes
def build(name, d, path=""):
    """The node tree of a flow read by the engine."""
    tree = bpy.data.node_groups.new(name, TREE)
    tree.source, tree.path, tree.about = d["text"], path, d.get("description", "")
    by, outs = {}, {}
    QUIET[0] = True
    try:
        for n in d["nodes"]:
            if n["isGroup"]:
                continue
            node = tree.nodes.new(TWIN if n["pkg"] else OTHER)
            node.nid, node.plugin = n["id"], n["plugin"] or n["kind"]
            node.name = node.label = n["name"]
            node.location = (n["pos"][0] * SX, -n["pos"][1] * SY)
            node["pos"], node["at"] = n["pos"], list(node.location)
            by[n["id"]] = node
            if n["pkg"]:
                node.pkg, node.output, node.finish, node.raw = n["pkg"], n["output"], n["finish"], n["script"]
                node.duration = n["duration"]
                node["duration0"] = n["duration"]
                node.script.name = f"{name} · {n['name']}"
                node.script.write("\n".join(x for x in n["script"].split("\n") if not PORT.match(x.strip())))
                outs[n["output"]] = node
    finally:
        QUIET[0] = False
    for e in d["edges"]:
        a, b = by.get(e["from"]), by.get(e["to"])
        if not a or not b:
            continue
        ins = [s for s in b.inputs if s.bl_idname == "KamiOrderSocket"]
        while len(ins) <= e["input"]:
            ins.append(b.inputs.new("KamiOrderSocket", f"after {len(ins) + 1}"))
        tree.links.new(a.outputs["then"], ins[e["input"]])
    for n in d["nodes"]:
        for x in n["script"].split("\n"):
            m = PORT.match(x.strip())
            if m and m[2] in outs and n["id"] in by:
                a, b = outs[m[2]], by[n["id"]]
                o = a.outputs.get(m[3]) or a.outputs.new("KamiPortSocket", m[3])
                i = b.inputs.get(m[1]) or b.inputs.new("KamiPortSocket", m[1])
                tree.links.new(o, i)
    return tree


def script_of(node):
    """The node's script with its cables as "# port" lines; the file's own text when nothing changed."""
    ports = [f"# port {l.to_socket.name} <- {l.from_node.output} {l.from_socket.name}" for s in node.inputs if s.bl_idname == "KamiPortSocket"
             for l in s.links if l.from_node.bl_idname == TWIN]
    body = node.script.as_string().strip("\n") if node.script else ""
    raw = node.raw.split("\n")
    old = [x.strip() for x in raw if PORT.match(x.strip())]
    if sorted(old) == sorted(ports) and "\n".join(x for x in raw if not PORT.match(x.strip())).strip("\n") == body:
        return node.raw
    return "\n".join(ports + ([body] if body else []))


def graph(tree):
    """The tree as the engine reads it: {nodes, edges}."""
    nodes, edges, ids = [], [], {}
    for i, n in enumerate(tree.nodes):
        if n.bl_idname in {TWIN, OTHER}:
            ids[n.name] = n.nid or f"new{i}"
    for n in tree.nodes:
        if n.name not in ids:
            continue
        moved = "at" not in n or max(abs(n.location[0] - n["at"][0]), abs(n.location[1] - n["at"][1])) > 0.5
        pos = [round(n.location[0] / SX), round(-n.location[1] / SY)] if moved else list(n["pos"])
        x = {"id": ids[n.name], "name": n.label or n.name, "pos": pos, "plugin": n.plugin}
        if n.bl_idname == TWIN:
            d = n.duration
            if "duration0" in n and abs(d - n["duration0"]) < 1e-4:
                d = n["duration0"]
            x.update(pkg=n.pkg, script=script_of(n), output=n.output, duration=round(d, 4), finish=n.finish)
        nodes.append(x)
        ins = [s for s in n.inputs if s.bl_idname == "KamiOrderSocket"]
        for k, s in enumerate(ins):
            edges += [{"from": ids[l.from_node.name], "to": ids[n.name], "input": k} for l in s.links if l.from_node.name in ids]
        # Archetype runs a node after the ones wired into it: a cable alone brings its order with it
        if not any(s.links for s in ins):
            src = next((l.from_node.name for s in n.inputs for l in s.links if l.from_node.name in ids), None)
            if src:
                edges.append({"from": ids[src], "to": ids[n.name], "input": 0})
    return {"nodes": nodes, "edges": edges}


def tree_of(context):
    s = context.space_data
    t = s.edit_tree if s and s.type == "NODE_EDITOR" and s.tree_type == TREE else None
    t = t or context.scene.kami.flow or next((g for g in bpy.data.node_groups if g.bl_idname == TREE), None)
    if not t:
        raise KamiError("Open a flow first")
    return t


def show_tree(context, tree):
    context.scene.kami.flow = tree
    for w in context.window_manager.windows:
        for a in w.screen.areas:
            if a.type == "NODE_EDITOR" and a.ui_type == TREE:
                a.spaces.active.node_tree = tree


# ------------------------------------------------------------------ operators
def flow_items(self, context):
    KAMI_FLOW_OT_open.items = [(f["path"], f["name"], f["description"]) for f in KAMI_FLOW_OT_open.list] or [("", "(none)", "")]
    return KAMI_FLOW_OT_open.items


class KAMI_FLOW_OT_open(Op, bpy.types.Operator):
    bl_idname, bl_label, bl_description = "kami_flow.open", "Open an example", "Choose one of kami's flows"
    bl_property = "pick"
    list = []
    pick: EnumProperty(name="Flow", items=flow_items)
    path: StringProperty(options={"SKIP_SAVE"})

    def invoke(self, context, event):
        try:
            KAMI_FLOW_OT_open.list = ask("flow_list", folder=bpy.path.abspath(live.prefs(context).flows))
        except KamiError as e:
            self.report({"ERROR"}, str(e))
            return {"CANCELLED"}
        context.window_manager.invoke_search_popup(self)
        return {"RUNNING_MODAL"}

    def run(self, context):
        p = self.path or self.pick
        name = next((f["name"] for f in KAMI_FLOW_OT_open.list if f["path"] == p), os.path.basename(p))
        show_tree(context, build(name, ask("flow_read", path=p), p))


class KAMI_FLOW_OT_import(Op, bpy.types.Operator, ImportHelper):
    bl_idname, bl_label, bl_description = "kami_flow.load", "Open .arch", "Open a flow from a file"
    filename_ext = ".arch"
    filter_glob: StringProperty(default="*.arch", options={"HIDDEN"})

    def run(self, context):
        show_tree(context, build(os.path.basename(self.filepath), ask("flow_read", path=self.filepath), self.filepath))


class KAMI_FLOW_OT_save(Op, bpy.types.Operator, ExportHelper):
    bl_idname, bl_label, bl_description = "kami_flow.save", "Save .arch", "Save the flow as a file that kami web and Archetype open"
    filename_ext = ".arch"
    filter_glob: StringProperty(default="*.arch", options={"HIDDEN"})

    def run(self, context):
        t = tree_of(context)
        r = ask("flow_write", path=self.filepath, text=t.source, **graph(t))
        old = {n.name: (n.nid or f"new{i}") for i, n in enumerate(t.nodes)}
        for n in t.nodes:
            if old[n.name] in r["ids"]:
                n.nid = r["ids"][old[n.name]]
                if n.bl_idname == TWIN:
                    n.raw = script_of(n)
        t.source, t.path = r["text"], self.filepath
        self.report({"INFO"}, f"Saved {os.path.basename(self.filepath)}")


class KAMI_FLOW_OT_new(Op, bpy.types.Operator):
    bl_idname, bl_label, bl_description = "kami_flow.new", "New flow", "An empty flow"

    def run(self, context):
        show_tree(context, bpy.data.node_groups.new("Kami Flow", TREE))


class KAMI_FLOW_OT_editor(Op, bpy.types.Operator):
    bl_idname, bl_label, bl_description = "kami_flow.editor", "Kami Flow editor", "Split this area and open the flow editor below"

    def run(self, context):
        a = next((a for a in context.screen.areas if a.type == "NODE_EDITOR" and a.ui_type == TREE), None)
        if not a:
            v = context.area
            with context.temp_override(area=v, region=next(r for r in v.regions if r.type == "WINDOW")):
                bpy.ops.screen.area_split(direction="HORIZONTAL", factor=0.42)
            a = min((x for x in context.screen.areas if x.type == v.type and x.x == v.x), key=lambda x: x.y)
            a.ui_type = TREE
        if context.scene.kami.flow:
            a.spaces.active.node_tree = context.scene.kami.flow


class KAMI_FLOW_OT_edit_script(Op, bpy.types.Operator):
    bl_idname, bl_label, bl_description = "kami_flow.edit_script", "Edit script", "Open this node's script in a Text Editor"
    node: StringProperty()

    def run(self, context):
        t = tree_of(context).nodes[self.node].script
        a = next((a for a in context.screen.areas if a.type == "TEXT_EDITOR"), None)
        if not a:
            with context.temp_override(area=context.area):
                bpy.ops.screen.area_split(direction="VERTICAL", factor=0.68)
            a = context.screen.areas[-1]
            a.type = "TEXT_EDITOR"
        a.spaces.active.text = t


class KAMI_FLOW_OT_look_up(Op, bpy.types.Operator):
    bl_idname, bl_label, bl_description = "kami_flow.look_up", "Every port", "Show every port this object has, to link them"
    node: StringProperty()

    def run(self, context):
        look_up(tree_of(context).nodes[self.node])


def control_items(self, context):
    n = tree_of(context).nodes.get(self.node)
    KAMI_FLOW_OT_add_action.items = [(c.split("\t")[0], c.split("\t")[1] or c.split("\t")[0], "from {3} to {4}".format(*c.split("\t"))) for c in (n.controls.split("\n") if n and n.controls else [])] or [("", "-", "")]
    return KAMI_FLOW_OT_add_action.items


class KAMI_FLOW_OT_add_action(Op, bpy.types.Operator):
    bl_idname, bl_label, bl_description = "kami_flow.add_action", "Add an action", "Something to do to this object, and when"
    node: StringProperty()
    at: FloatProperty(name="At (s)", min=0.0)
    verb: EnumProperty(name="Action", items=[("press", "Press", "Press and release"), ("set", "Set", "Take it to a value"), ("toggle", "Toggle", "To its other end"), ("type", "Type keys", "Press these keys one after another")])
    control: EnumProperty(name="Control", items=control_items)
    value: FloatProperty(name="Value")
    over: FloatProperty(name="Taking (s)", min=0.0)
    keys: StringProperty(name="Keys")

    def invoke(self, context, event):
        try:
            n = tree_of(context).nodes[self.node]
            if not n.controls:
                look_up(n)
        except KamiError as e:
            self.report({"ERROR"}, str(e))
            return {"CANCELLED"}
        return context.window_manager.invoke_props_dialog(self)

    def draw(self, context):
        c = self.layout.column()
        c.prop(self, "at")
        c.prop(self, "verb")
        if self.verb == "type":
            c.prop(self, "keys")
        else:
            c.prop(self, "control")
        if self.verb == "set":
            c.prop(self, "value")
            c.prop(self, "over")

    def run(self, context):
        n = tree_of(context).nodes[self.node]
        what = {"type": f"type {self.keys}", "set": f"set {self.control} {self.value:g}" + (f" over {self.over:g}" if self.over else "")}.get(self.verb, f"{self.verb} {self.control}")
        lines = [x.body for x in n.script.lines if x.body.strip()] + [f"{self.at:g} {what}"]

        def when(x):
            try:
                return float(x.split()[0])
            except ValueError:
                return None
        if all(when(x) is not None for x in lines):       # every action says its own time: kept in order
            lines.sort(key=when)
        n.script.clear()
        n.script.write("\n".join(lines))
        n.duration = max(n.duration, self.at + self.over + 1)


class KAMI_FLOW_OT_check(Op, bpy.types.Operator):
    bl_idname, bl_label, bl_description = "kami_flow.check", "Check", "Every object, script and cable, without running the flow"

    def run(self, context):
        bad = check(tree_of(context))
        self.report({"WARNING"} if bad else {"INFO"}, f"{len(bad)} problem(s), shown on the nodes" if bad else "The flow is right")


def check(tree):
    g = graph(tree)
    twins = [n for n in g["nodes"] if "pkg" in n]
    bad = ask("flow_check", nodes=twins)
    names = {n["id"]: n["name"] for n in twins}
    by = {(n.nid or f"new{i}"): n.name for i, n in enumerate(tree.nodes)}
    CHECKED[tree.name] = {}
    for b in bad:
        CHECKED[tree.name].setdefault(by[b["node"]], []).append(b["error"])
    return [f"{names[b['node']]}: {b['error']}" for b in bad]


def start(context, tree):
    bad = check(tree)
    if bad:
        raise KamiError("\n".join(bad))
    r = ask("flow_start", nodes=[n for n in graph(tree)["nodes"] if n.get("pkg")])
    for i in [i for i in OBJS if i not in r["objects"]]:
        live.drop(i)
    for i in r["objects"]:
        live.bring(i)
    live.refresh(full=True)
    stand(r.get("stands") or {})
    frame_view(context)
    return r


class KAMI_FLOW_OT_run(Op, bpy.types.Operator):
    bl_idname, bl_label, bl_description = "kami_flow.run", "Run flow", "Bring the flow's kamis into the scene, plug them in and play every script on one clock"
    bake: BoolProperty(name="Bake", description="Compute it at once and leave it as keyframes", options={"SKIP_SAVE"})
    air: BoolProperty(name="Fire, smoke and steam", description="With Blender's fluid simulation where the objects burn, smoke or steam", options={"SKIP_SAVE"})

    @classmethod
    def description(cls, context, p):
        return cls.bl_description if not p.bake else "Compute it at once and leave it as keyframes" + (", with fire, smoke and steam simulated by Blender" if p.air else "")

    def run(self, context):
        s = context.scene.kami
        s.follow = False
        s.live = False
        r = start(context, tree_of(context))
        if self.bake:
            compute(context, r)
            k = live.bake(context, 1, False, lambda f: context.window_manager.progress_update(0.5 + 0.5 * f))
            a = live.air(context.scene, 1) if self.air else 0
            context.scene.frame_set(1)
            self.report({"INFO"}, f"{len(r['objects'])} objects, {len(r['links'])} links, {k} frames baked" + (f", {a} with fire, smoke or steam: play from the start to compute them" if a else "") + live.film_note())
        else:
            s.live = True
            self.report({"INFO"}, f"{len(r['objects'])} objects, {len(r['links'])} links, {r['seconds']:g} s")


def compute(context, r):
    """The started flow, to its end at once."""
    ST.baking = True
    try:
        n = round(r["seconds"] * 30)
        for i in range(0, n, 60):
            live.apply(ENGINE.call("step", frames=min(60, n - i)))
            context.window_manager.progress_update(0.5 * i / max(n, 1))
    finally:
        ST.baking = False
    live.refresh(full=True)


class KAMI_FLOW_OT_to_keys(Op, bpy.types.Operator):
    bl_idname, bl_label = "kami_flow.to_keys", "Flow to keyframes"
    bl_description = "Bring the flow's kamis in, plug them in and write its scripts as keyframes of the controls, to edit on the timeline"

    def run(self, context):
        s = context.scene.kami
        s.live = s.follow = False
        compute(context, start(context, tree_of(context)))
        bpy.ops.kami.to_keys()


class KAMI_FLOW_OT_stop(Op, bpy.types.Operator):
    bl_idname, bl_label, bl_description = "kami_flow.stop", "Stop", "Stop the flow where it is"

    def run(self, context):
        ask("flow_stop")
        context.scene.kami.live = False
        live.refresh()


CLASSES = [KamiFlowTree, KamiOrderSocket, KamiPortSocket, KamiTwinNode, KamiOtherNode, KAMI_FLOW_OT_open, KAMI_FLOW_OT_import, KAMI_FLOW_OT_save,
           KAMI_FLOW_OT_new, KAMI_FLOW_OT_editor, KAMI_FLOW_OT_edit_script, KAMI_FLOW_OT_look_up, KAMI_FLOW_OT_add_action, KAMI_FLOW_OT_check,
           KAMI_FLOW_OT_run, KAMI_FLOW_OT_to_keys, KAMI_FLOW_OT_stop]


def add_menu(self, context):
    if context.space_data.tree_type == TREE:
        o = self.layout.operator("node.add_node", text="Kami", icon="OUTLINER_OB_EMPTY")
        o.type, o.use_transform = TWIN, True
