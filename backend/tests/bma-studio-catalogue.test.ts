import assert from "node:assert/strict";
import test from "node:test";
import {Prisma,type PrismaClient} from "@prisma/client";
import {HttpError} from "../src/lib/http-error.js";
import {executeIdempotent} from "../src/modules/drivers/idempotency.js";
import {configuredStudio,estimateInput,requestInput,resolveStudioDistribution,studioEstimate} from "../src/modules/studio/catalogue.js";

const variant={id:"cup-fixture",productId:"cups",label:"Synthetic 240ml cup",minQuantity:1000,maxQuantity:2000,unitPaise:1125};
const json=JSON.stringify({version:"test-1",variants:[variant]});
const env={STUDIO_MERCHANDISE_ESTIMATES_ENABLED:"true",STUDIO_MERCHANDISE_CATALOGUE:json};

test("strictly configured estimates and review requests fail closed independently",()=>{
 assert.equal(configuredStudio({STUDIO_MERCHANDISE_ESTIMATES_ENABLED:"false"}),null);
 assert.equal(configuredStudio({...env,STUDIO_MERCHANDISE_ESTIMATES_ENABLED:"TRUE"}),null);
 assert.equal(configuredStudio({...env,STUDIO_MERCHANDISE_CATALOGUE:"{"}),null);
 for(const variants of [[variant,variant],[{...variant,unitPaise:0}],[{...variant,productId:"missing"}],[{...variant,minQuantity:2501}],[{...variant,supplierEmail:"never@example.invalid"}]])
  assert.equal(configuredStudio({...env,STUDIO_MERCHANDISE_CATALOGUE:JSON.stringify({version:"test-1",variants})}),null);
 assert.equal(configuredStudio(env)?.requestsEnabled,false);
 assert.equal(configuredStudio({...env,STUDIO_MERCHANDISE_REQUESTS_ENABLED:"true"})?.requestsEnabled,true);
});
test("server computes exact paise, enforces MOQ, and varies snapshots with tenant and catalogue",()=>{
 const c=configuredStudio(env)!;
 const snapshot=studioEstimate(c,{variantId:variant.id,quantity:1056},"business-one");
 assert.equal(snapshot.subtotalPaise,1188000);
 assert.equal(snapshot.taxAndDeliveryIncluded,false);
 assert.notEqual(snapshot.fingerprint,studioEstimate(c,{variantId:variant.id,quantity:1056},"business-two").fingerprint);
 assert.notEqual(snapshot.fingerprint,studioEstimate({...c,variants:[{...c.variants[0]!,unitPaise:2125}]},{variantId:variant.id,quantity:1056},"business-one").fingerprint);
 assert.throws(()=>studioEstimate(c,{variantId:variant.id,quantity:999},"business-one"),/Quantity/);
 assert.throws(()=>studioEstimate(c,{variantId:"missing",quantity:100},"business-one"),/available variant/);
 assert.equal(estimateInput.safeParse({variantId:variant.id,quantity:1056,unitPaise:1}).success,false);
 assert.equal(requestInput.safeParse({variantId:variant.id,quantity:1056,fingerprint:snapshot.fingerprint,png:"secret"}).success,false);
});

test("placeholder Studio estimates bind price and canonical published city and area identity",async()=>{
 const demo=configuredStudio({})!;
 const zones=[{id:"f300df07-8b1e-410b-b5e2-ef6c3071eaae",name:"Hazratganj"},
  {id:"cc9b5671-7867-4569-af95-71c7c52bdc7a",name:"Gomti Nagar"}];
 const city={id:"d2043005-6eb3-4ff6-bfea-ad1c50321f18",name:"Lucknow",slug:"lucknow",zones};
 const input={variantId:"paper-cups",quantity:1000,cityId:city.id,areaIds:zones.map(zone=>zone.id)};
 const estimate=studioEstimate(demo,input,"tenant",city);
 assert.equal(estimate.placeholderPricing,true);
 assert.equal(estimate.subtotalPaise,350000);
 assert.deepEqual(estimate.distribution,{city:"Lucknow",citySlug:"lucknow",areas:zones.map(zone=>zone.name),
  cityId:city.id,areaIds:input.areaIds});
 assert.notEqual(estimate.fingerprint,studioEstimate(demo,input,"tenant",{...city,zones:[zones[0]!]}).fingerprint);
 assert.notEqual(estimate.fingerprint,studioEstimate(demo,input,"tenant",{...city,zones:[{...zones[0]!,name:"Renamed area"},zones[1]!]}).fingerprint);
 assert.throws(()=>studioEstimate(demo,{...input,quantity:999},"tenant",city),/Quantity/);
 assert.equal(estimateInput.safeParse({...input,areaIds:[]}).success,false);
 assert.equal(estimateInput.safeParse({...input,areaIds:["not-a-zone"]}).success,false);
 const unused={} as Parameters<typeof resolveStudioDistribution>[0];
 await assert.rejects(resolveStudioDistribution(unused,{...input,areaIds:[zones[0]!.id,zones[0]!.id.toUpperCase()]}),/distinct/);
 await assert.rejects(resolveStudioDistribution(unused,{...input,areaNames:["Hazratganj"]}),/either/);
 await assert.rejects(resolveStudioDistribution(unused,{variantId:input.variantId,quantity:input.quantity}),/published city/);
});

test("Studio checkout reports conflict after the database exhausts serialization retries",async()=>{
 let attempts=0;
 const db={$transaction:async()=>{
  attempts++;
  throw new Prisma.PrismaClientKnownRequestError("synthetic serialization conflict",{
   code:"P2034",clientVersion:"test",
  });
 }} as unknown as PrismaClient;
 await assert.rejects(executeIdempotent(db,{
  userId:"fixture-advertiser",role:"ADVERTISER",sessionId:"fixture-session",
  expiresAt:new Date(),tokenHash:"fixture-token",mfaVerifiedAt:null,
 },"fixture-checkout-key","/studio/checkout","POST",{},async()=>{
  throw new Error("No checkout may succeed without a committed transaction");
 }),error=>error instanceof HttpError&&error.status===409&&error.code==="WRITE_CONFLICT");
 assert.equal(attempts,3,"Database serialization conflicts are retried before reporting the conflict");
});
