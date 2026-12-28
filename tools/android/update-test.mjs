// Updates the Android app from 1.0.41, whose reminder lived in Chrome, on a test phone: one reminder afterwards, never two.
// Run by film-opening.sh (android-opening.yml, case "update"). The messages are real ones, sent through Google to the phone's
// Chrome with a key made up here (never our own, and our server isn't asked). If Google won't take this phone, Chrome's own
// debugging door delivers them instead, and the results say so.
import { execFileSync } from "node:child_process";
import { appendFileSync, writeFileSync } from "node:fs";
import webpush from "web-push";
import { reminderFor } from "../../menu/reminder.mjs";

const PKG = "app.netlify.hawkslunch.twa", CHROME = "com.android.chrome", SITE = "https://bigskylunch.com", ADB = process.env.ANDROID_HOME + "/platform-tools/adb", T = process.env.RUNNER_TEMP;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const adb = (...a) => execFileSync(ADB, a, { maxBuffer: 64e6, stdio: ["ignore", "pipe", "pipe"] }).toString();
const sh = c => { try { return adb("shell", c); } catch (e) { return String(e.stdout || ""); } };
const shot = n => writeFileSync(`film/update-${n}.png`, execFileSync(ADB, ["exec-out", "screencap", "-p"], { maxBuffer: 64e6 }));
const say = l => { console.log(l); appendFileSync("film/update-results.txt", l + "\n"); };
const check = (ok, what, more = "") => say(`${ok ? "ok  " : "FAIL"} ${what}${ok ? "" : "  " + more}`);
const install = apk => adb("install", "-r", `${T}/${apk}.apk`);
const open = () => sh(`am start -W -n ${PKG}/.LauncherActivity -a android.intent.action.MAIN -c android.intent.category.LAUNCHER`);
const clock = d => sh(`date ${d}`); // MMDDhhmmYYYY.ss, Montana time
const keys = webpush.generateVAPIDKeys();

// A page of Chrome's or of the app's, over the debugging door that test phones have.
let door = 9500; // a new one each time: a connection that's still open would keep answering for the page before
async function page(socket, url) {
  try { adb("forward", "--remove-all"); } catch (e) {} const port = ++door;
  for (let i = 0; i < 60; i++) {
    await sleep(500);
    try {
      const at = typeof socket === "function" ? socket() : socket; if (!at) continue;
      adb("forward", "tcp:" + port, "localabstract:" + at);
      const t = (await (await fetch(`http://127.0.0.1:${port}/json`, { signal: AbortSignal.timeout(3000) })).json()).find(x => x.type === "page" && x.url.startsWith(url)); if (!t) continue;
      const ws = new WebSocket(t.webSocketDebuggerUrl.replace(/ws:\/\/[^/]*/, "ws://127.0.0.1:" + port)), waiting = new Map(), events = []; let n = 0;
      await new Promise((r, x) => { ws.onopen = r; ws.onerror = x; });
      ws.onmessage = e => { const m = JSON.parse(e.data); if (m.method) events.push(m); if (waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } };
      const ask = (method, params = {}) => Promise.race([new Promise(r => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); }), sleep(30000).then(() => ({ late: true }))]);
      const run = async js => { const m = await ask("Runtime.evaluate", { expression: js, awaitPromise: true, returnByValue: true, userGesture: true }); return m.result && (m.result.exceptionDetails ? "error: " + JSON.stringify(m.result.exceptionDetails).slice(0, 300) : m.result.result && m.result.result.value); };
      const until = async (js, s = 15) => { for (let i = 0; i < s * 4; i++) { const v = await run(js); if (v && !String(v).startsWith("error:")) return v; await sleep(250); } return null; };
      return { ask, run, until, events, close: () => ws.close() };
    } catch (e) { /* not there yet */ }
  }
  return null;
}
const inChrome = () => page("chrome_devtools_remote", SITE);
const inApp = () => page(() => { const pid = sh(`pidof ${PKG}`).trim(); return pid && "webview_devtools_remote_" + pid; }, SITE);

