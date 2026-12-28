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
// More of them, to see a long list (POST /pretend {"more":true} to tools/pretend-planner.mjs). One has no town.
export const MORE = [
  ["Aspen Grove Elementary", "Bozeman, Montana", "#2F6B4F", "#F4D35E", "ring"], ["Blue Heron School", "Missoula, Montana", "#1F5C7A", "#FFFFFF", "dia"],
  ["Copper Hill Middle School", "Butte, Montana", "#9C4A1A", "#FFD9A0", "tri"], ["Elk Meadow Elementary", "Missoula, Montana", "#4B3B2A", "#E9C46A", "ring"],
  ["Juniper Flats School", "Great Falls, Montana", "#33415C", "#7DE2D1", "dia"], ["Larkspur Elementary", "Bozeman, Montana", "#5A3E9B", "#FFFFFF", "tri"],
  ["Otter Creek School", "Kalispell, Montana", "#0B6E6E", "#FFD166", "ring"], ["Prairie Wind School", "", "#7A5C00", "#FFFFFF", "dia"],
  ["Sagebrush Academy", "Billings, Montana", "#4F5D2F", "#F6E27F", "tri"], ["Trout Run Elementary", "Missoula, Montana", "#B0303A", "#FFFFFF", "ring"],
].map(([name, town, main, high, shape]) => ({
  record: { id: name.toLowerCase().replace(/[^a-z]+/g, "-"), name, full: "", town, main, high, meals: ["lunch"], breakNote: "", salad: null },
  logo: () => logo(high.match(/\w\w/g).map(h => parseInt(h, 16)), shape), lunch: null,
}));
