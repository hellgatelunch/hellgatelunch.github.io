// Uses the Android app like a family would, on a test phone: opens it, picks a school, turns the reminder on, goes back, turns
// the phone, loses the connection, and waits for the 7:30 PM reminder. Run by film-opening.sh (android-opening.yml, case "own").
// Nothing is pretended: the screens are the ones packed inside the app, and the menus come from the real bigskylunch.com.
import { spawn, execFileSync } from "node:child_process";
import { appendFileSync, writeFileSync } from "node:fs";
import { reminderFor } from "../../menu/reminder.mjs";

const PKG = "app.netlify.hawkslunch.twa", ADB = process.env.ANDROID_HOME + "/platform-tools/adb";
const sleep = ms => new Promise(r => setTimeout(r, ms));
const adb = (...a) => execFileSync(ADB, a, { maxBuffer: 64e6 }).toString();
const sh = c => { try { return adb("shell", c); } catch (e) { return String(e.stdout || ""); } };
const shot = n => writeFileSync(`film/own-${n}.png`, execFileSync(ADB, ["exec-out", "screencap", "-p"], { maxBuffer: 64e6 }));
const say = l => { console.log(l); appendFileSync("film/own-results.txt", l + "\n"); };
const check = (ok, what, more = "") => say(`${ok ? "ok  " : "FAIL"} ${what}${ok && !process.env.LOUD ? "" : "  " + more}`);
const line = async on => { sh(on ? "svc wifi enable; svc data enable" : "svc wifi disable; svc data disable"); await sleep(on ? 6000 : 2500); };
const REACH = `fetch("data/schools.json?"+Math.random(),{cache:"no-store"}).then(r=>r.ok,()=>false)`; // really from the internet, no saved copy
const front = () => (sh("dumpsys activity activities").match(/(?:topResumedActivity|mResumedActivity)[^\n]*?([\w.]+)\/([\w.]+)/) || [])[1];
const open = (data) => sh(`am start -W -n ${PKG}/.LauncherActivity ` + (data ? `-a android.intent.action.VIEW -d '${data}'` : "-a android.intent.action.MAIN -c android.intent.category.LAUNCHER"));

