// "The menu changed" (menu/changes.mjs): when families hear about it, and in what words.
import assert from "node:assert/strict";
import { changeMessage, menuChanges } from "../menu/changes.mjs";

let n = 0; const test = (name, f) => { f(); n++; console.log("ok  " + name); };
const base = () => ({
  months: {}, typed: {}, noLunch: ["2027-01-08"],
  days: { "2027-01-04": { items: ["Corn Dog", "Peas"] }, "2027-01-05": { items: ["Cheeseburger", "Grapes"] }, "2027-01-06": { items: ["Taco"] }, "2027-01-07": { off: "No school" }, "2027-01-11": { items: ["Soup"] }, "2027-01-14": { items: ["Pizza"] } },
  breakfast: { months: {}, noLunch: [], days: { "2027-01-05": { items: ["Cereal", "Pears"] }, "2027-01-06": { items: ["Oatmeal"] } } }, break: { days: {} },
});
const NOW = { date: "2027-01-05", hour: 9 };
const after = (edit, clock = NOW) => { const m = base(); edit(m); const c = menuChanges(base(), m, clock); return { c, msg: changeMessage(c, clock.date) }; };
const words = (edit, clock) => { const { msg } = after(edit, clock); return msg && `${msg.title} | ${msg.body}`; };

test("another main dish", () => {
  assert.equal(words(m => m.days["2027-01-06"].items = ["Chicken Nuggets", "Corn"]), "Tomorrow's lunch changed | Now Chicken Nuggets, instead of Taco.");
  assert.equal(words(m => m.days["2027-01-05"].items = ["Pizza"]), "Today's lunch changed | Now Pizza, instead of Cheeseburger.");
  assert.equal(words(m => m.days["2027-01-11"].items = ["Chili"]), "Monday's lunch changed | Now Chili, instead of Soup.");
  assert.equal(words(m => m.breakfast.days["2027-01-06"].items = ["Waffles"]), "Tomorrow's breakfast changed | Now Waffles, instead of Oatmeal.");
});
test("a day off, and a day off that is a school day after all", () => {
  assert.equal(words(m => { m.days["2027-01-06"] = { off: "Snow day" }; m.breakfast.days["2027-01-06"] = { off: "Snow day" }; }), "Tomorrow: Snow day | It was Taco.");
  assert.equal(words(m => m.days["2027-01-07"] = { items: ["Ravioli"] }), "Thursday's lunch changed | Now Ravioli. Before, it said: No school.");
});
test("nothing for sides, capitals, spaces, or the same menu published again", () => {
  assert.equal(words(() => {}), null);
  assert.equal(words(m => m.days["2027-01-06"].items = ["Taco", "Beans"]), null);
  assert.equal(words(m => m.days["2027-01-05"].items = ["CHEESE BURGER", "Grapes"]), null);
});
test("nothing for a month that is new, or a day the school left empty", () => {
  assert.equal(words(m => { m.days["2027-01-12"] = { items: ["Pasta"] }; m.days["2027-01-08"] = { items: ["Fish"] }; m.noLunch = []; }), null);
  assert.equal(menuChanges(null, base(), NOW).length, 0);
  assert.equal(words(m => { delete m.days["2027-01-06"]; m.noLunch.push("2027-01-06"); }), null);
});
test("only from today to a week ahead, and not today's after 2 PM", () => {
  assert.equal(words(m => { m.days["2027-01-04"].items = ["Stew"]; m.days["2027-01-14"].items = ["Stew"]; }), null);
  assert.equal(words(m => m.days["2027-01-05"].items = ["Pizza"], { date: "2027-01-05", hour: 14 }), null);
});
test("several changes make one message", () => {
  assert.equal(words(m => { m.days["2027-01-05"].items = ["Pizza"]; m.breakfast.days["2027-01-05"].items = ["Toast"]; }), "Today's menu changed | Lunch: Pizza · Breakfast: Toast");
  assert.equal(words(m => { m.days["2027-01-05"].items = ["Pizza"]; m.days["2027-01-06"].items = ["Nuggets"]; m.days["2027-01-11"].items = ["Chili"]; }), "Menu changes on 3 days | Today: Pizza · Tomorrow: Nuggets · Mon: Chili");
});
test("the school's name for a family with several, and never too long", () => {
  const { c } = after(m => m.days["2027-01-06"].items = ["Nuggets"]); assert.equal(changeMessage(c, NOW.date, "Hellgate Hawks").title, "Hellgate Hawks: Tomorrow's lunch changed");
  const long = after(m => { for (const k of ["2027-01-05", "2027-01-06", "2027-01-11"]) m.days[k].items = ["A very long name for a dish ".repeat(4).trim()]; }).msg; assert.ok(long.body.length <= 160 && long.body.endsWith("…"));
});
console.log(`${n} change tests passed`);
