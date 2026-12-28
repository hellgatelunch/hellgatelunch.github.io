// /embed/<school>: a school's menu for its own website, shown there in a frame (menu/embed.mjs). The only page of ours other
// sites may frame: the rest of the site says no in netlify.toml, and those headers don't reach functions.
// Netlify's CDN keeps each one for two minutes, so a menu that was just published is on the school's website right after.
import { getStore } from "@netlify/blobs";
import { embedPage } from "../../menu/embed.mjs";
import { openPlanner } from "../../menu/planner.mjs";
import { safeParse } from "../../menu/schema.mjs";
import { serveSchools } from "../../menu/school-store.mjs";
import { FIRST_SCHOOL, SCHOOL_ID } from "../../menu/schools.mjs";
import { serve } from "../../menu/site-store.mjs";

export default async (req) => {
  if (req.method !== "GET" && req.method !== "HEAD") return new Response("Method not allowed", { status: 405, headers: { Allow: "GET, HEAD" } });
  const url = new URL(req.url), id = url.pathname.replace(/^\/embed\/?/, "").replace(/\/$/, ""), planner = openPlanner();
  const store = getStore({ name: "schools", consistency: "strong" }), menus = getStore("menu");
  const read = r => r.status === 200 ? safeParse(String(r.body)) : null;
  let school = null, menu = null;
  if (SCHOOL_ID.test(id)) {
    [school, menu] = await Promise.all([
      serveSchools({ store, menus, planner, pathname: "/data/schools.json" }).then(r => read(r)?.schools.find(s => s.id === id) || null),
      (id === FIRST_SCHOOL ? serve({ store: menus, pathname: "/data/menu.json", published: planner && { planner, store } }) : serveSchools({ store, menus, planner, pathname: `/data/schools/${id}/menu.json` })).then(read),
    ]);
  }
  const p = embedPage({ school, menu, query: Object.fromEntries(url.searchParams), ...(planner && planner.today ? { now: planner.today } : {}) });
  return new Response(req.method === "HEAD" ? null : p.html, {
    status: p.status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": p.csp,
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
      "Cache-Control": "public, max-age=0, must-revalidate",
      "Netlify-CDN-Cache-Control": p.status === 200 ? "public, durable, s-maxage=120, stale-while-revalidate=60" : "no-store",
      "Netlify-Vary": "query=show|from|theme",
      "Cache-Tag": "schools,menu-data",
    },
  });
};

export const config = { path: ["/embed", "/embed/*"] };
