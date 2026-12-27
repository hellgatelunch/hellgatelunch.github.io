// The schools themselves: reading, saving, switching on and off, removing. The rules for a record are in menu/schools.mjs.
//
// Keys in the store "schools":  school/<id>.json · logo/<file>
import crypto from "node:crypto";
import { FIRST_LOGO, FIRST_SCHOOL, HELLGATE, LOGO_FILE, LOGO_SIZE, SCHOOL_ID, checkSchool, makeList } from "../../menu/schools.mjs";
import { cleanPng } from "./png.mjs";

const bytes = buf => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length);
const no = (status, message, problems) => ({ ok: false, status, message, problems: problems || null });

// Every school, on or off. Hellgate is there from the start, before anything has been saved.
export async function allSchools(store) {
  const { blobs } = await store.list({ prefix: "school/" });
  const saved = await Promise.all(blobs.filter(b => b.key.startsWith("school/")).map(async b => checkSchool(JSON.parse(await store.get(b.key, { type: "text" }))).school));
  const list = saved.filter(Boolean);
  if (!list.some(s => s.id === FIRST_SCHOOL)) list.push(checkSchool({ ...HELLGATE }).school);
  return list.sort((a, b) => a.name.localeCompare(b.name, "en"));
}
export const publicList = async (store, now) => makeList(await allSchools(store), now);

// Saves a school. isNew: it must not exist yet. logo: a new picture (PNG bytes), or nothing to keep the old one.
export async function saveSchool({ store, record, logo, isNew }) {
  // No short name, no file: everything else that's missing is said along with it.
  if (!record || typeof record !== "object" || typeof record.id !== "string" || !SCHOOL_ID.test(record.id)) {
    const { logo: _, ...problems } = checkSchool(record).problems || {};
    return no(400, "A few things need another look.", logo ? problems : { ...problems, logo: "Add the school's logo." });
  }
  const all = await allSchools(store), old = all.find(s => s.id === record.id);
  if (isNew && old) return no(409, "There is already a school with that short name.", { id: "Another school has this short name." });
  if (!isNew && !old) return no(404, "That school isn't there any more.");
  if (all.some(s => s.id !== record.id && s.name.toLowerCase() === String(record.name).trim().toLowerCase())) return no(409, "Another school has this name.", { name: "Another school has this name." });
  let png = null, file = old ? old.logo : "";
  if (logo) {
    const r = cleanPng(logo, LOGO_SIZE);
    if (r.problem) return no(400, "That logo can't be used.", { logo: r.problem });
    png = r.png;
    file = `${record.id}-${crypto.createHash("sha256").update(png).digest("hex").slice(0, 12)}.png`;
  }
  // On or off only ever changes with its own switch. New schools start off.
  const { school, problems } = checkSchool({ ...record, on: old ? old.on : false, logo: file });
  if (problems) return no(400, "A few things need another look.", problems);
  if (png) await store.set("logo/" + file, bytes(png));
  await store.set(`school/${school.id}.json`, JSON.stringify(school));
  if (old && old.logo !== file && old.logo !== FIRST_LOGO) await store.delete("logo/" + old.logo);
  return { ok: true, status: 200, school };
}

export async function switchSchool({ store, id, on }) {
  const old = (await allSchools(store)).find(s => s.id === id);
  if (!old) return no(404, "That school isn't there any more.");
  const school = { ...old, on: on === true };
  await store.set(`school/${id}.json`, JSON.stringify(school));
  return { ok: true, status: 200, school };
}

export async function removeSchool({ store, id }) {
  const old = (await allSchools(store)).find(s => s.id === id);
  if (!old) return no(404, "That school isn't there any more.");
  if (id === FIRST_SCHOOL) return no(400, "Hellgate can be switched off, not removed: older versions of the app still read its menu.");
  if (old.on) return no(400, "Switch the school off first.");
  await store.delete(`school/${id}.json`);
  await store.delete("logo/" + old.logo);
  return { ok: true, status: 200 };
}

export async function logoBytes({ store, file, onlyOn }) {
  if (!LOGO_FILE.test(file) || file === FIRST_LOGO) return null;
  if (onlyOn && !(await allSchools(store)).some(s => s.on && s.logo === file)) return null;
  const v = await store.get("logo/" + file, { type: "arrayBuffer" });
  return v ? Buffer.from(v) : null;
}
