import sharp from "sharp";
import { z } from "zod";
import { HttpError } from "../../lib/http-error.js";
import type { PrivateCreativeStorage } from "../creatives/storage.js";

export const MAX_SCREENSHOT_BYTES=20*1024*1024;
const maxPixels=25_000_000;
const formats={"image/png":"png","image/jpeg":"jpeg","image/webp":"webp"} as const;
export const screenshotIntentInput=z.strictObject({
 businessId:z.uuid(),contentType:z.enum(["image/png","image/jpeg","image/webp"]),
 sizeBytes:z.int().min(16).max(MAX_SCREENSHOT_BYTES),
});
export const screenshotSelect={contentType:true,sizeBytes:true} as const;
type Intent=z.output<typeof screenshotIntentInput>;

export async function verifyScreenshot(storage:PrivateCreativeStorage,row:Pick<Intent,"contentType"|"sizeBytes"> & {storageKey:string}){
 const object=await storage.head(row.storageKey);
 if(!object.versionId||object.versionId.length>512||object.sizeBytes!==row.sizeBytes||
    object.sizeBytes>MAX_SCREENSHOT_BYTES||object.contentType!==row.contentType)
  throw new HttpError(422,"SCREENSHOT_INVALID","Attachment size or type doesn’t match the selected screenshot.");
 const bytes=await storage.readVersion(row.storageKey,object.versionId,MAX_SCREENSHOT_BYTES);
 if(bytes.length!==object.sizeBytes)throw new HttpError(422,"SCREENSHOT_INVALID","Incomplete screenshot.");
 try{
  const input=sharp(bytes,{failOn:"warning",limitInputPixels:maxPixels});
  const meta=await input.metadata();
  if(meta.format!==formats[row.contentType]||!meta.width||!meta.height||meta.width*meta.height>maxPixels||
    (meta.pages??1)>1)throw new Error("Unsupported image");
  await input.resize(32,32,{fit:"inside",withoutEnlargement:true}).raw().toBuffer();
 }catch{
  throw new HttpError(422,"SCREENSHOT_INVALID","Upload a valid still PNG, JPEG or WebP screenshot.");
 }
 return object.versionId;
}
