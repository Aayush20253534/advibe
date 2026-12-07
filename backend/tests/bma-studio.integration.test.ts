import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {once} from "node:events";
import type {AddressInfo} from "node:net";
import test from "node:test";
import {PrismaClient} from "@prisma/client";
import {createApp} from "../src/app.js";
import {loadConfig} from "../src/config/env.js";
import {createLogger} from "../src/lib/logger.js";
import {hashToken,mac,makeSessionToken} from "../src/modules/auth/security.js";
import {loadAuthSettings} from "../src/modules/auth/settings.js";
import {availableBma} from "../src/modules/tokens/bma-balance.js";
import {encryptTotpSecret} from "../src/modules/auth/mfa.js";

const url=process.env.DATABASE_URL;
if(process.env.NODE_ENV!=="test"||process.env.DB_TEST_ALLOWED!=="true"||!url)
 throw Error("Phase 11 requires disposable local PostgreSQL");
const target=new URL(url);
if(!["localhost","127.0.0.1","::1"].includes(target.hostname)||!/(^|[_-])(test|ci)([_-]|$)/.test(target.pathname.slice(1)))
 throw Error("Phase 11 refuses a non-test database");

type Estimate={fingerprint:string;subtotalPaise:number;distribution?:{city:string;citySlug:string;areas:string[]}};
type Settlement={totalPaise:string;tokens:string|null;balanceTokens:string|null;payment:{id:string;tokens:string}|null};
type BmaSettlement={totalPaise:string;artworkHandoffConfirmed:boolean;bmaCredits:string|null;balanceBmaCredits:string|null;
 bmaPayment:{id:string;credits:string}|null;payment:{id:string;tokens:string}|null};
