// The app and the add-a-school site on this computer, with their servers and an empty storage of their own:
//   node tools/try-it.mjs            app on http://localhost:8791, add-a-school site on http://localhost:8792
// Schools and menus come from a pretend menu planner on http://localhost:8793 (tools/pretend-planner.mjs), which has this
// month and the next one published for Hellgate. With SAMPLES=1 it has a few made-up schools too, and nothing for Hellgate;
// SAMPLES=2026-12-09 is the same around that day. PLANNER=live reads the real planner instead (only reads), PLANNER=empty has
// a planner with nothing published, and PLANNER=off uses the list from the add-a-school site.
// Nothing here touches the real sites. Storage is forgotten when it stops (give a folder as the first argument to keep it).
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { AsyncLocalStorage } from "node:async_hooks";
import { fileURLToPath, pathToFileURL } from "node:url";
import { BlobsServer } from "@netlify/blobs/server";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const [APP, ADMIN, PLAN] = [Number(process.env.APP_PORT || 8791), Number(process.env.ADMIN_PORT || 8792), Number(process.env.PLANNER_PORT || 8793)];
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".png": "image/png", ".webp": "image/webp", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json", ".ics": "text/calendar; charset=utf-8" };

const directory = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), "try-it-"));
const blobs = new BlobsServer({ directory, token: "local" });
const { port } = await blobs.start();
const context = siteID => Buffer.from(JSON.stringify({ apiURL: `http://localhost:${port}`, edgeURL: `http://localhost:${port}`, uncachedEdgeURL: `http://localhost:${port}`, token: "local", siteID })).toString("base64");

// Each site has its own storage, like on Netlify.
const storage = new AsyncLocalStorage();
Object.defineProperty(globalThis, "netlifyBlobsContext", { get: () => storage.getStore() });

process.env.SCHOOLS_SITE = `http://localhost:${ADMIN}`;
process.env.APP_SITE = `http://localhost:${APP}`;
process.env.SETUP_CODE ||= "try-it-on-this-computer";

const day = [process.env.SAMPLES, process.env.DAY].find(d => /^\d{4}-\d\d-\d\d$/.test(d || "")), from = day ? new Date(day + "T12:00:00") : new Date();
let pretend = null;
if (process.env.PLANNER === "live") delete process.env.PLANNER;
else if (process.env.PLANNER !== "off") {
  const { KEY, startPlanner } = await import("./pretend-planner.mjs");
  pretend = await startPlanner({ port: PLAN, samples: !!process.env.SAMPLES, from, publish: process.env.PLANNER !== "empty", host: process.env.HOST });
  Object.assign(process.env, { PLANNER: "on", PLANNER_URL: `http://localhost:${PLAN}`, PLANNER_KEY: KEY, ...(day ? { PLANNER_DAY: day } : {}) });
  console.log(`planner: http://localhost:${PLAN}`);
}

// One Netlify site: the functions at their own addresses, everything else from the web folder, headers from netlify.toml.
async function site(name, base, listen) {
  const dir = path.join(ROOT, base, "netlify", "functions"), web = path.join(ROOT, base, "web"), routes = [];
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith(".mjs"))) {
    const m = await import(pathToFileURL(path.join(dir, f)));
    for (const p of [m.config?.path || []].flat()) routes.push([p.endsWith("/*") ? u => u.startsWith(p.slice(0, -1)) : u => u === p, m.default]);
  }
  const csp = /for = "\/\*"[^]*?Content-Security-Policy = "([^"]+)"/.exec(fs.readFileSync(path.join(ROOT, base, "netlify.toml"), "utf8"))[1];
  http.createServer(async (q, r) => {
    if (pretend && !pretend.state.site) return q.destroy();
    const url = new URL(q.url, `http://localhost:${listen}`), run = routes.find(([is]) => is(url.pathname));
    try {
      if (run) {
        // LOG=1 writes down every answer: what was asked for, how it went and how long it took.
        const asked = Date.now(); if (process.env.LOG) r.on("close", () => console.log(`${new Date().toISOString().slice(11, 23)} ${r.writableFinished ? r.statusCode : "gone"} ${Date.now() - asked} ms ${url.pathname}`));
        const body = []; for await (const c of q) body.push(c);
        const res = await storage.run(context(name), () => run[1](new Request(url, { method: q.method, headers: q.headers, body: ["GET", "HEAD"].includes(q.method) ? undefined : Buffer.concat(body) }), { ip: q.socket.remoteAddress }));
        const cookies = res.headers.getSetCookie();
        res.headers.delete("set-cookie");
        r.writeHead(res.status, { ...Object.fromEntries(res.headers), ...(cookies.length ? { "set-cookie": cookies } : {}) });
        return r.end(Buffer.from(await res.arrayBuffer()));
      }
      let file = path.normalize(path.join(web, decodeURIComponent(url.pathname)));
      if (!file.startsWith(web)) throw new Error("outside");
      if (fs.statSync(file).isDirectory()) file = path.join(file, "index.html");
      r.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream", "Content-Security-Policy": csp, "Cache-Control": "no-cache" });
      fs.createReadStream(file).pipe(r);
    } catch (e) {
      if (run) console.error(e);
      r.writeHead(run ? 500 : 404); r.end(run ? "Something went wrong" : "Not found");
    }
  }).listen(listen, process.env.HOST || "127.0.0.1", () => console.log(`${name}: http://localhost:${listen}`));
}
await site("app", ".", APP);
if (fs.existsSync(path.join(ROOT, "schools-site", "netlify.toml"))) await site("schools", "schools-site", ADMIN);
if (process.env.SAMPLES) console.log("samples are in");
