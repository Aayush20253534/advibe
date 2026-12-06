import type {StudioProduct} from "./catalogue.mjs";
export function artworkSurface(product:StudioProduct,size:number):{x:number;y:number;w:number;h:number;width:number;height:number;uv:Int32Array;opacity:Uint8Array};
export function artworkPlacement(width:number,height:number,imageWidth:number,imageHeight:number,scale:number,offset:number,offsetX:number):{x:number;y:number;width:number;height:number};
export function applyArtworkPixels(base:Uint8ClampedArray,ink:Uint8ClampedArray,uv:Int32Array,opacity:Uint8Array):void;
