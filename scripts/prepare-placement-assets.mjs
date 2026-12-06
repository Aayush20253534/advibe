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
  ["bike-rear", 0, 0],
  ["car-interior", 0, 1],
  ["auto-interior", 1, 1],
  ["van", 0, 2],
  ["billboard", 1, 2],
  ["bus", 0, 3],
];
await mkdir(output, { recursive: true });
// The revised enclosed delivery-box concept is a standalone checked-in WebP.
const basket = await sharp(join(output, "basket.webp")).metadata();
if (basket.width !== 768 || basket.height !== 256 || basket.format !== "webp")
  throw new Error("Unexpected enclosed delivery-box artwork dimensions");
await Promise.all(panels.map(async ([name, column, row]) => {
  await sharp(source).extract({ left: column * 768, top: row * 256, width: 768, height: 256 })
    .webp({ quality: 88, effort: 5 }).toFile(join(output, name + ".webp"));
}));
console.log("Prepared six placement panels and verified the enclosed delivery-box asset.");
