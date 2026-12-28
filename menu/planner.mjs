// Reads the school menu planner: which schools there are, and the menus each one has published. The planner is a separate
// website where a school's staff build a month and press Publish. What it shares is described in its docs/PHONE-APP.md.
//
// Only this site's server asks the planner. It turns the answer into the files the apps have always read
// (/data/schools.json, menu.json, calendar.ics), so both apps, every widget, the reminders and the calendar use it, and
// older versions of the apps do too. The last good answer is kept, so the menus still show if the planner can't be reached.
//
// Reading only, with the planner's publishable key. That key is made to be public: it can see schools that are switched on
// and menus that are published, and nothing else. A secret key must never be used here, and is refused.
//
// Keys in the store:  planner/schools.json · planner/days/<school>.json · planner/logos/<file>
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { PNG } from "pngjs";
import { shades } from "../schools-site/web/colors.js";
import { ROOT } from "../lib/root.mjs";
import { schoolClock } from "./reminder.mjs";
import { cleanText, isDate, safeParse } from "./schema.mjs";
import { BUILT_IN, EMPTY_MENU, FIRST_SCHOOL, HELLGATE, LOGO_SIZE, MEAL_IDS, SCHOOL_ID, calendarPath, listForApps, logoPath, menuPath } from "./schools.mjs";

const ADDRESS = "https://saaufoehjnfyxamuemko.supabase.co", KEY = "sb_publishable_f0CWDJan7uYAn0p8RfIrGQ_VX3M_CiS";
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
// The end of the file name that stands for a school without a logo yet: a graduation cap (menu/school-logo.png).
const NO_LOGO = "-000000000000.png";
const MAX_ANSWER = 3 * 1024 * 1024, MAX_LOGO = 2 * 1024 * 1024;

const isObj = v => !!v && typeof v === "object" && !Array.isArray(v);
const words = (v, max) => typeof v === "string" ? cleanText(v).replace(/[<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, max).trim() : "";
const pad = n => String(n).padStart(2, "0");
const weekday = k => new Date(k + "T00:00:00Z").getUTCDay();
const bytes = buf => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length);

async function download(get, url, max, headers = {}) {
  const r = await get(url, { headers, redirect: "error", signal: AbortSignal.timeout(6000) });
  if (!r.ok) throw new Error(`the planner answered ${r.status}`);
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length > max) throw new Error("the planner's answer is too big");
  return buf;
}

// The planner to read from, or null when it's switched off (PLANNER=off in the site's settings).
// PLANNER_URL, PLANNER_KEY and PLANNER_DAY (what day it is) are for trying things out with a pretend one (tools/pretend-planner.mjs).
export function openPlanner({ env = process.env, get = fetch } = {}) {
  if (env.PLANNER === "off") return null;
  const key = env.PLANNER_KEY || KEY;
  if (!/^sb_publishable_[\w-]+$/.test(key)) throw new Error("Only the planner's publishable key may be used here.");
  const { origin } = new URL(env.PLANNER_URL || ADDRESS);
  return {
    origin, get, today: env.PLANNER_DAY ? new Date(env.PLANNER_DAY + "T18:00:00Z") : null,
    async ask(path) {
      const o = safeParse((await download(get, origin + "/rest/v1/" + path, MAX_ANSWER, { apikey: key, Accept: "application/json" })).toString("utf8"));
      if (!Array.isArray(o)) throw new Error("the planner's answer isn't a list");
      return o;
    },
  };
}

// ---------- schools ----------

// ["Building 3", "Building 4"] → "Salad bar: Bldg 3 and 4".
function saladLine(places, day) {
  const names = places.map(p => words(p, 40)).filter(Boolean);
  if (!names.length) return `No salad bar ${DOW[day]}`;
  const same = names.every(n => /^Building \S+$/.test(n)), short = same ? names.map(n => n.slice(9)) : names;
  return words(`Salad bar: ${same ? "Bldg " : ""}${short.length > 1 ? short.slice(0, -1).join(", ") + " and " + short.at(-1) : short[0]}`, 60);
}
function saladOf(row, lunch) {
  const plan = isObj(row.settings) && row.settings.saladBar;
  if (!lunch || lunch.salad_bar !== true || !isObj(plan)) return null;
  const days = [1, 2, 3, 4, 5].filter(d => Array.isArray(plan[d]));
  if (!days.some(d => plan[d].length)) return null;
  return Object.fromEntries(days.map(d => [d, saladLine(plan[d], d)]));
}
const color = v => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? v.toUpperCase() : null;
// Logos are uploaded in the planner, so they're at the planner's own address. Nothing else is ever fetched.
function logoAddress(v, origin) {
  try { const u = new URL(v); return u.origin === origin && !u.username && !u.password ? u.href : null; } catch (e) { return null; }
}

