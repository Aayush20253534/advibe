import sharp from "sharp";
import { z } from "zod";
import { HttpError } from "../../lib/http-error.js";

export const MAX_AVATAR_BYTES = 45 * 1024;
const AVATAR_EDGE = 256;
export const avatarInput = z.strictObject({
  jpeg: z.string().min(8).max(MAX_AVATAR_BYTES * 4 / 3).regex(/^[A-Za-z0-9+/]+={0,2}$/),
});

export async function normalizeAvatar(encoded: string): Promise<Uint8Array<ArrayBuffer>> {
  const invalid = () => new HttpError(422, "INVALID_AVATAR", "Choose a valid JPG, PNG or WebP photo.");
  const source = Buffer.from(encoded, "base64");
  if (source.length > MAX_AVATAR_BYTES || source.toString("base64") !== encoded ||
      source[0] !== 0xff || source[1] !== 0xd8 || source[2] !== 0xff) throw invalid();
  try {
    const image = sharp(source, { limitInputPixels: AVATAR_EDGE ** 2, failOn: "warning" });
    const meta = await image.metadata();
    if (meta.format !== "jpeg" || meta.width !== AVATAR_EDGE || meta.height !== AVATAR_EDGE) throw invalid();
    // Decode and rebuild the image. Never keep uploaded metadata or trailing bytes.
    const result = await image.toColourspace("srgb").jpeg({ quality: 80 }).toBuffer();
    if (result.length > MAX_AVATAR_BYTES) throw invalid();
    return Uint8Array.from(result);
  } catch {
    throw invalid();
  }
}

export function avatarDataUrl(bytes: Uint8Array | undefined): string | null {
  return bytes ? "data:image/jpeg;base64," + Buffer.from(bytes).toString("base64") : null;
}
