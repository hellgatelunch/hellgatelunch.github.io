// Phone screenshots (1080×1920) and the 1024×500 feature graphic for the Google Play listing,
// taken from the live app with Chrome:
//   node tools/play-screenshots.mjs
// → play-store/screenshots/*.png and play-store/feature-graphic.png
// The app is made to think it's installed (as it is inside the Play app), so the
// "Add to your home screen" card stays hidden.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "play-store");
const URL_ = process.env.HL_URL || "https://hawkslunch.netlify.app/";
const CHROME = [
  process.env.CHROME,
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
].find(p => p && fs.existsSync(p));
if (!CHROME) throw new Error("Chrome not found; set CHROME to its path.");

const sleep = ms => new Promise(r => setTimeout(r, ms));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "hl-play-"));
const port = 9300 + Math.floor(Math.random() * 500);
const chrome = spawn(CHROME, ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--no-first-run",
  "--no-default-browser-check", `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`, "about:blank"], { stdio: "ignore" });

let ws, nextId = 1;
const waiting = new Map();
function send(method, params = {}) {
  const id = nextId++;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((res, rej) => waiting.set(id, m => (m.error ? rej(new Error(method + ": " + m.error.message)) : res(m.result))));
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
  await send("Page.addScriptToEvaluateOnNewDocument", { source:
    "Object.defineProperty(navigator, 'standalone', { get: function () { return true; } });" });

  async function shot(file, { w, h, scale, scheme = "light", setup = "" }) {
    await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: scale, mobile: w < 600 });
    await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: scheme }] });
    await send("Page.navigate", { url: URL_ });
    await sleep(4000); // the menu loads after the page
    if (setup) { await send("Runtime.evaluate", { expression: setup, awaitPromise: true }); await sleep(800); }
    const { data } = await send("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(file, Buffer.from(data, "base64"));
    console.log("Wrote " + path.relative(ROOT, file));
  }
  const scrollTo = id => `(function(){var e=document.getElementById(${JSON.stringify(id)});
    if(!e) return; var s=e.closest('section')||e; window.scrollTo(0, s.getBoundingClientRect().top + scrollY - 12);})()`;

  fs.mkdirSync(path.join(OUT, "screenshots"), { recursive: true });
  const phone = { w: 360, h: 640, scale: 3 };
  // Today's card with a favorite and a School pick filled in, and the tip closed.
  const tryIt = `(function(){var h=document.getElementById('hint-close'); if(h) h.click();
    var f=document.querySelectorAll('.today .fav-btn, #today-card .fav-btn'); if(!f.length) f=document.querySelectorAll('.fav-btn');
    if(f.length) f[f.length-1].click();
    var p=document.querySelector('.plan-btn'); if(p) p.click(); window.scrollTo(0,0);})()`;
  await shot(path.join(OUT, "screenshots", "1-today.png"), { ...phone, setup: tryIt });
  await shot(path.join(OUT, "screenshots", "2-reminder-and-week.png"), { ...phone, setup: scrollTo("reminder-title") });
  await shot(path.join(OUT, "screenshots", "3-calendar.png"), { ...phone, setup: scrollTo("cal-title") });
  await shot(path.join(OUT, "screenshots", "4-dark-mode.png"), { ...phone, scheme: "dark" });

  // Feature graphic: a plain page drawn here, in the app's colors.
  const logo = fs.readFileSync(path.join(ROOT, "web", "img", "hawks-logo.png")).toString("base64");
  const html = `<!doctype html><meta charset="utf-8"><style>
    html,body{margin:0;width:1024px;height:500px;overflow:hidden}
    body{background:#29610B;font-family:Roboto,"Segoe UI",Arial,sans-serif;color:#fff;display:flex;align-items:center;gap:56px;padding:0 72px;box-sizing:border-box}
    img{width:330px;height:auto;flex:none}
    h1{margin:0;font-size:84px;line-height:1;font-weight:900;letter-spacing:-1px}
    p{margin:18px 0 0;font-size:34px;line-height:1.25;color:#F2C200;font-weight:700}
    small{display:block;margin-top:22px;font-size:22px;color:#DCE8D4;font-weight:400}
  </style><img src="data:image/png;base64,${logo}" alt=""><div><h1>Hawks Lunch</h1>
  <p>Hellgate K-8 breakfast<br>and lunch, all week</p><small>Unofficial · made by a Hellgate parent</small></div>`;
  await send("Emulation.setDeviceMetricsOverride", { width: 1024, height: 500, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url: "data:text/html;base64," + Buffer.from(html).toString("base64") });
  await sleep(1500);
  const { data } = await send("Page.captureScreenshot", { format: "png" });
  fs.writeFileSync(path.join(OUT, "feature-graphic.png"), Buffer.from(data, "base64"));
  console.log("Wrote play-store/feature-graphic.png");

  fs.copyFileSync(path.join(ROOT, "web", "icons", "icon-512.png"), path.join(OUT, "icon-512.png"));
  console.log("Wrote play-store/icon-512.png");
} finally {
  try { ws && ws.close(); } catch (e) {}
  chrome.kill();
  await sleep(500);
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) {}
}
