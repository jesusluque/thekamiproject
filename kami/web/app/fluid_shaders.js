// The WGSL of the fluid simulation (see fluid.js): MacCormack advection, buoyancy, vorticity, pressure (Jacobi) and
// combustion (fuel -> heat -> soot) on an n x 1.5n x n grid, after the ideas of NVIDIA Flow; and the ray march that draws it.
const HASH = `
fn h1(p: vec3f) -> f32 { return fract(sin(dot(p, vec3f(127.1, 311.7, 74.7))) * 43758.5453); }
fn vnoise(p: vec3f) -> f32 {
  let i = floor(p); let f = fract(p); let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h1(i), h1(i + vec3f(1, 0, 0)), u.x), mix(h1(i + vec3f(0, 1, 0)), h1(i + vec3f(1, 1, 0)), u.x), u.y),
             mix(mix(h1(i + vec3f(0, 0, 1)), h1(i + vec3f(1, 0, 1)), u.x), mix(h1(i + vec3f(0, 1, 1)), h1(i + vec3f(1, 1, 1)), u.x), u.y), u.z);
}
fn fbm(p: vec3f) -> f32 { return 0.5 * vnoise(p) + 0.25 * vnoise(p * 2.03 + 7.1) + 0.125 * vnoise(p * 4.01 + 3.7); }`;
const SIMU = `
struct P { n: vec4u, e: vec4f, ev: vec4f, k: vec4f, k2: vec4f, k3: vec4f, k4: vec4f, k5: vec4f, k6: vec4f };
@group(0) @binding(0) var<uniform> p: P;
fn I(c: vec3i) -> u32 { let n = vec3i(p.n.xyz); let q = clamp(c, vec3i(0), n - vec3i(1)); return u32(q.x + n.x * (q.y + n.y * q.z)); }
fn inb(g: vec3u) -> bool { return all(g < p.n.xyz); }
fn hash3(u: vec3u) -> vec3f { var v = u * 1664525u + 1013904223u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; v ^= v >> vec3u(16u); v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; return vec3f(v) / 4294967295.0 * 2.0 - 1.0; }
fn puff(t: f32) -> f32 { return clamp(0.5 + 0.5 * sin(t * 4.7) * sin(t * 1.3 + 0.7) + 0.35 * sin(t * 12.9) * sin(t * 0.8), 0.08, 1.0); }
fn emitW(c: vec3i) -> f32 { let d = length((vec3f(c) + 0.5 - p.e.xyz) * vec3f(1.0, p.k6.y, 1.0)); let w = clamp(1.0 - d / p.e.w, 0.0, 1.0);
  if (p.ev.w < 0.5 || p.k6.y < 1.5) { return w; }      // a bed of coals burns in tongues, here and there
  let q = vec2f(c.xz) * 64.0 / f32(p.n.x);
  return w * smoothstep(0.05, 0.6, sin(q.x * 0.9 + 1.7 * sin(p.k.y * 1.9 + q.y * 0.4)) * sin(q.y * 1.1 + 1.3 * sin(p.k.y * 1.3 + q.x * 0.5))); }
`;
const MASK = `
@group(0) @binding(7) var<storage, read> mask: array<u32>;
fn solid(c: vec3i) -> bool {
  let m = vec3i((vec3f(c) + 0.5) / vec3f(p.n.xyz) * vec3f(128.0, 192.0, 128.0));
  let i = u32(m.x + 128 * (m.y + 192 * m.z));
  return ((mask[i >> 5u] >> (i & 31u)) & 1u) == 1u;
}`;
const samp = (name, arr) => `fn ${name}(pos: vec3f) -> vec4f {
  let f = pos - vec3f(0.5); let b = floor(f); let t = f - b; let c = vec3i(b);
  let x0 = mix(${arr}[I(c)], ${arr}[I(c + vec3i(1, 0, 0))], t.x);
  let x1 = mix(${arr}[I(c + vec3i(0, 1, 0))], ${arr}[I(c + vec3i(1, 1, 0))], t.x);
  let x2 = mix(${arr}[I(c + vec3i(0, 0, 1))], ${arr}[I(c + vec3i(1, 0, 1))], t.x);
  let x3 = mix(${arr}[I(c + vec3i(0, 1, 1))], ${arr}[I(c + vec3i(1, 1, 1))], t.x);
  return mix(mix(x0, x1, t.y), mix(x2, x3, t.y), t.z);
}`;
const MAIN = body => `@compute @workgroup_size(4, 4, 4) fn main(@builtin(global_invocation_id) g: vec3u) {
  if (!inb(g)) { return; }
  let c = vec3i(g); let i = I(c);
  ${body}
}`;
const X = 'vec3i(1, 0, 0)', Y = 'vec3i(0, 1, 0)', Z = 'vec3i(0, 0, 1)';
const WALL = `(c.x == 0 || c.x == n.x - 1 || c.z == 0 || c.z == n.z - 1 || c.y == 0 || solid(c))`;

