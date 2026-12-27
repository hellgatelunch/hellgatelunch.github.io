// Draws every store picture, into store-kit/:
//   Google Play/  screenshots (1080x1920), the 1024x500 banner (feature graphic) and the 512 icon
//   App Store/    screenshots for both iPhone sizes Apple asks for (1320x2868 and 1206x2622)
// The Android pictures come from the website in web/ (it is the Android app), run here with the live
// menu and the date set to a nice school day. The iPhone ones come from tools/store-raw/iphone/, taken
// by the ios-store-shots workflow. Captions stay under 20% of the picture, with no phone frames,
// as Google Play asks. Saved without transparency, as both stores ask.
// Run: node tools/store-art.mjs
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PNG } from "pngjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const KIT = path.join(ROOT, "store-kit"), RAW = path.join(ROOT, "tools", "store-raw");
const LIVE = "https://hawkslunch.netlify.app";
const NOW = "2026-12-09T09";   // a school day with a good lunch
const LIKES = { "lunch|beef pepperoni pizza": 1, "breakfast|cinnamon roll": 1, "lunch|chicken teriyaki/rice": 1 };
const PLAN = { "2026-12-07": "school", "2026-12-08": "home", "2026-12-09": "school", "2026-12-10": "school", "2026-12-11": "home" };

const CAPTIONS = {
  today: ["Know what's for lunch", "Breakfast and lunch at your school"],
  week: ["School lunch or home?", "Plan each day of the week"],
  month: ["The whole month", "Straight from the school's menus"],
  reminder: ["A nightly reminder", "Tomorrow's lunch, at 7:30 PM"],
  dark: ["Easy on the eyes", "Light mode and dark mode"],
  widgets: ["On your home screen", "Widgets in four sizes"],
};
const ORDER = ["today", "week", "month", "reminder", "dark"];

const CHROME = [process.env.CHROME, "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome"].find(p => p && fs.existsSync(p));
if (!CHROME) throw new Error("Chrome not found; set CHROME to its path.");
const sleep = ms => new Promise(r => setTimeout(r, ms));
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".woff2": "font/woff2", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json" };

// The website on this computer, with the live menu.
const server = http.createServer(async (req, res) => {
  const p = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (p.startsWith("/data/")) {
    const r = await fetch(LIVE + p);
    res.writeHead(r.status, { "Content-Type": r.headers.get("content-type") || "application/json" });
    return res.end(Buffer.from(await r.arrayBuffer()));
  }
  if (p === "/blank") { res.writeHead(200, { "Content-Type": "text/html" }); return res.end("<!doctype html>"); }
  let f = p.startsWith("/raw/") ? path.join(RAW, p.slice(5)) : path.join(ROOT, "web", p);
  if (f.endsWith(path.sep)) f = path.join(f, "index.html");
  const base = p.startsWith("/raw/") ? RAW : path.join(ROOT, "web");
  if (!f.startsWith(base) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream" });
  res.end(fs.readFileSync(f));
});
await new Promise(r => server.listen(0, "127.0.0.1", r));
const SITE = `http://127.0.0.1:${server.address().port}`;

const profile = fs.mkdtempSync(path.join(os.tmpdir(), "hl-art-"));
const port = 9300 + Math.floor(Math.random() * 500);
const chrome = spawn(CHROME, ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--no-first-run", "--no-default-browser-check",
  "--force-color-profile=srgb", `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`, "about:blank"], { stdio: "ignore" });
let ws, nextId = 1;
const waiting = new Map();
function send(method, params = {}) {
  const id = nextId++;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((res, rej) => waiting.set(id, m => (m.error ? rej(new Error(method + ": " + m.error.message)) : res(m.result))));
}
const run = async js => (await send("Runtime.evaluate", { expression: js, awaitPromise: true, returnByValue: true })).result.value;
const view = (w, h, scale, scheme = "light") => Promise.all([
  send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: scale, mobile: w < 600 }),
  send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: scheme }, { name: "prefers-reduced-motion", value: "reduce" }] })]);
const grab = async () => Buffer.from((await send("Page.captureScreenshot", { format: "png" })).data, "base64");

