// Draws every logo and icon image:
//   - from the app's own icon (assets/app-icon.png, 2048x2048, which is assets/app-icon.svg): the icons of the
//     website, Android and the iPhone (1024px for the App Store, which Apple wants without transparency)
//   - from the school's high-resolution Hawks logo (assets/hawks-logo.png, 3000x1736, see-through, from the
//     school's website): the logo tile, and the opening screens of the Android and iPhone apps, where the logo
//     stands alone so the green behind it shows
//   - from assets/notification-icon.png (white on nothing): the small picture in Android's status bar
// Run: node tools/make-icons.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PNG } from "pngjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const RES = path.join(ROOT, "android", "app", "src", "main", "res");
const IOS = path.join(ROOT, "ios", "HawksLunch", "Assets.xcassets");
const WEB = path.join(ROOT, "web", "icons");

const BLACK = [21, 21, 21];   // the icon's background, the same as in assets/app-icon.svg

/** A picture with its colors multiplied by their opacity (0..1), so shrinking doesn't darken the edges. */
function read(name) {
  const src = PNG.sync.read(fs.readFileSync(path.join(ROOT, "assets", name)));
  const full = new Float32Array(src.width * src.height * 4);
  for (let i = 0; i < full.length; i += 4) {
    const a = src.data[i + 3] / 255;
    for (let c = 0; c < 3; c++) full[i + c] = src.data[i + c] * a;
    full[i + 3] = a;
  }
  return { width: src.width, height: src.height, full, sized: new Map() };
}
const HAWKS = read("hawks-logo.png"), APP = read("app-icon.png"), NOTE = read("notification-icon.png");

// Shrinks one way (n pixels → m), averaging everything that lands in each new pixel.
function weights(n, m) {
  return Array.from({ length: m }, (_, k) => {
    const from = k * n / m, to = (k + 1) * n / m, list = [];
    for (let j = Math.floor(from); j < Math.min(n, Math.ceil(to)); j++) {
      list.push([j, (Math.min(to, j + 1) - Math.max(from, j)) / (to - from)]);
    }
    return list;
  });
}

/** The picture at this width: { w, h, px } with px as [r*a, g*a, b*a, a] per pixel. */
function at(src, w) {
  const { full, sized } = src;
  if (sized.has(w)) return sized.get(w);
  const h = Math.round(w * src.height / src.width), W = src.width, H = src.height;
  const mid = new Float32Array(w * H * 4), px = new Float32Array(w * h * 4);
  weights(W, w).forEach((list, x) => {
    for (let y = 0; y < H; y++) for (const [j, f] of list) for (let c = 0; c < 4; c++) mid[(y * w + x) * 4 + c] += full[(y * W + j) * 4 + c] * f;
  });
  weights(H, h).forEach((list, y) => {
    for (const [j, f] of list) for (let x = 0; x < w; x++) for (let c = 0; c < 4; c++) px[(y * w + x) * 4 + c] += mid[(j * w + x) * 4 + c] * f;
  });
  const out = { w, h, px };
  sized.set(w, out);
  return out;
}

const clamp = v => Math.max(0, Math.min(255, Math.round(v)));

/** The picture alone on a see-through background. */
function bare(file, w, size, src = HAWKS) {
  const logo = at(src, w), W = size || logo.w, H = size || logo.h;
  const png = new PNG({ width: W, height: H }), ox = Math.round((W - logo.w) / 2), oy = Math.round((H - logo.h) / 2);
  for (let y = 0; y < logo.h; y++) for (let x = 0; x < logo.w; x++) {
    const s = (y * logo.w + x) * 4, d = ((y + oy) * W + x + ox) * 4, a = logo.px[s + 3];
    if (a <= 0) continue;
    for (let c = 0; c < 3; c++) png.data[d + c] = clamp(logo.px[s + c] / a);
    png.data[d + 3] = clamp(a * 255);
  }
  save(file, png);
}

// opts.maskable: Android crops app icons to its own shape (circle, squircle...), keeping only the
// middle 80% circle. So the whole icon is drawn smaller there, on more of the same black.
function icon(size, file, opts = {}) {
  const png = new PNG({ width: size, height: size });
  const logo = at(APP, Math.round(size * (opts.maskable ? 0.8 : 1)));
  const ox = Math.round((size - logo.w) / 2), oy = ox;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const inside = x >= ox && x < ox + logo.w && y >= oy && y < oy + logo.h;
    const s = inside ? ((y - oy) * logo.w + x - ox) * 4 : -1, a = inside ? logo.px[s + 3] : 0, d = (y * size + x) * 4;
    for (let c = 0; c < 3; c++) png.data[d + c] = clamp((inside ? logo.px[s + c] : 0) + BLACK[c] * (1 - a));
    png.data[d + 3] = 255;
  }
  save(file, png, opts.opaque ? { colorType: 2 } : undefined);
}

function save(file, png, options) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, PNG.sync.write(png, options));
}

// Header logo (shown 64-66 points tall, so this is sharp on every phone and on the printed flyer)
bare(path.join(ROOT, "web", "img", "hawks-logo.png"), 774);
bare(path.join(IOS, "HawksLogo.imageset", "hawks-logo.png"), 774);

// App icons
icon(32, path.join(WEB, "favicon-32.png"));
icon(180, path.join(WEB, "apple-touch-icon.png"));
icon(192, path.join(WEB, "icon-192.png"));
icon(512, path.join(WEB, "icon-512.png"));
icon(192, path.join(WEB, "icon-maskable-192.png"), { maskable: true });
icon(512, path.join(WEB, "icon-maskable-512.png"), { maskable: true });
icon(512, path.join(ROOT, "android", "store_icon.png"));
icon(512, path.join(ROOT, "store-kit", "Google Play", "icon-512.png"));
icon(1024, path.join(IOS, "AppIcon.appiconset", "icon-1024.png"), { opaque: true });

// Android launcher icons and opening logo, one per screen density
for (const [dpi, launcher, maskable, splash] of [["mdpi", 48, 82, 300], ["hdpi", 72, 123, 450], ["xhdpi", 96, 164, 600],
  ["xxhdpi", 144, 246, 900], ["xxxhdpi", 192, 328, 1200]]) {
  icon(launcher, path.join(RES, `mipmap-${dpi}`, "ic_launcher.png"));
  icon(maskable, path.join(RES, `mipmap-${dpi}`, "ic_maskable.png"), { maskable: true });
  bare(path.join(RES, `drawable-${dpi}`, "splash.png"), splash * 0.8, splash);
}

// The small picture in Android's status bar
for (const [dpi, n] of [["mdpi", 24], ["hdpi", 36], ["xhdpi", 48], ["xxhdpi", 72], ["xxxhdpi", 96]]) bare(path.join(RES, `drawable-${dpi}`, "ic_notification_icon.png"), n, n, NOTE);

// iPhone splash logo: 250 points wide
for (const n of [1, 2, 3]) bare(path.join(IOS, "LaunchLogo.imageset", `launch-logo@${n}x.png`), 250 * n);

console.log("Wrote the header logos, app icons and splash logos");
