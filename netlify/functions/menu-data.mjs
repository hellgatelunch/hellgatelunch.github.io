// Serves the menu data the refresh saved in Netlify Blobs: /data/menu.json, /calendar.ics,
// /data/status.json and the day pictures. Nothing else (menu/site-store.mjs keyFor).
// The months Hellgate published in the menu planner are put in on the way out (menu/planner.mjs), so Netlify's CDN keeps a
// menu for only two minutes: a month that was just published is in the apps the next time they look. Pictures keep longer.
import { getStore } from "@netlify/blobs";
import { openPlanner } from "../../menu/planner.mjs";
import { serve } from "../../menu/site-store.mjs";

const SECURITY = {
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Access-Control-Allow-Origin": "*",
};

export default async (req) => {
  if (req.method !== "GET" && req.method !== "HEAD") return new Response("Method not allowed", { status: 405, headers: { Allow: "GET, HEAD", ...SECURITY } });
  const { pathname } = new URL(req.url), planner = openPlanner();
  const r = await serve({ store: getStore("menu"), pathname, published: planner && { planner, store: getStore({ name: "schools", consistency: "strong" }) } });
  return new Response(req.method === "HEAD" ? null : r.body, {
    status: r.status,
    headers: {
      "Content-Type": r.type,
      "Cache-Control": "public, max-age=0, must-revalidate",
      "Netlify-CDN-Cache-Control": r.status !== 200 ? "no-store" : pathname === "/data/menu.json" ? "public, durable, s-maxage=120, stale-while-revalidate=60" : "public, durable, s-maxage=900, stale-while-revalidate=86400",
      "Cache-Tag": "menu-data",
      ...SECURITY,
    },
  });
};

export const config = {
  path: ["/data/menu.json", "/data/status.json", "/calendar.ics", "/data/cells/*", "/data/cells-breakfast/*"],
};
