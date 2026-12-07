import assert from "node:assert/strict";
import {launchBrowser} from "./browser-engine.mjs";
import {ADMIN_ROOT} from "../src/lib/admin-paths.mjs";

const base=process.env.BASE_URL??"http://127.0.0.1:3101";
const ids={
 admin:"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
 advertiser:"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
 business:"cccccccc-cccc-4ccc-8ccc-cccccccccccc",
 creative:"dddddddd-dddd-4ddd-8ddd-dddddddddddd",
 device:"eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
 area:"aabbccdd-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
 second:"abcdefab-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
 order:"ffffffff-ffff-4fff-8fff-ffffffffffff",
};
const csrf="c".repeat(64);
let device=null,second=null,orders=[],testAction=null,bookingMode="sandbox",bookingEnabled=true;
const areas=[{id:ids.area,name:"Teliyarganj",latitude:25.4358,longitude:81.8463,radiusM:850}];
const expiry="2030-01-01T10:15:00.000Z";
const browser=await launchBrowser();
const local=(path)=>base+path;

async function setup(role,enabled,width){
 const context=await browser.newContext({viewport:{width,height:820}});
 const page=await context.newPage();
 const requests=[];
 await context.route("**/api/backend/**",async route=>{
  const request=route.request(),url=new URL(request.url()),path=url.pathname.replace("/api/backend","");
  const method=request.method();
  const json=(data,status=200)=>route.fulfill({status,contentType:"application/json",body:JSON.stringify({data,meta:{nextCursor:null}})});
  if(path==="/auth/session")return json({role,userId:ids[role],advertiserKycApproved:true,csrfToken:csrf,expiresAt:expiry});
  if(path==="/businesses")return json([{id:ids.business,slug:"pilot-business",displayName:"Pilot Business",city:"Prayagraj"}]);
  if(path.startsWith("/admin/phone-pilot")||path.startsWith("/phone-pilot/advertiser")){
   requests.push({method,path});
   if(!enabled)return route.fulfill({status:404,contentType:"application/json",body:JSON.stringify({error:{code:"NOT_FOUND",message:"Unavailable"}})});
   if(method==="POST")assert.equal(request.headers()["x-csrf-token"],csrf);
  }
  if(path==="/admin/phone-pilot")return json({enabled:true,mode:bookingMode,bookingEnabled,areas,devices:[device,second].filter(Boolean),device:url.searchParams.get("deviceId")===ids.second?second??device:device??second,orders});
  if(path==="/admin/phone-pilot/configure"){
   assert.equal(role,"admin");
   const incoming=request.postDataJSON();
   if(incoming.deviceId===ids.second){
    assert.equal(incoming.name,"Teliyarganj display");
    assert.equal(incoming.areaId,ids.area);
    second={...second,name:incoming.name};
    return json(second);
   }
   if(incoming.addScreen){
    assert.deepEqual(incoming,{name:"Prayagraj Phone 02",driverEmail:"second@example.invalid",businessSlug:"pilot-business",latitude:25.4358,longitude:81.8463,radiusM:850,priceBma:1,areaId:ids.area,addScreen:true});
    second={...incoming,areaName:"Teliyarganj",id:ids.second,paired:false,status:"offline"};
    return json(second);
   }
   assert.deepEqual(incoming,{name:"Prayagraj Phone 01",driverEmail:"driver@example.invalid",businessSlug:"pilot-business",latitude:25.4358,longitude:81.8463,radiusM:850,priceBma:1,areaId:ids.area});
   device={...incoming,areaName:"Teliyarganj",id:ids.device,paired:false,status:"offline"};
   return json(device);
  }
  if(path==="/admin/phone-pilot/pairing"){
   assert.equal(role,"admin");
   assert.equal(request.postDataJSON().deviceId,ids.device);
   device={...device,paired:true,status:"inside"};
   return json({code:"418205AB2140",expiresAt:expiry});
  }
  if(path==="/admin/phone-pilot/disconnect"){
   assert.equal(role,"admin");
   const {action,deviceId}=request.postDataJSON();
   assert.equal(deviceId,ids.device);
   assert.ok(["unpair","remove"].includes(action));
   device=action==="unpair"?{...device,paired:false,status:"unpaired"}:null;
   orders=orders.map(row=>["processing","scheduled","running"].includes(row.state)?{...row,state:"cancelled"}:row);
   return json({ok:true});
  }
  if(path==="/admin/phone-pilot/test"){
   assert.equal(role,"admin");
   assert.equal(request.postDataJSON().deviceId,ids.device);
   testAction=request.postDataJSON().action;
   return json({});
  }
  if(path==="/admin/phone-pilot/orders/"+ids.order){
   assert.equal(role,"admin");
   const {decision}=request.postDataJSON();
   assert.ok(["approve","cancel"].includes(decision));
   orders=[{...orders[0],state:decision==="approve"?"scheduled":"cancelled"}];
   return json(orders[0]);
  }
  if(path==="/phone-pilot/advertiser")return json({enabled:true,mode:bookingMode,bookingEnabled,businessId:ids.business,
   availableBma:"10",priceBma:"1",availableScreens:1,queuedOrders:orders.length,creatives:[{id:ids.creative,title:"Approved phone clip"}],orders});
  if(path==="/phone-pilot/advertiser/orders"){
   assert.equal(role,"advertiser");
   assert.ok(request.headers()["idempotency-key"]);
   assert.deepEqual(request.postDataJSON(),{creativeId:ids.creative,expectedBma:"1",expectedMode:bookingMode});
   orders=[{id:ids.order,amount:"1",title:"Approved phone clip",state:"processing",createdAt:expiry,expiresAt:expiry,mode:bookingMode}];
   return json(orders[0],201);
  }
  return json(path==="/me/bma-wallet"?{balance:"10"}:[]);
 });
 return {page,context,requests};
}
const noOverflow=async page=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"Mobile page should fit the viewport");

