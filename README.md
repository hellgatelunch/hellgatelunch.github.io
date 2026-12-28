# Big Sky Lunch

(Called Hawks Lunch until December 2026. The web address, the store IDs and the file names still say so.)

Breakfast, middle school Breakfast @ Break and lunch at Hellgate Elementary K-8 (Hawks), straight from the school's own monthly menus.

- **The website: <https://bigskylunch.com/>.** Open it on any phone or computer. On iPhone, tap Share → *Add to Home Screen*; on Android, tap *Install*. It opens like an app and works offline. No setup.
- **Your phone's calendar.** On the website, *Get it in your calendar* adds each school day's lunch to your calendar (and its widgets).
- **The iPhone widget** (below). A home-screen widget with the next school day's breakfast and lunch.

To spread the word, use the [printable flyer with a QR code](https://bigskylunch.com/flyer.html) (not linked from the app itself).

## The iPhone widget

A home-screen widget that shows the next school day's **breakfast and lunch**. Tap it to open the full week on the website.

- Before 2 PM it shows today. After 2 PM it switches to the next school day, skipping weekends and days off.
- New months appear on their own when the school posts them. There's nothing to tap or reload.
- It keeps the last menu on the phone, so it still works without a connection.
- Small or medium size. The medium size also shows the sides.

It runs in **Scriptable**, a free app that lets you make your own widgets. You set it up once.

### Set it up (about 5 minutes)

#### 1. Install Scriptable
Get **Scriptable** (by Simon B. Støvring) from the App Store. It's free.

#### 2. Add the script
1. Open Scriptable and tap **+** in the top-right corner.
2. Tap the title at the top ("Untitled Script") and rename it **Hawks Lunch**.
3. Copy all of the code in [`hellgate-lunch.js`](hellgate-lunch.js), from `// Hawks Lunch` to the last line, and paste it into the script. **If you have the old version, replace all of it.**
4. Tap **Done**.
5. To check it, tap the script once in Scriptable. A preview of the widget opens. Close it when you're done looking.

#### 3. Put the widget on your home screen
1. Long-press an empty spot on the home screen until the apps jiggle.
2. Tap **Edit** in the top-left corner, then **Add Widget**. On older iOS versions, tap **+** instead.
3. Search for **Scriptable**, pick the small square (or the medium) size, and tap **Add Widget**.
4. While the apps are still jiggling, tap the new widget. If it doesn't open its settings, long-press it and choose **Edit Widget**.
5. Set:
   - **Script:** Hawks Lunch
   - **When Interacting:** Open URL, with the URL `https://bigskylunch.com/`
   - **Parameter:** leave empty for breakfast and lunch. Or type `lunch`, `breakfast`, `all` (adds the middle school break), or a mix like `breakfast, break`.
6. Tap outside the panel, then tap **Done**.

The widget fills in within a few seconds.

**Updating from the old widget** (the one that said "Tap to load the December menu"): replace the script's code as in step 2.3, then long-press the widget › **Edit Widget** and change **When Interacting** to **Open URL** as above. The old widget's saved pictures are cleaned up on its own.

## Calendar

On the website, **Get it in your calendar**:

- **iPhone:** tap **iPhone**, then **Subscribe**.
- **Android / Google:** Google only lets you add a calendar from a computer.
  1. On a computer signed in to Google, go to **bigskylunch.com/google** and click **Add**.
  2. On the Android phone, open the **Google Calendar** app › **☰** › **Settings**. Under the account (tap **Show more** if needed), tap **Hawks Lunch** and turn on **Sync**. Calendars added from a computer start with sync off. Calendars subscribed before the rename are called **Hellgate Lunch** (or show the web address).
  3. Back in **☰**, make sure the calendar is ticked, then tap **Refresh**.
- **Samsung Calendar, Outlook, others:** add `https://bigskylunch.com/calendar.ics` as a subscribed calendar ("from URL").

Each school day gets an all-day event titled with lunch ("Lunch: Cheeseburger"), with breakfast, break and lunch in the notes. Days off get no event. It refreshes on its own.

---

## How it works (for whoever maintains this)

`web/` is a static site published on Netlify (`npm run deploy`). Netlify reads the school's menu itself twice a day, at noon and 7 PM Montana time (`netlify/functions/refresh-menu.mjs`, `menu/site-store.mjs`) and keeps the result in Netlify Blobs. The same reader runs locally with `node menu/build.mjs`:

1. `menu/build.mjs` reads the school's menu page and finds the monthly **lunch** and **breakfast** PDFs.
2. For each new month, it finds the calendar's day boxes (grid code in `lib/school-menu.js`) and reads the words in each box from the PDF's text layer (`menu/pdf-text.mjs`, pdf.js).
3. It writes `web/data/menu.json` (the one menu file the website and the widget read) and `web/calendar.ics` (`menu/calendar.mjs`).
4. Locally, commit what changed as a backup. (The GitHub Action that used to do this every 6 hours is turned off; it runs only by hand.)

Details:

- **Finding the menu.** The school's page (Finalsite) doesn't link to the menus. It shows each PDF as an `<img>` with an empty `src`, with the file's addresses URL-encoded in `data-image-sizes`. `lib/school-menu.js` reads those and picks files by name and month (`NovemberLUNCH2026docx.pdf`, `November2026BREAKFASTdocx.pdf`).
- **Getting a picture of the page.** Finalsite serves the original PDF at `…/images/v<version>/…/File.pdf`. With `f_auto,q_auto/` before the version and `Accept: image/png`, it serves a 1650 px PNG of page 1, which is used to find the grid.
- **Re-uploads.** The file address includes Finalsite's version stamp, so a corrected re-upload gets read again.
- **Scanned menus.** If a menu's words can't be read, that day falls back to a see-through picture of the school's box, drawn in the text color. The Action logs a notice.
- **Breakfast @ Break** isn't a monthly calendar: the school posts one sheet for the year, with two weekly menus that alternate by month. It's typed into `menu/break.json`. If the school posts a different sheet, the Action warns and the site links to the new one; update `menu/break.json` from it (including its `source`).
- **Typed-in days.** `MENU` at the top of `lib/school-menu.js` holds November 2026 lunch, typed in. Those days take priority and double as a test: the words read from the PDF must match them.

The website:

- Before 2 PM (Montana time) the top card shows today's meals; after 2 PM, the next school day. Below it is the week, with arrows (or ← →) to flip weeks.
- Colors are Hawks green `#29610B` and gold `#FCD52D`. Each meal has one color and icon everywhere: gold with a halved egg for breakfast, slate blue with an apple for Breakfast @ Break, green with a fork and knife for lunch. The meal toggles are equal tiles: food icon on top, meal name below.
- The meal toggles (Breakfast / Break / Lunch tiles) hide meals a family doesn't need. A **heart** on every meal marks a kid's favorite foods (remembered per food, so it shows again whenever that food comes back). Each school day's lunch has a **School | Home** switch, and the week ends with two color-coded counts: School (green) and Home (gold). All of it is stored only in that phone's browser (the app asks the browser to keep it).
- **Reminder**: parents can turn on a notification with tomorrow's lunch and breakfast, at 7:30 PM on school nights. In the iPhone and Android apps they can pick another time; before 2 PM it's about that day's lunch. On the website it's always 7:30 PM. The iPhone and Android apps set it on the phone itself (`Reminder.swift`, `Reminder.java`: the words come from `test/reminder-cases.json`). On the website it's a push message: on iPhone from a home-screen icon (iOS 16.4+), on Android in Chrome. Turning it on sends a "reminder is on" notification right away. Netlify stores only each phone's anonymous push address (`reminders` Blobs store), deleted when the parent turns it off or the phone stops accepting it. Sent by `netlify/functions/send-reminders.mjs` (runs 01:30 and 02:30 UTC; sends from whichever is 7:30 PM in Montana); sign-up is `netlify/functions/reminder-signup.mjs` at `/api/reminder`; logic and checks in `menu/reminder.mjs`. The private sending key is the `VAPID_PRIVATE_KEY` environment variable in Netlify's settings (the public half is in `menu/vapid-public.mjs` and `web/app.js`).
- `web/sw.js` (service worker) keeps the last menu so the app opens offline. Bump its `VERSION` when the app's own files change.
- Logo and icons: `node tools/make-icons.mjs` draws them all (website, Android, iPhone) from the school's high-resolution logo, `assets/hawks-logo.png`, including the Android "maskable" icons, with the logo sized to survive Android's circle/squircle crop. QR code: `node tools/make-qr.mjs`.
- To force a refresh: the repository's **Actions** tab → *Refresh menu and publish site* → **Run workflow**. Publishing waits a moment and retries once if GitHub briefly can't find the uploaded site ("artifact not found"). If a run still fails that way, start a new run rather than re-running the failed one.
- GitHub pauses scheduled Actions after 60 days without activity. Menu updates commit to the repository, so this shouldn't happen during the school year. After summer break, re-enable it from the Actions tab if needed.

### Where the menus come from

Schools and menus come from the school menu planner, a separate website where a school's staff build a month and press Publish.

- `menu/planner.mjs` reads it, on this site's server only. It only reads, with the planner's publishable key (made to be public). A secret key is refused.
- It makes the files the apps have always read (`/data/schools.json`, `menu.json`, `calendar.ics`), so both apps, the widgets, the reminders and the calendar all follow, and older versions of the apps too.
- Hellgate: a month published in the planner takes that meal's place for that month. Until then the menu read from the school's own website stays.
- If the planner can't be reached, the last published menus stay (kept in Netlify Blobs under `planner/`).
- A published month is in the apps within about two minutes, the next time they look: when opened, when they come back to the front, and when pulled down.
- The site setting `PLANNER=off` switches all of this off.
- To try it: `node tools/try-it.mjs` runs the app with a pretend planner, `PLANNER=live node tools/try-it.mjs` with the real one (reading only).

### Security

Nobody can change the menu from the website: it's static files with no logins, forms or server. Ratings and meal choices live only in each phone's browser. The menu changes only when the school's own PDFs change or someone with write access to this repository pushes.

- **The rules live in one place.** `menu/schema.mjs` says which addresses may be fetched, which files may be handed over, what a real date and a day-picture name are, and what counts as plain menu text. `web/app.js` keeps a copy of the picture rule, and a test fails if the two differ.
- **The build trusts nothing it reads.** `menu/build.mjs` only fetches `https://` files from the school's site and its file host (`resources.finalsite.net`): at most 20 per run, 60 s each, with a 30 MB cap counted after decompression. pdf.js runs with its script features off. Every string it writes is normalized (NFC), and invisible, direction-changing and control characters are removed.
- **Least-privilege Action.** The job that reads the school's files can't push or publish and keeps no GitHub token. It hands over plain files, never a patch. The publishing job:
  - refuses any file not on the allow-list (menu.json, calendar.ics, date-named PNGs), plus links and folders;
  - checks every field with `menu/accept.mjs` and `menu/check.mjs`, running with an empty environment. Text must be short and plain, dates real, links on the school's sites only, pictures plain PNGs (chunk by chunk, CRCs checked), and the calendar exactly what menu.json says;
  - commits, retrying on top of any newer push.

  Its token is never written to disk; only the push step sees it. A third job publishes. Actions are pinned to exact commits. If any check fails, nothing is committed or published, and the site keeps the previous menu.
- **The pages.** Every page has a Content-Security-Policy (own scripts only, no inline scripts). The app escapes all menu text, refuses JSON keys like `__proto__`, accepts only date-named pictures, and only links to the school's own https addresses.
- **No spoof links.** The preview switches below work only on a copy served from `localhost` / `127.0.0.1`, so nobody can send a link that shows another day's menu as "Today".
- **Never rename, transfer or delete the `hellgatelunch` organization or this repository.** Installed apps, iPhone widgets and calendar subscriptions all point at `hellgatelunch.github.io`. If that name were ever given up, anyone could register it and serve their own "menu" to every family. The organization's GitHub ID is `354728507`: if the name ever stops resolving to that ID, treat it as compromised.

Preview switches (on a local copy only): `?now=2026-11-24T15:00` pretends it's another time; `?pictures` ignores the typed-in days.

### Tests (on a computer, not the phone)

```bash
npm install
```

```bash
npm test
```

The tests run against saved copies of the school's real page and November 2026 menus (`test/fixtures/`). They cover finding the menus, cutting the grid, reading the words, the calendar feed, and the iPhone widget. The widget is run start to finish in a stand-in for Scriptable, to check what it draws and that it works offline.

To rebuild the menu data by hand (`--force` re-reads months that are already done):

```bash
node menu/build.mjs
```

To preview the website:

```bash
python -m http.server 8788 --directory web
```

### Menu calendars with dropdowns (for the kitchen)

`python tools/make-menu-calendar.py 2027-02 lunch` (or `breakfast`) writes `menu-calendars/2027-02 Lunch.docx`: the month's calendar in the school's layout with the dates filled in, and dropdowns in each school day's box (Main, then Sides). Pick a food from the list or type a new one; pick "No School" / "Winter Break" in Main for days off. Then save as PDF and post it as usual. Slots left alone show faint dots, which the app ignores. Foods come from `tools/foods.json`; add new ones there and run the script again. Dropdowns work in desktop Word (Windows and Mac).

**Google version:** `python tools/make-menu-sheet.py 2027-02 lunch` writes `menu-calendars/2027-02 Lunch (Google Sheets).xlsx`, the same calendar as a spreadsheet. Upload it to Google Drive, open it, and choose Save as Google Sheets (on a phone: ⋮ › Save as Google Sheets); the dropdowns work after that, not in the uploaded Excel copy. Foods are listed right of the calendar in columns H and I (add new ones at the bottom). Print it with File > Download > PDF. (Google Docs can't take dropdowns from an uploaded file, so the Google version is a Sheet.)

**Google Docs version (dropdown chips, works on phones too):** `node tools/make-google-docs-script.mjs` writes `menu-calendars/Hawks Lunch menu (Google Docs script).js` with the food lists (`tools/foods.json`) filled in. On a computer, paste it into a project at script.google.com, add the "Google Docs API" service, check `SCHOOL_YEAR`, and run `makeSchoolYear`. It creates one Google Doc for the school year with a Lunch tab and a Breakfast tab, each holding a tab per month; every school day has Main and Side chips ("—" = nothing there). Each month tab keeps its own lists ("Add/Edit Options" changes that month only), so to add foods for the whole year, update `tools/foods.json`, rebuild the script and run it again. 50 options per list at most. To post a month: open its tab, File > Download > PDF (Current tab).

## Google Play

The Android app has its screens inside it, like the iPhone app: `android/app/build.gradle` packs the files of `web/` (without the front page) and `Screens.java` serves them to the app's own web view (`LauncherActivity.java`). Only the school list, the menus and the logos come from bigskylunch.com, and the Privacy page. So a change to the screens reaches Android with a new version on Google Play. (Versions up to 1.0.41 still load the screens from the site: keep them there.) It has the widgets and the evening reminder of its own, and talks to the page over `BigSkyApp`. Up to 1.0.41 it was a Trusted Web Activity: Chrome showed it, with a "Running in Chrome" message, and Chrome's settings for the site ("Desktop site") changed the app. Chrome keeps the old reminder after the update, so `OldReminder.java` answers Chrome: it hands over to the app's own reminder, and Chrome drops the old one (`gh workflow run android-opening.yml -f cases='["update"]'` tries that).
Try a change on test phones: `gh workflow run android-opening.yml --ref <branch> -f cases='["own"]'` (`tools/android/app-test.mjs`).
- `store-kit/START HERE.html`: everything both stores ask for, with copy buttons, in order.
- `store-kit/Google Play/` and `store-kit/App Store/`: the pictures to upload. Redraw them with `node tools/store-art.mjs` (run the `ios-store-shots` workflow first for new iPhone pictures, into `tools/store-raw/iphone/`).
- bigskylunch.com is two things, decided by `web/start.js` before anything is drawn: in a browser it's the front page (`web/front.css` and `#front` in `web/index.html`; it's about the app, and doesn't list schools or link to menus), and the menu is at `/?menu` or `/?school=<id>`. The Android app and home screen icons open the menu at the plain address too.
- `web/support/`: the support page (https://bigskylunch.com/support/).
- `web/privacy/`: the privacy policy (https://bigskylunch.com/privacy/).
- After the first upload, copy the app signing key's SHA-256 from Play Console › Setup › App signing and run `node tools/make-assetlinks.mjs <package id> <SHA-256>`; that writes `web/.well-known/assetlinks.json`, which must be deployed so links to the site open the app.
