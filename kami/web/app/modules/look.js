// Look: the light, the surroundings behind the object, and shadows in corners (ambient occlusion).
import { HDRIS } from "../stage.js";

const HDRI_NAMES = { interior: "Room (as in flexo's renders)", studio: "Studio", room: "Neutral room" };

export default (app) => {
  const m = {
    id: "look", title: "Look", dock: "left",
    mount(el) {
      m.el = el;
      el.addEventListener("input", (e) => { const f = e.target; if (f.dataset.v) app.setView({ [f.dataset.v]: f.type === "checkbox" ? f.checked : +f.value }); });
      el.addEventListener("change", (e) => { if (e.target.matches("[data-hdri]")) app.setView({ hdri: e.target.value }); });
      m.render();
    },
    update(what) { if (what === "view") m.render(); },
    render() {
      if (!m.el) return;
      const V = app.stage.V, off = (on) => (on ? "" : "disabled");
      if (m.el.contains(document.activeElement) && document.activeElement.type === "range") return;   // a slider in the hand
      m.el.innerHTML = `<div class="row"><span title="The light the object is lit by">Light</span>
        <select data-hdri>${HDRIS.map((n) => `<option value="${n}" ${n === V.hdri ? "selected" : ""}>${HDRI_NAMES[n] || n}</option>`).join("")}</select></div>
        <div class="row"><label title="Show the 360° photo that gives the light behind the object"><input type="checkbox" data-v="bg" ${V.bg ? "checked" : ""}> Show the surroundings</label></div>
        <div class="sliders ${V.bg ? "" : "off"}"><span>Blur</span><input type="range" min="0" max="1" step="0.01" value="${V.blur}" data-v="blur" ${off(V.bg)}>
          <span>Brightness</span><input type="range" min="0" max="2" step="0.01" value="${V.bgi}" data-v="bgi" ${off(V.bg)}></div>
        <div class="row"><label title="${app.stage.fluids.available ? "Flames, smoke and steam move as real air does (simulated on your graphics card)" : "This browser has no WebGPU: flames, smoke and steam are drawn as fixed shapes"}"><input type="checkbox" data-v="fx" ${V.fx && app.stage.fluids.available ? "checked" : ""} ${off(app.stage.fluids.available)}> Moving fire, smoke and steam</label></div>
        <div class="row"><label title="Darkens corners and gaps between parts (ambient occlusion): more realistic, a little slower"><input type="checkbox" data-v="ao" ${V.ao ? "checked" : ""}> Shadows in corners</label></div>
        <div class="sliders ${V.ao ? "" : "off"}"><span>Strength</span><input type="range" min="0" max="2" step="0.01" value="${V.aoi}" data-v="aoi" ${off(V.ao)}>
          <span>Reach</span><input type="range" min="0.02" max="1" step="0.01" value="${V.aor}" data-v="aor" ${off(V.ao)}></div>`;
    },
  };
  return m;
};
