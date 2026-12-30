// Inspector: click a part in the scene to see what it is: the object, the USD prim, the body it belongs to, the joints
// that move it (with their values now), its material and the effects that drive it.
import * as THREE from "three";
import { esc } from "../hud.js";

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
    if (o) { const s = sessionOf(o); if (s && s.id !== app.selected) app.select(s.id); }
  }
  const sessionOf = (o) => { for (const s of app.world.sessions.values()) { for (let x = o; x; x = x.parent) if (x === s.tw.group) return s; } return null; };
  const pathOf = (s, o) => { for (const [p, x] of s.tw.byPath) if (x === o) return p; return null; };

  const m = {
    id: "inspector", title: "Inspector", dock: "left",
    mount(el) { m.el = el; m.render(); },
    update(what) {
      if (what === "world") pick(null);
      else if (["tick", "frame", "call"].includes(what) && picked) { box.setFromObject(picked); m.render(); }
    },
    render() {
      if (!m.el) return;
      if (!picked) { m.el.innerHTML = `<p class="note">Click a part of an object in the scene.</p>`; return; }
      const s = sessionOf(picked);
      if (!s) { m.el.innerHTML = ""; return; }
      const tw = s.tw, B = tw.B, path = pathOf(s, picked) || picked.name;
      let body = null;
      for (let x = picked; x && x !== tw.group; x = x.parent) { const p = pathOf(s, x); if (p && p.startsWith(`${B.root}/Bodies/`) && p.split("/").length === B.root.split("/").length + 2) { body = p.split("/").pop(); break; } }
      const jv = tw.phys && tw.JV ? tw.JV : tw.jointTargets(tw.cv, tw.ev);
      const joints = body ? B.joints.filter((j) => j.child === body) : [];
      const mats = (Array.isArray(picked.material) ? picked.material : [picked.material]).map((x) => x?.userData?.usdPath).filter(Boolean);
      const fx = B.effects.filter((e) => e.target && (mats.includes(e.target) || path.startsWith(e.target) || (body && e.target.endsWith(`/Bodies/${body}`))));
      const row = (k, v) => `<div class="kv"><span>${k}</span><code>${esc(v)}</code></div>`;
      m.el.innerHTML = row("Object", s.title || s.id) + row("Prim", path) + (body ? row("Body", body) : "")
        + joints.map((j) => row(`Joint ${j.id}`, `${j.type} · ${+(+(jv[j.id] ?? 0)).toFixed(3)} ${j.type === "prismatic" ? "mm" : "°"}${j.range ? ` (${j.range.map((x) => +x.toFixed(1)).join(" … ")})` : ""}`)).join("")
        + mats.map((p) => row("Material", p)).join("")
        + fx.map((e) => row(`Effect ${e.name}`, `${e.kind} · ${+(+(tw.ev[e.name] ?? 0)).toFixed(3)}${e.state ? ` ← ${e.state}` : ""}`)).join("")
        + `<button class="btn" data-clear>Clear</button>`;
      m.el.querySelector("[data-clear]").onclick = () => pick(null);
    },
  };
  return m;
};
