import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createServer } from "node:https";
import { launchBrowser } from "./browser-engine.mjs";

const port=Number(process.env.STUDIO_FIXTURE_PORT||3448);
const front=process.env.STUDIO_FRONTEND_ORIGIN||"http://127.0.0.1:3449";
const business="46804c5d-ef31-4536-80b5-65a3be2eab87",foreign="46804c5d-ef31-4536-80b5-65a3be2eab89";
const path="/api/design-studio/"+business+"/cups/blank";
const actor=Object.fromEntries(["approved","denied","revoked","archived","driver"].map((name,i)=>[name,String(i+1).repeat(43)]));
const token=(name)=>"advibe_dev_session="+actor[name];
const dynamicServer=createServer({
 key:await readFile(process.env.STUDIO_FIXTURE_KEY),
 cert:await readFile(process.env.STUDIO_FIXTURE_CERT)
},(req,res)=>{
 const identity=Object.keys(actor).find(name=>req.headers.cookie===token(name));
 if(!identity){res.writeHead(401);res.end();return;}
 const reject=(status)=>{res.writeHead(status);res.end();};
 const send=(data)=>{res.setHeader("Content-Type","application/json");res.end(JSON.stringify({data}));};
 const {pathname}=new URL(req.url,"https://localhost");
 if(pathname==="/api/v1/auth/session")return send({userId:"subject",csrfToken:"test",role:identity==="driver"?"driver":"advertiser",advertiserKycApproved:identity!=="denied",expiresAt:new Date(Date.now()+60_000).toISOString()});
 if(pathname==="/api/v1/businesses")return send(["revoked","archived"].includes(identity)?[]:[{id:business,displayName:"Synthetic account"}]);
 if(pathname==="/api/v1/businesses/"+business&&identity==="approved")return send({id:business});
 if(pathname==="/api/v1/me")return send({displayName:"Synthetic account"});
 return reject(404);
});
await new Promise(resolve=>dynamicServer.listen(port,"127.0.0.1",resolve));

const request=(uri,name,opts={})=>fetch(front+uri,{headers:{...(name?{Cookie:token(name)}:{}),...opts}});
let browser;
try{
 for(const identity of [null,"denied","revoked","archived","driver"]){
  const html=await (await request("/advertiser/design-studio",identity)).text();
  assert.doesNotMatch(html,/Private concept workspace|Make it yours/);
  assert.equal((await request(path,identity)).status,404);
 }
 assert.equal((await request("/api/design-studio/"+foreign+"/cups/blank","approved")).status,404);
 assert.equal((await request(path,"approved",{"Sec-Fetch-Site":"cross-site"})).status,404);
 assert.equal((await request("/assets/advertiser-studio/cups/blank.webp","approved")).status,404);
 const asset=await request(path,"approved");
 assert.equal(asset.status,200);
 assert.notEqual(asset.headers.get("cache-control")?.indexOf("no-store"),-1);
 assert.equal(asset.headers.get("cross-origin-resource-policy"),"same-origin");
 assert.equal(Buffer.from(await asset.arrayBuffer()).toString("ascii",8,12),"WEBP");
 browser=await launchBrowser();
 const context=await browser.newContext();
 await context.addCookies([{name:"advibe_dev_session",value:actor.approved,url:front}]);
 const page=await context.newPage(),writes=[];
 page.on("request",request=>{if(request.method()!=="GET"&&request.method()!=="HEAD")writes.push(request.method());});
 await page.goto(front+"/advertiser/design-studio");
 await page.getByRole("heading",{name:"Make it yours"}).waitFor();
 await page.getByRole("button",{name:"View example"}).click();
 await page.getByRole("button",{name:"Back to my preview"}).click();
 await page.getByLabel("Choose a PNG from this device").setInputFiles({
  name:"synthetic-logo.png",mimeType:"image/png",
  buffer:Buffer.from(await page.evaluate(()=>{const image=document.createElement("canvas");image.width=image.height=10;const context=image.getContext("2d");context.fillStyle="#4c31fa";context.fillRect(0,0,10,10);return image.toDataURL("image/png").split(",")[1];}),"base64")
 });
 const button=page.getByRole("button",{name:"Download concept PNG"});
 await page.waitForFunction(()=>Array.from(document.querySelectorAll("button")).some(b=>b.textContent?.includes("Download concept PNG")&&!b.disabled));
 const downloaded=page.waitForEvent("download");
 await button.click();
 assert.equal((await downloaded).suggestedFilename(),"blinkmyad-cups-concept.png");
 await page.getByLabel("Design name").fill("Synthetic saved design");
 const draftDownload=page.waitForEvent("download");
 await page.getByRole("button",{name:"Download design file"}).click();
 const draft=await draftDownload;
 assert.equal(draft.suggestedFilename(),"blinkmyad-cups-design.json");
 const draftFile=await draft.path();
 assert.ok(draftFile);
 const bytes=await readFile(draftFile),saved=JSON.parse(bytes.toString());
 assert.equal(saved.name,"Synthetic saved design");
 assert.equal(saved.businessId,business);
 assert.equal(saved.productId,"cups");
 await page.getByRole("button",{name:"Remove artwork"}).click();
 await page.getByLabel("Design name").fill("Different design");
 await page.getByLabel("Restore a local design file").setInputFiles({
  name:"synthetic-draft.json",mimeType:"application/json",buffer:bytes,
 });
 await page.getByText("Local design restored.").waitFor();
 assert.equal(await page.getByLabel("Design name").inputValue(),"Synthetic saved design");
 assert.deepEqual(writes,[]);
 console.log("Phase 11 production-route access, tenant isolation and local PNG download checks passed.");
}finally{
 await browser?.close();
 dynamicServer.close();
}
