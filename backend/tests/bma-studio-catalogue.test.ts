import assert from "node:assert/strict";
import test from "node:test";
import {configuredStudio,estimateInput,requestInput,studioEstimate} from "../src/modules/studio/catalogue.js";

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

test("placeholder Studio estimates bind a 1,000-unit minimum and multi-area pilot plan",()=>{
 const demo=configuredStudio({})!;
 const pilot={name:"Lucknow",slug:"lucknow"};
 const variantId="paper-cups";
 const input={variantId,quantity:1000,areaNames:["Hazratganj","Gomti Nagar"]};
 const estimate=studioEstimate(demo,input,"tenant",pilot);
 assert.equal(estimate.placeholderPricing,true);
 assert.equal(estimate.subtotalPaise,350000);
 assert.deepEqual(estimate.distribution,{city:"Lucknow",citySlug:"lucknow",areas:input.areaNames});
 assert.notEqual(estimate.fingerprint,studioEstimate(demo,{...input,areaNames:["Hazratganj"]},"tenant",pilot).fingerprint);
 assert.throws(()=>studioEstimate(demo,{...input,quantity:999},"tenant",pilot),/Quantity/);
 assert.throws(()=>studioEstimate(demo,{...input,areaNames:["Hazratganj","hazratganj"]},"tenant",pilot),/distinct/);
 assert.throws(()=>studioEstimate(demo,input,"tenant",null),/active pilot city/);
});
