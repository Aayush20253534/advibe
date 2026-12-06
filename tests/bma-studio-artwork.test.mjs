import test from "node:test";
import assert from "node:assert/strict";
import {applyArtworkPixels,artworkPlacement,artworkSurface} from "../src/features/design-studio/artwork.mjs";
import {studioProducts} from "../src/features/design-studio/catalogue.mjs";
import {parseStudioDraft} from "../src/features/design-studio/draft.mjs";

test("wrap bends the center and compresses printed artwork near the cup edges",()=>{
 const cup=studioProducts[0];
 const curved=artworkSurface(cup,1000),flat=artworkSurface({...cup,id:"flat"},1000);
 const index=100*curved.w+200;
 const row=(surface,i)=>Math.floor(surface.uv[i]/4/surface.width);
 assert.ok(row(curved,index)<row(flat,index));
 const xStep=(surface,x)=>surface.uv[100*surface.w+x+1]-surface.uv[100*surface.w+x];
 assert.ok(xStep(curved,20)>xStep(flat,20));
 assert.equal(curved.uv[200],-1);
 assert.equal(curved.uv[curved.uv.length-1],-1);
});

test("oblique carton stays clipped and fully transparent artwork leaves material intact",()=>{
 const carton=artworkSurface(studioProducts.at(-1),1000);
 assert.ok(carton.uv.some(n=>n!==-1));
 assert.equal(carton.uv[0],-1);
 const base=Uint8ClampedArray.of(150,150,150,255,240,240,240,255,123,124,125,255);
 const ink=Uint8ClampedArray.of(200,40,15,255,255,255,255,0);
 applyArtworkPixels(base,ink,Int32Array.of(0,0,4),Uint8Array.of(255,255,255));
 assert.ok(base[0]<base[4]);
 assert.equal(base[3],255);
 assert.deepEqual(Array.from(base.slice(8)),[123,124,125,255]);
});

test("placement scales proportionally and portable drafts retain offsets",()=>{
 assert.deepEqual(artworkPlacement(400,300,200,100,75,10,-10),{width:300,height:150,x:10,y:105});
 const v1={format:"bma-studio-v1",businessId:"my-business",productId:"cups",name:"Example",scale:75,offset:0,png:btoa("x".repeat(33))};
 assert.equal(parseStudioDraft(JSON.stringify(v1),"my-business").offsetX,0);
 const v2={...v1,format:"bma-studio-v2",offsetX:25};
 assert.equal(parseStudioDraft(JSON.stringify(v2),"my-business").offsetX,25);
 assert.throws(()=>parseStudioDraft(JSON.stringify({...v2,offsetX:41}),"my-business"));
});
