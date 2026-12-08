import assert from "node:assert/strict";
import {launchBrowser} from "./browser-engine.mjs";
import {saveBrowserEvidence,saveBrowserFailure} from "./browser-evidence.mjs";
const BASE=process.env.BASE_URL||"http://127.0.0.1:3101";
const id="11111111-1111-4111-8111-111111111111";
const browser=await launchBrowser();
try{
 // Capture both public auth routes at reference-like desktop sizes, a short
 // laptop viewport, tablet and phone. No real user data or provider calls.
 for(const [width,height] of [[1648,928],[1715,864],[1440,900],[1024,640],[768,900],[390,844],[320,640]]){
  const visual=await browser.newPage({viewport:{width,height},reducedMotion:"reduce"});
  await visual.route("**/api/backend/**",route=>route.fulfill({status:503,json:{error:{code:"TEST_UNAVAILABLE",message:"Synthetic visual check"}}}));
  for(const path of ["/login","/signup"]){
   await visual.goto(BASE+path);
   await visual.getByRole("heading",{name:path==="/login"?"Sign in":"Create account",exact:true}).waitFor();
   await visual.evaluate(()=>document.fonts.ready);
   assert.ok(await visual.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),path+" no horizontal overflow at "+width);
   const story=visual.locator(".bma-reference-auth-story");
   if(width>900){
    assert.ok(await story.isVisible(),path+" desktop artwork visible");
    const art=story.locator("img.bma-reference-auth-backdrop");
    await art.evaluate(img=>img.decode());
    const expectedArt="/images/hero/auth-portrait-bike-"+path.slice(1)+".webp";
    assert.ok(decodeURIComponent(await art.getAttribute("src") || "").includes(expectedArt),path+" uses its dedicated hero artwork");
    assert.equal(await art.evaluate(img=>getComputedStyle(img).objectFit),"cover");
   }
   await saveBrowserEvidence(visual,"auth-reference-"+path.slice(1)+"-"+width+"x"+height,{width,height,synthetic:true});
   if(path==="/signup"){
    assert.equal(await visual.getByRole("textbox",{name:/referral code/i}).count(),0,"Referral input belongs to final onboarding, not signup");
    const submit=visual.getByRole("button",{name:"Create account",exact:true});
    await submit.scrollIntoViewIfNeeded();
    assert.ok(await submit.evaluate(el=>{const b=el.getBoundingClientRect();return b.top>=-1&&b.bottom<=innerHeight+1;}),"Signup must not clip submit at "+width);
    assert.ok(await visual.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"Signup no horizontal overflow");
    await saveBrowserEvidence(visual,"auth-signup-submit-"+width+"x"+height,{width,height,synthetic:true});
   }
  }
  await visual.close();
 }
 const context=await browser.newContext();
 const page=await context.newPage();
 const actions=[];
 let signedIn=false;
 await page.route("**/api/backend/**",async route=>{
  const request=route.request(),path=new URL(request.url()).pathname.replace("/api/backend","");
  const body=JSON.parse(request.postData()||"{}");
  actions.push({path,body});
  const send=(status,data)=>route.fulfill({status,contentType:"application/json",body:JSON.stringify({data})});
  if(path==="/auth/register"){
   assert.equal(body.role,"driver");
   return send(201,{challengeId:id});
  }
  if(path==="/auth/verify"){
   assert.equal(body.challengeId,id);
   assert.equal(body.code,"123456");
   return send(201,{message:"Verified"});
  }
  if(path==="/auth/forgot-password")return send(201,{message:"If eligible"});
  if(path==="/auth/reset-password"){
   assert.ok(body.resetToken.startsWith(id+"."));
   assert.equal(body.newPassword,"SecureSecondPassword!2026");
   return send(201,{message:"Password updated"});
  }
  if(path==="/auth/login"){signedIn=true;return send(201,{userId:id,role:"driver"});}
  if(path==="/auth/logout"){signedIn=false;return send(201,{ok:true});}
  if(path==="/auth/session"){
   if(!signedIn)return route.fulfill({status:401,contentType:"application/json",
    body:JSON.stringify({error:{code:"UNAUTHENTICATED",message:"Sign in required"}})});
   return send(200,{userId:id,role:"driver",csrfToken:"a".repeat(64),expiresAt:"2090-01-01T00:00:00Z"});
  }
  if(path==="/drivers/me")return send(200,{id,displayName:"Driver"});
  return send(200,[]);
 });
 await page.goto(BASE+"/signup?role=driver");
 const roles=page.getByRole("group",{name:"Account type"});
 assert.equal(await roles.getByRole("button",{name:/Driver partner/}).getAttribute("aria-pressed"),"true");
 await roles.getByRole("button",{name:/Advertiser/}).click();
 assert.equal(await roles.getByRole("button",{name:/Advertiser/}).getAttribute("aria-pressed"),"true");
 await roles.getByRole("button",{name:/Driver partner/}).click();
 assert.equal(await roles.getByRole("button",{name:/Driver partner/}).getAttribute("aria-pressed"),"true");
 await page.getByLabel("Full name").fill("Example Driver");
 await page.getByLabel("Email").fill("driver@example.invalid");
 await page.getByLabel("Password",{exact:true}).fill("SecurePasswordForTesting!2026");
 await page.getByRole("button",{name:"Create account",exact:true}).click();
 await page.waitForURL("**/verify?challengeId="+id);
 await page.reload();
 assert.equal(await page.getByLabel("Challenge ID").count(),0,"Verification identifiers stay out of the user form");
 await page.getByLabel("Email code").fill("123456");
 await page.getByRole("button",{name:"Verify",exact:true}).click();
 await page.waitForURL("**/login?verified=1");
 await page.goto(BASE+"/forgot-password");
 await page.getByLabel("Email address",{exact:true}).fill("driver@example.invalid");
 await page.getByRole("button",{name:"Send reset link",exact:true}).click();
 await page.getByRole("status").filter({hasText:"If your account is eligible, a recovery link will be sent."}).waitFor();
 await page.goto(BASE+"/reset-password#token="+id+"."+"b".repeat(43));
 await page.getByLabel("New password",{exact:true}).fill("SecureSecondPassword!2026");
 await page.getByLabel("Confirm new password",{exact:true}).fill("SecureSecondPassword!2026");
 assert.equal(new URL(page.url()).hash,"","Recovery token is removed from the address bar");
 await page.getByRole("button",{name:"Reset password"}).click();
 await page.waitForURL("**/login?reset=1");
 await page.getByLabel("Email").fill("driver@example.invalid");
 await page.getByLabel("Password",{exact:true}).fill("SecureSecondPassword!2026");
 // Legacy servers may ignore role hints. Client must still reject a wrong tab.
 await page.getByRole("button",{name:"Sign in",exact:true}).click();
 await page.getByRole("alert").filter({hasText:"does not match the selected account type"}).waitFor();
 assert.equal(new URL(page.url()).pathname,"/login");
 assert.equal(signedIn,false,"Wrong-tab login must revoke any provisional session");
 assert.ok(actions.some(x=>x.path==="/auth/logout"),"Logout invoked on legacy role mismatch");
 await page.getByRole("group",{name:"Account type"}).getByRole("button",{name:"Driver partner"}).click();
 await page.getByRole("button",{name:"Sign in",exact:true}).click();
 await page.waitForURL("**/driver");
 for(const endpoint of ["/auth/register","/auth/verify","/auth/forgot-password",
  "/auth/reset-password","/auth/login","/auth/session"])
  assert.ok(actions.some(x=>x.path===endpoint),endpoint);
 console.log("Part 2 auth browser contract passed");
 await context.close();
}catch(error){await saveBrowserFailure(browser,"auth",error);throw error;}
finally{await browser.close();}