// One school from the planner, as the apps read it. planner: what only this server needs. null: nothing the app can show.
function schoolFrom(row, origin) {
  if (!isObj(row) || !SCHOOL_ID.test(row.slug || "") || !/^[0-9a-f-]{36}$/.test(row.id || "")) return null;
  const first = row.slug === FIRST_SCHOOL, name = words(row.name, 60), brand = isObj(row.brand) ? row.brand : {};
  const served = new Map((Array.isArray(row.meals) ? row.meals : []).filter(isObj).map(m => [m.key, m])), meals = MEAL_IDS.filter(m => served.has(m));
  if (!name || !(meals.includes("breakfast") || meals.includes("lunch"))) return null;
  // The planner's deep color goes behind white words, its bright one is the highlight.
  const main = color(brand.accent) || color(brand.primary) || "#37474F", high = color(brand.primary) || "#FFC845";
  const own = first && main === HELLGATE.main && high === HELLGATE.high ? HELLGATE : {}, c = shades({ main, high, light: own.light, line: own.line });
  const at = logoAddress(row.logo_url, origin), file = at && `${row.slug}-${crypto.createHash("sha256").update(at).digest("hex").slice(0, 12)}.png`;
  const school = {
    id: row.slug,
    // Hellgate keeps the name it has always had in the app, and its town until the planner has one.
    name: first ? HELLGATE.name : name, full: first ? name : "", town: words(isObj(row.settings) ? row.settings.town : "", 40) || (first ? HELLGATE.town : ""),
    colors: { main: c.main, high: c.high, light: c.light, line: c.line },
    meals, breakNote: meals.includes("break") ? words(served.get("break").sublabel, 40) : "", salad: saladOf(row, served.get("lunch")),
    logo: file || !first ? `data/schools/${row.slug}/${file || row.slug + NO_LOGO}` : logoPath(HELLGATE),
    menu: menuPath(row.slug), calendar: calendarPath(row.slug),
  };
  return { ...school, planner: { id: row.id, logo: at, file } };
}

const forApps = ({ planner, ...school }) => school;
const saved = async (store, key) => { try { return safeParse(await store.get(key, { type: "text" })); } catch (e) { return null; } };
// Only written when something changed. If that fails, the answer is still good.
async function keep(store, key, was, now) { if (JSON.stringify(was) !== JSON.stringify(now)) try { await store.set(key, JSON.stringify(now)); } catch (e) { console.log(`${key} wasn't kept: ${e.message}`); } }

const SCHOOLS = "schools?select=id,slug,name,timezone,brand,logo_url,settings,meals(key,sublabel,sort,salad_bar)&order=name&limit=1000";
// Every school whose app is turned on in the planner (none is an answer too). Without an answer from the planner: the last ones it gave, or null if it never did.
export async function plannerSchools({ planner, store, log = console.log }) {
  const [answer, was] = await Promise.all([planner.ask(SCHOOLS).catch(e => e), saved(store, "planner/schools.json")]);
  try {
    if (answer instanceof Error) throw answer;
    const seen = new Set(), schools = answer.map(row => schoolFrom(row, planner.origin)).filter(s => s && !seen.has(s.id) && seen.add(s.id));
    if (answer.length && !schools.length) throw new Error("none of the planner's schools can be used");
    schools.sort((a, b) => a.name.localeCompare(b.name, "en"));
    await keep(store, "planner/schools.json", was, schools);
    return schools;
  } catch (e) {
    log("Keeping the last school list: " + e.message);
    return Array.isArray(was) ? was : null;
  }
}
// What the apps get at /data/schools.json.
export async function plannerList(o) {
  const schools = await plannerSchools(o);
  return schools ? { v: 1, updated: (o.now || new Date()).toISOString(), schools: schools.map(forApps) } : listForApps(BUILT_IN);
}
// One school. The saved list is enough for one we know; a new one is looked up. null: its app is off. undefined: the
// planner has never answered.
async function findSchool(o, id) {
  const was = await saved(o.store, "planner/schools.json"), hit = Array.isArray(was) && was.find(s => s.id === id);
  if (hit) return hit;
  const list = await plannerSchools(o);
  return list ? list.find(s => s.id === id) || null : undefined;
}

