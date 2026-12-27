// The page's server: signing in (../../lib/account.mjs) and the schools (../../lib/directory.mjs).
// Every change is followed by a call to the app's server, which then comes and copies the new list.
import { getStore } from "@netlify/blobs";
import QRCode from "qrcode";
import * as account from "../../lib/account.mjs";
import { allSchools, logoBytes, removeSchool, saveSchool, switchSchool } from "../../lib/directory.mjs";
import { safeParse } from "../../../menu/schema.mjs";

const HEADERS = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "X-Robots-Tag": "noindex, nofollow", "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'" };
const reply = (status, body, more = {}) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json; charset=utf-8", ...HEADERS, ...more } });
const appSite = () => { try { return new URL(process.env.APP_SITE || "https://hawkslunch.netlify.app").origin; } catch (e) { return null; } };

// Asks the app to come and copy the list. true once the app says it has it.
async function tellApp() {
  try {
    const r = await fetch(appSite() + "/api/schools-changed", { method: "POST", signal: AbortSignal.timeout(20000) });
    return r.ok && (await r.json()).ok === true;
  } catch (e) { return false; }
}

export default async (req, context) => {
  const url = new URL(req.url), path = url.pathname.slice("/api/".length), ip = (context && context.ip) || "?";
  const users = getStore({ name: "account", consistency: "strong" }), store = getStore({ name: "schools", consistency: "strong" });
  const token = account.tokenFrom(req.headers.get("cookie")), expected = process.env.SETUP_CODE;
  let body = {};
  if (req.method === "POST") {
    // Only this site's own page may ask for anything.
    if (req.headers.get("origin") !== url.origin) return reply(403, { message: "Not allowed." });
    if (!/^application\/json\b/.test(req.headers.get("content-type") || "")) return reply(415, { message: "Send JSON." });
    const text = await req.text();
    if (text.length > 3 * 1024 * 1024) return reply(413, { message: "That's too big. Try a smaller logo." });
    try { body = safeParse(text); } catch (e) { return reply(400, { message: "That didn't arrive in one piece. Try again." }); }
    if (!body || typeof body !== "object" || Array.isArray(body)) return reply(400, { message: "That didn't arrive in one piece. Try again." });
  } else if (req.method !== "GET") return reply(405, { message: "Method not allowed." }, { Allow: "GET, POST" });
  const post = req.method === "POST";

  if (!post && path === "me") {
    const setup = await account.needsSetup(users, expected);
    return reply(200, { signedIn: await account.signedIn({ store: users, token }), ...setup });
  }
  if (post && path === "setup") {
    const r = await account.setupStart({ store: users, ip, setupCode: body.setupCode, expected, password: body.password });
    if (!r.ok) return reply(r.status, { message: r.message });
    const link = `otpauth://totp/${encodeURIComponent("Lunch app schools")}?secret=${r.secret}&issuer=${encodeURIComponent("Lunch app")}`;
    return reply(200, { secret: r.secret, qr: await QRCode.toDataURL(link, { margin: 2, width: 440 }) });
  }
  if (post && (path === "setup/finish" || path === "sign-in")) {
    const r = path === "sign-in" ? await account.signIn({ store: users, ip, password: body.password, code: body.code })
      : await account.setupFinish({ store: users, ip, setupCode: body.setupCode, expected, code: body.code });
    return r.ok ? reply(200, { ok: true }, { "Set-Cookie": account.cookie(r.token) }) : reply(r.status, { message: r.message });
  }

  // Everything below is only for the person who signed in.
  if (!(await account.signedIn({ store: users, token }))) return reply(401, { message: "Please sign in again." });
  if (post && path === "sign-out") { await account.signOut({ store: users, token }); return reply(200, { ok: true }, { "Set-Cookie": account.NO_COOKIE }); }
  if (!post && path === "schools") return reply(200, { schools: await allSchools(store), app: appSite() });
  if (!post && path.startsWith("logo/")) {
    const png = await logoBytes({ store, file: path.slice(5) });
    return png ? new Response(png, { headers: { "Content-Type": "image/png", ...HEADERS } }) : reply(404, { message: "No such logo." });
  }
  let r = null;
  if (post && path === "schools/save") {
    const m = typeof body.logo === "string" ? /^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/.exec(body.logo) : null;
    r = await saveSchool({ store, record: body.school, isNew: body.isNew === true, logo: body.logo ? (m ? Buffer.from(m[1], "base64") : Buffer.from("no picture")) : null });
  }
  if (post && path === "schools/switch") r = await switchSchool({ store, id: body.id, on: body.on });
  if (post && path === "schools/remove") r = await removeSchool({ store, id: body.id });
  if (post && path === "schools/send") r = { ok: true, status: 200 }; // "try again" after the app couldn't be reached
  if (!r) return reply(404, { message: "Not found." });
  if (!r.ok) return reply(r.status, { message: r.message, problems: r.problems });
  // A school that is off, before and after, isn't in the app: nothing to tell.
  const live = path === "schools/save" && !r.school.on ? null : path === "schools/remove" ? null : await tellApp();
  return reply(200, { ok: true, school: r.school || null, live, schools: await allSchools(store) });
};

export const config = { path: "/api/*", rateLimit: { windowLimit: 60, windowSize: 60, aggregateBy: ["ip", "domain"] } };
