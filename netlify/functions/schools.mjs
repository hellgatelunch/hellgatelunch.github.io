// Serves the school list (/data/schools.json) and each school's logo, menu and calendar (menu/school-store.mjs).
// Netlify's CDN keeps a copy; a change on the add-a-school site clears it right away.
import { getStore } from "@netlify/blobs";
import { serveSchools } from "../../menu/school-store.mjs";

const SECURITY = {
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Access-Control-Allow-Origin": "*",
};

export default async (req) => {
  if (req.method !== "GET" && req.method !== "HEAD") return new Response("Method not allowed", { status: 405, headers: { Allow: "GET, HEAD", ...SECURITY } });
  const r = await serveSchools({ store: getStore({ name: "schools", consistency: "strong" }), menus: getStore("menu"), pathname: new URL(req.url).pathname });
  return new Response(req.method === "HEAD" ? null : r.body, {
    status: r.status,
    headers: {
      "Content-Type": r.type,
      // A logo's name changes with its picture, so phones may keep it.
      "Cache-Control": r.forever ? "public, max-age=31536000, immutable" : "public, max-age=0, must-revalidate",
      "Netlify-CDN-Cache-Control": r.status === 200 ? "public, durable, s-maxage=900, stale-while-revalidate=86400" : "no-store",
      "Cache-Tag": "schools,menu-data",
      ...SECURITY,
    },
  });
};

export const config = { path: ["/data/schools.json", "/data/schools/*"] };