// ---------- menus ----------

// Last month to two months ahead, in Montana.
export function span(now = new Date()) {
  const [y, m] = schoolClock(now).date.split("-").map(Number), day = (n, d) => new Date(Date.UTC(y, m - 1 + n, d)).toISOString().slice(0, 10);
  return { from: day(-1, 1), to: day(3, 0) };
}
function cleanRows(rows) {
  const out = [];
  for (const r of rows) {
    if (!isObj(r) || !MEAL_IDS.includes(r.meal_key) || !isDate(r.day) || [0, 6].includes(weekday(r.day))) continue;
    const items = r.closed === true || !Array.isArray(r.items) ? [] : r.items.map(i => words(i, 160)).filter(Boolean).slice(0, 12);
    if (!items.length && r.closed !== true) continue;
    const at = typeof r.published_at === "string" && isDate(r.published_at.slice(0, 10)) ? r.published_at.slice(0, 10) : "";
    out.push({ meal: r.meal_key, day: r.day, ...(items.length ? { items } : { off: words(r.note, 80) || "No school" }), at });
  }
  return out.sort((a, b) => a.day < b.day ? -1 : a.day > b.day ? 1 : 0);
}
async function plannerDays({ planner, store, now, log = console.log }, school) {
  const { from, to } = span(now || planner.today || new Date()), key = `planner/days/${school.id}.json`;
  const [answer, was] = await Promise.all([
    planner.ask(`published_days?select=meal_key,day,items,closed,note,published_at&school_id=eq.${school.planner.id}&day=gte.${from}&day=lte.${to}&order=day&limit=1000`).catch(e => e),
    saved(store, key),
  ]);
  if (answer instanceof Error) { log(`Keeping ${school.id}'s last menus: ${answer.message}`); return Array.isArray(was) ? was : []; }
  const rows = cleanRows(answer);
  await keep(store, key, was, rows);
  return rows;
}

const sorted = o => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a < b ? -1 : 1));
function weekdays(mk, last) {
  const out = [];
  for (let d = 1; `${mk}-${pad(d)}` <= last; d++) { const k = `${mk}-${pad(d)}`; if (isDate(k) && ![0, 6].includes(weekday(k))) out.push(k); }
  return out;
}

