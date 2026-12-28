// The menu a school puts on its own website (menu/embed.mjs, netlify/functions/embed.mjs).
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import { embedPage, nextDay } from "../menu/embed.mjs";
import { BUILT_IN } from "../menu/schools.mjs";

let n = 0; const test = (name, f) => { f(); n++; console.log("ok  " + name); };
const hellgate = BUILT_IN.schools ? BUILT_IN.schools[0] : BUILT_IN[0], school = { logo: "img/hawks-logo.png", colors: { main: "#29610B", high: "#F2C200", light: "#5DB52C", line: "#7A5E00" }, meals: ["breakfast", "break", "lunch"], breakNote: "Middle school", salad: { 2: "No salad bar Tue" }, ...hellgate };
const menu = {
  months: { "2027-01": { ok: true } }, typed: {}, noLunch: ["2027-01-08"],
  days: { "2027-01-01": { off: "No school" }, "2027-01-04": { items: ["Corn Dog", "Peas"] }, "2027-01-05": { items: ["Mac <b>& Cheese", "Grapes"] }, "2027-01-06": { items: ["Taco"] }, "2027-01-07": { off: "Winter break" } },
  breakfast: { months: {}, noLunch: [], days: { "2027-01-04": { items: ["Cereal", "Pears"] }, "2027-01-11": { items: ["Oatmeal"] } } },
  break: { days: { "2027-01-05": { items: ["Mini Pancakes", "Yogurt"] } } },
};
const at = (date, time = "17:00") => new Date(`${date}T${time}:00Z`); // 17:00Z is 10 AM in Montana in winter
const show = (query = {}, now = at("2027-01-05"), s = school, m = menu) => embedPage({ school: s, menu: m, query, now });
const text = h => h.replace(/<style>[^]*?<\/style>/, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const days = h => (h.match(/<section class="day[^]*?<\/section>/g) || []).map(text);

test("the week: five days, today marked, every meal the school serves", () => {
  const h = show().html, d = days(h);
  assert.equal(d.length, 5);
  assert.match(text(h), /January 4 – 8 /);
  assert.equal(d[0], "Monday 4 Lunch Corn Dog Peas Salad bar: Bldg 3 and 4 Breakfast Cereal Pears");
  assert.match(d[1], /^Tuesday today Lunch Mac &lt;b&gt;&amp; Cheese Grapes No salad bar Tue Breakfast Menu not posted yet Break Mini Pancakes Yogurt Middle school$/);
  assert.equal(d[3], "Thursday 7 Winter break"); assert.equal(d[4], "Friday 8 No meals listed");
  assert.equal(h.match(/class="day now"/g).length, 1);
});
test("words from the menu can't become part of the page", () => { for (const q of [{}, { show: "month" }, { show: "day" }]) assert.ok(!show(q).html.includes("<b>&") && !show(q).html.includes("<b>&amp;")); });
test("the month: a link for every weekday, days off in words", () => {
  const h = show({ show: "month" }).html, cells = h.match(/<a class="cell[^]*?<\/a>/g);
  assert.equal(cells.length, 21); assert.equal(text(cells[0]), "Fri 1 No school"); assert.equal(text(cells[1]), "Mon 4 Corn Dog");
  assert.match(cells[2], /class="cell now"/); assert.match(cells[1], /class="cell past"/); assert.equal(h.match(/class="blank"/g).length, 4);
  assert.match(cells[1], /href="\/embed\/hellgate\?show=week&amp;from=2027-01-04"/);
  assert.match(h, /\.cell\.now\{background:var\(--main\)/); // white words need the school's color behind them
});
test("the day: today until 2 PM, then the next school day", () => {
  assert.match(text(show({ show: "day" }).html), /Today January 5/);
  const later = text(show({ show: "day" }, at("2027-01-05", "21:30")).html); assert.match(later, /Tomorrow January 6/); assert.match(later, /Lunch Taco/);
  assert.equal(nextDay(menu, { date: "2027-01-06", hour: 15 }), "2027-01-11"); // over the days off and the weekend
});
test("on a weekend and in a break the week with the next school day opens", () => {
  assert.match(text(show({}, at("2027-01-02")).html), /January 4 – 8/);
  assert.match(text(show({}, at("2027-01-07", "22:00")).html), /January 11 – 15/);
});
test("a week or a month that isn't there yet says so", () => {
  assert.match(text(show({ from: "2027-02-08" }).html), /Menu not posted yet/); assert.equal(days(show({ from: "2027-02-08" }).html).length, 0);
  assert.match(text(show({ show: "month", from: "2027-02-01" }).html), /Menu not posted yet/);
});
test("the arrows stop where there can't be menus, and odd addresses open the plain week", () => {
  const h = show({ show: "month", from: "2026-12-10" }).html; assert.ok(!/aria-label="Earlier"/.test(h)); assert.match(h, /aria-label="Later"/); assert.match(h, />Now</);
  const plain = show().html; for (const q of [{ from: "1999-01-01" }, { from: "\"><script>" }, { show: "<x>", theme: "\" onload=" }, { from: "2027-13-45" }]) assert.equal(show(q).html, plain);
});
test("no scripts, no cookies, and only its own style; any website may show it", () => {
  for (const q of [{}, { show: "month", theme: "dark" }, { show: "day", theme: "auto" }]) {
    const p = show(q), style = /<style>([^]*?)<\/style>/.exec(p.html)[1];
    assert.ok(p.csp.includes(`'sha256-${crypto.createHash("sha256").update(style).digest("base64")}'`)); assert.match(p.csp, /default-src 'none'/); assert.match(p.csp, /frame-ancestors \*/);
    assert.ok(!/<script|javascript:|\son\w+=|\sstyle=/i.test(p.html));
  }
});
test("each school's own logo and colors, only the meals it serves", () => {
  const s = { ...school, id: "river-bend", name: "River Bend", logo: "data/schools/river-bend/x.png", colors: { main: "#1D4F91", high: "#FFC72C", light: "#7FA6DB", line: "#7A5E00" }, meals: ["lunch"], salad: null, breakNote: "" }, h = show({}, at("2027-01-05"), s).html;
  assert.match(h, /--main:#1D4F91/); assert.match(h, /src="\/data\/schools\/river-bend\/x\.png"/); assert.ok(!/Breakfast|Break|Hawks|Middle school/.test(text(h)));
});
test("a school that isn't there, or whose app is off", () => { for (const o of [{ school: null, menu }, { school, menu: null }]) { const p = embedPage(o); assert.equal(p.status, 404); assert.match(text(p.html), /This menu isn't available right now\./); } });
test("the app's icons", () => { const app = fs.readFileSync(new URL("../web/app.js", import.meta.url), "utf8"), own = fs.readFileSync(new URL("../menu/embed.mjs", import.meta.url), "utf8"); for (const i of ["M2.5 18h19", "M12 7.5c-1.6-1.2-5.5-1.6-6.6 1.6-1.2 3.4.9 9.4 3.9 10.6 1.1.4 1.8-.3 2.7-.3s1.6.7 2.7.3c3-1.2 5.1-7.2 3.9-10.6-1.1-3.2-5-2.8-6.6-1.6z", "M17 21V3c2 1.2 3 3.8 3 8h-3"]) assert.ok(app.includes(i) && own.includes(i), i); });
test("every other page of the site still can't be framed", () => { const t = fs.readFileSync(new URL("../netlify.toml", import.meta.url), "utf8"); assert.match(t, /for = "\/\*"[^]*?frame-ancestors 'none'/); assert.match(t, /X-Frame-Options = "DENY"/); });
console.log(`${n} embed tests passed`);
