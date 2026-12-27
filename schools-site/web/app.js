// The add-a-school page: sign in, see the schools, switch them on and off, add or change one.
import { HEX, shades } from "./colors.js";

const $ = id => document.getElementById(id), all = (sel, from = document) => [...from.querySelectorAll(sel)];
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const LOGO = { w: 774, h: 448 }, FIRST_LOGO = "hellgate-000000000000.png";
let schools = [], app = "", editing = null, logo = null, idTouched = false, mode = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";

// ---------- talking to the server ----------
async function call(path, body) {
  let r;
  try { r = await fetch("api/" + path, body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); }
  catch (e) { throw Object.assign(new Error("No connection. Check your internet and try again."), { status: 0 }); }
  const o = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(o.message || (r.status === 429 ? "Too many tries. Wait a minute." : "Something went wrong. Try again.")), { status: r.status, problems: o.problems });
  return o;
}
// Runs something for a button: it can't be pressed twice, and what goes wrong is said under it.
async function busy(button, err, work) {
  button.disabled = true;
  if (err) err.textContent = "";
  try { await work(); }
  catch (e) {
    if (e.status === 401) { door("in"); say($("in"), e.message); } else if (err) { err.textContent = e.message; if (e.problems) wrong(e.problems); } else news(e.message, true);
  } finally { button.disabled = false; }
}
const say = (form, text) => { form.querySelector(".err").textContent = text; };

// ---------- signing in ----------
function door(which) {
  $("room").hidden = true; $("door").hidden = false;
  for (const f of ["in", "set", "scan"]) $(f).hidden = f !== which;
  all("#door input").forEach(i => { if (which !== "scan" || i.closest("#scan")) i.value = ""; });
  $(which).querySelector("input").focus();
}
$("in").onsubmit = e => { e.preventDefault(); busy($("in").querySelector("button"), $("in").querySelector(".err"), async () => {
  try { await call("sign-in", { password: $("in-pw").value, code: $("in-code").value }); } catch (x) { $("in-code").value = ""; throw x; }
  $("in-pw").value = $("in-code").value = ""; await room();
}); };
$("set").onsubmit = e => { e.preventDefault(); busy($("set").querySelector("button"), $("set").querySelector(".err"), async () => {
  const r = await call("setup", { setupCode: $("set-code").value, password: $("set-pw").value });
  $("scan").dataset.code = $("set-code").value;
  $("scan-qr").src = r.qr; $("scan-key").textContent = r.secret.replace(/(.{4})/g, "$1 ").trim();
  door("scan");
}); };
$("scan").onsubmit = e => { e.preventDefault(); busy($("scan").querySelector("button"), $("scan").querySelector(".err"), async () => {
  await call("setup/finish", { setupCode: $("scan").dataset.code, code: $("scan-code").value });
  delete $("scan").dataset.code; $("scan-qr").removeAttribute("src"); $("scan-key").textContent = ""; await room();
}); };
$("out").onclick = () => busy($("out"), null, async () => { await call("sign-out", {}); door("in"); });

