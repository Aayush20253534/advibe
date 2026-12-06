import {crc32,deflateSync} from "node:zlib";
import {z} from "zod";

const width=96,height=72,stride=width*3,pixelBytes=stride*height;
const payloadSize=pixelBytes*4/3;
export const thumbnailInput=z.strictObject({
  sourceSha256:z.string().regex(/^[a-f0-9]{64}$/),
  rgb:z.string().length(payloadSize).regex(/^[A-Za-z0-9+/]+$/),
});
const signature=Buffer.from([137,80,78,71,13,10,26,10]);
function chunk(type:string,body:Buffer){
  const bytes=Buffer.alloc(12+body.length);
  bytes.writeUInt32BE(body.length,0);
  bytes.write(type,4,"ascii");
  body.copy(bytes,8);
  bytes.writeUInt32BE(crc32(bytes.subarray(4,8+body.length)),8+body.length);
  return bytes;
}
/** Accept only fixed-size pixels. No file formats, raw video, metadata or remote URLs reach this encoder. */
export function thumbnailPng(encodedRgb:string){
  const pixels=Buffer.from(encodedRgb,"base64");
  if(pixels.length!==pixelBytes)throw new RangeError("Invalid thumbnail byte length");
  const header=Buffer.alloc(13);
  header.writeUInt32BE(width,0);
  header.writeUInt32BE(height,4);
  header[8]=8;
  header[9]=2;
  const rows=Buffer.alloc((stride+1)*height);
  for(let row=0;row<height;row++)pixels.copy(rows,row*(stride+1)+1,row*stride,(row+1)*stride);
  return Buffer.concat([signature,chunk("IHDR",header),chunk("IDAT",deflateSync(rows,{level:3})),chunk("IEND",Buffer.alloc(0))]);
}
