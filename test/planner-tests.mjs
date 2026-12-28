// Reading the school menu planner (menu/planner.mjs): what it publishes ends up in the files the apps read, what the app
// already has stays until then, and nothing is lost when the planner can't be reached. Uses a pretend planner; with
// LIVE=1 it also looks at the real one, reading only.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PNG } from "pngjs";
import * as P from "../menu/planner.mjs";
import * as S from "../menu/schools.mjs";
import { allMenus, serveSchools } from "../menu/school-store.mjs";
import { serve } from "../menu/site-store.mjs";
import { reminderFor } from "../menu/reminder.mjs";
import { HELLGATE, KEY, makePlanner, sampleMonth } from "../tools/pretend-planner.mjs";
import { SAMPLES } from "../tools/sample-schools.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
let failed = 0;
async function test(name, fn) {
  try { await fn(); console.log("  ok    " + name); }
  catch (e) { failed++; console.log("  FAIL  " + name + "\n        " + String(e.stack || e).split("\n").slice(0, 14).join("\n        ")); }
}
const memStore = () => {
  const m = new Map();
  return {
    m,
    async get(k, o = {}) { if (!m.has(k)) return null; const v = m.get(k); return o.type === "arrayBuffer" ? new Uint8Array(v).buffer : typeof v === "string" ? v : Buffer.from(v).toString("utf8"); },
    async set(k, v) { m.set(k, typeof v === "string" ? v : Buffer.from(v)); },
    async delete(k) { m.delete(k); },
    async list({ prefix = "" } = {}) { return { blobs: [...m.keys()].filter(k => k.startsWith(prefix)).map(key => ({ key })) }; },
  };
};
const AT = "https://planner.example", NOW = new Date("2026-12-26T18:00:00Z");
function setup(schools) {
  const pretend = makePlanner(schools ? { schools } : {}), sent = [];
  const get = async (url, o = {}) => {
    sent.push({ url, ...o });
    const a = pretend.answer(url, o.headers?.apikey);
    return new Response(a.body, { status: a.status });
  };
  const o = { planner: P.openPlanner({ env: { PLANNER_URL: AT, PLANNER_KEY: KEY }, get }), store: memStore(), now: NOW, log: () => {} };
  return { ...pretend, sent, o, menu: async (base, id = "hellgate") => (await P.plannerMenu(o, id, JSON.stringify(base))).menu, list: async () => (await P.plannerList(o)).schools };
}
const CURRENT = JSON.parse(fs.readFileSync(path.join(ROOT, "web/data/menu.json"), "utf8"));
const base = () => ({
  page: "x", months: { "2026-12": { name: "December 2026", source: "s", cut: "2026-12-01", ok: true }, "2027-01": { name: "January 2027", source: "s", cut: "2026-12-20", ok: true } },
  days: { "2026-12-15": { items: ["Old Dec"] }, "2027-01-04": { items: ["Old Jan"] }, "2027-01-29": { img: "cells/2027-01-29.png", w: 5, h: 5, mask: true } }, noLunch: ["2027-01-05"],
  typed: { "2026-12-16": ["Typed Dec"], "2027-01-06": ["Typed Jan"], "2027-01-07": null },
  breakfast: { months: {}, days: { "2027-01-04": { items: ["Old Bagel"] } }, noLunch: [] },
  break: { note: "n", always: ["Milk"], menus: [{ months: [12, 1], days: [["a"], ["b"], ["c"], ["d"], ["e"]] }] },
});

