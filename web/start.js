// The very first thing the page does, before anything is drawn (web/index.html loads it at the top).
//
// Full size, always. The Android app is drawn by Chrome, and Chrome keeps its "Desktop site" setting for each website: with
// it on for this one, the whole app came out tiny, as if on a computer screen (980 wide). The page can't switch that off,
// so it makes itself bigger by as much as Chrome made it smaller. The tiles don't slide then: they are measured in the
// phone's points, which no longer match the page's.
(function () {
  "use strict";
  var root = document.documentElement;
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
