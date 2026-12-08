import assert from "node:assert/strict";
import { launchBrowser } from "./browser-engine.mjs";
import { saveBrowserEvidence, saveBrowserFailure } from "./browser-evidence.mjs";
const browser=await launchBrowser();
const base=process.env.BASE_URL??"http://127.0.0.1:3101";
try {
 for(const width of [320,390,768,1440,1536]){
  const page=await browser.newPage({viewport:{width,height:900},reducedMotion:"reduce"});
  const organizationType=width===320?"individual":"company";
  // Exercise both the new canonical ID and an already shared referral alias.
  const referralCode=width===320?"BMA-UTT-LKW-ADV-012345":"BMA-UP-LKO-ADV-012345";
  let approved=false,savedProfile=null,normalRequests=0,storageReady=false,panStatus="uploaded",scanEnabled=true;
  await page.route("**/api/backend/**",async route=>{
   const path=new URL(route.request().url()).pathname.replace("/api/backend","");
   let data;
   if(path==="/auth/session")data={role:"advertiser",advertiserKycApproved:approved,userId:"synthetic-user",csrfToken:"synthetic-csrf",expiresAt:new Date(Date.now()+3600000).toISOString()};
   else if(path==="/integrations/status")data={};
   else if(path==="/me/workflow-progress"){
    assert.equal(route.request().method(),"POST");
    const progress=route.request().postDataJSON();
    assert.equal(progress.workflow,"onboarding");
    assert.ok(["profile","documents","terms","approval"].includes(progress.step));
    assert.ok(Object.keys(progress).every(k=>["workflow","step","issue"].includes(k)),"Only workflow metadata may be sent");
    data={recorded:true};
   }
   else if(path==="/me/onboarding")data={name:"Example Advertiser",email:"example@example.invalid",status:approved?"approved":"pending",approved,profileSaved:!!savedProfile,profile:savedProfile,identityVerificationAvailable:false,bankVerificationAvailable:false,termsAvailable:false};
   else if(path==="/me/onboarding/documents")data={verificationEnabled:false,safetyCheckEnabled:scanEnabled,readiness:{storageEnabled:true,policyConfigured:storageReady},legal:storageReady?{terms:"Synthetic terms",privacy:"Synthetic privacy policy",digest:"a".repeat(64)}:null,documents:storageReady?["aadhaar","pan","bank"].map(kind=>({id:kind,kind,status:kind==="pan"?panStatus:"scan_clean",retentionUntil:new Date(Date.now()+86400000).toISOString()})):[]};
   else if(path==="/me/onboarding/profile"&&route.request().method()==="PATCH"){
    assert.equal(route.request().headers()["x-csrf-token"],"synthetic-csrf");
    const input=route.request().postDataJSON();assert.equal(input.organizationType,organizationType);
    assert.equal(input.businessName,"Example Studio");
    savedProfile={...input,displayName:"Public Test Brand",legalName:input.businessName,id:"synthetic-business",verificationStatus:"pending"};
    data={message:"Profile saved. KYC approval is still required."};
   }else if(path==="/me/onboarding/submit"&&route.request().method()==="POST"){
    const input=route.request().postDataJSON();
    assert.equal(input.referralCode,referralCode);
    assert.deepEqual(input.bank,{holder:"Synthetic holder",ifsc:"TEST0001234",last4:"0074"});
    assert.ok(!route.request().postData()?.includes("001234560074"),"The full number never reaches the server");
    approved=true; data={approved:true,approvalBasis:"document_receipt"};
   }else{normalRequests++;if(!approved)return route.fulfill({status:403,json:{error:{code:"ADVERTISER_KYC_REQUIRED",message:"Approval required"}}});data=path==="/me"?{displayName:"Example Advertiser"}:path==="/businesses"?[savedProfile,{...savedProfile,id:"second-business",displayName:"Other Brand",legalName:"Other Legal Business"}]:[];}
   return route.fulfill({json:{data}});
  });
  await page.goto(base+"/advertiser/create-campaign");
  await page.waitForURL("**/advertiser/onboarding");
  await page.getByRole("heading",{name:"Account type & profile",exact:true}).waitFor();
  assert.equal(await page.locator('[data-portal="advertiser"]').count(),0);
  assert.equal(normalRequests,0,"No normal workspace fetch while pending");
  await page.evaluate(()=>document.fonts.ready);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)<=1,"No onboarding overflow at "+width);
  await saveBrowserEvidence(page,"phase03-onboarding-profile-"+width,{viewport:width,synthetic:true});
  const businessName=page.getByLabel("Legal business name",{exact:true});
  await businessName.waitFor();
  assert.equal(await businessName.getAttribute("required"),null);
  await page.getByLabel("Account / organization type",{exact:true}).selectOption(organizationType);
  if(organizationType==="company")assert.equal(await businessName.getAttribute("required"),"");
  await businessName.fill("Example Studio");
  await page.getByLabel("Industry / category",{exact:true}).fill("Retail");
  await page.getByLabel("Address",{exact:true}).fill("Synthetic address");
  await page.getByLabel("City",{exact:true}).fill("Lucknow");
  const state=page.getByLabel("State or union territory",{exact:true});
  assert.equal(await state.locator('optgroup[label="States"] option').count(),28);
  assert.equal(await state.locator('optgroup[label="Union territories"] option').count(),8);
  await state.selectOption("UP");
  await page.getByLabel("PIN code",{exact:true}).fill("226001");
  await page.getByRole("button",{name:"Save & continue",exact:true}).click();
  await page.getByRole("heading",{name:"Identity & business verification",exact:true}).waitFor();
  assert.equal(normalRequests,0,"Saved profile does not grant workspace access");
  await page.getByRole("heading",{name:"Secure uploads are temporarily unavailable"}).waitFor();
  assert.equal(await page.locator(".bma-onboard-doc").count(),4);
  assert.equal(await page.locator(".bma-onboard-upload input:disabled").count(),4);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)<=1,"No document overflow at "+width);
  await saveBrowserEvidence(page,"phase03-onboarding-verification-"+width,{viewport:width,synthetic:true});
  storageReady=true;
  await page.getByRole("button",{name:"Check upload availability"}).click();
  await page.getByText("Read document privacy notice").waitFor();
  await page.getByRole("checkbox",{name:/I acknowledge the privacy notice/}).check();
  await page.getByRole("status",{name:"PAN document: Safety checks in progress"}).waitFor();
  assert.equal(await page.locator(".bma-onboard-upload input:enabled").count(),3);
  assert.equal(await page.getByRole("button",{name:"Continue to terms review"}).isDisabled(),true);
  if(width===1440)await saveBrowserEvidence(page,"onboarding-upload-processing-"+width,{viewport:width,synthetic:true});
  panStatus="scan_clean";
  await page.locator(".bma-onboard-doc[data-status=scan_clean]").nth(2).waitFor({timeout:15000});
  assert.equal(await page.getByRole("button",{name:"Continue to terms review"}).isEnabled(),true);
  assert.equal(await page.locator(".bma-onboard-upload input:enabled").count(),4);
  await saveBrowserEvidence(page,"onboarding-reference-documents-"+width,{viewport:width,synthetic:true});
  await page.getByRole("button",{name:"Continue to terms review"}).click();
  await page.getByRole("heading",{name:"Terms & review",exact:true}).waitFor();
  assert.equal(await page.getByRole("button",{name:"Submit onboarding"}).isDisabled(),true);
  await page.getByRole("button",{name:"Back to documents"}).click();
  await page.getByRole("heading",{name:"Identity & business verification",exact:true}).waitFor();
  assert.equal(normalRequests,0);
  scanEnabled=false;panStatus="uploaded";
  await page.reload();
  await page.getByRole("heading",{name:"Identity & business verification",exact:true}).waitFor();
  await page.getByRole("checkbox",{name:/I acknowledge the privacy notice/}).check();
  await page.getByText("Received · not malware scanned",{exact:true}).waitFor();
  assert.equal(await page.getByRole("button",{name:"Continue to terms review"}).isEnabled(),true);
  assert.equal(await page.locator('[data-portal="advertiser"]').count(),0);
  await page.getByRole("button",{name:"Continue to terms review"}).click();
  await page.getByLabel("Referrer’s account ID").fill(referralCode.toLowerCase());
  await page.getByLabel("Account holder").fill("Synthetic holder");
  await page.getByLabel("IFSC code").fill("TEST0001234");
  const bankNumber=page.getByLabel("Bank account number",{exact:true});
  await bankNumber.fill("0074");
  await page.getByRole("checkbox",{name:/I accept the terms/}).check();
  assert.equal(await page.getByRole("button",{name:"Submit onboarding"}).isDisabled(),true,"Four digits are no longer the complete input");
  await bankNumber.fill("001234560074");
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)<=1,"No referral step overflow at "+width);
  await saveBrowserEvidence(page,"onboarding-bma-referral-"+width,{viewport:width,synthetic:true});
  await page.getByRole("button",{name:"Submit onboarding"}).click();
  await page.waitForURL("**/advertiser");
  await page.locator('[data-portal="advertiser"]').waitFor();
  const greeting=page.getByRole("heading",{name:"Dashboard",exact:true});
  await greeting.filter({hasText:/^(Good morning|Good afternoon|Good evening|Hello), Example Studio!$/}).waitFor();
  await page.locator(".bma-ref-heading-actions select").selectOption("second-business");
  await greeting.filter({hasText:/^(Good morning|Good afternoon|Good evening|Hello), Other Legal Business!$/}).waitFor();
  await page.close();
 }
} catch(error){await saveBrowserFailure(browser,"phase03-onboarding",error);throw error;}
finally{await browser.close();}
