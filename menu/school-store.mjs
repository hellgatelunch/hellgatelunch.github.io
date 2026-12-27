// What the apps read about schools: the list, and each school's menu, calendar and logo.
//
// Schools and menus come from the menu planner (menu/planner.mjs). With the planner switched off (PLANNER=off), the list is
// this server's own copy of the one on the add-a-school site: that site calls
// /api/schools-changed after every change, and this copies the new list and any new logos into a Netlify Blobs store.
// The apps only ever read this copy, so they go on working when the add-a-school site is down. Nothing secret passes
// between the two: the list is public anyway, and it's always fetched from the one address set in SCHOOLS_SITE.
//
// Keys in the store:  list.json · logos/<file>
import { makeIcs } from "./calendar.mjs";
import { pngProblem, safeParse } from "./schema.mjs";
import { BUILT_IN, FIRST_LOGO, FIRST_SCHOOL, LOGO_FILE, SCHOOL_ID, listForApps, readList, sameSchools } from "./schools.mjs";
import { plannerList, plannerLogo, plannerMenu } from "./planner.mjs";
import { SITE } from "./site-store.mjs";

const MAX_LIST = 1024 * 1024, MAX_LOGO = 2 * 1024 * 1024;
const bytes = buf => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length);

// The schools that are on. Before the first copy (or if the copy can't be read), just Hellgate.
export async function schoolList(store) {
  const text = await store.get("list.json", { type: "text" });
  if (!text) return BUILT_IN;
  try { return readList(text); } catch (e) { return BUILT_IN; }
}

async function fetchLimited(get, url, max) {
  const r = await get(url, { redirect: "error", signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`${new URL(url).pathname}: ${r.status}`);
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length > max) throw new Error(`${new URL(url).pathname}: too big`);
  return buf;
}

// Copies the list from the add-a-school site. Logos first, then the list that uses them, then the logos no longer used.
// Anything odd: nothing changes.
export async function pullSchools({ store, from, get = fetch, purge, log = console.log }) {
  let origin;
  try { origin = new URL(from).origin; } catch (e) { return { ok: false, changed: false, message: "No add-a-school site is set." }; }
  try {
    const list = readList((await fetchLimited(get, origin + "/public/schools.json", MAX_LIST)).toString("utf8"));
    const wanted = new Set(list.schools.map(s => s.logo).filter(f => f !== FIRST_LOGO));
    const have = new Set((await store.list({ prefix: "logos/" })).blobs.map(b => b.key).filter(k => k.startsWith("logos/")));
    for (const file of wanted) {
      if (have.has("logos/" + file)) continue;
      const png = await fetchLimited(get, origin + "/public/logos/" + file, MAX_LOGO), why = pngProblem(png, MAX_LOGO);
      if (why) throw new Error(`logo ${file}: ${why}`);
      await store.set("logos/" + file, bytes(png));
    }
    const before = await schoolList(store), changed = !sameSchools(before, list);
    await store.set("list.json", JSON.stringify(list));
    for (const key of have) if (!wanted.has(key.slice(6))) await store.delete(key);
    if (changed && purge) { try { await purge(); } catch (e) { log("Couldn't clear the cache: " + e.message); } }
    return { ok: true, changed, updated: list.updated, count: list.schools.length, message: changed ? `The app now has ${list.schools.length} school${list.schools.length === 1 ? "" : "s"}.` : "No school changes." };
  } catch (e) {
    return { ok: false, changed: false, message: "Couldn't copy the school list; keeping the old one: " + e.message };
  }
}

// A school's menu (Hellgate's keeps its old place). A school with nothing posted yet gets an empty menu.
export const EMPTY_MENU = { months: {}, days: {}, noLunch: [], typed: {}, breakfast: { months: {}, days: {}, noLunch: [] } };
export async function schoolMenuText(menus, id) {
  return (await menus.get(`schools/${id}/menu.json`, { type: "text" })) || JSON.stringify(EMPTY_MENU);
}

const JSON_TYPE = "application/json; charset=utf-8", MISSING = { status: 404, body: "Not found", type: "text/plain; charset=utf-8" };
const ADDRESS = /^\/data\/schools\/([a-z0-9-]{1,40})\/([a-z0-9-]+\.(?:json|ics|png))$/;
export async function serveSchools({ store, menus, pathname, planner = null, now, log }) {
  if (planner) return servePlanner({ store, planner, now, log }, menus, pathname);
  const list = await schoolList(store);
  if (pathname === "/data/schools.json") return { status: 200, body: JSON.stringify(listForApps(list)), type: JSON_TYPE };
  const m = ADDRESS.exec(pathname);
  const school = m && SCHOOL_ID.test(m[1]) && list.schools.find(s => s.id === m[1]);
  if (!school) return MISSING;
  if (m[2] === "menu.json") return { status: 200, body: await schoolMenuText(menus, school.id), type: JSON_TYPE };
  if (m[2] === "calendar.ics") return { status: 200, body: makeIcs(safeParse(await schoolMenuText(menus, school.id)), SITE, school), type: "text/calendar; charset=utf-8" };
  if (m[2] === school.logo && LOGO_FILE.test(m[2])) {
    const png = await store.get("logos/" + m[2], { type: "arrayBuffer" });
    if (png) return { status: 200, body: Buffer.from(png), type: "image/png", forever: true };
  }
  return MISSING;
}

// The same addresses, from the planner.
async function servePlanner(o, menus, pathname) {
  if (pathname === "/data/schools.json") return { status: 200, body: JSON.stringify(await plannerList(o)), type: JSON_TYPE };
  const [, id, file] = ADDRESS.exec(pathname) || [];
  if (!id || !SCHOOL_ID.test(id)) return MISSING;
  if (LOGO_FILE.test(file)) {
    const png = await plannerLogo(o, id, file);
    return png ? { status: 200, body: png, type: "image/png", forever: true } : MISSING;
  }
  if (file !== "menu.json" && file !== "calendar.ics") return MISSING;
  const { school, menu } = await plannerMenu(o, id, await schoolMenuText(menus, id));
  if (!school) return MISSING;
  return file === "menu.json" ? { status: 200, body: JSON.stringify(menu), type: JSON_TYPE } : { status: 200, body: makeIcs(menu, SITE, school), type: "text/calendar; charset=utf-8" };
}

// Every school that is on, with its menu: for the evening reminder. first: Hellgate's menu.json without the planner.
export async function allMenus({ store, menus, first, planner = null, now, log }) {
  const o = { store, planner, now, log }, { schools } = planner ? await plannerList(o) : await schoolList(store);
  return Promise.all(schools.map(async s => {
    const text = s.id === FIRST_SCHOOL ? first : await schoolMenuText(menus, s.id);
    let menu = text ? safeParse(text) : null;
    if (menu && planner) try { ({ menu } = await plannerMenu(o, s.id, text)); } catch (e) { (log || console.log)(`${s.id} without the published menus: ${e.message}`); }
    return { id: s.id, name: s.name, menu };
  }));
}
