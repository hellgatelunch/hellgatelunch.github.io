// Several schools in one app: the rules for a school, the app's copy of the list, and the add-a-school site
// (sign-in, saving). The last part starts both sites on this computer (tools/try-it.mjs) and goes through them for real.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { PNG } from "pngjs";
import * as S from "../menu/schools.mjs";
import { pullSchools, schoolList, serveSchools } from "../menu/school-store.mjs";
import { makeIcs } from "../menu/calendar.mjs";
import { cleanSchools, handleSignup, keyFor, runReminders } from "../menu/reminder.mjs";
import { contrast, shades } from "../schools-site/web/colors.js";
import * as A from "../schools-site/lib/account.mjs";
import * as D from "../schools-site/lib/directory.mjs";
import { cleanPng } from "../schools-site/lib/png.mjs";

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
const picture = (w = 774, h = 448, shade = 200) => { const p = new PNG({ width: w, height: h }); p.data.fill(shade); return PNG.sync.write(p); };
const BEARS = { id: "pine-ridge", name: "Pine Ridge Bears", full: "Pine Ridge Elementary", town: "Butte, Montana", main: "#1D4F91", high: "#FFC72C", meals: ["breakfast", "lunch"], breakNote: "", salad: null };
const ok = r => { assert.ok(r.ok, JSON.stringify(r)); return r; };

console.log("Several schools: the rules");
await test("Hellgate's record is right, and gives exactly the colors the app has always had", () => {
  const { school, problems } = S.checkSchool({ ...S.HELLGATE });
  assert.equal(problems, null);
  assert.deepEqual(shades(school), { main: "#29610B", high: "#F2C200", light: "#5DB52C", line: "#7A5E00", notes: [] });
});
await test("Hellgate is the only school, in the file the app falls back to and in the app itself", () => {
  const list = S.listForApps(S.BUILT_IN);
  assert.deepEqual(list.schools.map(s => s.name), ["Hellgate Hawks"]);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(ROOT, "web/data/schools.json"), "utf8")), list);
  const inApp = /var BUILT_IN = (\[.*\]);/.exec(fs.readFileSync(path.join(ROOT, "web/app.js"), "utf8"))[1];
  assert.deepEqual(JSON.parse(inApp), list.schools);
  // The iPhone app and widget (ios/Shared/Schools.swift). Android's widget checks its own (MenuTest.java).
  const sw = fs.readFileSync(path.join(ROOT, "ios/Shared/Schools.swift"), "utf8"), s = list.schools[0];
  const h = /static let hellgate = SchoolInfo\(([^]*?)\n\n|static let hellgate = SchoolInfo\(([^]*?)calendar: "[^"]*"\)/.exec(sw)[0];
  const str = k => new RegExp(`\\b${k}: "([^"]*)"`).exec(h)[1], hex = k => "#" + new RegExp(`\\b${k}: 0x([0-9A-F]{6})`).exec(h)[1];
  for (const k of ["id", "name", "full", "town", "breakNote", "logo", "menu", "calendar"]) assert.equal(str(k), s[k], k);
  for (const k of ["main", "high", "light", "line"]) assert.equal(hex(k), s.colors[k], k);
  assert.deepEqual(/meals: \[([^\]]*)\]/.exec(h)[1].split(", ").map(m => ({ ".breakfast": "breakfast", ".brk": "break", ".lunch": "lunch" })[m]), s.meals);
  assert.deepEqual(Object.fromEntries([.../salad: \[([^\]]*)\]/.exec(h)[1].matchAll(/(\d): "([^"]*)"/g)].map(m => [m[1], m[2]])), s.salad);
});
await test("a school with something missing or odd is refused, with words for the person filling it in", () => {
  const p = S.checkSchool({ id: "Pine Ridge", name: "", town: "<b>x</b>", main: "blue", high: "#FFF", meals: ["break"], salad: { 6: "Sat" }, logo: "../x.png" }).problems;
  assert.deepEqual(Object.keys(p).sort(), ["high", "id", "logo", "main", "meals", "name", "salad", "town"]);
  for (const id of ["-a", "a-", "a/b", "__proto__", "", "a".repeat(41)]) assert.ok(S.checkSchool({ ...S.HELLGATE, id }).problems.id, id);
  assert.ok(S.checkSchool({ ...S.HELLGATE, logo: "other-000000000000.png" }).problems.logo, "another school's logo");
});
await test("any two colors give words that are easy to read", () => {
  for (const main of ["#000000", "#FFFFFF", "#FFC72C", "#8A8D8F", "#C8102E", "#0033A0", "#6CACE4", "#29610B"]) for (const high of ["#000000", "#FFFFFF", "#FFC72C", "#8A8D8F", "#C8102E", "#0033A0", "#6CACE4"]) {
    const c = shades({ main, high }), what = main + " " + high;
    assert.ok(contrast(c.main, "#FFFFFF") >= 4.5, what + " white on main");
    assert.ok(contrast(c.high, "#161A15") >= 4.5, what + " black on highlight");
    assert.ok(contrast(c.light, "#1A1D19") >= 4.5, what + " light on a dark card");
    assert.ok(contrast(c.line, "#FFFFFF") >= 4.5, what + " outline on white");
  }
});
await test("the list only has schools that are on, and reads back the same; odd lists are refused", () => {
  const list = S.makeList([S.HELLGATE, { ...BEARS, on: true, logo: "pine-ridge-0123456789ab.png" }, { ...BEARS, id: "off", on: false, logo: "off-0123456789ab.png" }]);
  assert.deepEqual(list.schools.map(s => s.id), ["hellgate", "pine-ridge"]);
  assert.deepEqual(S.readList(JSON.stringify(list)), list);
  const broken = f => { const o = structuredClone(list); f(o); return () => S.readList(JSON.stringify(o)); };
  assert.throws(broken(o => { o.schools[1].id = "hellgate"; }));
  assert.throws(broken(o => { o.schools.push(o.schools[0]); }), /twice/);
  assert.throws(broken(o => { o.schools[0].colors.main = "red;}"; }));
  assert.throws(broken(o => { o.v = 2; }));
  assert.throws(broken(o => { o.schools[0].name = "<img src=x>"; }));
});

