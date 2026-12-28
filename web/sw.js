// Service worker: lets the app open offline (showing the last menu it saw) and lets
// Android offer "Install app". Bump VERSION when the app's own files change shape.
var VERSION = "v51";
var SHELL = "hellgate-shell-" + VERSION;
var DATA = "hellgate-data";
var SHELL_FILES = ["./", "index.html", "style.css", "start.js", "front.css", "front.js", "motion.js", "school.js", "app.js", "manifest.webmanifest",
  "icons/favicon-32.png", "icons/icon-192.png", "icons/icon-512.png", "icons/icon-maskable-192.png", "icons/icon-maskable-512.png", "icons/apple-touch-icon.png", "img/hawks-logo.png",
  "fonts/roboto-latin-400-normal.woff2", "fonts/roboto-latin-500-normal.woff2", "fonts/roboto-latin-700-normal.woff2", "fonts/roboto-latin-900-normal.woff2"];

self.addEventListener("install", function (e) {
  e.waitUntil(caches.open(SHELL).then(function (c) { return c.addAll(SHELL_FILES); }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k.indexOf("hellgate-shell-") === 0 && k !== SHELL; })
      .map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

// Network first, falling back to the saved copy (for the menu, which changes).
function networkFirst(req, cacheName) {
  return fetch(req).then(function (res) {
    if (res.ok) { var copy = res.clone(); caches.open(cacheName).then(function (c) { c.put(req, copy); }); }
    return res;
  }).catch(function () { return caches.match(req, { ignoreSearch: true }); });
}
// The school list and the menus. Trouble on the server counts as no connection too, and the saved copy is marked, so the page
// can tell it from a real answer. (404 is a real answer: a school that isn't in the app any more.)
function menuFirst(req) {
  var trouble = null;
  return fetch(req).then(function (res) {
    if (res.status >= 500) { trouble = res; throw new Error(res.status); }
    if (res.ok) { var copy = res.clone(); caches.open(DATA).then(function (c) { c.put(req, copy); }); }
    return res;
  }).catch(function () {
    return caches.open(DATA).then(function (c) { return c.match(req, { ignoreSearch: true }); }).then(function (hit) {
      return hit ? new Response(hit.body, { headers: { "Content-Type": "application/json", "X-Saved-Copy": "1" } }) : trouble || Response.error();
    });
  });
}

// The 7:30 PM reminder (sent by netlify/functions/send-reminders.mjs).
self.addEventListener("push", function (e) {
  var d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = {}; }
  var title = typeof d.title === "string" && d.title ? d.title.slice(0, 80) : "Big Sky Lunch";
  var body = typeof d.body === "string" ? d.body.slice(0, 160) : "Check tomorrow's menu.";
  e.waitUntil(self.registration.showNotification(title, {
    body: body, icon: "icons/icon-192.png", data: { url: "./" },
    // One notification per school: a new one takes the place of yesterday's.
    tag: typeof d.tag === "string" && /^tomorrow-[a-z0-9-]{1,40}$/.test(d.tag) ? d.tag : "hawks-tomorrow",
  }));
});
// Tapping it opens the app (or brings it forward).
self.addEventListener("notificationclick", function (e) {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (list) {
    for (var i = 0; i < list.length; i++) if ("focus" in list[i]) return list[i].focus();
    return self.clients.openWindow("./?menu");
  }));
});

self.addEventListener("fetch", function (e) {
  var req = e.request, url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin) return;
  // The school list and each school's menu change; a school's logo never does (a new one gets a new name).
  if (/\/data\/(schools\.json|menu\.json|schools\/[a-z0-9-]+\/menu\.json)$/.test(url.pathname)) return e.respondWith(menuFirst(req));
  if (/\/data\/schools\/[a-z0-9-]+\/[a-z0-9-]+\.png$/.test(url.pathname)) return e.respondWith(caches.open(DATA).then(function (c) { return c.match(req); }).then(function (hit) { return hit || networkFirst(req, DATA); }));
  // Day pictures: fresh when online too (a re-cut month reuses the same names), saved copy offline.
  if (url.pathname.indexOf("/data/cells") >= 0) return e.respondWith(networkFirst(req, DATA));
  // Pictures and letters: the saved copy, so the logo is there at once when the app opens. They only change with VERSION.
  if (/\/(img|fonts|icons)\//.test(url.pathname)) return e.respondWith(caches.open(SHELL).then(function (c) { return c.match(req); }).then(function (hit) { return hit || networkFirst(req, SHELL); }));
  // The app's own files: fresh when online (so a new page never meets an old script), saved copy offline.
  e.respondWith(networkFirst(req, SHELL));
});
