// What a school is: the one place that says what a school's record may hold. Used by the add-a-school site
// (schools-site/), by the app's server (menu/school-store.mjs, menu/planner.mjs) and by the tests.
//
// A school's record, as the add-a-school site saves it:
//   { id, on, name, full, town, main, high, light?, line?, meals, breakNote, salad, logo }
// The list the apps read (/data/schools.json) has only the schools that are switched on, with every shade worked out.
import { shades, HEX } from "../schools-site/web/colors.js";
import { plainText, safeParse } from "./schema.mjs";

// Hellgate was the first school, before there were others. Its menu, calendar and logo keep their old addresses, so
// older versions of the apps, widgets and calendar subscriptions go on working.
export const FIRST_SCHOOL = "hellgate";
export const FIRST_LOGO = "hellgate-000000000000.png";   // stands for web/img/hawks-logo.png

export const MOST_SCHOOLS = 3;                            // a family can pick this many
export const SCHOOL_ID = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;
export const LOGO_FILE = /^[a-z0-9-]{1,40}-[0-9a-f]{12}\.png$/;
export const LOGO_SIZE = { w: 774, h: 448 };              // every logo is fitted into this, with a clear background
export const MEAL_IDS = ["breakfast", "break", "lunch"];
const MAX_LISTED = 500;

export const HELLGATE = Object.freeze({
  id: FIRST_SCHOOL, on: true,
  name: "Hellgate Hawks", full: "Hellgate Elementary K-8", town: "Missoula, Montana",
  main: "#29610B", high: "#F2C200", light: "#5DB52C", line: "#7A5E00",
  meals: ["breakfast", "break", "lunch"], breakNote: "Middle school",
  salad: { 1: "Salad bar: Bldg 3 and 4", 2: "No salad bar Tue", 3: "Salad bar: Bldg 4", 4: "Salad bar: Bldg 4", 5: "Salad bar: Bldg 3 and 4" },
  logo: FIRST_LOGO,
});

const isObj = v => !!v && typeof v === "object" && !Array.isArray(v);
const line = (v, max) => typeof v === "string" && v === v.trim() && plainText(v, max);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Checks one record. Returns a clean copy, or what's wrong with it, field by field, in words for the person filling it in.
export function checkSchool(r) {
  const bad = {};
  if (!isObj(r)) return { school: null, problems: { form: "Nothing to save." } };
  if (typeof r.id !== "string" || !SCHOOL_ID.test(r.id)) bad.id = "Use small letters, numbers and dashes, like pine-ridge.";
  if (!line(r.name, 40)) bad.name = "Type the school's name (40 letters or fewer).";
  if (r.full && !line(r.full, 80)) bad.full = "Use 80 letters or fewer.";
  if (!line(r.town, 40)) bad.town = "Type the town, like Missoula, Montana.";
  if (!HEX.test(r.main)) bad.main = "Pick a color, or type a code like #29610B.";
  if (!HEX.test(r.high)) bad.high = "Pick a color, or type a code like #F2C200.";
  for (const k of ["light", "line"]) if (r[k] && !HEX.test(r[k])) bad[k] = "That isn't a color code.";
  const meals = Array.isArray(r.meals) ? MEAL_IDS.filter(m => r.meals.includes(m)) : [];
  if (!meals.includes("breakfast") && !meals.includes("lunch")) bad.meals = "Pick breakfast, lunch, or both.";
  if (r.breakNote && !line(r.breakNote, 30)) bad.breakNote = "Use 30 letters or fewer.";
  let salad = null;
  if (r.salad) {
    if (!isObj(r.salad) || Object.entries(r.salad).some(([d, t]) => !/^[1-5]$/.test(d) || (t && !line(t, 60)))) bad.salad = "Use 60 letters or fewer for each day.";
    else { salad = Object.fromEntries(Object.entries(r.salad).filter(([, t]) => t)); if (!Object.keys(salad).length) salad = null; }
  }
  if (!LOGO_FILE.test(r.logo || "") || !(r.logo || "").startsWith(r.id + "-")) bad.logo = "Add the school's logo.";
  if (Object.keys(bad).length) return { school: null, problems: bad };
  const school = { id: r.id, on: r.on === true, name: r.name, full: r.full || "", town: r.town, main: r.main, high: r.high };
  if (r.light) school.light = r.light;
  if (r.line) school.line = r.line;
  return { school: { ...school, meals, breakNote: meals.includes("break") ? r.breakNote || "" : "", salad, logo: r.logo }, problems: null };
}

// The list the add-a-school site hands to the app's server: only the schools that are on, by name.
export function makeList(records, updated = new Date().toISOString()) {
  const schools = records.map(r => checkSchool(r).school).filter(s => s && s.on).map(s => {
    const { main, high, light, line } = shades(s);
    return { id: s.id, name: s.name, full: s.full, town: s.town, colors: { main, high, light, line }, meals: s.meals, breakNote: s.breakNote, salad: s.salad, logo: s.logo };
  });
  return { v: 1, updated, schools: schools.sort((a, b) => a.name.localeCompare(b.name, "en")) };
}

// Reads such a list again on the app's side and refuses anything odd (throws).
export function readList(text) {
  const o = typeof text === "string" ? safeParse(text) : text;
  if (!isObj(o) || o.v !== 1 || !Array.isArray(o.schools) || o.schools.length > MAX_LISTED) throw new Error("not a list of schools");
  if (typeof o.updated !== "string" || !/^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(o.updated)) throw new Error("no date on the list");
  const seen = new Set();
  const schools = o.schools.map(s => {
    if (!isObj(s) || !isObj(s.colors)) throw new Error("not a school");
    const { school, problems } = checkSchool({ ...s, on: true, main: s.colors.main, high: s.colors.high, light: s.colors.light, line: s.colors.line });
    if (problems) throw new Error(`school ${String(s.id).slice(0, 40)}: ${Object.keys(problems).join(", ")}`);
    if (!school.light || !school.line) throw new Error(`school ${school.id}: colors`);
    if (seen.has(school.id)) throw new Error(`school ${school.id} is there twice`);
    seen.add(school.id);
    return { id: school.id, name: school.name, full: school.full, town: school.town, colors: { main: school.main, high: school.high, light: school.light, line: school.line }, meals: school.meals, breakNote: school.breakNote, salad: school.salad, logo: school.logo };
  });
  return { v: 1, updated: o.updated, schools };
}

// Where a school's things are on the app's site (addresses from the site's front page).
export const menuPath = id => id === FIRST_SCHOOL ? "data/menu.json" : `data/schools/${id}/menu.json`;
export const calendarPath = id => id === FIRST_SCHOOL ? "calendar.ics" : `data/schools/${id}/calendar.ics`;
export const logoPath = s => s.logo === FIRST_LOGO ? "img/hawks-logo.png" : `data/schools/${s.id}/${s.logo}`;

// What the apps get at /data/schools.json.
export function listForApps(list) {
  return { ...list, schools: list.schools.map(s => ({ ...s, logo: logoPath(s), menu: menuPath(s.id), calendar: calendarPath(s.id) })) };
}

export const BUILT_IN = makeList([HELLGATE], "2026-12-26T00:00:00.000Z");

// The menu.json of a school with nothing posted yet.
export const EMPTY_MENU = { months: {}, days: {}, noLunch: [], typed: {}, breakfast: { months: {}, days: {}, noLunch: [] } };
export const sameSchools = (a, b) => same(a.schools, b.schools);
