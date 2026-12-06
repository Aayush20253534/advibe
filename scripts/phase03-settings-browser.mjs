import assert from "node:assert/strict";
import { launchBrowser } from "./browser-engine.mjs";
import { saveBrowserEvidence, saveBrowserFailure } from "./browser-evidence.mjs";
const browser=await launchBrowser();
const base=process.env.BASE_URL??"http://127.0.0.1:3101";
const baseline=process.env.PHASE03_BASELINE==="1";
try {
 for(const width of [320,390,768,1440,1536]){
  const page=await browser.newPage({viewport:{width,height:900},reducedMotion:"reduce"});
  const now=new Date().toISOString();
  let business={id:"fixture-business",slug:"example-studio",displayName:"Example Studio",legalName:"Example Studio",city:"Lucknow",verificationStatus:"pending",organizationType:"company",industry:"Retail",website:"https://example.invalid",billingState:"Uttar Pradesh",postalCode:"226001"};
  let sessions=[{id:"current",current:true,createdAt:now,expiresAt:new Date(Date.now()+3600000).toISOString(),lastSeenAt:null},{id:"other",current:false,createdAt:now,expiresAt:new Date(Date.now()+3600000).toISOString(),lastSeenAt:null}];
  let roster=[{id:"owner",name:"Example Owner",role:"owner",current:true,joinedAt:now},{id:"member",name:"Example Manager",role:"manager",current:false,joinedAt:now}];
  let avatar=null;
  const profile={id:"fixture",displayName:"Example Advertiser",email:"example@example.invalid",city:"Lucknow",roles:["advertiser"],status:"active"};
  await page.route("**/api/backend/**",async route=>{
   const path=new URL(route.request().url()).pathname.replace("/api/backend","");
   const method=route.request().method();
   let data;
   if(path==="/auth/session")data={role:"advertiser",advertiserKycApproved:true,userId:"fixture",csrfToken:"test-only-csrf",expiresAt:new Date(Date.now()+3600000).toISOString()};
   else if(path==="/me")data=profile;
   else if(path==="/me/avatar"){
    if(method==="PUT"){
     assert.equal(route.request().headers()["x-csrf-token"],"test-only-csrf");
     const { jpeg }=route.request().postDataJSON();
     assert.equal(Buffer.from(jpeg,"base64").subarray(0,3).toString("hex"),"ffd8ff");
     avatar="data:image/jpeg;base64,"+jpeg;
    }else if(method==="DELETE"){
     assert.equal(route.request().headers()["x-csrf-token"],"test-only-csrf");
     avatar=null;
    }
    data={avatar};
   }
   else if(path==="/businesses")data=[business];
   else if(path==="/businesses/fixture-business"&&method==="PATCH"){
    assert.equal(route.request().headers()["x-csrf-token"],"test-only-csrf");
    business={...business,...route.request().postDataJSON()};data=business;
   }
   else if(path==="/me/contact")data={email:profile.email,phone:null,phoneVerified:false,smsAvailable:false};
   else if(path==="/me/notification-preferences")data={notificationView:"all",marketingEmailOptIn:false};
   else if(path==="/me/deactivation")data=null;
   else if(path==="/me/sessions")data=sessions;
   else if(path==="/me/sessions/other"&&method==="DELETE"){assert.equal(route.request().headers()["x-csrf-token"],"test-only-csrf");sessions=sessions.filter(s=>s.current);data={message:"Session signed out"};}
   else if(path==="/businesses/fixture-business/team")data=roster;
   else if(path==="/businesses/fixture-business/team/member"&&method==="DELETE"){assert.equal(route.request().headers()["x-csrf-token"],"test-only-csrf");roster=roster.filter(s=>s.current);data={message:"Membership removed"};}
   else data=[];
   return route.fulfill({json:{data}});
  });
  await page.goto(base+"/advertiser/settings");
  await page.getByRole("heading",{name:"Profile",exact:true}).waitFor();
  await page.getByLabel("Display name",{exact:true}).fill("Example Advertiser");
  if(!baseline){
   await page.getByRole("heading",{name:"Active sessions",exact:true}).waitFor();
   await page.getByRole("heading",{name:"Other session",exact:true}).waitFor();
   await page.getByText("Example Manager",{exact:true}).waitFor();
   await page.getByLabel("Organization type",{exact:true}).selectOption("company");
  }
  await page.evaluate(()=>document.fonts.ready);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)<=1,"No page overflow at "+width);
  await saveBrowserEvidence(page,(baseline?"phase03-before-settings-":"phase03-after-settings-")+width,{viewport:width,synthetic:true});
  if(!baseline && (width===390||width===1536)){
   const chooserPromise=page.waitForEvent("filechooser");
   await page.getByRole("button",{name:"Upload photo",exact:true}).click();
   const chooser=await chooserPromise;
   const photo=await page.evaluate(async()=>{
    const c=document.createElement("canvas");c.width=300;c.height=280;
    const ctx=c.getContext("2d");ctx.fillStyle="#4288ff";ctx.fillRect(0,0,300,280);
    return c.toDataURL("image/png").split(",")[1];
   });
   await chooser.setFiles({name:"profile.png",mimeType:"image/png",buffer:Buffer.from(photo,"base64")});
   await page.getByText("Profile photo updated.",{exact:true}).waitFor();
   await page.locator(".bma-ref-avatar img").waitFor();
   await page.reload();
   await page.getByAltText("Your profile photo",{exact:true}).waitFor();
   await page.getByRole("button",{name:"Remove photo",exact:true}).click();
   await page.getByText("Profile photo removed.",{exact:true}).waitFor();
   await page.locator(".bma-ref-avatar img").waitFor({state:"detached"});
   await page.getByLabel("Business display name",{exact:true}).fill("Renamed Studio");
   await page.getByLabel("Legal business name (optional)",{exact:true}).fill("Renamed Studio Private Limited");
   await page.getByLabel("Industry / business category",{exact:true}).fill("Hospitality");
   await page.getByRole("button",{name:"Update selected business",exact:true}).click();
   await page.getByText("Business saved to your account.",{exact:true}).waitFor();
   assert.equal(business.industry,"Hospitality");
   assert.equal(business.displayName,"Renamed Studio");
   assert.equal(business.legalName,"Renamed Studio Private Limited");
   const other=page.getByRole("heading",{name:"Other session",exact:true}).locator("..").locator("..");
   await other.getByRole("button",{name:"Sign out",exact:true}).click();
   await other.getByRole("button",{name:"Confirm sign out",exact:true}).click();
   await page.getByText("The other session has been signed out.",{exact:true}).waitFor();
   await page.getByRole("button",{name:"Remove access",exact:true}).click();
   await page.getByRole("button",{name:"Confirm removal",exact:true}).click();
   await page.getByText("Team access removed.",{exact:true}).waitFor();
   assert.equal(roster.length,1);
   assert.equal(sessions.length,1);
   await page.goto(base+"/advertiser");
   await page.getByRole("heading",{name:"Dashboard",exact:true}).filter({hasText:/, Renamed Studio Private Limited!$/}).waitFor();
  }
  await page.close();
 }
} catch(error){await saveBrowserFailure(browser,"phase03-settings",error);throw error;}
finally{await browser.close();}

if(!process.env.BASELINE)await import("./advertiser-support-browser.mjs");
