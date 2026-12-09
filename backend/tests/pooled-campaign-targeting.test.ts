import assert from "node:assert/strict";
import test from "node:test";
import {allocatePooledSlots} from "../src/modules/campaign-slots/pooled-estimate.js";
import {previewInput,slotSelection} from "../src/modules/campaign-slots/estimate.js";
import {spreadTurnSize} from "../src/modules/campaign-slots/phone-delivery.js";

const a="4a8f19f7-00cf-4bbf-8eea-d1d6a5390708",b="8d451b3f-da0b-4974-95b8-41909dfe31a4";
test("accept canonical geographic scopes without accepting mixed legacy and new targets",()=>{
 for(const target of [{kind:"areas",ids:[a,b]},{kind:"cities",ids:[a]},{kind:"states",ids:["UP","DL"]},{kind:"india"}]){
  assert.ok(slotSelection.safeParse({target,mode:"slots",value:10}).success);
  assert.ok(!slotSelection.safeParse({target,areaId:a,mode:"slots",value:10}).success);
 }
 assert.ok(slotSelection.safeParse({areaId:a,mode:"slots",value:2}).success);
 assert.ok(!previewInput.safeParse({target:{kind:"states",ids:["bogus"]}}).success);
});
test("allocates total slots across areas fairly until caps, using actual area prices",()=>{
 const pool=[{id:a,remaining:4,price:100},{id:b,remaining:20,price:150}];
 assert.deepEqual([...allocatePooledSlots(pool,10,null).values()],[4,6]);
 const budgeted=[...allocatePooledSlots(pool,null,570).values()];
 assert.deepEqual(budgeted,[2,2]);
 assert.ok(budgeted[0]!*100+budgeted[1]!*150<=570);
});
test("screen turns spread over online capacity, without permanent reservation to a screen",()=>{
 assert.equal(spreadTurnSize(10,5,1),2);
 assert.equal(spreadTurnSize(10,1,1),10);
 assert.equal(spreadTurnSize(10,5,3),1);
 assert.equal(spreadTurnSize(0,5,1),0);
});