// Puts the published months into a menu.json. base: the menu the app has without the planner; each of its months stays until
// the planner has that month for that meal. In a published month a weekday with nothing on it says "Nothing listed"; after
// the last day that was filled in, and in a month that isn't published, it's "not posted yet".
export function addPublished(base, rows) {
  const copy = p => ({ months: { ...(p && p.months) }, days: { ...(p && p.days) }, noLunch: [...((p && p.noLunch) || [])] });
  const lunch = copy(base), breakfast = copy(base.breakfast), typed = { ...base.typed }, brk = { ...(base.break && base.break.days) };
  const groups = new Map(), planned = new Set(); // planned: the months of the year with a break menu of their own
  for (const r of rows) { const k = r.meal + r.day.slice(0, 7); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
  for (const list of groups.values()) {
    const { meal, day } = list[0], mk = day.slice(0, 7), served = list.some(r => r.items);
    const says = new Map(list.map(r => [r.day, r.items ? { items: r.items } : { off: r.off }]));
    if (meal === "break") {
      if (!served) continue;
      for (const k of Object.keys(brk)) if (k.startsWith(mk)) delete brk[k];
      for (const [k, v] of says) if (v.items) brk[k] = v;
      planned.add(Number(mk.slice(5)));
      continue;
    }
    const to = meal === "lunch" ? lunch : breakfast;
    // Only days off so far, like a break marked ahead: they fill the gaps, and leave the menu that's there alone.
    if (!served) { for (const [k, v] of says) if (!to.days[k] && !to.noLunch.includes(k) && !(meal === "lunch" && Object.hasOwn(typed, k))) to.days[k] = v; continue; }
    for (const k of Object.keys(to.days)) if (k.startsWith(mk)) delete to.days[k];
    to.noLunch = to.noLunch.filter(k => !k.startsWith(mk));
    if (meal === "lunch") for (const k of Object.keys(typed)) if (k.startsWith(mk)) delete typed[k];
    to.months[mk] = { name: `${MONTHS[mk.slice(5) - 1]} ${mk.slice(0, 4)}`, cut: list.map(r => r.at).sort().at(-1) || `${mk}-01`, ok: true };
    for (const k of weekdays(mk, list.at(-1).day)) if (says.has(k)) to.days[k] = says.get(k); else to.noLunch.push(k);
  }
  const tidy = p => ({ months: sorted(p.months), days: sorted(p.days), noLunch: [...new Set(p.noLunch)].sort() });
  const out = { ...base, ...tidy(lunch), typed, breakfast: tidy(breakfast) };
  // The break menu that is the same every week steps aside in a month the planner has.
  if (planned.size) out.break = { ...base.break, ...(base.break && base.break.menus ? { menus: base.break.menus.map(m => ({ ...m, months: m.months.filter(n => !planned.has(n)) })).filter(m => m.months.length) } : {}), days: sorted(brk) };
  return out;
}

// A school's menu with everything it has published. baseText: the menu.json there is without the planner. A school whose
// app is off has an empty one, for the calendars and older apps that still ask for it.
export async function plannerMenu(o, id, baseText) {
  const base = safeParse(baseText), school = await findSchool(o, id);
  return { school: school ? forApps(school) : null, menu: school ? addPublished(base, await plannerDays(o, school)) : school === null ? EMPTY_MENU : base };
}

// ---------- logos ----------

// Any PNG → the app's logo size: clear edges cut off, fitted in the middle, nothing in the file but the picture.
export function fitLogo(buf) {
  if (buf.length < 45 || buf.length > MAX_LOGO || buf.readUInt32BE(0) !== 0x89504e47) return null;
  const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20);
  if (!w || !h || w > 4000 || h > 4000 || w * h > 8e6) return null;
  let src;
  try { src = PNG.sync.read(buf); } catch (e) { return null; }
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (src.data[(y * w + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < x0) return null;
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1, { w: W, h: H } = LOGO_SIZE, k = Math.min(W / bw, H / bh), dw = Math.max(1, Math.round(bw * k)), dh = Math.max(1, Math.round(bh * k));
  const out = new PNG({ width: W, height: H }), left = (W - dw) >> 1, top = (H - dh) >> 1, r = Math.max(1, 1 / k);
  // Each new dot is the average of the old ones under it, weighted by how much they cover it (and by how solid they are).
  const near = (at, from, size) => {
    const c = (at + 0.5) / k, a = c - r / 2, b = c + r / 2, list = [];
    for (let i = Math.floor(a); i < b; i++) { const part = Math.min(b, i + 1) - Math.max(a, i); if (part > 0) list.push([from + Math.max(0, Math.min(size - 1, i)), part]); }
    return list;
  };
  const cols = Array.from({ length: dw }, (_, x) => near(x, x0, bw));
  for (let y = 0; y < dh; y++) {
    const lines = near(y, y0, bh);
    for (let x = 0; x < dw; x++) {
      let R = 0, G = 0, B = 0, A = 0, all = 0;
      for (const [sy, py] of lines) for (const [sx, px] of cols[x]) {
        const i = (sy * w + sx) * 4, p = py * px, a = src.data[i + 3] * p;
        R += src.data[i] * a; G += src.data[i + 1] * a; B += src.data[i + 2] * a; A += a; all += p;
      }
      if (A) out.data.set([Math.round(R / A), Math.round(G / A), Math.round(B / A), Math.round(A / all)], ((y + top) * W + x + left) * 4);
    }
  }
  return PNG.sync.write(out);
}

// A school's logo, copied from the planner the first time someone asks for it. null: there's none that can be used.
export async function plannerLogo(o, id, file) {
  const school = await findSchool(o, id);
  if (!school || !school.logo.endsWith("/" + file)) return null;
  if (!school.planner.file) return fs.readFileSync(path.join(ROOT, "menu", "school-logo.png"));
  const key = "planner/logos/" + file, have = await o.store.get(key, { type: "arrayBuffer" });
  if (have) return Buffer.from(have);
  try {
    const png = fitLogo(await download(o.planner.get, school.planner.logo, MAX_LOGO));
    if (!png) throw new Error("it isn't a PNG the app can use");
    // If it can't be kept, or the school's old one can't be cleared away, the logo is still good.
    try {
      await o.store.set(key, bytes(png));
      const old = new RegExp(`^planner/logos/${id}-[0-9a-f]{12}\\.png$`);
      for (const b of (await o.store.list({ prefix: `planner/logos/${id}-` })).blobs) if (old.test(b.key) && b.key !== key) await o.store.delete(b.key);
    } catch (e) { (o.log || console.log)(`${id}'s logo wasn't kept: ${e.message}`); }
    return png;
  } catch (e) { (o.log || console.log)(`${id}'s logo: ${e.message}`); return null; }
}
