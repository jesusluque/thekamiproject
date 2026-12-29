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
const PLAIN = new THREE.Color(0x1b1e24);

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
    else { s.background = PLAIN; s.backgroundBlurriness = 0; s.backgroundIntensity = 1; }
    this.gtao.enabled = V.ao;
    this.gtao.blendIntensity = V.aoi;
    this.gtao.updateGtaoMaterial({ radius: V.aor * this.radius });
  }

  draw() { if (this.V.ao) this.composer.render(); else this.renderer.render(this.scene, this.camera); }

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
  layout(groups) {
    let x = 0, prev = 0;
    const all = new THREE.Box3();
    const box = (g) => { const b = new THREE.Box3(); g.traverseVisible((o) => { if (o.isMesh) b.expandByObject(o); }); return b; };
    for (const g of groups) {
      g.position.set(0, 0, 0); g.updateMatrixWorld(true);
      const b = box(g), size = b.getSize(new THREE.Vector3()), c = b.getCenter(new THREE.Vector3());
      if (groups.length > 1) {
        if (prev) x += 0.25 * Math.max(size.x, prev);
        g.position.set(x - b.min.x, -b.min.y, -c.z);
        x += size.x; prev = size.x;
      } else g.position.set(-c.x, -b.min.y, -c.z);
      g.updateMatrixWorld(true);
      all.union(box(g));
    }
    if (all.isEmpty()) return;
    const sph = all.getBoundingSphere(new THREE.Sphere()), r = sph.radius;
    this.ctr.copy(sph.center); this.radius = r;
    this.dist = r / Math.sin(THREE.MathUtils.degToRad(this.camera.fov) / 2) * 0.95;
    this.camera.near = this.dist / 100; this.camera.far = this.dist * 30; this.camera.updateProjectionMatrix();
    this.floor.scale.setScalar(r * 6); this.floor.position.set(this.ctr.x, all.min.y - r * 0.002, this.ctr.z);
    this.key.position.copy(this.ctr).add(new THREE.Vector3(r * 1.5, r * 3.5, r * 2.5)); this.key.target.position.copy(this.ctr);
    const sc = this.key.shadow.camera;
    sc.left = sc.bottom = -r * 1.6; sc.right = sc.top = r * 1.6; sc.near = r * 0.3; sc.far = r * 10; sc.updateProjectionMatrix();
    this.applyView();
    this.place(0.5);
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
