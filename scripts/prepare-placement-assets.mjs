import sharp from "sharp";
import { fileURLToPath } from "node:url";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";

const source = fileURLToPath(new URL("../assets/placement-concepts/blue-wave-grid.png", import.meta.url));
const output = fileURLToPath(new URL("../public/images/blinkmyad/ad-formats/", import.meta.url));
const { width, height } = await sharp(source).metadata();
if (width !== 1536 || height !== 1024) throw new Error("Unexpected placement master dimensions");
// Each original panel is 768×256. Crop horizontally around its display to a consistent 2:1 card.
// Keep the original vertical resolution; no invented detail or upscaling.
const panels = [
  ["bike-rear", 0, 0, 120],
  ["basket", 1, 0, 64],
  ["car-interior", 0, 1, 208],
  ["auto-interior", 1, 1, 128],
  ["van", 0, 2, 112],
  ["billboard", 1, 2, 128],
  ["bus", 0, 3, 128],
];
await mkdir(output, { recursive: true });
await Promise.all(panels.map(async ([name, column, row, offset]) => {
  await sharp(source).extract({ left: column * 768 + offset, top: row * 256, width: 512, height: 256 })
    .webp({ quality: 88, effort: 5 }).toFile(join(output, name + ".webp"));
}));
console.log("Prepared seven approved placement concept assets.");