console.log("The menu planner: menus");
await test("only a publishable key is ever used", () => {
  for (const k of ["sb_secret_abc", "eyJhbGciOiJIUzI1NiJ9.x.y", "service_role"]) assert.throws(() => P.openPlanner({ env: { PLANNER_KEY: k } }), /publishable/);
  assert.equal(P.openPlanner({ env: { PLANNER: "off" } }), null);
  assert.doesNotMatch(fs.readFileSync(path.join(ROOT, "menu/planner.mjs"), "utf8"), /sb_secret_[a-z0-9]|service_role["']/i);
});
await test("nothing published: Hellgate's menus are exactly what they were", async () => {
  const t = setup();
  assert.deepEqual(await t.menu(CURRENT), CURRENT);
  assert.deepEqual(await t.menu(base()), base());
});
await test("a published month takes that meal's place for that month, and nothing else changes", async () => {
  const t = setup(), was = base();
  t.publish("hellgate", "lunch", "2027-01", sampleMonth("2027-01", [["Chili", "Roll"]], { "2027-01-18": "No school: MLK Day", "2027-01-19": "" }));
  const m = await t.menu(was);
  assert.deepEqual(m.days["2026-12-15"], { items: ["Old Dec"] }); assert.deepEqual(m.typed, { "2026-12-16": ["Typed Dec"] });
  for (const k of ["2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07", "2027-01-29"]) assert.deepEqual(m.days[k], { items: ["Chili", "Roll"] }, k);
  assert.deepEqual(m.days["2027-01-18"], { off: "No school: MLK Day" }); assert.deepEqual(m.days["2027-01-19"], { off: "No school" });
  assert.deepEqual(m.noLunch, []); assert.equal(m.months["2027-01"].ok, true); assert.equal(m.months["2027-01"].name, "January 2027");
  assert.deepEqual(m.months["2026-12"], was.months["2026-12"]); assert.deepEqual(m.breakfast, was.breakfast); assert.deepEqual(m.break, was.break);
});
await test("an empty weekday says nothing is listed; after the last planned day, and next month, it isn't posted yet", async () => {
  const t = setup();
  t.publish("hellgate", "lunch", "2027-01", { "2027-01-04": ["Soup"], "2027-01-08": ["Pizza"] });
  const m = await t.menu(base());
  assert.deepEqual(m.noLunch, ["2027-01-01", "2027-01-05", "2027-01-06", "2027-01-07"]);
  assert.deepEqual(Object.keys(m.days).filter(k => k >= "2027-01"), ["2027-01-04", "2027-01-08"]);
});
await test("only days off so far: they fill the gaps and leave the menu that's there alone", async () => {
  const t = setup();
  t.publish("hellgate", "lunch", "2027-01", { "2027-01-04": "Teacher day", "2027-01-06": "x", "2027-01-18": "No school" });
  const m = await t.menu(base());
  assert.deepEqual(m.days["2027-01-04"], { items: ["Old Jan"] }); assert.deepEqual(m.typed, base().typed); assert.deepEqual(m.days["2027-01-18"], { off: "No school" });
  assert.equal(m.days["2027-01-06"], undefined);
});
await test("break: day by day once it's published, and the weekly one only in the other months", async () => {
  const t = setup();
  t.publish("hellgate", "break", "2027-01", { "2027-01-04": ["Muffin"], "2027-01-05": "No school" });
  const b = (await t.menu(base())).break;
  assert.deepEqual(b.days, { "2027-01-04": { items: ["Muffin"] } }); assert.deepEqual(b.menus.map(x => x.months), [[12]]); assert.deepEqual(b.always, ["Milk"]);
});
await test("odd rows never reach the apps", async () => {
  const t = setup(), id = t.find("hellgate").id, row = (day, items, more) => ({ school_id: id, meal_key: "lunch", day, items, closed: false, note: null, published_at: "2026-12-26T01:00:00Z", ...more });
  t.state.days = [row("2027-01-02", ["Saturday"]), row("2027-01-04", ["<b>Taco</b>\u0000 night", 5, " ", "Corn"]), row("2027-01-05", "nope"), row("2027-01-06", []), row("2027-01-07", ["x"], { meal_key: "snack" }), row("2027-13-40", ["x"]), null, row("2027-01-08", Array(30).fill("y".repeat(300)))];
  const get = async () => new Response(JSON.stringify(t.state.days)); await t.list(); // the school is known
  const m = (await P.plannerMenu({ ...t.o, planner: { ...t.o.planner, ask: async () => JSON.parse(await (await get()).text()) } }, "hellgate", JSON.stringify({ ...base(), months: {}, days: {}, typed: {}, noLunch: [] }))).menu;
  assert.deepEqual(Object.keys(m.days), ["2027-01-04", "2027-01-08"]);
  assert.ok(!/[<>\u0000]/.test(JSON.stringify(m.days)) && m.days["2027-01-04"].items.at(-1) === "Corn", JSON.stringify(m.days["2027-01-04"]));
  assert.equal(m.days["2027-01-08"].items.length, 12); assert.equal(m.days["2027-01-08"].items[0].length, 160);
});
await test("the months asked for: last month to two months ahead, by Montana's date", () => {
  assert.deepEqual(P.span(new Date("2026-12-26T18:00:00Z")), { from: "2026-11-01", to: "2027-02-28" });
  assert.deepEqual(P.span(new Date("2027-01-01T05:00:00Z")), { from: "2026-11-01", to: "2027-02-28" }, "still December in Montana");
  assert.deepEqual(P.span(new Date("2027-01-01T08:00:00Z")), { from: "2026-12-01", to: "2027-03-31" });
});
await test("no answer: the last published menus and schools stay; never any answer: what the app has without it", async () => {
  const t = setup();
  t.state.on = false;
  assert.deepEqual(await t.menu(base()), base()); assert.deepEqual(await t.list(), S.listForApps(S.BUILT_IN).schools);
  t.state.on = true; t.publish("hellgate", "lunch", "2027-01", { "2027-01-04": ["Soup"] });
  const good = await t.menu(base()); await t.list();
  t.state.on = false; assert.deepEqual(await t.menu(base()), good); assert.equal((await t.list()).length, 1);
  t.state.on = true; t.publish("hellgate", "lunch", "2027-01", {});
  assert.deepEqual(await t.menu(base()), base(), "taken back in the planner");
});

console.log("The menu planner: schools");
await test("Hellgate comes out of the planner exactly as the app has it", async () => {
  const t = setup(); assert.deepEqual(await t.list(), S.listForApps(S.BUILT_IN).schools);
  t.find("hellgate").settings.town = "Missoula, MT"; assert.equal((await t.list())[0].town, "Missoula, MT", "its town in the planner wins");
});
const many = () => { const t = setup(); for (const s of SAMPLES) t.addSample(s, AT); return t; };
await test("a school switched on is in the list with its own colors, meals and logo; switched off, it's gone, menu and all", async () => {
  const t = many(), list = await t.list();
  assert.deepEqual(list.map(s => s.id), ["cedar-creek", "hellgate", "pine-ridge", "river-bend"]);
  const pine = list.find(s => s.id === "pine-ridge");
  assert.equal(pine.colors.main, "#8A1538"); assert.equal(pine.town, "Butte, Montana"); assert.equal(pine.breakNote, "Grades 5 to 8"); assert.deepEqual(pine.salad, { 1: "Salad bar: Gym" });
  assert.ok(!("planner" in pine), "the apps don't get the planner's own numbers");
  t.publish("pine-ridge", "lunch", "2027-01", { "2027-01-04": ["Stew"] });
  const read = async p => serveSchools({ store: t.o.store, menus: memStore(), pathname: p, planner: t.o.planner, now: NOW, log: () => {} });
  assert.match((await read("/" + pine.menu)).body, /Stew/);
  const ics = (await read("/" + pine.calendar)).body; assert.match(ics, /Pine Ridge Bears Lunch/); assert.match(ics, /Stew/);
  const png = PNG.sync.read((await read("/" + pine.logo)).body); assert.deepEqual([png.width, png.height], [774, 448]);
  for (const p of ["/data/schools/nope/menu.json", "/data/schools/pine-ridge/pine-ridge-aaaaaaaaaaaa.png", "/data/schools/pine-ridge/x.json", "/data/schools/pine-ridge/river-bend-000000000000.png"]) assert.equal((await read(p)).status, 404, p);
  t.state.schools = t.state.schools.filter(s => s.slug !== "pine-ridge");
  assert.deepEqual((await t.list()).map(s => s.id), ["cedar-creek", "hellgate", "river-bend"]);
  assert.equal((await read("/" + pine.menu)).status, 404); assert.equal((await read("/" + pine.logo)).status, 404);
});
await test("a new school with nothing published yet has an empty menu, and one without a logo gets the graduation cap", async () => {
  const t = many(); t.find("cedar-creek").logo_url = null; delete t.find("cedar-creek").settings.town; t.find("river-bend").logo_url = "https://elsewhere.example/x.png";
  const list = await t.list(), m = await t.menu({ months: {}, days: {}, noLunch: [], typed: {}, breakfast: { months: {}, days: {}, noLunch: [] } }, "cedar-creek");
  assert.deepEqual([m.days, m.months], [{}, {}]);
  assert.equal(list.find(s => s.id === "cedar-creek").town, "", "no town in the planner");
  for (const id of ["cedar-creek", "river-bend"]) {
    const { logo } = list.find(s => s.id === id); assert.equal(logo, `data/schools/${id}/${id}-000000000000.png`);
    assert.ok((await P.plannerLogo(t.o, id, logo.split("/").pop())).equals(fs.readFileSync(path.join(ROOT, "menu/school-logo.png"))));
  }
  assert.ok(t.sent.every(x => x.url.startsWith(AT + "/")), "nothing is fetched from anywhere else");
});
await test("odd schools are left out, and an odd color or name can't break the app", async () => {
  const odd = o => ({ ...structuredClone(HELLGATE), id: "11111111-1111-4111-8111-111111111111", ...o });
  const t = setup([HELLGATE, odd({ slug: "../x" }), odd({ slug: "no-meals", meals: [] }), odd({ slug: "only-snack", meals: [{ key: "snack" }] }), odd({ slug: "no-name", name: "" }), 7,
    odd({ slug: "fine", name: "<b>Fine</b> " + "School ".repeat(20), brand: { accent: "red;}", primary: null }, settings: { saladBar: "x" } }), odd({ slug: "fine" })]);
  const list = await t.list(); assert.deepEqual(list.map(s => s.id).sort(), ["fine", "hellgate"]);
  const f = list.find(s => s.id === "fine"); assert.ok(f.name.length <= 60 && !/[<>]/.test(f.name)); for (const c of Object.values(f.colors)) assert.match(c, /^#[0-9A-F]{6}$/); assert.equal(f.salad, null);
});
await test("a logo that can't be kept, or whose old one can't be cleared away, still reaches the app", async () => {
  for (const broken of ["set", "list"]) {
    const t = many(), file = (await t.list()).find(s => s.id === "pine-ridge").logo.split("/").pop();
    const png = await P.plannerLogo({ ...t.o, log: () => {}, store: { ...t.o.store, [broken]: async () => { throw new Error("no room"); } } }, "pine-ridge", file);
    assert.equal(PNG.sync.read(png).width, 774, broken);
  }
});
await test("logos of any shape are fitted in the middle, with nothing but the picture in the file", () => {
  const p = new PNG({ width: 300, height: 300 }); // a red square with clear edges
  for (let y = 100; y < 200; y++) for (let x = 50; x < 150; x++) p.data.set([200, 10, 20, 255], (y * 300 + x) * 4);
  const out = PNG.sync.read(P.fitLogo(PNG.sync.write(p))), at = (x, y) => [...out.data.subarray((y * 774 + x) * 4, (y * 774 + x) * 4 + 4)];
  assert.deepEqual([out.width, out.height], [774, 448]);
  assert.deepEqual(at(387, 224), [200, 10, 20, 255]); assert.equal(at(100, 224)[3], 0); assert.equal(at(387, 3)[3], 255);
  for (const b of [Buffer.from("<svg onload=x>"), Buffer.alloc(3e6), PNG.sync.write(new PNG({ width: 40, height: 40 })), PNG.sync.write(p).subarray(0, 200)]) assert.equal(P.fitLogo(b), null);
});

console.log("The menu planner: everything that reads menus");
await test("Hellgate's menu.json and calendar have the published month; trouble leaves them as they were", async () => {
  const t = setup(), menus = memStore(); menus.m.set("menu.json", JSON.stringify(base())); menus.m.set("calendar.ics", "OLD");
  t.publish("hellgate", "lunch", "2027-01", sampleMonth("2027-01", [["Chili", "Roll"]]));
  const read = (p, published) => serve({ store: menus, pathname: p, seed: { cells: new Map() }, published, log: () => {} });
  assert.match((await read("/data/menu.json", t.o)).body, /Chili/); assert.match((await read("/calendar.ics", t.o)).body, /Chili/);
  assert.equal((await read("/calendar.ics", null)).body, "OLD");
  menus.m.set("menu.json", "{broken"); assert.equal((await read("/data/menu.json", t.o)).body, "{broken");
});
await test("the evening reminder names the published lunch, for every school", async () => {
  const t = many();
  t.publish("hellgate", "lunch", "2027-01", { "2027-01-05": ["Chili"] }); t.publish("river-bend", "lunch", "2027-01", { "2027-01-05": ["Stew"] });
  const all = await allMenus({ store: t.o.store, menus: memStore(), first: JSON.stringify(base()), planner: t.o.planner, now: NOW, log: () => {} });
  const says = id => reminderFor(all.find(s => s.id === id).menu, "2027-01-04");
  assert.match(says("hellgate").title, /Chili/); assert.match(says("river-bend").title, /Stew/); assert.equal(says("cedar-creek"), null);
});
await test("the app turned off for the only school: no school, no menus and no reminder, also when the planner is down; on again, all is back", async () => {
  const t = setup(), menus = memStore(); menus.m.set("menu.json", JSON.stringify(base()));
  const read = async p => (await serve({ store: menus, pathname: p, seed: { cells: new Map() }, published: t.o, log: () => {} })).body;
  const reminders = () => allMenus({ store: t.o.store, menus: memStore(), first: JSON.stringify(base()), planner: t.o.planner, now: NOW, log: () => {} });
  t.publish("hellgate", "lunch", "2027-01", { "2027-01-05": ["Chili"] });
  const on = [await t.list(), await read("/data/menu.json"), await read("/calendar.ics")]; assert.match(on[1], /Chili/); assert.match(on[2], /Chili/);
  t.app("hellgate", false);
  for (const planner of [true, false]) {
    t.state.on = planner;
    assert.deepEqual(await t.list(), []); assert.deepEqual(await reminders(), []);
    assert.deepEqual(JSON.parse(await read("/data/menu.json")), S.EMPTY_MENU); assert.ok(!/BEGIN:VEVENT/.test(await read("/calendar.ics")));
  }
  t.state.on = true; t.app("hellgate", true);
  assert.deepEqual([await t.list(), await read("/data/menu.json"), await read("/calendar.ics")], on); assert.equal((await reminders()).length, 1);
  assert.ok(menus.m.get("menu.json").includes("Old Dec"), "the app's own menus were never touched");
});
await test("an answer with schools but none the app can use is trouble, not every school off", async () => {
  const t = setup(); await t.list(); t.find("hellgate").meals = []; assert.equal((await t.list()).length, 1);
});
await test("the planner is only ever read, with the publishable key and nothing about the family", async () => {
  const t = many(); await t.list(); await t.menu(base()); await P.plannerLogo(t.o, "pine-ridge", (await t.list()).find(s => s.id === "pine-ridge").logo.split("/").pop());
  assert.ok(t.sent.length > 3);
  for (const x of t.sent) { assert.equal(x.method, undefined); assert.equal(x.body, undefined); assert.ok(Object.keys(x.headers || {}).every(h => ["apikey", "Accept"].includes(h))); assert.equal(x.redirect, "error"); }
});

if (process.env.LIVE) {
  console.log("The real planner (reading only)");
  await test("its schools and menus read well, and unpublished months are the current ones", async () => {
    const said = [], o = { planner: P.openPlanner({ env: {} }), store: memStore(), log: m => said.push(m) };
    const list = await P.plannerList(o); assert.deepEqual(said, []);
    console.log("        schools: " + list.schools.map(s => s.name).join(", "));
    assert.deepEqual(list.schools.find(s => s.id === "hellgate"), S.listForApps(S.BUILT_IN).schools[0]);
    const { menu } = await P.plannerMenu(o, "hellgate", JSON.stringify(CURRENT)), rows = JSON.parse(o.store.m.get("planner/days/hellgate.json") || "[]");
    console.log("        published days: " + rows.length);
    if (!rows.length) assert.deepEqual(menu, CURRENT);
  });
}

console.log(failed ? `\n${failed} failed` : "\nAll passed.");
process.exit(failed ? 1 : 0);
