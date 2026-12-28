// A school's menu for the school's own website: one plain page, shown there in a frame (<iframe>).
//   https://bigskylunch.com/embed/hellgate            the week
//   https://bigskylunch.com/embed/hellgate?show=month the month       ?show=day  the next lunch, small
//   …&theme=dark  or  &theme=auto (like the visitor's own setting); light without it
// It's always the menu the school published, the same the apps show. No scripts, no cookies, nothing about the visitor.
// netlify/functions/embed.mjs serves it; the words and rules are the app's (web/app.js).
import crypto from "node:crypto";
import { schoolClock } from "./reminder.mjs";
import { isDate } from "./schema.mjs";

const DOW = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MON = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const SWITCH_HOUR = 14, NOT_POSTED = "Menu not posted yet";
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const at = k => new Date(k + "T00:00:00Z"), key = d => d.toISOString().slice(0, 10);
const add = (k, n) => { const d = at(k); d.setUTCDate(d.getUTCDate() + n); return key(d); };
const dow = k => at(k).getUTCDay(), weekend = k => dow(k) === 0 || dow(k) === 6;
const monday = k => add(k, 1 - (dow(k) || 7));
const nameOf = k => `${MON[+k.slice(5, 7) - 1]} ${+k.slice(8)}`;
const has = (o, k) => !!o && Object.hasOwn(o, k);

