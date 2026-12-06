import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {createServer} from "node:http";
import {launchBrowser} from "./browser-engine.mjs";

const base=process.env.BASE_URL??"http://localhost:3124";
const port=Number(process.env.STUDIO_FIXTURE_PORT??3125);
const png=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAADUlEQVQImWMQjn3zHwAEPwJcyXDR+gAAAABJRU5ErkJggg==","base64");
const preview=await readFile(new URL("../public/images/blinkmyad/workspace/cups.webp",import.meta.url));
const workspace="11111111-1111-4111-8111-111111111111",requestId="22222222-2222-4222-8222-222222222222",fileId="33333333-3333-4333-8333-333333333333";
const ticketId="44444444-4444-4444-8444-444444444444",storage="https://studio-test.invalid/private-upload";
const csrf="mock-csrf",cookie="1".repeat(43);
const session={role:"advertiser",advertiserKycApproved:true,userId:workspace,csrfToken:csrf,expiresAt:new Date(Date.now()+3600000).toISOString()};
const fixture=createServer((req,res)=>{
 if(req.headers.cookie!=="advibe_dev_session="+cookie){
  res.writeHead(401,{"Content-Type":"application/json"});return res.end(JSON.stringify({error:{message:"Expected Studio fixture session"}}));
 }
 const data=req.url?.startsWith("/api/v1/auth/session")?session:[{id:workspace,displayName:"Studio fixture"}];
 res.writeHead(200,{"Content-Type":"application/json"});res.end(JSON.stringify({data}));
});
await new Promise(resolve=>fixture.listen(port,"127.0.0.1",resolve));
let browser;
try{
 browser=await launchBrowser();
 const context=await browser.newContext({viewport:{width:390,height:870}});
 await context.addCookies([{name:"advibe_dev_session",value:cookie,url:base}]);
 const page=await context.newPage();
 const operations=[];
 await page.route("**/api/design-studio/**",route=>route.fulfill({contentType:"image/webp",body:preview}));
 await page.route(storage,route=>{
  const headers={"access-control-allow-origin":"*","access-control-allow-methods":"PUT,OPTIONS","access-control-allow-headers":"content-type"};
  if(route.request().method()==="OPTIONS")return route.fulfill({status:204,headers});
  assert.equal(route.request().method(),"PUT");
  assert.deepEqual(route.request().postDataBuffer(),png);
  operations.push("private upload");
  return route.fulfill({status:200,headers,body:""});
 });
 await page.route("**/api/backend/**",async route=>{
  const r=route.request(),p=new URL(r.url()).pathname.replace("/api/backend","");let data=[];
  if(p==="/auth/session")data=session;
  if(p==="/businesses")data=[{id:workspace,displayName:"Studio fixture"}];
  if(p.endsWith("/studio/catalogue"))data={version:null,variants:[],requestsEnabled:false};
  if(p.endsWith("/studio/quote-requests"))data=[{id:requestId,designName:"Test cups",status:"REQUESTED",estimate:{label:"Paper cups",quantity:1000,unitPaise:300,subtotalPaise:300000,distribution:{city:"Lucknow",areas:["Hazratganj"]}},createdAt:new Date().toISOString()}];
  if(p==="/support/screenshot-uploads"){
   assert.equal(r.headers()["x-csrf-token"],csrf);
   assert.deepEqual(r.postDataJSON(),{businessId:workspace,contentType:"image/png",sizeBytes:png.length});
   operations.push("intent");data={id:fileId,uploadMethod:"PUT",uploadUrl:storage,headers:{"content-type":"image/png"}};
  }
  if(p==="/support/screenshot-uploads/"+fileId+"/complete"){
   operations.push("verified");data={id:fileId,verified:true};
  }
  if(p==="/support/tickets"){
   assert.equal(r.headers()["x-csrf-token"],csrf);assert.ok(r.headers()["idempotency-key"]);
   const body=r.postDataJSON();
   assert.equal(body.businessId,workspace);assert.equal(body.screenshotId,fileId);assert.equal(body.category,"DESIGN_STUDIO");
   assert.equal(body.subject,"Studio artwork for "+requestId);
   assert.ok(body.description.includes(requestId));
   operations.push("support ticket");data={id:ticketId};
  }
  return route.fulfill({json:{data}});
 });
 await page.goto(base+"/advertiser/design-studio");
 const handoff=page.getByRole("region",{name:"Artwork handoff"});
 const choose=handoff.getByRole("button",{name:"Choose a quote to share artwork"});
 await choose.waitFor();
 assert.equal(await choose.isDisabled(),true);
 await page.getByLabel("Choose a PNG from this device").setInputFiles({name:"print-art.png",mimeType:"image/png",buffer:png});
 await choose.click();
 const send=handoff.getByRole("button",{name:"Send PNG privately to Studio support"});
 await handoff.getByRole("option",{name:/Test cups/}).waitFor({state:"attached"});
 assert.deepEqual(operations,[],"Local preview and picking a quote must not send any file");
 await send.click();
 await handoff.getByText(new RegExp(ticketId)).waitFor();
 assert.deepEqual(operations,["intent","private upload","verified","support ticket"]);
 assert.equal(await send.isDisabled(),true);
 await page.close();
 console.log("Studio artwork: local proof then explicit, verified private quote handoff passed.");
}finally{await browser?.close();await new Promise(resolve=>fixture.close(resolve));}
