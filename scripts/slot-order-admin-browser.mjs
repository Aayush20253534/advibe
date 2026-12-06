import assert from "node:assert/strict";
import {launchBrowser} from "./browser-engine.mjs";

const browser=await launchBrowser();
const base=process.env.BASE_URL??"http://127.0.0.1:3101";
const now=new Date().toISOString();
try{
 for(const width of [768,390]){
  const page=await browser.newPage({viewport:{width,height:1000}});
  page.setDefaultTimeout(12000);
  const orders=["First campaign","Second campaign"].map((campaignTitle,i)=>({
   id:"hold-"+i,campaignId:"88888888-8888-4888-8888-"+String(i).padStart(12,"0"),campaignTitle,businessId:"business-"+i,businessDisplayName:"Fixture advertiser",status:"PENDING_REVIEW",
   heldBma:"1250",createdAt:now,expiresAt:new Date(Date.now()+86400000).toISOString(),decidedAt:null,decisionReason:null,holdOnly:true,
   snapshot:{cityName:"Lucknow",areaName:"Aliganj",durationSeconds:30,estimate:{totalSlots:5,screenCount:2}},
  }));
  const requests=[];
  await page.route("**/api/backend/**",async route=>{
   const req=route.request(),url=new URL(req.url());
   const path=url.pathname.replace("/api/backend","");
   if(path==="/auth/session")return route.fulfill({json:{data:{role:"admin",csrfToken:"fixture-csrf",userId:"admin-fixture",expiresAt:new Date(Date.now()+3600000).toISOString()}}});
   if(path==="/admin/review-queue-summary"){
    const bucket={count:0,capped:false};
    return route.fulfill({json:{data:{asOf:now,campaigns:bucket,creatives:bucket,drivers:bucket,advertisers:bucket}}});
   }
   if(path==="/campaigns"){
    const rows=orders.map(o=>({id:o.campaignId,title:o.campaignTitle,status:"draft",revision:1,startDate:"2027-01-12",endDate:"2027-01-13",
     bmaReview:{stage:"processing",expiresAt:o.expiresAt}}));
    return route.fulfill({json:{data:rows,meta:{}}});
   }
   if(path==="/admin/campaign-slots/bma-holds"){
    const status=url.searchParams.get("status");
    const campaignId=url.searchParams.get("campaignId");
    return route.fulfill({json:{data:{orders:orders.filter(order=>(!status||status===order.status)&&(!campaignId||order.campaignId===campaignId)),canReject:!campaignId}}});
   }
   if(path.endsWith("/decision")){
    const body=req.postDataJSON(),headers=req.headers();
    const order=orders.find(entry=>path.endsWith("/"+entry.id+"/decision"));
    assert.ok(order);assert.equal(req.method(),"POST");
    assert.equal(headers["x-csrf-token"],"fixture-csrf");assert.ok(headers["idempotency-key"]);
    assert.ok(body.reason.length>=12);
    requests.push({id:order.id,key:headers["idempotency-key"],body});
    if(requests.length===1)return route.fulfill({status:503,json:{error:{code:"UNAVAILABLE",message:"Temporary fixture error"}}});
    order.status=body.decision==="APPROVED"?"APPROVED_WAITING_FOR_SCREENS":"REJECTED";
    order.decidedAt=now;order.decisionReason=body.reason;
    return route.fulfill({json:{data:order}});
   }
   return route.fulfill({json:{data:[],meta:{}}});
  });
  await page.goto(base+"/0000BMA0/admin/campaigns");
  const campaignRow=page.getByRole("row",{name:/First campaign/});
  await campaignRow.getByText("Processing",{exact:true}).waitFor();
  assert.equal(await campaignRow.getByText("Draft",{exact:true}).count(),0);
  await campaignRow.getByRole("link",{name:"Review slot order",exact:true}).click();
  await page.getByRole("heading",{name:"Slot order approvals",exact:true}).waitFor();
  await page.getByText("Aliganj · Lucknow",{exact:true}).waitFor();
  assert.equal(new URL(page.url()).searchParams.get("campaignId"),orders[0].campaignId);
  assert.equal(await page.getByRole("button",{name:"Open order for Second campaign"}).count(),0);
  assert.equal(await page.locator("option[value=REJECTED]").filter({hasText:"Reject (authenticator required)"}).evaluate(option=>option.disabled),true);
  const reason=page.getByLabel("Decision reason");
  assert.equal(await page.getByRole("button",{name:"Review decision"}).isDisabled(),true);
  await reason.fill("Creative and schedule reviewed");
  await page.getByRole("button",{name:"Review decision"}).click();
  await page.getByRole("button",{name:"Confirm decision"}).click();
  await page.getByRole("button",{name:"Retry same request"}).click();
  await page.getByText(/BMA remains on hold and the order is waiting for screens/).waitFor();
  assert.deepEqual(requests[0],requests[1],"ambiguous retries reuse the same idempotency key and body");
  await page.getByRole("link",{name:"See all slot orders",exact:true}).click();
  await page.getByRole("button",{name:"Open order for Second campaign"}).click();
  await page.getByLabel("Decision",{exact:true}).selectOption("REJECTED");
  await reason.fill("Creative is unsuitable for this placement");
  await page.getByRole("button",{name:"Review decision"}).click();
  await page.getByRole("heading",{name:"Reject order and release BMA?"}).waitFor();
  await page.getByRole("button",{name:"Confirm decision"}).click();
  await page.getByText(/the BMA hold released/).waitFor();
  await page.getByLabel("Order status").selectOption("REJECTED");
  await page.getByRole("button",{name:"Open order for Second campaign"}).waitFor();
  assert.equal(await page.getByRole("button",{name:"Open order for First campaign"}).count(),0);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  assert.equal(requests.length,3);
  console.log(`Slot order admin verified at ${width}px`);
  await page.close();
 }
}finally{await browser.close();}