/** Saves a picture without transparency, checking its size. */
function save(file, buf, w, h) {
  const png = PNG.sync.read(buf);
  if (png.width !== w || png.height !== h) throw new Error(`${file} is ${png.width}x${png.height}, not ${w}x${h}`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, PNG.sync.write(png, { colorType: 2 }));
  console.log("Wrote " + path.relative(ROOT, file));
}

// The app's own colors, and the fork and knife, all from its icon (assets/app-icon.svg).
const ORANGE = "#FF7A1A", NAVY = "#0F2F66";
const CUTLERY = fs.readFileSync(path.join(ROOT, "assets", "app-icon.svg"), "utf8").match(/<path fill="#FFFFFF"[^>]*>/g).join("");

const FONT = `@font-face{font-family:R;font-weight:900;src:url(${SITE}/fonts/roboto-latin-900-normal.woff2)}
  @font-face{font-family:R;font-weight:700;src:url(${SITE}/fonts/roboto-latin-700-normal.woff2)}`;

/** One store screenshot: the caption on the icon's orange, and the app below it, running off the bottom. */
async function compose(file, W, H, caption, inner) {
  const cap = Math.round(H * 0.175), w = Math.round(W * 0.88), radius = Math.round(W * 0.05);
  const html = `<style>${FONT}
    html,body{margin:0;width:${W}px;height:${H}px;overflow:hidden;background:${ORANGE};font-family:R}
    .cap{height:${cap}px;display:flex;flex-direction:column;justify-content:center;text-align:center;color:${NAVY}}
    h1{margin:0;font:900 ${Math.round(W * 0.08)}px/1.1 R;letter-spacing:-.01em} p{margin:${Math.round(W * 0.016)}px 0 0;font:700 ${Math.round(W * 0.042)}px/1.2 R}
    .app{margin:0 auto;width:${w}px;height:${H - cap}px;overflow:hidden;border-radius:${radius}px ${radius}px 0 0}
    .app>img{display:block;width:100%} ${inner.css || ""}</style>
    <div class="cap"><h1>${caption[0]}</h1><p>${caption[1]}</p></div><div class="app">${inner.html}</div>`;
  await view(W, H, 1);
  await send("Page.navigate", { url: SITE + "/blank" });
  await sleep(300);
  await run(`document.head.innerHTML='';document.body.innerHTML=${JSON.stringify(html)};
    Promise.all([document.fonts.load('900 40px R'),document.fonts.load('700 40px R'),...[...document.images].map(i=>i.decode())]).then(()=>document.fonts.ready).then(()=>1)`);
  await sleep(400);
  save(file, await grab(), W, H);
}

