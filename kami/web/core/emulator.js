// A console that runs its game: a twin that declares `twin:emulator` (SPEC "Emulated SoC") keeps power, boot, battery
// and buttons in its own script and names a CPU core that the runtime provides. Here the Game Boy's (gboy.ts, MIT),
// stepped once per twin frame from the twin's states as kami engine's tools/twin_emu.mjs does it: the same ROM, states
// and buttons give the same picture in both. The ROM is the linked Game Pak's own (its port's `rom`). No DOM.
const BITS = ["Right", "Left", "Up", "Down", "A", "B", "Select", "Start"], SHADE = { 255: 0, 192: 1, 96: 2, 0: 3 };
const CORES = { "gboy.ts@d0864ecb": () => import("./gboy/gboy.js") };

/** What a twin needs before it is stepped: its core (a console), its ROM's bytes (a cartridge). */
export async function loadEmulation(B, base) {
  const out = {};
  const d = B.emulator;
  if (d && CORES[d.core]) out.core = await CORES[d.core]();
  for (const p of Object.values(B.ports || {})) {
    if (!p.rom?.path) continue;
    const r = await fetch(base + p.rom.path);
    if (r.ok) out.rom = { id: p.rom.sha256 || base + p.rom.path, bytes: new Uint8Array(await r.arrayBuffer()) };
  }
  return out.core || out.rom ? out : null;
}

export class Emulated {
  constructor(core, sync) { this.M = core; this.sync = sync; this.reset(); }
  reset() { this.emu = null; this.rom = null; this.sram = null; this.epoch = null; this.done = 0; this.joy = 0; this.picture = null; this.level = 0; }
  keep() { const r = this.emu?.cartridge?.ram; if (r?.length) this.sram = Uint8Array.from(r); }
  powerOn() {
    this.keep();
    this.emu = new this.M.Emulator(this.rom.bytes);
    this.emu.setAudioOutputEnabled(true);       // its loudness goes back to the console (battery, speaker, headphones)
    const r = this.emu.cartridge.ram; if (this.sram && r?.length === this.sram.length) r.set(this.sram);     // the Pak's battery keeps its memory
    this.done = 0; this.joy = 0;
  }
  /** One twin frame. rom: the seated Game Pak's {id, bytes} or null; S, C: the twin's states and controls. */
  step(rom, S, C) {
    if ((rom?.id ?? null) !== (this.rom?.id ?? null)) { this.keep(); this.rom = rom; this.emu = null; this.sram = null; this.epoch = null; }
    const y = this.sync;
    if (!this.rom || !(Number(S[y.run]) > 0.5)) { if (this.picture) this.keep(); this.picture = null; this.level = 0; this.audio = null; return; }
    const ep = Number(S[y.epoch]);
    if (!this.emu || ep !== this.epoch) { this.epoch = ep; this.powerOn(); }
    let bits = 0; BITS.forEach((n, b) => { if (Number(C[y.joypad?.[n]]) > 0.5) bits |= 1 << b; });
    BITS.forEach((n, b) => { if ((bits ^ this.joy) >> b & 1) this.emu[bits >> b & 1 ? "pressButton" : "releaseButton"](this.M.Button[n]); });
    this.joy = bits;
    const to = Math.floor(Number(S[y.frames])); let ran = 0;
    while (this.done < to) { this.emu.runFrame(); this.done++; ran++; }
    const a = this.audio = this.emu.consumeAudioSamples(); let q = 0;      // the samples of this frame (core/sound.js plays them)
    this.rate = this.emu.getAudioSampleRate(); for (let i = 0; i < a.length; i++) q += a[i] * a[i];
    this.level = Math.min(1, 4 * (a.length ? Math.sqrt(q / a.length) : 0));
    if (ran || !this.picture) this.picture = pack(this.emu.getFramebuffer());
  }
}

/** The four shades of a 160 x 144 picture, two bits each (a frame of the history is 5760 bytes). */
function pack(rgba) { const n = rgba.length >> 2, out = new Uint8Array(n >> 2); for (let i = 0; i < n; i++) out[i >> 2] |= (SHADE[rgba[4 * i]] ?? 0) << 2 * (i & 3); return out; }

/** The picture in the LCD's own colours (declared palette rule: base x (1 - 0.82 x value x k / 3)), RGBA, first row at the bottom. */
export function lcd(packed, value, base, out) {
  const c = [1, 3, 5].map((i) => parseInt(base.slice(i, i + 2), 16)), W = 160, H = 144;
  const pal = [0, 1, 2, 3].map((k) => c.map((v) => Math.round(v * (1 - 0.82 * Math.min(1, value) * k / 3))));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, p = pal[packed[i >> 2] >> 2 * (i & 3) & 3], o = 4 * ((H - 1 - y) * W + x);
    out[o] = p[0]; out[o + 1] = p[1]; out[o + 2] = p[2]; out[o + 3] = 255;
  }
}
