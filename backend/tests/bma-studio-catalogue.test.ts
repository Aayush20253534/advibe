import assert from "node:assert/strict";
import test from "node:test";
import {configuredStudio,estimateInput,requestInput,studioEstimate} from "../src/modules/studio/catalogue.js";

const variant={id:"cup-fixture",productId:"cups",label:"Synthetic 240ml cup",minQuantity:50,maxQuantity:200,unitPaise:1125};
const json=JSON.stringify({version:"test-1",variants:[variant]});
const env={STUDIO_MERCHANDISE_ESTIMATES_ENABLED:"true",STUDIO_MERCHANDISE_CATALOGUE:json};

test("strictly configured estimates and review requests fail closed independently",()=>{
 assert.equal(configuredStudio({}),null);
 assert.equal(configuredStudio({...env,STUDIO_MERCHANDISE_ESTIMATES_ENABLED:"TRUE"}),null);
 assert.equal(configuredStudio({...env,STUDIO_MERCHANDISE_CATALOGUE:"{"}),null);
 for(const variants of [[variant,variant],[{...variant,unitPaise:0}],[{...variant,productId:"missing"}],[{...variant,minQuantity:501}],[{...variant,supplierEmail:"never@example.invalid"}]])
  assert.equal(configuredStudio({...env,STUDIO_MERCHANDISE_CATALOGUE:JSON.stringify({version:"test-1",variants})}),null);
 assert.equal(configuredStudio(env)?.requestsEnabled,false);
 assert.equal(configuredStudio({...env,STUDIO_MERCHANDISE_REQUESTS_ENABLED:"true"})?.requestsEnabled,true);
});
test("server computes exact paise, enforces MOQ, and varies snapshots with tenant and catalogue",()=>{
 const c=configuredStudio(env)!;
 const snapshot=studioEstimate(c,{variantId:variant.id,quantity:56},"business-one");
 assert.equal(snapshot.subtotalPaise,63000);
 assert.equal(snapshot.taxAndDeliveryIncluded,false);
 assert.notEqual(snapshot.fingerprint,studioEstimate(c,{variantId:variant.id,quantity:56},"business-two").fingerprint);
 assert.notEqual(snapshot.fingerprint,studioEstimate({...c,variants:[{...c.variants[0]!,unitPaise:2125}]},{variantId:variant.id,quantity:56},"business-one").fingerprint);
 assert.throws(()=>studioEstimate(c,{variantId:variant.id,quantity:49},"business-one"),/Quantity/);
 assert.throws(()=>studioEstimate(c,{variantId:"missing",quantity:100},"business-one"),/available variant/);
 assert.equal(estimateInput.safeParse({variantId:variant.id,quantity:56,unitPaise:1}).success,false);
 assert.equal(requestInput.safeParse({variantId:variant.id,quantity:56,fingerprint:snapshot.fingerprint,png:"secret"}).success,false);
});
