// The lunch menu app. It reads the list of schools (data/schools.json) and the menu of each school the family picked.
// This site's server makes both from the school menu planner (menu/planner.mjs). Families only ever choose schools here.
(function () {
  "use strict";
  if (document.documentElement.classList.contains("front")) return; // the front page (start.js), not the menu

  var APP = "Big Sky Lunch"; // the app's name, wherever this file says it
  var SWITCH_HOUR = 14; // after 2 PM, show the next school day
  var TZ = "America/Denver"; // the school's time, wherever the viewer is
  var DOW = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var MONL = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  // In the order they're served.
  var ALL_MEALS = [
    { id: "breakfast", c: "b", short: "Breakfast" },
    { id: "break", c: "k", short: "Break" },
    { id: "lunch", c: "l", short: "Lunch" },
  ];
  var MEALS = ALL_MEALS; // the ones the school on screen serves

  // ---------- schools ----------
  var FIRST_SCHOOL = "hellgate"; // the first school: what's saved on phones from before there were several belongs to it
  var MOST = 3;                  // a family can pick this many
  var LIST = [];                 // every school that is on
  var SCH = null;                // the one on screen
  var mine = [];                 // the ones this family picked
  // If the list can't be loaded at all, Hellgate's families still get their menu (same as BUILT_IN in menu/schools.mjs; a test keeps them equal).
  var BUILT_IN = [{"id":"hellgate","name":"Hellgate Hawks","full":"Hellgate Elementary K-8","town":"Missoula, Montana","colors":{"main":"#29610B","high":"#F2C200","light":"#5DB52C","line":"#7A5E00"},"meals":["breakfast","break","lunch"],"breakNote":"Middle school","salad":{"1":"Salad bar: Bldg 3 and 4","2":"No salad bar Tue","3":"Salad bar: Bldg 4","4":"Salad bar: Bldg 4","5":"Salad bar: Bldg 3 and 4"},"logo":"img/hawks-logo.png","menu":"data/menu.json","calendar":"calendar.ics"}];
  var SCHOOL_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
  function words(v, max) { return typeof v === "string" && v.length <= max; }
  // Only schools that look right; anything odd is left out.
  function cleanList(o) {
    if (!o || o.v !== 1 || !Array.isArray(o.schools)) throw new Error("not a list of schools");
    var good = o.schools.filter(function (x) {
      return x && SCHOOL_ID.test(x.id) && words(x.name, 60) && x.name && words(x.town, 60) && words(x.full, 100) && words(x.breakNote, 40) && SchoolLook.ok(x)
        && Array.isArray(x.meals) && x.menu === (x.id === FIRST_SCHOOL ? "data/menu.json" : "data/schools/" + x.id + "/menu.json")
        && x.calendar === (x.id === FIRST_SCHOOL ? "calendar.ics" : "data/schools/" + x.id + "/calendar.ics");
    });
    if (o.schools.length && !good.length) throw new Error("no school in the list can be used"); // an empty list is an answer: every school is off
    return good;
  }
  function byId(id) { return LIST.filter(function (x) { return x.id === id; })[0] || null; }
  // The name something is saved under: Hellgate's as always, any other school's with the school's name behind it.
  function own(k) { return SCH && SCH.id !== FIRST_SCHOOL ? k + "@" + SCH.id : k; }

  var $ = function (id) { return document.getElementById(id); };
  function p2(n) { return (n < 10 ? "0" : "") + n; }
  function key(d) { return d.getFullYear() + "-" + p2(d.getMonth() + 1) + "-" + p2(d.getDate()); }
  function add(d, n) { var x = new Date(d); x.setDate(x.getDate() + n); return x; }
  function monday(d) { return add(d, -((d.getDay() + 6) % 7)); }
  function esc(s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;"); }
  // A day picture's name, e.g. "cells/2026-11-10.png" (same rule as PICTURE in menu/schema.mjs; a test keeps them equal).
  var PICTURE = /^cells(-breakfast)?\/\d{4}-\d\d-\d\d\.png$/;
  // JSON.parse that refuses keys which could change an object's prototype.
  function safeParse(text) {
    return JSON.parse(text, function (k, v) {
      if (k === "__proto__" || k === "constructor" || k === "prototype") throw new Error("refused key " + k);
      return v;
    });
  }
  function weekend(d) { return d.getDay() === 0 || d.getDay() === 6; }
  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function store(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } }

  // Preview switches (?now=, ?pictures) work only on a test copy on this computer, so nobody can
  // send a parent a link that shows another day's menu as "Today".
  var LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  function preview(name) { return LOCAL ? new URLSearchParams(location.search).get(name) : null; }

  // Opened from a home-screen icon added back when Hawks Lunch lived at the old GitHub address
  // (the old address forwards here with ?from=old). That icon belongs to the old address, so an
  // iPhone won't give it reminders, and it never counts as "on the home screen" here. The cards
  // below tell the parent to swap it for a new one. Remembered for this visit, then the address is tidied.
  var OLD_ICON = /(^|[?&])from=old(&|$)/.test(location.search.slice(1));
  try {
    if (OLD_ICON) { sessionStorage.setItem("hl-old-icon", "1"); history.replaceState(null, "", location.pathname + "?menu" + location.hash); }
    else OLD_ICON = sessionStorage.getItem("hl-old-icon") === "1";
  } catch (e) { /* private mode: still fine for this page load */ }

  // Today's date and hour in Montana. ?now=2026-11-23T15:00 pretends it's another time (test copies only).
  function schoolNow() {
    var q = preview("now");
    if (q) {
      var m = q.match(/^(\d{4})-(\d\d)-(\d\d)(?:T(\d\d))?/);
      if (m) return { day: new Date(+m[1], +m[2] - 1, +m[3], 12), hour: +(m[4] || 9) };
    }
    var parts = {};
    new Intl.DateTimeFormat("en-US", { timeZone: TZ, year: "numeric", month: "numeric", day: "numeric", hour: "numeric", hourCycle: "h23" })
      .formatToParts(new Date()).forEach(function (p) { parts[p.type] = p.value; });
    return { day: new Date(+parts.year, +parts.month - 1, +parts.day, 12), hour: +parts.hour };
  }

  var M = null;

  // Which meals to show (the viewer's choice, remembered on this device).
  var show = { breakfast: true, "break": true, lunch: true };
  function loadShow() {
    show = { breakfast: true, "break": true, lunch: true };
    try { var was = JSON.parse(store(own("hl-meals")) || "null"); if (was) for (var x in show) if (has(was, x)) show[x] = !!was[x]; } catch (e) {}
    if (!MEALS.some(function (m) { return show[m.id]; })) MEALS.forEach(function (m) { show[m.id] = true; });
  }

  // One icon per meal, the same as the iPhone app: sunrise, apple, fork and knife.
  var ICONS = {
    breakfast: '<path d="M2.5 18h19"/><path d="M7 18a5 5 0 0 1 10 0"/><path d="M12 6v3"/><path d="M5.6 10.6l2 2"/><path d="M18.4 10.6l-2 2"/>',
    "break": '<path d="M12 7.5c-1.6-1.2-5.5-1.6-6.6 1.6-1.2 3.4.9 9.4 3.9 10.6 1.1.4 1.8-.3 2.7-.3s1.6.7 2.7.3c3-1.2 5.1-7.2 3.9-10.6-1.1-3.2-5-2.8-6.6-1.6z"/><path d="M12 7.5c0-2 .8-3.6 2.6-4.5"/>',
    lunch: '<path d="M6 3v5a2.5 2.5 0 0 0 5 0V3"/><path d="M8.5 3v18"/><path d="M17 21V3c2 1.2 3 3.8 3 8h-3"/>'
  };
  function icon(id) { return svg(ICONS[id]); }

  // What one monthly menu says for a day: {items}, {off: text}, {pic}, {unreadable: month}, or null (not posted).
  function fromMonthly(meal, k) {
    var day = meal.days[k];
    if (day) {
      if (day.items) return { items: day.items };
      if (day.off) return { off: day.off };
      return { pic: day }; // words couldn't be read: a picture of the school's box
    }
    if (meal.noLunch.indexOf(k) >= 0) return { off: "Nothing listed" };
    var mo = meal.months[k.slice(0, 7)];
    if (mo && !mo.ok) return { unreadable: mo };
    return null;
  }
  function real(l) { return !!(l && (l.items || (l.pic && !l.pic.note))); }
  function schoolDay(d) { return !weekend(d) && (real(mealFor("lunch", d)) || real(mealFor("breakfast", d))); }

  function mealFor(id, d) {
    var k = key(d);
    if (id === "lunch") {
      if (has(M.typed, k)) return M.typed[k] ? { items: M.typed[k] } : { off: "No school" };
      return fromMonthly(M.lunch, k);
    }
    if (id === "breakfast") return fromMonthly(M.breakfast, k);
    // Break: day by day, or (Breakfast @ Break) the same menu every week of a month. On school days only.
    if (!M.brk || weekend(d) || !schoolDay(d)) return null;
    if (M.brk.days && has(M.brk.days, k)) return M.brk.days[k].items ? { items: M.brk.days[k].items } : null;
    if (!M.brk.menus) return null;
    for (var i = 0; i < M.brk.menus.length; i++) {
      var mm = M.brk.menus[i];
      if (mm.months.indexOf(d.getMonth() + 1) >= 0) return { items: mm.days[d.getDay() - 1].concat(M.brk.always || []) };
    }
    return null;
  }

  function label(day, today) {
    var diff = Math.round((day - today) / 86400000);
    if (diff === 0) return "Today";
    if (diff === 1) return "Tomorrow";
    return DOW[day.getDay()] + ", " + MON[day.getMonth()] + " " + day.getDate();
  }

  // Today until 2 PM, then the next school day. Skips days off; stops where the menus run out.
  function pick(now) {
    var day = now.hour >= SWITCH_HOUR ? add(now.day, 1) : new Date(now.day);
    for (var i = 0; i < 21; i++, day = add(day, 1)) {
      if (weekend(day)) continue;
      if (!mealFor("lunch", day) && !mealFor("breakfast", day)) break;
      if (schoolDay(day)) return { day: day, ok: true, label: label(day, now.day) };
    }
    return { day: day, ok: false, label: null };
  }

  function salad(dow) { var t = SCH.salad && SCH.salad[dow]; return words(t, 80) ? t : ""; }

  // Favorite foods, saved separately for each meal ("lunch|cheeseburger" → 1), so a favorite
  // shows again whenever that food comes back. Kept on this phone only; never sent anywhere.
  var likes = {};
  function foodKey(s) { return String(s).toLowerCase().replace(/\s+/g, " ").trim(); }
  function likeKey(meal, s) { return meal + "|" + foodKey(s); }
  function loadLikes() {
    try { likes = JSON.parse(store(own("hl-likes")) || "{}") || {}; } catch (e) { likes = {}; }
    if (typeof likes !== "object" || Array.isArray(likes)) likes = {};
    // Ratings saved before they were per meal ("cheeseburger") apply to every meal: convert them once.
    Object.keys(likes).forEach(function (k) {
      if (k.indexOf("|") >= 0) return;
      ALL_MEALS.forEach(function (m) { if (!has(likes, m.id + "|" + k)) likes[m.id + "|" + k] = likes[k]; });
      delete likes[k];
    });
    // Only favorites are kept now (the old thumbs-down ratings are dropped).
    Object.keys(likes).forEach(function (k) { if (likes[k] !== 1) delete likes[k]; });
  }
  function isFav(meal, s) { var k = likeKey(meal, s); return has(likes, k) && likes[k] === 1; }
  function toggleFav(meal, s) {
    var k = likeKey(meal, s);
    if (has(likes, k)) delete likes[k]; else likes[k] = 1;
    store(own("hl-likes"), JSON.stringify(likes));
    store("hl-likes-hint", "1");
  }

  // Each school day's lunch: eaten at school or brought from home ("2026-11-20" → "school" | "home").
  var plan = {};
  function loadPlan() {
    try { plan = safeParse(store(own("hl-plan")) || "{}") || {}; } catch (e) { plan = {}; }
    if (typeof plan !== "object" || Array.isArray(plan)) plan = {};
  }
  function planFor(d) { var v = has(plan, key(d)) ? plan[key(d)] : null; return v === "school" || v === "home" ? v : null; }
  function setPlan(k, v) {
    if (plan[k] === v) delete plan[k]; else plan[k] = v; // tapping the chosen one again clears it
    store(own("hl-plan"), JSON.stringify(plan));
    store("hl-likes-hint", "1");
  }
  // Forget choices older than about three months.
  function prunePlan(today) {
    var cut = key(add(today, -90)), changed = false;
    Object.keys(plan).forEach(function (k) { if (!/^\d{4}-\d\d-\d\d$/.test(k) || k < cut) { delete plan[k]; changed = true; } });
    if (changed) store(own("hl-plan"), JSON.stringify(plan));
  }
  // Ask the browser to keep this site's saved data (ratings, meal choices) instead of clearing it when space runs low.
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {}); } catch (e) {}

  var HEART = '<path d="M12 20s-7-4.4-9-8.6C1.6 8.4 3.4 5 6.8 5c2 0 3.3 1.1 5.2 3 1.9-1.9 3.2-3 5.2-3 3.4 0 5.2 3.4 3.8 6.4C19 15.6 12 20 12 20z"/>';
  var SCHOOL = '<path d="M12.24 3.56L23.22 9.05A0.51 0.51 0 0 1 23.22 9.96L22.39 10.37V14.6L23.28 17.73A0.54 0.54 0 0 1 22.77 18.48H20.25A0.54 0.54 0 0 1 19.71 17.73L20.6 14.6V11.25L12.24 15.43A0.54 0.54 0 0 1 11.76 15.43L0.78 9.96A0.51 0.51 0 0 1 0.78 9.05L11.76 3.56A0.54 0.54 0 0 1 12.24 3.56z" fill="currentColor" stroke="none"/><path d="M6 13.9L12 16.9L18 13.9V17.2C18 18.86 15.32 20.2 12 20.2 8.68 20.2 6 18.86 6 17.2z" fill="currentColor" stroke="none"/>'; // a solid graduation cap
  var HOME = '<path d="M3.5 11 12 4l8.5 7"/><path d="M5.5 9.5v11h13v-11"/><path d="M10 20.5v-6h4v6"/>';
  var CHECK = '<path d="M5 12.5l4.5 4.5L19 7.5"/>';
  var BACK = '<path d="M14.5 5.5L8 12l6.5 6.5"/>', FWD = '<path d="M9.5 5.5L16 12l-6.5 6.5"/>', RETURN = '<path d="M8.5 5L4 9.5 8.5 14"/><path d="M4 9.5h10.5a5 5 0 0 1 0 10H11"/>';
  function svg(paths) { return '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">' + paths + "</svg>"; }

  // A picture of the school's box, drawn in the text color (no white box). scale is about the text size.
  // Only the build's own picture names and plain numbers go into the style (nothing else from the data).
  function pic(p, alt, scale) {
    var w = Math.round(+p.w), h = Math.round(+p.h);
    if (!PICTURE.test(p.img) || !(w > 0 && w < 5000) || !(h > 0 && h < 5000)) return '<p class="say">See the school&#39;s menu</p>';
    var src = "url(data/" + p.img + ")";
    return '<span class="pic" role="img" aria-label="' + esc(alt) + '" style="width:' + Math.round(w * scale) + "px;aspect-ratio:"
      + w + "/" + h + ";-webkit-mask-image:" + src + ";mask-image:" + src + '"></span>';
  }
  // A link to the school's file, only if it's an https address on the school's file hosts.
  function schoolUrl(u) {
    try { var x = new URL(u); return x.protocol === "https:" && /(^|\.)(finalsite\.net|hellgate\.k12\.mt\.us)$/.test(x.hostname) ? x.href : null; } catch (e) { return null; }
  }

  function mealName(id) { return id === "lunch" ? "Lunch" : id === "breakfast" ? "Breakfast" : "Breakfast @ Break"; }
  var NOT_POSTED = "Menu not posted yet";

  // ---------- the screens: Day, Week and Month ----------
  // Every tile has a name (data-k), so motion.js can move it from one picture to the next.
  var HM = window.HawksMotion;
  // With Chrome's "Desktop site" on (see start.js), an Android phone says it's a Linux computer.
  var ANDROID = /android/i.test(navigator.userAgent) || (document.documentElement.classList.contains("wide") && /Linux/.test(navigator.userAgent));
  document.documentElement.classList.add(ANDROID ? "and" : "ios"); // rounder buttons on Android
  var now, picked, TODAY = "", FIRST = "", LAST = "";
  var s = { view: "day", day: "" };   // what's on screen
  // The Android app shows this page itself, without a browser, and keeps the evening reminder itself. This is how the two talk
  // (android/…/LauncherActivity.java). Nothing here on a website, an iPhone, or the Android app up to 1.0.41.
  var PHONE = window.BigSkyApp && typeof window.BigSkyApp.postMessage === "function" ? window.BigSkyApp : null;
  // In the Android app at all. It has its own copy of these files inside it (android/…/Screens.java); only the school list, the
  // menus and the logos come from the site.
  var OWN = !!PHONE || / BigSkyLunch\//.test(navigator.userAgent);
  function tellPhone(o) { if (PHONE) PHONE.postMessage(JSON.stringify(o)); }
  // Opened as an app: from our own app or from a home screen icon.
  function asApp() { return OWN || !!navigator.standalone || matchMedia("(display-mode: standalone)").matches; }
  var arrowsOn = false;

  function D(k) { var a = k.split("-"); return new Date(+a[0], a[1] - 1, +a[2], 12); }
  function weekOf(k) { var m = monday(D(k)); return [0, 1, 2, 3, 4].map(function (i) { return key(add(m, i)); }); }
  function dow(k) { return DOW[D(k).getDay()]; }
  function d3(k) { return dow(k).slice(0, 3); }
  function num(k) { return D(k).getDate(); }
  function short(k) { return MON[D(k).getMonth()] + " " + num(k); }
  function brk(t) { return esc(t).replace(/\//g, "/<wbr>"); } // long names may break after a slash
  function lunchReal(k) { var d = D(k); return show.lunch && schoolDay(d) && real(mealFor("lunch", d)); }
  function where(k) { return lunchReal(k) ? planFor(D(k)) || "" : ""; } // "school", "home" or ""
  function says(k) { var w = where(k); return dow(k) + ", " + short(k) + (w ? ", " + (w === "school" ? "School" : "Home") + " lunch" : ""); }

  // A day off in one line: "Winter break", "No meals listed", "Menu not posted yet".
  function offText(d) {
    var L = mealFor("lunch", d), B = mealFor("breakfast", d), off = (L && L.off) || (B && B.off);
    if (off && off !== "Nothing listed") return off;
    if (offNote(d)) return "See the school's note";
    return !L && !B ? NOT_POSTED : "No meals listed";
  }
  function offNote(d) { var L = mealFor("lunch", d), B = mealFor("breakfast", d); return (L && L.pic && L.pic.note && L.pic) || (B && B.pic && B.pic.note && B.pic) || null; }
  // Why a meal has no food to name.
  function whyNot(l) { return !l ? NOT_POSTED : l.off ? l.off : l.unreadable ? "Couldn't read this menu" : "See the school's menu"; }
  // The one meal to name for a day in the week and the month: lunch, or the next one when lunch is turned off.
  function shown(d) { return ["lunch", "breakfast", "break"].filter(function (x) { return show[x] && (x !== "break" || mealFor(x, d)); }); }
  function lead(d) {
    if (!schoolDay(d)) return { off: true, main: offText(d), sides: [] };
    var id = shown(d)[0] || "lunch", l = mealFor(id, d);
    return l && l.items ? { main: l.items[0], sides: l.items.slice(1) } : { main: whyNot(l), sides: [] };
  }

  function lab(m) { return '<h2 class="lab i' + m.c + '">' + icon(m.id) + "<span>" + m.short + "</span></h2>"; }
  // The heart for a food: tap to mark it a favorite (filled), tap again to clear.
  function heart(meal, name) {
    return '<button type="button" class="heart" data-meal="' + meal + '" data-food="' + esc(name) + '" aria-pressed="' + isFav(meal, name) + '" aria-label="Favorite: ' + esc(name) + '">' + svg(HEART) + "</button>";
  }
  // The colored part that slides under the chosen button.
  function thumb(t, css, cls) { return '<i class="th ' + (cls || "") + '" data-t="' + t + '" style="' + css + '"></i>'; }
  // School or Home for one day's lunch.
  function pair(k, t, words) {
    var v = planFor(D(k));
    return '<div class="seg' + (words ? "" : " tiny") + '" role="group" aria-label="Lunch on ' + dow(k) + ", " + short(k) + '">' + (v ? thumb(t, "--n:" + (v === "home" ? 1 : 0), v) : "")
      + ["school", "home"].map(function (x) {
        var n = x === "school" ? "School" : "Home";
        return '<button type="button" class="' + x + '" data-plan="' + k + "|" + x + '" aria-pressed="' + (v === x) + '"' + (words ? "" : ' aria-label="' + n + '"') + ">" + svg(x === "school" ? SCHOOL : HOME) + (words ? n : "") + "</button>";
      }).join("") + "</div>";
  }

  // Not on the day (or its week) the app opens on. Then the date tile has a way back, named after that day: Today, or the
  // next school day in the afternoon and on days off.
  function away(v, k) { var h = key(picked.day); return h >= FIRST && h <= LAST && (v === "week" ? weekOf(k)[0] !== weekOf(h)[0] : k !== h); }
  function homeName() { var h = key(picked.day); return h === TODAY ? "Today" : h === key(add(now.day, 1)) ? "Tomorrow" : short(h); }
  function dateTile() {
    var v = s.view, k = s.day, d = D(k), a = weekOf(k), t1, t2;
    if (v === "month" || (v === "day" && k === LAST && !mealFor("lunch", d) && !mealFor("breakfast", d))) { t1 = MONL[d.getMonth()]; t2 = d.getFullYear(); }
    else if (v === "week") {
      var n = Math.round((D(a[0]) - monday(now.day)) / 6048e5);
      t1 = n === 0 ? "This week" : n === 1 ? "Next week" : n === -1 ? "Last week" : MONL[D(a[0]).getMonth()];
      t2 = short(a[0]) + " to " + (D(a[0]).getMonth() === D(a[4]).getMonth() ? num(a[4]) : short(a[4]));
    } else { t1 = dow(k); t2 = (k === TODAY ? "Today, " : k === key(add(now.day, 1)) ? "Tomorrow, " : "") + short(k); }
    var arr = function (n) { return '<button type="button" class="arr" data-go="' + n + '"' + (step(k, n) === k ? " disabled" : "") + ' aria-label="' + (n < 0 ? "Previous " : "Next ") + v + '">' + svg(n < 0 ? BACK : FWD) + "</button>"; };
    var off = away(v, k), back = homeName();
    return '<div class="t dt' + (arrowsOn ? " show" : "") + (off ? " away" : "") + '" data-k="dt" data-ars><button type="button" class="ti" data-ars aria-expanded="' + arrowsOn + '"><b>' + t1 + "</b><span>" + t2 + '</span></button><span class="ars">' + arr(-1) + arr(1) + '</span><button type="button" class="tod" data-today aria-label="Back to ' + back + '">' + svg(RETURN) + back + "</button></div>";
  }
  function logoTile() { return '<button type="button" class="t lo" data-k="lo" data-still data-home aria-label="Go to today\'s menu"><img class="logo" src="' + SCH.logo + '" width="774" height="448" alt=""></button>'; }
  // The bar at the bottom. It stays put while the tiles above it change; its highlight glides on its own (style.css).
  var VIEWS = ["day", "week", "month", "settings"], VIEW_ICONS = {
    day: '<path d="M7 5h10a3.5 3.5 0 0 1 3.5 3.5V17a3.5 3.5 0 0 1-3.5 3.5H7A3.5 3.5 0 0 1 3.5 17V8.5A3.5 3.5 0 0 1 7 5z"/><path d="M8 3v4"/><path d="M16 3v4"/><path d="M3.5 10h17"/><path d="M11 14.5h2V16h-2z"/>',
    week: '<path d="M7 5h10a3.5 3.5 0 0 1 3.5 3.5V17a3.5 3.5 0 0 1-3.5 3.5H7A3.5 3.5 0 0 1 3.5 17V8.5A3.5 3.5 0 0 1 7 5z"/><path d="M8 3v4"/><path d="M16 3v4"/><path d="M3.5 10h17"/><path d="M7.8 15.3h8.4"/>',
    month: '<path d="M7 5h10a3.5 3.5 0 0 1 3.5 3.5V17a3.5 3.5 0 0 1-3.5 3.5H7A3.5 3.5 0 0 1 3.5 17V8.5A3.5 3.5 0 0 1 7 5z"/><path d="M8 3v4"/><path d="M16 3v4"/><path d="M3.5 10h17"/><path d="M8 13.7h.01"/><path d="M12 13.7h.01"/><path d="M16 13.7h.01"/><path d="M8 17h.01"/><path d="M12 17h.01"/><path d="M16 17h.01"/>',
    settings: '<path d="M10.1 5.3L10.4 2.5L13.6 2.5L13.9 5.3L15.5 5.9L17.5 4.2L19.8 6.5L18.1 8.5L18.7 10.1L21.5 10.4L21.5 13.6L18.7 13.9L18.1 15.5L19.8 17.5L17.5 19.8L15.5 18.1L13.9 18.7L13.6 21.5L10.4 21.5L10.1 18.7L8.5 18.1L6.5 19.8L4.2 17.5L5.9 15.5L5.3 13.9L2.5 13.6L2.5 10.4L5.3 10.1L5.9 8.5L4.2 6.5L6.5 4.2L8.5 5.9z"/><circle cx="12" cy="12" r="2.9"/>'
  };
  function bar() {
    var t = $("tabs");
    if (!t.firstChild) t.innerHTML = '<div class="tb"><i class="th"></i>' + VIEWS.map(function (x) { return '<button type="button" data-view="' + x + '"><span class="tic">' + svg(VIEW_ICONS[x]) + "</span>" + x.charAt(0).toUpperCase() + x.slice(1) + "</button>"; }).join("") + "</div>";
    t.hidden = false;
    t.firstChild.style.setProperty("--n", VIEWS.indexOf(s.view));
    Array.prototype.forEach.call(t.querySelectorAll("button"), function (e) { if (e.getAttribute("data-view") === s.view) e.setAttribute("aria-current", "page"); else e.removeAttribute("aria-current"); });
  }

  // Kids at more than one school: each school's logo and name, side by side. A tap shows that school.
  function kidsTile() {
    if (mine.length < 2) return "";
    return '<div class="ks w2' + (mine.length === 3 ? " three" : "") + '" role="group" aria-label="Your schools" data-k="ks" data-still>' + mine.map(function (id) {
      var x = byId(id);
      return '<button type="button" data-school="' + id + '" aria-pressed="' + (x === SCH) + '" style="background:' + x.colors.main + '"><img src="' + x.logo + '" width="774" height="448" alt=""><span>' + esc(x.name) + "</span></button>";
    }).join("") + "</div>";
  }

  // Sides stack one to a line. Break has three, so its last two share a line and both small tiles stay level.
  function sides(items, two) {
    return (two && items.length > 3 ? [items[1], items.slice(2).join(" · ")] : items.slice(1)).map(function (x) { return '<p class="s">' + brk(x) + "</p>"; }).join("");
  }
  // One meal: its food, a picture of the school's box, or why there's nothing.
  function food(m, d, l, two) {
    if (l && l.items) return '<p class="n">' + brk(l.items[0]) + '</p><div class="sds">' + sides(l.items, two);
    if (l && l.pic) return pic(l.pic, mealName(m.id) + " for " + DOW[d.getDay()] + ", " + MONL[d.getMonth()] + " " + d.getDate() + ", from the school's menu", 0.95) + '<div class="sds">';
    var src = l && l.unreadable && schoolUrl(l.unreadable.source);
    return '<p class="say">' + esc(whyNot(l)) + (src ? '. <a href="' + esc(src) + '" rel="noopener">Open the school&#39;s menu</a>' : "") + '</p><div class="sds">';
  }
  function mealTile(m, k, full, open) {
    var d = D(k), l = mealFor(m.id, d), lunch = m.id === "lunch", ok = real(l);
    return '<section class="t ' + (lunch ? "lu big w2" : "sm " + m.c + (full ? " w2" : "")) + '" data-k="' + m.c + '"' + (open ? ' data-open="' + k + '"' : "") + '><div class="row">' + lab(m) + (l && l.items ? heart(m.id, l.items[0]) : "") + "</div>"
      + food(m, d, l, !lunch) + (m.id === "break" && SCH.breakNote ? '<p class="s">' + esc(SCH.breakNote) + "</p>" : "") + (lunch && ok && salad(d.getDay()) ? '<p class="sal">' + esc(salad(d.getDay())) + "</p>" : "") + "</div>"
      + (lunch && ok ? pair(k, "seg", true) : "") + "</section>";
  }
  function offTile(k, cls) {
    var note = offNote(D(k));
    return '<div class="t of w2 ' + (cls || "") + '" data-k="l">' + (note ? pic(note, "Note from the school's menu", 0.95) : '<p class="off">' + esc(offText(D(k))) + "</p>") + "</div>";
  }
  function meals(k) {
    var d = D(k);
    if (!schoolDay(d)) return offTile(k);
    var on = MEALS.filter(function (m) { return show[m.id] && (m.id !== "break" || mealFor("break", d)); }), few = on.filter(function (m) { return m.id !== "lunch"; }).length === 1;
    return on.map(function (m) { return mealTile(m, k, few); }).join("");
  }

  // One day as a small button: in Week At A Glance (tap opens it) and in the month.
  function cell(x, month) {
    var w = where(x), in_ = x >= FIRST && x <= LAST;
    return '<button type="button" class="gl ' + w + (x === TODAY ? " now" : "") + (schoolDay(D(x)) ? "" : " no") + '" data-day="' + x + '" aria-pressed="' + (x === s.day) + '" aria-label="' + says(x) + '"' + (in_ ? "" : " disabled") + ">"
      + (month ? "" : "<span>" + d3(x) + "</span>") + "<b>" + num(x) + "</b>" + (w ? "<em>" + svg(w === "school" ? SCHOOL : HOME) + "</em>" : month ? "" : '<i class="gap"></i>') + "</button>";
  }
  function glance() {
    var a = weekOf(s.day);
    return '<section class="t gw w2" data-k="gw" data-still="' + a[0] + '"><h2 class="h">Week At A Glance</h2><div class="five">' + a.map(function (x) { return cell(x); }).join("") + "</div></section>";
  }
  function hint() {
    return store("hl-likes-hint") === "1" || Object.keys(likes).length ? "" : '<div class="t hint w2" data-k="ht"><p>Swipe to see another day. Tap the heart on foods your kid loves, and pick School or Home for each lunch.</p><button type="button" class="btn btn-quiet" data-hint>Got it</button></div>';
  }

  function monthTiles() {
    var k = s.day, mk = k.slice(0, 7), first = D(mk + "-01"), last = new Date(first.getFullYear(), first.getMonth() + 1, 0, 12), rows = [], r = 0, c = 0;
    for (var m = monday(first); m <= last; m = add(m, 7)) {
      var w = weekOf(key(m));
      if (w[4].slice(0, 7) < mk) continue; // the 1st is on a weekend
      if (w.indexOf(k) >= 0) { r = rows.length; c = w.indexOf(k); }
      rows.push(w);
    }
    return '<section class="t mt w2" data-k="mt" data-still="' + mk + '" aria-label="' + MONL[first.getMonth()] + '"><div class="mh" aria-hidden="true">' + ["Mon", "Tue", "Wed", "Thu", "Fri"].map(function (x) { return "<span>" + x + "</span>"; }).join("") + '</div><div class="mb">'
      + rows.map(function (w) { return w.map(function (x) { return x.slice(0, 7) === mk ? cell(x, true) : "<span></span>"; }).join(""); }).join("") + thumb("mo", "--c:" + c + ";--r:" + r) + "</div></section>" + peek(k);
  }
  // Under the month: the chosen day's menu, lunch first, then breakfast and break. Tapping it opens the day.
  function peek(k) {
    var d = D(k), y = lead(d);
    if (y.off) return offTile(k, "pv");
    var rest = shown(d).slice(1).filter(function (x) { return mealFor(x, d); });
    return '<section class="t lu pv w2" data-k="l" data-open="' + k + '"><div class="row"><span class="wh">' + (k === TODAY ? "Today, " : "") + d3(k) + " " + short(k) + '</span></div><p class="n">' + brk(y.main) + "</p>"
      + (y.sides.length ? '<p class="s">' + esc(y.sides.join(" · ")) + "</p>" : "") + (lunchReal(k) ? pair(k, "seg", true) : "") + "</section>"
      + MEALS.filter(function (m) { return rest.indexOf(m.id) >= 0; }).map(function (m) { return mealTile(m, k, rest.length === 1, true); }).join("");
  }
  function weekRow(x, j) {
    var y = lead(D(x)), on = x === s.day;
    return '<section class="t wr w2' + (on && !y.off ? " lu" : "") + (y.off ? " no" : "") + '" data-k="r' + j + '" data-open="' + x + '"' + (on ? " data-sel" : "") + '><button type="button" class="dd" data-open="' + x + '" aria-label="Open ' + says(x) + '"><span>' + (x === TODAY ? "Today" : d3(x)) + "</span><b>" + num(x) + '</b></button><div class="ds"><p class="n">' + brk(y.main) + "</p>"
      + (y.sides.length ? '<p class="s">' + esc(y.sides.join(" · ")) + "</p>" : "") + "</div>" + (lunchReal(x) ? pair(x, "s" + j) : "") + "</section>";
  }

  // Puts the tiles on the page, before the ones that are always there (the settings).
  function put(html) {
    document.documentElement.classList.remove("bare");
    var g = $("g"), t = document.createElement("template");
    Array.prototype.slice.call(g.children).forEach(function (e) { if (e.hasAttribute("data-live")) e.remove(); });
    t.innerHTML = html;
    Array.prototype.forEach.call(t.content.children, function (e) { e.setAttribute("data-live", ""); });
    g.insertBefore(t.content, $("yours"));
    level();
  }
  function draw() {
    $("g").className = "g v-" + s.view;
    put(s.view === "settings" ? '<h2 class="hd w2" data-k="hd">Settings</h2>' : !s.day ? noMenu() : dateTile() + logoTile() + kidsTile() + (s.view === "week" ? weekOf(s.day).map(weekRow).join("") : s.view === "month" ? monthTiles() : meals(s.day) + hint() + glance()));
    bar();
  }
  // Breakfast and break start their sides on the same line, whichever name is longer.
  function level() {
    var n = Array.prototype.slice.call(document.querySelectorAll(".g > .sm:not(.w2) .n"));
    n.forEach(function (e) { e.style.minHeight = ""; });
    if (n.length < 2) return;
    var h = Math.max(n[0].offsetHeight, n[1].offsetHeight);
    n.forEach(function (e) { e.style.minHeight = h + "px"; });
  }
  // The phone was turned, or the window made wider or narrower: whatever is moving lands at once.
  // The opening only minds that once it's moving, and never a change in height: Chrome takes its address bar away just
  // after the Android app opens, and the logo used to jump straight into its corner because of it.
  var across = window.innerWidth;
  window.addEventListener("resize", function () {
    var turned = window.innerWidth !== across;
    across = window.innerWidth;
    if (!closeOpening || (closeOpening.moving && turned)) finish();
    level();
  });

  function renderToggles() {
    $("toggles").innerHTML = MEALS.map(function (m) { return '<button type="button" class="chip" data-chip="' + m.id + '" aria-pressed="' + show[m.id] + '">' + icon(m.id) + m.short + "</button>"; }).join("");
  }

  // ---------- moving from one picture to the next ----------
  var live = null, closeOpening = null, keepFocus = null;

  // A button's own name, so the keyboard stays on it when the tiles are redrawn.
  function nameOf(e) {
    return ["data-meal", "data-food", "data-plan", "data-go", "data-day", "data-open", "data-home", "data-chip", "data-ars", "data-school"].filter(function (a) { return e.hasAttribute(a); })
      .map(function (a) { return "[" + a + '="' + (window.CSS && CSS.escape ? CSS.escape(e.getAttribute(a)) : e.getAttribute(a)) + '"]'; }).join("");
  }
  function refocus() { if (!keepFocus) return; var e = document.querySelector("#g button" + keepFocus); keepFocus = null; if (e) e.focus({ preventScroll: true }); }

  function finish() {
    if (closeOpening) closeOpening();
    if (!live) return;
    var l = live;
    live = null;
    if (l.sp) l.sp.stop();
    l.move.set(l.goal); l.move.end();
    if (l.goal === 0) { s.view = l.was.view; s.day = l.was.day; draw(); }
    refocus();
  }
  // Change something, then move from the old picture to the new one.
  function begin(how, dir, change, top) {
    finish();
    var app = $("app"), was = { view: s.view, day: s.day }, y0 = window.scrollY, before = HM.calm.matches ? null : HM.snap(app), a = document.activeElement;
    keepFocus = a && a.closest && a.closest("#g") && a.matches(":focus-visible") ? nameOf(a) : null;
    change(); draw();
    if (top) window.scrollTo(0, 0);
    if (!before) { refocus(); return null; }
    var dy = window.scrollY - y0; // the page may have moved under the tiles
    before.tiles.forEach(function (t) { t.y += dy; });
    return live = { was: was, p: 0, goal: 1, move: new HM.Move(app, before, HM.snap(app), how, dir), set: function (p) { this.p = p; this.move.set(p); } };
  }
  function release(l, ok, v, k, c) {
    if (!l || live !== l) return;
    l.goal = ok ? 1 : 0;
    l.sp = HM.spring({ from: l.p, to: l.goal, v: v || 0, k: k, c: c, on: function (p) { l.set(p); }, done: function () { if (live === l) finish(); } });
  }

  function bare(d) { return weekend(d) || (!mealFor("lunch", d) && !mealFor("breakfast", d)); }
  // The next or previous day, week or month, skipping weekends and stopping where the menus run out.
  function step(k, dir, unit) {
    unit = unit || s.view;
    var x;
    if (unit === "month") {
      var d = D(k), t = new Date(d.getFullYear(), d.getMonth() + dir, 1, 12), mk = key(t).slice(0, 7), pk = key(picked.day);
      if (mk < FIRST.slice(0, 7) || mk > LAST.slice(0, 7)) return k;
      if (mk === pk.slice(0, 7)) return pk;
      while (weekend(t)) t = add(t, 1);
      x = key(t);
      for (var e = t; key(e).slice(0, 7) === mk; e = add(e, 1)) if (schoolDay(e)) { x = key(e); break; }
      return x < FIRST ? FIRST : x > LAST ? LAST : x;
    }
    x = add(D(k), dir * (unit === "week" ? 7 : 1));
    while (weekend(x)) x = add(x, dir);
    // Days without a menu yet count as one stop, so nobody has to swipe through a row of them.
    if (unit === "day" && bare(D(k))) while (bare(x) && key(x) > FIRST && key(x) < LAST) x = add(x, dir);
    x = key(x);
    if (x < FIRST) x = unit === "week" && weekOf(FIRST)[0] < weekOf(k)[0] ? FIRST : k;
    if (x > LAST) x = unit === "week" && weekOf(LAST)[0] > weekOf(k)[0] ? LAST : k;
    return x;
  }
  function startDay(x, top) {
    var near = s.view === "month" ? x.slice(0, 7) === s.day.slice(0, 7) : s.view === "week" && weekOf(x)[0] === weekOf(s.day)[0];
    return begin(near ? "acc" : "slide", x > s.day ? 1 : -1, function () { s.day = x; }, top);
  }
  function tell() { if (s.view === "settings" || !s.day) { $("say").textContent = s.day ? "Settings" : ""; return; } var y = lead(D(s.day)); $("say").textContent = says(s.day) + ". " + y.main; }
  function go(x, top) { if (x === s.day || x < FIRST || x > LAST) return; release(startDay(x, top), true, 0, 150, 24); tell(); }
  function setView(v, day) { if (!SCH) return; if (s.view === v && !day) return goHome(); release(begin("view", 1, function () { s.view = v; if (day) s.day = day; }, true), true, 0, 125, 21); tell(); }
  // The logo, or tapping the chosen one of Day, Week, Month again: back to today, at the top of the page.
  function goHome() { if (s.view === "settings" || !s.day || s.day === key(picked.day)) return window.scrollTo({ top: 0, behavior: HM.calm.matches ? "auto" : "smooth" }); go(key(picked.day), true); }

  // The date tile's arrows: a tap shows them, and they leave on their own once nobody has used them for a while.
  var tip = 0;
  function arrows(on) {
    clearTimeout(tip);
    var was = arrowsOn;
    arrowsOn = on;
    Array.prototype.forEach.call(document.querySelectorAll(".dt[data-ars]"), function (e) { e.classList.toggle("show", on); e.querySelector(".ti").setAttribute("aria-expanded", on); });
    if (!on) return;
    tip = setTimeout(function () { arrows(false); }, 4000);
    if (was || HM.calm.matches) return;
    Array.prototype.forEach.call(document.querySelectorAll(".dt .arr"), function (e, i) {
      if (e.firstChild.animate) e.firstChild.animate([{ translate: "0" }, { translate: (i % 2 ? 5 : -5) + "px" }, { translate: "0" }], { duration: 420, delay: 160, iterations: 2, easing: "ease-in-out" });
    });
  }

  // Fingers: swipe for the next or previous day (week, month). On Week At A Glance a swipe is a whole week.
  // By place, not by target: while tiles are moving the real ones are hidden, and a quick second swipe must still count.
  var touch = null, swiped = 0;
  function onGlance(y) { var g = document.querySelector(".gw"), r = g && g.getBoundingClientRect(); return !!r && r.height > 0 && y >= r.top && y <= r.bottom; }
  $("app").addEventListener("pointerdown", function (e) {
    if (!M || !s.day || s.view === "settings" || e.button || touch || e.isPrimary === false || (e.target.closest && e.target.closest(".install-steps, .cal-help"))) return;
    touch = { x: e.clientX, y: e.clientY, lx: e.clientX, t: e.timeStamp, v: 0, w: $("app").clientWidth, id: e.pointerId, unit: s.view === "day" && onGlance(e.clientY) ? "week" : s.view };
  });
  document.addEventListener("pointermove", function (e) {
    var t = touch;
    if (!t || e.pointerId !== t.id) return;
    var dx = e.clientX - t.x, dy = e.clientY - t.y;
    if (!t.on) {
      if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) { touch = null; return; }
      if (Math.abs(dx) < 9 || Math.abs(dx) < Math.abs(dy) * 1.3) return;
      t.on = true; t.dir = dx < 0 ? 1 : -1;
      finish();
      var x = step(s.day, t.dir, t.unit);
      if (x !== s.day) t.move = startDay(x);
      try { $("app").setPointerCapture(t.id); } catch (x2) { /* the finger already left */ }
    }
    if (!t.move || live !== t.move) return;
    var dt = Math.max(1, e.timeStamp - t.t);
    t.v = 0.6 * t.v + 0.4 * (-t.dir * (e.clientX - t.lx) / dt); t.lx = e.clientX; t.t = e.timeStamp;
    t.move.set(Math.max(0, Math.min(1, -t.dir * dx / (t.w * 0.85))));
  });
  function letGo(e) {
    var t = touch;
    if (!t || e.pointerId !== t.id) return;
    touch = null;
    if (!t.on) return;
    swiped = e.timeStamp;
    if (arrowsOn) arrows(true);
    if (HM.calm.matches) return tell();
    if (!t.move || live !== t.move) return;
    var v = t.v * 1000 / (t.w * 0.85), ok = e.type !== "pointercancel" && t.move.p + v * 0.16 > 0.4;
    release(t.move, ok, Math.max(-6, Math.min(6, v)), 170, 24);
    if (ok) tell();
  }
  document.addEventListener("pointerup", letGo);
  document.addEventListener("pointercancel", letGo);

  // Taps, in one place (the tiles are redrawn often).
  function bounce(sel) { Array.prototype.forEach.call(document.querySelectorAll(".g > * " + sel), HM.pop); }
  $("app").addEventListener("click", function (e) {
    if (swiped && e.timeStamp - swiped < 80) { e.preventDefault(); return; }
    if (e.target.closest("a")) return;
    var find = function (x) { return x && x.closest("button,[data-open],[data-ars]"); }, b = find(e.target);
    if (!b && live) { finish(); b = find(document.elementFromPoint(e.clientX, e.clientY)); }
    if (!b || !$("app").contains(b)) return;
    var a = function (n) { return b.getAttribute("data-" + n); };
    if (b.hasAttribute("data-retry")) return location.reload();
    if (b.hasAttribute("data-hint")) return release(begin("acc", 1, function () { store("hl-likes-hint", "1"); }), true, 0, 170, 24);
    if (a("chip")) return toggleMeal(a("chip"));
    if (a("school")) return a("school") === SCH.id ? undefined : swap(a("school"));
    if (b.hasAttribute("data-choose")) return openPicker();
    if (b.classList.contains("heart")) {
      var name = nameOf(b), meal = a("meal"), f = a("food");
      begin("tick", 1, function () { toggleFav(meal, f); });
      finish();
      if (isFav(meal, f)) bounce(".heart" + name);
      return;
    }
    if (a("plan")) {
      var p = a("plan").split("|");
      release(begin("tick", 1, function () { setPlan(p[0], p[1]); }), true, 0, 260, 26);
      return bounce('.gl[data-day="' + p[0] + '"] .ic');
    }
    if (b.hasAttribute("data-today")) return goHome();
    if (b.hasAttribute("data-home")) return s.view === "day" ? goHome() : setView("day", key(picked.day));
    if (a("day")) return go(a("day"));
    if (a("open")) return setView("day", a("open"));
    if (a("go")) { arrows(true); return go(step(s.day, +a("go"))); }
    if (b.hasAttribute("data-ars")) return arrows(!arrowsOn);
  });
  $("tabs").addEventListener("click", function (e) { var b = e.target.closest("[data-view]"); if (b) setView(b.getAttribute("data-view")); });
  document.addEventListener("keydown", function (e) {
    if (!s.day || s.view === "settings" || e.altKey || e.ctrlKey || e.metaKey || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
    go(step(s.day, e.key === "ArrowLeft" ? -1 : 1));
  });

  function toggleMeal(id) {
    release(begin("acc", 1, function () {
      show[id] = !show[id];
      if (!MEALS.some(function (m) { return show[m.id]; })) show[id] = true; // keep at least one
      store(own("hl-meals"), JSON.stringify(show));
      renderToggles();
    }), true, 0, 170, 24);
  }

  // How far back and ahead the menus go, always including the day shown first. Ahead, one step more: the start of the next
  // month, which says its menu isn't posted yet.
  function bounds() {
    var all = Object.keys(M.typed);
    [M.lunch, M.breakfast].forEach(function (m) { all = all.concat(Object.keys(m.days), m.noLunch); });
    if (M.brk && M.brk.days) all = all.concat(Object.keys(M.brk.days));
    all = all.filter(function (k) { return /^\d{4}-\d\d-\d\d$/.test(k) && !weekend(D(k)); }).sort();
    if (all.length) { var e = D(all[all.length - 1]), n = new Date(e.getFullYear(), e.getMonth() + 1, 1, 12); while (weekend(n)) n = add(n, 1); all.push(key(n)); }
    all = all.concat(key(picked.day)).sort();
    FIRST = all[0]; LAST = all[all.length - 1];
  }
  // stay: another school, but the same day and the same one of Day, Week, Month.
  function render(stay) {
    var view = s.view, day = s.day;
    finish();
    now = schoolNow();
    prunePlan(now.day);
    picked = pick(now);
    while (weekend(picked.day)) picked.day = add(picked.day, 1);
    TODAY = key(now.day);
    bounds();
    s.view = stay ? view : "day"; s.day = stay && day >= FIRST && day <= LAST ? day : key(picked.day);
    renderToggles(); draw();
  }

  // ---------- one school's menu ----------
  var menus = {}, texts = {}, turn = 0;
  // In the Android app there is no sw.js: the page keeps the copies itself. With a copy it doesn't wait forever on a bad connection.
  function reach(path) {
    var fresh = fetch(path, { cache: "no-cache" });
    if (!OWN || !window.caches) return fresh;
    var box = caches.open("hellgate-data");
    var copy = function () { return box.then(function (c) { return c.match(path); }).then(function (hit) { return hit ? new Response(hit.body, { headers: { "X-Saved-Copy": "1" } }) : null; }); };
    return new Promise(function (ok, no) {
      var slow = setTimeout(function () { copy().then(function (r) { if (r) ok(r); }).catch(function () {}); }, 8000);
      fresh.then(function (r) {
        if (r.status >= 500) throw new Error(r.status);
        if (r.ok) { var keep = r.clone(); box.then(function (c) { return c.put(path, keep); }).catch(function () {}); }
        clearTimeout(slow); ok(r);
      }).catch(function (e) { clearTimeout(slow); copy().then(function (r) { if (r) ok(r); else no(e); }, function () { no(e); }); });
    });
  }
  // One of the site's files. saved: there was no answer, so it's the copy kept on this phone (sw.js, or reach).
  function ask(path) {
    return reach(path).then(function (r) {
      if (!r.ok) throw new Error(r.status);
      return r.text().then(function (text) { return { text: text, saved: r.headers.has("X-Saved-Copy") }; });
    });
  }
  function getMenu(path) {
    if (menus[path]) return menus[path];
    menus[path] = ask(path).then(function (a) { var m = safeParse(a.text); texts[path] = a.text; return m; });
    menus[path].catch(function () { delete menus[path]; }); // so the next tap tries again
    return menus[path];
  }
  // Makes a school the one on screen, once its menu is here. false if another school was tapped in the meantime.
  function use(x) {
    var t = ++turn;
    return getMenu(x.menu).then(function (data) {
      if (t !== turn) return false;
      if (M && s.day) finish();
      // ?pictures previews how months without typed-in days look (all from the school's pictures).
      var empty = { months: {}, days: {}, noLunch: [] };
      become(x);
      M = {
        typed: preview("pictures") !== null ? {} : data.typed || {},
        lunch: { months: data.months || {}, days: data.days || {}, noLunch: data.noLunch || [] },
        breakfast: data.breakfast || empty,
        brk: data["break"] || null,
        page: data.page,
      };
      return true;
    });
  }
  // Everything that goes with a school except its menu: colors, meals, what this family saved, the calendar link.
  function become(x) {
    SCH = x;
    MEALS = ALL_MEALS.filter(function (m) { return x.meals.indexOf(m.id) >= 0; });
    loadShow(); loadLikes(); loadPlan();
    SchoolLook.apply(x);
    keep();
    $("title").textContent = APP + ": " + x.name + " breakfast and lunch";
    mySchools(); calendarLinks();
  }
  // The picks are only written when the family picks, so a school that is switched off for a day comes back by itself.
  function keepMine() { store("hl-schools", JSON.stringify(mine)); keepNames(); }
  // Their names too, to be able to say which one is gone.
  function keepNames() {
    var names = saved("hl-names", {});
    mine.forEach(function (id) { names[id] = byId(id).name; });
    store("hl-names", JSON.stringify(names));
  }
  function saved(k, none) { try { var v = JSON.parse(store(k)); return v && Array.isArray(v) === Array.isArray(none) && typeof v === "object" ? v : none; } catch (e) { return none; } }
  // The schools this family picked that aren't in the app any more, in a sentence. Said once while there are others to
  // show; always when it was the only one. Only from a list the server really sent: no connection is not "gone".
  function goneNote(always) {
    var gone = saved("hl-schools", []).filter(function (id) { return SCHOOL_ID.test(id) && !byId(id); }), told = saved("hl-gone", []), names = saved("hl-names", {});
    store("hl-gone", JSON.stringify(gone));
    if (!gone.length || (!always && gone.every(function (id) { return told.indexOf(id) >= 0; }))) return "";
    var who = gone.map(function (id) { return words(names[id], 60) && names[id] || "Your school"; });
    return (who.length > 1 ? who.slice(0, -1).join(", ") + " and " + who[who.length - 1] + " aren't" : who[0] + " isn't") + " in the app right now. " + (LIST.length ? "You can pick another school, or check back later." : "Please check back later.");
  }
  function keep() {
    store("hl-school", SCH.id);
    store("hl-look", JSON.stringify({ id: SCH.id, logo: SCH.logo, colors: SCH.colors }));
  }
  // No connection and no saved copy.
  function trouble(x) { finish(); become(x); M = null; s.day = ""; s.view = "day"; draw(); }
  function noMenu() {
    var x = SCH;
    return '<div class="t dt" data-k="dt"><div class="ti"><b>' + APP + "</b><span>" + esc(x.name) + "</span></div></div>" + logoTile() + kidsTile()
      + '<div class="t of w2" data-k="l"><p class="off">Couldn\'t load the menu</p><p class="s">Check your connection and try again.</p><button class="btn" type="button" data-retry>Try again</button></div>';
  }

  // ---------- choosing schools ----------
  var want = [], order = "name";
  // The first card in Settings: this family's schools, and the way to choose others.
  function mySchools() {
    $("mine").innerHTML = mine.map(function (id) {
      var x = byId(id), on = x === SCH;
      return '<button type="button" data-school="' + id + '"' + (on ? ' aria-current="true"' : "") + '><i style="background:' + x.colors.main + '"><img src="' + x.logo + '" width="774" height="448" alt=""></i><span>' + esc(x.name) + "</span>" + (on ? svg(CHECK) : "") + "</button>";
    }).join("") + '<button type="button" class="pickmore" data-choose>Choose schools</button>';
  }
  // Another of this family's schools: the same day and view, in that school's colors.
  function swap(id) {
    var x = byId(id), from = document.activeElement, bar = !!(from && from.closest && from.closest(".ks") && from.matches(":focus-visible"));
    Array.prototype.forEach.call(document.querySelectorAll(".ks [data-school]"), function (e) { e.setAttribute("aria-pressed", String(e.getAttribute("data-school") === id)); });
    use(x).then(function (ok) {
      if (!ok) return;
      render(true);
      var g = $("g"), b = bar && document.querySelector('.ks [data-school="' + id + '"]');
      if (b) b.focus({ preventScroll: true });
      if (g.animate && !HM.calm.matches) g.animate([{ opacity: 0.2 }, { opacity: 1 }], { duration: 260, easing: "ease-out" });
      $("say").textContent = x.name;
    }).catch(function (e) { if (window.console) console.error(e); trouble(x); });
  }
  function plainWords(t) { return String(t).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(); }
  // Just the town, without the state behind it.
  function townOf(x) { return x.town.split(",")[0].trim(); }
  function az(a, b) { return a.localeCompare(b, "en", { sensitivity: "base", numeric: true }); }
  // The schools found, in parts with a heading: the ones this family already has first (so they're easy to take out), then
  // the others by name, or town by town. A school without a town comes last.
  function parts(hit) {
    var all = hit.slice().sort(function (a, b) { return az(a.name, b.name); }), ours = function (x) { return mine.indexOf(x.id) >= 0; };
    var yours = all.filter(ours), rest = all.filter(function (x) { return !ours(x); }), out = yours.length ? [["Your schools", yours]] : [];
    if (order !== "town") return rest.length ? out.concat([[yours.length ? "More schools" : "", rest]]) : out;
    rest.sort(function (a, b) { var s = townOf(a), t = townOf(b); return !s - !t || az(s, t); }); // the same town: still by name
    rest.forEach(function (x) {
      var t = townOf(x) || "No town listed", last = out[out.length - 1];
      if (last && last[1] !== yours && !az(last[0], t)) last[1].push(x); else out.push([t, [x]]);
    });
    return out;
  }
  function drawPicker() {
    var towns = LIST.map(townOf).filter(function (t, i, all) { return t && all.findIndex(function (u) { return !az(t, u); }) === i; });
    $("sort").hidden = towns.length < 2;
    if ($("sort").hidden) order = "name";
    Array.prototype.forEach.call($("sort").querySelectorAll("button"), function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-sort") === order)); });
    $("q-clear").hidden = !$("q").value;
    $("pick").classList.toggle("finding", !!$("q").value); // room for the schools above the keyboard
    var q = plainWords($("q").value).split(" ").filter(Boolean);
    var hit = LIST.filter(function (x) { var t = " " + plainWords([x.name, x.full, x.town].join(" ")); return q.every(function (w) { return t.indexOf(" " + w) >= 0; }); });
    $("list").innerHTML = parts(hit).map(function (p) {
      return (p[0] ? "<h3>" + esc(p[0]) + "</h3>" : "") + p[1].map(function (x) {
        return '<button type="button" class="sch" data-pick="' + x.id + '" style="--c:' + x.colors.main + '"><i class="ck">' + svg(CHECK) + "</i><span><b>" + esc(x.name) + "</b>" + (x.town ? "<span>" + esc(x.town) + "</span>" : "") + '</span><img src="' + x.logo + '" width="774" height="448" loading="lazy" alt=""></button>';
      }).join("");
    }).join("") || (!LIST.length && !$("pick-note").hidden ? "" : '<div class="none"><b>' + (LIST.length ? "No school found" : "No schools yet") + "</b><p>" + (LIST.length ? "Check the spelling, or search by town." : "Please check back soon.") + "</p></div>");
    $("pick-sub").textContent = LIST.length > 1 ? "Pick up to " + MOST + " schools." : "";
    $("find").hidden = LIST.length < 2;
    $("pick-close").hidden = !SCH;
    ready();
  }
  function ready() {
    var b = $("pick-show"), n = want.length, full = n >= MOST;
    b.disabled = !n; b.hidden = !LIST.length;
    b.textContent = n > 1 ? "Show " + n + " schools" : n ? "Show menu" : "Pick a school";
    Array.prototype.forEach.call(document.querySelectorAll(".sch"), function (e) { var on = want.indexOf(e.getAttribute("data-pick")) >= 0; e.setAttribute("aria-pressed", String(on)); e.disabled = full && !on; });
    $("most").hidden = !full || LIST.length <= MOST;
  }
  // note: something to say above the list.
  function openPicker(note) {
    finish();
    want = mine.slice();
    $("pick-note").textContent = note || ""; $("pick-note").hidden = !note;
    $("q").value = ""; order = "name";
    drawPicker();
    $("pick").hidden = false; $("pick").scrollTop = 0;
    $("app").inert = $("tabs").inert = true;
    document.documentElement.classList.add("picking");
    if (SCH && !(history.state && history.state.pick)) { history.pushState({ pick: 1 }, ""); $("pick-close").focus({ preventScroll: true }); } // the phone's back button closes it
  }
  function closePicker() {
    if ($("pick").hidden) return;
    $("pick").hidden = true;
    $("app").inert = $("tabs").inert = false;
    document.documentElement.classList.remove("picking");
    if (history.state && history.state.pick) history.back();
  }
  window.addEventListener("popstate", closePicker);
  // The schools with a check are the ones in this family's app.
  function choose() {
    var before = mine.join(), here = SCH && want.indexOf(SCH.id) >= 0;
    mine = want.slice();
    keepMine();
    if (!here) { grow(byId(mine[0])); return; }
    closePicker();
    if (mine.join() === before) return;
    mySchools(); draw(); window.scrollTo(0, 0); others(); remindSchools();
  }
  // The school's own tile grows until its color fills the screen; then the app's usual opening takes over.
  function grow(x) {
    if (closeOpening) closeOpening();
    var tile = document.querySelector('.sch[data-pick="' + x.id + '"]');
    var after = function () { installCard(); reminderCard(); others(); remindSchools(); };
    var failed = function (e) { if (window.console) console.error(e); closePicker(); trouble(x); };
    getMenu(x.menu).catch(function () {}); // on its way while the tile grows
    if (HM.calm.matches || !tile || !tile.animate) { use(x).then(function (ok) { if (!ok) return; render(); closePicker(); window.scrollTo(0, 0); after(); }).catch(failed); return; }
    var small = tile.querySelector("img"), box = tile.getBoundingClientRect(), a = small.getBoundingClientRect(), cover = document.createElement("div");
    var how = { duration: 420, easing: "cubic-bezier(.3,.7,.2,1)", fill: "both" };
    cover.id = "intro"; cover.className = "intro"; cover.style.setProperty("--cover", x.colors.main);
    cover.innerHTML = '<i></i><img src="' + x.logo + '" width="774" height="448" alt=""><p>Loading the menu…</p>';
    document.body.appendChild(cover);
    var ground = cover.querySelector("i"), big = cover.querySelector("img"), b = big.getBoundingClientRect(), f = ground.getBoundingClientRect();
    small.style.visibility = "hidden";
    var g = ground.animate([{ clipPath: "inset(" + box.top + "px " + (f.width - box.right) + "px " + (f.height - box.bottom) + "px " + box.left + "px round 26px)" }, { clipPath: "inset(0px 0px 0px 0px round 0px)" }], how);
    big.style.transformOrigin = "0 0";
    var m = big.animate([{ transform: "translate(" + (a.left - b.left) + "px," + (a.top - b.top) + "px) scale(" + a.width / b.width + ")" }, { transform: "none" }], how);
    setTimeout(function () { SchoolLook.bars(x.colors.main); }, 240);
    Promise.all([g.finished, m.finished]).then(function () { return use(x); }).then(function (ok) {
      if (!ok) return;
      render(); closePicker(); window.scrollTo(0, 0);
      after();
      small.style.visibility = ""; g.cancel(); m.cancel();
      closeOpening = HM.opening(cover, $("app"), Promise.resolve(), new Promise(function (r) { setTimeout(r, 380); }), function () { SchoolLook.bars(); }, function () { closeOpening = null; });
    }).catch(function (e) { cover.remove(); SchoolLook.bars(); failed(e); });
  }
  // The family's other schools: their menus too, so a tap shows them at once and they're there without a connection.
  function others() { mine.forEach(function (id) { var x = byId(id); if (x && x !== SCH) getMenu(x.menu).catch(function () {}); }); }
  $("q").addEventListener("input", drawPicker);
  $("q").addEventListener("keydown", function (e) { if (e.key === "Enter") e.target.blur(); }); // puts the keyboard away
  $("q-clear").onclick = function () { $("q").value = ""; drawPicker(); $("q").focus(); };
  $("sort").addEventListener("click", function (e) {
    var to = e.target.getAttribute("data-sort");
    if (to && to !== order) { order = to; drawPicker(); }
  });
  $("pick-show").onclick = choose;
  $("pick-close").onclick = function () { closePicker(); var b = document.querySelector("[data-choose]"); if (b) b.focus({ preventScroll: true }); };
  $("list").addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-pick]"), id = b && b.getAttribute("data-pick"), n = want.indexOf(id);
    if (!id) return;
    if (n >= 0) want.splice(n, 1); else if (want.length < MOST) want.push(id);
    ready();
  });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && SCH) closePicker(); });

  // ---------- looking for new menus ----------
  // Every time the app comes back to the front, and when the page is pulled down. (Opening it always asks.)
  function newList(text) { var list = cleanList(safeParse(text)); store("hl-list", text); return list; }
  // Not while the logo is on its way or a finger is moving the tiles.
  function settled() {
    return new Promise(function (r) { (function wait(n) { if (n && (closeOpening || (touch && touch.on))) setTimeout(function () { wait(n - 1); }, 100); else r(); })(60); });
  }
  var checking = null, checked = 0;
  // The answer: true if the server really answered, false if this is still what the phone had saved.
  function check() {
    if (checking) return checking;
    var real = true, late = function () { real = false; return null; };
    var fresh = function (path) { return ask(path).then(function (a) { return a.saved ? late() : a.text; }).catch(late); };
    var asks = Promise.all([fresh("data/schools.json")].concat(mine.map(function (id) { return byId(id); }).filter(Boolean).map(function (x) {
      return fresh(x.menu).then(function (text) {
        if (text === null || text === texts[x.menu]) return false;
        try { menus[x.menu] = Promise.resolve(safeParse(text)); texts[x.menu] = text; return x === SCH; } catch (e) { return late(); }
      });
    })));
    return checking = Promise.race([asks, new Promise(function (r) { setTimeout(function () { r(null); }, 12000); })]).then(function (r) {
      checked = Date.now();
      if (!r) return false;
      return settled().then(function () { return take(r[0], r.slice(1).some(Boolean)); }).then(function () { return real; });
    }).catch(function (e) { if (window.console) console.error(e); return false; }).then(function (ok) { checking = null; return ok; });
  }
  // Puts a new list and new menus on screen, on the same day and view. Nothing moves if nothing changed.
  function take(text, news) {
    var list = LIST, note = "", was = SCH;
    if (text !== null) try { list = newList(text); } catch (e) { list = LIST; }
    if (JSON.stringify(list) !== JSON.stringify(LIST)) {
      LIST = list; news = true;
      Object.keys(menus).forEach(function (path) { if (!LIST.some(function (x) { return x.menu === path; })) { delete menus[path]; delete texts[path]; } }); // off: its menu is asked for again when it's back
      mine = savedSchools();
      note = goneNote(!mine.length);
      if (!mine.length) { SCH = null; M = null; s.day = ""; return start(note); }
      keepNames();
    }
    var open = !$("pick").hidden, x = was && byId(was.id) && mine.indexOf(was.id) >= 0 ? byId(was.id) : byId(mine[0]);
    if (!x) return; // still picking
    if (!news && M) return;
    return use(x).then(function (ok) {
      if (!ok) return;
      render(!!was && x.id === was.id && !!s.day);
      others();
      if (!was) { closePicker(); open = false; } // the school that was gone is back
      if (note || (open && !want.length)) openPicker(note); else if (open) drawPicker();
    }, function () { if (!M) trouble(x); });
  }

  // Pulling down from the top, in the Android app and from a home-screen icon (a browser's own tab reloads by itself).
  (function () {
    if (!ANDROID && !navigator.standalone) return;
    var chip = $("pull"), arrow = chip.querySelector("svg"), words = chip.querySelector("span"), FAR = 72, p = null, busy = false, timer = 0;
    document.documentElement.classList.add("pulls");
    var at = function (d, glide) { chip.classList.toggle("glide", !!glide); chip.style.transform = "translate(-50%," + (d - 64) + "px)"; };
    var away = function () { at(0, true); clearTimeout(timer); timer = setTimeout(function () { chip.hidden = true; busy = false; }, 240); };
    document.addEventListener("touchstart", function (e) {
      p = !busy && e.touches.length === 1 && window.scrollY <= 0 && $("pick").hidden && SCH && !closeOpening ? { x: e.touches[0].clientX, y: e.touches[0].clientY, d: 0 } : null;
    }, { passive: true });
    document.addEventListener("touchmove", function (e) {
      if (!p) return;
      var dx = e.touches[0].clientX - p.x, dy = e.touches[0].clientY - p.y;
      if (!p.on) {
        if (e.touches.length > 1 || (touch && touch.on) || dy <= 0 || Math.abs(dx) >= dy || !e.cancelable) { if (dx || dy) p = null; return; }
        p.on = true; touch = null;
        clearTimeout(timer); words.textContent = ""; chip.classList.remove("go"); chip.hidden = false;
      }
      if (e.cancelable) e.preventDefault();
      p.d = Math.min(100, Math.max(0, dy * 0.5));
      at(p.d);
      arrow.style.transform = "rotate(" + p.d * 3 + "deg)";
      chip.classList.toggle("far", p.d >= FAR);
    }, { passive: false });
    var up = function (e) {
      var q = p;
      p = null;
      if (!q || !q.on) return;
      swiped = e.timeStamp;
      busy = true;
      if (q.d < FAR || e.type === "touchcancel") return away();
      at(80, true); arrow.style.transform = ""; chip.classList.add("go");
      Promise.all([check(), new Promise(function (r) { setTimeout(r, 500); })]).then(function (r) {
        words.textContent = $("say").textContent = r[0] ? "Menus are up to date" : "Couldn't check. These are your saved menus.";
        chip.classList.remove("go");
        timer = setTimeout(away, r[0] ? 1300 : 2800);
      });
    };
    document.addEventListener("touchend", up);
    document.addEventListener("touchcancel", up);
  })();

  // The opening, once the menu and the fonts are in: the big logo shrinks into its tile.
  function fontsReady() {
    var f = document.fonts;
    if (!f || !f.load) return Promise.resolve();
    return Promise.race([Promise.all([500, 700, 900].map(function (w) { return f.load(w + " 20px Roboto"); })), new Promise(function (r) { setTimeout(r, 1500); })]).then(level, level);
  }
  // When the big logo's picture is in (or isn't coming).
  var logoIn = (function () {
    var i = document.querySelector("#intro img");
    return Promise.race([i && i.decode ? i.decode() : Promise.resolve(), new Promise(function (r) { setTimeout(r, 2500); })]).catch(function () {});
  })();
  setTimeout(function () { document.documentElement.classList.remove("bare"); }, 15000); // a menu that takes forever: the rest of the page anyway
  // When it was first really on the screen: the browser says it has drawn something.
  var logoSeen = (function () {
    var frame = window.requestAnimationFrame;
    return logoIn.then(function () {
      return new Promise(function (r) { frame(function () { frame(function () { r(performance.now()); }); }); });
    }).then(function (t) {
      return new Promise(function (r) {
        var look = function () { var p = performance.getEntriesByName("first-contentful-paint")[0]; if (p) r(Math.max(t, p.startTime)); return p; };
        if (look()) return;
        setTimeout(function () { r(performance.now()); }, 700); // a browser that doesn't say
        try { new PerformanceObserver(look).observe({ type: "paint", buffered: true }); } catch (e) { /* the timer will do */ }
      });
    });
  })();
  logoSeen.then(function () { tellPhone({ do: "drawn" }); }); // our Android app takes its own green screen away now
  function play() {
    var cover = $("intro");
    if (!cover) return;
    // The phone's bars match the page again, as soon as the green leaves the edges.
    var bars = function () { SchoolLook.bars(); };
    var nav = performance.getEntriesByType ? performance.getEntriesByType("navigation")[0] : null;
    if (HM.calm.matches || (nav && nav.type === "back_forward")) { cover.remove(); document.documentElement.classList.remove("op"); return bars(); }
    window.scrollTo(0, 0);
    // In the app, the phone's own green screen is still fading out on top of this one (0.3 seconds from the first
    // picture). Nothing moves until that's over, or there would be two logos for a moment. Asked only once the logo is
    // on the screen: the Android app loads the page before showing it, and until then it doesn't count as an app.
    var inApp = function () { return navigator.standalone || matchMedia("(display-mode: standalone)").matches || document.referrer.indexOf("android-app://") === 0; };
    var start = logoSeen.then(function (t) { return new Promise(function (r) { setTimeout(r, Math.max(150, 750 - performance.now(), t + (PHONE ? 150 : inApp() ? 600 : 250) - performance.now())); }); });
    closeOpening = HM.opening(cover, $("app"), logoSeen, start, bars, function () { closeOpening = null; if (installEvent) installOffer(); });
  }
  if ("scrollRestoration" in history) history.scrollRestoration = "manual";
  if (LOCAL) window.HL_TEST = { s: s, go: go, view: setView, draw: draw, finish: finish, get plan() { return plan; }, get likes() { return likes; }, get show() { return show; }, get school() { return SCH && SCH.id; }, get schools() { return mine.slice(); }, range: function () { return [FIRST, LAST]; } };

  // "Add to your home screen". When Chrome offers its own installer, the button is a real Install.
  // Otherwise (always on iPhone; often on Android, where Chrome waits until a site has been used a
  // while, and Samsung Internet, Firefox and in-app browsers never offer it) Add shows the menu
  // steps for this browser. Hidden once the app runs from the home screen; "×" tucks it away.
  var installEvent = null;
  var SHARE = '<svg viewBox="0 0 24 24"><path d="M12 15V3"/><path d="M8 7l4-4 4 4"/><path d="M7 10H6a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7a2 2 0 0 0-2-2h-1"/></svg>';
  var PLUS = '<svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="3.5"/><path d="M12 8.5v7M8.5 12h7"/></svg>';
  var DOTS = '<svg viewBox="0 0 24 24"><circle cx="5.5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="18.5" cy="12" r="1.4"/></svg>';
  var VDOTS = '<svg viewBox="0 0 24 24"><circle cx="12" cy="5.5" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="12" cy="18.5" r="1.4"/></svg>';
  var MENU = '<svg viewBox="0 0 24 24"><path d="M5 7h14M5 12h14M5 17h14"/></svg>';
  function glyph(s) { return '<span class="glyph" aria-hidden="true">' + s + "</span>"; }

  // Android: steps for Chrome, Samsung Internet or Firefox; inside other apps, open in Chrome first.
  function androidSteps(ua) {
    var done = "<li>Tap <strong>Install</strong> or <strong>Add</strong>. The " + APP + " icon appears on your home screen.</li>";
    if (/SamsungBrowser/.test(ua)) {
      return "<li>Tap the menu " + glyph(MENU) + " at the bottom of Samsung Internet.</li>"
        + "<li>Tap <strong>Add page to</strong>, then <strong>Home screen</strong>.</li>" + done;
    }
    if (/Firefox\//.test(ua)) {
      return "<li>Tap the menu " + glyph(VDOTS) + " in Firefox.</li>"
        + "<li>Tap <strong>Add app to Home screen</strong> (or <strong>Install</strong>).</li>" + done;
    }
    // Links opened from the Google app, Gmail, Messages, a QR scan, Facebook... open in that app's
    // built-in browser, which looks like Chrome to the page but has no "Add to Home screen". So the
    // first step is always "be in Chrome", with a button that hands the page to the real Chrome app.
    var chrome = "intent://" + esc(location.host + location.pathname) + "?menu#Intent;scheme=https;package=com.android.chrome;end";
    return "<li>Make sure you're in <strong>Chrome</strong>. If this page opened inside another app, its "
      + glyph(VDOTS) + " menu says <strong>Open in Chrome</strong>: tap that, or this button."
      + '<a class="btn btn-quiet open-chrome" href="' + chrome + '">Open in Chrome</a></li>'
      + "<li>In Chrome, tap the menu " + glyph(VDOTS) + " (top right, or bottom right if your address bar is at the bottom).</li>"
      + "<li>Tap <strong>Install and create shortcut</strong> (on older Chrome: <strong>Add to Home screen</strong> or <strong>Install app</strong>). If it asks, choose <strong>Install</strong>. The " + APP + " icon appears on your home screen.</li>";
  }

  // Which steps fit this phone and browser.
  function installSteps(ua) {
    // From the old icon: remove it first, then add the app again from its new address.
    var swap = OLD_ICON
      ? "<li>" + APP + " has a new address. An icon added to your home screen <strong>before the move</strong> "
        + "can't get reminders: press and hold it, tap <strong>Remove App</strong> "
        + "(or <strong>Delete Bookmark</strong>), then <strong>Delete</strong>.</li>"
        + "<li>Open " + (/android/i.test(ua) ? "<strong>Chrome</strong>" : "<strong>Safari</strong>")
        + " and go to <strong>bigskylunch.com</strong>. Then add it again:</li>"
      : "";
    if (/android/i.test(ua)) return swap + androidSteps(ua);
    var addSteps = "<li>Scroll down and tap <strong>Add to Home Screen</strong> " + glyph(PLUS) + "</li>"
      + "<li>Tap <strong>Add</strong>. The " + APP + " icon appears on your home screen.</li>";
    if (/CriOS|FxiOS|EdgiOS/.test(ua)) {
      return "<li>Tap <strong>Share</strong> " + glyph(SHARE) + " in the address bar.</li>" + addSteps;
    }
    // Apps that open links in their own browser (Facebook, Instagram, the Google app...) have no Add to Home Screen.
    var inApp = !OLD_ICON && (/FBAN|FBAV|Instagram|GSA\/|Line\/|Snapchat|LinkedInApp|Pinterest|Twitter/i.test(ua) || !/Safari\//.test(ua));
    var openInSafari = inApp
      ? "<li>First open this page in <strong>Safari</strong>: tap " + glyph(DOTS) + " or the share icon in this app and choose <strong>Open in Safari</strong> (or <em>Open in Browser</em>).</li>"
      : "";
    return swap + openInSafari
      + "<li>Tap <strong>Share</strong> " + glyph(SHARE) + " at the bottom of Safari."
      + '<span class="tip">Don\'t see it? Tap ' + glyph(DOTS) + " first, then Share.</span></li>"
      + addSteps;
  }

  window.addEventListener("beforeinstallprompt", function (e) { e.preventDefault(); installEvent = e; installOffer(); });
  window.addEventListener("appinstalled", function () { $("install").hidden = true; $("install-again").hidden = true; });

  // Can this phone add the app to its home screen, and hasn't it already?
  function canInstall() {
    var ua = navigator.userAgent;
    var ios = /iphone|ipad|ipod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    return !asApp() && (ios || /android/i.test(ua) || !!installEvent);
  }

  // Chrome offers its installer whenever it likes, and on a computer that's when the card first shows. Not while the logo
  // moves (the card would push its tile away): once it has landed, the card slides in.
  function installOffer() {
    if (closeOpening) return;
    if ($("intro") || !M || !$("install").hidden) return installCard();
    release(begin("acc", 1, installCard), true, 0, 170, 24);
  }

  // The card at the top. "×" tucks it away into a small link at the end of Settings,
  // which brings it back (with the steps open).
  function installCard(openSteps) {
    if (!M || !canInstall()) { $("install").hidden = true; $("install-again").hidden = true; return; }
    var tucked = !OLD_ICON && store("hl-install-dismissed") === "1";
    if (OLD_ICON) openSteps = true;
    $("install").hidden = tucked;
    $("install-again").hidden = !tucked;
    var go = $("install-go"), steps = $("install-steps");
    if (installEvent) {
      // Android / Chrome: the browser's own install prompt.
      go.textContent = "Install";
      go.removeAttribute("aria-expanded");
      steps.hidden = true;
      go.onclick = function () {
        installEvent.prompt();
        installEvent.userChoice.then(function () { installEvent = null; installCard(); });
      };
    } else {
      steps.innerHTML = installSteps(navigator.userAgent);
      var setOpen = function (open) {
        steps.hidden = !open;
        go.setAttribute("aria-expanded", String(open));
        go.textContent = open ? "Done" : "Add"; // "Done" only folds the steps away
      };
      setOpen(!!openSteps);
      go.onclick = function () { setOpen(steps.hidden); };
    }
    $("install-close").onclick = function () {
      store("hl-install-dismissed", "1");
      installCard();
    };
    $("install-again-btn").onclick = function () {
      store("hl-install-dismissed", "0");
      installCard(true);
      $("install").scrollIntoView({ behavior: "smooth", block: "center" });
      $("install-go").focus({ preventScroll: true });
    };
  }

  // ---------- Evening reminder: 7:30 PM on school nights, with tomorrow's lunch ----------
  // The phone's notification service gives an anonymous delivery address, which is sent to
  // /api/reminder (netlify/functions/reminder-signup.mjs). Turning it off deletes it there.
  // Same value as menu/vapid-public.mjs (the private half lives only in Netlify's settings).
  var VAPID_PUBLIC_KEY = "BDZ_lxRBCVWJ4mvP50jNwTQCW-FnV3Esu9wsjQthnH58gTIjX2vpMcGNhyBHWBNDozxsC2iUKqJCGmpoFFb9LZk";
  function b64urlToBytes(s) {
    s = s.replace(/-/g, "+").replace(/_/g, "/");
    while (s.length % 4) s += "=";
    var raw = atob(s), out = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }
  function pushSupported() {
    return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window && (location.protocol === "https:" || LOCAL);
  }
  function reminderApi(method, body) {
    return fetch("api/reminder", { method: method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
      .then(function (r) { if (!r.ok) throw new Error("server " + r.status); });
  }
  // Draws the card for this phone's situation. note: a message to show instead of the usual line.
  function reminderCard(note) {
    var card = $("reminder"), btn = $("reminder-go"), status = $("reminder-status");
    var ua = navigator.userAgent;
    var ios = /iphone|ipad|ipod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    if (PHONE) return phoneCard(note);
    if (!pushSupported()) {
      // iPhone: notifications only work from the home-screen app.
      card.hidden = !(ios && !asApp() && location.protocol === "https:");
      btn.hidden = true;
      status.textContent = OLD_ICON
        ? "Icons added before the move to this address can't get reminders on iPhone. Remove the old icon and add " + APP + " again (steps at the top), then turn this on from the new icon."
        : "On iPhone, add " + APP + " to your home screen first, then turn this on from the home-screen app.";
      return;
    }
    card.hidden = false;
    if (Notification.permission === "denied") {
      btn.hidden = true;
      status.textContent = note || "Notifications are blocked for " + APP + ". Allow them in your phone's settings to get the reminder.";
      return;
    }
    btn.hidden = false;
    navigator.serviceWorker.ready.then(function (reg) { return reg.pushManager.getSubscription(); }).then(function (sub) {
      var on = !!sub && store("hl-reminder") === "on";
      btn.setAttribute("aria-checked", String(on));
      btn.disabled = false;
      status.textContent = note || "7:30 PM, school nights";
      btn.onclick = on ? reminderOff : reminderOn;
    });
  }
  // In our own Android app: the app sets the alarm and shows the message. It's asked how things are, and answers.
  // The family picks the time. Before 2 PM it's about that day's lunch, after that about the next day's (Reminder.java).
  var phoneSays = "", phoneAt = "19:30";
  function reminderTime() {
    var h = +phoneAt.slice(0, 2);
    return (h % 12 || 12) + phoneAt.slice(2) + (h < 12 ? " AM" : " PM") + "|" + (h < SWITCH_HOUR ? "school days" : "school nights");
  }
  function phoneCard(note) {
    var btn = $("reminder-go"), blocked = phoneSays === "blocked", on = phoneSays === "on";
    if (!phoneSays) return tellPhone({ do: "reminder", schools: mine }); // the card shows once it has answered
    $("reminder").hidden = false;
    btn.hidden = blocked;
    btn.disabled = false;
    btn.setAttribute("aria-checked", String(on));
    $("reminder-status").textContent = blocked ? "Notifications are blocked for " + APP + ". Allow them in your phone's settings to get the reminder." : note || reminderTime().replace("|", ", ");
    var time = $("reminder-at");
    $("reminder-when").hidden = !on;
    time.value = phoneAt;
    time.onchange = function () {
      if (/^\d\d:\d\d$/.test(time.value)) tellPhone({ do: "reminder", at: time.value, schools: mine });
      else time.value = phoneAt; // the phone's own "Clear"
    };
    btn.onclick = function () {
      btn.disabled = true;
      btn.setAttribute("aria-checked", String(!on));
      tellPhone({ do: "reminder", set: on ? "off" : "on", schools: mine });
    };
  }
  if (PHONE) PHONE.onmessage = function (e) {
    var d = safeParse(e.data) || {}, before = phoneSays;
    if (!/^(on|off|blocked)$/.test(d.reminder) || (!d.asked && d.reminder === before)) return; // nothing new: keep what the card says
    phoneSays = d.reminder;
    if (/^\d\d:\d\d$/.test(d.at)) phoneAt = d.at;
    phoneCard(!d.asked ? "" : phoneSays === "on" ? "Done. " + reminderTime().replace("|", " on ") + "." : before === "on" ? "Reminder off." : "No problem. Turn it on any time.");
  };
  function reminderOn() {
    var btn = $("reminder-go");
    btn.disabled = true;
    btn.setAttribute("aria-checked", "true");
    $("reminder-status").textContent = "Turning on…";
    Notification.requestPermission().then(function (p) {
      if (p !== "granted") throw new Error("permission");
      return navigator.serviceWorker.ready;
    }).then(function (reg) {
      return reg.pushManager.getSubscription().then(function (s) {
        return s || reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64urlToBytes(VAPID_PUBLIC_KEY) });
      });
    }).then(function (sub) {
      return reminderApi("POST", { subscription: sub.toJSON(), schools: mine });
    }).then(function () {
      store("hl-reminder", "on");
      reminderCard("Done. 7:30 PM on school nights.");
    }).catch(function (e) {
      store("hl-reminder", "off");
      reminderCard(e && e.message === "permission"
        ? "No problem. Turn it on any time."
        : "Couldn't turn it on. Check your connection and try again.");
    });
  }
  function reminderOff() {
    var btn = $("reminder-go");
    btn.disabled = true;
    navigator.serviceWorker.ready.then(function (reg) { return reg.pushManager.getSubscription(); }).then(function (sub) {
      if (!sub) return;
      return reminderApi("DELETE", { endpoint: sub.endpoint }).catch(function () {}).then(function () { return sub.unsubscribe(); });
    }).catch(function () {}).then(function () {
      store("hl-reminder", "off");
      reminderCard("Reminder off.");
    });
  }

  // The reminder is on and the family's schools changed: tomorrow evening's message is for the new ones.
  function remindSchools() {
    if (PHONE) return tellPhone({ do: "reminder", schools: mine });
    if (!pushSupported() || store("hl-reminder") !== "on") return;
    navigator.serviceWorker.ready.then(function (reg) { return reg.pushManager.getSubscription(); }).then(function (sub) {
      if (sub) return reminderApi("POST", { subscription: sub.toJSON(), schools: mine, quiet: true });
    }).catch(function () { store("hl-reminder-late", "1"); }); // no connection: told the next time the app opens
  }

  // Works offline after the first visit (and lets Android offer to install it).
  if (!OWN && "serviceWorker" in navigator && (location.protocol === "https:" || LOCAL)) {
    window.addEventListener("load", function () { navigator.serviceWorker.register("sw.js").catch(function () {}); });
  }

  // "Get it in your calendar". iPhone: one tap subscribes (webcal:). Google can only add a
  // calendar from a computer, so its button opens the two-step how-to instead of a dead link.
  var base = location.host + location.pathname.replace(/[^/]*$/, "");
  function calendarLinks() {
    var first = SCH.id === FIRST_SCHOOL, google = "google/" + (first ? "" : "?school=" + SCH.id);
    $("cal-apple").href = "webcal://" + base + SCH.calendar;
    $("cal-google-direct").href = google;
    $("cal-at").textContent = base + (first ? "google" : google);
    $("cal-name").textContent = SCH.name + " Lunch";
    $("cal-old").hidden = !first;
  }
  $("cal-google").onclick = function () {
    var open = $("cal-google-help").hidden;
    $("cal-google-help").hidden = !open;
    $("cal-google").setAttribute("aria-expanded", String(open));
  };
  $("cal-copy").onclick = function () {
    var url = location.protocol + "//" + base + SCH.calendar;
    var done = function () { $("cal-copy").textContent = "Link copied"; setTimeout(function () { $("cal-copy").textContent = "Copy calendar link"; }, 2000); };
    if (navigator.clipboard) navigator.clipboard.writeText(url).then(done, function () { prompt("Copy this calendar link:", url); });
    else prompt("Copy this calendar link:", url);
  };

  // ---------- starting ----------
  // A link to one school (on its flyer): …/?school=pine-ridge. The address is tidied once it's read.
  var asked = (location.search.match(/[?&]school=([a-z0-9-]{1,40})(?:&|$)/) || [])[1] || "";
  if (asked) try { history.replaceState(null, "", location.pathname + ["?menu"].concat(location.search.slice(1).split("&").filter(function (p) { return p && !/^(school|menu)(=|$)/.test(p); })).join("&") + location.hash); } catch (e) { /* the address stays as it is */ }

  // The schools this family picked, without any that are switched off now.
  function savedSchools() {
    var a = null;
    try { a = JSON.parse(store("hl-schools") || "null"); } catch (e) { /* nothing saved */ }
    a = Array.isArray(a) ? a.filter(function (id, i) { return byId(id) && a.indexOf(id) === i; }).slice(0, MOST) : [];
    // Hellgate's families from before there were several schools: nothing to pick. Everyone else picks, even from one.
    var used = ["hl-likes", "hl-plan", "hl-meals", "hl-reminder", "hl-likes-hint", "hl-install-dismissed"].some(function (k) { return store(k) !== null; });
    if (!a.length && !store("hl-schools") && used && byId(FIRST_SCHOOL)) a = [FIRST_SCHOOL];
    return a;
  }
  // A new family: the school list, once the opening's green has faded.
  function start(note) {
    var cover = $("intro"), root = document.documentElement;
    openPicker(note);
    root.classList.remove("bare", "op");
    SchoolLook.bars();
    if (!cover) return;
    if (HM.calm.matches || !cover.animate) return cover.remove();
    cover.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 320, delay: 200, easing: "ease-out", fill: "both" }).onfinish = function () { cover.remove(); };
  }

  // The school shown last is the likely one, so its menu is fetched along with the list.
  var last = store("hl-school"), known = true;
  if (!asked) getMenu(!last || last === FIRST_SCHOOL || !SCHOOL_ID.test(last) ? "data/menu.json" : "data/schools/" + last + "/menu.json").catch(function () {});
  ask("data/schools.json").then(function (a) { return newList(a.text); })
    .catch(function (e) {
      if (window.console) console.error(e);
      try { return cleanList(safeParse(store("hl-list"))); } catch (x) { known = false; return BUILT_IN; } // the last one that worked
    })
    .then(function (list) { return logoIn.then(function () { return list; }); }) // the logo before any words, see .bare in style.css
    .then(function (list) {
      LIST = list;
      mine = savedSchools();
      if (byId(asked)) mine = [asked].concat(mine.filter(function (id) { return id !== asked; })).slice(0, MOST);
      var note = known ? goneNote(!mine.length) : "";
      if (!mine.length) return start(note);
      if (known && (byId(asked) || !store("hl-schools"))) keepMine(); // not from the built-in list: a new family still gets to pick next time
      else if (known) keepNames();
      var x = byId(byId(asked) ? asked : mine.indexOf(last) >= 0 ? last : mine[0]);
      return use(x).then(function () {
        render();
        installCard();
        reminderCard();
        others();
        if (store("hl-reminder-late") === "1" || byId(asked)) { store("hl-reminder-late", "0"); remindSchools(); }
        return fontsReady().then(play).then(note ? function () { settled().then(function () { openPicker(note); }); } : null);
      }, function (e) {
        if (window.console) console.error(e);
        trouble(x);
        play();
      });
    })
    .then(function () {
      // Coming back to the app: the day may be another one, and there may be new menus.
      var stamp = function () { var n = schoolNow(); return key(n.day) + n.hour; }, seen = stamp();
      var back = function () {
        if (document.visibilityState !== "visible") return;
        if (M && s.day && stamp() !== seen) { seen = stamp(); render(); }
        if (Date.now() - checked > 5000) check();
      };
      checked = Date.now();
      document.addEventListener("visibilitychange", back);
      window.addEventListener("pageshow", function (e) { if (e.persisted) back(); });
      window.addEventListener("online", back);
    })
    .catch(function (e) { if (window.console) console.error(e); });
})();