export const CS = {
  curl: SIMU + `
@group(0) @binding(1) var<storage, read> v: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> cu: array<vec4f>;` + MAIN(`
  let dx = (v[I(c + ${X})].xyz - v[I(c - ${X})].xyz) * 0.5;
  let dy = (v[I(c + ${Y})].xyz - v[I(c - ${Y})].xyz) * 0.5;
  let dz = (v[I(c + ${Z})].xyz - v[I(c - ${Z})].xyz) * 0.5;
  let w = vec3f(dy.z - dz.y, dz.x - dx.z, dx.y - dy.x);
  cu[i] = vec4f(w, length(w));`),

  force: SIMU + MASK + `
@group(0) @binding(1) var<storage, read_write> v: array<vec4f>;
@group(0) @binding(2) var<storage, read> sc: array<vec4f>;
@group(0) @binding(3) var<storage, read> cu: array<vec4f>;` + MAIN(`
  let dt = p.k.x; let n = vec3i(p.n.xyz);
  var vel = v[i].xyz; let s = sc[i];
  if (p.k4.w > 0.5) { let dT = 1600.0 * s.y; vel.y += dt * p.k.z * dT / (293.0 + dT); }
  else { vel.y += dt * (p.k.z * s.y - p.k5.y * s.x); }
  let gr = vec3f(cu[I(c + ${X})].w - cu[I(c - ${X})].w, cu[I(c + ${Y})].w - cu[I(c - ${Y})].w, cu[I(c + ${Z})].w - cu[I(c - ${Z})].w) * 0.5;
  let L = length(gr);
  if (L > 1e-5) { vel += dt * p.k.w * cross(gr / L, cu[i].xyz); }
  let w = emitW(c);
  if (w > 0.0) {
    let j = hash3(vec3u(g >> vec3u(1u)) + vec3u(0u, 0u, p.n.w >> 2u) * 7919u);
    let env = select(1.0, puff(p.k.y), p.k4.x > 0.5 && p.ev.w < 0.5);
    if (p.k6.x > 0.01) { vel = mix(vel, (p.ev.xyz + j * p.k5.w) * env, w * 0.85); }
  }
  if ${WALL} { vel = vec3f(0.0); }
  v[i] = vec4f(vel, 0.0);`),

  advV: SIMU + `
@group(0) @binding(1) var<storage, read> vin: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> vout: array<vec4f>;
` + samp('sv', 'vin') + MAIN(`
  let dt = p.k.x; let pos = vec3f(c) + 0.5;
  let mid = pos - 0.5 * dt * vin[i].xyz;
  let back = pos - dt * sv(mid).xyz;
  vout[i] = vec4f(sv(back).xyz * exp(-p.k5.x * dt), 0.0);`),

  advS1: SIMU + `
@group(0) @binding(1) var<storage, read> v: array<vec4f>;
@group(0) @binding(2) var<storage, read> sIn: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> sHat: array<vec4f>;
` + samp('ss', 'sIn') + MAIN(`
  sHat[i] = ss(vec3f(c) + 0.5 - p.k.x * v[i].xyz);`),

  advS2: SIMU + MASK + `
@group(0) @binding(1) var<storage, read> v: array<vec4f>;
@group(0) @binding(2) var<storage, read> sIn: array<vec4f>;
@group(0) @binding(3) var<storage, read> sHat: array<vec4f>;
@group(0) @binding(4) var<storage, read_write> sOut: array<vec4f>;
` + samp('sh', 'sHat') + MAIN(`
  let dt = p.k.x; let n = vec3i(p.n.xyz); let pos = vec3f(c) + 0.5; let vel = v[i].xyz;
  let back = pos - dt * vel;
  var s = sHat[i] + 0.5 * (sIn[i] - sh(pos + dt * vel));
  let b = vec3i(floor(back - vec3f(0.5)));
  var lo = sIn[I(b)]; var hi = lo;
  for (var k = 1; k < 8; k++) { let q = sIn[I(b + vec3i(k & 1, (k >> 1) & 1, (k >> 2) & 1))]; lo = min(lo, q); hi = max(hi, q); }
  s = clamp(s, lo, hi); s.w = 0.0;
  let w = emitW(c);
  if (p.k4.z > 0.0) {
    let lap = sIn[I(c + vec3i(1, 0, 0))] + sIn[I(c - vec3i(1, 0, 0))] + sIn[I(c + vec3i(0, 1, 0))] + sIn[I(c - vec3i(0, 1, 0))] + sIn[I(c + vec3i(0, 0, 1))] + sIn[I(c - vec3i(0, 0, 1))] - 6.0 * sIn[i];
    s += p.k4.z * lap;
  }
  var rate = p.k3.x;
  if (p.ev.w < 0.5) { let f = p.k6.x * min(w * 1.6, 1.0) * select(1.0, puff(p.k.y), p.k4.x > 0.5); s.x = clamp(max(s.x, f), 0.0, 1.0); s.y = s.x; }
  else { s.z += p.k6.x * w * rate * dt; if (p.k6.x > 0.01) { s.y = max(s.y, w * p.k5.z); } }
  if (s.y > p.k2.w && s.z > 0.0) {
    let bn = min(s.z, p.k2.z * dt * (0.4 + s.z) * clamp(s.y, 0.0, 1.5));
    s.z -= bn; s.y += p.k3.y * bn; s.x += p.k3.z * bn; s.w = bn / dt;
  }
  let coolK = select(1.0, 1.0 - min(s.z * 4.0, 0.9), p.k4.w > 0.5);
  s.y = min(s.y * exp(-p.k2.y * coolK * dt), select(4.0, 1.2, p.k4.w > 0.5));
  s.x = s.x * exp(-p.k2.x * dt);
  s.z = s.z * exp(-2.0 * dt);
  let edge = min(min(f32(c.x), f32(n.x - 1 - c.x)), min(min(f32(c.z), f32(n.z - 1 - c.z)), f32(n.y - 1 - c.y)));
  if (edge < 4.0) { s *= 0.75 + 0.06 * edge; }
  if (solid(c)) { s = vec4f(0.0); }
  sOut[i] = max(s, vec4f(0.0));`),

  div: SIMU + `
@group(0) @binding(1) var<storage, read> v: array<vec4f>;
@group(0) @binding(2) var<storage, read> sc: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> dv: array<f32>;` + MAIN(`
  let d = 0.5 * ((v[I(c + ${X})].x - v[I(c - ${X})].x) + (v[I(c + ${Y})].y - v[I(c - ${Y})].y) + (v[I(c + ${Z})].z - v[I(c - ${Z})].z));
  dv[i] = d - p.k3.w * sc[i].w;`),

  jac: SIMU + `
@group(0) @binding(1) var<storage, read> pin: array<f32>;
@group(0) @binding(2) var<storage, read> dv: array<f32>;
@group(0) @binding(3) var<storage, read_write> pout: array<f32>;` + MAIN(`
  if (c.y == i32(p.n.y) - 1) { pout[i] = 0.0; return; }
  let s = pin[I(c + ${X})] + pin[I(c - ${X})] + pin[I(c + ${Y})] + pin[I(c - ${Y})] + pin[I(c + ${Z})] + pin[I(c - ${Z})];
  pout[i] = (s - dv[i]) / 6.0;`),

  proj: SIMU + MASK + `
@group(0) @binding(1) var<storage, read_write> v: array<vec4f>;
@group(0) @binding(2) var<storage, read> pr: array<f32>;` + MAIN(`
  let n = vec3i(p.n.xyz);
  let gp = 0.5 * vec3f(pr[I(c + ${X})] - pr[I(c - ${X})], pr[I(c + ${Y})] - pr[I(c - ${Y})], pr[I(c + ${Z})] - pr[I(c - ${Z})]);
  var vel = v[i].xyz - gp;
  if ${WALL} { vel = vec3f(0.0); }
  v[i] = vec4f(vel, 0.0);`),
};


