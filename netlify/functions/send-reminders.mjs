// The 7:30 PM (Montana) evening reminder with tomorrow's menu, to every phone that turned it on.
// Runs at 01:30 and 02:30 UTC; menu/reminder.mjs only sends from the run that is 7:30 PM in
// Montana (one of them, depending on daylight saving). The private sending key is the
// VAPID_PRIVATE_KEY environment variable in Netlify's settings, never in the code.
import crypto from "node:crypto";
import { getStore } from "@netlify/blobs";
import webpush from "web-push";
import { runReminders } from "../../menu/reminder.mjs";
import { safeParse } from "../../menu/schema.mjs";
import { schoolList, schoolMenuText } from "../../menu/school-store.mjs";
import { FIRST_SCHOOL } from "../../menu/schools.mjs";
import { bundled } from "../../menu/site-store.mjs";
import { VAPID_PUBLIC_KEY } from "../../menu/vapid-public.mjs";

export default async () => {
  const priv = process.env.VAPID_PRIVATE_KEY;
  if (!priv) { console.log("No VAPID_PRIVATE_KEY set; reminders are off."); return; }
  webpush.setVapidDetails("https://hawkslunch.netlify.app/", VAPID_PUBLIC_KEY, priv);
  const menus = getStore("menu"), { schools } = await schoolList(getStore("schools"));
  const menuText = (await menus.get("menu.json", { type: "text" })) || bundled().menu;
  const menu = menuText && schools.some(s => s.id === FIRST_SCHOOL) ? safeParse(menuText) : null;
  const others = await Promise.all(schools.filter(s => s.id !== FIRST_SCHOOL).map(async s => ({ id: s.id, menu: safeParse(await schoolMenuText(menus, s.id)) })));
  const r = await runReminders({
    store: getStore({ name: "reminders", consistency: "strong" }),
    menu,
    others,
    names: Object.fromEntries(schools.map(s => [s.id, s.name])),
    // The topic replaces an older message that hasn't arrived yet; one per school, so two schools don't replace each other.
    send: (sub, payload, id) => webpush.sendNotification(sub, payload, { TTL: 3 * 3600, urgency: "normal", topic: id === FIRST_SCHOOL ? "tomorrow" : crypto.createHash("sha256").update(id).digest("hex").slice(0, 32) }),
  });
  if (r.skipped) console.log(r.skipped);
};

export const config = { schedule: "30 1,2 * * *" };
