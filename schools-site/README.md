# The add-a-school site

A private site for one person: add a school (name, town, logo, two colors, meals) and switch it on. The app has it right
away. It is its own Netlify site, apart from the app's site, and it keeps its own records.

## Putting it on Netlify (once)

1. Make a new Netlify site from this folder (`schools-site/`). Its settings are in `schools-site/netlify.toml`.
2. In that site's settings, add `SETUP_CODE`: a long, random text nobody else knows (at least 16 characters).
3. On the **app's** site, add `SCHOOLS_SITE`: the new site's address, like `https://something.netlify.app`. Deploy both.
4. Open the new site. Type the setup code, choose a password, and scan the code with an authenticator app.

| Setting | On which site | What it's for |
| --- | --- | --- |
| `SETUP_CODE` | this one | Setting up the sign-in. A new code means setting it up again; the schools stay. |
| `APP_SITE` | this one | The app's address, only if it isn't `https://hawkslunch.netlify.app` |
| `SCHOOLS_SITE` | the app's | Where the app gets its schools. Without it, the app has only Hellgate. |

Lost the phone or the password? Change `SETUP_CODE` in Netlify, deploy again, and set up a new sign-in.

## Adding a school

1. **Add a school**: name, town, main color, highlight color, logo, meals. The phone beside the form shows how it looks.
2. **Save**. A new school is off: families don't see it.
3. **Switch it on** when it has paid. It's in the app at once, and stays until it's switched off.

The **short name** (like `pine-ridge`) ties the school to its menus. It has to be the same in the menu planner, and it can't
be changed later. Until a menu arrives, the app says "Menu not posted yet".

## How it works

- `web/` is the page, `netlify/functions/api.mjs` what it talks to (only when signed in), `lib/` the rules.
- `GET /public/schools.json` and `/public/logos/…` hand the schools that are on to the app's site. Nothing else is public.
- After each change this site tells the app's site (`POST /api/schools-changed`), which then fetches the list again and
  keeps its own copy. No password passes between them, and the app goes on working if this site is down. The app's site
  also looks by itself at noon and 7 PM.
- What a school may hold is in `../menu/schools.mjs`, used by both sites.

## Trying it on this computer

`npm run try-it` starts both sites with empty storage. `SAMPLES=1 npm run try-it` adds a few made-up schools. Checks: `npm test`.
