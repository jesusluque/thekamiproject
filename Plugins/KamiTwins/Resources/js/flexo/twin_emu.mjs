// Copyright (c) 2026 Archetype contributors.
//
// Emulated-SoC runtime extension for flexo twins (SPEC "Emulated SoC", twin:emulator). A twin whose real object runs
// code (a game console) keeps its own logic in twin:script (power, boot, battery, sound fallback, the frame-sync
// states) and declares a CPU core the runtime provides:
//     twin:emulator          "gboy.ts@d0864ecb"    the core and its pinned revision (vendor/gboy-ts, MIT)
//     twin:emulator:target   "dmg"                 the machine
//     twin:emulator:sync     JSON frame-sync rule (below)
// The core is NOT in the script (the whitelist forbids it and it is not twin logic): the runtime loads the bundle
// vendor/gboy-ts/dist/gboy.bundle.mjs and steps it from the twin's states once per twin frame:
//     sync = {emu_api, run, epoch, frames, joypad: {Button: control}, rom: {port, seated}, framebuffer: {effect, width,
//             height, shades, palette}, audio: {source, rate, channels}, off}
//   - `run` (state > 0.5): the core runs; else it is blanked (off means off: the LCD shows nothing).
//   - `epoch` (state): a change = power-on reset of the core (battery-backed cartridge RAM survives, as on the real Pak).
//   - `frames` (state): emulated frames due since the reset; the core runs whole frames (70 224 T-cycles) up to it.
//   - joypad: each Button follows its control (> 0.5 pressed), sampled once per twin frame before the frames run.
// The core is deterministic: the same ROM, states and controls give the same framebuffer in every runtime (Python
// reaches this file through `node tools/twin_emu.mjs --serve`, tools/twin_emu.py).
//
// The core part (EmuCore, sha256, shades) uses no Node API. Under Node this file is also a JSON-lines service:
//     node tools/twin_emu.mjs --serve          one request per line on stdin, one reply per line on stdout
//     node tools/twin_emu.mjs --golden FILE    checks an emu_golden.json (prints a JSON report, exit 1 on mismatch)
// Requests: {op: "new", id, sync}, {op: "insert", id, rom (path), sha256?}, {op: "eject", id},
//   {op: "sync", id, S: {state: v}, C: {control: v}}, {op: "frame", id, png?: bool}, {op: "audio", id, max?},
//   {op: "save", id}, {op: "load", id, state (base64)}, {op: "replay", rom, input: [[frame, joy]], frames},
//   {op: "drop", id}, {op: "info", id}

import { Emulator, Button } from "../vendor/gboy-ts/dist/gboy.bundle.mjs";

export const EMULATOR = "gboy.ts@d0864ecb";
export const TARGET = "dmg";
export const EMU_API = 0;
export const W = 160, H = 144;
export const FRAME_HZ = 4194304 / 70224;           // 59.7275 Hz
// joypad bit order of the twin's `joy` state and of the input logs: R L U D A B SELECT START
export const BITS = ["Right", "Left", "Up", "Down", "A", "B", "Select", "Start"];

// ---------------------------------------------------------------- sha256 (pure JS, for any host)
const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01,
  0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc,
  0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
  0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08,
  0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2]);