// ---------- the list ----------
async function room() {
  const r = await call("schools");
  schools = r.schools; app = r.app;
  $("door").hidden = true; $("room").hidden = false;
  list();
}
function news(text, late, again) {
  const n = $("news");
  n.hidden = !text; n.className = "news" + (late ? " late" : ""); n.textContent = text || "";
  if (again) n.append(el("button", { type: "button", textContent: "Try again", onclick: e => busy(e.target, null, async () => told(await call("schools/send", {}), "The app is up to date.")) }));
}
// After a change: does the app have it?
function told(r, done) {
  schools = r.schools;
  if (r.live === false) news("Saved here, but the app couldn't be reached. It also checks by itself at noon and 7 PM.", true, true);
  else news(done);
}
const logoSrc = s => s.logo === FIRST_LOGO ? "hellgate.png" : "api/logo/" + s.logo;
function list() {
  $("edit").hidden = true; $("schools").hidden = $("new").hidden = false;
  $("schools").replaceChildren(...schools.map(s => {
    const c = shades(s), link = app + "/?school=" + s.id;
    const band = el("div", { className: "band" }, el("div", {}, el("b", { textContent: s.name }), el("span", { textContent: s.town })), el("img", { src: logoSrc(s), alt: "" }));
    band.style.background = c.main;
    const sw = el("button", { type: "button", className: "switch", onclick: () => flip(s, sw) });
    sw.setAttribute("role", "switch"); sw.setAttribute("aria-checked", String(s.on)); sw.setAttribute("aria-label", s.name + " in the app");
    const card = el("article", { className: "card school" + (s.on ? "" : " off") }, band,
      el("div", { className: "row" }, sw, el("p", { textContent: s.on ? "On" : "Off" }, el("small", { textContent: s.on ? "Families can pick it" : "Families don't see it" })), el("button", { type: "button", textContent: "Change", onclick: () => open(s) })));
    if (s.on) card.append(el("p", { className: "link", textContent: link.replace(/^https?:\/\//, "") }, el("button", { type: "button", textContent: "Copy link", onclick: e => navigator.clipboard.writeText(link).then(() => { e.target.textContent = "Copied"; setTimeout(() => { e.target.textContent = "Copy link"; }, 1800); }) })));
    return card;
  }));
}
function ask(title, text, yes) {
  $("ask-t").textContent = title; $("ask-p").textContent = text; $("ask-yes").textContent = yes;
  $("ask").showModal();
  return new Promise(ok => { const end = v => { $("ask").onclose = null; $("ask").close(); ok(v); }; $("ask-yes").onclick = () => end(true); $("ask-no").onclick = () => end(false); $("ask").onclose = () => ok(false); });
}
async function flip(s, button) {
  const on = !s.on;
  if (!(await ask(on ? `Switch ${s.name} on?` : `Switch ${s.name} off?`, on ? "Families see it in the app right away." : "It leaves the app right away, also for families who picked it.", on ? "Switch on" : "Switch off"))) return;
  await busy(button, null, async () => { told(await call("schools/switch", { id: s.id, on }), on ? `${s.name} is in the app now.` : `${s.name} is out of the app now.`); list(); });
}

// ---------- the form ----------
const value = id => $(id).value.trim().replace(/\s+/g, " ");
const color = id => { let v = $(id).value.trim().toUpperCase(); if (v && v[0] !== "#") v = "#" + v; return v; };
const meals = () => all(".checks input").filter(i => i.checked).map(i => i.value);
function record() {
  const r = { id: value("f-id"), name: value("f-name"), full: value("f-full"), town: value("f-town"), main: color("f-main"), high: color("f-high"), meals: meals(), breakNote: value("f-note"),
    salad: Object.fromEntries(all("#salad input").map(i => [i.dataset.day, i.value.trim().replace(/\s+/g, " ")]).filter(([, t]) => t)) };
  // Hand-picked shades (Hellgate has them) stay only while the colors they belong to stay.
  if (editing && editing.light && editing.main === r.main) r.light = editing.light;
  if (editing && editing.line && editing.high === r.high) r.line = editing.line;
  return r;
}
function open(s) {
  editing = s; logo = null; idTouched = !!s;
  news("");
  $("edit-title").textContent = s ? s.name : "New school";
  const v = s || { name: "", full: "", town: "", main: "#1D4F91", high: "#FFC72C", meals: ["breakfast", "lunch"], breakNote: "", salad: null, id: "" };
  for (const [k, id] of [["name", "f-name"], ["full", "f-full"], ["town", "f-town"], ["main", "f-main"], ["high", "f-high"], ["breakNote", "f-note"], ["id", "f-id"]]) $(id).value = v[k] || "";
  $("c-main").value = v.main.toLowerCase(); $("c-high").value = v.high.toLowerCase();
  all(".checks input").forEach(i => { i.checked = v.meals.includes(i.value); });
  all("#salad input").forEach(i => { i.value = (v.salad && v.salad[i.dataset.day]) || ""; });
  $("salad").open = !!v.salad;
  $("f-id").readOnly = !!s;
  $("f-logo").value = ""; $("logo-say").textContent = s ? "Choose a new picture" : "Choose a picture";
  $("remove").hidden = !s || s.on || s.id === "hellgate";
  wrong({}); say($("edit"), "");
  $("schools").hidden = $("new").hidden = true; $("edit").hidden = false;
  look(); window.scrollTo(0, 0);
  if (!s) $("f-name").focus();
}
$("new").onclick = () => open(null);
$("back").onclick = () => { news(""); list(); };
const picture = () => logo || (editing ? logoSrc(editing) : "");

// What's wrong, next to the field it's about.
function wrong(problems) {
  all("[data-f]").forEach(f => {
    f.classList.toggle("bad", !!problems[f.dataset.f]);
    all(".wrong", f).forEach(e => e.remove());
    if (problems[f.dataset.f]) f.append(el("span", { className: "wrong", textContent: problems[f.dataset.f] }));
  });
  if (problems.salad) $("salad").open = true;
  const first = document.querySelector("[data-f].bad");
  if (first) first.scrollIntoView({ block: "center" });
}
function right(f) {
  f.classList.remove("bad"); all(".wrong", f).forEach(e => e.remove());
  if (!document.querySelector("[data-f].bad")) $("edit").querySelector(".fields > .err").textContent = "";
}

// The phone beside the form.
function look() {
  const r = record(), p = $("phone"), dark = mode === "dark", ok = HEX.test(r.main) && HEX.test(r.high), src = picture();
  $("note-l").hidden = !r.meals.includes("break");
  $("logo-pic").hidden = !src; if (src) $("logo-pic").src = src;
  all(".tabs button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.mode === mode)));
  if (!ok) return;
  const c = shades(r);
  document.querySelector(".drop i").style.background = c.main;
  $("notes").textContent = c.notes.join(" ");
  p.className = "phone" + (dark ? " dark" : "");
  for (const [k, v] of [["--main", c.main], ["--high", c.high], ["--ring", dark ? c.light : c.main]]) p.style.setProperty(k, v);
  const tile = (cls, ...kids) => el("div", { className: cls }, ...kids), b = t => el("b", { textContent: t }), s = t => el("small", { textContent: t }), has = m => r.meals.includes(m);
  const small = [has("breakfast") && ["bf", s("Breakfast"), b("Waffle Sticks/Syrup"), "Yogurt"], has("break") && ["bk", s("Break"), b("Cereal"), "Fruit", el("br"), r.breakNote]].filter(Boolean);
  const week = tile("wk w", ...["Mon", "Tue", "Wed", "Thu", "Fri"].map((d, i) => el("span", { textContent: d, className: i === 1 ? "now" : i === 3 ? "ring" : "" })));
  p.replaceChildren(tile("date", b("Tuesday"), "Today, Jan 12"), tile("logo", ...(src ? [el("img", { src, alt: "" })] : [])),
    ...small.map(([cls, ...kids]) => tile(cls + (small.length === 1 ? " w" : ""), ...kids)),
    ...(has("lunch") ? [tile("ln w", s("Lunch"), b("Sloppy Joe"), "Seasoned Tots", el("br"), "Apple Slices", el("i", { textContent: r.salad["2"] || "" }), el("p", {}, el("span", { textContent: "School" }), el("span", { textContent: "Home" })))] : []), week);
}
all(".tabs button").forEach(b => { b.onclick = () => { mode = b.dataset.mode; look(); }; });
for (const k of ["main", "high"]) {
  $("c-" + k).addEventListener("input", e => { $("f-" + k).value = e.target.value.toUpperCase(); look(); });
  $("f-" + k).addEventListener("input", () => { const v = color("f-" + k); if (HEX.test(v)) { $("c-" + k).value = v.toLowerCase(); look(); } });
  $("f-" + k).addEventListener("change", () => { $("f-" + k).value = color("f-" + k); });
}
$("f-name").addEventListener("input", () => {
  if (!editing && !idTouched) right(document.querySelector('[data-f="id"]'));
  if (!editing && !idTouched) $("f-id").value = $("f-name").value.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f'’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "");
});
$("f-id").addEventListener("input", () => { idTouched = $("f-id").value !== ""; });
all("#edit input").forEach(i => i.addEventListener("input", () => right(i.closest("[data-f]"))));
all("#edit input").forEach(i => { if (!["f-logo", "f-main", "f-high", "c-main", "c-high"].includes(i.id)) i.addEventListener("input", look); });

// The logo: empty space around it is trimmed, then it's fitted into the one size every logo in the app has.
$("f-logo").addEventListener("change", async e => {
  const f = e.target.files[0];
  if (!f) return;
  const url = URL.createObjectURL(f), im = new Image();
  try { im.src = url; await im.decode(); } catch (x) { $("logo-say").textContent = "This page can't read that file. Try a PNG."; URL.revokeObjectURL(url); return; }
  const canvas = (w, h) => { const c = el("canvas", { width: w, height: h }), g = c.getContext("2d", { willReadFrequently: true }); g.imageSmoothingQuality = "high"; return [c, g]; };
  const w0 = im.naturalWidth || LOGO.w, h0 = im.naturalHeight || LOGO.h, svg = f.type === "image/svg+xml", k = svg ? 1600 / Math.max(w0, h0) : Math.min(1, 1600 / Math.max(w0, h0));
  const [a, g] = canvas(Math.max(1, Math.round(w0 * k)), Math.max(1, Math.round(h0 * k)));
  g.drawImage(im, 0, 0, a.width, a.height); URL.revokeObjectURL(url);
  const d = g.getImageData(0, 0, a.width, a.height).data, seen = (x, y) => d[(y * a.width + x) * 4 + 3];
  let x0 = a.width, y0 = a.height, x1 = -1, y1 = -1;
  for (let y = 0; y < a.height; y++) for (let x = 0; x < a.width; x++) if (seen(x, y) > 12) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) { $("logo-say").textContent = "That picture is empty. Choose another."; return; }
  const w = x1 - x0 + 1, h = y1 - y0 + 1, fit = Math.min(LOGO.w / w, LOGO.h / h), [o, q] = canvas(LOGO.w, LOGO.h);
  q.drawImage(a, x0, y0, w, h, (LOGO.w - w * fit) / 2, (LOGO.h - h * fit) / 2, w * fit, h * fit);
  logo = o.toDataURL("image/png");
  const solid = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].every(([x, y]) => seen(x, y) > 250);
  $("logo-say").textContent = solid ? "This logo has a solid background. One with a clear background looks better." : fit > 1.6 ? "This picture is small, so it may look soft. A bigger one is better." : f.name;
  look();
});

$("edit").onsubmit = e => { e.preventDefault(); busy($("save"), $("edit").querySelector(".fields > .err"), async () => {
  wrong({});
  const isNew = !editing, r = await call("schools/save", { school: record(), isNew, logo });
  told(r, isNew ? `${r.school.name} is saved. It's off: switch it on when you're ready.` : r.school.on ? `Saved. ${r.school.name} is up to date in the app.` : `Saved. ${r.school.name} is still off.`);
  list(); window.scrollTo(0, 0);
}); };
$("remove").onclick = async () => {
  const s = editing;
  if (await ask(`Remove ${s.name}?`, "Its name, colors and logo are deleted here. This can't be undone.", "Remove")) await busy($("remove"), $("edit").querySelector(".fields > .err"), async () => { told(await call("schools/remove", { id: s.id }), `${s.name} is removed.`); list(); });
};

// ---------- starting ----------
(async () => {
  try {
    const me = await call("me");
    if (me.signedIn) await room(); else door(me.open ? "set" : "in");
    if (!me.signedIn && !me.open && !me.account) say($("in"), "This site isn't set up yet: SETUP_CODE is missing in Netlify's settings.");
  } catch (e) { door("in"); say($("in"), e.message); }
})();
