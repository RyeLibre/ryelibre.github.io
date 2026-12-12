// Renders the splash intro to a small web video (MP4, H.264, square, no audio).
//
//     node tools/export-splash-video.mjs                      # 720x720, 24 fps
//     node tools/export-splash-video.mjs --size 540 --fps 20 --crf 30 --out video/intro-540.mp4
//
// It opens the site's own intro in a hidden Edge/Chrome window in "capture" mode
// (?intro=1&capture=1), steps the intro one frame at a time, takes a screenshot of
// each frame, and has ffmpeg stitch them together. No installs needed beyond
// Node 22+, ffmpeg (PATH or FFMPEG=...) and Edge or Chrome (or CHROME=...).
// Run tools/build-splash-web.mjs first if you changed the photos.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf("--" + name);
  return i === -1 ? fallback : args[i + 1];
};
const SIZE = parseInt(opt("size", "720"), 10);
const FPS = parseInt(opt("fps", "24"), 10);
const CRF = opt("crf", "28");
const OUT = path.resolve(root, opt("out", "video/rye-libre-intro-" + SIZE + ".mp4"));
const FFMPEG = process.env.FFMPEG || "ffmpeg";
const BROWSER_PORT = 9333;

const browserPath = [
  process.env.CHROME,
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
].find((p) => p && fs.existsSync(p));
if (!browserPath) throw new Error("Couldn't find Edge or Chrome. Set the CHROME environment variable to its path.");

const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".gif": "image/gif", ".webp": "image/webp", ".svg": "image/svg+xml", ".json": "application/json" };
const server = http.createServer((req, res) => {
  const u = new URL(req.url, "http://x");
  let p = decodeURIComponent(u.pathname);
  if (p.endsWith("/")) p += "index.html";
  const f = path.join(root, p);
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end("not found"); return; }
  res.writeHead(200, { "Content-Type": types[path.extname(f).toLowerCase()] || "application/octet-stream", "Cache-Control": "no-store" });
  fs.createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const sitePort = server.address().port;

const profile = fs.mkdtempSync(path.join(os.tmpdir(), "splash-profile-"));
const framesDir = fs.mkdtempSync(path.join(os.tmpdir(), "splash-frames-"));
const browser = spawn(browserPath, [
  "--headless=new", "--remote-debugging-port=" + BROWSER_PORT, "--user-data-dir=" + profile,
  "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--hide-scrollbars",
  "--mute-audio", "--force-device-scale-factor=1", "--window-size=" + SIZE + "," + SIZE, "about:blank",
], { stdio: "ignore" });

function cleanup() {
  try { server.close(); } catch {}
  try { spawnSync("taskkill", ["/PID", String(browser.pid), "/T", "/F"], { stdio: "ignore" }); } catch {}
  try { browser.kill(); } catch {}
}
process.on("exit", cleanup);

async function getJson(url, tries = 60) {
  for (let i = 0; i < tries; i++) {
    try { return await (await fetch(url)).json(); } catch { await new Promise((r) => setTimeout(r, 250)); }
  }
  throw new Error("Browser didn't start: " + url);
}

try {
  const targets = await getJson("http://127.0.0.1:" + BROWSER_PORT + "/json/list");
  const page = targets.find((t) => t.type === "page");
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  let id = 0;
  const pending = new Map();
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
    }
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const n = ++id;
    pending.set(n, { resolve, reject });
    ws.send(JSON.stringify({ id: n, method, params }));
  });
  const evaluate = async (expression) => {
    const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };

  await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: SIZE, height: SIZE, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url: "http://127.0.0.1:" + sitePort + "/?intro=1&capture=1" });
  for (let i = 0; i < 80 && !(await evaluate("!!window.__splash").catch(() => false)); i++) await new Promise((r) => setTimeout(r, 250));
  const total = await evaluate("window.__splash.total");
  await evaluate("document.fonts.load('40px \"Special Elite\"').then(() => document.fonts.ready).then(() => true)");

  const frames = Math.ceil(total * FPS);
  console.log(`Rendering ${frames} frames (${total.toFixed(1)} s at ${FPS} fps, ${SIZE}x${SIZE})...`);
  for (let i = 0; i < frames; i++) {
    await evaluate("window.__splash.seek(" + (i / FPS).toFixed(4) + ")");
    const shot = await send("Page.captureScreenshot", { format: "jpeg", quality: 92 });
    fs.writeFileSync(path.join(framesDir, String(i + 1).padStart(5, "0") + ".jpg"), Buffer.from(shot.data, "base64"));
    if (i % 100 === 0) console.log("  frame " + i + " / " + frames);
  }
  ws.close();

  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  console.log("Encoding " + path.relative(root, OUT) + " ...");
  const enc = spawnSync(FFMPEG, [
    "-y", "-loglevel", "error", "-framerate", String(FPS), "-i", path.join(framesDir, "%05d.jpg"),
    "-c:v", "libx264", "-preset", "slow", "-crf", String(CRF), "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-an", OUT,
  ], { encoding: "utf8" });
  if (enc.status !== 0) throw new Error("ffmpeg failed: " + (enc.stderr || enc.error));
  console.log("Done: " + OUT + " (" + (fs.statSync(OUT).size / 1048576).toFixed(1) + " MB)");
} finally {
  cleanup();
  try { fs.rmSync(framesDir, { recursive: true, force: true }); } catch {}
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
}
process.exit(0);
