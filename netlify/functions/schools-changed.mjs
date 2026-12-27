// The add-a-school site calls this after a change ("come and get the new list"). It needs no password: all it can do is
// make this site copy the public list again from the one address in SCHOOLS_SITE (Netlify's settings).
import { getStore } from "@netlify/blobs";
import { purgeCache } from "@netlify/functions";
import { pullSchools } from "../../menu/school-store.mjs";

const HEADERS = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'" };

export default async (req) => {
  if (req.method !== "POST") return new Response("{}", { status: 405, headers: { Allow: "POST", ...HEADERS } });
  const r = await pullSchools({
    store: getStore({ name: "schools", consistency: "strong" }),
    from: process.env.SCHOOLS_SITE,
    purge: () => purgeCache({ tags: ["schools"] }),
  });
  console.log(r.message);
  return new Response(JSON.stringify({ ok: r.ok, updated: r.updated || null, count: r.count ?? null }), { status: r.ok ? 200 : 502, headers: HEADERS });
};

export const config = { path: "/api/schools-changed", rateLimit: { windowLimit: 20, windowSize: 60, aggregateBy: ["ip", "domain"] } };