await test("the school list: by name, town by town, a family's own schools first, and a school without a town last", () => {
  const js = fs.readFileSync(path.join(ROOT, "web/app.js"), "utf8"), code = js.slice(js.indexOf("  // Just the town, without"), js.indexOf("  function drawPicker()"));
  const list = [["otter", "Otter School", "Butte, Montana"], ["elk", "elk Elementary", "missoula, MT"], ["none", "Aspen School", ""], ["ten", "School 10", "Missoula, Montana"], ["two", "School 2", "Missoula"], ["bear", "Bear School", "Billings, Montana"]].map(([id, name, town]) => ({ id, name, town }));
  const show = (mine, order) => JSON.parse(vm.runInNewContext(code + "; JSON.stringify(parts(list).map(p => [p[0], p[1].map(x => x.id)]))", { mine, order, list }));
  assert.deepEqual(show([], "name"), [["", ["none", "bear", "elk", "otter", "two", "ten"]]]);
  assert.deepEqual(show([], "town"), [["Billings", ["bear"]], ["Butte", ["otter"]], ["missoula", ["elk", "two", "ten"]], ["No town listed", ["none"]]]);
  assert.deepEqual(show(["two", "bear"], "name"), [["Your schools", ["bear", "two"]], ["More schools", ["none", "elk", "otter", "ten"]]]);
  assert.deepEqual(show(["elk"], "town"), [["Your schools", ["elk"]], ["Billings", ["bear"]], ["Butte", ["otter"]], ["Missoula", ["two", "ten"]], ["No town listed", ["none"]]]);
});