export const DRAW = `
struct R { eye: vec4f, ctr: vec4f, right: vec4f, up: vec4f, box: vec4f, n: vec4u, look: vec4f, light: vec4f, fpos: vec4f };
@group(0) @binding(0) var<uniform> r: R;
@group(0) @binding(1) var<storage, read> sc: array<vec4f>;
@group(0) @binding(2) var<uniform> lut: array<vec4f, 64>;
fn lutAt(i: u32) -> f32 { return lut[i >> 2u][i & 3u]; }
fn mistOf(f: f32) -> f32 {
  if (r.box.w > 1.5) { return smoothstep(0.0, 1.0, f) * 0.6 + 0.4 * f; }          // smoke: what there is; steam: what condenses
  let x = clamp(f, 0.0, 1.0) * 255.0; let i = u32(min(floor(x), 254.0)); return mix(lutAt(i), lutAt(i + 1u), x - f32(i));
}
fn I(c: vec3i) -> u32 { let n = vec3i(r.n.xyz); let q = clamp(c, vec3i(0), n - vec3i(1)); return u32(q.x + n.x * (q.y + n.y * q.z)); }
${samp('ss', 'sc')}
${HASH}
struct V { @builtin(position) pos: vec4f, @location(0) uv: vec2f };
@vertex fn vs(@builtin(vertex_index) k: u32) -> V {
  let p = vec2f(f32((k << 1u) & 2u), f32(k & 2u)) * 2.0 - 1.0; return V(vec4f(p, 0.0, 1.0), p);
}
fn hc() -> f32 { return r.box.x / f32(r.n.x); }
fn togrid(q: vec3f) -> vec3f { return vec3f(q.x / hc() + 0.5 * f32(r.n.x), q.y / hc(), q.z / hc() + 0.5 * f32(r.n.z)); }
fn dens(g: vec3f) -> vec4f {
  let t = r.eye.w;
  let d = vec3f(vnoise(g * 0.31 + vec3f(0.0, -t * 0.9, 0.0)), vnoise(g * 0.31 + vec3f(17.3, -t * 0.9, 5.1)), vnoise(g * 0.31 + vec3f(3.7, -t * 0.9, 29.4))) - 0.5;
  let d2 = vec3f(vnoise(g * 0.83 + vec3f(1.0, -t * 2.1, 0.0)), vnoise(g * 0.83 + vec3f(9.3, -t * 2.1, 2.1)), vnoise(g * 0.83 + vec3f(5.7, -t * 2.1, 13.4))) - 0.5;
  return ss(g + d * 1.6 + d2 * 0.6);
}
fn blackbody(tk: f32) -> vec3f {
  let t = tk / 100.0;
  let g = clamp(0.39008157876 * log(t) - 0.63184144378, 0.0, 1.0);
  var b = 0.0; if (t > 19.0) { b = clamp(0.54320678911 * log(t - 10.0) - 1.19625408914, 0.0, 1.0); }
  return pow(vec3f(1.0, g, b), vec3f(2.2));
}
fn hg(c: f32, g: f32) -> f32 { let g2 = g * g; return (1.0 - g2) / (12.566 * pow(1.0 + g2 - 2.0 * g * c, 1.5)); }
fn aces(x: vec3f) -> vec3f { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), vec3f(0.0), vec3f(1.0)); }
@fragment fn fs(v: V) -> @location(0) vec4f {
  let ro = r.eye.xyz;
  let rd = normalize(r.ctr.xyz + v.uv.x * r.right.xyz + v.uv.y * r.up.xyz - ro);
  let bmin = vec3f(-0.5 * r.box.x, 0.0, -0.5 * r.box.z); let bmax = vec3f(0.5 * r.box.x, r.box.y, 0.5 * r.box.z);
  let inv = 1.0 / rd; let t0s = (bmin - ro) * inv; let t1s = (bmax - ro) * inv;
  let a = max(max(max(min(t0s.x, t1s.x), min(t0s.y, t1s.y)), min(t0s.z, t1s.z)), 0.0);
  let b = min(min(max(t0s.x, t1s.x), max(t0s.y, t1s.y)), max(t0s.z, t1s.z));
  if (b <= a) { return vec4f(0.0); }
  let fire = r.box.w > 0.5 && r.box.w < 1.5; let smoke = r.box.w > 1.5;
  let STEPS = i32(r.n.w);
  let dt = (b - a) / f32(STEPS);
  let jit = fract(sin(dot(v.pos.xy, vec2f(12.9898, 78.233))) * 43758.5453 + r.eye.w * 0.61803);
  var tr = 1.0; var acc = vec3f(0.0);
  let L = normalize(r.light.xyz); let cth = dot(rd, L);
  let phs = (0.8 * hg(cth, 0.6) + 0.2 * hg(cth, -0.2)) * 12.566;
  let tint = select(vec3f(1.0, 0.985, 0.96), vec3f(0.60, 0.64, 0.70), smoke);
  let amb = vec3f(0.42, 0.43, 0.46);
  for (var k = 0; k < STEPS; k++) {
    let g = togrid(ro + rd * (a + (f32(k) + jit) * dt));
    let pre = ss(g);
    if (pre.x + pre.y < 0.001) { continue; }
    let s = dens(g);
    if (fire) {
      let ext = s.x * r.look.x * dt * smoothstep(0.55, 0.25, s.y);
      let tk = 293.0 + 1600.0 * s.y;
      var em = blackbody(tk) * pow(tk / 1500.0, 4.0) * smoothstep(850.0, 1150.0, tk) * r.look.y * 60.0 * (0.12 + 6.0 * s.x);
      em += vec3f(0.08, 0.22, 1.0) * s.w * r.look.z * 0.25 * smoothstep(0.1, 0.6, s.z + 0.2);
      acc += tr * (em * dt * r.look.w + (1.0 - exp(-ext)) * amb * 0.35);
      tr *= exp(-ext);
    } else {
      let mist = mistOf(s.x);
      if (mist < 0.003) { continue; }
      var sh = 0.0;
      for (var j = 1; j <= 4; j++) { sh += mistOf(ss(g + L * f32(j) * 3.0).x); }
      let od = sh * r.look.x * 3.0 * hc();
      let lit = tint * (r.light.w * (phs * exp(-od) + 0.35 * exp(-od * 0.3)) * 0.5 + amb);
      let ab = 1.0 - exp(-mist * r.look.x * dt);
      acc += tr * ab * lit; tr *= 1.0 - ab;
    }
    if (tr < 0.01) { break; }
  }
  var col = aces(acc); let m = max(col.x, max(col.y, col.z));
  // fade at the box's own edges is in the simulation (edge < 4 cells); premultiplied, as the canvas wants it
  return vec4f(pow(col, vec3f(1.0 / 2.2)), clamp(max(1.0 - tr, pow(m, 1.0 / 2.2)), 0.0, 1.0));
}`;
