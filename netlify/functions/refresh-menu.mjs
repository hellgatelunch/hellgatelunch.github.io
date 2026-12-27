// At noon and 7 PM Montana time: reads the school's menus and saves the website's menu data to Netlify Blobs
// (menu/site-store.mjs). If anything looks wrong, the old menu stays.
import { getStore } from "@netlify/blobs";
import { purgeCache } from "@netlify/functions";
import { isCheckTime, runRefresh } from "../../menu/site-store.mjs";
import { pullSchools } from "../../menu/school-store.mjs";

export default async () => {
  if (!isCheckTime()) { console.log("Not noon or 7 PM in Montana (the other daylight-saving hour); skipping."); return; }
  const store = getStore({ name: "menu", consistency: "strong" });
  const result = await runRefresh({ store, purge: () => purgeCache({ tags: ["menu-data"] }) });
  console.log(result.message);
  // Only when the menu planner is switched off: the add-a-school site's list normally arrives the moment it changes
  // (schools-changed.mjs). This catches a change that got lost.
  if (process.env.PLANNER === "off" && process.env.SCHOOLS_SITE) {
    const r = await pullSchools({ store: getStore({ name: "schools", consistency: "strong" }), from: process.env.SCHOOLS_SITE, purge: () => purgeCache({ tags: ["schools"] }) });
    console.log(r.message);
  }
};

// 18:00/19:00 UTC = noon (summer/winter), 01:00/02:00 UTC = 7 PM (summer/winter). isCheckTime keeps one of each pair.
export const config = { schedule: "0 1,2,18,19 * * *" };