console.log("Several schools: the app's copy");
const site = memStore(), app = memStore(), menus = memStore();
const get = async url => {
  const { pathname } = new URL(url);
  if (pathname === "/public/schools.json") return new Response(JSON.stringify(await D.publicList(site)));
  const png = await D.logoBytes({ store: site, file: pathname.split("/").pop(), onlyOn: true });
  return png ? new Response(png) : new Response("", { status: 404 });
};
const pull = (more = {}) => pullSchools({ store: app, from: "https://schools.example/x", get, log: () => {}, ...more });
const read = async p => serveSchools({ store: app, menus, pathname: p });
const ids = async () => JSON.parse((await read("/data/schools.json")).body).schools.map(s => s.id);
await test("before the add-a-school site exists: Hellgate", async () => {
  assert.deepEqual(await ids(), ["hellgate"]);
  assert.equal((await pull({ from: undefined })).ok, false);
  assert.deepEqual(await ids(), ["hellgate"]);
});
await test("a new school starts off, and is in the app only once it's switched on", async () => {
  const r = ok(await D.saveSchool({ store: site, record: { ...BEARS, on: true }, logo: picture(), isNew: true }));
  assert.equal(r.school.on, false);
  ok(await pull()); assert.deepEqual(await ids(), ["hellgate"]);
  assert.equal(await D.logoBytes({ store: site, file: r.school.logo, onlyOn: true }), null, "its logo isn't public yet");
  ok(await D.switchSchool({ store: site, id: "pine-ridge", on: true }));
  let purged = 0; const p = ok(await pull({ purge: async () => { purged++; } }));
  assert.equal(p.changed, true); assert.equal(purged, 1);
  assert.deepEqual(await ids(), ["hellgate", "pine-ridge"]);
});
await test("its logo, menu and calendar are at their own addresses; nothing else is", async () => {
  const s = JSON.parse((await read("/data/schools.json")).body).schools[1];
  assert.equal((await read("/" + s.logo)).type, "image/png");
  assert.deepEqual(JSON.parse((await read("/" + s.menu)).body).days, {});
  await menus.set("schools/pine-ridge/menu.json", JSON.stringify({ months: {}, days: { "2027-01-05": { items: ["Chili"] } }, noLunch: [], typed: {}, breakfast: { months: {}, days: {}, noLunch: [] }, break: { days: { "2027-01-05": { items: ["Trail Mix"] } } } }));
  assert.match((await read("/" + s.menu)).body, /Chili/);
  const ics = (await read("/" + s.calendar)).body;
  assert.match(ics, /X-WR-CALNAME:Pine Ridge Bears Lunch/); assert.match(ics, /Chili/); assert.match(ics, /Break: Trail Mix/); assert.doesNotMatch(ics, /Hellgate|Hawks/);
  for (const p of ["/data/schools/nope/menu.json", "/data/schools/pine-ridge/other.json", "/data/schools/pine-ridge/pine-ridge-000000000000.png", "/data/schools/..%2fx/menu.json"]) assert.equal((await read(p)).status, 404, p);
});
await test("a new logo gets a new name and the old one goes; a list or logo that's odd changes nothing", async () => {
  const before = (await D.allSchools(site)).find(s => s.id === "pine-ridge").logo;
  const r = ok(await D.saveSchool({ store: site, record: BEARS, logo: picture(774, 448, 90) }));
  assert.equal(r.school.on, true, "saving doesn't switch it off"); assert.notEqual(r.school.logo, before);
  ok(await pull());
  assert.deepEqual([...app.m.keys()].sort(), ["list.json", "logos/" + r.school.logo]);
  const was = app.m.get("list.json");
  for (const bad of [async () => new Response("nope"), async () => new Response("", { status: 500 }), async () => { throw new Error("down"); },
    async u => u.endsWith("schools.json") ? new Response(JSON.stringify(S.makeList([{ ...BEARS, on: true, logo: "pine-ridge-aaaaaaaaaaaa.png" }]))) : new Response("<script>")]) assert.equal((await pull({ get: bad })).ok, false);
  assert.equal(app.m.get("list.json"), was);
});
await test("switched off it leaves the app; then it can be removed. Hellgate can't be", async () => {
  assert.equal((await D.removeSchool({ store: site, id: "pine-ridge" })).ok, false);
  ok(await D.switchSchool({ store: site, id: "pine-ridge", on: false }));
  ok(await pull()); assert.deepEqual(await ids(), ["hellgate"]);
  assert.deepEqual([...app.m.keys()], ["list.json"]);
  ok(await D.removeSchool({ store: site, id: "pine-ridge" }));
  assert.equal((await D.removeSchool({ store: site, id: "hellgate" })).ok, false);
  assert.deepEqual((await D.allSchools(site)).map(s => s.id), ["hellgate"]);
});
await test("two schools can't have the same name or short name; Hellgate's logo is kept when its words change", async () => {
  assert.equal((await D.saveSchool({ store: site, record: { ...BEARS, id: "hellgate" }, logo: picture(), isNew: true })).status, 409);
  assert.ok((await D.saveSchool({ store: site, record: { ...BEARS, name: "hellgate hawks" }, logo: picture(), isNew: true })).problems.name);
  assert.ok((await D.saveSchool({ store: site, record: BEARS, isNew: true })).problems.logo, "a logo is needed");
  assert.deepEqual(Object.keys((await D.saveSchool({ store: site, record: { id: "", name: "", town: "", main: "#1D4F91", high: "#FFC72C", meals: ["lunch"] }, isNew: true })).problems).sort(), ["id", "logo", "name", "town"], "everything missing is said at once");
  const r = ok(await D.saveSchool({ store: site, record: { ...S.HELLGATE, on: false, town: "Missoula, MT" } }));
  assert.equal(r.school.logo, S.FIRST_LOGO); assert.equal(r.school.on, true);
});
await test("a logo is only the picture: words hidden in the file are dropped, other files refused", () => {
  const png = picture(), text = Buffer.from("Comment\0my name"), chunk = Buffer.concat([Buffer.alloc(4), Buffer.from("tEXt"), text, Buffer.alloc(4)]);
  chunk.writeUInt32BE(text.length, 0);
  const r = cleanPng(Buffer.concat([png.subarray(0, 33), chunk, png.subarray(33), Buffer.from("tail")]), S.LOGO_SIZE);
  assert.ok(r.png && !r.png.includes("my name") && !r.png.includes("tail"));
  assert.equal(PNG.sync.read(r.png).width, 774);
  assert.match(cleanPng(picture(300, 300), S.LOGO_SIZE).problem, /774 by 448/);
  for (const b of [Buffer.from("<svg onload=x>"), png.subarray(0, 500), Buffer.alloc(3e6)]) assert.ok(cleanPng(b, S.LOGO_SIZE).problem);
});

