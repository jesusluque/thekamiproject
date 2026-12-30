// The sound of the twins (`twin:sound`, SPEC "Sound"): each source's freq, level_db and on are expressions over the
// object's states, evaluated once per frame of the world, and played here with Web Audio: waves with their partials,
// noise bands, and the samples of an emulated console. Nothing is recorded: a sound exists because the object's logic
// makes it, so off means off.
import { compileExpr } from "./expr.js";

const LAG = 0.07;                    // seconds between a frame and its sound: frames arrive unevenly
/** dB SPL at 1 m -> gain. 94 dB is -16 dBFS; below that the scale is halved, or a watch could not be heard next to a drum. */
export const gainOf = (db) => (Number.isFinite(db) ? Math.min(10 ** ((-16 + (db > 94 ? db - 94 : (db - 94) * 0.5)) / 20), 0.9) * Math.min(1, 10 ** ((db - 12) / 20)) : 0);

/** The sources a twin declares, compiled ([] when it is silent). */
export function compileSound(decl) {
  const out = [];
  for (const s of decl?.sources || []) {
    try { out.push({ ...s, f: compileExpr(String(s.freq)), l: compileExpr(String(s.level_db)), o: compileExpr(String(s.on)) }); }
    catch (e) { console.warn(`twin:sound ${s.id}: ${e.message}`); }
  }
  return out;
}
/** One frame: [{id, on, freq, level}] (a source that cannot be evaluated is silent). */
export function soundFrame(sources, S) {
  const out = sources.map((s) => { try { return { id: s.id, on: s.o(S) > 0.5, freq: s.f(S), level: s.l(S) }; } catch { return { id: s.id, on: false, freq: 0, level: -Infinity }; } });
  const muted = new Set(sources.flatMap((s, i) => (s.wave === "stream" && out[i].on && s.playing !== false ? s.mutes || [] : [])));
  for (const r of out) if (muted.has(r.id)) r.on = false;
  return out;
}

