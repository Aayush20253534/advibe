import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {launchBrowser} from "./browser-engine.mjs";

const base=process.env.BASE_URL??"http://127.0.0.1:3101";
const browser=await launchBrowser();
const fixture=[
 {id:"business-a",displayName:"Bicycle Media"},
 {id:"business-b",displayName:"Empty Business"},
];
const campaigns=[
 {id:"record-a",ownerBusinessId:"business-a",title:"=1+1",status:"approved",startDate:"2026-12-01",endDate:"2026-12-08",revision:2},
 {id:"record-not-owned",ownerBusinessId:"other",title:"Do not expose this row",status:"approved",startDate:"2026-12-01",endDate:"2026-12-08",revision:1},
];
try{
 for(const width of [320,1440]){
  const page=await browser.newPage({viewport:{width,height:900},reducedMotion:"reduce"});
  await page.route("**/api/backend/**",route=>{
   const url=new URL(route.request().url()),path=url.pathname.substring("/api/backend".length),businessId=url.searchParams.get("businessId");
   let data=[];
   if(path==="/auth/session")data={role:"advertiser",advertiserKycApproved:true,userId:"fixture",csrfToken:"fixture",expiresAt:new Date(Date.now()+3600000).toISOString()};
   if(path==="/me")data={displayName:"Example Advertiser"};
   if(path==="/businesses")data=fixture;
   if(path==="/campaigns"){
    assert.ok(["business-a","business-b"].includes(businessId),"History must be scoped to the selected business");
    data=businessId==="business-a"?campaigns:[];
   }
   if(path==="/reports/dashboard"){
    assert.ok(["business-a","business-b"].includes(businessId),"Report totals must be scoped to the selected business");
    const populated=businessId==="business-a";
    data={businessId,asOf:"2026-12-01T09:30:00Z",
     metrics:{campaigns:populated?25:0,inReview:populated?4:0,approved:populated?18:0,totalSpendPaise:populated?"4500099":"0"},
     statusCounts:populated?{approved:18,submitted:4,draft:3}:{},
     activity:Array.from({length:12},(_,i)=>({day:"2026-12-"+String(i+1).padStart(2,"0"),count:populated&&i===11?3:populated&&i===1?7:0}))};
   }
   return route.fulfill({json:{data,meta:{nextCursor:null}}});
  });
  await page.goto(base+"/advertiser/reports");
  const report=page.locator(".bma-report");
  await report.getByRole("heading",{name:"Campaign overview"}).waitFor();
  await report.getByText("₹45,000.99",{exact:true}).waitFor();
  assert.deepEqual(await report.locator(".bma-report-kpi strong").allTextContents(),["25","4","18","₹45,000.99"]);
  const history=report.getByRole("table",{name:"Campaign history for Bicycle Media"});
  await history.getByRole("link",{name:"=1+1"}).waitFor();
  assert.equal(await history.getByText("Do not expose this row").count(),0,"No foreign business record can render");
  assert.equal(await history.getByRole("link",{name:"=1+1"}).getAttribute("href"),"/advertiser/campaigns/record-a");
  await report.getByRole("button",{name:"7D"}).click();
  assert.equal(await report.locator(".bma-report-chart-total strong").innerText(),"3");
  await report.getByRole("button",{name:"30D"}).click();
  assert.equal(await report.locator(".bma-report-chart-total strong").innerText(),"10");
  assert.equal(await report.getByRole("button",{name:"30D"}).getAttribute("aria-pressed"),"true");
  const [download]=await Promise.all([page.waitForEvent("download"),report.getByRole("button",{name:"Download CSV"}).click()]);
  const contents=await readFile(await download.path(),"utf8");
  assert.ok(contents.includes('"\'=1+1"'),"Spreadsheet formula prefix escaped");
  assert.ok(!contents.includes("Do not expose this row"),"No other business record can export");
  assert.equal(download.suggestedFilename(),"blinkmyad-campaign-report.csv");
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),"Reports fit "+width+"px width");
  await page.locator(".bma-ref-heading-actions select").selectOption(fixture[1].id);
  await report.getByText("No campaign records on this page.").waitFor();
  assert.equal(await report.getByRole("button",{name:"Download CSV"}).isDisabled(),true);
  assert.equal(await report.getByText("Do not expose this row").count(),0);
  await page.close();
 }
 console.log("Advertiser Reports: campaign scope, date range, CSV and responsive layout verified.");
}finally{await browser.close();}