console.log("Several schools: reminders and calendars");
await test("a family gets one message per school, with the school's name when there are several", async () => {
  const menu = lunch => ({ months: {}, days: { "2026-11-19": { items: [lunch] } }, noLunch: [], typed: {}, breakfast: { months: {}, days: {}, noLunch: [] } });
  const sub = n => ({ endpoint: `https://fcm.googleapis.com/fcm/send/a${n}`, keys: { p256dh: Buffer.alloc(65, 4).toString("base64url"), auth: Buffer.alloc(16, 7).toString("base64url") } });
  const store = memStore();
  await handleSignup({ store, method: "POST", body: { subscription: sub(1), schools: ["hellgate", "pine-ridge"] } });
  await handleSignup({ store, method: "POST", body: { subscription: sub(2), schools: ["pine-ridge"] } });
  await handleSignup({ store, method: "POST", body: { subscription: sub(3) } });
  let hello = 0; await handleSignup({ store, method: "POST", body: { subscription: sub(3), schools: ["hellgate"], quiet: true }, welcome: async () => { hello++; } });
  assert.equal(hello, 0, "no second welcome when only the schools changed");
  const got = [];
  await runReminders({ store, menu: menu("Tacos"), others: [{ id: "pine-ridge", name: "Pine Ridge Bears", menu: menu("Chili") }], names: { hellgate: "Hellgate Hawks" }, now: new Date("2026-11-19T02:30:00Z"), log: () => {}, send: async (s, p) => { got.push(s.endpoint.slice(-1) + " " + JSON.parse(p).title + " " + JSON.parse(p).tag); } });
  assert.deepEqual(got.sort(), ["1 Hellgate Hawks, tomorrow: Tacos tomorrow-hellgate", "1 Pine Ridge Bears, tomorrow: Chili tomorrow-pine-ridge", "2 Tomorrow: Chili tomorrow-pine-ridge", "3 Tomorrow: Tacos tomorrow-hellgate"]);
  assert.deepEqual(cleanSchools(["a", "b", "c", "d", "a", "../x", 5]), ["a", "b", "c"]);
  assert.ok(store.m.has(keyFor(sub(1).endpoint)));
});
await test("Hellgate's calendar feed is the same as without schools", () => {
  const menu = JSON.parse(fs.readFileSync(path.join(ROOT, "test/fixtures/menu-2026-11.json"), "utf8")), strip = t => t.replace(/DTSTAMP:\S+/g, "");
  assert.equal(strip(makeIcs(menu, "https://x.example/")), strip(makeIcs(menu, "https://x.example/", S.BUILT_IN.schools[0])));
});