// Every message the phone shows or showed, and whose it is.
const seen = () => { const l = []; for (const r of sh("dumpsys notification --noredact").split("NotificationRecord(").slice(1)) { const p = (r.match(/pkg=([\w.]+)/) || [])[1], t = (r.match(/android\.title=String \(([^\n]*)\)/) || [])[1]; if (t && (p === PKG || p === CHROME) && !l.some(x => x.p === p && x.t === t)) l.push({ p, t }); } return l; };
const words = l => l.map(x => `${x.p === PKG ? "app" : "Chrome"}: ${x.t}`).join(" | ") || "nothing";
// When the app's next alarm rings: a time, "none", or "unreadable". Only the list of alarms still to come: the same dump also has the ones that rang.
function pending() {
  const all = sh("dumpsys alarm"), from = all.search(/^\s*(\d+ pending alarms:|Pending alarm batches:)/m), rest = from < 0 ? "" : all.slice(from), to = rest.search(/^\s*(Past-due|Pending user blocked|App Alarm history|Alarm Stats|Top Alarms|Allow while idle)/mi), list = to < 0 ? rest : rest.slice(0, to);
  const at = list.indexOf("twa.REMIND"), more = at < 0 ? "" : list.slice(at, at + 500); appendFileSync("film/update-alarms.txt", `== ${sh("date").trim()}: list at ${from}, ${list.length} letters\n${more}\n\n`);
  return from < 0 || !/type[= ]|tag=/.test(list) ? "unreadable" : at < 0 ? "none" : (more.match(/origWhen=([\d-]+ [\d:]+)/) || [])[1] || "set";
}
async function shows(title, s = 40) { for (let i = 0; i < s; i += 2) { const x = seen().find(x => x.t === title); if (x) return x; await sleep(2000); } return null; }

let late = 0; // pictures of a phone that didn't allow messages
let sub, real; // the phone's own address at Google for these messages
async function send(title) {
  const text = JSON.stringify({ title, body: "Sent by the test", tag: "tomorrow-hellgate" });
  if (real) {
    try { await webpush.sendNotification(sub, text, { TTL: 600, urgency: "high", vapidDetails: { subject: SITE, publicKey: keys.publicKey, privateKey: keys.privateKey } }); return "sent"; }
    catch (e) { return e.statusCode === 404 || e.statusCode === 410 ? "gone" : "not sent: " + e.message + " " + e.statusCode; }
  }
  const c = await chromeTab(); await c.ask("ServiceWorker.enable"); await sleep(1500);
  const reg = c.events.filter(e => e.method === "ServiceWorker.workerRegistrationUpdated").flatMap(e => e.params.registrations).find(r => !r.isDeleted && r.scopeURL === SITE + "/");
  if (!reg) return "no worker"; await c.ask("ServiceWorker.deliverPushMessage", { origin: SITE, registrationId: reg.registrationId, data: text }); c.close(); return "sent";
}
// Google can be slow with the first message to a new phone: sent again until it's there.
async function reach(title) { let x = null; for (let i = 0; i < 6 && !x; i++) { await send(title); x = await shows(title, 30); } return x; }
// The site in Chrome itself, not through the app.
async function chromeTab() { sh(`am start -W -n ${CHROME}/com.google.android.apps.chrome.Main -a android.intent.action.VIEW -d '${SITE}/?menu'`); return inChrome(); }

