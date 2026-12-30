// The three.js stage: renderer, studio light (HDRI), shadow floor, optional HDRI background and ambient occlusion,
// layout of the loaded twins side by side, and the camera.
import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { EXRLoader } from "three/addons/loaders/EXRLoader.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { GTAOPass } from "three/addons/postprocessing/GTAOPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";

export const HDRIS = ["interior", "studio", "room"];   // interior = flexo's renders (Poly Haven hotel_room, CC0); room = three's RoomEnvironment
const PLAIN = new THREE.Color(0x161616);   // neutral black-grey, the site's palette
// With the passes the tone mapping goes over the background too: this is the colour it turns into PLAIN (three's Neutral, undone).
const PLAIN_BEFORE = (() => { const c = PLAIN.clone(), m = Math.min(c.r, c.g, c.b), d = Math.sqrt(m / 6.25) - m; return c.setRGB(c.r + d, c.g + d, c.b + d, THREE.LinearSRGBColorSpace); })();

export class Stage {
  /** view: {bg, blur, bgi, ao, aoi, aor, hdri, env}; orbitDeg: the film's camera swing; pixelRatio: 1 for films (exact size). */
  constructor(host, W, H, view, orbitDeg = 14, pixelRatio = 1) {
    this.W = W; this.H = H; this.V = view; this.orbitDeg = orbitDeg;
    const r = (this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }));
    r.setPixelRatio(pixelRatio); r.setSize(W, H);
    r.toneMapping = THREE.NeutralToneMapping;
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap;
    host.prepend(r.domElement);
    const scene = (this.scene = new THREE.Scene());
    scene.background = PLAIN;
    this.camera = new THREE.PerspectiveCamera(30, W / H, 0.002, 100);
    this.pmrem = new THREE.PMREMGenerator(r);
    this.room = this.pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.hdr = null;

    this.key = new THREE.DirectionalLight(0xffffff, 2.2);
    this.key.castShadow = true; this.key.shadow.mapSize.set(2048, 2048); this.key.shadow.bias = -0.0004;
    scene.add(this.key, this.key.target, new THREE.HemisphereLight(0xdfe7ff, 0x2a2622, 0.5));
    this.floor = new THREE.Mesh(new THREE.CircleGeometry(1, 96), new THREE.ShadowMaterial({ opacity: 0.35 }));
    this.floor.rotation.x = -Math.PI / 2; this.floor.receiveShadow = true; scene.add(this.floor);

    this.composer = new EffectComposer(r);
    this.composer.renderTarget1.samples = this.composer.renderTarget2.samples = 4;      // smooth edges, as without the passes
    this.composer.addPass(new RenderPass(scene, this.camera));
    this.gtao = new GTAOPass(scene, this.camera, W, H);
    this.composer.addPass(this.gtao);
    this.composer.addPass(new OutputPass());

    this.ctr = new THREE.Vector3(); this.dist = 1; this.radius = 1;
    this.dir = new THREE.Vector3(0.35, 0.42, 1).normalize();
  }

  async setHdri(name) {
    this.V.hdri = name; this.hdr = null;
    if (name !== "room") {
      try {
        const hdr = await new EXRLoader().loadAsync(`/hdri/${name}.exr`);
        hdr.mapping = THREE.EquirectangularReflectionMapping;
        this.scene.environment = this.pmrem.fromEquirectangular(hdr).texture;
        this.scene.environmentIntensity = this.V.env;
        this.hdr = hdr;
        return this.applyView();
      } catch (e) { console.warn(`HDRI ${name}:`, e.message); }
    }
    this.scene.environment = this.room; this.scene.environmentIntensity = 0.9;
    this.applyView();
  }

  applyView() {
    const V = this.V, s = this.scene;
    if (V.bg && this.hdr) { s.background = this.hdr; s.backgroundBlurriness = V.blur; s.backgroundIntensity = V.bgi; }
    else { s.background = V.ao ? PLAIN_BEFORE : PLAIN; s.backgroundBlurriness = 0; s.backgroundIntensity = 1; }
    this.gtao.enabled = V.ao;
    this.gtao.blendIntensity = V.aoi;
    this.gtao.updateGtaoMaterial({ radius: V.aor * this.radius });
  }

  draw() { this.camera.updateMatrixWorld(); this.fluids?.update(); if (this.V.ao) this.composer.render(); else this.renderer.render(this.scene, this.camera); }

  resize(W, H) {
    this.W = W; this.H = H;
    this.renderer.setSize(W, H); this.composer.setSize(W, H);
    this.camera.aspect = W / H; this.camera.updateProjectionMatrix();
  }

  add(group) {
    group.traverse((o) => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
    this.scene.add(group);
  }

  remove(group) { this.scene.remove(group); }

  /** The twins side by side along X in load order (gap: 25 % of the larger neighbour); camera, floor and light fit them. */
  layout(groups, stands = []) {
    for (const g of groups) if (g.userData.turned) { g.quaternion.copy(g.userData.turned); g.userData.turned = null; }
    const guests = new Set(stands.map((s) => s.group)); groups = groups.filter((g) => !guests.has(g));
    let x = 0, prev = 0;
    const all = new THREE.Box3();
    // films (this.wide; the live camera backs away by itself): the frame also holds the pose the object was modelled in (g.userData.reach): one that starts folded opens in view
    const reach = (g) => { const b = box(g); if (this.wide && g.userData.reach) b.union(g.userData.reach.clone().applyMatrix4(new THREE.Matrix4().makeTranslation(g.position.x, g.position.y, g.position.z))); return b; };
    let ground = Infinity;
    const box = (g) => { const b = new THREE.Box3(); g.traverseVisible((o) => { if (o.isMesh) b.expandByObject(o); }); return b; };
    for (const g of groups) {
      g.position.set(0, 0, 0); g.updateMatrixWorld(true);
      const rest = box(g), b = reach(g); b.min.y = rest.min.y;
      const size = b.getSize(new THREE.Vector3()), c = b.getCenter(new THREE.Vector3());
      if (groups.length > 1) {
        if (prev) x += 0.25 * Math.max(size.x, prev);
        g.position.set(x - b.min.x, -b.min.y, -c.z);
        x += size.x; prev = size.x;
      } else g.position.set(-c.x, -b.min.y, -c.z);
      g.updateMatrixWorld(true);
      all.union(reach(g)); ground = Math.min(ground, box(g).min.y);
    }
    // the guests: the middle of their base on the middle of the part's top (a guest's host may be a guest: in order)
    for (let left = [...stands], n = 0; left.length && n < 9; n++) left = left.filter((s) => {
      if (left.some((q) => q.group === s.on)) return true;
      const g = s.group, d = THREE.MathUtils.degToRad;
      g.userData.turned = g.quaternion.clone(); g.quaternion.premultiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(d(s.turn[0]), d(s.turn[1]), d(s.turn[2]), "YXZ")));
      g.position.set(0, 0, 0); g.updateMatrixWorld(true); s.on.updateMatrixWorld(true);
      const p = s.part === s.on ? box(s.on) : new THREE.Box3().setFromObject(s.part), c = p.getCenter(new THREE.Vector3()), b = box(g), m = b.getCenter(new THREE.Vector3());
      g.position.set(c.x - m.x + s.off[0] / 1000, p.max.y - b.min.y + s.off[1] / 1000, c.z - m.z + s.off[2] / 1000);
      g.updateMatrixWorld(true); all.union(box(g));
      return false;
    });
    if (all.isEmpty()) return;
    const sph = all.getBoundingSphere(new THREE.Sphere()), r = sph.radius;
    this.ctr.copy(sph.center); this.radius = r;
    this.dist = r / Math.sin(THREE.MathUtils.degToRad(this.camera.fov) / 2) * 0.95;
    this.camera.near = this.dist / 100; this.camera.far = this.dist * 30; this.camera.updateProjectionMatrix();
    this.floor.scale.setScalar(r * 6); this.floor.position.set(this.ctr.x, ground - r * 0.002, this.ctr.z);
    this.key.position.copy(this.ctr).add(new THREE.Vector3(r * 1.5, r * 3.5, r * 2.5)); this.key.target.position.copy(this.ctr);
    const sc = this.key.shadow.camera;
    sc.left = sc.bottom = -r * 1.6; sc.right = sc.top = r * 1.6; sc.near = r * 0.3; sc.far = r * 10; sc.updateProjectionMatrix();
    this.applyView();
    this.place(0.5);
  }

  /** Where the visible parts are now: out = how far they reach in the picture (1 = its edge, more = outside: a lid
   *  lifted, a disc thrown), ctr and dist = where the camera would look, and from how far, to hold them all. Specks
   *  (carriers of a joint chain, under 3 % of the object) don't count. */
  spill(groups) {
    const v = new THREE.Vector3(), all = new THREE.Box3(), b = new THREE.Box3(); let out = 0;
    this.camera.updateMatrixWorld();
    for (const g of groups) g.updateMatrixWorld();
    for (const g of groups) g.traverseVisible((o) => {
      if (!o.isMesh || o.isSkinnedMesh || !o.geometry.attributes.position?.count) return;
      const q = o.geometry.boundingBox || (o.geometry.computeBoundingBox(), o.geometry.boundingBox);
      b.copy(q).applyMatrix4(o.matrixWorld);
      if (b.isEmpty() || !Number.isFinite(b.min.x + b.max.x) || b.getSize(v).length() < 0.03 * this.radius) return;
      all.union(b);
      for (let i = 0; i < 8; i++) {
        v.set(i & 1 ? q.max.x : q.min.x, i & 2 ? q.max.y : q.min.y, i & 4 ? q.max.z : q.min.z).applyMatrix4(o.matrixWorld);
        if (v.clone().applyMatrix4(this.camera.matrixWorldInverse).z > -this.camera.near) { out = Math.max(out, 9); continue; }   // behind the camera
        v.project(this.camera); out = Math.max(out, Math.abs(v.x), Math.abs(v.y));
      }
    });
    if (all.isEmpty()) return { out: 0 };
    const s = all.getBoundingSphere(new THREE.Sphere());
    return { out, ctr: s.center, dist: Math.max(this.dist, s.radius / Math.sin(THREE.MathUtils.degToRad(this.camera.fov) / 2) * Math.max(1, 1 / this.camera.aspect)) };
  }

  /** Camera on its swing (u 0..1); f > 0 blends towards `close` ({pos, look}) with a smoothstep. */
  place(u, f = 0, close = null) {
    const a = THREE.MathUtils.degToRad(this.orbitDeg) * (u - 0.5);
    const d = this.dir.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), a);
    const pos = this.ctr.clone().addScaledVector(d, this.dist), look = this.ctr.clone();
    if (f > 0 && close) { const e = f * f * (3 - 2 * f); pos.lerp(close.pos, e); look.lerp(close.look, e); }
    this.camera.position.copy(pos); this.camera.lookAt(look);
  }

  /** A camera in front of a screen (its materials), filling ~75 % of the height. */
  closeUp(group, mats) {
    const b = new THREE.Box3();
    group.traverse((o) => { if (o.isMesh && (Array.isArray(o.material) ? o.material : [o.material]).some((m) => mats.includes(m))) b.expandByObject(o); });
    if (b.isEmpty()) return null;
    const look = b.getCenter(new THREE.Vector3()), size = b.getSize(new THREE.Vector3());
    const h = Math.max(size.y, size.x / this.camera.aspect) / 0.75;
    const dd = h / 2 / Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2);
    const pos = look.clone().addScaledVector(new THREE.Vector3(0.12, 0.08, 1).normalize(), dd);
    look.y -= h * 0.06;
    return { pos, look };
  }
}
