import { HttpError } from "../../lib/http-error.js";

export type SlotDurationSeconds=10|15|30;
type SlotCreative={
 placement:string;
 asset:{
  state:string;
  mimeType:string;
  processedMimeType:string|null;
  durationMs:number|null;
 }|null;
};

/** Only processor-measured metadata from the tenant-bound creative is authoritative. */
export function assertSlotCreativeDuration(slotSeconds:SlotDurationSeconds|undefined,creative:SlotCreative){
 if(slotSeconds===undefined)return;
 if(creative.placement!=="BIKE_REAR")
  throw new HttpError(422,"SLOT_FORMAT_INVALID","Shared slots currently support Bike Bag creatives only");
 const asset=creative.asset;
 if(!asset||asset.state!=="READY"||!asset.processedMimeType)
  throw new HttpError(422,"SLOT_MEDIA_UNVERIFIED","Wait for private media processing before selecting this creative");
 if(["image/png","image/jpeg"].includes(asset.mimeType)&&asset.processedMimeType==="image/png")return;
 const duration=asset.durationMs;
 if(asset.mimeType!=="video/mp4"||asset.processedMimeType!=="video/mp4"||
    duration===null||!Number.isSafeInteger(duration)||duration<1)
  throw new HttpError(422,"SLOT_MEDIA_DURATION_UNKNOWN","This MP4 has no verified duration. Upload it again.");
 if(duration>=slotSeconds*1000)
  throw new HttpError(422,"SLOT_MEDIA_TOO_LONG",`Video must be shorter than ${slotSeconds} seconds. Shorten it or choose a longer slot.`);
}

const slotWindow={start:"09:00",end:"21:00"};
export function enforceSlotWindow(slotSeconds:SlotDurationSeconds|undefined,window?:{start:string;end:string}){
 if(slotSeconds===undefined)return window;
 if(window&&(window.start!==slotWindow.start||window.end!==slotWindow.end))
  throw new HttpError(422,"SLOT_WINDOW_INVALID","Bike Bag slots run from 09:00 to 21:00");
 return slotWindow;
}
