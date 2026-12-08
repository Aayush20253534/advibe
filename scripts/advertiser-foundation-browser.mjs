import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { launchBrowser } from "./browser-engine.mjs";

// Synthetic records stay inside the intercepted browser context.
const base = process.env.BASE_URL || "http://127.0.0.1:3101";
const out = process.env.CAPTURE_DIR;
const capacityOnly=process.env.ADVERTISER_CAPACITY_ONLY==="1";
if (out) await mkdir(out, { recursive: true });
const browser = await launchBrowser();
try {
  for (const [width, height] of [
    [1440, 900],
    [768, 1024],
    [390, 844],
    [1536, 1024],
    [320, 640],
  ]) {
    const page = await browser.newPage({ viewport: { width, height }, reducedMotion: "reduce" });
    page.setDefaultTimeout(30000);
    const businesses = [
      "Example Studio",
      "Empty workspace",
      "Offline workspace",
      "Partial workspace",
      "Counts unavailable",
    ].map((displayName, i) => ({ id: String(i + 1), displayName }));
    const rows = ["Winter launch", "City lights", "Festival collection"].map((title, i) => ({
      id: String(i),
      creativeId: String(i),
      title,
      status: ["draft", "submitted", "approved"][i],
      createdAt: new Date().toISOString(),
      updatedAt: "2026-12-01",
      startDate: "2026-12-10",
      endDate: "2026-12-17",
      weekdays: [0,1,2,3,4,5,6],
      ...(i===2?{delivery:{areaName:"Teliyarganj",cityName:"Prayagraj",durationSeconds:15,bookedSlots:40,
        completedSlots:6,confirmedPlays:23,airtimeMs:92000,viewRange:{min:12,max:48},paidBma:"5400",lastPlayedAt:"2026-12-07T08:55:00Z",approved:true}}:{}),
    }));
    const fixtures = {
      "/auth/session": {
        role: "advertiser",
        advertiserKycApproved: true,
        userId: "fixture",
        csrfToken: "fixture",
        expiresAt: new Date(Date.now() + 3600000).toISOString(),
      },
      "/me": { displayName: "Demo Advertiser" },
      "/businesses": businesses,
      "/campaigns": rows,
      "/creatives": rows.map((r, i) => ({
        ...r,
        placement: ["bike_rear", "car_interior", "auto_rear"][i],
        approval: "approved",
      })),
      "/inventory/screens": [{id:"screen-fixture",placement:"bike_rear",location:"Example area",city:"Lucknow"}],
      "/public/pilot-city": {city:{id:"fixture-pilot",slug:"jaipur",name:"Jaipur",timeZone:"Asia/Kolkata",countryCode:"IN",centerLat:26.9124,centerLng:75.7873}},
      "/public/locations": [{ id: "area", name: "Example area", city: "Lucknow" }],
    };
    let release;
    const pending = new Promise((resolve) => {
      release = resolve;
    });
    let unavailableList=true,dashboardCalls=0,firstCampaignPageReads=0,capacityUnavailable=false,heldTime=0;
    await page.route("**/api/backend/**", async (route) => {
      const url = new URL(route.request().url()),
        id = url.searchParams.get("businessId");
      if(url.pathname.endsWith("/reports/dashboard"))dashboardCalls++;
      if(id==="4"&&url.pathname.endsWith("/campaigns"))await pending;
      const failedCampaignList=unavailableList&&id==="3"&&url.pathname.endsWith("/campaigns");
      if(failedCampaignList||(id==="3"&&url.pathname.endsWith("/reports/dashboard"))||(id==="5"&&url.pathname.endsWith("/reports/campaign-summary"))||(id==="4"&&url.pathname.endsWith("/creatives")))
        return route.fulfill({
          status: 503,
          headers:{"x-request-id":"11111111-0000-4000-8000-000000000001"},
          json: { error: { code: "OFFLINE", message: "Test service unavailable" } },
        });
      if (url.pathname.endsWith("/studio/quote-requests")) {
        return route.fulfill({json:{data:[{id:"studio-paper",status:"REQUESTED",designName:"Summer cups",createdAt:"2026-12-05T10:00:00Z",
          estimate:{productId:"cups",label:"Paper cups",quantity:1000,unitPaise:350,subtotalPaise:350000,placeholderPricing:true,
          distribution:{city:"Lucknow",citySlug:"lucknow",areas:["Hazratganj","Gomti Nagar"]}}}]}});
      }
      if (url.pathname.endsWith("/campaign-slots/catalogue")) {
        return route.fulfill({json:{data:{states:[
          {id:"up",name:"Uttar Pradesh",screenCount:2,cities:[{id:"lucknow",name:"Lucknow",screenCount:2,areas:[{id:"hn",name:"Hazratganj",screenCount:2,population:{min:20000,max:40000},dailyVisitBenchmark:{min:10000,max:12000,scope:"Metro station",basis:"Reported passenger movements",source:"https://example.com/count"},rates:{"10":500,"15":1000,"30":1500}}]}]},
          {id:"mh",name:"Maharashtra",screenCount:0,cities:[{id:"mumbai",name:"Mumbai",screenCount:0,areas:[{id:"bor",name:"Borivali",screenCount:0,screenBasis:"paired",dailyVisitBenchmark:{min:3200,max:3200,scope:"Station passengers",basis:"Station only",source:"https://example.com/station"},rates:{}}]}]},
        ],usableSecondsPerScreenDay:36000,window:{start:"09:00",end:"21:00",timeZone:"Asia/Kolkata"}}}});
      }
      if (url.pathname.endsWith("/campaign-slots/availability")) {
        const areaId=url.searchParams.get("areaId"),date=url.searchParams.get("date"),durationSeconds=Number(url.searchParams.get("durationSeconds"));
        assert.ok(["bor","hn"].includes(areaId));assert.match(date,/^2026-12-1[0-7]$/);assert.equal(durationSeconds,15);
        if(capacityUnavailable)return route.fulfill({status:503,json:{error:{code:"CAPACITY_UNAVAILABLE",message:"Capacity unavailable"}}});
        const screenBasis="paired",screenCount=areaId==="bor"?0:2,totalSeconds=screenCount*36000;
        const exclusiveSeconds=areaId==="hn"&&date==="2026-12-11"?36000:0;
        const heldSeconds=areaId==="hn"?heldTime:0,remainingSeconds=totalSeconds-heldSeconds-exclusiveSeconds;
        return route.fulfill({json:{data:{areaId,date,durationSeconds,screenBasis,screenCount,totalSeconds,heldSeconds,exclusiveSeconds,remainingSeconds,
          totalSlots:totalSeconds/durationSeconds,remainingSlots:remainingSeconds/durationSeconds,updatedAt:"2026-12-10T07:00:00Z"}}});
      }
      if (url.pathname.endsWith("/campaign-slots/preview")) {
        const input=route.request().postDataJSON();
        assert.equal(input.businessId,"1");assert.equal(input.areaId,"hn");assert.equal(input.durationSeconds,15);
        assert.equal(input.startDate,"2026-12-10");assert.equal(input.endDate,"2026-12-17");assert.deepEqual(input.weekdays,[0,1,2,3,4,5,6]);
        assert.equal(input.value,{slots:5,daily:25000,weekly:175000}[input.mode]);
        const slotsPerDay=input.mode==="slots"?5:25;
        return route.fulfill({json:{data:{screenCount:2,slotDurationSeconds:15,unitPricePaise:1000,activeDays:8,maxSlotsPerScreenDay:2400,maxSlotsPerDay:4800,
          slotsPerDay,totalSlots:slotsPerDay*8,potentialReach:input.mode==="slots"?{min:8,max:67}:{min:41,max:334},estimatedTotalPaise:1000*slotsPerDay*8,budgetRemainderPaise:input.mode==="slots"?null:0,
          funding:{availableBma:"500",exactEstimateBma:String(10*slotsPerDay*8),shortfallBma:String(Math.max(0,10*slotsPerDay*8-500)),assessment:input.mode==="slots"?"ESTIMATE_COVERED":"INSUFFICIENT_BMA",payable:false},
          bookable:false,checkout:{enabled:false,reason:"Slot checkout is not available."}}}});
      }
      if (url.pathname.endsWith("/pricing/slot-preview")) {
        const input=route.request().postDataJSON();
        assert.equal(input.businessId,"1");assert.equal(input.durationSeconds,30);assert.equal(input.playsPerDay,100);assert.deepEqual(input.screenIds,["screen-fixture"]);
        return route.fulfill({json:{data:{bookable:false,screenDays:8,selectedDays:8,screenCount:1,legacyBlockedDays:2,capacity:{usableSeconds:36000,requestedSecondsPerScreenDay:3000,maxPlaysPerScreenDay:1200,maxIdenticalCampaigns:12,fits:true},totals:{subtotalPaise:800000,taxPaise:0,totalPaise:800000}}}});
      }
      if (url.pathname.endsWith("/campaigns/2")) return route.fulfill({json:{data:{
        ...rows[2],ownerBusinessId:"1",status:"approved",revision:1,timeWindow:{start:"09:00",end:"18:00"},
      }}});
      if (url.pathname.endsWith("/payments/campaign-bookings")) return route.fulfill({json:{data:[{
        id:"receipt",campaignId:"2",campaignTitle:"Festival collection",tokens:"200",bmaCredits:"50",quoteTotalPaise:"25000",
        status:"confirmed",createdAt:"2026-12-05T10:00:00Z",reversedAt:null,
      }]}});
      if(url.pathname.endsWith("/reports/campaign-summary")){
        return route.fulfill({json:{data:{businessId:id,total:id==="2"?0:125,statusCounts:id==="2"?{}:{draft:53,submitted:12,approved:60}}}});
      }
      if (url.pathname.endsWith("/reports/dashboard")) {
        const records=id==="2"?[]:rows;
        const creativeRecords=id==="2"?[]:fixtures["/creatives"];
        return route.fulfill({json:{data:{businessId:id,asOf:new Date().toISOString(),timezone:"Asia/Kolkata",statusCounts:id==="2"?{}:{draft:53,submitted:12,approved:60},metrics:{campaigns:id==="2"?0:125,inReview:id==="2"?0:12,approved:id==="2"?0:60,readyCreatives:id==="2"?0:40,impressions:null,potentialReach:id==="1"?{min:120,max:440}:null,totalSpendPaise:id==="5"?null:id==="2"?"0":"125000",bmaDeliveredSpendPaise:id==="5"?null:id==="2"?"0":"82800",activeLocations:id==="5"?null:2},activity:Array.from({length:90},(_,i)=>({day:new Date(Date.now()-(89-i)*86400000).toISOString().slice(0,10),count:id==="2"?0:i===89?3:0})),topFormats:id==="2"?[]:[{placement:"bike_rear",count:80},{placement:"car_interior",count:20}],recentCampaigns:records.map((row,i)=>({...row,creative:creativeRecords[i]})),recentCreatives:creativeRecords,coverage:id==="5"?null:{city:"Lucknow",publishedLocations:1,zones:1},unavailable:id==="5"?["coverage","spend","deliveredSpend"]:[]}}});
      }
      if(url.pathname.endsWith("/campaigns")&&url.searchParams.has("sort")){if(id==="1"&&url.searchParams.size===3)firstCampaignPageReads++;const q=url.searchParams.get("q")??"",status=url.searchParams.get("status"),placement=url.searchParams.get("placement");const records=id==="2"?[]:rows.filter((r,i)=>r.title.toLowerCase().includes(q.toLowerCase())&&(!status||r.status===status)&&(!placement||fixtures["/creatives"][i].placement===placement));return route.fulfill({json:{data:records.map(r=>({...r,ownerBusinessId:id,creative:id==="4"?null:fixtures["/creatives"].find(c=>c.id===r.creativeId)})),meta:{nextCursor:null}}});}
      return route.fulfill({
        json: {
          data: id === "2" ? [] : (fixtures[url.pathname.replace("/api/backend", "")] ?? []),
        },
      });
    });
    for (const path of capacityOnly?["/create-campaign"]:["", "/create-campaign", "/campaigns"]) {
      const dashboardCallsBefore=dashboardCalls;
      await page.goto(base + "/advertiser" + path);
      await page.locator("#advertiser-content").waitFor();
      await page.waitForLoadState("networkidle");
      await page.evaluate(async () => {
        await document.fonts.ready;
        await Promise.all(
          [...document.images].map((i) => {
            i.loading = "eager";
            return i.decode().catch(() => {});
          }),
        );
      });
      assert.equal(await page.locator("#advertiser-content").count(), 1);
      if (!process.env.BASELINE && path==="") {
        await page.getByRole("img",{name:/Starting in Jaipur/}).waitFor();
        assert.equal(await page.locator('[data-pilot-marker="jaipur"]').count(),1,"Dashboard maps the catalogue city instead of a baked-in pilot");
        await page.getByText("125",{exact:true}).waitFor();
        const cards=page.locator(".bma-work-dash-metrics .bma-ref-kpi");
        assert.deepEqual(await cards.locator(".bma-ref-kpi-copy span").allTextContents(),
          ["Total campaigns","Views","Total Spend","Active Locations"]);
        assert.deepEqual(await cards.locator(".bma-ref-kpi-copy strong").allTextContents(),["125","120–440","₹2,078.00","2"]);
        assert.equal(await page.locator("tbody tr").count(),3);
        await page.getByRole("heading", { name: "Bike-mounted LED screens" }).waitFor();
        assert.equal(await page.getByRole("region",{name:"Campaign records"}).count(),1);
        assert.equal(await page.getByRole("link",{name:"Water bottles",exact:true}).getAttribute("href"),"/advertiser/design-studio");
        await page.getByRole("button",{name:"7D",exact:true}).click();
        assert.equal(await page.getByRole("button",{name:"7D",exact:true}).getAttribute("aria-pressed"),"true");
        const selector=page.locator(".bma-ref-heading-actions select");
        await selector.selectOption("2");
        await page.getByText("No campaigns created yet.",{exact:false}).waitFor();
        assert.equal(await page.locator(".bma-ref-kpi-copy strong").first().innerText(),"0");
        assert.equal(await cards.filter({hasText:"Total Spend"}).locator("strong").innerText(),"₹0.00");
        assert.equal(await page.locator("tbody tr").count(),0);
        await selector.selectOption("3");
        await page.getByText("Test service unavailable",{exact:false}).first().waitFor();
        await page.getByText("Support reference: 11111111-0000-4000-8000-000000000001",{exact:true}).waitFor();
        assert.equal(await page.locator(".bma-ref-kpi-copy strong").first().innerText(),"—");
        await selector.selectOption("5");
        await page.getByText("Some dashboard totals are temporarily unavailable.",{exact:false}).waitFor();
        assert.deepEqual(await cards.locator(".bma-ref-kpi-copy strong").allTextContents(),["125","—","—","—"]);
        assert.equal(await page.locator("tbody tr").count(),3);
        await selector.selectOption("1");
        await page.getByText("125",{exact:true}).waitFor();
      }
      if(!process.env.BASELINE&&path==="/campaigns"){
        await page.getByRole("heading",{name:"My campaigns",exact:true}).waitFor();
        assert.equal(dashboardCalls,dashboardCallsBefore,"My Campaigns must not request the Dashboard API");
        const table=page.getByRole("region",{name:"Campaign records",exact:true});
        await table.getByRole("columnheader",{name:"Spend & payment",exact:true}).waitFor();
        const campaign=table.getByRole("row").filter({hasText:"Festival collection"});
        await campaign.getByText("Teliyarganj",{exact:true}).waitFor();
        await campaign.getByText("6 / 40 completed",{exact:true}).waitFor();
        await campaign.getByText("23 confirmed",{exact:true}).waitFor();
        await table.getByRole("columnheader",{name:"Views",exact:true}).waitFor();
        await campaign.getByText("12–48",{exact:true}).waitFor();
        await campaign.getByText("₹828.00",{exact:true}).waitFor();
        await campaign.getByText("Delivered spend",{exact:true}).waitFor();
        await campaign.getByText("Paid upfront via BMA: ₹5,400.00",{exact:true}).waitFor();
        if(width<=390)assert.ok(await table.evaluate(el=>el.scrollWidth>el.clientWidth),"Campaign records scroll inside their table");
        if(width===1440||width===390){
          const nativeStyle = (el) => {
            const style = getComputedStyle(el);
            const probe = document.createElement("div");
            probe.style.cssText = "position:absolute;width:32px;height:32px;overflow:scroll;scrollbar-width:thin";
            document.body.append(probe);
            const platformWidth = getComputedStyle(probe).scrollbarWidth;
            probe.remove();
            return { width:style.scrollbarWidth, platformWidth, thumb:style.getPropertyValue("--bma-scroll-thumb").trim() };
          };
          const viewportStyle = await page.locator("html").evaluate(nativeStyle);
          assert.equal(viewportStyle.width,viewportStyle.platformWidth,"Right-side page scrollbar uses the platform's thin style");
          assert.equal(await page.locator("html").evaluate(el=>getComputedStyle(el).getPropertyValue("--bma-page-scroll-thumb").trim()),"#77889e");
          const tableStyle = await table.evaluate(nativeStyle);
          assert.equal(tableStyle.thumb,"#77889e","Campaign table uses its slim scrollbar palette");
          assert.equal(tableStyle.width,tableStyle.platformWidth,"Campaign table uses the platform's computed thin scrollbar");
          if(width===1440){
            const sidebar=page.locator(".bma-ref-sidebar .bma-ref-sidebar-inner");
            const sidebarStyle=await sidebar.evaluate(nativeStyle);
            assert.equal(sidebarStyle.thumb,"#7c91b0","Advertiser sidebar uses its slim scrollbar palette");
            assert.equal(sidebarStyle.width,sidebarStyle.platformWidth,"Advertiser sidebar uses the platform's computed thin scrollbar");
          }else{
            await table.focus();
            await table.press("ArrowRight");
            await table.evaluate(el=>new Promise((resolve,reject)=>{
              const max=performance.now()+1800;
              function check(){
                if(el.scrollLeft>0)resolve(true);
                else if(performance.now()>max)reject(new Error("Keyboard did not move the campaign table"));
                else requestAnimationFrame(check);
              }
              check();
            }));
          }
        }
        assert.equal(await page.getByRole("dialog").count(),0,"Delivery details do not require opening the map");
        const readsBefore=firstCampaignPageReads;
        const approved=page.getByRole("button",{name:"Approved (60)",exact:true});
        await approved.click();
        await page.getByRole("row").filter({hasText:"Festival collection"}).waitFor();
        assert.equal(await page.locator("tbody tr").count(),1);
        await page.getByRole("button",{name:"All (125)",exact:true}).click();
        await page.waitForFunction(()=>document.querySelectorAll("tbody tr").length===3);
        assert.equal(firstCampaignPageReads,readsBefore,"Switching to a fresh, previously loaded filter reuses its business-scoped data");
      }
      if(!process.env.BASELINE&&path==="/create-campaign"){
        assert.equal(await page.locator(".bma-ref-builder-section").count(),5);
        assert.equal(await page.locator(".bma-ref-stepper a").count(),5);
        const formatCards=page.locator("#campaign-formats .bma-ref-format-card");
        assert.equal(await formatCards.count(),8,"Create Campaign shows the full Ad Formats catalogue");
        const bikeBag=page.getByRole("button",{name:"Bike bag screens",exact:true});
        assert.equal(await bikeBag.isEnabled(),true);
        assert.equal(await bikeBag.getAttribute("aria-pressed"),"true");
        for(const name of ["Car interior screens","Bike basket displays","Auto interior screens","LED vans","Billboards","Bus seat-back screens","Traffic Pole Screens"]){
          const unavailable=page.getByRole("button",{name,exact:true});
          assert.equal(await unavailable.isDisabled(),true,name+" is a preview-only concept");
          assert.match(await unavailable.innerText(),/Not available for new campaigns/);
        }

        assert.equal(await page.getByLabel("Upload campaign creative").count(),0,"Choose an ad duration before the uploader is shown");
        await page.getByRole("radio",{name:/15 seconds/}).check();
        if(width===1440||width===390){
          const preview=page.getByRole("figure",{name:"Creative preview"});
          const picker=page.getByLabel("Upload campaign creative");
          await preview.getByText("Choose a file to see it here before uploading.").waitFor();
          const checkCreativePanelGeometry=async()=>{
            const figure=await preview.boundingBox(),drop=await page.locator(".bma-builder-drop").boundingBox();
            assert.ok(figure&&drop);
            if(width===1440){
              assert.ok(Math.abs(figure.y-drop.y)<=1,"Chooser and full preview align at the top");
              assert.ok(Math.abs(figure.height-drop.height)<=1,"Chooser equals the full preview panel, not just the media stage");
            }else assert.ok(drop.y+drop.height<=figure.y,"Creative controls stack at mobile width");
          };
          await checkCreativePanelGeometry();
          await picker.setInputFiles({name:"proof.png",mimeType:"image/png",buffer:Buffer.from(
            "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAADUlEQVQImWMQjn3zHwAEPwJcyXDR+gAAAABJRU5ErkJggg==","base64")});
          const artwork=preview.getByRole("img",{name:"Local creative preview"});
          await artwork.waitFor();
          assert.equal(await artwork.evaluate(async img=>{await img.decode();return img.naturalWidth;}),1);
          await checkCreativePanelGeometry();
          assert.equal(await page.getByLabel("Creative name").inputValue(),"proof");
          await page.getByRole("button",{name:"Clear preview"}).click();
          assert.equal(await artwork.count(),0);
          await picker.setInputFiles({name:"not-a-creative.txt",mimeType:"text/plain",buffer:Buffer.from("invalid content cannot be previewed")});
          await page.getByText("Use PNG, JPEG or MP4 up to 100 MB.",{exact:true}).waitFor();
          assert.equal(await page.getByRole("button",{name:"Upload file",exact:true}).isDisabled(),true);
        }
        await page.getByLabel("Campaign name").fill("City campaign");
        const industry=page.getByRole("combobox",{name:"Industry",exact:true});
        assert.ok(await industry.locator("option").count()>=60,"Industry dropdown includes broad categories");
        await industry.selectOption("Healthcare & hospitals");
        assert.equal(await page.getByPlaceholder("Enter your industry").count(),0);
        await industry.selectOption({label:"Other (type your own)"});
        await page.getByPlaceholder("Enter your industry").fill("Community radio network");
        await page.getByLabel("Campaign goal").selectOption("lead_generation");
        await page.getByLabel("Audience",{exact:true}).selectOption("tourists");
        assert.equal(await page.getByPlaceholder("Enter your industry").inputValue(),"Community radio network");
        await page.getByRole("radio",{name:/Winter launch/}).check();
        await page.getByLabel("First day").fill("2026-12-10");
        await page.getByLabel("Last day").fill("2026-12-17");
        assert.equal(await page.getByLabel("Active campaign days").inputValue(),"8");
        const location=page.locator("#campaign-locations");
        const area=location.getByRole("combobox",{name:"Area",exact:true});
        const city=location.getByRole("combobox",{name:"City",exact:true});
        const state=location.getByRole("combobox",{name:"State",exact:true});
        assert.equal(await city.isDisabled(),true);
        assert.equal(await area.isDisabled(),true);
        assert.equal(await state.locator('option[value="mh"]').textContent(),"Maharashtra (0)");
        await state.selectOption("mh");
        assert.equal(await city.locator('option[value="mumbai"]').textContent(),"Mumbai (0)");
        await city.selectOption("mumbai");
        assert.equal(await area.locator('option[value="bor"]').textContent(),"Borivali (0)");
        await area.selectOption("bor");
        const summaryRange=page.locator("#campaign-summary [data-summary-area-range]");
        await summaryRange.getByText("Daily visits / crossings",{exact:true}).waitFor();
        await summaryRange.locator("strong").getByText("≈3,200",{exact:true}).waitFor();
        await summaryRange.getByText("Station passengers",{exact:true}).waitFor();
        const capacity=page.getByRole("region",{name:"Live slot capacity"});
        await capacity.getByText("No eligible paired screens in this area yet.",{exact:true}).waitFor();
        const remaining=capacity.locator("dl > div").filter({hasText:"Remaining slots"}).locator("dd");
        assert.equal(await remaining.textContent(),"0");
        await state.selectOption("up");
        assert.equal(await city.inputValue(),"");
        assert.equal(await area.isDisabled(),true);
        assert.equal(await summaryRange.count(),0,"The previous area range clears when location changes");
        await city.selectOption("lucknow");await area.selectOption("hn");
        await summaryRange.getByText("Area population",{exact:true}).waitFor();
        await summaryRange.locator("strong").getByText("20,000–40,000",{exact:true}).waitFor();
        await location.getByText("Area population: 20,000–40,000",{exact:true}).waitFor();
        await location.getByText(/Daily visits \/ crossings: 10,000–12,000 · Metro station/).waitFor();
        const availabilityDate=capacity.getByLabel("Availability date");
        assert.equal(await availabilityDate.locator("option").count(),8);
        await remaining.filter({hasText:/^4,800$/}).waitFor();
        await availabilityDate.selectOption("2026-12-11");
        await capacity.getByText(/BlinkMyAd assigns screens/).waitFor();
        assert.deepEqual(await capacity.locator("dt").allTextContents(),["Remaining slots","Total slots"]);
        await remaining.filter({hasText:/^2,400$/}).waitFor();
        heldTime=150;
        const refreshCapacity=capacity.getByRole("button",{name:"Refresh capacity"});
        await refreshCapacity.click();
        await remaining.filter({hasText:/^2,390$/}).waitFor();
        if(width===1440){
          capacityUnavailable=true;
          await refreshCapacity.click();
          await capacity.getByText("figures may be out of date",{exact:false}).waitFor();
          assert.equal(await remaining.textContent(),"2,390");
          capacityUnavailable=false;heldTime=300;
          await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
          await remaining.filter({hasText:/^2,380$/}).waitFor();
          heldTime=450;
          await remaining.filter({hasText:/^2,370$/}).waitFor({timeout:20_000});
        }
        assert.equal(await page.locator('#campaign-schedule input[type="time"]').count(),0);
        await page.getByText("09:00–21:00 IST · fixed display schedule").waitFor();
        assert.equal(await page.getByRole("radio",{name:/Rupee funds/}).isDisabled(),true);
        assert.equal(await page.getByRole("radio",{name:/BMA credits/}).isChecked(),true);
        const calculate=page.getByRole("button",{name:"Refresh slot estimate",exact:true});
        await page.getByLabel("Slots per active day",{exact:true}).fill("5");
        await page.locator(".bma-slot-booker-preview").getByText("400 BMA",{exact:true}).waitFor();
        await page.getByText("Views: 8–67",{exact:true}).waitFor();
        await page.getByRole("radio",{name:/Daily budget/}).check();
        await page.getByLabel("Daily budget (₹)",{exact:true}).fill("249");
        assert.equal(await calculate.isDisabled(),true);
        assert.equal(await page.getByText("400 BMA",{exact:true}).count(),0,"Changing modes invalidates the old estimate");
        await page.getByLabel("Daily budget (₹)",{exact:true}).fill("250");
        await page.locator(".bma-slot-booker-preview").getByText("2,000 BMA",{exact:true}).waitFor();
        await page.getByRole("radio",{name:/Weekly budget/}).check();
        await page.getByLabel("Weekly budget (₹)",{exact:true}).fill("1749");
        assert.equal(await calculate.isDisabled(),true);
        await page.getByLabel("Weekly budget (₹)",{exact:true}).fill("1750");
        await page.locator(".bma-slot-booker-preview").getByText("2,000 BMA",{exact:true}).waitFor();
        await page.getByText("Your BMA balance is 1,500 BMA below this estimate.",{exact:true}).waitFor();
        await page.getByText("This estimate does not reserve slots or charge BMA.",{exact:false}).waitFor();
      }
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      console.log(width, path || "dashboard", overflow);
      if (!process.env.BASELINE) assert.ok(overflow <= 1);
      if (out)
        await page.screenshot({
          path: out + "/" + (path.slice(1) || "dashboard") + "-" + width + ".jpg",
          quality: 87,
          fullPage: true,
        });
    }
    if (!capacityOnly&&!process.env.BASELINE) {
      const search = page.getByLabel("Search advertiser pages");
      await search.fill("locations");
      await page.getByText("No matching pages",{exact:true}).waitFor();
      await search.fill("reports");
      await page.getByRole("button", { name: "Reports", exact: true }).waitFor();
      await search.press("ArrowDown");
      const match = page.getByRole("button", { name: "Reports", exact: true });
      assert.ok(await match.evaluate((el) => document.activeElement === el));
      await match.press("Escape");
      assert.equal(await page.locator(".bma-ref-search-results").count(), 0);
      const filter = page.getByLabel("Search campaigns by name");
      await Promise.all([page.waitForResponse(r=>r.url().includes("q=winter")),filter.fill("winter")]);
      await page.waitForFunction(()=>document.querySelectorAll("tbody tr").length===1);
      assert.equal(await page.locator("tbody tr").count(),1);
      await filter.fill("unmatched title");
      await page.getByText("No campaigns match your search or filters.",{exact:false}).waitFor();
      assert.equal(await page.getByText("Create a campaign draft").count(),0);
      await page.getByRole("button",{name:"Clear campaign filters"}).click();
      await page.waitForFunction(()=>document.querySelectorAll("tbody tr").length===3);
      const business = page.locator(".bma-ref-heading-actions select");
      const account = page.getByRole("button", { name: /Account for/ });
      await account.click();
      await page.locator("#bma-ref-account-menu").waitFor();
      await account.press("Escape");
      assert.equal(await account.getAttribute("aria-expanded"), "false");
      await business.selectOption("4");
      await page.getByText("Loading campaign records…").waitFor();
      assert.equal(await page.locator("tbody tr").count(), 0);
      release();
      await page.locator("tbody tr").first().waitFor();
      await page.getByText("Creative not available",{exact:true}).first().waitFor();
      assert.equal(await page.locator("tbody img").count(), 0);
      await business.selectOption("2");
      await page.getByText("No campaigns yet for Empty workspace.",{exact:false}).waitFor();
      await page.getByRole("link",{name:"Create a campaign draft"}).waitFor();
      assert.equal(await page.getByText("No campaigns match your search or filters.").count(),0);
      await business.selectOption("3");
      await page.getByText("Campaign records couldn’t be loaded.",{exact:false}).waitFor();
      assert.equal(await page.getByText("Create a campaign draft").count(),0);
      assert.equal(await page.getByText("No campaigns match your search or filters.").count(),0);
      unavailableList=false;
      await page.getByRole("button",{name:"Retry campaign records"}).click();
      await page.locator("tbody tr").first().waitFor();
      assert.equal(await page.locator("tbody tr").count(),3);
      await business.selectOption("5");
      await page.getByText("Campaign totals unavailable.",{exact:false}).waitFor();
      await page.locator("tbody tr").first().waitFor();
      assert.equal(await page.locator(".bma-ref-kpi-copy strong").first().innerText(), "—");
    }
    if (!capacityOnly&&!process.env.BASELINE) {
      await page.locator(".bma-ref-heading-actions select").selectOption("1");
      await page.goto(base+"/advertiser/billing");
      const studio=page.locator("#studio-billing");
      await studio.getByRole("heading",{name:"Paper cups",exact:true}).waitFor();
      await studio.getByText("Requested distribution: Hazratganj, Gomti Nagar").waitFor();
      assert.equal(await studio.getByText("1,000",{exact:true}).count(),1);
      assert.equal(await studio.getByText("₹3,500.00",{exact:true}).count(),1);
      assert.equal(await studio.getByRole("button",{name:/^Pay/}).count(),0);
      await page.getByRole("heading",{name:"Campaign booking receipts"}).waitFor();
      await page.getByText("200 operating tokens · 50 BMA",{exact:true}).waitFor();
      assert.equal(await page.getByRole("button",{name:"Request a quote",exact:true}).count(),0);
      assert.equal(await page.locator(".bma-slot-workspace").count(),0,"Billing must not contain checkout planning");
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)<=1,"Billing must fit "+width);
      if(out)await page.screenshot({path:out+"/billing-"+width+".jpg",quality:87,fullPage:true});
      await page.getByRole("link",{name:"Festival collection",exact:true}).click();
      await page.getByRole("heading",{name:"Campaign checkout"}).waitFor();
      const planner=page.locator(".bma-slot-workspace");
      await planner.waitFor();
      await planner.getByLabel("Saved campaign").selectOption("2");
      await planner.getByRole("checkbox").check();
      const durationChoice=planner.getByRole("radio",{name:/30 sec/});
      await durationChoice.check();
      assert.equal(await durationChoice.isChecked(),true,"Full duration card must be clickable");
      await durationChoice.press("ArrowLeft");
      assert.equal(await planner.getByRole("radio",{name:/15 sec/}).isChecked(),true,"Native keyboard navigation works");
      await planner.getByRole("radio",{name:/30 sec/}).check();
      await planner.getByLabel("Assumed rate per play").fill("10");
      await planner.getByLabel("Assumed tax").fill("0");
      await planner.getByRole("button",{name:"Calculate planning scenario"}).click();
      await planner.getByText("Calculated scenario").waitFor();
      await planner.getByText("2 of 8 screen-days",{exact:false}).waitFor();
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)<=1,"Campaign checkout must fit "+width);
      await planner.getByLabel("Plays / screen / day").fill("101");
      assert.equal(await planner.getByText("Calculated scenario").count(),0,"Edited scenario invalidates prior result");
    }
    if (!capacityOnly&&width === 1440 && !process.env.BASELINE) {
      await page.goto(base+"/advertiser/locations");
      await page.waitForURL("**/advertiser");
      assert.equal(await page.locator('a[href="/advertiser/locations"]').count(),0);
      // Exercise a deadline beyond the browser timer limit, then cross it.
      await page.clock.install();
      fixtures["/auth/session"].expiresAt = new Date(
        (await page.evaluate(() => Date.now())) + 30 * 86400000,
      ).toISOString();
      await Promise.all([page.waitForResponse(r=>new URL(r.url()).pathname.endsWith("/auth/session")&&r.ok()),page.reload()]);
      await page.locator("#advertiser-content").waitFor();
      // Allow React to commit the expiry effect before advancing the virtual time.
      await page.clock.runFor(250);
      await page.clock.fastForward(13 * 86400000);
      await page.clock.fastForward(13 * 86400000);
      assert.equal(await page.locator("#advertiser-content").count(), 1);
      await page.clock.fastForward(5 * 86400000);
      await page.clock.runFor(250);
      await page.getByText("Your session has expired. Sign in again.").waitFor();
    }
    await page.close();
  }
} finally {
  await browser.close();
}

if (!capacityOnly&&!process.env.BASELINE) await import("./advertiser-reports-browser.mjs");