/** Hex SHA-256 of a Uint8Array. */
export function sha256(bytes) {
  const n = bytes.length, total = ((n + 9 + 63) >> 6) << 6;
  const m = new Uint8Array(total);
  m.set(bytes);
  m[n] = 0x80;
  const bits = n * 8;
  const dv = new DataView(m.buffer);
  dv.setUint32(total - 4, bits >>> 0);
  dv.setUint32(total - 8, Math.floor(bits / 4294967296));
  const h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const w = new Uint32Array(64);
  const r = (x, k) => (x >>> k) | (x << (32 - k));
  for (let o = 0; o < total; o += 64) {
    for (let i = 0; i < 16; i++) { w[i] = dv.getUint32(o + 4 * i); }
    for (let i = 16; i < 64; i++) {
      const s0 = r(w[i - 15], 7) ^ r(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = r(w[i - 2], 17) ^ r(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i++) {
      const t1 = (hh + (r(e, 6) ^ r(e, 11) ^ r(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
      const t2 = ((r(a, 2) ^ r(a, 13) ^ r(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      hh = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    h[0] += a; h[1] += b; h[2] += c; h[3] += d; h[4] += e; h[5] += f; h[6] += g; h[7] += hh;
  }
  return Array.from(h, (x) => x.toString(16).padStart(8, "0")).join("");
}

// ---------------------------------------------------------------- framebuffer helpers
const SHADE_OF = new Map([[255, 0], [192, 1], [96, 2], [0, 3]]);

/** RGBA (gboy.ts greys 255 / 192 / 96 / 0) -> shade indices 0 (lightest) .. 3 (darkest). */
export function shades(rgba) {
  const out = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) { const v = SHADE_OF.get(rgba[4 * i]); out[i] = v === undefined ? 0 : v; }
  return out;
}

/** The LCD colours of shade k at darkness x (the twin's `lcd_dark`, the effect value): the twin's own STN model,
 * rgb = lcd * (1 - 0.82 * x * k / 3) (fab/handmade/gameboy_dmg01: pixel darkness 0.82 at full drive). */
export function palette(lcdHex, x) {
  const c = [1, 3, 5].map((i) => parseInt(lcdHex.slice(i, i + 2), 16));
  return [0, 1, 2, 3].map((k) => c.map((v) => Math.round(v * (1 - 0.82 * x * k / 3))));
}

/** shade indices -> RGB bytes with a 4-entry palette [[r, g, b] x 4]. */
export function colourise(idx, pal) {
  const out = new Uint8Array(W * H * 3);
  for (let i = 0; i < W * H; i++) { const p = pal[idx[i]]; out[3 * i] = p[0]; out[3 * i + 1] = p[1]; out[3 * i + 2] = p[2]; }
  return out;
}

// ---------------------------------------------------------------- the core, driven by twin states
export class EmuCore {
  constructor(sync) {
    this.sync = sync || {};
    this.rom = null; this.romSha = null; this.emu = null; this.sram = null;
    this.epoch = null; this.done = 0; this.blank = true; this.joy = 0; this.log = [];
    this.audioOn = true;
  }

  insert(romBytes, sha) {
    const h = sha256(romBytes);
    if (sha && sha !== h) { throw new Error(`ROM sha256 ${h} does not match the payload ${sha}`); }
    if (this.romSha !== h) { this.rom = romBytes; this.romSha = h; this.emu = null; this.sram = null; this.epoch = null; }
    return h;
  }

  eject() { this.saveRam(); this.rom = null; this.romSha = null; this.emu = null; this.blank = true; this.epoch = null; }

  saveRam() {
    if (this.emu && this.emu.cartridge && this.emu.cartridge.ram && this.emu.cartridge.ram.length) {
      this.sram = Uint8Array.from(this.emu.cartridge.ram);
    }
  }

  powerOn() {
    this.saveRam();
    this.emu = new Emulator(this.rom);
    this.emu.setAudioOutputEnabled(this.audioOn);
    if (this.sram && this.emu.cartridge.ram && this.emu.cartridge.ram.length === this.sram.length) {
      this.emu.cartridge.ram.set(this.sram);            // battery-backed save RAM survives a power cycle
    }
    this.done = 0; this.joy = 0; this.log = [];
  }

  setJoy(bits) {
    if (bits === this.joy) { return; }
    for (let b = 0; b < 8; b++) {
      const was = (this.joy >> b) & 1, now = (bits >> b) & 1;
      if (was !== now) { now ? this.emu.pressButton(Button[BITS[b]]) : this.emu.releaseButton(Button[BITS[b]]); }
    }
    this.joy = bits;
    this.log.push([this.done, bits]);
  }

  joyFrom(C) {
    const jp = this.sync.joypad || {};
    let bits = 0;
    BITS.forEach((name, b) => { if (jp[name] && Number(C[jp[name]]) > 0.5) { bits |= 1 << b; } });
    return bits;
  }

  /** One twin frame: S = the twin's states, C = its controls. Returns {run, frames, ran}. */
  step(S, C) {
    const sy = this.sync;
    const run = this.rom !== null && Number(S[sy.run || "emu_run"]) > 0.5;
    if (!run) {
      if (!this.blank) { this.saveRam(); }
      this.blank = true;
      return { run: false, frames: this.done, ran: 0 };
    }
    const ep = Number(S[sy.epoch || "emu_epoch"]);
    if (this.emu === null || ep !== this.epoch) { this.epoch = ep; this.powerOn(); }
    this.blank = false;
    const target = Math.floor(Number(S[sy.frames || "emu_frames"]));
    this.setJoy(this.joyFrom(C));
    let ran = 0;
    while (this.done < target) { this.emu.runFrame(); this.done += 1; ran += 1; }
    // the APU's samples of this twin frame: their RMS is fed back to the script (controls["emu.audio_level"]);
    // the last ~0.5 s are kept for the `audio` request (a player's `stream` source)
    const a = this.emu.consumeAudioSamples();
    let sum = 0;
    for (let i = 0; i < a.length; i++) { sum += a[i] * a[i]; }
    const rms = a.length ? Math.sqrt(sum / a.length) : 0;
    this.ring = this.ring || [];
    this.ring.push(a);
    while (this.ring.length > 15) { this.ring.shift(); }
    return { run: true, frames: this.done, ran, rms };
  }

  /** {blank, frames, rgba_sha256, shades (Uint8Array)}; a blank LCD (off) has no picture. */
  frame() {
    if (this.blank || !this.emu) { return { blank: true, frames: this.done, rgba_sha256: null, shades: null }; }
    const fb = this.emu.getFramebuffer();
    return { blank: false, frames: this.done, rgba_sha256: sha256(fb), shades: shades(fb), rgba: fb };
  }

  /** The APU's most recent samples (interleaved stereo, -1..1), oldest first, up to `max` frames. */
  audio(max) {
    if (!this.emu || this.blank) { return { rate: 48000, channels: 2, samples: new Float32Array(0) }; }
    const parts = this.ring || [];
    let n = parts.reduce((k, p) => k + p.length, 0);
    const out = new Float32Array(n);
    let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
    const lim = max ? 2 * max : out.length;
    return { rate: this.emu.getAudioSampleRate(), channels: 2, samples: out.subarray(Math.max(0, out.length - lim)) };
  }

  save() {
    if (!this.emu) { throw new Error("nothing to save: the core is not running"); }
    const st = this.emu.serialize();
    return { core: st, done: this.done, epoch: this.epoch, joy: this.joy, rom_sha256: this.romSha };
  }

  load(s) {
    if (!this.rom) { throw new Error("no cartridge inserted"); }
    if (s.rom_sha256 !== this.romSha) { throw new Error("the saved state is for another ROM"); }
    this.emu = Emulator.deserialize(this.rom, s.core);
    this.emu.setAudioOutputEnabled(this.audioOn);
    this.done = s.done; this.epoch = s.epoch; this.joy = s.joy; this.blank = false;
  }
}

/** Run a ROM straight on the core: input = [[frame, joy bits], ...] (the joypad from that frame on), frames = total.
 * The parity reference of emu_golden.json: no twin, no states. */
export function replay(romBytes, input, frames) {
  const core = new EmuCore({});
  core.insert(romBytes);
  core.powerOn();
  core.blank = false;
  const ev = [...(input || [])].sort((a, b) => a[0] - b[0]);
  let k = 0;
  while (core.done < frames) {
    while (k < ev.length && ev[k][0] <= core.done) { core.setJoy(ev[k][1]); k += 1; }
    core.emu.runFrame();
    core.done += 1;
  }
  return core.frame();
}

// ---------------------------------------------------------------- PNG (RGB, 8 bit) for screenshots
const CRC = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) { c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; } return c; });
function crc32(b) { let c = -1; for (const x of b) { c = CRC[(c ^ x) & 255] ^ (c >>> 8); } return (c ^ -1) >>> 0; }

/** PNG bytes of an RGB buffer, `scale` x nearest-neighbour; deflate is the host's (Node zlib), passed in. */
export function png(rgb, w, h, deflate, scale = 1) {
  const s = Math.max(1, scale | 0), W2 = w * s, H2 = h * s;
  const raw = new Uint8Array(H2 * (W2 * 3 + 1));
  for (let y = 0; y < H2; y++) {
    const row = y * (W2 * 3 + 1);
    for (let x = 0; x < W2; x++) {
      const si = 3 * (Math.floor(y / s) * w + Math.floor(x / s));
      raw[row + 1 + 3 * x] = rgb[si]; raw[row + 2 + 3 * x] = rgb[si + 1]; raw[row + 3 + 3 * x] = rgb[si + 2];
    }
  }
  const chunk = (t, d) => {
    const b = new Uint8Array(12 + d.length), v = new DataView(b.buffer);
    v.setUint32(0, d.length); for (let i = 0; i < 4; i++) { b[4 + i] = t.charCodeAt(i); }
    b.set(d, 8); v.setUint32(8 + d.length, crc32(b.subarray(4, 8 + d.length)));
    return b;
  };
  const ih = new Uint8Array(13), iv = new DataView(ih.buffer);
  iv.setUint32(0, W2); iv.setUint32(4, H2); ih[8] = 8; ih[9] = 2;
  const parts = [Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ih), chunk("IDAT", deflate(raw)),
    chunk("IEND", new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
  let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

// ---------------------------------------------------------------- Node: the service and the golden check
const isMain = typeof process !== "undefined" && process.argv && process.argv[1]
  && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isMain) {
  const fs = await import("node:fs");
  const path = await import("node:path");
  const zlib = await import("node:zlib");
  const b64 = (u8) => Buffer.from(u8.buffer, u8.byteOffset, u8.byteLength).toString("base64");
  const romCache = new Map();
  const readRom = (p) => { if (!romCache.has(p)) { romCache.set(p, new Uint8Array(fs.readFileSync(p))); } return romCache.get(p); };

  if (process.argv.includes("--golden")) {
    const gp = process.argv[process.argv.indexOf("--golden") + 1];
    const g = JSON.parse(fs.readFileSync(gp, "utf8"));
    const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
    const romFile = g.package ? path.join(root, "package", g.package, g.rom) : path.resolve(path.dirname(gp), g.rom);
    const rom = readRom(romFile);
    const rep = { file: gp, emulator: EMULATOR, rom_sha256: sha256(rom), entries: [], ok: true };
    if (g.rom_sha256 && g.rom_sha256 !== rep.rom_sha256) { rep.ok = false; rep.error = "ROM sha256 mismatch"; }
    for (const e of g.entries || []) {
      if (!e.input) { continue; }
      const f = replay(rom, e.input, e.frames);
      const ok = f.rgba_sha256 === e.rgba_sha256;
      rep.entries.push({ id: e.id, frames: e.frames, rgba_sha256: f.rgba_sha256, ok });
      rep.ok = rep.ok && ok;
    }
    process.stdout.write(JSON.stringify(rep) + "\n");
    process.exit(rep.ok ? 0 : 1);
  }

  if (process.argv.includes("--serve")) {
    const readline = await import("node:readline");
    const cores = new Map();
    const get = (id) => { const c = cores.get(id); if (!c) { throw new Error(`no emulator ${id}`); } return c; };
    const rl = readline.createInterface({ input: process.stdin, terminal: false });
    rl.on("line", (line) => {
      if (!line.trim()) { return; }
      let out;
      try {
        const r = JSON.parse(line);
        const id = String(r.id === undefined ? "emu" : r.id);
        if (r.op === "new") { cores.set(id, new EmuCore(r.sync || {})); out = { ok: true, emulator: EMULATOR }; }
        else if (r.op === "insert") { out = { ok: true, rom_sha256: get(id).insert(readRom(r.rom), r.sha256) }; }
        else if (r.op === "eject") { get(id).eject(); out = { ok: true }; }
        else if (r.op === "reset") { const c = get(id); c.saveRam(); c.emu = null; c.epoch = null; c.blank = true; out = { ok: true }; }
        else if (r.op === "sync") {
          const c = get(id);
          const res = [];
          for (const f of r.frames || [{ S: r.S, C: r.C }]) { res.push(c.step(f.S, f.C)); }
          const fr = c.frame();
          out = { ok: true, ...res[res.length - 1], blank: fr.blank, rgba_sha256: fr.rgba_sha256 };
          if (res.length > 1) { out.rms_frames = res.map((x) => x.rms || 0); }
        } else if (r.op === "frame") {
          const c = get(id), fr = c.frame();
          out = { ok: true, blank: fr.blank, frames: fr.frames, rgba_sha256: fr.rgba_sha256, log: c.log };
          if (!fr.blank) {
            out.shades = b64(fr.shades);
            if (r.png) {
              const pal = r.palette || palette(r.lcd || "#8a9a2a", r.dark === undefined ? 1 : r.dark);
              out.png = b64(png(colourise(fr.shades, pal), W, H, (d) => zlib.deflateSync(d), r.scale || 1));
            }
          }
        } else if (r.op === "audio") {
          const a = get(id).audio(r.max);
          let peak = 0, sum = 0;
          for (const v of a.samples) { peak = Math.max(peak, Math.abs(v)); sum += v * v; }
          out = { ok: true, rate: a.rate, channels: a.channels, frames: a.samples.length / 2, peak,
            rms: a.samples.length ? Math.sqrt(sum / a.samples.length) : 0, ...(r.samples ? { samples: b64(a.samples) } : {}) };
        } else if (r.op === "save") {
          const s = get(id).save();
          out = { ok: true, state: { ...s, core: b64(s.core) } };
        } else if (r.op === "load") {
          const s = r.state;
          get(id).load({ ...s, core: new Uint8Array(Buffer.from(s.core, "base64")) });
          out = { ok: true };
        } else if (r.op === "replay") {
          const f = replay(readRom(r.rom), r.input || [], r.frames | 0);
          out = { ok: true, frames: f.frames, rgba_sha256: f.rgba_sha256 };
        } else if (r.op === "info") {
          const c = get(id);
          out = { ok: true, emulator: EMULATOR, rom_sha256: c.romSha, frames: c.done, blank: c.blank, epoch: c.epoch, joy: c.joy };
        } else if (r.op === "drop") { cores.delete(id); out = { ok: true }; }
        else { out = { ok: false, error: `unknown op ${JSON.stringify(r.op)}` }; }
      } catch (e) {
        out = { ok: false, error: String(e && e.message ? e.message : e) };
      }
      process.stdout.write(JSON.stringify(out) + "\n");
    });
  }
}