// The page inside the app, over the debugging door that only test builds have.
let ws, n = 0; const waiting = new Map();
async function page() {
  if (ws) { try { ws.close(); } catch (e) {} ws = null; }
  for (let i = 0; i < 40; i++) {
    await sleep(500);
    const pid = sh(`pidof ${PKG}`).trim(); if (!pid) continue;
    try {
      adb("forward", "tcp:9333", `localabstract:webview_devtools_remote_${pid}`);
      const t = (await (await fetch("http://127.0.0.1:9333/json", { signal: AbortSignal.timeout(3000) })).json()).find(x => x.type === "page" && /^https/.test(x.url)); if (!t) continue;
      ws = new WebSocket(t.webSocketDebuggerUrl.replace(/ws:\/\/[^/]*/, "ws://127.0.0.1:9333"));
      await new Promise((r, x) => { ws.onopen = r; ws.onerror = x; });
      ws.onmessage = e => { const m = JSON.parse(e.data); if (waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } };
      return true;
    } catch (e) { ws = null; }
  }
  return false;
}
const run = js => Promise.race([new Promise(r => { const id = ++n; waiting.set(id, m => r(m.result && m.result.result ? m.result.result.value : undefined)); ws.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression: js, awaitPromise: true, returnByValue: true } })); }), sleep(6000)]);
const until = async (js, s = 12) => { for (let i = 0; i < s * 4; i++) { const v = await run(js); if (v) return v; await sleep(250); } return null; };
const SEEN = q => `(()=>{const e=document.querySelector(${JSON.stringify(q)}); return !!e&&e.getBoundingClientRect().height>0&&getComputedStyle(e).visibility!=="hidden"})()`;
const STATUS = `document.getElementById("reminder-status").textContent`;
const pick = async (at, says) => { await run(`(()=>{const t=document.getElementById("reminder-at"); t.value="${at}"; t.dispatchEvent(new Event("change"))})()`); check(await until(`${STATUS}===${JSON.stringify(says)}`, 6), `another time: ${says}`, await run(STATUS)); };
// A real finger: where the element is on the glass.
async function tap(q) {
  await run(`document.querySelector(${JSON.stringify(q)}).scrollIntoView({block:"center"})`); await sleep(500);
  const r = JSON.parse(await run(`(()=>{const b=document.querySelector(${JSON.stringify(q)}).getBoundingClientRect(); return JSON.stringify([(b.x+b.width/2)*devicePixelRatio,(b.y+b.height/2)*devicePixelRatio])})()`));
  const w = sh("dumpsys activity top").match(/android\.webkit\.WebView\{[^}]*? (\d+),(\d+)-(\d+),(\d+)/) || [0, 0, 0];
  sh(`input tap ${Math.round(r[0] + +w[1])} ${Math.round(r[1] + +w[2])}`); await sleep(900);
}
async function press(words) { // a button of the phone's own, by what it says
  for (let i = 0; i < 8; i++) {
    sh("uiautomator dump /sdcard/ui.xml"); const x = sh("cat /sdcard/ui.xml");
    const m = x.match(new RegExp(`text="(?:${words})"[^<>]*bounds="\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]"`, "i"));
    if (m) { sh(`input tap ${(+m[1] + +m[3]) / 2 | 0} ${(+m[2] + +m[4]) / 2 | 0}`); await sleep(900); return true; }
    await sleep(700);
  }
  return false;
}
// How much of the screen is the school's green, at its most, while the app opens. Its tiles are green too (a third of the
// screen or so), but there's no splash screen: it never fills it.
function greenest(name) {
  const W = 90, H = 200, all = execFileSync("ffmpeg", ["-loglevel", "error", "-i", `film/own-${name}.mp4`, "-vf", `fps=20,scale=${W}:${H}`, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { maxBuffer: 1 << 28 });
  let most = 0;
  for (let f = 0; f + W * H * 3 <= all.length; f += W * H * 3) {
    let n = 0;
    for (let i = f; i < f + W * H * 3; i += 3) if (Math.abs(all[i] - 0x29) < 26 && Math.abs(all[i + 1] - 0x61) < 26 && all[i + 2] < 45) n++;
    most = Math.max(most, n / W / H);
  }
  return most;
}
const noSplash = name => { const g = greenest(name); check(g < 0.6, "no full-screen logo while it opens", `green on ${Math.round(g * 100)}% of the screen`); say(`     at most ${Math.round(g * 100)}% green`); };
async function film(name, start) {
  const rec = spawn(ADB, ["shell", "screenrecord", "--time-limit", "9", "--bit-rate", "12000000", "/sdcard/f.mp4"], { stdio: "ignore" }); const over = new Promise(r => rec.on("exit", r));
  await sleep(1200); start(); await over; await sleep(500); adb("pull", "/sdcard/f.mp4", `film/own-${name}.mp4`); shot(name + "-end");
  try { execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-i", `film/own-${name}.mp4`, "-vf", "fps=20,mpdecimate=hi=200:lo=100:frac=0.05,scale=150:-1,tile=16x4", "-frames:v", "1", "-fps_mode", "vfr", `film/own-${name}-frames.png`]); } catch (e) { say("     no frames: " + String(e.stderr || e.message).slice(0, 200)); }
}
const part = async (name, f) => { try { await f(); } catch (e) { say(`FAIL ${name}: ${String(e && e.message).slice(0, 300)}`); shot("trouble-" + name.replace(/\W+/g, "-")); } };

sh("cmd alarm set-timezone America/Denver"); sh("settings put global auto_time 0"); sh("settings put global hide_error_dialogs 1"); /* a slow test phone: "Pixel Launcher isn't responding" over everything */ sh("settings put system accelerometer_rotation 0"); sh("cmd uimode night yes"); await sleep(1500);
say("     the phone: " + sh("cmd uimode night").trim() + ", Android " + sh("getprop ro.build.version.release").trim());
await part("first opening", async () => {
  sh("am force-stop com.android.chrome");
  await film("1-first", () => open());
  noSplash("1-first");
  check(await page(), "the app has a page of its own");
  check(await until(SEEN("#pick .sch")), "a new family finds its school first");
  const s = JSON.parse(await run(`JSON.stringify({ua:/BigSkyLunch\\//.test(navigator.userAgent),app:!!window.BigSkyApp,front:document.documentElement.classList.contains("front"),wide:innerWidth,scr:screen.width,dark:matchMedia("(prefers-color-scheme: dark)").matches,at:location.href})`));
  check(s.app && s.ua && !s.front && s.wide === s.scr && s.dark, "it knows it's the app, full size, dark like the phone", JSON.stringify(s));
  const own = JSON.parse(await run(`navigator.serviceWorker.getRegistrations().then(a=>JSON.stringify({time:!!document.getElementById("reminder-at"),front:!!document.getElementById("front"),worker:a.length,font:document.fonts.check("900 20px Roboto"),logo:document.querySelector("img[src='img/hawks-logo.png']")?.naturalWidth}))`));
  check(own.time && !own.front && !own.worker && own.font && own.logo > 700, "its screens are the ones inside the app: no front page in them, nothing installed from the site", JSON.stringify(own));
  const on = sh("uiautomator dump /sdcard/ui.xml; cat /sdcard/ui.xml"); check(front() === PKG && !/ActivityRecord\{[^}]*com\.android\.chrome/.test(sh("dumpsys activity activities")) && !/Running in Chrome|package="com\.android\.chrome"/.test(on) && /package="app\.netlify/.test(on), "no Chrome on the screen or behind it, and no 'Running in Chrome'", front());
});
await part("picking", async () => {
  await tap("#pick .sch"); await tap("#pick-show");
  check(await until(SEEN(".g > .dt")), "the menu opens after picking"); await sleep(2500); shot("2-menu");
  check(!(await run(SEEN("#install"))) && !(await run(SEEN("#install-again"))), "no 'Add to your home screen' inside the app");
});
await part("reminder", async () => {
  await tap('[data-view="settings"]'); await sleep(900);
  check(await until(SEEN("#reminder")), "the reminder is in Settings"); shot("3-settings");
  await tap("#reminder-go"); shot("4-asks"); check(await press("Allow"), "the phone asks to allow notifications");
  check((await until(`document.getElementById("reminder-status").textContent.startsWith("Done")`, 8)), "it says it's on", await run(`document.getElementById("reminder-status").textContent`)); shot("5-on");
  check(/title=String \(Reminder is on\)/.test(sh("dumpsys notification --noredact")), "the 'reminder is on' message shows");
  check(/twa\.REMIND/.test(sh("dumpsys alarm")), "the alarm is set");
  await tap("#reminder-at"); await sleep(1500); shot("5b-clock"); check(await press("Set|OK"), "a tap on the time opens the phone's own clock"); await sleep(800);
  check((await run(STATUS)) === "Done. 7:30 PM on school nights.", "the same time as before", await run(STATUS));
  await pick("18:45", "Done. 6:45 PM on school nights."); shot("5c-time");
});
await part("back and links", async () => {
  const t = await run("performance.timeOrigin");
  await tap("[data-choose]"); check(await until(SEEN("#pick")), "Choose schools opens"); sh("input keyevent BACK"); await sleep(1200);
  check(!(await run(SEEN("#pick"))) && front() === PKG, "Back closes it and stays in the app", front());
  sh("input keyevent BACK"); await sleep(1500); check(front() !== PKG, "Back again leaves the app", front());
  open(); await sleep(1500); check(front() === PKG && (await run("performance.timeOrigin")) === t, "it comes back as it was, without starting over");
  await tap('a[href="privacy/"]'); await page(); check(await until(`location.pathname==="/privacy/"`), "Privacy opens inside the app"); shot("6-privacy");
  await tap('a[href*="netlify.com/privacy"]'); await sleep(3500); check(front() !== PKG, "another website opens in the browser, not in the app", front());
  open(); await sleep(1500); sh("input keyevent BACK"); await sleep(2500); await page(); check(await until(SEEN(".g > .dt")) || await until(SEEN("#reminder")), "Back from Privacy shows the menu");
});
await part("light and turning", async () => {
  await tap('[data-view="day"]'); sh("cmd uimode night no"); await sleep(2500); shot("7-light");
  check(await run(`!matchMedia("(prefers-color-scheme: dark)").matches`), "light when the phone turns light");
  sh("settings put system user_rotation 1"); await sleep(2500); shot("8-turned"); check(await run("innerWidth>innerHeight"), "turns with the phone"); sh("settings put system user_rotation 0"); await sleep(1500);
  sh("settings put system font_scale 1.3"); await sleep(2000); shot("9-large-letters"); check(await run("innerWidth===screen.width&&document.documentElement.scrollWidth<=innerWidth+1"), "still fits with the phone's large letters"); sh("settings put system font_scale 1.0"); await sleep(1000);
});
await part("closed and opened again", async () => {
  sh(`am force-stop ${PKG}`); await sleep(800); check(!/twa\.REMIND/.test(sh("dumpsys alarm | grep -A3 'Pending alarm'")), "(a forced stop drops the alarm)");
  await film("10-again", () => open()); await page(); check(await until(SEEN(".g > .dt")), "opens right on the family's menu");
  noSplash("10-again");
  check(/twa\.REMIND/.test(sh("dumpsys alarm")), "and the reminder's alarm is back");
  await film("11-light-again", () => { sh(`am force-stop ${PKG}`); open(); });
  noSplash("11-light-again");
  for (const [url, what] of [["https://hawkslunch.netlify.app/?school=hellgate", "a link to the first address"], ["https://bigskylunch.com/", "a link to bigskylunch.com"], ["https://example.com/", "somebody else's address"]]) {
    open(url); await sleep(2500); await page(); check(await until(`location.origin==="https://bigskylunch.com"&&${SEEN(".g > .dt")}&&!document.documentElement.classList.contains("front")`), what + " opens the menu", await run("location.href"));
  }
});
await part("the time they picked", async () => {
  const menu = await (await fetch("https://bigskylunch.com/data/menu.json")).json(), want = reminderFor(menu, "2027-01-04");
  sh("input keyevent HOME"); sh("cmd notification set_dnd off"); sh("date 010418442027.30"); await sleep(1000); say("     the phone's clock: " + sh("date").trim());
  let got = ""; for (let i = 0; i < 24 && !got; i++) { await sleep(5000); got = (sh("dumpsys notification --noredact").match(/android\.title=String \((Tomorrow: [^)\n]*)\)/) || [])[1] || ""; }
  check(want && got === want.title, "the reminder comes at 6:45 PM, the time they picked", `wanted "${want && want.title}", got "${got}" at ${sh("date").trim()}`);
  sh("cmd statusbar expand-notifications"); await sleep(1800); shot("12-reminder"); check(await press('Tomorrow: [^"]*'), "tapping it"); await sleep(3000); check(front() === PKG, "opens the app", front()); shot("12b-tapped"); sh("cmd statusbar collapse");
  // A morning time: about today.
  await page(); await tap('[data-view="settings"]'); await pick("06:45", "Done. 6:45 AM on school days.");
  sh("input keyevent HOME"); sh("date 010506442027.30"); await sleep(1000); got = "";
  for (let i = 0; i < 24 && !got; i++) { await sleep(5000); got = (sh("dumpsys notification --noredact").match(/android\.title=String \((Today: [^)\n]*)\)/) || [])[1] || ""; }
  check(want && got === want.title.replace("Tomorrow", "Today"), "in the morning it's about today", `got "${got}" at ${sh("date").trim()}`); sh("cmd statusbar expand-notifications"); await sleep(1800); shot("12c-morning"); sh("cmd statusbar collapse"); await sleep(800);
  const said = sh("dumpsys notification --noredact").match(/android\.title=String \(To(day|morrow): /g) || []; check(new Set(said).size === 1, "the evening's message made way for it", said.join());
  open(); await sleep(1500); await run(`document.getElementById("reminder-go").click()`); check(await until(`${STATUS}==="Reminder off."`, 6), "off again", await run(STATUS)); await sleep(500); check(!/twa\.REMIND/.test(sh("dumpsys alarm | sed -n '/Pending alarm/,/Past-due/p'")), "and no alarm is left");
});
await part("no connection", async () => {
  await line(false); sh(`am force-stop ${PKG}`); await film("13-offline", () => open()); await page();
  noSplash("13-offline");
  check((await run(REACH)) === false, "(the phone really has no connection)");
  check(await until(SEEN(".g > .dt") + "&&" + SEEN(".g > .lo"), 20), "without a connection it opens on the saved menu");
  await tap('[data-view="week"]'); shot("13b-week"); check((await run(`document.getElementById("g").innerText`)).length > 200, "with the week's food in it");
  await tap('[data-view="settings"]'); await tap('a[href="privacy/"]'); await sleep(2500); shot("13c-privacy"); check(await press("Try again"), "Privacy says there's no connection");
  sh("input keyevent BACK"); await sleep(2000); await page(); check(await until(SEEN("#reminder") + "||" + SEEN(".g > .dt")), "Back goes to the app again"); shot("13d-back");
  sh(`pm clear ${PKG}`); await film("14-new-and-offline", () => open()); await page();
  check(await until(SEEN("#pick .sch"), 20), "a new phone without a connection opens too, on Find your school");
  await tap("#pick .sch"); await tap("#pick-show"); await sleep(1500); shot("14b-no-menu"); check(await until(SEEN("[data-retry]")), "and says it couldn't load the menu");
  await line(true); await until(REACH, 20); if (await run(SEEN("[data-retry]"))) await tap("[data-retry]"); await sleep(3000); await page();
  if (!(await until(SEEN(".g > .lo") + "&&!document.querySelector('[data-retry]')", 6))) { await until(SEEN("#pick .sch")); await tap("#pick .sch"); await tap("#pick-show"); }
  check(await until(SEEN(".g > .lo") + "&&!document.querySelector('[data-retry]')", 15), "works once it's back"); shot("15-back-online");
});
// A second school, if there is one in the app: its logo and menu come from the internet, and are there without it later.
await part("two schools", async () => {
  await tap('[data-view="settings"]'); await tap("[data-choose]"); await until(SEEN("#pick .sch"));
  const other = await run(`(document.querySelector('#pick .sch:not([data-pick="hellgate"])')||{getAttribute(){return ""}}).getAttribute("data-pick")`); if (!other) return say("     only one school in the app: nothing to try");
  await tap(`#pick .sch[data-pick="${other}"]`); await tap("#pick-show"); await sleep(3500); await tap('[data-view="day"]'); await tap(`[data-school="${other}"]`); await sleep(2500); shot("16-two");
  await line(false); sh(`am force-stop ${PKG}`); open(); await sleep(7000); await page(); await until(SEEN(".g > .lo"), 20); await sleep(1500); shot("17-two-offline");
  const logos = JSON.parse(await run(`JSON.stringify([...document.querySelectorAll(".g img")].filter(i=>i.getBoundingClientRect().height>0).map(i=>[i.getAttribute("src"),i.naturalWidth]))`));
  check(logos.length > 1 && logos.every(l => l[1] > 0), "both schools' logos are there without a connection", JSON.stringify(logos)); await line(true);
});
process.exit(0);
