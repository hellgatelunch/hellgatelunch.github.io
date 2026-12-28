// The look of the school this phone shows: its colors. Loaded before anything is drawn, so another school's families
// never see Hellgate's green first. Without a saved school, style.css already has Hellgate's look.
(function () {
  "use strict";
  var HEX = /^#[0-9A-F]{6}$/, LOGO = /^(img\/hawks-logo\.png|data\/schools\/[a-z0-9-]{1,40}\/[a-z0-9-]{1,60}\.png)$/;
  var root = document.documentElement;
  // Only plain color codes and the app's own logo addresses are used, whatever else is saved.
  function ok(x) { return !!x && !!x.colors && LOGO.test(x.logo) && ["main", "high", "light", "line"].every(function (k) { return HEX.test(x.colors[k]); }); }
  function apply(x) {
    if (!ok(x)) return;
    ["main", "high", "light", "line"].forEach(function (k) { root.style.setProperty("--s-" + k, x.colors[k]); });
  }
  // The phone's own bars: a color, or (without one) the page's again.
  function bars(color) {
    Array.prototype.forEach.call(document.querySelectorAll("meta[data-then]"), function (m) { m.content = color || m.getAttribute("data-then"); });
    var then = document.querySelectorAll("meta[data-then]"); // light, dark
    if (window.BigSkyApp && then.length === 2) window.BigSkyApp.postMessage(JSON.stringify({ do: "bars", light: then[0].content, dark: then[1].content }));
  }
  window.SchoolLook = { ok: ok, apply: apply, bars: bars };
  if (root.classList.contains("front")) return; // the front page has its own look
  try {
    var saved = JSON.parse(localStorage.getItem("hl-look") || "null");
    if (ok(saved) && saved.id !== "hellgate") apply(saved);
  } catch (e) { /* nothing saved: Hellgate's look */ }
})();
