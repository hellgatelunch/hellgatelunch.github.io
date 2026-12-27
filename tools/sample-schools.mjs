// Made-up schools and menus, only for trying things out on this computer (tools/try-it.mjs with SAMPLES=1) and in the
// simulators. They are never on the real site.
import { PNG } from "pngjs";

// Simple stand-in logos: a ring, a triangle, a diamond.
function logo([r, g, b], shape) {
  const p = new PNG({ width: 774, height: 448 });
  for (let y = 0; y < 448; y++) for (let x = 0; x < 774; x++) {
    const dx = x - 387, dy = y - 224, d = Math.hypot(dx, dy), i = (y * 774 + x) * 4;
    const on = shape === "ring" ? d < 215 && (d > 160 || Math.abs(dy) < 30)
      : shape === "tri" ? dy > -200 && dy < 200 && Math.abs(dx) < (dy + 200) * 0.8 && !(Math.abs(dx) < (dy + 60) * 0.5 && dy < 130)
      : Math.abs(dx) / 330 + Math.abs(dy) / 200 < 1 && Math.abs(dx) / 200 + Math.abs(dy) / 120 > 1;
    if (on) p.data.set([r, g, b, 255], i);
  }
  return PNG.sync.write(p);
}

export const SAMPLES = [
  { record: { id: "river-bend", name: "River Bend School", full: "River Bend Middle School", town: "Billings, Montana", main: "#1D4F91", high: "#FFC72C", meals: ["breakfast", "lunch"], breakNote: "", salad: null }, logo: () => logo([255, 199, 44], "ring"),
    lunch: [["Beef Taco", "Corn", "Orange"], ["Chicken Alfredo", "Broccoli", "Pears"], ["Grilled Cheese", "Tomato Soup", "Apple"]] },
  { record: { id: "pine-ridge", name: "Pine Ridge Bears", full: "", town: "Butte, Montana", main: "#8A1538", high: "#F2A900", meals: ["breakfast", "break", "lunch"], breakNote: "Grades 5 to 8", salad: { 1: "Salad bar in the gym" } }, logo: () => logo([255, 255, 255], "tri"),
    lunch: [["Pancakes and Sausage", "Hash Brown", "Berries"], ["BBQ Pork Sandwich", "Beans", "Peaches"], ["Turkey Gravy", "Mashed Potatoes", "Roll"]] },
  { record: { id: "cedar-creek", name: "Cedar Creek Elementary", full: "", town: "Helena, Montana", main: "#5B2B82", high: "#C6C9CA", meals: ["lunch"], breakNote: "", salad: null }, logo: () => logo([198, 201, 202], "dia"), lunch: null },
];
