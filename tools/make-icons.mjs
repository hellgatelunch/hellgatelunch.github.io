// Draws the app icons: the Hawks logo on Hawks green with a gold stripe along the bottom, like the
// header band. Needs web/img/hawks-logo.png (made by tools/make-logo.mjs).
// Also the iPhone app's 1024px App Store icon (ios/HawksLunch/Assets.xcassets), saved without
// transparency (Apple requires an opaque icon).
// And the Android app's splash logo: see-through, so the app's green splash background shows around it.
// Run: node tools/make-icons.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PNG } from "pngjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIR = path.join(ROOT, "web", "icons");
const logo = PNG.sync.read(fs.readFileSync(path.join(ROOT, "web", "img", "hawks-logo.png")));
fs.mkdirSync(DIR, { recursive: true });

const GREEN = [41, 97, 11], GOLD = [252, 213, 45];

// Logo color at a point (source pixels), bilinear, premultiplied alpha. Returns [r*a, g*a, b*a, a] with a in 0..1.
function sample(x, y) {
  const x0 = Math.floor(x - 0.5), y0 = Math.floor(y - 0.5), fx = x - 0.5 - x0, fy = y - 0.5 - y0;
  const out = [0, 0, 0, 0];
  for (const [dx, dy, w] of [[0, 0, (1 - fx) * (1 - fy)], [1, 0, fx * (1 - fy)], [0, 1, (1 - fx) * fy], [1, 1, fx * fy]]) {
    const px = x0 + dx, py = y0 + dy;
    if (px < 0 || py < 0 || px >= logo.width || py >= logo.height || !w) continue;
    const i = (py * logo.width + px) * 4, a = logo.data[i + 3] / 255;
    out[0] += logo.data[i] * a * w; out[1] += logo.data[i + 1] * a * w; out[2] += logo.data[i + 2] * a * w; out[3] += a * w;
  }
  return out;
}

// opts.maskable: Android crops app icons to its own shape (circle, squircle...), keeping only the
// middle 80% circle. So the maskable icon has no stripe and a smaller logo that fits inside it.
function icon(size, file, opts = {}) {
  const png = new PNG({ width: size, height: size });
  const lw = size * (opts.maskable ? 0.62 : 0.8), lh = lw * logo.height / logo.width; // logo width
  const stripe = opts.maskable ? 0 : Math.max(2, Math.round(size * 0.045));         // gold stripe at the bottom
  const lx = (size - lw) / 2, ly = (size - stripe - lh) / 2;     // centered above the stripe
  const scale = logo.width / lw, S = 4;                           // 4x4 samples per pixel
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const bg = stripe && y >= size - stripe ? GOLD : GREEN;
    let acc = [0, 0, 0];
    for (let sy = 0; sy < S; sy++) for (let sx = 0; sx < S; sx++) {
      const px = x + (sx + 0.5) / S, py = y + (sy + 0.5) / S;
      let c = bg;
      if (px >= lx && px < lx + lw && py >= ly && py < ly + lh) {
        const [r, g, b, a] = sample((px - lx) * scale, (py - ly) * scale);
        c = [r + bg[0] * (1 - a), g + bg[1] * (1 - a), b + bg[2] * (1 - a)];
      }
      acc[0] += c[0]; acc[1] += c[1]; acc[2] += c[2];
    }
    const i = (y * size + x) * 4;
    png.data[i] = Math.round(acc[0] / (S * S)); png.data[i + 1] = Math.round(acc[1] / (S * S)); png.data[i + 2] = Math.round(acc[2] / (S * S)); png.data[i + 3] = 255;
  }
  fs.writeFileSync(path.isAbsolute(file) ? file : path.join(DIR, file), PNG.sync.write(png, path.isAbsolute(file) ? { colorType: 2 } : undefined));
}

// The logo alone in the middle of a see-through square.
function splash(size, file) {
  const png = new PNG({ width: size, height: size });
  const lw = size * 0.8, lh = lw * logo.height / logo.width, lx = (size - lw) / 2, ly = (size - lh) / 2;
  const scale = logo.width / lw, S = 4;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const acc = [0, 0, 0, 0];
    for (let sy = 0; sy < S; sy++) for (let sx = 0; sx < S; sx++) {
      const px = x + (sx + 0.5) / S, py = y + (sy + 0.5) / S;
      if (px < lx || px >= lx + lw || py < ly || py >= ly + lh) continue;
      sample((px - lx) * scale, (py - ly) * scale).forEach((v, c) => { acc[c] += v; });
    }
    const i = (y * size + x) * 4;
    for (let c = 0; c < 3; c++) png.data[i + c] = acc[3] ? Math.round(acc[c] / acc[3]) : 0;
    png.data[i + 3] = Math.round(acc[3] / (S * S) * 255);
  }
  fs.writeFileSync(file, PNG.sync.write(png));
}

icon(32, "favicon-32.png");
icon(180, "apple-touch-icon.png");
icon(192, "icon-192.png");
icon(512, "icon-512.png");
icon(192, "icon-maskable-192.png", { maskable: true });
icon(512, "icon-maskable-512.png", { maskable: true });
for (const [dpi, size] of [["mdpi", 300], ["hdpi", 450], ["xhdpi", 600], ["xxhdpi", 900], ["xxxhdpi", 1200]]) {
  splash(size, path.join(ROOT, "android", "app", "src", "main", "res", `drawable-${dpi}`, "splash.png"));
}
icon(1024, path.join(ROOT, "ios", "HawksLunch", "Assets.xcassets", "AppIcon.appiconset", "icon-1024.png"));
console.log("Wrote icons to web/icons/, the iPhone app icon and the Android splash logo");