// The app's own three (web/app.js, test/run-tests.mjs keeps them the same).
const ICONS = {
  breakfast: '<path d="M2.5 18h19"/><path d="M7 18a5 5 0 0 1 10 0"/><path d="M12 6v3"/><path d="M5.6 10.6l2 2"/><path d="M18.4 10.6l-2 2"/>',
  break: '<path d="M12 7.5c-1.6-1.2-5.5-1.6-6.6 1.6-1.2 3.4.9 9.4 3.9 10.6 1.1.4 1.8-.3 2.7-.3s1.6.7 2.7.3c3-1.2 5.1-7.2 3.9-10.6-1.1-3.2-5-2.8-6.6-1.6z"/><path d="M12 7.5c0-2 .8-3.6 2.6-4.5"/>',
  lunch: '<path d="M6 3v5a2.5 2.5 0 0 0 5 0V3"/><path d="M8.5 3v18"/><path d="M17 21V3c2 1.2 3 3.8 3 8h-3"/>',
};
const ARROW = d => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
const svg = id => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[id]}</svg>`;

// ---------- what's on the menu ----------

function monthly(m, k) {
  const day = has(m && m.days, k) ? m.days[k] : null;
  if (day) return day.items ? { items: day.items } : day.off ? { off: day.off } : { off: "See the school's menu", pic: !day.note };
  return ((m && m.noLunch) || []).includes(k) ? { off: "Nothing listed" } : null;
}
const real = m => !!m && !!(m.items || m.pic);
export function mealOn(menu, id, k) {
  if (weekend(k)) return null;
  if (id === "lunch") return has(menu.typed, k) ? (menu.typed[k] ? { items: menu.typed[k] } : { off: "No school" }) : monthly(menu, k);
  if (id === "breakfast") return monthly(menu.breakfast, k);
  const b = menu.break;
  if (!b || !schoolDay(menu, k)) return null;
  if (has(b.days, k)) return b.days[k].items ? { items: b.days[k].items } : null;
  const m = (b.menus || []).find(x => x.months.includes(+k.slice(5, 7)));
  return m ? { items: m.days[dow(k) - 1].concat(b.always || []) } : null;
}
const schoolDay = (menu, k) => !weekend(k) && (real(mealOn(menu, "lunch", k)) || real(mealOn(menu, "breakfast", k)));
function offText(menu, k) {
  const L = mealOn(menu, "lunch", k), B = mealOn(menu, "breakfast", k), off = (L && L.off) || (B && B.off);
  return off && off !== "Nothing listed" ? off : !L && !B ? NOT_POSTED : "No meals listed";
}
// Today until 2 PM, then the next school day; today when there's none in the next three weeks.
export function nextDay(menu, clock) {
  let k = clock.hour >= SWITCH_HOUR ? add(clock.date, 1) : clock.date;
  for (let i = 0; i < 21; i++, k = add(k, 1)) if (schoolDay(menu, k)) return k;
  return clock.date;
}

// ---------- the page ----------

const css = c => `
@font-face{font-family:Roboto;font-weight:400;font-display:swap;src:url(/fonts/roboto-latin-400-normal.woff2) format("woff2")}
@font-face{font-family:Roboto;font-weight:700;font-display:swap;src:url(/fonts/roboto-latin-700-normal.woff2) format("woff2")}
@font-face{font-family:Roboto;font-weight:900;font-display:swap;src:url(/fonts/roboto-latin-900-normal.woff2) format("woff2")}
:root{--main:${c.main};--high:${c.high};--text:${c.main};--card:#fff;--ink:#161A15;--mut:#5F655B;--line:#DFE2DC;--soft:#EEF0EC;color-scheme:light}
.dark{--text:${c.light};--card:#1A1D19;--ink:#EEF0EC;--mut:#9DA399;--line:#2E332C;--soft:#242823;color-scheme:dark}
@media (prefers-color-scheme:dark){.auto{--text:${c.light};--card:#1A1D19;--ink:#EEF0EC;--mut:#9DA399;--line:#2E332C;--soft:#242823;color-scheme:dark}}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}
body{margin:0;padding:2px;color:var(--ink);font:15px/1.35 Roboto,system-ui,-apple-system,"Segoe UI",sans-serif}
h1,h2,p{margin:0;overflow-wrap:break-word}a{color:inherit}a:focus-visible{outline:3px solid var(--high);outline-offset:2px}
svg{width:16px;height:16px;flex:none;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
header{display:flex;align-items:center;gap:12px;margin-bottom:10px}
.logo{width:92px;height:56px;border-radius:14px;background:var(--main);display:grid;place-items:center;flex:none}.logo img{width:82px;height:46px;object-fit:contain;display:block}
.who{flex:1;min-width:0}h1{font-size:21px;font-weight:900;line-height:1.15}.who p{color:var(--mut);font-size:14px}
nav{display:flex;gap:6px;flex:none}nav a{min-width:40px;height:40px;padding:0 12px;border-radius:12px;background:var(--card);border:1px solid var(--line);display:grid;place-items:center;text-decoration:none;font-weight:700;font-size:14px}nav a:hover{border-color:var(--text)}nav .to{padding:0}nav svg{width:20px;height:20px}
.week{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:8px}
.day{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:12px;display:flex;flex-direction:column;gap:10px;min-width:0}
.day h2{font-size:14px;font-weight:700;color:var(--mut)}.day h2 b{color:var(--ink);font-weight:900;font-size:15px}
.meal .l{display:flex;align-items:center;gap:6px;font-size:13px;font-weight:700;color:var(--mut)}.meal .n{font-weight:700;margin-top:2px}.meal .s{color:var(--mut);font-size:13px;margin-top:2px}
.lunch .n{font-size:18px;font-weight:900;line-height:1.15}.lunch .l{color:var(--text)}
.meal .no{font-size:15px;font-weight:400}.off{color:var(--mut);font-weight:700}
.now{background:var(--main);border-color:var(--main);color:#fff}.now h2,.now h2 b,.now .meal .l,.now .meal .s,.now .off{color:#fff}.now .meal .s{opacity:.9}
.none{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:26px;text-align:center;font-weight:700;color:var(--mut)}
.month{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:6px}.month .h{font-size:13px;font-weight:700;color:var(--mut);text-align:center;padding:2px 0}
.cell{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:8px 10px;min-height:74px;min-width:0;text-decoration:none;display:block}.cell:hover{border-color:var(--text)}
.cell .d{font-size:13px;font-weight:700;color:var(--mut)}.cell .d span{display:none}.cell .n{font-weight:700;font-size:14px;line-height:1.2;margin-top:2px}.cell .n.off{font-weight:400;font-size:13px}.cell.past{opacity:.6}
.cell.now{background:var(--main);border-color:var(--main)}.cell.now .d,.cell.now .n{color:#fff}.blank{visibility:hidden}
.one{display:grid;grid-template-columns:1fr 1fr;gap:8px}.one .meal{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:12px}
.one .lunch{grid-column:1/-1;order:9;background:var(--main);border-color:var(--main);color:#fff}.one .lunch .l,.one .lunch .s{color:#fff}.one .lunch .n{font-size:26px}
.one .breakfast{background:var(--high);border-color:var(--high);color:#161A15}.one .breakfast .l,.one .breakfast .s{color:#161A15}.one .alone{grid-column:1/-1}.small .logo{width:72px;height:46px}.small .logo img{width:62px;height:36px}
footer{display:flex;flex-wrap:wrap;justify-content:space-between;gap:4px 16px;margin-top:10px;font-size:13px;color:var(--mut)}
@media (max-width:640px){.week{grid-template-columns:1fr}.month{grid-template-columns:1fr}.month .h,.blank{display:none}.cell{min-height:0;display:flex;gap:10px;align-items:baseline}.cell .d{flex:none;width:58px}.cell .d span{display:inline}.cell .n{margin:0}
.big .logo{width:62px;height:44px}.big .logo img{width:54px;height:34px}h1{font-size:18px}header{gap:10px}nav a{padding:0 10px}
.week .day{gap:3px}.week .day:not(.now) .meal{display:flex;gap:8px;align-items:center}.week .day:not(.now) .s,.week .day:not(.now) .meal.break{display:none}.week .day:not(.now) .meal .l{flex:none;width:92px}.week .day:not(.now) .meal .n{font-size:15px;margin:0}.week .now{gap:8px}}`;

const NAMES = { breakfast: "Breakfast", break: "Break", lunch: "Lunch" };
function meal(school, menu, id, k, more = "") {
  const m = mealOn(menu, id, k) || (id === "break" ? null : { off: NOT_POSTED });
  if (!m) return "";
  const sides = m.items ? m.items.slice(1).join(", ") : "", note = id === "break" ? school.breakNote : id === "lunch" && m.items && school.salad ? school.salad[dow(k)] : "";
  return `<div class="meal ${id}${more}"><p class="l">${svg(id)}${NAMES[id]}</p><p class="n${m.items ? "" : " no"}">${esc(m.items ? m.items[0] : m.off)}</p>${[sides, note].filter(Boolean).map(x => `<p class="s">${esc(x)}</p>`).join("")}</div>`;
}
const order = school => ["lunch", "breakfast", "break"].filter(id => school.meals.includes(id));
const when = (k, today) => k === today ? "Today" : k === add(today, 1) ? "Tomorrow" : DOW[dow(k)];

function week(school, menu, first, today) {
  const days = [0, 1, 2, 3, 4].map(n => add(first, n));
  if (days.every(k => !schoolDay(menu, k)) && new Set(days.map(k => offText(menu, k))).size === 1) return `<p class="none">${esc(offText(menu, first))}</p>`;
  return `<div class="week">${days.map(k => `<section class="day${k === today ? " now" : ""}"><h2><b>${DOW[dow(k)]}</b> ${k === today ? "today" : +k.slice(8)}</h2>${
    schoolDay(menu, k) ? order(school).map(id => meal(school, menu, id, k)).join("") : `<p class="off">${esc(offText(menu, k))}</p>`}</section>`).join("")}</div>`;
}
function month(school, menu, first, today, link) {
  const cells = [], mk = first.slice(0, 7);
  for (let k = first; k.startsWith(mk); k = add(k, 1)) if (!weekend(k)) cells.push(k);
  const L = school.meals.includes("lunch") ? "lunch" : "breakfast";
  if (cells.every(k => !mealOn(menu, L, k))) return `<p class="none">${NOT_POSTED}</p>`;
  return `<div class="month">${[1, 2, 3, 4, 5].map(d => `<p class="h">${DOW[d]}</p>`).join("")}${"<i class=\"blank\"></i>".repeat(dow(cells[0]) - 1)}${cells.map(k => {
    const m = mealOn(menu, L, k), ok = m && m.items;
    return `<a class="cell${k === today ? " now" : k < today ? " past" : ""}" href="${link({ show: "week", from: monday(k) })}"><p class="d"><span>${DOW[dow(k)].slice(0, 3)} </span>${+k.slice(8)}</p><p class="n${ok ? "" : " off"}">${esc(ok ? m.items[0] : offText(menu, k))}</p></a>`;
  }).join("")}</div>`;
}
function one(school, menu, k) {
  if (!schoolDay(menu, k)) return `<p class="none">${esc(offText(menu, k))}</p>`;
  const small = ["breakfast", "break"].filter(id => school.meals.includes(id) && (id === "breakfast" || mealOn(menu, id, k)));
  return `<div class="one">${small.map(id => meal(school, menu, id, k, small.length === 1 ? " alone" : "")).join("")}${school.meals.includes("lunch") ? meal(school, menu, "lunch", k) : ""}</div>`;
}

const SHOW = ["week", "month", "day"], THEME = ["light", "dark", "auto"];
// { status, html, csp }. school: as in /data/schools.json, or null when there's no such school (or its app is off).
export function embedPage({ school, menu, query = {}, now = new Date() }) {
  const show = SHOW.includes(query.show) ? query.show : "week", theme = THEME.includes(query.theme) ? query.theme : "light";
  const page = (status, title, body, colors) => {
    const style = css(colors), hash = crypto.createHash("sha256").update(style).digest("base64");
    return {
      status, csp: `default-src 'none'; style-src 'sha256-${hash}'; img-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors *`,
      html: `<!doctype html><html lang="en" class="${theme}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title><style>${style}</style></head><body class="${show === "day" ? "small" : "big"}">${body}</body></html>`,
    };
  };
  if (!school || !menu) return page(404, "Menu", `<p class="none">This menu isn't available right now.</p>`, { main: "#37474F", light: "#B0BEC5", high: "#FFC845" });

  const clock = schoolClock(now), today = clock.date, next = nextDay(menu, clock);
  const link = q => esc(`/embed/${school.id}?${new URLSearchParams({ show, ...q, ...(theme === "light" ? {} : { theme }) })}`);
  // From last month to two months ahead: that's what there can be a menu for.
  const [y, m] = today.split("-").map(Number), low = key(new Date(Date.UTC(y, m - 2, 1))), high = key(new Date(Date.UTC(y, m + 2, 0)));
  const from = isDate(query.from) && query.from >= low && query.from <= high ? query.from : next;
  const nav = (back, on, here) => `<nav aria-label="Other days">${back ? `<a class="to" href="${link({ from: back })}" aria-label="Earlier">${ARROW("M15 5l-7 7 7 7")}</a>` : ""}${here ? "" : `<a href="${link({})}">Now</a>`}${on ? `<a class="to" href="${link({ from: on })}" aria-label="Later">${ARROW("M9 5l7 7-7 7")}</a>` : ""}</nav>`;
  const top = (title, line, buttons = "") => `<header><div class="logo"><img src="/${esc(school.logo)}" alt=""></div><div class="who"><h1>${esc(title)}</h1><p>${esc(line)}</p></div>${buttons}</header>`;
  const end = `<footer><span>Menus can change.</span><a href="https://bigskylunch.com/" target="_blank" rel="noopener">Get it on your phone: Big Sky Lunch</a></footer>`;

  let body;
  if (show === "day") body = top(when(next, today), `${nameOf(next)} · ${school.name}`) + one(school, menu, next);
  else if (show === "month") {
    const first = from.slice(0, 8) + "01", back = add(first, -1).slice(0, 8) + "01", on = add(first, 31).slice(0, 8) + "01";
    body = top(`${MON[+first.slice(5, 7) - 1]} ${first.slice(0, 4)}`, `${school.name} ${school.meals.includes("lunch") ? "lunch" : "breakfast"}`, nav(back >= low ? back : "", on <= high ? on : "", first.slice(0, 7) === next.slice(0, 7))) + month(school, menu, first, today, link);
  } else {
    const first = monday(from), last = add(first, 4), back = add(first, -7), on = add(first, 7);
    body = top(`${nameOf(first)} – ${first.slice(5, 7) === last.slice(5, 7) ? +last.slice(8) : nameOf(last)}`, school.name, nav(add(back, 4) >= low ? back : "", on <= high ? on : "", first === monday(next))) + week(school, menu, first, today);
  }
  return page(200, `${school.name} menu`, body + end, school.colors);
}
