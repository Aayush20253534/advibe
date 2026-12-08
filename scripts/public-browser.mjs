// Synthetic frontend QA only. No provider calls, user accounts or commercial actions.
import assert from "node:assert/strict";
import { AxeBuilder } from "@axe-core/playwright";
import { browserName, launchBrowser } from "./browser-engine.mjs";
import { saveBrowserEvidence, saveBrowserFailure } from "./browser-evidence.mjs";

const base=process.env.BASE_URL??"http://127.0.0.1:3101";
const browser=await launchBrowser();
async function preparePublicPage(page){
  // Exercise each viewport so native lazy images and intersection observers run.
  const height=await page.evaluate(()=>document.documentElement.scrollHeight);
  for(let top=0;top<height;top+=700){
    await page.evaluate(y=>window.scrollTo({top:y,left:0,behavior:"instant"}),top);
    // Chromium can suspend animation frames in headless contexts. A bounded timer
    // allows the next scroll while the actual image load assertion remains mandatory.
    await page.evaluate(()=>new Promise(resolve=>{
      const timer=setTimeout(resolve,120);
      requestAnimationFrame(()=>requestAnimationFrame(()=>{clearTimeout(timer);resolve();}));
    }));
  }
  await page.waitForFunction(()=>Array.from(document.images).filter(img=>img.getClientRects().length>0).every(img=>img.complete),undefined,{timeout:30000});
  const broken=await page.evaluate(()=>Array.from(document.images).filter(img=>img.getClientRects().length>0&&!img.naturalWidth).map(img=>img.currentSrc));
  assert.deepEqual(broken,[],"Rendered images load successfully");
  await page.evaluate(()=>window.scrollTo(0,0));
}
try{
  for(const width of [320,390,768,1024,1440,1536,1900]){
    const context=await browser.newContext({viewport:{width,height:900},reducedMotion:"reduce"});
    await context.route("**/api/backend/**",route=>route.fulfill({status:503,contentType:"application/json",body:JSON.stringify({error:{code:"TEST_UNAVAILABLE",message:"Temporary service interruption"}})}));
    const page=await context.newPage();
    const errors=[];page.on("pageerror",error=>errors.push(error.message));
    const paths=width===320||width===1024||width===1536||width===1900?["/"]:width===768?["/","/locations","/pricing","/terms","/privacy","/contact","/help-center","/how-it-works","/for-drivers","/for-advertisers","/login"]:["/","/for-advertisers","/for-drivers","/ad-formats","/how-it-works","/pricing","/locations","/about","/contact","/help-center","/terms","/privacy","/login","/signup","/forgot-password","/reset-password","/verify"];
    for(const path of paths){
      console.log("Public browser:",browserName,width,path);
      await page.goto(base+path,{waitUntil:"domcontentloaded",timeout:45000});
      await page.locator("h1").waitFor({state:"visible",timeout:45000});
      await page.waitForFunction(()=>document.fonts.status==="loaded",undefined,{timeout:30000});
      if(path==="/"&&width===1440){
        const scrollbars=await page.evaluate(()=>{
          const nested=document.createElement("div");
          nested.style.cssText="position:fixed;left:-200px;width:50px;height:50px;overflow:auto";
          const content=document.createElement("div");
          content.style.cssText="width:100px;height:100px";
          nested.append(content);
          document.body.append(nested);
          const style=getComputedStyle(nested);
          const rootStyle=getComputedStyle(document.scrollingElement);
          const probe=document.createElement("div");
          probe.style.cssText="position:fixed;left:-200px;overflow:scroll;scrollbar-width:thin;scrollbar-color:#77889e transparent";
          document.body.append(probe);
          const control=getComputedStyle(probe);
          nested.scrollTop=20;nested.scrollLeft=20;
          const result={root:rootStyle.scrollbarWidth,nested:style.scrollbarWidth,platform:control.scrollbarWidth,
            thumb:style.scrollbarColor,platformThumb:control.scrollbarColor,
            moved:nested.scrollTop===20&&nested.scrollLeft===20};
          nested.remove();probe.remove();
          return result;
        });
        assert.equal(scrollbars.root,scrollbars.platform,"Public viewport has the thin scrollbar");
        assert.equal(scrollbars.nested,scrollbars.platform,"Nested overflow has a thin scrollbar");
        assert.equal(scrollbars.thumb,scrollbars.platformThumb,"Nested scrollbar uses the shared palette");
        assert.ok(scrollbars.moved,"Nested content remains scrollable on both axes");
      }
      await preparePublicPage(page);
      assert.equal(await page.locator("h1").count(),1,`${path}: one primary heading`);
      if(!["/login","/signup","/forgot-password","/reset-password","/verify"].includes(path)){
        const footer=page.locator("footer.bma-public-footer");
        assert.equal(await footer.count(),1,`${path}: shared public footer appears once`);
        assert.equal(await footer.locator(".bma-public-footer-column").count(),4,`${path}: shared footer columns`);
        const footerBackground=await footer.evaluate(el=>({
          base:getComputedStyle(el).backgroundImage,
          reflection:getComputedStyle(el,"::before").backgroundImage,
        }));
        assert.ok(footerBackground.base.includes("gradient"),`${path}: metallic-blue gradient footer: ${JSON.stringify(footerBackground)}`);
      }
      if(["/pricing","/terms","/privacy","/contact","/help-center","/locations"].includes(path)){
        assert.equal(await page.locator(".bma-detail").count(),1,path+": unified secondary page surface");
        assert.equal(await page.locator(".bma-detail-hero").count(),1,path+": image-led editorial hero");
        assert.equal(await page.locator(".bma-detail-cta").count(),1,path+": one metallic wave closing CTA");
        assert.ok(await page.locator(".bma-detail-cta").evaluate(el=>getComputedStyle(el).backgroundImage.includes("cta-wave.webp")),path+": consistent wave background");
        assert.ok(await page.locator(".bma-detail-section").count()>=2,path+": multiple structured sections");
      }
      if(path==="/about"){
        assert.equal(await page.locator(".bma-about-v2").count(),1,"Approved about layout");
        assert.equal(await page.locator(".bma-about-pillar-grid article").count(),3,"Mission priorities");
        assert.equal(await page.locator(".bma-about-value-grid article").count(),4,"Values");
        assert.equal(await page.locator(".bma-about-video video[controls]").count(),1,"Native overview video");
        assert.equal(await page.locator(".bma-about-video source").getAttribute("src"),"/images/blinkmyad/homepage/01-hero-fleet.mp4");
        assert.equal(await page.locator(".bma-about-actions a[href='#our-story']").count(),1,"Overview link resolves");
        assert.equal(await page.locator(".bma-about-cta a[href='/signup?role=advertiser']").count(),1,"Closing CTA");
      }
      if(path==="/ad-formats"){
        assert.equal(await page.locator(".bma-v2-card").count(),8,"All eight advertised formats");
        assert.equal(await page.locator(".bma-v2-card-pilot").count(),1,"Only bike bag is pilot priority");
        assert.equal(await page.locator(".bma-v2-card-locked").count(),7,"Seven locked upcoming formats");
        assert.equal(await page.locator(".bma-v2-card-locked a[href='/signup?role=advertiser']").count(),0,"No upcoming placement booking links");
        assert.equal(await page.locator(".bma-v2-card-locked a[href='/contact#get-in-touch']").count(),7,"Update enquiry links");
        const pole=page.locator("#traffic_pole");
        assert.ok(await pole.getByRole("heading",{name:"Traffic Pole Screens",exact:true}).isVisible());
        assert.ok(await pole.getByText("Coming soon",{exact:true}).isVisible());
        assert.equal(await pole.getByRole("link").count(),1,"Traffic pole offers only an update enquiry");
        assert.equal(await page.locator(".bma-future").count(),0,"No separate research section");
        assert.equal(await page.locator(".bma-v2-focus").count(),1,"Horizontal pilot focus");
      }
      if(path==="/pricing"){
        assert.equal(await page.locator("#estimate").count(),1,"Calculator CTA scroll anchor resolves");
        assert.ok(await page.locator('input[type="range"]').count()>=4,"Pricing sliders retained");
        assert.match(await page.locator("#estimate").innerText(),/illustrative|example|estimate/i,"Calculator keeps illustrative disclaimer");
      }
      if(path==="/terms"||path==="/privacy"){
        assert.ok((await page.locator(".bma-detail-ribbon-warning").innerText()).includes("Legal approval pending"),path+": legal disclaimer visible");
        assert.ok((await page.locator(".bma-detail-legal-panel").innerText()).toLowerCase().includes("not"),path+": non-operative notice preserved");
      }
      if(path==="/contact"){
        assert.equal(await page.locator("#get-in-touch").count(),1,"Contact anchor targets a section");
        assert.equal(await page.locator("#enquiry-title").count(),1,"Live or gated enquiry workflow remains");
      }
      if(path==="/help-center"){
        const help=page.getByRole("searchbox",{name:"Search questions"});
        assert.equal(await help.count(),1,"FAQ keyword search retained");
        await help.fill("pricing");
        assert.match(await page.locator("#help-questions").innerText(),/pricing/i,"Help search filters by keyword");
        await help.fill("");
      }
      if(path==="/locations"){
        assert.equal(await page.locator("#coverage-explorer").count(),1,"Coverage explorer anchor resolves");
        assert.equal(await page.getByRole("searchbox",{name:/Search areas on this page/}).count(),1,"Published area search preserved");
      }
      if(path==="/login"||path==="/signup"){
        assert.equal(await page.locator(".bma-ref-nav").count(),0,`${path}: marketing navbar is absent`);
        assert.equal(await page.locator(".bma-auth-minimal-shell > header").count(),0,`${path}: no separate header band`);
        const homeLogo=page.locator(width>900?".bma-reference-auth-home a[href='/']":".bma-reference-auth-mobile-home a[href='/']");
        assert.equal(await homeLogo.count(),1,`${path}: one home-linked BlinkMyAd logo`);
        assert.ok(await homeLogo.isVisible(),`${path}: home logo is visible`);
      }
      if(path==="/for-advertisers"){
        assert.equal(await page.getByRole("heading",{name:/Make your next.*move visible/s}).count(),1,"Advertiser headline matches reference");
        assert.equal(await page.locator(".bma-advertisers-advantage").count(),4,"Four advertiser benefit cards");
        assert.equal(await page.locator(".bma-advertisers-step").count(),4,"Four campaign stages");
        assert.equal(await page.locator(".bma-advertisers-format").count(),3,"Three vehicle formats");
        assert.equal(await page.locator(".bma-advertisers-faq-list details").count(),5,"Five advertiser FAQs");
        for(const img of await page.locator(".bma-advertisers-format-image img").all()){
          await img.scrollIntoViewIfNeeded();
          await img.evaluate(el=>el.decode());
        }
        const placementArt=await page.locator(".bma-advertisers-format-image img").evaluateAll(imgs=>imgs.map(img=>({src:decodeURIComponent(img.currentSrc),width:img.naturalWidth})));
        assert.equal(placementArt.length,3,"Three clear placement examples");
        for(const name of ["detail-bike-portrait","detail-auto","detail-car"])assert.ok(placementArt.some(img=>img.src.includes("/images/guides/refresh/"+name+".webp")&&img.width>0),"Advertiser placement art loads: "+name);
        const advertiserHero=page.locator(".bma-advertisers-hero-art img");
        assert.equal(await advertiserHero.count(),1,"Single advertiser hero artwork");
        assert.equal(await advertiserHero.getAttribute("src"),"/images/hero/advertiser-screen-orientations.webp","Advertiser hero uses corrected screen orientations");
        assert.ok(await advertiserHero.evaluate(img=>img.complete&&img.naturalWidth>0),"Advertiser WebP loads");
        assert.equal(await page.locator(".bma-advertisers-hero-car").count(),0,"No duplicate car panel over uploaded artwork");
        const advFAQ=page.locator(".bma-advertisers-faq-list details").first();
        await advFAQ.locator("summary").click();
        assert.ok(await advFAQ.evaluate(el=>el.open),"Advertiser FAQ expands");
        await advFAQ.locator("summary").click();
        assert.ok(!await advFAQ.evaluate(el=>el.open),"Advertiser FAQ closes");
        const closing=page.locator(".bma-advertisers-closing");
        assert.equal(await closing.count(),1,"Advertiser closing banner rendered once");
        assert.ok(await closing.evaluate(el=>getComputedStyle(el).backgroundImage.includes("cta-wave.webp")),"Advertiser closing banner uses matching blue wave");
        assert.equal(await closing.getByRole("link",{name:/Create an advertiser account/}).getAttribute("href"),"/signup?role=advertiser");
        assert.equal(await page.getByRole("link",{name:"Estimate the cost"}).getAttribute("href"),"/pricing");
      }
      if(path==="/for-drivers"){
        assert.equal(await page.getByRole("heading",{name:/Drive your routes/}).count(),1,"Dedicated driver hero exists");
        const driverHero=page.locator(".bma-driver-hero-art img");
        assert.ok(decodeURIComponent(await driverHero.getAttribute("src")).includes("/images/guides/refresh/drivers-hero-portrait-display.webp"),"Use the dedicated wide partner artwork");
        await driverHero.evaluate(img=>img.decode());
        assert.ok(await driverHero.evaluate(img=>img.naturalWidth>=Math.min(img.clientWidth,320)),"Widescreen driver hero loads using a responsive source");
        assert.equal(await driverHero.evaluate(img=>getComputedStyle(img).objectFit),"contain","Hero artwork is never cropped or stretched");
        const heroBounds=await page.locator(".bma-driver-hero").boundingBox();
        const benefitBounds=await page.locator(".bma-driver-benefits").boundingBox();
        assert.ok(heroBounds&&benefitBounds&&benefitBounds.y>=heroBounds.y+heroBounds.height-1,"Benefits do not overlap hero");
        const copyBounds=await page.locator(".bma-driver-hero-copy").boundingBox();
        const artBounds=await page.locator(".bma-driver-hero-art").boundingBox();
        if(width>=900)assert.ok(copyBounds&&artBounds&&copyBounds.x+copyBounds.width<=artBounds.x+2,"Desktop copy does not overlap artwork");
        const heroGuide=page.locator(".bma-driver-hero-guide");
        const guideBounds=await heroGuide.boundingBox();
        assert.ok(guideBounds&&copyBounds&&artBounds,"Driver hero elements have measurable bounds");
        assert.ok(guideBounds.y>=copyBounds.y+copyBounds.height-1,"Partner journey sits below the copy");
        if(width>=900){
          assert.ok(guideBounds.x+guideBounds.width<=artBounds.x+2,"Desktop partner journey does not overlap artwork");
        }else{
          assert.ok(artBounds.y>=guideBounds.y+guideBounds.height-1,"Mobile artwork follows the partner journey");
        }
        assert.equal(await heroGuide.count(),1,"Driver guide bridges the hero text and artwork");
        assert.equal(await heroGuide.locator("li").count(),3,"Driver guide describes three verified stages");
        if(width>1360)assert.ok(await heroGuide.isVisible(),"Driver journey card visible on wide desktop");
        assert.equal(await page.locator(".bma-driver-benefit-card").count(),4,"Four driver benefit cards");
        assert.equal(await page.locator(".bma-driver-process-card").count(),4,"Four driver onboarding steps");
        assert.equal(await page.locator(".bma-driver-trust-card").count(),4,"Four safety and trust cards");
        const selector=page.getByRole("group",{name:"Vehicle type"});
        const checkVehicleArt=async name=>{
          const art=page.locator(".bma-driver-vehicle-photo img");
          assert.ok(decodeURIComponent(await art.getAttribute("src")).includes("/images/guides/refresh/detail-"+name+".webp"));
          await art.scrollIntoViewIfNeeded();
          await page.waitForFunction(name=>{
            const img=document.querySelector(".bma-driver-vehicle-photo img");
            return img?.complete&&img.naturalWidth>0&&decodeURIComponent(img.currentSrc).includes("/images/guides/refresh/detail-"+name+".webp");
          },name);
        };
        assert.equal(await selector.getByRole("button").count(),3,"Bike, auto and car selection available");
        await selector.getByRole("button",{name:"Auto rickshaw"}).click();
        assert.equal(await page.locator(".bma-driver-vehicle-description h3").innerText(),"Auto rickshaw");
        await checkVehicleArt("auto");
        await selector.getByRole("button",{name:"Car",exact:true}).click();
        assert.equal(await page.locator(".bma-driver-vehicle-description h3").innerText(),"Car");
        await checkVehicleArt("car");
        await selector.getByRole("button",{name:"Bike"}).click();
        assert.equal(await page.locator(".bma-driver-vehicle-description h3").innerText(),"Bike");
        await checkVehicleArt("bike-portrait");
        assert.equal(await page.locator(".bma-driver-faq-list details").count(),4,"Four driver questions");
        const faq=page.locator(".bma-driver-faq-list details").first();
        assert.ok(await faq.evaluate(el=>el.open),"First driver answer expanded by default");
        await faq.locator("summary").click();
        assert.ok(!await faq.evaluate(el=>el.open),"Driver FAQ closes on click");
        const closing=page.locator(".bma-driver-closing");
        assert.ok(await closing.evaluate(el=>getComputedStyle(el).backgroundImage.includes("cta-wave.webp")),"Driver CTA has matching metallic-blue wave");
        assert.equal(await closing.getByRole("link",{name:"Apply as a driver partner"}).getAttribute("href"),"/signup?role=driver");
      }
      if(path==="/how-it-works"){
        assert.equal(await page.getByRole("heading",{name:"How BlinkMyAd works"}).count(),1,"Dedicated workflow hero exists");
        const heroImage=page.locator(".bma-how-hero-visual img");
        assert.equal(await heroImage.count(),1,"One dedicated How It Works image");
        assert.ok(decodeURIComponent(await heroImage.getAttribute("src")).includes("/images/guides/refresh/how-hero-portrait-display.webp"),"Use the dedicated workflow artwork");
        await heroImage.evaluate(img=>img.decode());
        const framing=await heroImage.evaluate(img=>{
          const image=img.getBoundingClientRect(), figure=img.parentElement.getBoundingClientRect();
          const copy=document.querySelector(".bma-how-hero-copy").getBoundingClientRect();
          const section=img.closest(".bma-how-hero").getBoundingClientRect();
          return {loaded:img.naturalWidth>=Math.min(image.width,320),scaleCorrect:Math.abs(image.height-image.width*img.naturalHeight/img.naturalWidth)<1.5,
            fullImage:Math.abs(image.width-figure.width)<1.5&&Math.abs(image.height-figure.height)<1.5&&getComputedStyle(img.parentElement).maskImage==="none",
            sideBySide:image.left>=copy.right-1,stacked:image.top>=copy.bottom-1,gap:Math.min(image.top,copy.top)-section.top};
        });
        assert.ok(framing.loaded&&framing.scaleCorrect&&framing.fullImage,"Hero artwork loads without crop or mask");
        assert.ok(width>=900?framing.sideBySide:framing.stacked,"Hero artwork follows the responsive column layout");
        assert.ok(framing.gap>=20,"Hero content has breathing room below the section boundary");
        assert.equal(await page.locator(".bma-how-overview-card").count(),4,"Four overview stages");
        assert.equal(await page.locator(".bma-how-journey").count(),2,"Both advertiser and driver journeys");
        const journeyArt=await page.locator(".bma-how-journey-photo img").evaluateAll(imgs=>imgs.map(img=>({src:decodeURIComponent(img.currentSrc),width:img.naturalWidth})));
        for(const name of ["journey-advertiser","journey-driver-portrait-display"])assert.ok(journeyArt.some(img=>img.src.includes("/images/guides/refresh/"+name+".webp")&&img.width>0),"Journey art loads: "+name);
        assert.equal(await page.locator(".bma-how-detail-card").count(),6,"Six detailed workflow stages");
        assert.equal(await page.locator(".bma-how-faq details").count(),5,"Five workflow FAQs");
        const closing=page.locator(".bma-how-final");
        assert.equal(await closing.count(),1,"Closing CTA appears once");
        assert.ok(await closing.evaluate(el=>getComputedStyle(el).backgroundImage.includes("cta-wave.webp")),"How It Works uses shared metallic wave CTA art");
        assert.equal(await page.locator(".bma-how-final-art").count(),0,"Closing CTA is clean without oversized vehicle crop");
        const faq=page.locator(".bma-how-faq details").first();
        await faq.locator("summary").click();
        assert.ok(await faq.evaluate(node=>node.open),"FAQ disclosure opens");
        await faq.locator("summary").click();
        assert.ok(!await faq.evaluate(node=>node.open),"FAQ disclosure closes");
        assert.equal(await page.locator(".bma-how-hero-buttons").getByRole("link",{name:"Sign up",exact:true}).getAttribute("href"),"/signup?role=advertiser");
        assert.equal(await page.getByRole("link",{name:"Become a driver partner"}).getAttribute("href"),"/signup?role=driver");
      }
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${path}: no overflow at ${width}`);
      if(width===1440 && (path==="/login"||path==="/signup")){
        const fit=await page.evaluate(()=>{
          const form=document.querySelector(".bma-reference-auth .bma-auth-form-wrap");
          const panel=document.querySelector(".bma-reference-auth");
          const backdrop=document.querySelector(".bma-reference-auth-backdrop");
          return {
            documentFits: document.documentElement.scrollHeight<=window.innerHeight+2,
            formFits: !!form && form.scrollHeight<=form.clientHeight+2,
            backgroundLoaded: !!backdrop && backdrop.complete && backdrop.naturalWidth>0,
            panelFits: !!panel && panel.getBoundingClientRect().top<=2 && panel.getBoundingClientRect().bottom>=window.innerHeight-2 && panel.getBoundingClientRect().bottom<=window.innerHeight+2,
            cardFits: (()=>{const card=form?.querySelector(".bma-auth-card");if(!card)return false;const b=card.getBoundingClientRect();return b.top>=-2&&b.bottom<=window.innerHeight+2;})(),
            noInternalScrollbar: !!form && getComputedStyle(form).overflowY!=="auto" && getComputedStyle(form).overflowY!=="scroll"
          };
        });
        assert.ok(fit.documentFits && fit.formFits && fit.backgroundLoaded && fit.panelFits && fit.cardFits && fit.noInternalScrollbar,
          `${path}: desktop auth must fit viewport with the uploaded background: ${JSON.stringify(fit)}`);
      }
      const result=await new AxeBuilder({page}).withTags(["wcag2a","wcag2aa","wcag21a","wcag21aa"]).analyze();
      await saveBrowserEvidence(page,`${path.slice(1)||"home"}-${width}`,{violations:result.violations});
      assert.deepEqual(result.violations.filter(x=>["serious","critical"].includes(x.impact)).map(x=>x.id),[],`${path}: accessibility at ${width}`);
      if(path==="/locations")await page.getByRole("heading",{name:"Coverage data is unavailable"}).waitFor();
    }
    await page.goto(base+"/",{waitUntil:"domcontentloaded",timeout:45000});
    await page.locator("h1").waitFor({state:"visible",timeout:45000});
    assert.ok(await page.locator(".bma-ref-hero-art").isVisible(),"Hero poster remains visible with reduced motion");
    assert.equal(await page.locator(".bma-ref-hero-video").isVisible(),false,"Reduced motion must not show a duplicate hero video/poster");
    assert.equal(await page.locator(".bma-ref-format-grid article").count(),6,"Six homepage format cards");
    assert.equal(await page.locator(".bma-home-formats img").count(),6,"Every placement has a concept image");
    assert.equal(await page.locator("a[href*=design-studio], img[src*=helmet]").count(),0);
    assert.equal(await page.locator(".bma-home-profile-grid > article").count(),2,"Both account entry points");
    assert.equal(await page.locator(".bma-home-steps li").count(),4,"Four campaign steps");
    assert.equal(await page.locator(".bma-premium-step-connector").count(),4);
    assert.equal(await page.locator(".bma-approved-preview").count(),1);
    assert.equal(await page.locator(".bma-ref-hero-video source").count(),0,"Reduced motion must not fetch the decorative video");
    assert.equal(await page.locator(".bma-ref-city-figure img").getAttribute("alt"),"Illustrative city architecture and vehicles on a blue route");
    assert.equal(await page.locator(".bma-ref-city-video source").count(),0,"No old city video is presented as current pilot coverage");
    if(width===1440){
      await page.emulateMedia({reducedMotion:"no-preference"});
      await page.locator(".bma-ref-hero-video source").waitFor({state:"attached",timeout:10000});
      assert.equal(await page.locator(".bma-ref-hero-video source").getAttribute("src"),"/images/blinkmyad/homepage/01-hero-fleet.mp4");
      await page.emulateMedia({reducedMotion:"reduce"});
      await page.locator(".bma-ref-hero-video source").waitFor({state:"detached",timeout:10000});
    }
    const navColor=await page.locator('[data-portal="public"] > header').evaluate(el=>getComputedStyle(el).backgroundColor);
    assert.equal(navColor,"rgb(255, 255, 255)","Homepage uses the shared light header");
    assert.ok((await page.locator(".bma-home-formats img").evaluateAll(imgs=>imgs.every(img=>img.getAttribute("src")?.includes("homepage%2Fformats%2F")||img.getAttribute("src")?.includes("homepage/formats/")))),"Responsive sources use the high-resolution cards");
    const cardRatio=await page.locator(".bma-home-formats .bma-ref-format-photo").first().evaluate(el=>{
      const box=el.getBoundingClientRect();return box.width/box.height;
    });
    assert.ok(cardRatio>=1.4&&cardRatio<=1.6,"Taller vehicle framing preserves full art");
    const workspace=page.getByRole("figure",{name:"Illustrative campaign workspace"});
    assert.ok(await workspace.isVisible(),"Workspace feature illustration is visible");
    const cta=await page.locator(".bma-approved-closing-inner").boundingBox();
    assert.ok(cta&&cta.height>=300,"Closing banner has sufficient visual height");
    if(width>=1080){
      for(const name of ["plan","workspace","city","closing"]){
        const section=page.locator(".bma-approved-"+name);
        const bounds=await section.boundingBox();
        assert.ok(bounds&&bounds.height<=700,`Desktop ${name} section fits a single standard viewport: ${bounds?.height}px`);
      }
    }
    assert.equal(await page.locator(".bma-approved-closing a[href='/signup?role=advertiser']").count(),1);
    const van=page.locator(".bma-home-format").filter({has:page.getByRole("heading",{name:"LED vans",exact:true})});
    assert.equal(await van.getByText("Future concept",{exact:true}).count(),1);
    assert.equal(await van.getByRole("link",{name:"Explore format",exact:true}).getAttribute("href"),"/ad-formats#led_van");
    const pole=page.locator(".bma-home-format").filter({has:page.getByRole("heading",{name:"Traffic Pole Screens",exact:true})});
    assert.equal(await pole.getByText("Future concept",{exact:true}).count(),1);
    assert.equal(await pole.getByRole("link",{name:"Explore format",exact:true}).getAttribute("href"),"/ad-formats#traffic_pole");
    const grid=await page.locator(".bma-home-formats").evaluate(el=>{
      const row=el.getBoundingClientRect();
      const groups=[];
      for(const card of el.children){
        const rect=card.getBoundingClientRect(),last=groups.at(-1);
        if(last&&Math.abs(last.top-rect.top)<2){last.count++;last.right=rect.right;}
        else groups.push({top:rect.top,count:1,left:rect.left,right:rect.right});
      }
      return {width:row.width,center:(row.left+row.right)/2,groups};
    });
    const expected=width>=1200?[6]:width>=860?[3,3]:width>560?[2,2,2]:[1,1,1,1,1,1];
    assert.deepEqual(grid.groups.map(row=>row.count),expected,"Format cards wrap at each breakpoint");
    for(const row of grid.groups)assert.ok(Math.abs((row.left+row.right)/2-grid.center)<2,"Each format row is centered");
    if(width===1900)assert.ok(grid.width>=1400,"Six format cards use the available desktop section width");

    assert.equal(await page.locator(".bma-home-formats img").first().evaluate(img=>getComputedStyle(img).objectFit),"contain");
    assert.equal(await page.locator("#design-studio").count(),0,"Design Studio is portal-only");
    assert.equal(await page.locator(".bma-home-profile-grid a[href='/signup?role=driver']").count(),1);
    assert.equal(await page.locator(".bma-home-profile-grid a[href='/signup?role=advertiser']").count(),1);

    assert.equal(await page.locator(".bma-approved-plan a[href='/locations#coverage-explorer']").count(),1,"Coverage explorer remains accessible");
    assert.equal(await page.locator(".bma-approved-city a[href='/locations']").count(),1);
    await page.locator(".bma-approved-city-badge").getByText("Pilot city not yet confirmed",{exact:true}).waitFor();
    if(width===390||width===1536){
      await page.route("**/api/backend/public/pilot-city",route=>route.fulfill({status:200,contentType:"application/json",
        body:JSON.stringify({data:{city:{id:"synthetic-pilot",name:"Fixture Pilot",slug:"pilot-fixture",timeZone:"Asia/Kolkata"}}})}));
      await page.reload({waitUntil:"domcontentloaded"});
      await page.locator(".bma-approved-city-badge").getByText("Fixture Pilot city").waitFor();
      await page.unroute("**/api/backend/public/pilot-city");
    }
    assert.equal(await workspace.getByRole("complementary").count(),0,"No duplicate dashboard sidebar");
    assert.match(await workspace.innerText(),/Illustrative interface, not live account data/);
    assert.equal(await workspace.getByRole("link",{name:/Sign in to your dashboard/}).getAttribute("href"),"/login");
    if(width<900){
      const open=page.getByRole("button",{name:"Open public navigation"});await open.click();
      await page.getByRole("dialog",{name:"Public navigation menu"}).waitFor();
      await page.keyboard.press("Escape");
      await page.getByRole("dialog",{name:"Public navigation menu"}).waitFor({state:"detached"});
      await page.waitForFunction(()=>document.activeElement?.getAttribute("aria-label")==="Open public navigation");
    }
    assert.deepEqual(errors,[],"Uncaught browser errors");
    await context.close();
  }
  console.log(`${browserName}: public responsive, failure, keyboard and axe checks passed`);
}catch(error){await saveBrowserFailure(browser,"public",error);throw error;}
finally{await browser.close();}
