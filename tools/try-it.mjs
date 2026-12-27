// The app and the add-a-school site on this computer, with their servers and an empty storage of their own:
//   node tools/try-it.mjs            app on http://localhost:8791, add-a-school site on http://localhost:8792
// Nothing here touches the real sites. Storage is forgotten when it stops (give a folder as the first argument to keep it).
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { AsyncLocalStorage } from "node:async_hooks";
import { fileURLToPath, pathToFileURL } from "node:url";
import { BlobsServer } from "@netlify/blobs/server";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const [APP, ADMIN] = [Number(process.env.APP_PORT || 8791), Number(process.env.ADMIN_PORT || 8792)];
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".png": "image/png", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json", ".ics": "text/calendar; charset=utf-8" };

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

// One Netlify site: the functions at their own addresses, everything else from the web folder, headers from netlify.toml.
async function site(name, base, listen) {
  const dir = path.join(ROOT, base, "netlify", "functions"), web = path.join(ROOT, base, "web"), routes = [];
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith(".mjs"))) {
    const m = await import(pathToFileURL(path.join(dir, f)));
    for (const p of [m.config?.path || []].flat()) routes.push([p.endsWith("/*") ? u => u.startsWith(p.slice(0, -1)) : u => u === p, m.default]);
  }
  const csp = /for = "\/\*"[^]*?Content-Security-Policy = "([^"]+)"/.exec(fs.readFileSync(path.join(ROOT, base, "netlify.toml"), "utf8"))[1];
  http.createServer(async (q, r) => {
    const url = new URL(q.url, `http://localhost:${listen}`), run = routes.find(([is]) => is(url.pathname));
    try {
      if (run) {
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
  }).listen(listen, "127.0.0.1", () => console.log(`${name}: http://localhost:${listen}`));
}
await site("app", ".", APP);
if (fs.existsSync(path.join(ROOT, "schools-site", "netlify.toml"))) await site("schools", "schools-site", ADMIN);
