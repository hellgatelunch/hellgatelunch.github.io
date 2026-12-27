// Serves the school list (/data/schools.json) and each school's logo, menu and calendar (menu/school-store.mjs).
// They come from the menu planner. Netlify's CDN keeps the list and the menus for only two minutes, so a school that was just
// switched on, or a month that was just published, is in the apps the next time they look.
import { getStore } from "@netlify/blobs";
import { openPlanner } from "../../menu/planner.mjs";
import { serveSchools } from "../../menu/school-store.mjs";

const SECURITY = {
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Access-Control-Allow-Origin": "*",
};

export default async (req) => {
  if (req.method !== "GET" && req.method !== "HEAD") return new Response("Method not allowed", { status: 405, headers: { Allow: "GET, HEAD", ...SECURITY } });
  const r = await serveSchools({ store: getStore({ name: "schools", consistency: "strong" }), menus: getStore("menu"), planner: openPlanner(), pathname: new URL(req.url).pathname });
  return new Response(req.method === "HEAD" ? null : r.body, {
    status: r.status,
    headers: {
      "Content-Type": r.type,
      // A logo's name changes with its picture, so phones may keep it.
      "Cache-Control": r.forever ? "public, max-age=31536000, immutable" : "public, max-age=0, must-revalidate",
      "Netlify-CDN-Cache-Control": r.status !== 200 ? "no-store" : r.type.startsWith("application/json") ? "public, durable, s-maxage=120, stale-while-revalidate=60" : "public, durable, s-maxage=900, stale-while-revalidate=86400",
      "Cache-Tag": "schools,menu-data",
      ...SECURITY,
    },
  });
};

export const config = { path: ["/data/schools.json", "/data/schools/*"] };
