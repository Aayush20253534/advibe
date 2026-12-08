import sharp from "sharp";
import { fileURLToPath } from "node:url";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";

const source = fileURLToPath(new URL("../assets/placement-concepts/blue-wave-grid.png", import.meta.url));
const output = fileURLToPath(new URL("../public/images/blinkmyad/ad-formats/", import.meta.url));
const { width, height } = await sharp(source).metadata();
if (width !== 1536 || height !== 1024) throw new Error("Unexpected placement master dimensions");
// Preserve the entire original panel. No artificial zoom, stretch, or invented pixels.
const panels = [
  ["car-interior", 0, 1],
  ["auto-interior", 1, 1],
  ["van", 0, 2],
  ["billboard", 1, 2],
  ["bus", 0, 3],
];
await mkdir(output, { recursive: true });
// The wearable bag and the enclosed delivery box have separate checked-in artwork.
for (const name of ["bike-bag-portrait", "basket"]) {
  const { width, height, format } = await sharp(join(output, name + ".webp")).metadata();
  if (width !== 768 || height !== 256 || format !== "webp")
    throw new Error("Unexpected placement artwork dimensions: " + name);
}
await Promise.all(panels.map(async ([name, column, row]) => {
  await sharp(source).extract({ left: column * 768, top: row * 256, width: 768, height: 256 })
    .webp({ quality: 88, effort: 5 }).toFile(join(output, name + ".webp"));
}));
console.log("Prepared five placement panels and verified both checked-in bike concepts.");
