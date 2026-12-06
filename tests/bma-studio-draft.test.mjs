import assert from "node:assert/strict";
import test from "node:test";
import {parseStudioDraft,portableDraftMaxBytes} from "../src/features/design-studio/draft.mjs";
const png=Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489","hex");
const sample={format:"bma-studio-v1",businessId:"current-business",productId:"cups",scale:75,offset:0,name:"Draft",png:png.toString("base64")};
test("portable draft decodes only same-business settings and a bounded PNG candidate",()=>{
 const draft=parseStudioDraft(JSON.stringify(sample),"current-business");
 assert.equal(draft.productId,"cups");
 assert.deepEqual(Buffer.from(draft.png),png);
 for(const change of [{businessId:"other-business"},{scale:141},{offset:-41},{productId:"not-a-product"},{png:"data:image/png;base64,abc"},{network:true}]){
  assert.throws(()=>parseStudioDraft(JSON.stringify({...sample,...change}),"current-business"),/valid design/);
 }
 assert.throws(()=>parseStudioDraft("x".repeat(portableDraftMaxBytes+1),"current-business"),/large/);
});
