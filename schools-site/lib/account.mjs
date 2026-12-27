// Signing in to the add-a-school site. There is one account: a password and a 6-digit code from an authenticator app.
// Everything is passed in (the store, the time), so the tests can use stand-ins. Node built-ins only.
//
// Keys in the store "account":
//   account.json      the password's scrypt hash, the authenticator's secret, the last code used
//   setup.json        a sign-up that is waiting for its first code (15 minutes)
//   session/<hash>    who is signed in (only a hash of the cookie, 12 hours)
//   tries/<hash>      wrong attempts per internet address (15 minutes)
import crypto from "node:crypto";
import { promisify } from "node:util";

const scrypt = promisify(crypto.scrypt), COST = { N: 32768, r: 8, p: 1, maxmem: 96 * 1024 * 1024 };
const MIN = 60 * 1000, HOUR = 60 * MIN;
export const SESSION_HOURS = 12, MAX_TRIES = 5, WAIT_MINUTES = 15, MIN_PASSWORD = 12;
export const COOKIE = "__Host-schools";

const sha = s => crypto.createHash("sha256").update(s).digest("hex");
const equal = (a, b) => crypto.timingSafeEqual(crypto.createHash("sha256").update(String(a)).digest(), crypto.createHash("sha256").update(String(b)).digest());
const read = async (store, key) => { const t = await store.get(key, { type: "text" }); return t ? JSON.parse(t) : null; };
const write = (store, key, v) => store.set(key, JSON.stringify(v));
const no = (status, message) => ({ ok: false, status, message });

async function hashPassword(password, salt = crypto.randomBytes(16)) {
  return { salt: salt.toString("base64url"), hash: (await scrypt(password.normalize("NFKC"), salt, 32, COST)).toString("base64url") };
}
async function passwordFits(password, saved) {
  const h = await hashPassword(password, Buffer.from(saved.salt, "base64url"));
  return equal(h.hash, saved.hash);
}

// ---------- the 6-digit codes (RFC 6238: SHA-1, 30 seconds, what every authenticator app does) ----------
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export function base32(buf) {
  let bits = "", out = "";
  for (const b of buf) bits += b.toString(2).padStart(8, "0");
  for (let i = 0; i < bits.length; i += 5) out += B32[parseInt(bits.slice(i, i + 5).padEnd(5, "0"), 2)];
  return out;
}
export function codeAt(secret, step) {
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(step));
  const h = crypto.createHmac("sha1", Buffer.from(secret, "base64url")).update(msg).digest(), at = h[19] & 15;
  return String((h.readUInt32BE(at) & 0x7fffffff) % 1e6).padStart(6, "0");
}
// The time step a code belongs to (now, or 30 seconds either way), or null. A code works once: only steps after "last".
export function codeStep(secret, code, now, last = 0) {
  if (typeof code !== "string" || !/^\d{6}$/.test(code)) return null;
  const at = Math.floor(now / 30000);
  let found = null;
  for (const step of [at - 1, at, at + 1]) if (equal(codeAt(secret, step), code) && step > last) found = step;
  return found;
}

// ---------- too many wrong attempts ----------
async function mayTry(store, ip, now) {
  const t = await read(store, "tries/" + sha(ip));
  return !t || t.until < now || t.count < MAX_TRIES;
}
async function wrong(store, ip, now) {
  const key = "tries/" + sha(ip), t = await read(store, key);
  await write(store, key, { count: t && t.until >= now ? t.count + 1 : 1, until: now + WAIT_MINUTES * MIN });
}
const WAIT = no(429, `Too many wrong tries. Wait ${WAIT_MINUTES} minutes and try again.`);