type Summary={id:string;estimate:Estimate;status:string;finalQuote?:Settlement|null};
async function data<T>(response:Response):Promise<T>{
 return (await response.json() as {data:T}).data;
}
test("Studio Express routes enforce tenant and MFA gates, snapshot immutable requests, and audit a single decision",async ()=>{
 const db=new PrismaClient(),tag=randomUUID().slice(0,8);
 const config=loadConfig({NODE_ENV:"test",LOG_LEVEL:"silent"});
 const settings=loadAuthSettings({AUTH_SECRET:"ci_only_dev_test_auth_secret_32_characters_long_value",
  MFA_ENCRYPTION_KEY:"3f4e8bb1976542ac8ef51b03d9607a2acb8970645a1ed3c0b7d14982f63a0e57"},config);
 const fixtureKeys=["STUDIO_MERCHANDISE_ESTIMATES_ENABLED","STUDIO_MERCHANDISE_REQUESTS_ENABLED","STUDIO_MERCHANDISE_CATALOGUE","ADVERTISER_TOKENS_ENABLED","ADVERTISER_TOKEN_BOOKING_ENABLED","ADVERTISER_TOKEN_BOOKING_PAISE_PER_UNIT"] as const;
 const previous=fixtureKeys.map(key=>process.env[key]);
 const set=(enabled:boolean,rate:number)=>{
  process.env.STUDIO_MERCHANDISE_ESTIMATES_ENABLED=String(enabled);
  process.env.STUDIO_MERCHANDISE_REQUESTS_ENABLED=String(enabled);
  process.env.STUDIO_MERCHANDISE_CATALOGUE=JSON.stringify({version:"fixture",
   variants:[{id:"fixture-cup",productId:"cups",label:"Synthetic cup",minQuantity:1000,maxQuantity:5000,unitPaise:rate}]});
 };
 const now=new Date();
 const actor=async(role:"ADMIN"|"ADVERTISER",label:string)=>{
  const user=await db.user.create({data:{role,displayName:label,status:"ACTIVE",emailVerifiedAt:now,
   passwordHash:"hash-not-used-with-fixture-session",email:"p11-"+label+"-"+tag+"@example.invalid",
   ...(role==="ADVERTISER"?{advertiserKycStatus:"APPROVED" as const,advertiserKycApprovedAt:now}:{})}});
  if(role==="ADMIN")await db.adminMfaCredential.create({data:{userId:user.id,
   secretCipher:encryptTotpSecret(settings,user.id,"GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"),
   enabledAt:new Date(Date.now()-50000)}});
  const token=makeSessionToken(),tokenHash=hashToken(token);
  await db.session.create({data:{userId:user.id,tokenHash,expiresAt:new Date(Date.now()+600000),
   ...(role==="ADMIN"?{mfaVerifiedAt:new Date()}:{} )}});
  return {id:user.id,cookie:"advibe_dev_session="+token,csrf:mac(settings,"csrf",tokenHash)};
 };
 const app=createApp(config,createLogger(config),async()=>{}, {db,settings,sender:async()=>{}},async()=>false);
 const server=app.listen(0,"127.0.0.1");
 try{
  await once(server,"listening");
  const root="http://127.0.0.1:"+(server.address() as AddressInfo).port+"/api/v1";
  const owner=await actor("ADVERTISER","owner"),viewer=await actor("ADVERTISER","viewer");
  const stranger=await actor("ADVERTISER","stranger"),admin=await actor("ADMIN","admin");
  const business=await db.business.create({data:{ownerUserId:owner.id,slug:"studio-"+tag,displayName:"Synthetic studio",
   memberships:{create:[{role:"OWNER",userId:owner.id},{role:"VIEWER",userId:viewer.id}]}}});
  const tenant="/businesses/"+business.id+"/studio",queue="/admin/studio/quote-requests";
  const send=(path:string,user?:Awaited<ReturnType<typeof actor>>,body?:object,key?:string,csrf=true)=>fetch(root+path,{
   method:body?"POST":"GET",
   headers:{...(user?{Cookie:user.cookie}:{}),...(user&&csrf?{"X-CSRF-Token":user.csrf}:{}),
    ...(key?{"Idempotency-Key":key}:{}),...(body?{"Content-Type":"application/json"}:{})},
   ...(body?{body:JSON.stringify(body)}:{}),
  });
  assert.equal((await send(tenant+"/catalogue")).status,401);
  assert.equal((await send(tenant+"/catalogue",stranger)).status,404);
  set(false,1500);
  assert.deepEqual(await data<{version:null;variants:unknown[];requestsEnabled:boolean}>(await send(tenant+"/catalogue",owner)),{version:null,variants:[],requestsEnabled:false});
  set(true,1500);
  assert.equal((await data<{requestsEnabled:boolean}>(await send(tenant+"/catalogue",viewer))).requestsEnabled,false);
  assert.equal((await send(queue,owner)).status,403);
  assert.equal((await send(tenant+"/estimate",owner,{variantId:"fixture-cup",quantity:999})).status,422);
  const city=await db.city.create({data:{slug:"studio-published-"+tag,name:"Lucknow fixture",countryCode:"IN",timeZone:"Asia/Kolkata",state:"PUBLISHED"}});
  const hiddenCity=await db.city.create({data:{slug:"studio-draft-"+tag,name:"Hidden fixture",countryCode:"IN",timeZone:"Asia/Kolkata",state:"DRAFT"}});
  const otherCity=await db.city.create({data:{slug:"studio-other-"+tag,name:"Other fixture",countryCode:"IN",timeZone:"Asia/Kolkata",state:"PUBLISHED"}});
  const legacyCity=await db.city.create({data:{slug:"studio-legacy-"+tag,name:"Legacy city fixture",countryCode:"IN",timeZone:"Asia/Kolkata",state:"PUBLISHED"}});
  const pilot=await db.city.findFirst({where:{isPilot:true,state:"PUBLISHED"}})??await db.city.create({
   data:{slug:"studio-pilot-"+tag,name:"Studio pilot fixture",countryCode:"IN",timeZone:"Asia/Kolkata",state:"PUBLISHED",isPilot:true}});
  const zone=(cityId:string,slug:string,name:string,state:"PUBLISHED"|"DRAFT"|"ARCHIVED"="PUBLISHED",studioEnabled=true)=>db.zone.create({
   data:{cityId,slug,name,state,studioEnabled,centerLat:26.85,centerLng:80.95,radiusMeters:1000}});
  const first=await zone(city.id,"hazratganj","Hazratganj");
  const second=await zone(city.id,"gomti-nagar","Gomti Nagar");
  const draft=await zone(city.id,"draft-area","Hidden area","DRAFT");
  const disabled=await zone(city.id,"not-enabled","Not enabled for Studio","PUBLISHED",false);
  await zone(legacyCity.id,"legacy-area","Historical area","PUBLISHED",false);
  const historicalPilot=await zone(pilot.id,"legacy-pilot-"+tag,"Historical pilot area "+tag,"PUBLISHED",false);
  const foreign=await zone(otherCity.id,"other-area","Foreign area");
  const hidden=await zone(hiddenCity.id,"hidden-area","Hidden city area");
  const catalogueData=await data<{distributionCities:Array<{id:string;zones:Array<{id:string;name:string}>}>}>(await send(tenant+"/catalogue",owner));
  assert.equal(catalogueData.distributionCities.some(entry=>entry.id===hiddenCity.id),false);
  assert.equal(catalogueData.distributionCities.some(entry=>entry.id===legacyCity.id),false);
  assert.ok(catalogueData.distributionCities.some(entry=>entry.id===pilot.id));
  assert.ok(!catalogueData.distributionCities.find(entry=>entry.id===pilot.id)?.zones.some(area=>area.id===historicalPilot.id));
  assert.deepEqual(catalogueData.distributionCities.find(entry=>entry.id===city.id)?.zones,
   [{id:second.id,name:second.name},{id:first.id,name:first.name}]);
  const input={variantId:"fixture-cup",quantity:1060,cityId:city.id,areaIds:[first.id,second.id]};
  for(const bad of [
   {...input,areaIds:[draft.id]}, {...input,areaIds:[disabled.id]}, {...input,areaIds:[foreign.id]}, {...input,areaIds:[randomUUID()]},
   {...input,cityId:hiddenCity.id,areaIds:[hidden.id]},
  ])assert.equal((await send(tenant+"/estimate",owner,bad)).status,409);
  assert.equal((await send(tenant+"/estimate",owner,{...input,areaIds:[first.id,first.id]})).status,422);
  assert.equal((await send(tenant+"/estimate",owner,{variantId:input.variantId,quantity:input.quantity})).status,422);
  const legacySelection={variantId:input.variantId,quantity:input.quantity,areaNames:[historicalPilot.name]};
  assert.equal((await send(tenant+"/estimate",owner,legacySelection)).status,409);
  await db.zone.update({where:{id:historicalPilot.id},data:{studioEnabled:true}});
  assert.equal((await send(tenant+"/estimate",owner,legacySelection)).status,200);
  assert.equal((await send(tenant+"/estimate",owner,input,undefined,false)).status,403);
  const old=await data<Estimate>(await send(tenant+"/estimate",owner,input));
  set(true,1700);
  const requests=tenant+"/quote-requests";
  assert.equal((await send(requests,owner,{...input,fingerprint:old.fingerprint},randomUUID())).status,409);
  const fresh=await data<Estimate>(await send(tenant+"/estimate",owner,input));
  assert.equal(fresh.subtotalPaise,1802000);
  const key=randomUUID(),request={...input,fingerprint:fresh.fingerprint,designName:"Synthetic concept"};
  assert.equal((await send(requests,viewer,request,key)).status,404);
  const submitted=await send(requests,owner,request,key);
  assert.equal(submitted.status,201);
  const row=await data<Summary>(submitted);
  assert.equal(row.estimate.subtotalPaise,1802000);
  assert.equal(row.status,"REQUESTED");
  await db.zone.update({where:{id:second.id},data:{studioEnabled:false}});
  assert.equal((await send(requests,owner,request,randomUUID())).status,409);
  await db.zone.update({where:{id:second.id},data:{state:"ARCHIVED",studioEnabled:true}});
  assert.equal((await send(requests,owner,request,randomUUID())).status,409);
  const replay=await send(requests,owner,request,key);
  assert.equal(replay.status,200);
  assert.equal((await data<Summary>(replay)).id,row.id);
  assert.equal((await send(requests,stranger)).status,404);
  const op=queue+"/"+row.id+"/review";
  assert.equal((await send(op,admin,{decision:"REVIEWED",reason:"checked quote"},undefined,false)).status,403);
  assert.ok((await data<{requests:Summary[]}>(await send(queue,admin))).requests.some(item=>item.id===row.id));
  const decisions=await Promise.all([
   send(op,admin,{decision:"REVIEWED",reason:"checked quote"}),
   send(op,admin,{decision:"DECLINED",reason:"invalid amount"}),
  ]);
  assert.deepEqual(decisions.map(result=>result.status).sort(),[200,409]);
  assert.equal(await db.auditEvent.count({where:{resourceId:row.id,resourceType:"studio_quote_request"}}),2);
  await assert.rejects(db.studioQuoteRequest.update({where:{id:row.id},data:{estimate:{subtotalPaise:1}}}));
  const history=await data<Summary[]>(await send(requests,owner));
  assert.equal(history.length,1);
  const [saved]=history;
  assert.ok(saved);
  assert.equal(saved.estimate.subtotalPaise,1802000);
  assert.deepEqual(saved.estimate.distribution,{city:city.name,citySlug:city.slug,cityId:city.id,
   areaIds:input.areaIds,areas:[first.name,second.name]});
  assert.equal(Object.hasOwn(saved,"reviewReason"),false);

  // An explicitly priced final quote, not the estimate, authorizes Studio payment.
  const issue={totalPaise:"205001",terms:"Includes applicable tax and the agreed distribution areas."};
  const remaining={...input,areaIds:[first.id]};
  const remainingEstimate=await data<Estimate>(await send(tenant+"/estimate",owner,remaining));
  const remainingRequest={...remaining,fingerprint:remainingEstimate.fingerprint,designName:"Synthetic concept"};
  const another=await data<Summary>(await send(requests,owner,remainingRequest,randomUUID()));
  const checkout=requests+"/"+another.id+"/checkout";
  const final=queue+"/"+another.id+"/final-quote";
  assert.equal((await send(checkout,owner)).status,404);
  assert.equal((await send(final,owner,issue)).status,403);
  assert.equal((await send(final,admin,issue,undefined,false)).status,403);
  assert.equal((await send(final,admin,{...issue,totalPaise:"0"})).status,422);
  const quoteRace=await Promise.all([send(final,admin,issue),send(final,admin,issue)]);
  assert.deepEqual(quoteRace.map(r=>r.status).sort(),[201,409]);
  assert.equal((await send(checkout,stranger)).status,404);
  assert.equal((await send(checkout,viewer)).status,404);
  delete process.env.ADVERTISER_TOKENS_ENABLED;
  assert.equal((await send(checkout,owner)).status,503);
  process.env.ADVERTISER_TOKENS_ENABLED="true";
  process.env.ADVERTISER_TOKEN_BOOKING_ENABLED="true";
  process.env.ADVERTISER_TOKEN_BOOKING_PAISE_PER_UNIT="100";
  const preview=await data<Settlement>(await send(checkout,owner));
  assert.deepEqual([preview.totalPaise,preview.tokens,preview.balanceTokens],["205001","2051","0"]);
  const payment={expectedTotalPaise:"205001",expectedTokens:"2051"};
  assert.equal((await send(checkout,owner,payment,randomUUID(),false)).status,403);
  assert.equal((await send(checkout,owner,{...payment,expectedTotalPaise:"1802000"},randomUUID())).status,409);
  assert.equal((await send(checkout,owner,payment,randomUUID())).status,409);
  await db.advertiserTokenGrant.create({data:{businessId:business.id,actorUserId:admin.id,
   reason:"Studio token checkout synthetic funding",reference:"studio-"+tag,tokens:2051n}});
  const otherRequest=await data<Summary>(await send(requests,owner,remainingRequest,randomUUID()));
  assert.equal((await send(queue+"/"+otherRequest.id+"/final-quote",admin,issue)).status,201);
  const otherCheckout=requests+"/"+otherRequest.id+"/checkout";
  const payKeys=[randomUUID(),randomUUID()];
  const paidRace=await Promise.all([send(checkout,owner,payment,payKeys[0]),send(otherCheckout,owner,payment,payKeys[1])]);
  assert.deepEqual(paidRace.map(r=>r.status).sort(),[201,409]);
  const blocked=await paidRace.find(r=>r.status===409)!.json() as {error:{code:string}};
  assert.ok(["INSUFFICIENT_TOKENS","WRITE_CONFLICT"].includes(blocked.error.code),
    "A competing checkout must fail closed without a server error or a second debit");
  const index=paidRace.findIndex(r=>r.status===201);
  const receipt=await data<Settlement>(paidRace[index]!);
  const winner=[checkout,otherCheckout][index]!;
  const winningRequest=index===0?another:otherRequest;
  assert.equal(receipt.payment?.tokens,"2051");
  const repeated=await send(winner,owner,payment,payKeys[index]!);
  assert.equal(repeated.status,200);
  assert.equal((await data<Settlement>(repeated)).payment?.id,receipt.payment?.id);
  assert.equal((await send(winner,owner,payment,randomUUID())).status,409);
  assert.equal((await data<{balanceTokens:string}>(await send("/me/token-wallet/"+business.id,owner))).balanceTokens,"0");
  const paid=await data<Summary[]>(await send(requests+"?view=paid",owner));
  assert.deepEqual(paid.map(item=>item.id),[winningRequest.id]);
  assert.equal(paid[0]?.finalQuote?.payment?.id,receipt.payment?.id);
  assert.ok(!(await data<Summary[]>(await send(requests+"?view=open",owner))).some(item=>item.id===winningRequest.id));
  assert.equal((await send(requests+"?view=open&cursor="+winningRequest.id,owner)).status,404);
  assert.equal(await db.studioTokenPayment.count({where:{quoteRequestId:{in:[another.id,otherRequest.id]}}}),1);
  await assert.rejects(db.studioFinalQuote.update({where:{quoteRequestId:another.id},data:{totalPaise:1n}}));
  await assert.rejects(db.studioTokenPayment.delete({where:{id:receipt.payment!.id}}));

  const expired=await data<Summary>(await send(requests,owner,remainingRequest,randomUUID()));
  const expiredTime=new Date(Date.now()-1000);
  await db.studioQuoteRequest.update({where:{id:expired.id},data:{status:"REVIEWED",
   reviewedById:admin.id,reviewedAt:new Date(),reviewReason:"Historical expired quote"}});
  await db.studioFinalQuote.create({data:{quoteRequestId:expired.id,createdById:admin.id,totalPaise:10000n,
   createdAt:new Date(expiredTime.getTime()-7*86_400_000),expiresAt:expiredTime,terms:"Historical accepted terms"}});
  const ended=await send(requests+"/"+expired.id+"/checkout",owner);
  assert.equal(ended.status,409);
  assert.match(await ended.text(),/STUDIO_QUOTE_EXPIRED/);
  assert.equal((await send(requests,owner,remainingRequest,randomUUID())).status,201,"Expired quotes can be requested anew");
  const artworkIssue={...issue,totalPaise:"100000",artworkHandoffConfirmed:true};
  const bmaRequest=await data<Summary>(await send(requests,owner,remainingRequest,randomUUID()));
  const bmaRequestTwo=await data<Summary>(await send(requests,owner,remainingRequest,randomUUID()));
  const bmaPath=(id:string)=>requests+"/"+id+"/bma-checkout";
  const bmaConfirm={expectedTotalPaise:"100000",expectedBmaCredits:"1000"};
  const bmaExpired=await data<Summary>(await send(requests,owner,remainingRequest,randomUUID()));
  await db.studioQuoteRequest.update({where:{id:bmaExpired.id},data:{status:"REVIEWED",reviewedById:admin.id,
   reviewedAt:new Date(),reviewReason:"Expired BMA quote fixture"}});
  await db.studioFinalQuote.create({data:{quoteRequestId:bmaExpired.id,createdById:admin.id,totalPaise:100000n,
   createdAt:new Date(expiredTime.getTime()-7*86_400_000),expiresAt:expiredTime,terms:"Historical BMA terms",artworkHandoffConfirmed:true}});
  const bmaExpiredResponse=await send(bmaPath(bmaExpired.id),owner,bmaConfirm,randomUUID());
  assert.equal(bmaExpiredResponse.status,409);
  assert.match(await bmaExpiredResponse.text(),/STUDIO_QUOTE_EXPIRED/);
  // Only a final commercial quote can be paid; an already-settled legacy quote remains readable.
  assert.equal((await send(bmaPath(bmaRequest.id),owner)).status,404);
  const legacyReceipt=await data<BmaSettlement>(await send(bmaPath(winningRequest.id),owner));
  assert.equal(legacyReceipt.payment?.id,receipt.payment?.id);
  assert.equal(legacyReceipt.bmaPayment,null);
  const unpaidLegacy=index===0?otherRequest:another;
  const unconfirmed=await send(bmaPath(unpaidLegacy.id),owner);
  assert.equal(unconfirmed.status,409);
  assert.match(await unconfirmed.text(),/STUDIO_ARTWORK_HANDOFF_REQUIRED/);
  assert.equal((await send(queue+"/"+bmaRequest.id+"/final-quote",admin,{...artworkIssue,totalPaise:"100001"})).status,422);
  for(const id of [bmaRequest.id,bmaRequestTwo.id]){
   assert.equal((await send(queue+"/"+id+"/final-quote",admin,artworkIssue)).status,201);
  }
  const gate=await send(requests+"/"+bmaRequest.id+"/checkout",owner);
  assert.equal(gate.status,409);assert.match(await gate.text(),/STUDIO_BMA_ONLY/);
  assert.equal((await send(bmaPath(bmaRequest.id),viewer)).status,404);
  assert.equal((await send(bmaPath(bmaRequest.id),stranger)).status,404);
  assert.equal((await send(bmaPath(bmaRequest.id),owner,bmaConfirm,randomUUID(),false)).status,403);
  assert.equal((await send(bmaPath(bmaRequest.id),owner,{...bmaConfirm,expectedBmaCredits:"999"},randomUUID())).status,409);
  const low=await send(bmaPath(bmaRequest.id),owner,bmaConfirm,randomUUID());
  assert.equal(low.status,409);assert.match(await low.text(),/INSUFFICIENT_BMA/);
  const grant=await db.bmaAdminAdjustment.create({data:{targetUserId:owner.id,adminUserId:admin.id,requestKey:randomUUID(),
   delta:1000,reason:"Synthetic BMA credit fixture for Studio checkout"}});
  const bmaReview=await data<BmaSettlement>(await send(bmaPath(bmaRequest.id),owner));
  assert.deepEqual([bmaReview.totalPaise,bmaReview.bmaCredits,bmaReview.balanceBmaCredits,bmaReview.artworkHandoffConfirmed],
   ["100000","1000","1000",true]);
  const bmaIds=[bmaRequest.id,bmaRequestTwo.id],bmaKeys=[randomUUID(),randomUUID()];
  const bmaRace=await Promise.all(bmaIds.map((id,i)=>send(bmaPath(id),owner,bmaConfirm,bmaKeys[i])));
  assert.deepEqual(bmaRace.map(res=>res.status).sort(),[201,409]);
  const paidBmaIndex=bmaRace.findIndex(res=>res.status===201);
  const bmaReceipt=await data<BmaSettlement>(bmaRace[paidBmaIndex]!);
  assert.equal(bmaReceipt.bmaPayment?.credits,"1000");
  assert.equal(bmaReceipt.payment,null);
  const bmaWinner=bmaIds[paidBmaIndex]!;
  const bmaReplay=await send(bmaPath(bmaWinner),owner,bmaConfirm,bmaKeys[paidBmaIndex]!);
  assert.equal(bmaReplay.status,200);
  assert.equal((await data<BmaSettlement>(bmaReplay)).bmaPayment?.id,bmaReceipt.bmaPayment?.id);
  const totals=await db.studioBmaAllocation.findMany({where:{paymentId:bmaReceipt.bmaPayment!.id}});
  assert.deepEqual(totals.map(({sourceKind,sourceId,credits})=>[sourceKind,sourceId,credits]),[["ADMIN",grant.id,1000]]);
  assert.equal(await availableBma(db,owner.id),0n);
  assert.equal((await data<{balanceTokens:string}>(await send("/me/token-wallet/"+business.id,owner))).balanceTokens,"0");
  assert.equal(await db.studioQuoteSettlement.count({where:{quoteRequestId:bmaWinner,tender:"BMA"}}),1);
  assert.equal(await db.studioQuoteSettlement.count({where:{quoteRequestId:winningRequest.id,tender:"OPERATING_TOKEN"}}),1);
  await assert.rejects(db.studioTokenPayment.create({data:{quoteRequestId:bmaWinner,actorUserId:owner.id,tokens:1000n,paisePerToken:100n}}));
  await assert.rejects(db.studioBmaPayment.delete({where:{id:bmaReceipt.bmaPayment!.id}}));
  await assert.rejects(db.studioBmaAllocation.deleteMany({where:{paymentId:bmaReceipt.bmaPayment!.id}}));
  assert.ok((await data<Summary[]>(await send(requests+"?view=paid",owner))).some(item=>item.id===bmaWinner));
  assert.ok(!(await data<Summary[]>(await send(requests+"?view=open",owner))).some(item=>item.id===bmaWinner));

 }finally{
  const stopped=once(server,"close");server.closeAllConnections();server.close();await stopped;
  for(const [index,key] of fixtureKeys.entries()){
   if(previous[index]===undefined)delete process.env[key];
   else process.env[key]=previous[index];
  }
  // Audit events are append-only, with restrictive FKs. The test DB is disposable.
  await db.$disconnect();
 }
});
