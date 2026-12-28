// The front page's school cards. The page already has Hellgate's; this shows the ones that are in the app right now, with
// this family's own schools first. The list comes from the school menu planner, the same one the app uses.
(function () {
  "use strict";
  var box = document.getElementById("f-schools"), see = document.getElementById("f-see");
  if (!document.documentElement.classList.contains("front") || !box || !window.fetch) return;
  var MOST = 3, mine = [];
  try { mine = JSON.parse(localStorage.getItem("hl-schools") || "[]"); } catch (e) { /* none picked */ }
  if (!Array.isArray(mine)) mine = [];
  function good(x) { return !!x && /^[a-z0-9-]{1,40}$/.test(x.id) && typeof x.name === "string" && !!x.name && window.SchoolLook.ok(x); }
  function card(x) {
    var a = document.createElement("a"), s = document.createElement("span"), b = document.createElement("b"), t = document.createElement("small"), i = document.createElement("img");
    a.className = "f-school"; a.href = "./?school=" + x.id; a.style.setProperty("--c", x.colors.main);
    b.textContent = x.name; t.textContent = typeof x.town === "string" ? x.town : ""; i.src = x.logo; i.alt = "";
    s.appendChild(b); s.appendChild(t); a.appendChild(s); a.appendChild(i);
    return a;
  }
  fetch("data/schools.json").then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (d) {
    var all = (d && Array.isArray(d.schools) ? d.schools : []).filter(good);
    if (!all.length) return; // keep what the page has
    var own = all.filter(function (x) { return mine.indexOf(x.id) >= 0; }), rest = all.filter(function (x) { return mine.indexOf(x.id) < 0; });
    var show = all.length <= MOST ? own.concat(rest) : own.slice(0, MOST);
    box.textContent = "";
    show.forEach(function (x) { box.appendChild(card(x)); });
    see.hidden = show.length > 1;
    see.href = show.length ? "./?school=" + show[0].id : "./?menu";
    see.textContent = show.length ? "See the menu" : "Find your school";
  }).catch(function () { /* no connection: the page keeps the card it has */ });
})();
