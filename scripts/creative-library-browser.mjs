import assert from "node:assert/strict";
import { launchBrowser } from "./browser-engine.mjs";

const base=process.env.BASE_URL??"http://127.0.0.1:3101";
const businessId="22222222-2222-4222-8222-222222222222";
const creativeId="33333333-3333-4333-8333-333333333333";
const assetId="44444444-4444-4444-8444-444444444444";
const image=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/BVEAAAAASUVORK5CYII=","base64");
const creative={id:creativeId,ownerBusinessId:businessId,title:"Fixture Bike Ad",placement:"bike_rear",approval:"pending",
  createdAt:"2026-12-01T00:00:00.000Z",media:{state:"ready",width:1,height:1,processedMimeType:"image/png",durationMs:null}};
const browser=await launchBrowser();
try{
 const page=await browser.newPage();
 let uploaded=false,submitted=false,approved=false,registers=0,touchedStorage=0;
 const media={id:assetId,mimeType:"image/png",state:"ready",uploadedAt:"2026-12-01T00:00:00.000Z",failureCode:null};
 await page.route("https://creative-test.invalid/**",async route=>{
  const headers={"access-control-allow-origin":"*","access-control-allow-methods":"PUT, OPTIONS","access-control-allow-headers":"content-type"};
  if(route.request().method()==="OPTIONS")return route.fulfill({status:204,headers});
  assert.deepEqual(route.request().postDataBuffer(),image);
  touchedStorage++;return route.fulfill({status:200,headers});
 });
 await page.route("**/api/backend/**",async route=>{
  const url=new URL(route.request().url()),path=url.pathname.split("/api/backend")[1];
  const json=(data,status=200)=>route.fulfill({status,json:{data,meta:{nextCursor:null}}});
  const method=route.request().method();
  if(path==="/auth/session")return json({role:"advertiser",advertiserKycApproved:true,userId:"fixture",
     csrfToken:"fixture",expiresAt:new Date(Date.now()+3600000).toISOString()});
  if(path==="/me")return json({displayName:"Fixture Advertiser",role:"advertiser"});
  if(path==="/businesses")return json([{id:businessId,displayName:"Fixture Studio"}]);
  if(path==="/creatives/upload-intents"){
    assert.equal(route.request().headers()["x-csrf-token"],"fixture");
    assert.equal(route.request().postDataJSON().businessId,businessId);
    return json({assetId,uploadUrl:"https://creative-test.invalid/put",uploadMethod:"PUT",requiredHeaders:{"content-type":"image/png"}},201);
  }
  if(path==="/creatives/assets/"+assetId+"/complete"){
    assert.equal(touchedStorage,1);uploaded=true;return json({...media,state:"uploaded"},201);
  }
  if(path==="/creatives/assets")return json(uploaded&&!submitted?[media]:[]);
  if(path==="/creatives/assets/"+assetId)return json(media);
  if(path==="/creatives"&&method==="POST"){
    const body=route.request().postDataJSON();
    assert.equal(body.mediaAssetId,assetId);assert.equal(body.placement,"bike_rear");
    assert.equal(body.title,creative.title);submitted=true;registers++;return json(creative,201);
  }
  if(path==="/creatives")return json(submitted&&!url.searchParams.has("placement")?[{...creative,approval:approved?"approved":"pending"}]:[]);
  if(path==="/creatives/"+creativeId)return json({...creative,approval:approved?"approved":"pending"});
  if(path==="/campaign-slots/catalogue")return json({states:[],window:{start:"09:00",end:"21:00",timeZone:"Asia/Kolkata"}});
  return json([]);
 });
 await page.goto(base+"/advertiser/creatives");
 await page.getByLabel("Upload library creative").setInputFiles({name:"test.png",mimeType:"image/png",buffer:image});
 await page.getByAltText("Local creative preview").waitFor();
 assert.equal(touchedStorage,0);
 await page.getByRole("button",{name:"Upload file",exact:true}).click();
 await page.getByText("File uploaded privately and waiting for safety checks.",{exact:false}).waitFor();
 await page.reload();
 await page.getByRole("link",{name:"Open upload"}).click();
 await page.getByRole("textbox",{name:"Creative name"}).fill(creative.title);
 await page.getByRole("button",{name:"Send for review",exact:true}).click();
 let card=page.getByRole("article").filter({hasText:creative.title});
 await card.getByText("In review",{exact:true}).waitFor();
 assert.equal(await card.getByRole("link",{name:"Use in campaign"}).count(),0);
 assert.equal(registers,1);
 approved=true;
 await page.getByRole("button",{name:"Refresh list",exact:true}).click();
 card=page.getByRole("article").filter({hasText:creative.title});
 await card.getByRole("link",{name:"Use in campaign"}).click();
 await page.getByRole("radio",{name:/10 seconds/}).check();
 await page.getByRole("radio",{name:/Fixture Bike Ad/}).waitFor();
 assert.ok(await page.getByRole("radio",{name:/Fixture Bike Ad/}).isChecked());
 assert.equal(touchedStorage,1);
 console.log("Creative Library private upload, resume, review status and approved campaign reuse passed");
}finally{await browser.close();}
