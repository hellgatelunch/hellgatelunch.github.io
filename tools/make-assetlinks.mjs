// Writes web/.well-known/assetlinks.json for the Google Play app (a Trusted Web Activity), so
// Android trusts the app to show this site full screen, without an address bar.
//
//   node tools/make-assetlinks.mjs <package id> <SHA-256 fingerprint> [more fingerprints...]
//
// Package id: the one chosen in PWABuilder (e.g. app.netlify.hawkslunch).
// Fingerprints: Play Console › Test and release › Setup › App signing:
//   1. "App signing key certificate" SHA-256 (the key Google signs Play downloads with): required.
//   2. "Upload key certificate" SHA-256 (the key in PWABuilder's zip): optional, lets a copy
//      installed straight from PWABuilder's .apk open full screen too.
// Then deploy (npm run deploy) and check https://hawkslunch.netlify.app/.well-known/assetlinks.json
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const [pkg, ...prints] = process.argv.slice(2);
const usage = "usage: node tools/make-assetlinks.mjs <package id> <SHA-256 fingerprint> [more...]";
if (!pkg || !prints.length) throw new Error(usage);
if (!/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/i.test(pkg)) throw new Error("That doesn't look like a package id (e.g. app.netlify.hawkslunch).\n" + usage);
const fps = prints.map(p => {
  const hex = p.replace(/[^0-9a-f]/gi, "").toUpperCase();
  if (hex.length !== 64) throw new Error(`"${p}" isn't a SHA-256 fingerprint (64 hex digits, usually shown as AB:CD:...).`);
  return hex.match(/../g).join(":");
});
const out = path.join(ROOT, "web", ".well-known", "assetlinks.json");
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify([{
  relation: ["delegate_permission/common.handle_all_urls"],
  target: { namespace: "android_app", package_name: pkg, sha256_cert_fingerprints: [...new Set(fps)] },
}], null, 2) + "\n");
console.log("Wrote " + path.relative(ROOT, out) + " for " + pkg + " (" + fps.length + " fingerprint" + (fps.length > 1 ? "s" : "") + ")");
