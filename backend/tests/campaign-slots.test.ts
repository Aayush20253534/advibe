import {modeledViews,potentialReach} from "../src/modules/campaign-slots/potential-reach.js";
import assert from "node:assert/strict";
import test from "node:test";
import {assertExclusiveCampaign,estimateSlots,previewInput,slotRateInput} from "../src/modules/campaign-slots/estimate.js";

const body={businessId:"11111111-1111-4111-8111-111111111111",areaId:"22222222-2222-4222-8222-222222222222",
 startDate:"2027-01-04",endDate:"2027-01-10",weekdays:[0,1,2,3,4,5,6]};
test("duration yields verified planning capacity without claiming a reservation",()=>{
 for(const [durationSeconds,capacity] of [[10,3600],[15,2400],[30,1200]]){
  const plan=estimateSlots(previewInput.parse({...body,durationSeconds,mode:"slots",value:100}),2,200);
  assert.equal(plan.maxSlotsPerScreenDay,capacity);
  assert.equal(plan.maxSlotsPerDay,capacity!*2);
  assert.equal(plan.totalSlots,700);assert.equal(plan.estimatedTotalPaise,140000);
 }
});
test("daily and weekly INR floors, whole slots, and unused budget are exact",()=>{
 const input=previewInput.parse({...body,durationSeconds:10,mode:"daily",value:25000});
 const daily=estimateSlots(input,3,300);
 assert.equal(daily.slotsPerDay,83);assert.equal(daily.budgetRemainderPaise,100);
 const weekly=estimateSlots({...input,mode:"weekly",value:175000},3,300);
 assert.equal(weekly.slotsPerDay,83);assert.equal(weekly.budgetRemainderPaise,700);
 assert.throws(()=>estimateSlots({...input,value:24999},3,300),{code:"SLOT_BUDGET_MINIMUM"});
 assert.throws(()=>estimateSlots({...input,mode:"weekly",value:174999},3,300),{code:"SLOT_BUDGET_MINIMUM"});
 assert.equal(estimateSlots(input,1,50000).totalSlots,0);
});
test("invalid inventory, rate, request capacity, date, and money fail closed",()=>{
 const input=previewInput.parse({...body,durationSeconds:30,mode:"slots",value:1200});
 assert.equal(estimateSlots(input,1,100).slotsPerDay,1200);
 assert.throws(()=>estimateSlots({...input,value:1201},1,100),{code:"SLOT_COUNT_EXCEEDS_CAPACITY"});
 assert.throws(()=>estimateSlots(input,0,100),{code:"SLOT_SCREENS_UNAVAILABLE"});
 assert.throws(()=>estimateSlots(input,1,103),{code:"SLOT_RATE_UNAVAILABLE"});
 assert.equal(previewInput.safeParse({...input,startDate:"2027-02-31"}).success,false);
 assert.equal(previewInput.safeParse({...input,unitPricePaise:1}).success,false);
 assert.equal(slotRateInput.safeParse({...body,durationSeconds:10,pricePaise:101}).success,false);
 assert.doesNotThrow(()=>assertExclusiveCampaign({objective:"awareness"}));
 assert.throws(()=>assertExclusiveCampaign({slotDurationSeconds:10}),{code:"SHARED_SLOT_CHECKOUT_UNAVAILABLE"});
});

test("population and airtime model is monotonic, bounded, and does not invent missing data",()=>{
 const area={populationMin:20_000,populationMax:40_000};
 assert.equal(potentialReach({...area,populationMin:null},600_000),null);
 assert.equal(potentialReach(area,-1000),null);
 assert.deepEqual(potentialReach(area,0),{min:0,max:0});
 assert.deepEqual(potentialReach(area,600_000),{min:8,max:67});
 assert.deepEqual(potentialReach(area,3_600_000),{min:50,max:400});
 assert.deepEqual(potentialReach(area,4_000_000_000),{min:20_000,max:40_000});
});

test("Views use an area benchmark when resident population is not configured",()=>{
 const population={populationMin:null,populationMax:null};
 assert.equal(modeledViews(population,null,3_600_000),null);
 assert.deepEqual(modeledViews(population,{min:40000,max:50000},3_600_000),{min:100,max:500});
 assert.deepEqual(modeledViews({populationMin:20000,populationMax:40000},{min:40000,max:50000},3_600_000),{min:50,max:400});
});
