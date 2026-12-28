// A pretend menu planner for trying things out on this computer: it answers the same questions as the real one
// (docs/PHONE-APP.md in the planner's project) from made-up schools and menus. It is never on the internet, and the real
// planner is never written to. Used by tools/try-it.mjs and test/planner-tests.mjs.
import crypto from "node:crypto";
import http from "node:http";
import { MORE, SAMPLES } from "./sample-schools.mjs";

export const KEY = "sb_publishable_pretend";
const id = slug => { const h = crypto.createHash("sha256").update(slug).digest("hex"); return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`; };
const LABELS = { breakfast: "Breakfast", break: "Break", lunch: "Lunch" };

// Hellgate as the real planner has it.
export const HELLGATE = {
  id: id("hellgate"), slug: "hellgate", name: "Hellgate Elementary K-8", app_name: "School Meals", timezone: "America/Denver",
  brand: { ink: "#1C2417", muted: "#5C6B55", accent: "#29610B", primary: "#F2C200", surface: "#FFFFFF", background: "#F3F6F1", primaryInk: "#000000" }, logo_url: null,
  settings: { saladBar: { 1: ["Building 3", "Building 4"], 2: [], 3: ["Building 4"], 4: ["Building 4"], 5: ["Building 3", "Building 4"] } },
  meals: [["breakfast", null], ["break", "Middle school"], ["lunch", null]].map(([key, sublabel], i) => ({ key, sublabel, sort: i + 1, salad_bar: key === "lunch" })),
};
export function makePlanner({ schools = [HELLGATE] } = {}) {
  const state = { on: true, site: true, schools: structuredClone(schools), off: [], days: [], logos: new Map(), asked: [] };
  const find = slug => state.schools.find(s => s.slug === slug);
  return {
    state, find,
    // The app switch on the planner's Schools page: a school that is off is left out of every answer.
    app(slug, on) { state.off = state.off.filter(s => s !== slug).concat(on ? [] : slug); },
    // Press Publish: replaces that school's whole month, like the planner does. days: { "2027-01-05": ["Chili", "Roll"] | "Winter break" }
    publish(slug, meal, month, days) {
      const school_id = find(slug).id;
      state.days = state.days.filter(d => !(d.school_id === school_id && d.meal_key === meal && d.day.startsWith(month)));
      for (const [day, v] of Object.entries(days)) state.days.push({ school_id, meal_key: meal, day, items: Array.isArray(v) ? v : [], closed: !Array.isArray(v), note: typeof v === "string" ? v : null, published_at: `${month}-01T18:00:00+00:00` });
    },
    addSample(s, address) {
      const { id: slug, name, town, main, high, meals, breakNote, salad } = s.record;
      state.logos.set(slug + ".png", s.logo());
      state.schools.push({
        id: id(slug), slug, name, app_name: name, timezone: "America/Denver", brand: { accent: main, primary: high }, logo_url: `${address}/storage/v1/object/public/logos/${slug}.png`,
        settings: { ...(town ? { town } : {}), ...(salad ? { saladBar: Object.fromEntries(Object.keys(salad).map(d => [d, ["Gym"]])) } : {}) },
        meals: meals.map((key, i) => ({ key, label: LABELS[key], sublabel: key === "break" ? breakNote : null, sort: i, salad_bar: !!salad && key === "lunch" })),
      });
    },
    // One question, answered like the planner's database answers it.
    answer(url, key) {
      if (!state.on) return { status: 503, body: "" };
      const u = new URL(url), q = k => u.searchParams.getAll(k), logo = /^\/storage\/v1\/object\/public\/logos\/([a-z0-9-]+\.png)$/.exec(u.pathname);
      if (logo) return state.logos.has(logo[1]) ? { status: 200, body: state.logos.get(logo[1]), type: "image/png" } : { status: 404, body: "" };
      state.asked.push(u.pathname + u.search);
      if (key !== KEY) return { status: 401, body: '{"message":"Invalid API key"}' };
      if (u.pathname === "/rest/v1/schools") return { status: 200, body: JSON.stringify(state.schools.filter(s => !state.off.includes(s.slug))) };
      if (u.pathname !== "/rest/v1/published_days") return { status: 401, body: '{"code":"42501"}' };
      const school = q("school_id")[0].replace(/^eq\./, ""), from = q("day").find(d => d.startsWith("gte.")).slice(4), to = q("day").find(d => d.startsWith("lte.")).slice(4);
      if (state.off.some(s => find(s)?.id === school)) return { status: 200, body: "[]" };
      return { status: 200, body: JSON.stringify(state.days.filter(d => d.school_id === school && d.day >= from && d.day <= to).sort((a, b) => a.day < b.day ? -1 : 1).slice(0, 1000)) };
    },
  };
}

// Weekdays of a month with a made-up menu. off: { "2027-01-18": "No school" }.
export function sampleMonth(month, foods, off = {}) {
  const [y, m] = month.split("-").map(Number), out = {};
  for (let d = 1; d <= new Date(y, m, 0).getDate(); d++) {
    const k = `${month}-${String(d).padStart(2, "0")}`, w = new Date(y, m - 1, d).getDay();
    if (w && w !== 6) out[k] = k in off ? off[k] : foods[d % foods.length];
  }
  return out;
}
export const LUNCHES = [["Chicken Noodle Soup", "Breadstick", "Carrots", "Pears"], ["Bean Burrito", "Corn", "Orange"], ["Pizza", "Green Salad", "Apple"], ["Teriyaki Chicken", "Rice", "Broccoli"], ["Sloppy Joe", "Tater Tots", "Peaches"]];
export const BREAKFASTS = [["Oatmeal", "Raisins", "Milk"], ["Egg Sandwich", "Banana", "Milk"], ["Waffles", "Berries", "Milk"]];
export const BREAKS = [["Granola Bar", "Cheese Stick"], ["Muffin", "Apple Slices"]];

// Hellgate with this month and the next one published, and with SAMPLES the made-up schools too. Change it while it runs:
//   POST /pretend {"on":false} the planner can't be reached · {"site":false} the app's own site can't · {"hide":"pine-ridge"} its app is off, {"show":…} on · {"more":true} ten more schools, false takes them away · {"edit":["hellgate",{"brand":{…},"logo_url":"…"}]} "Name, logo & colors" · {"publish":["hellgate","lunch","2027-01",{…}]}
export async function startPlanner({ port, samples = false, from = new Date(), host = "127.0.0.1", publish = true }) {
  const planner = makePlanner(), address = `http://localhost:${port}`;
  const months = [0, 1].map(n => { const d = new Date(from.getFullYear(), from.getMonth() + n, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; });
  if (samples) for (const s of SAMPLES) planner.addSample(s, address);
  if (publish) for (const mk of months) {
    if (!samples) for (const [meal, foods] of [["lunch", LUNCHES], ["breakfast", BREAKFASTS], ["break", BREAKS]]) planner.publish("hellgate", meal, mk, sampleMonth(mk, foods));
    else for (const s of SAMPLES) if (s.lunch) for (const meal of s.record.meals) planner.publish(s.record.id, meal, mk, sampleMonth(mk, meal === "lunch" ? s.lunch : meal === "breakfast" ? [["Bagel", "Yogurt", "Fruit"]] : [["Trail Mix", "Milk"]]));
  }
  const server = http.createServer(async (q, r) => {
    if (q.method === "POST" && q.url === "/pretend") {
      let body = ""; for await (const c of q) body += c;
      const o = JSON.parse(body);
      for (const k of ["on", "site"]) if (k in o) planner.state[k] = o[k];
      if (o.hide) planner.app(o.hide, false);
      if (o.show) planner.app(o.show, true);
      if ("more" in o) {
        planner.state.schools = planner.state.schools.filter(s => !MORE.some(m => m.record.id === s.slug));
        if (o.more) for (const s of MORE) planner.addSample(s, address);
      }
      if (o.edit) Object.assign(planner.find(o.edit[0]), o.edit[1]);
      if (o.publish) planner.publish(...o.publish);
      return r.writeHead(204).end();
    }
    const a = planner.answer(address + q.url, q.headers.apikey);
    r.writeHead(a.status, { "Content-Type": a.type || "application/json" }).end(a.body);
  });
  await new Promise(done => server.listen(port, host, done));
  return { ...planner, address, server };
}
