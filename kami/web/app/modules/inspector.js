// Inspector: click a part in the scene to see what it is: the object, the USD prim, the body it belongs to, the joints
// that move it (with their values now), its material and the effects that drive it.
import * as THREE from "three";
import { esc } from "../hud.js";
import { partOf } from "/core/touch.js";

export default (app) => {
  const ray = new THREE.Raycaster(), box = new THREE.BoxHelper(undefined, 0xd0021b);
  box.visible = false; app.stage.scene.add(box);
  let picked = null;
  const canvas = app.stage.renderer.domElement;
  let down = null;
  canvas.addEventListener("pointerdown", (e) => { down = [e.clientX, e.clientY]; });
  canvas.addEventListener("pointerup", (e) => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) return;      // a drag turns the camera
    const r = canvas.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), app.stage.camera);
    const objs = [...app.world.sessions.values()].map((s) => s.tw.group);
    const hit = ray.intersectObjects(objs, true).find((h) => h.object.isMesh && visible(h.object));
    pick(hit?.object || null);
  });
  const visible = (o) => { for (let x = o; x; x = x.parent) if (!x.visible) return false; return true; };
  function pick(o) {
    picked = o;
    if (o) { box.setFromObject(o); box.visible = true; } else box.visible = false;
    app.render();
    m.render();
    const s = o && sessionOf(o);
    if (s && s.id !== app.selected) app.select(s.id);
    app.emit("pick", s ? { id: s.id, body: bodyOf(s, o), prims: primsOf(s, o) } : null);      // Controls shows what moves it
  }
  /** The part a control moves, marked in the scene when the control is used. */
  function show(id, cid) {
    const s = app.world.sessions.get(id), b = s && partOf(s.tw, cid), o = b && s.tw.byPath.get(`${s.tw.B.root}/Bodies/${b}`);
    if (!o) return;
    picked = o; box.setFromObject(o); box.visible = true; app.render(); m.render();
  }
  /** The prims from the picked one up to the object's root. */
  const primsOf = (s, o) => { const out = []; for (let x = o; x && x !== s.tw.group; x = x.parent) { const p = pathOf(s, x); if (p) out.push(p); } return out; };
  const bodyOf = (s, o) => { const b = `${s.tw.B.root}/Bodies/`; return primsOf(s, o).find((p) => p.startsWith(b) && !p.slice(b.length).includes("/"))?.slice(b.length) || null; };
  const sessionOf = (o) => { for (const s of app.world.sessions.values()) { for (let x = o; x; x = x.parent) if (x === s.tw.group) return s; } return null; };
  const pathOf = (s, o) => { for (const [p, x] of s.tw.byPath) if (x === o) return p; return null; };

  const m = {
    id: "inspector", title: "Inspector", dock: "left",
    get marking() { return !!picked; },                  // hidden or folded, the mark still follows its part
    mount(el) { m.el = el; m.render(); },
    update(what, d) {
      if (what === "world") pick(null);
      else if (what === "part") show(d.id, d.cid);
      else if (["tick", "frame", "call"].includes(what) && picked) { box.setFromObject(picked); m.render(); }
    },
    render() {
      if (!m.el) return;
      if (!picked) { m.el.innerHTML = `<p class="note">Click a part of an object in the scene.</p>`; return; }
      const s = sessionOf(picked);
      if (!s) { m.el.innerHTML = ""; return; }
      const tw = s.tw, B = tw.B, path = pathOf(s, picked) || picked.name;
      const body = bodyOf(s, picked);
      const jv = tw.phys && tw.JV ? tw.JV : tw.jointTargets(tw.cv, tw.ev);
      const joints = body ? B.joints.filter((j) => j.child === body) : [];
      const mats = (Array.isArray(picked.material) ? picked.material : [picked.material]).map((x) => x?.userData?.usdPath).filter(Boolean);
      const fx = B.effects.filter((e) => e.target && (mats.includes(e.target) || path.startsWith(e.target) || (body && e.target.endsWith(`/Bodies/${body}`))));
      const row = (k, v) => `<div class="kv"><span>${k}</span><code>${esc(v)}</code></div>`;
      m.el.innerHTML = row("Object", s.title || s.id) + row("Prim", path) + (body ? row("Body", body) : "")
        + joints.map((j) => row(`Joint ${j.id}`, `${j.type} · ${+(+(jv[j.id] ?? 0)).toFixed(3)} ${j.type === "prismatic" ? "mm" : "°"}${j.range && j.range[1] - j.range[0] > 1e6 ? " (turns freely)" : j.range ? ` (${j.range.map((x) => +x.toFixed(1)).join(" … ")})` : ""}`)).join("")
        + mats.map((p) => row("Material", p)).join("")
        + fx.map((e) => row(`Effect ${e.name}`, `${e.kind} · ${+(+(tw.ev[e.name] ?? 0)).toFixed(3)}${e.state ? ` ← ${e.state}` : ""}`)).join("")
        + `<button class="btn" data-clear>Clear</button>`;
      m.el.querySelector("[data-clear]").onclick = () => pick(null);
    },
  };
  return m;
};