try{
 const {page:admin,requests:adminRequests}=await setup("admin",true,390);
 await admin.goto(local(ADMIN_ROOT+"/screens"));
 await admin.getByRole("heading",{name:"Private Prayagraj phone pilot",exact:true}).waitFor();
 await admin.getByLabel("Driver account email").fill("driver@example.invalid");
 await admin.getByLabel("Private advertiser business slug").fill("pilot-business");
 await admin.getByLabel("Prayagraj area").selectOption(ids.area);
 assert.equal(await admin.getByLabel("Centre latitude").inputValue(),"25.4358");
 assert.equal(await admin.getByLabel("Centre latitude").getAttribute("readonly"),"");
 assert.equal(await admin.getByLabel("Radius (metres)").inputValue(),"850");
 assert.equal(await admin.getByLabel("Radius (metres)").getAttribute("max"),"1000");
 await admin.getByRole("button",{name:"Save pilot configuration"}).click();
 await admin.getByText("Pilot phone configuration saved.").waitFor();
 await admin.getByText(/Area: Teliyarganj/).waitFor();
 assert.equal(await admin.getByRole("link",{name:"Screen Portal",exact:true}).getAttribute("href"),"/screen");
 await admin.getByRole("button",{name:"Issue pairing code"}).click();
 await admin.getByText("418205AB2140",{exact:true}).waitFor();
 await admin.getByRole("button",{name:"Play test clip"}).click();
 await admin.getByText("Test clip queued. Check the phone player.").waitFor();
 assert.equal(testAction,"play");
 await admin.getByRole("button",{name:"Stop phone playback"}).click();
 await admin.getByRole("button",{name:"Stop playback",exact:true}).click();
 await admin.getByText("Stop command sent to the phone.").waitFor();
 assert.equal(testAction,"stop");
 await admin.getByRole("button",{name:"Add phone screen"}).click();
 await admin.getByLabel("Phone name").fill("Prayagraj Phone 02");
 await admin.getByLabel("Driver account email").fill("second@example.invalid");
 assert.equal(await admin.getByLabel("Private advertiser business slug").getAttribute("readonly"),"");
 await admin.getByRole("button",{name:"Save pilot configuration"}).click();
 await admin.getByRole("option",{name:"Prayagraj Phone 02 · Not paired"}).waitFor({state:"attached"});
 await admin.getByLabel("Manage screen").selectOption(ids.second);
 await admin.getByText("second@example.invalid",{exact:false}).waitFor();
 await noOverflow(admin);
 const {page:advertiser,requests}=await setup("advertiser",true,390);
 await advertiser.goto(local("/advertiser/create-campaign"));
 await advertiser.getByText("Sandbox only. No real credits are held or spent.",{exact:false}).waitFor();
 await advertiser.getByText("1 ready screen",{exact:true}).waitFor();
 await advertiser.getByLabel("Approved creative",{exact:true}).selectOption(ids.creative);
 await advertiser.getByRole("button",{name:"Review phone booking"}).click();
 assert.equal(requests.filter(x=>x.method==="POST").length,0,"Viewing a quote must not hold BMA");
 await advertiser.getByRole("button",{name:"Submit test booking"}).click();
 await advertiser.getByText("Test booking sent for review. No real BMA was held.").waitFor();
 await advertiser.getByRole("list",{name:"Private phone pilot orders"}).getByText("Processing",{exact:true}).waitFor();
 await noOverflow(advertiser);
 await admin.getByRole("button",{name:"Refresh status"}).click();
 await admin.getByRole("button",{name:"Approve and schedule"}).click();
 await admin.getByRole("button",{name:"Approve booking",exact:true}).click();
 await admin.getByRole("list",{name:"Private phone pilot orders"}).getByText("Scheduled",{exact:true}).waitFor();
 await admin.getByText("Approved and waiting for the next eligible screen.").waitFor();
 orders=[{...orders[0],state:"delivered"}];
 await advertiser.goto(local("/advertiser/billing"));
 await advertiser.getByRole("heading",{name:"Private phone pilot receipts",exact:true}).waitFor();
 await advertiser.getByText("1 of 1 plays completed.",{exact:false}).waitFor();
 assert.equal(await advertiser.getByRole("button",{name:"Review phone booking"}).count(),0,"Billing stays read-only");
 await advertiser.goto(local("/advertiser/reports"));
 await advertiser.getByRole("heading",{name:"Private phone pilot delivery",exact:true}).waitFor();
 await advertiser.getByText("1 of 1 plays completed.",{exact:false}).waitFor();

 bookingMode="live";orders=[];
 await advertiser.goto(local("/advertiser/create-campaign"));
 await advertiser.getByLabel("Approved creative",{exact:true}).selectOption(ids.creative);
 await advertiser.getByRole("button",{name:"Review phone booking"}).click();
 await advertiser.getByText("This authorizes a real BMA hold. There is no rupee charge.",{exact:true}).waitFor();
 assert.equal(requests.filter(x=>x.method==="POST").length,1,"Opening the live dialog must not hold credits");
 await advertiser.getByRole("button",{name:"Hold 1 BMA"}).click();
 await advertiser.getByText("BMA hold placed. The phone booking is processing.").waitFor();

 await admin.getByRole("button",{name:"Refresh status"}).click();
 await admin.getByRole("list",{name:"Private phone pilot orders"}).getByText("Processing",{exact:true}).waitFor();
 await admin.getByLabel("Manage screen").selectOption(ids.device);
 await admin.getByText(/Driver: driver@example\.invalid/).waitFor();
 await admin.getByRole("button",{name:"Unlink phone"}).click();
 const unlink=admin.getByRole("dialog",{name:"Unlink this phone?"});
 await unlink.getByText("Unfinished plays assigned to this phone are cancelled",{exact:false}).waitFor();
 assert.equal(adminRequests.filter(r=>r.path.endsWith("/disconnect")).length,0,"Opening the confirmation must not revoke access");
 await unlink.getByRole("button",{name:"Unlink phone",exact:true}).click();
 await admin.getByText("Screen unlinked from the Driver account.").waitFor();
 await admin.getByText("Not paired",{exact:true}).waitFor();
 await admin.getByRole("list",{name:"Private phone pilot orders"}).getByText("Cancelled",{exact:true}).waitFor();
 await admin.getByRole("button",{name:"Remove screen setup"}).click();
 await admin.getByRole("dialog",{name:"Remove screen setup?"}).getByRole("button",{name:"Archive and remove setup"}).click();
 await admin.getByText("Screen setup archived.").waitFor();
 await admin.getByText("Prayagraj Phone 02",{exact:true}).waitFor();
 await admin.getByRole("list",{name:"Private phone pilot orders"}).getByText("Cancelled",{exact:true}).waitFor();
 assert.equal(adminRequests.filter(r=>r.path.endsWith("/disconnect")).length,2);

 bookingEnabled=false;orders=[];
 await advertiser.goto(local("/advertiser/create-campaign"));
 await advertiser.getByText("BMA checkout is off until real screen playback is verified.",{exact:true}).waitFor();
 await advertiser.getByLabel("Approved creative",{exact:true}).selectOption(ids.creative);
 assert.equal(await advertiser.getByRole("button",{name:"Review phone booking"}).isDisabled(),true);
 await admin.getByRole("button",{name:"Refresh status"}).click();
 await admin.getByText("BMA checkout is off until real screen playback is verified. Pairing and test playback are still available.").waitFor();
 assert.equal(await admin.getByRole("button",{name:"Issue pairing code"}).isEnabled(),true);
 await admin.getByRole("button",{name:"Edit pilot configuration"}).click();
 await admin.getByLabel("Phone name").fill("Teliyarganj display");
 await admin.getByRole("button",{name:"Save pilot configuration"}).click();
 await admin.getByText("Teliyarganj display",{exact:true}).waitFor();
 const {page:ordinary}=await setup("advertiser",false,1280);
 const loaded=ordinary.waitForResponse(r=>r.url().endsWith("/phone-pilot/advertiser")&&r.status()===404);
 await ordinary.goto(local("/advertiser/create-campaign"));
 await loaded;
 assert.equal(await ordinary.getByRole("heading",{name:"Book a private phone test",exact:true}).count(),0);
 console.log("Private phone pilot Admin and Advertiser browser flows passed");
}finally{
 await browser.close();
}
