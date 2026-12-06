import assert from "node:assert/strict";
import { launchBrowser } from "./browser-engine.mjs";

const base=process.env.BASE_URL??"http://127.0.0.1:3101";
const browser=await launchBrowser();
try {
 for (const width of [320,1440]) {
  const page=await browser.newPage({viewport:{width,height:900},reducedMotion:"reduce"});
  const fixture=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/BVEAAAAASUVORK5CYII=","base64");
  const businessId="e2b0d415-ff0b-4a13-91fa-3098f27ed94e",screenshotId="8bf08344-efc6-4f1d-b6cb-2b3150db00ab";
  const now=new Date().toISOString(), provider="https://private-test.invalid/upload";
  const tickets=[],writes=[];
  // WebKit does not expose streamed File request bodies through its routing protocol.
  // Verify the exact bytes at fetch as well as in the network interceptor where available.
  await page.addInitScript(destination=>{
   const fetch=window.fetch.bind(window);
   window.fetch=async(input,init)=>{
    if(String(input)===destination&&init?.method==="PUT"&&init.body instanceof Blob)
     window.supportFixtureBytes=Array.from(new Uint8Array(await init.body.arrayBuffer()));
    return fetch(input,init);
   };
  },provider);
  await page.route(provider,route=>{
   const method=route.request().method();
   const headers={"access-control-allow-origin":"*","access-control-allow-methods":"PUT,OPTIONS","access-control-allow-headers":"content-type"};
   if(method==="OPTIONS")return route.fulfill({status:204,headers});
   assert.equal(method,"PUT");assert.equal(route.request().headers()["content-type"],"image/png");
   const uploaded=route.request().postDataBuffer();if(uploaded!==null)assert.deepEqual(uploaded,fixture);
   writes.push("upload");
   return route.fulfill({status:200,headers,body:""});
  });
  await page.route("**/api/backend/**",async route=>{
   const req=route.request(),path=new URL(req.url()).pathname.replace("/api/backend",""), method=req.method();
   let data=[];
   if(path==="/auth/session")data={role:"advertiser",advertiserKycApproved:true,userId:"fixture",
    csrfToken:"support-fixture-csrf",expiresAt:new Date(Date.now()+3600000).toISOString()};
   if(path==="/me")data={displayName:"Support fixture"};
   if(path==="/businesses")data=[{id:businessId,displayName:"Fixture business"}];
   if(path==="/support/screenshot-uploads"){
    assert.equal(req.headers()["x-csrf-token"],"support-fixture-csrf");
    assert.deepEqual(req.postDataJSON(),{businessId,contentType:"image/png",sizeBytes:fixture.length});
    writes.push("intent");data={id:screenshotId,uploadUrl:provider,headers:{"content-type":"image/png"},uploadMethod:"PUT"};
   }
   if(path==="/support/screenshot-uploads/"+screenshotId+"/complete"){
    assert.equal(req.headers()["x-csrf-token"],"support-fixture-csrf");
    writes.push("verify");data={id:screenshotId,verified:true};
   }
   if(path==="/support/tickets"){
    if(method==="POST"){
     const input=req.postDataJSON();
     assert.equal(req.headers()["x-csrf-token"],"support-fixture-csrf");
     assert.ok(req.headers()["idempotency-key"]);
     assert.equal(input.category,"TECHNICAL");
     if(tickets.length===0)assert.equal(input.screenshotId,screenshotId);
     else assert.equal(input.screenshotId,undefined);
     writes.push("ticket");
     data={...input,id:"ticket-"+tickets.length,status:"open",createdAt:now,category:input.category.toLowerCase(),
      screenshot:input.screenshotId?{contentType:"image/png",sizeBytes:fixture.length}:null};
     tickets.push(data);
    }else data=tickets;
   }
   if(path==="/support/tickets/ticket-0/screenshot")data={url:"https://private-test.invalid/screenshot?token=synthetic",expiresInSeconds:60};
   return route.fulfill({json:{data}});
  });
  await page.goto(base+"/advertiser/support");
  const category=page.getByRole("combobox",{name:"Category",exact:true});
  await category.selectOption("TECHNICAL");
  const picker=page.getByLabel("Attach issue screenshot");
  await picker.setInputFiles({name:"too-large.png",mimeType:"image/png",buffer:Buffer.alloc(20*1024*1024+1)});
  await page.getByText("Choose a screenshot no larger than 20 MB.",{exact:true}).waitFor();
  assert.deepEqual(writes,[]);
  await picker.setInputFiles({name:"issue.png",mimeType:"image/png",buffer:fixture});
  await page.getByText("issue.png",{exact:true}).waitFor();
  await page.getByRole("textbox",{name:"Subject",exact:true}).fill("Screen looks wrong");
  await page.getByRole("textbox",{name:"Describe the issue",exact:true}).fill("The preview does not match the selected options.");
  await page.getByRole("button",{name:"Send to support",exact:true}).click();
  await page.getByText("Support ticket submitted.",{exact:true}).waitFor();
  assert.deepEqual(writes,["intent","upload","verify","ticket"]);
  assert.deepEqual(await page.evaluate(()=>window.supportFixtureBytes),Array.from(fixture));
  await page.getByRole("button",{name:"Get screenshot",exact:true}).click();
  const download=page.getByRole("link",{name:"Download screenshot",exact:true});
  await download.waitFor();
  assert.equal(await download.getAttribute("referrerpolicy"),"no-referrer");
  assert.equal(await download.getAttribute("href"),"https://private-test.invalid/screenshot?token=synthetic");
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"Support overflow at "+width);
  // A plain ticket doesn't touch storage at all.
  await page.getByRole("textbox",{name:"Subject",exact:true}).fill("Another support issue");
  await page.getByRole("textbox",{name:"Describe the issue",exact:true}).fill("I need a response without sending any attachment.");
  await page.getByRole("button",{name:"Send to support",exact:true}).click();
  await page.getByText("Another support issue",{exact:true}).waitFor();
  assert.deepEqual(writes,["intent","upload","verify","ticket","ticket"]);
  await page.close();
 }
 console.log("Advertiser Support: categories, 20 MB limit, private screenshot, and plain tickets verified at mobile and desktop.");
} finally {
 await browser.close();
}
