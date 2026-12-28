// For the opening film (android-opening.yml): serves a copy of the website over https as if it were the live one,
// with a small probe that reports the logo's size, frame by frame, as the page itself sees it.
//   node opening-server.mjs <web folder> <port> <log file> <key.pem> <cert.pem>
import { createServer } from "node:https";
import { readFileSync, appendFileSync, existsSync, statSync } from "node:fs";
import { join, extname, normalize } from "node:path";

const [dir, port, log, key, cert] = process.argv.slice(2);
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".webp": "image/webp", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json", ".ics": "text/calendar" };
const PROBE = `(function () {
  var q = [], last = "", T0 = performance.timeOrigin, mq = matchMedia("(display-mode: standalone)");
  function say(o) { o.t = Math.round(performance.now()); q.push(o); }
  function look(why) {
    var i = document.querySelector("#intro > img"), r = i && i.getBoundingClientRect(), c = document.getElementById("intro");
    var o = { why: why, app: mq.matches, vis: document.visibilityState, win: innerWidth + "x" + innerHeight, out: outerWidth + "x" + outerHeight, dpr: devicePixelRatio, scr: screen.width + "x" + screen.height, z: document.documentElement.style.zoom, front: document.documentElement.classList.contains("front"),
      logo: r ? [r.x, r.y, r.width, r.height].map(function (v) { return +v.toFixed(1); }) : null, go: !!c && c.classList.contains("go") };
    var k = JSON.stringify([o.app, o.vis, o.win, o.dpr, o.logo, o.go, o.front, o.z]);
    if (k !== last) { last = k; say(o); }
  }
  say({ why: "start", at: Math.round(T0), ref: document.referrer, prerender: !!document.prerendering, sw: !!(navigator.serviceWorker && navigator.serviceWorker.controller) });
  look("start");
  mq.addEventListener("change", function () { look("display-mode"); });
  addEventListener("resize", function () { look("resize"); });
  document.addEventListener("visibilitychange", function () { look("visibility"); });
  try { new PerformanceObserver(function (l) { l.getEntries().forEach(function (e) { say({ why: e.name, start: Math.round(e.startTime) }); }); }).observe({ type: "paint", buffered: true }); } catch (e) {}
  (function f() { look("frame"); requestAnimationFrame(f); })();
  setInterval(function () { if (q.length) { navigator.sendBeacon("/__log", JSON.stringify(q)); q = []; } }, 700);
})();`;

createServer({ key: readFileSync(key), cert: readFileSync(cert) }, (req, res) => {
  const path = decodeURIComponent(new URL(req.url, "https://x").pathname);
  if (path === "/__log") {
    let b = ""; req.on("data", d => { b += d; }).on("end", () => { for (const o of JSON.parse(b)) appendFileSync(log, JSON.stringify(o) + "\n"); res.writeHead(204).end(); });
    return;
  }
  if (path === "/probe.js") return res.writeHead(200, { "content-type": "text/javascript", "cache-control": "no-store" }).end(PROBE);
  let f = join(dir, normalize(path));
  if (existsSync(f) && statSync(f).isDirectory()) f = join(f, "index.html");
  if (!existsSync(f)) return res.writeHead(404).end("no");
  let body = readFileSync(f);
  if (f.endsWith("index.html")) body = body.toString().replace("<head>", '<head><script src="/probe.js"></script>');
  res.writeHead(200, { "content-type": TYPES[extname(f)] || "application/octet-stream", "cache-control": "no-cache" }).end(body);
}).listen(+port, () => console.log("serving " + dir + " on " + port));
