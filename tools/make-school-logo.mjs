// Draws menu/school-logo.png: the graduation cap from the app's School button, in white, for a school with no logo yet.
import fs from "node:fs";
import { PNG } from "pngjs";
const W = 774, H = 448, S = 17, X = W / 2 - 12 * S, Y = H / 2 - 11.9 * S; // the icon is drawn on a 24 by 24 grid
const board = [[12, 3.45], [23.5, 9.5], [12, 15.55], [0.5, 9.5]], cap = [[6, 13.9], [12, 16.9], [18, 13.9], [18, 17.2], [16.9, 18.9], [14.7, 19.9], [12, 20.2], [9.3, 19.9], [7.1, 18.9], [6, 17.2]];
const tassel = [[20.6, 10.6], [22.39, 9.9], [22.39, 14.6], [23.3, 18.48], [19.7, 18.48], [20.6, 14.6]];
const inside = (x, y, p) => { let on = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if (p[i][1] > y !== p[j][1] > y && x < (p[j][0] - p[i][0]) * (y - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) on = !on; return on; };
const png = new PNG({ width: W, height: H });
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  let n = 0;
  for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) { const u = (x + (a + 0.5) / 4 - X) / S, v = (y + (b + 0.5) / 4 - Y) / S; if ([board, cap, tassel].some(p => inside(u, v, p))) n++; }
  png.data.set([255, 255, 255, Math.round(n / 16 * 255)], (y * W + x) * 4);
}
fs.writeFileSync(new URL("../menu/school-logo.png", import.meta.url), PNG.sync.write(png));
