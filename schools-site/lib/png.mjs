// Takes the PNG the page made from the chosen picture and keeps only the picture: no text, profiles or animation.
import zlib from "node:zlib";
import { pngProblem } from "../../menu/schema.mjs";

const KEEP = new Set(["IHDR", "PLTE", "tRNS", "gAMA", "IDAT", "IEND"]);
export function cleanPng(buf, size) {
  const odd = "That file isn't a picture this page can use. Try a PNG.";
  if (!Buffer.isBuffer(buf) || buf.length < 45 || buf.length > 2 * 1024 * 1024 || buf.readUInt32BE(0) !== 0x89504e47) return { problem: buf && buf.length > 2 * 1024 * 1024 ? "That logo is too big." : odd };
  const out = [buf.subarray(0, 8)], data = [];
  for (let at = 8; at + 12 <= buf.length;) {
    const len = buf.readUInt32BE(at), type = buf.toString("latin1", at + 4, at + 8), end = at + 12 + len;
    if (end > buf.length) return { problem: odd };
    if (KEEP.has(type)) out.push(buf.subarray(at, end));
    if (type === "IDAT") data.push(buf.subarray(at + 8, at + 8 + len));
    at = end;
    if (type === "IEND") break;
  }
  const png = Buffer.concat(out);
  if (pngProblem(png)) return { problem: odd };
  const w = png.readUInt32BE(16), h = png.readUInt32BE(20);
  if (w !== size.w || h !== size.h) return { problem: `The logo has to be ${size.w} by ${size.h}. Choose the picture again.` };
  // 8-bit red, green, blue and clear, not interlaced (what a browser makes), and the picture is all there.
  if (png[24] !== 8 || png[25] !== 6 || png[28] !== 0) return { problem: odd };
  try { if (zlib.inflateSync(Buffer.concat(data), { maxOutputLength: h * (w * 4 + 1) }).length !== h * (w * 4 + 1)) return { problem: odd }; } catch (e) { return { problem: odd }; }
  return { png };
}
