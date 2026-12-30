// Headless Chrome on kami's page, and mp4 encoding of page screenshots (ffmpeg).
import fs from "node:fs";
import path from "node:path";
import { spawn, execFile } from "node:child_process";
import puppeteer from "puppeteer-core";
import { PORT, CHROME, TELEGRAM } from "./config.mjs";

/** kami's server on PORT, started in this process when nothing answers there. */
export async function ensureServer() {
  try { await fetch(`http://127.0.0.1:${PORT}/api/twins`); return; } catch { /* start it here */ }
  const { start } = await import("../server.mjs");
  await start(PORT);
}

/** A headless page on kami's app; query e.g. "headless=1&w=1280&h=720" or "ids=atari_2600". */
export async function openPage(query, { width = 1280, height = 720, onError = () => {} } = {}) {
  await ensureServer();
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, protocolTimeout: 1800000,
    args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist", "--enable-unsafe-webgpu"] });
  const page = await browser.newPage();
  await page.setViewport({ width, height });
  page.on("pageerror", (e) => onError(e.message));
  await page.goto(`http://127.0.0.1:${PORT}/?${query}`, { timeout: 0 });
  await page.waitForFunction("window.kami && window.kami.ready", { timeout: 0, polling: 300 });
  return { browser, page };
}

/** An mp4 writer fed with JPEG screenshots: {frame(jpg, n), close() -> path}. */
export function mp4(out, fps = 30) {
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const ff = spawn("ffmpeg", ["-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", String(fps), "-c:v", "mjpeg", "-i", "-",
    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "20", "-movflags", "+faststart", out], { stdio: ["pipe", "ignore", "inherit"] });
  let frames = 0;
  return {
    async frame(jpg, n = 1) {
      for (let i = 0; i < n; i++) { frames++; if (!ff.stdin.write(jpg)) await new Promise((r) => ff.stdin.once("drain", r)); }
    },
    async close() { ff.stdin.end(); await new Promise((r) => ff.on("close", r)); return { path: out, frames, seconds: +(frames / fps).toFixed(2) }; },
  };
}

/** Send a file to the user's Telegram (KAMI_TG, default ~/bin/tg). */
export function telegram(file, caption) {
  return new Promise((ok, ko) => execFile(TELEGRAM, ["--from", "kami", "-f", file, caption], (e) => (e ? ko(e) : ok())));
}
