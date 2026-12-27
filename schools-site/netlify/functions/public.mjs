// What the app's server copies: the schools that are on (/public/schools.json) and their logos. Nothing else, and
// nothing private: families see all of this in the app anyway.
import { getStore } from "@netlify/blobs";
import { logoBytes, publicList } from "../../lib/directory.mjs";

const HEADERS = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "X-Robots-Tag": "noindex, nofollow", "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'" };

export default async (req) => {
  if (req.method !== "GET" && req.method !== "HEAD") return new Response("Method not allowed", { status: 405, headers: { Allow: "GET, HEAD", ...HEADERS } });
  const store = getStore({ name: "schools", consistency: "strong" }), { pathname } = new URL(req.url);
  if (pathname === "/public/schools.json") return new Response(JSON.stringify(await publicList(store)), { headers: { "Content-Type": "application/json; charset=utf-8", ...HEADERS } });
  const png = await logoBytes({ store, file: pathname.slice("/public/logos/".length), onlyOn: true });
  return png ? new Response(png, { headers: { "Content-Type": "image/png", ...HEADERS } }) : new Response("Not found", { status: 404, headers: HEADERS });
};

export const config = { path: ["/public/schools.json", "/public/logos/*"], rateLimit: { windowLimit: 120, windowSize: 60, aggregateBy: ["ip", "domain"] } };