export class Sound {
  /** place(session, prim path) -> {pan: -1..1, near: gain} where the source is seen from. */
  constructor(world, place = () => ({ pan: 0, near: 1 })) {
    this.world = world; this.place = place; this.on = true; this.volume = 0.8; this.voices = new Map(); this.src = new WeakMap(); this.anchor = null;
    world.onFrame = (list) => this.frame(list);
  }
  sources(s) { let q = this.src.get(s); if (!q) this.src.set(s, (q = compileSound(s.tw.B.sound))); return q; }
  has(s) { return !!s && this.sources(s).length > 0; }
  /** Browsers start audio only from a person's touch: called from the first one. */
  start() {
    if (!this.on) return;
    if (!this.ctx) {
      const A = globalThis.AudioContext || globalThis.webkitAudioContext; if (!A) return;
      const c = this.ctx = new A({ latencyHint: "interactive" });
      this.out = c.createGain(); this.out.gain.value = this.volume;
      const lim = c.createDynamicsCompressor(); lim.threshold.value = -8; lim.ratio.value = 12; lim.attack.value = 0.002; lim.release.value = 0.12;
      this.out.connect(lim).connect(c.destination);
      this.noise = { noise: noiseBuffer(c, false), pink: noiseBuffer(c, true) };
    }
    if (this.ctx.state !== "running") this.ctx.resume();
  }
  setOn(on) { this.on = !!on; if (on) this.start(); else this.quiet(); }
  setVolume(v) { this.volume = v; if (this.ctx) this.out.gain.setTargetAtTime(v, this.ctx.currentTime, 0.02); }
  /** Everything silent now (paused, looking at the past, objects gone). */
  quiet() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    for (const v of this.voices.values()) this.free(v, t, 0.02);
    this.voices.clear(); this.anchor = null;
  }
  /** The world stands still (paused, a past frame, an agent stepping it): nothing keeps sounding. */
  idle() { if (this.voices.size && this.ctx.currentTime > (this.last || 0) + 0.25) this.quiet(); }
  /** After each frame of the world: its sound, at its own moment. */
  frame(list) {
    const c = this.ctx;
    if (!c || !this.on || c.state !== "running" || !this.live) return;
    const w = this.world, sp = this.speed || 1;
    let at = this.anchor ? this.anchor.at + (w.t - this.anchor.t) / sp : 0;
    if (at < c.currentTime + 0.005 || at > c.currentTime + 0.4) { at = c.currentTime + LAG; this.anchor = { at, t: w.t }; }     // late or far ahead (the clock was changed): from here
    this.last = at;
    const seen = new Set();
    for (const s of list) {
      const src = this.sources(s); if (!src.length) continue;
      const S = s.tw.S;
      for (const q of src) if (q.wave === "stream") q.playing = !!s.emu?.audio?.length;
      soundFrame(src, S).forEach((r, i) => {
        const k = `${s.id}/${r.id}`, q = src[i]; let v = this.voices.get(k);
        seen.add(k);
        if (r.on && !v) { v = this.voice(s, q); if (v) this.voices.set(k, v); }
        if (!v) return;
        const g = r.on ? gainOf(r.level) : 0;
        if (r.on && (v.n++ % 6 === 0)) { const p = this.place(s, q.pos); v.pan.pan.setTargetAtTime(p.pan, at, 0.05); v.near.gain.setTargetAtTime(p.near, at, 0.05); }
        if (q.wave === "stream") { if (r.on) this.stream(v, s.emu, at); v.level.gain.setTargetAtTime(g * 3, at, 0.01); return; }
        if (r.on) { v.level.gain.setTargetAtTime(g, at, v.up ? 0.008 : 0.0005); if (Math.abs(r.freq - v.f) > 1e-6 * v.f) { v.tune(r.freq, at); v.f = r.freq; } }
        if (r.on !== v.up) { v.up = r.on; envelope(v, q.env || {}, r.on, at); v.end = r.on ? Infinity : at + 6 * Math.max(q.env?.r ?? 0.02, 0.01); }
        if (!r.on && at > v.end) { this.free(v, at, 0.01); this.voices.delete(k); }
      });
    }
    for (const [k, v] of this.voices) if (!seen.has(k)) { this.free(v, at, 0.02); this.voices.delete(k); }
  }
  voice(s, q) {
    const c = this.ctx, env = c.createGain(), level = c.createGain(), near = c.createGain(), pan = c.createStereoPanner(), nodes = [];
    env.gain.value = q.wave === "stream" ? 1 : 0; level.gain.value = 0;
    env.connect(level).connect(near).connect(pan).connect(this.out);
    const v = { env, level, near, pan, nodes, up: false, n: 0, f: 1, end: Infinity, next: 0, tune() {} };
    if (q.wave === "noise" || q.wave === "pink") {
      const b = c.createBufferSource(), bp = c.createBiquadFilter(); b.buffer = this.noise[q.wave]; b.loop = true;
      bp.type = "bandpass"; bp.Q.value = q.wave === "pink" ? 0.5 : 0.8;        // freq is the middle of its band
      b.connect(bp).connect(env); b.start(0, Math.random() * 1.5); nodes.push(b);
      v.tune = (f, t) => bp.frequency.setTargetAtTime(Math.min(Math.max(f < 30 ? 1500 : f, 30), 18000), t, 0.005);
    } else if (q.wave !== "stream") {
      const T = { sine: "sine", square: "square", saw: "sawtooth", triangle: "triangle" }[q.wave]; if (!T) return null;
      const P = [[1, 0], ...(q.partials || [])], sum = 1 / Math.sqrt(P.reduce((a, [, d]) => a + 10 ** (d / 10), 0)), os = [];
      for (const [r, d] of P) {
        const o = c.createOscillator(), g = c.createGain(); o.type = T; g.gain.value = sum * 10 ** (d / 20);
        o.connect(g).connect(env); o.start(); nodes.push(o); os.push([o, r]);
      }
      v.tune = (f, t) => { for (const [o, r] of os) o.frequency.setTargetAtTime(Math.min(Math.max(f * r, 0), 20000), t, 0.003); };
      v.first = os;
    }
    return v;
  }
  /** The console's own samples of this frame, one piece after another. */
  stream(v, emu, at) {
    const a = emu?.audio; if (!a?.length) return;
    const c = this.ctx, n = a.length >> 1, b = c.createBuffer(2, n, emu.rate || 48000), L = b.getChannelData(0), R = b.getChannelData(1);
    for (let i = 0; i < n; i++) { L[i] = a[2 * i]; R[i] = a[2 * i + 1]; }
    if (v.next < c.currentTime + 0.01 || v.next > at + 0.25) v.next = at;
    const s = c.createBufferSource(); s.buffer = b; s.connect(v.env); s.start(v.next); v.next += n / (emu.rate || 48000);
  }
  free(v, t, tau) {
    v.level.gain.cancelScheduledValues(t); v.level.gain.setTargetAtTime(0, t, tau);
    for (const n of v.nodes) try { n.stop(t + 8 * tau); } catch { /* already stopped */ }
    setTimeout(() => v.pan.disconnect(), (t - this.ctx.currentTime + 10 * tau) * 1000 + 50);
  }
}

function envelope(v, e, on, t) {
  const g = v.env.gain, a = Math.max(e.a ?? 0.003, 0.001), d = Math.max(e.d ?? 0.01, 0.001), s = e.s ?? 1, r = Math.max(e.r ?? 0.02, 0.003);
  if (g.cancelAndHoldAtTime) g.cancelAndHoldAtTime(t); else g.cancelScheduledValues(t);
  if (!on) { g.setTargetAtTime(0, t, r / 3); return; }
  g.linearRampToValueAtTime(1, t + a); g.setTargetAtTime(s, t + a, d / 3);
}
/** Two seconds of noise at an RMS near a sine's. */
function noiseBuffer(c, pink) {
  const n = c.sampleRate * 2, b = c.createBuffer(1, n, c.sampleRate), x = b.getChannelData(0); let p = [0, 0, 0], q = 0;
  for (let i = 0; i < n; i++) {
    const w = Math.random() * 2 - 1;
    if (pink) { p[0] = 0.99765 * p[0] + w * 0.099046; p[1] = 0.963 * p[1] + w * 0.2965164; p[2] = 0.57 * p[2] + w * 1.0526913; x[i] = p[0] + p[1] + p[2] + w * 0.1848; } else x[i] = w;
    q += x[i] * x[i];
  }
  const k = 1.6 / Math.sqrt(q / n); for (let i = 0; i < n; i++) x[i] *= k;
  return b;
}