// ---------- setting up: once, with the setup code from Netlify's settings ----------
// A setup code works for one account. Lost the phone with the authenticator? Put a new SETUP_CODE in Netlify's settings and
// set up again; the schools stay as they are.
const setupOpen = (account, expected) => typeof expected === "string" && expected.length >= 16 && (!account || account.setup !== sha(expected));
export async function needsSetup(store, expected) {
  const account = await read(store, "account.json");
  return { account: !!account, open: setupOpen(account, expected) };
}
export async function setupStart({ store, ip, setupCode, expected, password, now = Date.now() }) {
  if (!(await mayTry(store, ip, now))) return WAIT;
  const account = await read(store, "account.json");
  if (!setupOpen(account, expected)) return no(403, account ? "This site is already set up. Sign in instead." : "No setup code is set in Netlify yet.");
  if (typeof setupCode !== "string" || !equal(setupCode.trim(), expected)) { await wrong(store, ip, now); return no(403, "That setup code isn't right."); }
  if (typeof password !== "string" || password.length < MIN_PASSWORD || password.length > 200) return no(400, `Use a password with at least ${MIN_PASSWORD} letters, numbers or signs.`);
  const secret = crypto.randomBytes(20);
  await write(store, "setup.json", { ...(await hashPassword(password)), secret: secret.toString("base64url"), setup: sha(expected), until: now + 15 * MIN });
  return { ok: true, status: 200, secret: base32(secret) };
}
export async function setupFinish({ store, ip, setupCode, expected, code, now = Date.now() }) {
  if (!(await mayTry(store, ip, now))) return WAIT;
  const waiting = await read(store, "setup.json"), account = await read(store, "account.json");
  if (!setupOpen(account, expected) || !waiting || waiting.until < now || waiting.setup !== sha(expected)) return no(403, "That took too long. Start the setup again.");
  if (typeof setupCode !== "string" || !equal(setupCode.trim(), expected)) { await wrong(store, ip, now); return no(403, "That setup code isn't right."); }
  const step = codeStep(waiting.secret, code, now);
  if (step === null) { await wrong(store, ip, now); return no(403, "That code isn't right. Use the newest one in the app."); }
  await signOutEverywhere(store);
  await write(store, "account.json", { salt: waiting.salt, hash: waiting.hash, secret: waiting.secret, setup: waiting.setup, last: step, since: new Date(now).toISOString() });
  await store.delete("setup.json");
  return { ok: true, status: 200, token: await newSession(store, now) };
}

// ---------- signing in and out ----------
export async function signIn({ store, ip, password, code, now = Date.now() }) {
  if (!(await mayTry(store, ip, now))) return WAIT;
  const account = await read(store, "account.json");
  if (!account) return no(403, "This site isn't set up yet.");
  // Both are always checked, and the answer never says which one was wrong.
  const right = typeof password === "string" && password.length <= 200 && await passwordFits(password, account);
  const step = codeStep(account.secret, code, now, account.last);
  if (!right || step === null) { await wrong(store, ip, now); return no(403, "That password or code isn't right."); }
  await write(store, "account.json", { ...account, last: step });
  await store.delete("tries/" + sha(ip));
  return { ok: true, status: 200, token: await newSession(store, now) };
}
async function newSession(store, now) {
  const { blobs } = await store.list({ prefix: "session/" });
  for (const b of blobs) if (b.key.startsWith("session/")) { const s = await read(store, b.key); if (!s || s.until < now) await store.delete(b.key); }
  const token = crypto.randomBytes(32).toString("base64url");
  await write(store, "session/" + sha(token), { until: now + SESSION_HOURS * HOUR });
  return token;
}
export const tokenFrom = cookies => { const m = new RegExp(`(?:^|;\\s*)${COOKIE}=([A-Za-z0-9_-]{43})(?:;|$)`).exec(cookies || ""); return m ? m[1] : null; };
export async function signedIn({ store, token, now = Date.now() }) {
  if (!token) return false;
  const s = await read(store, "session/" + sha(token));
  return !!s && s.until > now;
}
export async function signOut({ store, token }) { if (token) await store.delete("session/" + sha(token)); }
export async function signOutEverywhere(store) {
  for (const b of (await store.list({ prefix: "session/" })).blobs) if (b.key.startsWith("session/")) await store.delete(b.key);
}
export const cookie = token => `${COOKIE}=${token}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${SESSION_HOURS * 3600}`;
export const NO_COOKIE = `${COOKIE}=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0`;
