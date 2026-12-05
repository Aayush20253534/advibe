// Capture the unchanged Phase 1 homepage at the same five viewports as Phase 2.
import assert from "node:assert/strict";
import { launchBrowser } from "./browser-engine.mjs";
import { saveBrowserEvidence, saveBrowserFailure } from "./browser-evidence.mjs";
const browser=await launchBrowser();
const base=process.env.BASE_URL??"http://127.0.0.1:3101";
try {
 for(const width of [320,390,768,1440,1536]){
  const context=await browser.newContext({viewport:{width,height:900},reducedMotion:"reduce"});
  await context.route("**/api/backend/**",route=>route.fulfill({status:503,contentType:"application/json",body:JSON.stringify({error:{code:"TEST_UNAVAILABLE",message:"Temporary service interruption"}})}));
  const page=await context.newPage();
  await page.goto(base+"/",{waitUntil:"domcontentloaded",timeout:45000});
  await page.locator("h1").waitFor({state:"visible"});
  await page.evaluate(()=>document.fonts.ready);
  const height=await page.evaluate(()=>document.documentElement.scrollHeight);
  for(let top=0;top<height;top+=700){
   await page.evaluate(y=>window.scrollTo(0,y),top);
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  }
  await page.waitForFunction(()=>Array.from(document.images).filter(img=>img.getClientRects().length>0).every(img=>img.complete));
  assert.deepEqual(await page.evaluate(()=>Array.from(document.images).filter(img=>img.getClientRects().length>0&&!img.naturalWidth).map(img=>img.currentSrc)),[]);
  await page.evaluate(()=>window.scrollTo(0,0));
  await saveBrowserEvidence(page,"phase02-before-home-"+width,{baseline:"47d4a15c0cbca14b7faab27111b828d4603cab18",viewport:width,overflow:await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)});
  await context.close();
 }
} catch(error){await saveBrowserFailure(browser,"phase02-before",error);throw error;}
finally{await browser.close();}