console.log("The add-a-school site: signing in");
const NOW = Date.UTC(2026, 11, 26, 18), SETUP = "a-long-setup-code-123", PW = "correct horse battery";
const unbase32 = s => { let bits = ""; for (const c of s) bits += "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c).toString(2).padStart(5, "0"); return Buffer.from(bits.match(/.{8}/g).map(b => parseInt(b, 2))).toString("base64url"); };
await test("the 6-digit codes are the standard ones (RFC 6238)", () => {
  const key = Buffer.from("12345678901234567890").toString("base64url");
  assert.equal(A.codeAt(key, Math.floor(59 / 30)), "287082");
  assert.equal(A.codeAt(key, Math.floor(1111111109 / 30)), "081804");
  assert.equal(unbase32(A.base32(Buffer.from(key, "base64url"))), key);
});
const users = memStore(); let secret, token;
await test("setting up needs the setup code, a long password and a code from the phone, once", async () => {
  const start = o => A.setupStart({ store: users, ip: "1", setupCode: SETUP, expected: SETUP, password: PW, now: NOW, ...o });
  assert.equal((await start({ expected: undefined })).ok, false);
  assert.equal((await start({ expected: "short", setupCode: "short" })).ok, false);
  assert.equal((await start({ setupCode: "wrong" })).ok, false);
  assert.equal((await start({ password: "short" })).status, 400);
  secret = unbase32(ok(await start({})).secret);
  const end = o => A.setupFinish({ store: users, ip: "1", setupCode: SETUP, expected: SETUP, code: A.codeAt(secret, NOW / 30000), now: NOW, ...o });
  assert.equal((await end({ code: "000000" })).ok, false);
  assert.equal((await end({ now: NOW + 16 * 60000 })).ok, false);
  token = ok(await end({})).token;
  assert.equal((await start({})).ok, false, "a setup code works once");
  assert.equal(await A.signedIn({ store: users, token, now: NOW }), true);
  assert.equal(await A.signedIn({ store: users, token, now: NOW + 13 * 3600000 }), false, "12 hours");
  const kept = [...users.m.values()].join(" ");
  assert.ok(!kept.includes(PW) && !kept.includes(token), "neither the password nor the cookie is stored");
});
await test("signing in needs both, each code works once, and five wrong tries mean a wait", async () => {
  const at = NOW + 3600000, code = A.codeAt(secret, at / 30000), go = o => A.signIn({ store: users, ip: "2", password: PW, code, now: at, ...o });
  assert.equal((await go({ password: "wrong password" })).ok, false);
  assert.equal((await go({ code: "123456" })).ok, false);
  assert.equal((await go({ code: null })).ok, false);
  ok(await go({}));
  assert.equal((await go({})).ok, false, "the same code again");
  for (let i = 0; i < 4; i++) await go({ code: "000000" });
  const later = at + 60000, fresh = A.codeAt(secret, later / 30000);
  assert.equal((await go({ now: later, code: fresh })).status, 429);
  ok(await go({ now: later, code: fresh, ip: "3" }));
  ok(await go({ now: at + 20 * 60000, code: A.codeAt(secret, (at + 20 * 60000) / 30000) }));
});
await test("signing out ends it; a new setup code signs everyone out and keeps the schools", async () => {
  await A.signOut({ store: users, token });
  assert.equal(await A.signedIn({ store: users, token, now: NOW }), false);
  const next = "another-setup-code-456", o = { store: users, ip: "9", setupCode: next, expected: next, now: NOW + 5 * 3600000 };
  const other = [...users.m.keys()].filter(k => k.startsWith("session/")).length; assert.ok(other > 0);
  const s = unbase32(ok(await A.setupStart({ ...o, password: PW + "2" })).secret);
  ok(await A.setupFinish({ ...o, code: A.codeAt(s, o.now / 30000) }));
  assert.equal([...users.m.keys()].filter(k => k.startsWith("session/")).length, 1);
  assert.equal(A.tokenFrom("a=1; __Host-schools=" + "x".repeat(43)), "x".repeat(43));
  assert.equal(A.tokenFrom("x__Host-schools=" + "x".repeat(43)), null);
});

console.log("Both sites together, on this computer");
const PORTS = { APP_PORT: "18791", ADMIN_PORT: "18792" }, APP = "http://localhost:" + PORTS.APP_PORT, ADMIN = "http://localhost:" + PORTS.ADMIN_PORT;
const run = spawn(process.execPath, [path.join(ROOT, "tools/try-it.mjs")], { env: { ...process.env, ...PORTS, PLANNER: "off", SETUP_CODE: SETUP }, stdio: ["ignore", "pipe", "pipe"] });
let said = ""; run.stdout.on("data", d => { said += d; }); run.stderr.on("data", d => { said += d; });
try {
  for (let i = 0; i < 100 && !said.includes("schools: http"); i++) await new Promise(r => setTimeout(r, 100));
  let jar = "";
  const call = async (p, body, more = {}) => {
    const r = await fetch(ADMIN + "/api/" + p, { method: body === undefined ? "GET" : "POST", headers: { cookie: jar, ...(body === undefined ? {} : { "content-type": "application/json", origin: ADMIN }), ...more }, body: body === undefined ? undefined : JSON.stringify(body) });
    const c = r.headers.getSetCookie()[0]; if (c) jar = c.split(";")[0];
    return { status: r.status, cookie: c || "", ...(await r.json().catch(() => ({}))) };
  };
  await test("nothing works without signing in, or from another site", async () => {
    for (const [p, b] of [["schools"], ["logo/hellgate-000000000000.png"], ["schools/save", {}], ["schools/switch", { id: "hellgate", on: false }], ["schools/remove", { id: "x" }], ["schools/send", {}], ["sign-out", {}]]) assert.equal((await call(p, b)).status, 401, p);
    assert.equal((await call("sign-in", {}, { origin: "https://evil.example" })).status, 403);
    assert.equal((await call("sign-in", {}, { "content-type": "text/plain" })).status, 415);
    assert.deepEqual(JSON.parse(await (await fetch(ADMIN + "/public/schools.json")).text()).schools.map(s => s.id), ["hellgate"]);
  });
  await test("set up, add a school, switch it on: it's in the app right away; switch it off: gone", async () => {
    const me = await call("me"); assert.deepEqual([me.signedIn, me.account, me.open], [false, false, true]);
    const s = await call("setup", { setupCode: SETUP, password: PW }); assert.equal(s.status, 200, s.message); assert.match(s.qr, /^data:image\/png;base64,/);
    const f = await call("setup/finish", { setupCode: SETUP, code: A.codeAt(unbase32(s.secret), Math.floor(Date.now() / 30000)) }); assert.equal(f.status, 200, f.message);
    assert.match(f.cookie, /^__Host-schools=.+; Path=\/; Secure; HttpOnly; SameSite=Strict; Max-Age=43200$/);
    const logo = "data:image/png;base64," + picture().toString("base64");
    const bad = await call("schools/save", { school: { ...BEARS, town: "" }, isNew: true, logo }); assert.equal(bad.status, 400); assert.ok(bad.problems.town);
    const saved = await call("schools/save", { school: BEARS, isNew: true, logo }); assert.equal(saved.status, 200, saved.message); assert.equal(saved.live, null);
    const inApp = async () => (await (await fetch(APP + "/data/schools.json")).json()).schools;
    assert.deepEqual((await inApp()).map(x => x.id), ["hellgate"]);
    assert.equal((await call("schools/switch", { id: "pine-ridge", on: true })).live, true, said);
    const [, bears] = await inApp(); assert.equal(bears.name, "Pine Ridge Bears");
    assert.equal((await fetch(APP + "/" + bears.logo)).headers.get("content-type"), "image/png");
    assert.equal((await call("schools/switch", { id: "pine-ridge", on: false })).live, true);
    assert.deepEqual((await inApp()).map(x => x.id), ["hellgate"]);
    assert.equal((await call("schools/remove", { id: "pine-ridge" })).status, 200);
    assert.equal((await call("sign-out", {})).status, 200);
    assert.equal((await call("schools")).status, 401);
  });
} finally { run.kill(); }

await test("the app names a school only through its record: no Hellgate words left in the page's code", () => {
  const js = fs.readFileSync(path.join(ROOT, "web/app.js"), "utf8");
  assert.doesNotMatch(js.replace(/var BUILT_IN = .*;/, "").replace(/^\s*\/\/.*$/gm, ""), /Bldg|Middle school|Hellgate Elementary/);
  new vm.Script(js);
});

console.log(failed ? `\n${failed} failed` : "\nAll passed.");
process.exit(failed ? 1 : 0);
