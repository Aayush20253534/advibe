import assert from "node:assert/strict";
import { launchBrowser } from "./browser-engine.mjs";

const base=process.env.BASE_URL??"http://127.0.0.1:3101";
const browser=await launchBrowser();
try{
 for(const width of [320,390,768,1440]){
  const page=await browser.newPage({viewport:{width,height:870},reducedMotion:"reduce"});
  const campaign={
   id:"slot-test",ownerBusinessId:"workspace",title:"Campaign simulation",status:"draft",revision:2,
   creativeId:"creative",startDate:"2026-12-06",endDate:"2026-12-07",weekdays:[0,1],
   timeWindow:{start:"09:00",end:"21:00"},createdAt:"2026-12-05T10:00:00Z",updatedAt:"2026-12-05T10:00:00Z",
   planning:{objective:"awareness",industry:"",audience:"general",screenIds:[],budgetPaise:null,
    slotDurationSeconds:15,slotSelection:{areaId:"area",mode:"slots",value:25}},
  };
  const estimate={estimatedTotalPaise:50000,unitPricePaise:1000,screenCount:2,slotsPerDay:25,totalSlots:50,activeDays:2,slotDurationSeconds:15};
  let paid=false,allow=false,availableScreens=false,order=null,postCount=0,cancelCount=0,legacyCalls=0;
  const keys=new Set();
  page.setDefaultTimeout(12_000);
  await page.route("**/api/backend/**",async route=>{
   const path=new URL(route.request().url()).pathname.replace("/api/backend","");
   const fixtures={
    "/auth/session":{role:"advertiser",advertiserKycApproved:true,userId:"fixture",csrfToken:"fixture",expiresAt:new Date(Date.now()+3600000).toISOString()},
    "/me":{displayName:"Demo Advertiser"},
    "/businesses":[{id:"workspace",displayName:"Demo Studio"}],
    "/campaigns/slot-test":campaign,
    "/creatives":[{id:"creative",title:"Creative",placement:"bike_rear",approval:"approved"}],
   };
   if(path.startsWith("/campaign-slots/bma-hold/slot-test")){
    if(!allow)return route.fulfill({status:404,json:{error:{code:"NOT_FOUND",message:"Not found"}}});
    const active=order?.status==="PENDING_REVIEW"||order?.status==="APPROVED_WAITING_FOR_SCREENS";
    if(route.request().method()==="POST"){
     const key=route.request().headers()["idempotency-key"];
     assert.match(key,/^[0-9a-f-]{36}$/);
     assert.equal(keys.has(key),false);
     keys.add(key);
     assert.equal(route.request().headers()["x-csrf-token"],"fixture");
     if(path.endsWith("/cancel")){
      assert.deepEqual(route.request().postDataJSON(),{holdId:order.id});
      cancelCount++;
      order={...order,status:"CANCELLED"};
      return route.fulfill({json:{data:order}});
     }
     postCount++;
     assert.deepEqual(route.request().postDataJSON(),{expectedBma:"500",expectedRevision:2,expectedQuote:"quote-probe"});
     order={id:"hold-"+postCount,holdOnly:!paid,...(paid?{payment:{status:"PAID"}}:{}),status:"PENDING_REVIEW",heldBma:"500",expiresAt:"2026-12-07T12:00:00Z",decidedAt:null,decisionReason:null};
     if(paid)return route.fulfill({status:503,json:{error:{code:"UPSTREAM_UNAVAILABLE",message:"Temporary connection issue"}}});
     return route.fulfill({status:201,json:{data:order}});
    }
    return route.fulfill({json:{data:{holdOnly:!paid,campaignRevision:2,availableBma:active?"500":"1000",
     requiredBma:availableScreens?"500":null,estimate:availableScreens?estimate:null,quote:availableScreens&&!active?"quote-probe":null,
     canCheckout:availableScreens&&!active,reason:availableScreens?null:"No eligible Bike Bag screens are available.",order}}});
   }
   if(path.startsWith("/pricing/quotes")||path.startsWith("/reservations/holds"))legacyCalls++;
   return route.fulfill({json:{data:fixtures[path]??[]}});
  });
  const url=base+"/advertiser/campaigns/slot-test#campaign-checkout";
  const checkout=page.getByRole("region",{name:"Slot campaign checkout"});
  await page.goto(url);
  await checkout.getByText("BMA checkout is not available for this campaign.",{exact:false}).waitFor();
  assert.equal(await checkout.getByText("BMA campaign checkout",{exact:true}).count(),0);
  assert.equal(postCount,0);
  allow=true;
  await page.reload();
  await checkout.getByRole("heading",{name:"BMA campaign checkout"}).waitFor();
  await checkout.getByText("No eligible Bike Bag screens are available.",{exact:true}).waitFor();
  const confirm=checkout.getByRole("button",{name:"Confirm BMA hold"});
  const refresh=checkout.getByRole("button",{name:"Refresh checkout status"});
  assert.equal(await confirm.count(),0);
  availableScreens=true;
  await refresh.click();
  await checkout.getByText("Promotional BMA balance: 1,000 BMA available",{exact:true}).waitFor();
  assert.equal(await confirm.isDisabled(),true);
  await checkout.getByRole("checkbox",{name:/I agree to temporarily hold 500 BMA/}).check();
  assert.equal(await confirm.isEnabled(),true);
  await confirm.click();
  await checkout.getByText("Pending admin review",{exact:true}).waitFor();
  await checkout.getByText("Promotional BMA balance: 500 BMA available",{exact:true}).waitFor();
  assert.equal(await confirm.count(),0);
  assert.equal(postCount,1);
  order={...order,status:"APPROVED_WAITING_FOR_SCREENS"};
  await refresh.click();
  await checkout.getByText("Approved · waiting for screen assignment",{exact:true}).waitFor();
  await checkout.getByText("No screens have been booked. Your campaign is not running.",{exact:true}).waitFor();
  order={...order,status:"REJECTED",decisionReason:"No screen assigned"};
  await refresh.click();
  await checkout.getByText("Rejected by admin",{exact:true}).waitFor();
  await checkout.getByText("500 BMA released back to your available balance.",{exact:true}).waitFor();
  await checkout.getByText("Promotional BMA balance: 1,000 BMA available",{exact:true}).waitFor();
  await checkout.getByRole("checkbox",{name:/I agree to temporarily hold 500 BMA/}).check();
  await confirm.click();
  await checkout.getByText("Pending admin review",{exact:true}).waitFor();
  await checkout.getByRole("button",{name:"Cancel hold and release BMA"}).click();
  await checkout.getByText("Hold canceled",{exact:true}).waitFor();
  await checkout.getByText("Promotional BMA balance: 1,000 BMA available",{exact:true}).waitFor();
  assert.equal(legacyCalls,0,"Slot hold must never request a legacy quote or hold");
  assert.equal(postCount,2);assert.equal(cancelCount,1);
  if(width===390){
   paid=true;order=null;
   await refresh.click();
   const pay=checkout.getByRole("button",{name:"Pay with BMA",exact:true});
   await checkout.getByRole("checkbox",{name:/I agree to pay 500 BMA/}).check();
   await pay.click();
   await checkout.getByText("Pending admin review",{exact:true}).waitFor();
   assert.equal(await pay.count(),0,"A recorded payment with a lost response never asks for another debit");
   await checkout.getByText("500 BMA paid.",{exact:false}).waitFor();
   order={...order,status:"APPROVED_WAITING_FOR_SCREENS",deliveryState:"running"};
   await refresh.click();
   await checkout.getByText("Running",{exact:true}).waitFor();
   assert.equal(postCount,3,"Playback status does not send another checkout request");
  }
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)<=1);
  await page.close();
  console.log(width,"slot hold preview, explicit consent, review, cancellation, release and lock verified");
 }
}finally{await browser.close();}