try {
  let target;
  for (let i = 0; i < 50 && !target; i++) {
    await sleep(200);
    try { target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === "page"); } catch (e) {}
  }
  if (!target) throw new Error("Chrome didn't start.");
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } };
  await send("Page.enable");
  // Android phones get rounder buttons, so the pictures should too.
  await send("Emulation.setUserAgentOverride", { userAgent: "Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36", platform: "Android" });
  // As it is inside the Play app: installed, so no "Add to your home screen" card; with favorites and School/Home picked.
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `
    Object.defineProperty(navigator, "standalone", { get: () => true });
    if (location.pathname === "/") { localStorage.setItem("hl-likes", ${JSON.stringify(JSON.stringify(LIKES))}); localStorage.setItem("hl-plan", ${JSON.stringify(JSON.stringify(PLAN))}); localStorage.setItem("hl-likes-hint", "1"); }` });

  // ---------- Google Play ----------
  const P = path.join(KIT, "Google Play");
  fs.rmSync(path.join(P, "screenshots"), { recursive: true, force: true });
  const W = 1080, H = 1920, appW = Math.round(W * 0.88), appH = H - Math.round(H * 0.175), css = 360, scale = appW / css;
  const tap = name => `[...document.querySelectorAll("button")].find(b => b.textContent.trim() === "${name}").click()`;
  const SCENES = { today: "0", week: tap("Week"), month: tap("Month"), reminder: "window.scrollTo(0, 1e6)", dark: "0" };
  const tmp = path.join(RAW, "android"); fs.mkdirSync(tmp, { recursive: true });
  for (const name of ORDER) {
    await view(css, Math.ceil(appH / scale), scale, name === "dark" ? "dark" : "light");
    await send("Page.navigate", { url: `${SITE}/?now=${NOW}` });
    await sleep(3500);
    await run(SCENES[name]);
    await sleep(700);
    fs.writeFileSync(path.join(tmp, name + ".png"), await grab());
  }
  let n = 1;
  for (const name of ORDER) await compose(path.join(P, "screenshots", `${n}-${name}.png`), W, H, CAPTIONS[name], { html: `<img src="${SITE}/raw/android/${name}.png">` }), n++;
  // The widgets, as the Android tests draw them (android/app/build/widgets, copied to tools/store-raw/widgets).
  const wid = (name, w) => `<img class="w" src="${SITE}/raw/widgets/${name}.png" style="width:${Math.round(w)}px">`;
  await compose(path.join(P, "screenshots", `${n}-widgets.png`), W, H, CAPTIONS.widgets, {
    css: ".app{background:linear-gradient(160deg,#FFF4EA,#FFD9BA)}.in{padding:64px 0;display:flex;flex-direction:column;align-items:center;gap:44px}.w{display:block;filter:drop-shadow(0 10px 22px rgba(0,0,0,.28))}.row{display:flex;gap:44px;align-items:flex-start}",
    html: `<div class="in">${wid("medium", 850)}<div class="row">${wid("small", 403)}${wid("thin", 403)}</div>${wid("large", 850)}</div>`,
  });

  // The banner
  await view(1024, 500, 1);
  await send("Page.navigate", { url: SITE + "/blank" });
  await sleep(300);
  await run(`document.head.innerHTML='';document.body.innerHTML=${JSON.stringify(`<style>${FONT}
    html,body{margin:0;width:1024px;height:500px;overflow:hidden}
    body{background:${ORANGE};font-family:R;color:${NAVY};position:relative}
    .cut{position:absolute;left:150px;top:46px;height:284px} .peaks{position:absolute;left:0;bottom:0}
    div{position:absolute;left:452px;top:42px} h1{margin:0;font:900 108px/.98 R;letter-spacing:-2px} p{margin:18px 0 0;font:700 34px/1.25 R}</style>
    <svg class="cut" viewBox="306 118 396 506">${CUTLERY}</svg>
    <svg class="peaks" width="1024" height="500"><path fill="${NAVY}" d="M0 500 V440 L118 372 L196 428 L262 392 L412 474 L560 396 L650 446 L742 404 L872 470 L1024 384 V500Z"/></svg>
    <div><h1>School<br>Lunch</h1><p>Breakfast and lunch menus</p></div>`)};
    Promise.all([document.fonts.load('900 40px R'),document.fonts.load('700 40px R')]).then(()=>1)`);
  await sleep(400);
  save(path.join(P, "feature-graphic.png"), await grab(), 1024, 500);
  fs.copyFileSync(path.join(ROOT, "web", "icons", "icon-512.png"), path.join(P, "icon-512.png"));

  // ---------- App Store ----------
  const A = path.join(KIT, "App Store");
  for (const [size, folder, w, h] of [["max", "6.9-inch iPhone", 1320, 2868], ["pro", "6.3-inch iPhone", 1206, 2622]]) {
    const raw = path.join(RAW, "iphone", size);
    if (!fs.existsSync(raw)) { console.log(`(no iPhone pictures yet in ${path.relative(ROOT, raw)})`); continue; }
    fs.rmSync(path.join(A, folder), { recursive: true, force: true });
    let k = 1;
    for (const name of ORDER) await compose(path.join(A, folder, `${k}-${name}.png`), w, h, CAPTIONS[name], { html: `<img src="${SITE}/raw/iphone/${size}/${name}.png">` }), k++;
  }
} finally {
  try { ws && ws.close(); } catch (e) {}
  chrome.kill(); server.close();
  await sleep(500);
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) {}
}
process.exit(0);
