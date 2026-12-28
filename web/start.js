// The very first thing the page does, before anything is drawn (web/index.html loads it at the top).
(function () {
  "use strict";
  var root = document.documentElement, installed = window.matchMedia("(display-mode: standalone)");

  // bigskylunch.com is two things. In a browser it's the front page. The menu is behind it, at /?menu, and it's what the
  // phone apps show: the Android app and home screen icons open this same address, so they have to be told apart.
  // The Android app has its own copy of this page and says so itself (BigSkyApp, see android/). Up to version 1.0.41 it was shown by Chrome, which names the app
  // that opened it: only ours counts, because Gmail and Google also open links as "android-app://…".
  function menu() {
    if (/[?&](menu|school|from|now|pictures)(=|&|$)/.test(location.search)) return true;
    var app = !!window.BigSkyApp || / BigSkyLunch\//.test(navigator.userAgent) || navigator.standalone === true || installed.matches || /^android-app:\/\/app\.netlify\.hawkslunch\.twa(\/|$)/.test(document.referrer);
    try { // coming back from the privacy page, say, still counts as inside the app
      if (app) sessionStorage.setItem("hl-app", "1"); else app = sessionStorage.getItem("hl-app") === "1";
    } catch (e) { /* no storage: go by what the phone says */ }
    return app;
  }

  if (!menu()) {
    root.className = "front";
    document.title = "Big Sky Lunch: school breakfast and lunch menus";
    Array.prototype.forEach.call(document.querySelectorAll("meta[data-then]"), function (m) { m.content = m.getAttribute("data-then"); });
    document.querySelector('link[href="style.css"]').disabled = true;
    document.write('<link id="front-css" rel="stylesheet" href="front.css">'); // written, so nothing is drawn before it's here
    var css = document.getElementById("front-css"), toMenu = function () { location.replace("./?menu"); };
    if (css) css.addEventListener("error", toMenu);
    // A phone can load the page a moment before it counts as an app.
    if (installed.addEventListener) installed.addEventListener("change", function (e) { if (e.matches) toMenu(); });
    return;
  }

  // Full size, always. The Android app is drawn by Chrome, and Chrome keeps its "Desktop site" setting for each website: with
  // it on for this one, the whole app came out tiny, as if on a computer screen (980 wide). The page can't switch that off,
  // so it makes itself bigger by as much as Chrome made it smaller. The tiles don't slide then: they are measured in the
  // phone's points, which no longer match the page's.
  function size() {
    var wide = window.innerWidth, phone = window.screen.width, z = phone > 0 && phone < 600 && wide / phone > 1.25 ? wide / phone : 1;
    if (z === Number(root.style.getPropertyValue("--z") || 1)) return;
    root.style.zoom = z === 1 ? "" : String(z);
    if (z === 1) root.style.removeProperty("--z"); else root.style.setProperty("--z", String(z));
    root.classList.toggle("wide", z !== 1);
  }
  size();
  window.addEventListener("resize", size);
})();
