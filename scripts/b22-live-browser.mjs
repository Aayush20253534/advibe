import assert from "node:assert/strict";
import {launchBrowser} from "./browser-engine.mjs";
import {saveBrowserFailure} from "./browser-evidence.mjs";
import {ADMIN_ROOT,ADMIN_LOGIN,portalHome} from "../src/lib/admin-paths.mjs";
const BASE=process.env.BASE_URL||"http://127.0.0.1:3101";
const uid="11111111-1111-4111-8111-111111111111";
const campaignId="22222222-2222-4222-8222-222222222222";
const ownerId="33333333-3333-4333-8333-333333333333";
const creativeId="44444444-4444-4444-8444-444444444444";
const quoteId="55555555-5555-4555-8555-555555555555";
const holdId="66666666-6666-4666-8666-666666666666";
const slotCampaignId="77777777-7777-4777-8777-777777777777";
const cityId="88888888-8888-4888-8888-888888888888";
const areaId="99999999-9999-4999-8999-999999999999";
const pendingAssetId="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const pendingHold={id:holdId,holdOnly:true,heldBma:"1600",status:"PENDING_REVIEW",expiresAt:"2027-01-12T08:00:00Z",submittedWithPendingMedia:true};
const ensure=async(page,path)=>{await page.goto(BASE+path,{waitUntil:"domcontentloaded"});};
const browser=await launchBrowser();
let passes=0;
try{
 for(const role of ["advertiser","driver","admin"]){
  const context=await browser.newContext({baseURL:BASE});
  const page=await context.newPage();
  let loggedIn=false,tokenHeld=false,tokenConfirmed=false,analyticsApproved=false,slotHeld=false,checkoutUnavailable=false,driverOnboardingRequired=false,driverOnboardingApproved=false;
  const slotDraft=()=>mutations.findLast(x=>x.path==="/campaigns"||x.path==="/campaigns/"+slotCampaignId);
  const mutations=[];
  await page.route("**/api/backend/**",async route=>{
   const r=route.request(),url=new URL(r.url()),path=url.pathname.replace("/api/backend",""),method=r.method();
   const json=(status,data)=>route.fulfill({status,contentType:"application/json",
    headers:{"cache-control":"no-store"},body:JSON.stringify({data})});
   const failed=(status,code)=>route.fulfill({status,contentType:"application/json",
    body:JSON.stringify({error:{code,message:code}})});
   if(path==="/auth/login"&&method==="POST"){
    const body=JSON.parse(r.postData()??"{}");
    assert.equal(body.email,"verified@example.invalid");
    if(role==="admin")return json(202,{challengeId:uid,ticket:"x".repeat(43)});
    loggedIn=true;return json(200,{userId:uid,role});
   }
   if(path==="/auth/mfa/verify"&&role==="admin"&&method==="POST"){
    assert.equal(JSON.parse(r.postData()??"{}").code,"123456");
    loggedIn=true;return json(201,{userId:uid,role});
   }
   if(path==="/auth/session"){
    if(!loggedIn)return failed(401,"UNAUTHENTICATED");
    return json(200,{userId:uid,role,driverOnboardingRequired,driverOnboardingApproved,advertiserKycApproved:role==="advertiser",csrfToken:"a".repeat(64),
     expiresAt:"2028-01-01T00:00:00Z"});
   }
   if(!loggedIn)return failed(401,"UNAUTHENTICATED");
   if(method==="POST"||method==="PATCH"){
    assert.ok(r.headers()["x-csrf-token"],"CSRF forwarded for "+path);
    mutations.push({method,path,body:JSON.parse(r.postData()??"{}"),
     key:r.headers()["idempotency-key"]});
    if(path==="/campaign-slots/bma-hold/"+slotCampaignId){
     assert.equal(r.postDataJSON().expectedBma,"1600");slotHeld=true;return json(201,pendingHold);
    }
    if(path==="/campaigns")return json(201,{id:slotCampaignId,revision:1,status:"draft"});
    if(path==="/campaigns/"+slotCampaignId&&method==="PATCH")return json(200,{id:slotCampaignId,revision:2,status:"draft"});
    if(path==="/campaign-slots/preview"){
     const plan=r.postDataJSON();
     assert.deepEqual([plan.areaId,plan.durationSeconds,plan.mode,plan.value],[areaId,15,"slots",100]);
     return json(200,{screenCount:2,slotDurationSeconds:15,unitPricePaise:200,activeDays:8,maxSlotsPerScreenDay:2400,maxSlotsPerDay:4800,
      slotsPerDay:100,totalSlots:800,estimatedTotalPaise:160000,budgetRemainderPaise:null,bookable:false,
      funding:{availableBma:"50",exactEstimateBma:"1600",shortfallBma:"1550",assessment:"INSUFFICIENT_BMA",payable:false},
      checkout:{enabled:false,reason:"Shared slot checkout unavailable."}});
    }
    if(path==="/reservations/holds"){tokenHeld=true;return json(201,{id:holdId});}
    if(path==="/reservations/holds/"+holdId+"/token-redemption"){
     assert.deepEqual(JSON.parse(r.postData()??"{}"),{expectedTokens:"137",expectedBmaCredits:"50",useBma:true});
     assert.ok(r.headers()["idempotency-key"]);
     tokenConfirmed=true;return json(201,{holdId,tokens:"137",bmaCredits:"50",confirmed:true});
    }
    return json(200,{id:uid});
   }
   if(path==="/admin/review-queue-summary")return json(200,{
    asOf:"2026-12-06T10:00:00Z",campaigns:{count:0,capped:false},creatives:{count:0,capped:false},
    advertisers:{count:0,capped:false},drivers:{count:0,capped:false},
   });
   if(path==="/admin/reports")return json(200,{
    period:{from:"2026-10-01",to:"2026-10-31",timezone:"UTC"},definition:"Recorded backend results",
    counts:{newUsers:4,paidBookings:2},financial:{confirmedBookingGrossPaise:"37000",
     confirmedRefundsPaise:"7000"},currency:"INR"});
   if(path.startsWith("/admin/users"))return json(200,[{id:ownerId,
    displayName:"Driver Example",email:"driver@example.invalid",role:"driver",status:"active"}]);
   if(path==="/drivers/me/earnings")return json(200,{
    earnedPaise:22000,paidPaise:11000,availablePaise:11000,entries:[],playback:{
     today:"2026-12-08",first:"2026-11-09",timeZone:"Asia/Kolkata",asOf:"2026-12-08T07:00:00Z",
     fullDayPaise:50000,fullDayAirtimeMs:36000000,thirtyDayPaise:5000,days:[{day:"2026-12-08",airtimeMs:3600000,amountPaise:5000,screens:1}]}});
   if(path==="/drivers/me")return json(200,{id:uid,city:"Lucknow"});
   if(path==="/me/bma-wallet")return json(200,{
    accountId:"BMA-UTT-LKW-ADVERTISER-000042",hasCurrentId:true,balance:tokenConfirmed?"0":"50",
   });
   if(path==="/me/bma-transactions"){
    const data=[
     ...(tokenConfirmed?[{id:"booking",occurredAt:"2027-01-12T10:00:00.000000Z",kind:"campaign_booking",amount:"-50",expiresAt:null}]:[]),
     {id:"grant",occurredAt:"2027-01-11T10:00:00.000000Z",kind:"admin_grant",amount:"50",expiresAt:null},
    ];
    return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({data,meta:{nextCursor:null,limit:25}})});
   }
   if(path==="/me/token-wallet/"+ownerId)return json(200,{
    balanceTokens:tokenConfirmed?"113":"250",availableFundsPaise:tokenConfirmed?"11300":"25000",bookingRedemptionEnabled:true,
   });
   if(path==="/pricing/quotes/"+quoteId+"/token-booking")return json(200,{
    holdId:tokenHeld?holdId:null,expiresAt:tokenHeld?"2027-01-12T10:45:00Z":null,
    expired:false,tokens:tokenConfirmed||url.searchParams.get("useBma")==="true"?"137":"187",
    bmaSpendEnabled:true,bmaCredits:tokenConfirmed||url.searchParams.get("useBma")==="true"?"50":"0",
    balanceBma:tokenConfirmed?"0":"50",balanceTokens:tokenConfirmed?"113":"250",confirmed:tokenConfirmed,
   });
   if(path==="/payments/campaign-bookings")return json(200,tokenConfirmed?[{id:holdId,campaignId,campaignTitle:"Verified Campaign",tokens:"137",bmaCredits:"50",quoteTotalPaise:"18700",status:"confirmed",createdAt:"2027-01-12T10:00:00Z",reversedAt:null}]:[]);
   if(path==="/pricing/quotes")return json(200,[{id:quoteId,campaignId,businessId:ownerId,
    campaignTitle:"Verified campaign quote",totalPaise:"18700",taxPaise:"0",
    currency:"INR",expiresAt:"2027-01-13T10:45:00Z",screenIds:[creativeId]}]);
   if(path==="/campaign-slots/bma-hold/"+slotCampaignId&&checkoutUnavailable)return failed(503,"SLOT_CHECKOUT_RETRY");
   if(path==="/campaign-slots/bma-hold/"+slotCampaignId&&slotDraft()?.body.planning?.pendingMediaAssetId)
    return json(200,{holdOnly:true,availableBma:slotHeld?"400":"2000",campaignRevision:slotDraft()?.method==="PATCH"?2:1,
     estimate:slotHeld?null:{estimatedTotalPaise:160000,unitPricePaise:200,screenCount:2,slotsPerDay:100,totalSlots:800,activeDays:8,slotDurationSeconds:15},
     requiredBma:slotHeld?null:"1600",quote:slotHeld?null:"a".repeat(64),canCheckout:!slotHeld,
     awaitingCreativeChecks:true,reason:null,order:slotHeld?pendingHold:null});
   if(path==="/campaign-slots/bma-hold/"+slotCampaignId&&!slotDraft()?.body.creativeId)return json(200,{
    holdOnly:true,availableBma:"50",campaignRevision:1,estimate:null,requiredBma:null,quote:null,canCheckout:false,
    reason:"Use an approved Bike Bag creative with verified media.",order:null});
   if(path==="/campaign-slots/bma-hold/"+slotCampaignId)return json(200,{
    holdOnly:true,availableBma:"50",campaignRevision:1,estimate:{estimatedTotalPaise:160000,unitPricePaise:200,screenCount:2,slotsPerDay:100,totalSlots:800,activeDays:8,slotDurationSeconds:15},
    requiredBma:"1600",quote:null,canCheckout:false,reason:"Not enough BMA for this campaign.",order:null});
   if(path==="/businesses")return json(200,[{id:ownerId,displayName:"Business Example"}]);
   if(path==="/creatives/assets/"+pendingAssetId+"/thumbnail")return json(200,{canAdd:false,png:"iVBORw0KGgoAAAANSUhEUgAAAGAAAABICAIAAACGBWc0AAAAq0lEQVR4nO3QQRHAIADAMMDENCIVV1Ow65M9EgW9zmefwbd1O+DvDAoGBYOCQcGgYFAwKBgUDAoGBYOCQcGgYFAwKBgUDAoGBYOCQcGgYFAwKBgUDAoGBYOCQcGgYFAwKBgUDAoGBYOCQcGgYFAwKBgUDAoGBYOCQcGgYFAwKBgUDAoGBYOCQcGgYFAwKBgUDAoGBYOCQcGgYFAwKBgUDAoGBYOCQcGgYFB4Aac9AdkR83WgAAAAAElFTkSuQmCC"});
   if(path==="/creatives/assets")return json(200,[{id:pendingAssetId,mimeType:"video/mp4",state:"uploaded",uploadedAt:"2026-12-06T10:00:00Z"}]);
   if(path==="/creatives")return json(200,[{id:creativeId,title:"Creative One",placement:"bike_rear",approval:"approved",media:{state:"ready",processedMimeType:"video/mp4",width:1080,height:1920,displayAspectVerified:true,durationMs:10000}}]);
   if(path==="/campaign-slots/catalogue")return json(200,{states:[{id:"UP",name:"Uttar Pradesh",screenCount:2,
    cities:[{id:cityId,name:"Lucknow",screenCount:2,areas:[{id:areaId,name:"City centre",screenCount:2,rates:{"15":200}}]}]}],
    usableSecondsPerScreenDay:36000,window:{start:"09:00",end:"21:00",timeZone:"Asia/Kolkata"}});
   if(path==="/campaigns/"+slotCampaignId)return json(200,{id:slotCampaignId,ownerBusinessId:ownerId,creativeId:slotDraft()?.body.creativeId??null,title:"Example verified draft",status:"draft",revision:slotDraft()?.method==="PATCH"?2:1,
    bmaReview:slotHeld?{stage:"processing",expiresAt:pendingHold.expiresAt}:null,planning:slotDraft()?.body.planning,startDate:"2027-01-12",endDate:"2027-01-19",weekdays:[0,1,2,3,4,5,6],timeWindow:{start:"09:00",end:"21:00"}});
   if(path==="/reports/dashboard")return json(200,{
    businessId:ownerId,asOf:"2027-01-12T10:00:00Z",timezone:"Asia/Kolkata",
    metrics:{campaigns:slotDraft()?1:0,inReview:0,approved:0,readyCreatives:0},activity:[],topFormats:[],recentCreatives:[],
    recentCampaigns:slotDraft()?[{id:slotCampaignId,title:"Example verified draft",status:"draft",creative:null,
     planning:slotDraft()?.body.planning,startDate:"2027-01-12",endDate:"2027-01-19",createdAt:"2026-12-06"}]:[],
    coverage:null,
   });
   if(path==="/campaigns")return json(200,slotDraft()?[{id:slotCampaignId,ownerBusinessId:ownerId,title:"Example verified draft",status:"draft",bmaReview:slotHeld?{stage:"processing",expiresAt:pendingHold.expiresAt}:null,planning:slotDraft()?.body.planning,startDate:"2027-01-12",endDate:"2027-01-19",createdAt:"2026-12-06"}]:[{id:campaignId,ownerBusinessId:ownerId,title:"Verified Campaign",status:"draft"}]);
   if(path==="/campaigns/"+campaignId+"/analytics")return json(200,{
    period:{from:"2027-01-12",to:"2027-01-12",timeZone:"Asia/Kolkata"},
    qualifiedPlaybackCount:3,days:[{date:"2027-01-12",qualifiedPlaybackCount:3}],
    monitoring:{asOf:"2027-01-12T12:05:00Z",scheduledScreens:2,recentCheckInScreens:1,
     staleCheckInScreens:1,noCheckInScreens:0,lastCheckInAt:"2027-01-12T12:03:00Z",freshnessMinutes:5},
   });
   if(path==="/campaigns/"+campaignId+"/analytics/export"){
    const query=new URL(r.url()).searchParams;
    assert.equal(query.get("from"),"2027-01-12");
    assert.equal(query.get("to"),"2027-01-12");
    return route.fulfill({status:200,contentType:"text/csv",body:"service_date_ist,qualified_device_playbacks\r\n2027-01-12,3\r\n"});
   }
   if(path.startsWith("/campaigns/"))return json(200,{id:campaignId,ownerBusinessId:ownerId,creativeId,title:"Verified Campaign",status:analyticsApproved?"approved":"draft",revision:1,startDate:"2027-01-12",endDate:"2027-01-19",weekdays:[1,2,3,4,5],timeWindow:{start:"09:00",end:"21:00"}});
   if(path==="/notifications")return json(200,[{id:uid,title:"Service updated",body:"There is a new update",kind:"support",readAt:null}]);
   return json(200,[]);
  });
  await ensure(page,portalHome(role));
  if(role==="advertiser")await page.getByText("Secure advertiser access").waitFor();
   else if(role==="admin")await page.getByText("Secure Admin access").waitFor();
   else await page.getByText("Live session required").waitFor();
  assert.equal(await page.getByText("Continue as demo "+role).count(),0);
  await ensure(page,(role==="admin"?ADMIN_LOGIN:"/login")+"?next="+encodeURIComponent(portalHome(role)));
  await page.getByLabel("Email").fill("verified@example.invalid");
  await page.getByLabel("Password",{exact:true}).fill("valid-live-password");
  await page.getByRole("button",{name:"Sign in",exact:true}).click();
  if(role==="admin"){
   await page.getByRole("heading",{level:1,name:"Verify authenticator",exact:true}).waitFor();
   await page.getByLabel("Authenticator code").fill("123456");
   await page.getByRole("button",{name:"Verify authenticator"}).click();
  }
  // M3 shared portal shell: the signed-in portal shows its role navigation and a sign-out control.
  const portalName={advertiser:"Advertiser portal",admin:"Admin portal",driver:"Driver partner portal"}[role];
  await page.getByRole("navigation",{name:portalName}).waitFor();
  await page.getByRole("button",{name:"Sign out"}).waitFor();
  assert.equal(await page.getByText("DEMO DRIVER PORTAL").count(),0);
  if(role==="admin"){
   await ensure(page,ADMIN_ROOT);
   // M7 admin overview: readable labels with rupee amounts (37000 paise = Rs 370.00).
   const metric=page.getByText("Confirmed booking value",{exact:true}).locator("..");
   await metric.getByText("₹370.00",{exact:true}).waitFor();
   await ensure(page,ADMIN_ROOT+"/users");
   await page.getByText("Driver Example").waitFor();
   await page.getByRole("button",{name:"Manage"}).first().click();
   await page.getByLabel("Audit reason (minimum 20 characters)").fill("Reviewed suspension of test driver for verified policy violation.");
   await page.getByRole("button",{name:"Confirm account change"}).click();
   await page.getByRole("button",{name:"Manage"}).first().waitFor();
   assert.ok(mutations.some(x=>x.path.endsWith("/status")&&x.method==="PATCH"&&x.key));
  }else if(role==="driver"){
   await ensure(page,"/driver/earnings");
   // M6 driver screens: earnings show as rupee amounts (22000 paise = Rs 220.00).
   await page.getByText("₹220.00").waitFor();
   await page.getByText("Today’s playback earnings",{exact:true}).waitFor();
   await page.getByRole("list",{name:"Daily playback earnings"}).getByText("₹50.00",{exact:true}).waitFor();
   await ensure(page,"/driver/notifications");
   await page.getByText("Service updated").waitFor();
   await page.getByRole("button",{name:"Mark as read"}).first().click();
   await page.waitForTimeout(500);
   assert.ok(mutations.some(x=>x.path.endsWith("/read")));
   driverOnboardingRequired=true;
   await ensure(page,"/driver/earnings");
   await page.waitForURL("**/driver/onboarding");
   await page.getByRole("heading",{name:"Complete onboarding"}).waitFor();
   assert.equal(await page.getByRole("navigation",{name:"Driver partner portal"}).count(),0);
   await page.getByRole("navigation",{name:"Driver onboarding"}).getByRole("link",{name:"Verification"}).click();
   await page.getByRole("heading",{name:"Verification checklist"}).waitFor();
   driverOnboardingApproved=true;
   await ensure(page,"/driver/earnings");
   await page.getByText("₹220.00").waitFor();
  }else{
   await ensure(page,"/advertiser/create-campaign");
   // M5 stepped campaign flow on the same real campaign creation contract:
   // name and creative -> schedule -> review -> save draft.
   await page.getByLabel("Campaign name").fill("Example verified draft",{timeout:15000});
   await page.getByRole("radio",{name:/15 seconds/}).check();
   await page.getByRole("button",{name:"Continue to schedule"}).click();
   await page.getByLabel("First day").fill("2027-01-12");
   await page.getByLabel("Last day").fill("2027-01-19");
   await page.locator("#campaign-locations").getByRole("combobox",{name:"State",exact:true}).selectOption("UP");
   await page.locator("#campaign-locations").getByRole("combobox",{name:"City",exact:true}).selectOption(cityId);
   await page.locator("#campaign-locations").getByRole("combobox",{name:"Area",exact:true}).selectOption(areaId);
   await page.getByLabel("Slots per active day").fill("100");
   await page.getByText("100 of 4,800 available",{exact:true}).waitFor();
   assert.ok(await page.getByLabel("Slots per active day").evaluate(el=>Boolean(el.compareDocumentPosition(document.querySelector(".bma-slot-live"))&Node.DOCUMENT_POSITION_FOLLOWING)));
   const pendingCheckout=page.getByRole("button",{name:"Preview BMA checkout"});
   assert.equal(await pendingCheckout.isEnabled(),true);
   await pendingCheckout.click();
   assert.equal(new URL(page.url()).pathname,"/advertiser/create-campaign");
   let checkout=page.getByRole("region",{name:"Slot campaign checkout",exact:true});
   await checkout.getByText("Use an approved Bike Bag creative with verified media.").waitFor();
   assert.equal(await checkout.getByRole("button",{name:"Confirm BMA hold"}).count(),0);
   assert.equal(mutations.some(x=>x.method==="POST"&&x.path.includes("/bma-hold/")),false);
   await page.getByText("You can save now and add a creative later.",{exact:true}).waitFor();
   await page.getByRole("button",{name:"Save campaign draft"}).click();
   await page.waitForURL("**/advertiser/campaigns/"+slotCampaignId);
   await page.getByText("Draft",{exact:true}).waitFor();
   assert.equal(await page.getByRole("heading",{name:"Review",exact:true}).count(),0);
   assert.equal(mutations.find(x=>x.path==="/campaigns")?.body.creativeId,null);
   assert.equal(mutations.find(x=>x.path==="/campaigns")?.body.planning.qrDestinationUrl,undefined);
   await ensure(page,"/advertiser");
   const dashboardResume=page.getByRole("link",{name:"Resume draft Example verified draft",exact:true});
   const initialViewport=page.viewportSize();
   for(const width of [390,1440]){
    await page.setViewportSize({width,height:850});
    await dashboardResume.waitFor();
    assert.ok(await dashboardResume.evaluate(el=>{
     const label=el.querySelector("span")?.getBoundingClientRect();
     const arrow=el.querySelector("svg")?.getBoundingClientRect();
     return !!label&&!!arrow&&arrow.left>=label.right&&Math.abs((arrow.top+arrow.height/2)-(label.top+label.height/2))<2;
    }),"Resume draft keeps the arrow beside its label at "+width+"px");
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   }
   if(initialViewport)await page.setViewportSize(initialViewport);
   assert.equal(await dashboardResume.getAttribute("href"),"/advertiser/create-campaign?draft="+slotCampaignId);
   await dashboardResume.click();
   await page.getByRole("heading",{name:"Edit saved draft"}).waitFor();
   assert.equal(new URL(page.url()).searchParams.get("draft"),slotCampaignId);
   assert.equal(mutations.filter(x=>x.path==="/campaigns"||x.path==="/campaigns/"+slotCampaignId).length,1);
   assert.equal(await page.getByLabel("Campaign name").inputValue(),"Example verified draft");
   await page.getByRole("radio",{name:/Private video upload/}).check();
   await page.getByLabel("Website or social profile URL").fill("instagram.com/examplebrand");
   await page.getByText("100 of 4,800 available",{exact:true}).waitFor();
   await page.getByRole("button",{name:"Save draft changes",exact:true}).click();
   await page.waitForURL("**/advertiser/campaigns/"+slotCampaignId);
   await page.getByText("https://instagram.com/examplebrand",{exact:true}).waitFor();
   assert.equal(mutations.filter(x=>x.method==="POST"&&x.path==="/campaigns").length,1);
   assert.equal(mutations.filter(x=>x.method==="PATCH"&&x.path==="/campaigns/"+slotCampaignId).length,1);
   checkoutUnavailable=true;
   await ensure(page,"/advertiser/campaigns");
   await ensure(page,"/advertiser/campaigns/"+slotCampaignId+"#campaign-checkout");
   const retry=page.getByRole("button",{name:"Try again",exact:true});
   await retry.waitFor();
   checkoutUnavailable=false;
   await retry.click();
   await page.getByRole("link",{name:"Continue to BMA checkout",exact:true}).click();
   await page.getByRole("heading",{name:"BMA campaign checkout",exact:true}).waitFor();
   assert.equal(mutations.filter(x=>x.method==="POST"&&x.path.includes("/bma-hold/")).length,0);
   const confirm=page.getByRole("button",{name:"Confirm BMA hold",exact:true});
   assert.equal(await confirm.isDisabled(),true);
   await page.getByRole("checkbox",{name:/I agree to temporarily hold/}).check();
   await confirm.click();
   await page.waitForURL("**/advertiser/campaigns/"+slotCampaignId+"#campaign-checkout");
   await page.getByText("Pending admin review",{exact:true}).waitFor();
   await page.getByText("Processing",{exact:true}).waitFor();
   const savedSlot=slotDraft();
   assert.equal(savedSlot?.body.planning.qrDestinationUrl,"https://instagram.com/examplebrand");
   assert.deepEqual(savedSlot?.body.planning.slotSelection,{areaId,mode:"slots",value:100});
   assert.equal(savedSlot?.body.planning.slotDurationSeconds,15);
   assert.equal(savedSlot?.body.planning.pendingMediaAssetId,pendingAssetId);
   assert.equal(savedSlot?.body.creativeId,null);
   await ensure(page,"/advertiser/campaigns");
   await page.getByRole("row",{name:/Example verified draft/}).getByText("Processing",{exact:true}).waitFor();
   const thumb=page.getByRole("row",{name:/Example verified draft/}).getByRole("img",{name:"Uploaded creative preview"});
   await thumb.waitFor();
   await thumb.evaluate(img=>img.decode());
   assert.equal(await thumb.evaluate(img=>img.naturalWidth),96);
   assert.equal(mutations.some(x=>x.path.includes("/token-redemption")),false);
   await ensure(page,"/advertiser/billing");
   await page.getByRole("heading",{name:"Campaign booking receipts"}).waitFor();
   const balances=page.locator("section.bma-adv-panel").filter({has:page.getByRole("heading",{name:"Available balances",exact:true})});
   await balances.getByText("Available Funds",{exact:true}).waitFor();
   await balances.getByText("₹250.00",{exact:true}).waitFor();
   await balances.getByText("Available BMA",{exact:true}).waitFor();
   await balances.getByText("50 BMA",{exact:true}).waitFor();
   const bmaActivity=page.getByRole("list",{name:"BMA activity"});
   await bmaActivity.getByText("BMA added by admin",{exact:true}).waitFor();
   await bmaActivity.getByText("+50 BMA",{exact:true}).waitFor();
   assert.equal(await page.getByRole("button",{name:"Review token booking"}).count(),0);
   analyticsApproved=true;
   await ensure(page,"/advertiser/campaigns/"+campaignId);
   await page.getByRole("link",{name:"50 BMA credits, open Billing"}).waitFor();
   await page.getByRole("button",{name:"Review token booking"}).click();
   const confirmTokens=page.getByRole("button",{name:"Confirm and use 187 tokens"});
   await confirmTokens.waitFor();
   assert.equal(tokenConfirmed,false);
   // Reload and recover the existing hold without reserving a second time.
   await ensure(page,"/advertiser/campaigns/"+campaignId);
   await page.getByRole("link",{name:"50 BMA credits, open Billing"}).waitFor();
   await page.getByRole("button",{name:"Review token booking"}).click();
   await page.getByRole("checkbox",{name:/Apply BMA credits/}).click();
   await page.getByText("₹50 off the campaign total",{exact:false}).waitFor();
   await page.getByRole("button",{name:"Confirm and use 137 tokens + 50 BMA"}).click();
   await page.getByText("Booking confirmed. 137 operating tokens deducted. 50 BMA credits used.").waitFor();
   assert.equal(mutations.filter(x=>x.path==="/reservations/holds").length,1);
   assert.equal(mutations.some(x=>x.path.startsWith("/payments/orders")),false);
   await page.getByText("113",{exact:true}).waitFor();
   await page.getByRole("link",{name:"0 BMA credits, open Billing"}).waitFor();
   await ensure(page,"/advertiser/billing");
   await page.getByText("137 operating tokens · 50 BMA",{exact:true}).waitFor();
   await balances.getByText("₹113.00",{exact:true}).waitFor();
   await balances.getByText("0 BMA",{exact:true}).waitFor();
   await bmaActivity.getByText("Campaign booking",{exact:true}).waitFor();
   await bmaActivity.getByText("−50 BMA",{exact:true}).waitFor();
   await page.getByRole("link",{name:"Verified Campaign",exact:true}).waitFor();
   assert.equal(await page.getByRole("button",{name:"Review token booking"}).count(),0);
   await ensure(page,"/advertiser/campaigns/"+campaignId);
   await page.getByRole("heading",{name:"Delivery analytics"}).waitFor();
   await page.getByText("Estimated human views: not measured.").waitFor();
   await page.getByRole("heading",{name:"Current screen check-ins"}).waitFor();
   const download=page.waitForEvent("download");
   await page.getByRole("button",{name:"Export CSV"}).click();
   assert.equal((await download).suggestedFilename(),"blinkmyad-playback-2027-01-12-2027-01-12.csv");

  }
  passes++;await context.close();
 }
 console.log("B22 live browser API-mode role flows passed: "+passes+"/3");
}catch(error){await saveBrowserFailure(browser,"role-flows",error);throw error;}
finally{await browser.close();}

if((process.env.PLAYWRIGHT_BROWSER??"chromium")==="chromium"){
 await import("./advertiser-slot-hold-browser.mjs");
 await import("./slot-order-admin-browser.mjs");
}
