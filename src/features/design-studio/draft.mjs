import {studioProducts} from "./catalogue.mjs";

const maxSize=4_000_000;
export const portableDraftMaxBytes=5_400_000;

export function parseStudioDraft(raw,businessId){
 if(typeof raw!=="string"||raw.length>portableDraftMaxBytes)throw Error("This design file is too large.");
 let input;
 try{input=JSON.parse(raw);}catch{throw Error("Choose a BlinkMyAd design file.");}
 if(!input||typeof input!=="object"||Array.isArray(input)||!((input.format==="bma-studio-v1"&&Object.keys(input).length===7)||
  (input.format==="bma-studio-v2"&&Object.keys(input).length===8&&
   Number.isInteger(input.offsetX)&&input.offsetX>= -40&&input.offsetX<=40))||
  input.businessId!==businessId||
  !studioProducts.some(product=>product.id===input.productId)||
  !Number.isInteger(input.scale)||input.scale<25||input.scale>140||
  !Number.isInteger(input.offset)||input.offset< -40||input.offset>40||
  typeof input.name!=="string"||input.name.length<1||input.name.length>80||
  typeof input.png!=="string"||input.png.length>Math.ceil(maxSize/3)*4||
  !/^[A-Za-z0-9+/]+={0,2}$/.test(input.png)||input.png.length%4!==0)
  throw Error("Choose a valid design file from this business.");
 const binary=atob(input.png);
 if(binary.length>maxSize||binary.length<33)throw Error("Choose a valid design PNG up to 4 MB.");
 return {productId:input.productId,scale:input.scale,offset:input.offset,offsetX:input.format==="bma-studio-v2"?input.offsetX:0,name:input.name,
  png:Uint8Array.from(binary,c=>c.charCodeAt(0))};
}
