// A school gives two colors. Every other shade in the app comes from them, and a color that would make words hard
// to read is adjusted. Used by the add-a-school page (the preview) and by the server (the shades the apps get), so
// both always agree.
const DARK_PAGE = "#0F110F", DARK_CARD = "#1A1D19", INK = "#161A15", WHITE = "#FFFFFF";
export const HEX = /^#[0-9A-F]{6}$/;

const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const lum = h => { const c = rgb(h).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
export const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

// Step by step toward black (0) or white (255), until it's good enough.
function until(h, to, ok) {
  const c = rgb(h), hex = t => "#" + c.map(v => Math.round(v + (to - v) * t).toString(16).padStart(2, "0")).join("").toUpperCase();
  for (let t = 0; t < 1; t += 0.02) if (ok(hex(t))) return hex(t);
  return hex(1);
}

// { main, high, light?, line? } → the four colors the apps use, and what was changed (in plain words).
//   main   behind white words: lunch, the logo, today          high  the highlight: breakfast, School, hearts
//   light  the main color on a dark card (dark mode)           line  the outline of a filled heart on a white card
export function shades(school) {
  let a = school.main.toUpperCase(), b = school.high.toUpperCase();
  const swap = contrast(a, WHITE) < 4.5 && contrast(b, WHITE) >= 4.5;
  if (swap) [a, b] = [b, a];
  const read = until(a, 0, h => contrast(h, WHITE) >= 4.5);
  const main = until(read, 255, h => contrast(h, DARK_PAGE) >= 1.4);
  const high = until(b, 255, h => contrast(h, INK) >= 4.5 && contrast(h, main) >= 3);
  return {
    main, high,
    light: school.light || until(main, 255, h => contrast(h, DARK_CARD) >= 4.6),
    line: school.line || until(high, 0, h => contrast(h, WHITE) >= 4.5),
    notes: [
      swap ? "The darker color is now the main one, so white words are easy to read on it." : read !== a ? "The main color is a little darker, so white words are easy to read on it." : "",
      main !== read ? "Black is a little softer, so it shows in dark mode." : "",
      high !== b ? "The highlight color is a little lighter, so it stands out." : "",
    ].filter(Boolean),
  };
}