// 1.0.41 with its reminder on, as a family has it.
async function before() {
  sh(`date @${Math.floor(Date.now() / 1000)}`); adb("shell", `pm uninstall ${PKG} || true`); sh(`pm clear ${CHROME}`); await sleep(1500);
  sh(`pm grant ${CHROME} android.permission.POST_NOTIFICATIONS`); // as on most phones; without it Chrome can't show anything by itself
  install("old"); sh(`pm grant ${PKG} android.permission.POST_NOTIFICATIONS`); open();
  let p = await inChrome(); if (!p) throw new Error("the old app didn't open");
  await p.until(`navigator.serviceWorker.ready.then(()=>true)`, 40); await sleep(2000);
  // Chrome learns from the app that it may, sometimes only when it's opened again. If not then either, ask like the reminder's button does.
  let may = await p.until(`Notification.permission==="granted"`, 10);
  for (let i = 0; i < 2 && !may; i++) {
    shot(`0-not-yet-${++late}`); say(`     not allowed yet (${await p.run("Notification.permission")}, ${await p.run('matchMedia("(display-mode: standalone)").matches')}): opened again`);
    p.close(); sh(`am force-stop ${PKG}`); sh(`am force-stop ${CHROME}`); await sleep(1500); open(); p = await inChrome(); if (!p) throw new Error("the old app didn't open again");
    may = await p.until(`Notification.permission==="granted"`, 15);
  }
  if (!may) {
    await p.run("void Notification.requestPermission()"); await sleep(4000); shot(`0-asked-${++late}`); // the answer comes with the tap
    sh("uiautomator dump /sdcard/ui.xml"); const ui = sh("cat /sdcard/ui.xml"), b = ui.match(/text="(?:Allow|Continue|OK)"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/i);
    say("     asked, like the reminder's button; on the screen: " + ([...ui.matchAll(/text="([^"]+)"/g)].map(m => m[1]).slice(0, 12).join(" / ") || "no words")); if (b) sh(`input tap ${(+b[1] + +b[3]) >> 1} ${(+b[2] + +b[4]) >> 1}`);
    may = await p.until(`Notification.permission==="granted"`, 15); shot(`0-answered-${++late}`);
  }
  check(may, "1.0.41 may show messages", await p.run("Notification.permission")); if (!may) { p.close(); throw new Error("no old reminder to replace on this phone"); }
  real = false;
  for (let i = 0; i < 6 && !real; i++) {
    const s = await p.run(`navigator.serviceWorker.ready.then(r=>r.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:"${keys.publicKey}"})).then(s=>JSON.stringify(s),e=>"no: "+e)`);
    if (s && s.startsWith("{")) { sub = JSON.parse(s); real = true; } else { say("     Google: " + s); await sleep(10000); }
  }
  say(`     messages go ${real ? "through Google, like the real ones" : "through Chrome's debugging door"}`); p.close();
  const x = await reach("Tomorrow: the old way"); check(x && x.p === PKG, "1.0.41 shows its reminder", words(seen()));
}
// The old one is really gone: Chrome has no permission and no address for it any more.
async function gone() {
  if (real) { let r = ""; for (let i = 0; i < 8 && r !== "gone"; i++) { r = await send("Tomorrow: a last one"); if (r !== "gone") await sleep(5000); } check(r === "gone", "Google says the old reminder's address is gone, so our server forgets it too", r); }
  const c = await chromeTab(), s = c && await c.until(`navigator.serviceWorker.ready.then(r=>r.pushManager.getSubscription()).then(s=>Notification.permission+", "+(s?"still on":"off"))`);
  check(s === "denied, off", "Chrome dropped the old reminder", s); if (c) c.close(); sh("input keyevent HOME");
  check(!seen().some(x => x.t === "Tomorrow: a last one"), "and shows nothing more", words(seen()));
}
const own = () => ({ on: /name="on" value="true"/.test(sh(`cat /data/data/${PKG}/shared_prefs/reminder.xml`)), alarm: pending() });
const part = async (name, f) => { say("== " + name); try { await f(); } catch (e) { say(`FAIL ${name}: ${String(e && e.stack).slice(0, 500)}`); shot("trouble-" + name.replace(/\W+/g, "-").slice(0, 30)); } };

sh("cmd alarm set-timezone America/Denver"); sh("settings put global auto_time 0"); sh("settings put global hide_error_dialogs 1"); sh("cmd notification set_dnd off");
const menu = await (await fetch(SITE + "/data/menu.json")).json();
const settings = async () => { open(); const p = await inApp(); if (await p.until(`!!document.querySelector("#pick .sch")`, 20)) { await p.run(`document.querySelector("#pick .sch").click()`); await sleep(500); await p.run(`document.querySelector("#pick-show").click()`); await sleep(3000); } await p.run(`document.querySelector('[data-view="settings"]').click()`); await p.until(`!document.getElementById("reminder").hidden`); return p; };
const STATUS = `document.getElementById("reminder-status").textContent`;

await part("nobody touches anything", async () => {
  await before(); install("new"); check(!own().on, "(the new reminder is still off)");
  const want = reminderFor(menu, "2027-01-04"); clock("010419312027.00"); await sleep(1500); say("     the phone's clock: " + sh("date").trim());
  const r = await send("Tomorrow: from Chrome"), x = await shows(want.title, 90); check(x && x.p === PKG, "7:30 PM: the app shows tomorrow's lunch itself", `${r}; ${words(seen())}`);
  await sleep(10000); check(!seen().some(x => x.t === "Tomorrow: from Chrome"), "and Chrome's doesn't come on top of it", words(seen())); sh("cmd statusbar expand-notifications"); await sleep(1500); shot("1-one-reminder"); sh("cmd statusbar collapse");
  const o = own(); check(o.on && /^2027|^set/.test(o.alarm), "the reminder is on in the app from now on, with its next alarm set", JSON.stringify(o)); if (o.on) say("     the next alarm: " + o.alarm);
  await send("Tomorrow: from Chrome again"); await sleep(20000); check(!seen().some(x => x.t === "Tomorrow: from Chrome again"), "the next one from Chrome is refused", words(seen())); await gone();
  const next = reminderFor(menu, "2027-01-05"); clock("010519302027.30"); const y = await shows(next.title, 120); check(y && y.p === PKG, "the next evening it comes by itself, and nobody has opened the app yet", `wanted "${next.title}"; ${words(seen())}`);
  const p = await settings(); check(/^7:30 PM/.test(await p.run(STATUS)) && await p.run(`!document.getElementById("reminder-when").hidden`), "Settings shows it's on, at 7:30 PM", await p.run(STATUS)); shot("1-settings"); p.close(); sh("input keyevent HOME");
});
await part("1.0.53 in between, then turned on in the app", async () => {
  await before(); install("between"); const x = await reach("Tomorrow: with 1.0.53"); check(x && x.p === CHROME, "(1.0.53 has the bug: Chrome shows the old one by itself)", words(seen())); sh("cmd statusbar expand-notifications"); await sleep(1500); shot("2-the-bug"); sh("cmd statusbar collapse");
  install("new"); const p = await settings(); await p.run(`document.getElementById("reminder-go").click()`); check(await p.until(`${STATUS}.startsWith("Done")`), "the family turns the reminder on in the app", await p.run(STATUS)); p.close(); sh("input keyevent HOME");
  const want = reminderFor(menu, "2027-01-04"); clock("010419302027.30"); await sleep(1000); await send("Tomorrow: from Chrome"); const y = await shows(want.title, 120); check(y && y.p === PKG, "7:30 PM: the app's own reminder", words(seen()));
  await sleep(10000); check(!seen().some(x => x.t === "Tomorrow: from Chrome"), "only that one", words(seen())); shot("2-end"); await gone();
});
await part("turned off in the app", async () => {
  await before(); install("new"); const p = await settings(); const press = `document.getElementById("reminder-go").click()`;
  await p.run(press); await p.until(`${STATUS}.startsWith("Done")`); await p.run(press); check(await p.until(`${STATUS}==="Reminder off."`), "the family turns it off", await p.run(STATUS)); p.close(); sh("input keyevent HOME");
  await send("Tomorrow: from Chrome"); await sleep(30000); check(!seen().some(x => x.t === "Tomorrow: from Chrome"), "then nothing comes at all", words(seen())); const o = own(); check(!o.on && o.alarm === "none", "and it stays off, with no alarm left", JSON.stringify(o)); await gone();
});
process.exit(0);
