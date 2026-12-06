import assert from "node:assert/strict";
import {createServer} from "node:http";
import {launchBrowser} from "./browser-engine.mjs";

const base=process.env.BASE_URL??"http://localhost:3124";
const port=Number(process.env.STUDIO_FIXTURE_PORT??3125);
const cookie="1".repeat(43),businessId="46804c5d-ef31-4536-80b5-65a3be2eab87";
const business={id:businessId,displayName:"Synthetic Studio"},now=new Date().toISOString();
const session={role:"advertiser",advertiserKycApproved:true,userId:"synthetic",csrfToken:"fixture-csrf",expiresAt:new Date(Date.now()+3600000).toISOString()};
const variant={id:"paper-cups",productId:"cups",label:"Paper cups",minQuantity:1000,maxQuantity:100000,unitPaise:350};
const areas=[{id:"hazratganj",name:"Hazratganj"},{id:"gomti-nagar",name:"Gomti Nagar"}];
const estimate={fingerprint:"a".repeat(64),version:"fixture",productId:"cups",label:"Paper cups",quantity:1500,
 unitPaise:350,subtotalPaise:525000,placeholderPricing:true,distribution:{city:"Lucknow",citySlug:"lucknow",areas:areas.map(area=>area.name)}};
const quote={totalPaise:"500000",terms:"Includes print and distribution",expiresAt:new Date(Date.now()+86400000).toISOString(),payment:null,bmaPayment:null};
const request=(id,designName,finalQuote)=>({id,status:finalQuote?"REVIEWED":"REQUESTED",designName,createdAt:now,estimate,finalQuote});
const draft=request("submitted-request","My artwork",null);
let ready=request("ready","Approved artwork",{...quote,artworkHandoffConfirmed:true});
const unconfirmed=request("unconfirmed","Awaiting artwork",{...quote,artworkHandoffConfirmed:false});
const legacy=request("legacy","Legacy receipt",{...quote,payment:{id:"legacy-receipt",createdAt:now,tokens:"100"}});
const attempts=[],writes=[];
let requests=[];
let balance="400";
function send(res,data,status=200){res.writeHead(status,{"Content-Type":"application/json"});res.end(JSON.stringify({data}));}
const root="/api/v1/businesses/"+businessId+"/studio";
const fixture=createServer((req,res)=>{
 void (async()=>{
  const {pathname,searchParams}=new URL(req.url,"http://localhost");
  assert.equal(req.headers.cookie,"advibe_dev_session="+cookie);
  if(pathname==="/api/v1/auth/session")return send(res,session);
  if(pathname==="/api/v1/businesses")return send(res,[business]);
  if(pathname==="/api/v1/businesses/"+businessId)return send(res,business);
  if(pathname==="/api/v1/me")return send(res,{displayName:"Synthetic Studio"});
  if(pathname==="/api/v1/me/bma-wallet")return send(res,{balance,accountId:null});
  if(pathname===root+"/catalogue")return send(res,{version:"fixture",variants:[variant],requestsEnabled:true,distributionCities:[{id:"lucknow",name:"Lucknow",slug:"lucknow",zones:areas}]});
  if(pathname===root+"/quote-requests"&&req.method==="GET"){
   const view=searchParams.get("view");
   return send(res,[ready,unconfirmed,legacy,...requests].filter(row=>{
    const paid=!!(row.finalQuote?.payment||row.finalQuote?.bmaPayment);
    return view==="paid"?paid:view==="open"?!paid:true;
   }));
  }
  if(pathname===root+"/quote-requests/ready/bma-checkout"&&req.method==="GET")return send(res,{
   ...ready.finalQuote,bmaCredits:ready.finalQuote.bmaPayment?null:"5000",balanceBmaCredits:ready.finalQuote.bmaPayment?null:balance,
  });
  if(req.method==="POST"){
   assert.equal(req.headers["x-csrf-token"],"fixture-csrf");
   let json="";for await(const part of req)json+=part;
   const body=JSON.parse(json);
   writes.push({pathname,body});
   if(pathname===root+"/estimate"){
    assert.deepEqual(body,{variantId:"paper-cups",quantity:1500,cityId:"lucknow",areaIds:areas.map(area=>area.id)});
    return send(res,estimate);
   }
   if(pathname===root+"/quote-requests"){
    assert.deepEqual(body,{variantId:"paper-cups",quantity:1500,cityId:"lucknow",areaIds:areas.map(area=>area.id),fingerprint:estimate.fingerprint,designName:"My artwork"});
    requests=[draft];
    return send(res,draft,201);
   }
   if(pathname===root+"/quote-requests/ready/bma-checkout"){
    assert.deepEqual(body,{expectedTotalPaise:"500000",expectedBmaCredits:"5000"});
    assert.match(req.headers["idempotency-key"],/^[0-9a-f-]{36}$/i);
    attempts.push({key:req.headers["idempotency-key"],body});
    if(attempts.length===1){
     res.writeHead(503,{"Content-Type":"application/json"});
     res.end(JSON.stringify({error:{code:"STUDIO_TEST_AMBIGUOUS",message:"Fixture interrupted the receipt response"}}));
     return;
    }
    ready={...ready,finalQuote:{...ready.finalQuote,bmaPayment:{id:"bma-receipt",createdAt:now,credits:"5000"}}};
    balance="500";
    return send(res,ready.finalQuote,200);
   }
   throw Error("Unexpected POST "+pathname);
  }
  return send(res,[]);
 })().catch(error=>{
  console.error(error);
  if(!res.headersSent)res.writeHead(500,{"Content-Type":"application/json"});
  res.end(JSON.stringify({error:{message:"Mock checkout rejected an unexpected request"}}));
 });
});
await new Promise(resolve=>fixture.listen(port,"127.0.0.1",resolve));
let browser;
try{
 browser=await launchBrowser();
 for(const width of [768,390]){
  ready=request("ready","Approved artwork",{...quote,artworkHandoffConfirmed:true});
  balance="400";attempts.length=0;writes.length=0;requests=[];
  const context=await browser.newContext({viewport:{width,height:950}});
  await context.addCookies([{name:"advibe_dev_session",value:cookie,url:base}]);
  const page=await context.newPage();
  page.setDefaultTimeout(16000);
  await page.goto(base+"/advertiser/design-studio");
  await page.getByRole("heading",{name:"Product preview"}).waitFor();
  const planner=page.getByRole("region",{name:"Merchandise estimates"});
  const quantity=planner.getByLabel("Quantity");
  await quantity.waitFor();
  assert.equal(await quantity.getAttribute("min"),"1000");
  await quantity.fill("1500");
  await planner.getByText("Distribution areas · 0 of 8 selected").click();
  for(const area of areas)await planner.getByRole("checkbox",{name:area.name,exact:true}).check();
  await planner.getByRole("button",{name:"Calculate estimate"}).click();
  await planner.getByText(/Sample subtotal/).waitFor();
  const submit=planner.getByRole("button",{name:"Request final quote"});
  assert.equal(await submit.isDisabled(),true,"local artwork must be selected first");
  const png=await page.evaluate(()=>{
   const canvas=document.createElement("canvas");canvas.width=canvas.height=10;
   const ctx=canvas.getContext("2d");ctx.fillStyle="#8357ff";ctx.fillRect(0,0,10,10);
   return canvas.toDataURL("image/png").split(",")[1];
  });
  await page.getByLabel("Choose a PNG from this device").setInputFiles({name:"artist.png",mimeType:"image/png",buffer:Buffer.from(png,"base64")});
  await page.getByLabel("Design name",{exact:true}).fill("My artwork");
  await submit.click();
  await planner.getByText(/Your artwork was not sent/).waitFor();
  assert.equal(writes.length,2,"local PNG selection is not an upload");
  const orders=page.locator("#studio-orders");
  const approved=orders.getByRole("article").filter({hasText:"Approved artwork"});
  const blocked=orders.getByRole("article").filter({hasText:"Awaiting artwork"});
  const old=orders.getByRole("article").filter({hasText:"Legacy receipt"});
  await old.getByText("Paid with operating tokens",{exact:true}).waitFor();
  await blocked.getByText(/Checkout is unavailable/).waitFor();
  assert.equal(await blocked.getByRole("button",{name:/checkout/i}).count(),0);
  const review=approved.getByRole("button",{name:"Review BMA checkout"});
  await review.click();
  await approved.getByText(/Your available BMA credits do not cover/).waitFor();
  assert.equal(await approved.getByRole("button",{name:"Review and confirm"}).count(),0);
  assert.equal(attempts.length,0);
  balance="5500";
  await approved.getByRole("button",{name:"Refresh BMA details"}).click();
  await approved.getByRole("button",{name:"Review and confirm"}).click();
  const dialog=page.getByRole("dialog",{name:"Confirm Studio BMA payment"});
  await dialog.getByText(/5,000 BMA credits/).waitFor();
  assert.equal(attempts.length,0);
  await dialog.getByRole("button",{name:"Confirm BMA payment",exact:true}).click();
  await dialog.getByRole("button",{name:"Retry same payment"}).click();
  await approved.getByText("Paid with BMA",{exact:true}).waitFor();
  assert.deepEqual(attempts[0],attempts[1],"failed responses retry the exact same approved quote and idempotency key");
  await page.goto(base+"/advertiser/billing#studio-billing");
  const billing=page.locator("#studio-billing");
  await billing.getByText("Paid with BMA",{exact:true}).waitFor();
  await billing.getByText("Paid with operating tokens",{exact:true}).waitFor();
  assert.equal(await billing.getByRole("button",{name:/review and confirm|confirm bma payment/i}).count(),0);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await context.close();
  console.log(`Studio BMA checkout and historical billing verified at ${width}px`);
 }
}finally{
 await browser?.close();
 await new Promise(resolve=>fixture.close(resolve));
}
