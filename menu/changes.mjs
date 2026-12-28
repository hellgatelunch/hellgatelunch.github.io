// "The menu changed": what's different between the menu families had and the one the school just published, and the one
// message that says it. Nothing sends it yet.
//   Only days that were already posted: a new month isn't a change. From today (until 2 PM) to a week ahead.
//   Only what changes a family's plan: another main dish at lunch or breakfast, a day off, or a day off that's a school day after all.
//   Sides, breaks, capital letters and spaces don't count.
import { mealOn } from "./embed.mjs";

const DOW = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"], AHEAD = 7, SWITCH_HOUR = 14;
const add = (k, n) => { const d = new Date(k + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const dow = k => new Date(k + "T00:00:00Z").getUTCDay();
const same = (a, b) => { const f = s => s.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]/gu, ""); return f(a) === f(b); };
const BLANK = "Nothing listed"; // a weekday the school left empty: it says nothing about the day
const says = m => !m || m.off === BLANK ? null : m;

// [{ day, meal, was, wasOff, now }] or [{ day, off, was }]; clock: { date, hour } in Montana (schoolClock).
export function menuChanges(before, after, clock) {
  const out = [];
  if (!before || !after) return out;
  for (let i = clock.hour >= SWITCH_HOUR ? 1 : 0; i <= AHEAD; i++) {
    const day = add(clock.date, i), was = {}, now = {};
    for (const id of ["lunch", "breakfast"]) { was[id] = says(mealOn(before, id, day)); now[id] = says(mealOn(after, id, day)); }
    const food = o => o.lunch?.items || o.breakfast?.items, off = o => food(o) ? "" : o.lunch?.off || o.breakfast?.off || "";
    if (food(was) && off(now)) { out.push({ day, off: off(now), was: food(was)[0] }); continue; }
    for (const id of ["lunch", "breakfast"]) {
      const a = was[id], b = now[id];
      if (!a || !b || !b.items || (a.items && same(a.items[0], b.items[0]))) continue;
      out.push({ day, meal: id, was: a.items ? a.items[0] : a.off, wasOff: !a.items, now: b.items[0] });
    }
  }
  return out;
}

// One message for all of them, or null. name: the school's, for a family with kids at more than one.
export function changeMessage(changes, today, name = "") {
  if (!changes.length) return null;
  const when = k => k === today ? "Today" : k === add(today, 1) ? "Tomorrow" : DOW[dow(k)], own = name ? `${name}: ` : "";
  const c = changes[0], days = [...new Set(changes.map(x => x.day))];
  let title, body;
  if (changes.length === 1) {
    title = c.off ? `${when(c.day)}: ${c.off}` : `${when(c.day)}'s ${c.meal} changed`;
    body = c.off ? `It was ${c.was}.` : c.wasOff ? `Now ${c.now}. Before, it said: ${c.was}.` : `Now ${c.now}, instead of ${c.was}.`;
  } else {
    title = days.length === 1 ? `${when(c.day)}'s menu changed` : `Menu changes on ${days.length} days`;
    body = changes.map(x => `${days.length === 1 ? x.meal[0].toUpperCase() + x.meal.slice(1) : when(x.day).slice(0, x.day === today || x.day === add(today, 1) ? 9 : 3)}: ${x.off || x.now}`).join(" · ");
  }
  return { title: (own + title).slice(0, 80), body: body.length > 160 ? body.slice(0, 159).replace(/\s+\S*$/, "") + "…" : body, day: c.day };
}
