import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import test from "node:test";
import argon2 from "argon2";
import express from "express";
import { Prisma, PrismaClient, type User } from "@prisma/client";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config/env.js";
import { assertDriverOnboardingCity, getDriverOnboardingCities } from "../src/config/pilot-city.js";
import { createGeoRouter } from "../src/modules/geo/routes.js";
import { assertPilotScreenScope } from "../src/modules/reservations/core.js";
import { createLogger } from "../src/lib/logger.js";
import { hashToken, mac, makeSessionToken } from "../src/modules/auth/security.js";
import { loadAuthSettings } from "../src/modules/auth/settings.js";
import { encryptTotpSecret } from "../src/modules/auth/mfa.js";

const url=process.env.DATABASE_URL;
if(process.env.NODE_ENV!=="test"||process.env.DB_TEST_ALLOWED!=="true"||!url)
  throw new Error("B9 requires disposable local PostgreSQL");
const target=new URL(url);
if(!["localhost","127.0.0.1","::1"].includes(target.hostname)||
    !/(^|[_-])(test|ci)([_-]|$)/.test(target.pathname.slice(1)))
  throw new Error("Refusing non-test database");
type Identity={cookie:string;csrf:string};
test("B9 city/zone/location catalog, GiST radius/bbox, privacy and screen mapping",async()=>{
  const db=new PrismaClient();
  const config=loadConfig({NODE_ENV:"test",LOG_LEVEL:"silent"});
  const settings=loadAuthSettings({
    AUTH_SECRET:"ci_only_dev_test_auth_secret_32_characters_long_value",
    MFA_ENCRYPTION_KEY:"3f4e8bb1976542ac8ef51b03d9607a2acb8970645a1ed3c0b7d14982f63a0e57",
  },config);
  await db.$connect();
  const seed=randomUUID().slice(0,8);
  const passwordHash=await argon2.hash("B9-Good-Test-Password-2026!",{type:argon2.argon2id});
  const rows=await Promise.all(["admin","driver","outsider","advertiser"].map(async role=>
    db.user.create({data:{email:"b9-"+role+"-"+seed+"@example.invalid",
      displayName:"B9 "+role,passwordHash,status:"ACTIVE",emailVerifiedAt:new Date(),
      role:role==="admin"?"ADMIN":role==="advertiser"?"ADVERTISER":"DRIVER",
      ...(role==="advertiser"?{advertiserKycStatus:"APPROVED" as const,advertiserKycApprovedAt:new Date()}:{})}})));
  const [admin,driver,outsider,advertiser]=rows as [User,User,User,User];
  await db.adminMfaCredential.create({data:{userId:admin.id,
    secretCipher:encryptTotpSecret(settings,admin.id,"GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"),
    enabledAt:new Date(Date.now()-60000)}});
  async function session(u:User,mfa=u.role==="ADMIN"):Promise<Identity>{
    const token=makeSessionToken();
    await db.session.create({data:{userId:u.id,tokenHash:hashToken(token),
      expiresAt:new Date(Date.now()+600000),
      ...(mfa?{mfaVerifiedAt:new Date()}:{}),
    }});
    return {cookie:"advibe_dev_session="+token,csrf:mac(settings,"csrf",hashToken(token))};
  }
  const identities=await Promise.all([admin,driver,outsider,advertiser].map(user=>session(user)));
  const [staff,d1,d2,ads]=identities as [Identity,Identity,Identity,Identity];
  const app=createApp(config,createLogger(config),async()=>{await db.user.count();},
    {db,settings,sender:async()=>{}},async()=>false);
  const server=app.listen(0,"127.0.0.1");
  try{
    await once(server,"listening");
    const root="http://127.0.0.1:"+(server.address() as AddressInfo).port+"/api/v1";
    const send=(method:string,path:string,who?:Identity,body?:object,key?:string,csrf=true)=>{
      const headers:Record<string,string>={Origin:"http://localhost:3000"};
      if(who)headers.Cookie=who.cookie;
      if(who&&csrf)headers["X-CSRF-Token"]=who.csrf;
      if(key)headers["Idempotency-Key"]=key;
      if(body)headers["Content-Type"]="application/json";
      return fetch(root+path,{method,headers,...(body?{body:JSON.stringify(body)}:{})});
    };
    const get=(p:string,who?:Identity)=>send("GET",p,who);
    const post=(p:string,b:object,who?:Identity,key?:string)=>send("POST",p,who,b,key);
    const patch=(p:string,b:object,who?:Identity)=>send("PATCH",p,who,b);
    const read=async<T>(res:globalThis.Response)=>await res.json() as T;
    const city={slug:"prayagraj-"+seed,name:"Prayagraj QA "+seed,countryCode:"IN",timeZone:"Asia/Kolkata",regionCode:"UP",centerLat:25.454,centerLng:81.833};
    assert.equal((await post("/admin/cities",city,d1,"driver-city-"+seed)).status,403);
    assert.equal((await post("/admin/cities",city,staff)).status,422);
    assert.equal((await send("POST","/admin/cities",staff,city,"no-csrf-"+seed,false)).status,403);
    assert.equal((await post("/admin/cities",{...city,timeZone:"Not/AZone"},staff,"bad-tz-"+seed)).status,422);
    assert.equal((await post("/admin/cities",{...city,centerLng:null},staff,"bad-center-"+seed)).status,422);
    const cityResponse=await post("/admin/cities",city,staff,"city-"+seed);
    assert.equal(cityResponse.status,201);
    const createdCity=await read<{data:{id:string;state:string}}>(cityResponse);
    assert.equal(createdCity.data.state,"draft");
    const cityId=createdCity.data.id;
    assert.equal((await post("/admin/cities",city,staff,"city-"+seed)).status,201);
    assert.equal((await post("/admin/cities",{...city,name:"changed"},staff,"city-"+seed)).status,409);
    const draftCities=await get("/public/cities");
    assert.equal(draftCities.status,200);
    assert.ok(!(await read<{data:Array<{id:string}>}>(draftCities)).data.some(row=>row.id===cityId),
      "The draft city must stay hidden even when other published cities already exist");
    assert.equal((await get("/admin/cities",d1)).status,403);
    const zoneData={cityId,slug:"civil-lines",name:"Civil Lines",
      centerLat:25.454,centerLng:81.833,radiusMeters:2500,populationMin:20_000,populationMax:40_000};
    const zoneResponse=await post("/admin/zones",zoneData,staff,"zone-"+seed);
    assert.equal(zoneResponse.status,201);
    const zoneId=(await read<{data:{id:string;state:string}}>(zoneResponse)).data.id;
    assert.equal((await patch("/admin/zones/"+zoneId,{populationMin:22_000},staff)).status,422);
    assert.equal((await patch("/admin/zones/"+zoneId,{populationMin:50_000,populationMax:40_000},staff)).status,422);
    assert.equal((await patch("/admin/zones/"+zoneId,{populationMin:20_000,populationMax:40_000},ads)).status,403);
    const cleared=await read<{data:{populationMin:null;populationMax:null}}>(
      await patch("/admin/zones/"+zoneId,{populationMin:null,populationMax:null},staff));
    assert.equal(cleared.data.populationMin,null);assert.equal(cleared.data.populationMax,null);
    assert.equal((await patch("/admin/zones/"+zoneId,{populationMin:20_000,populationMax:40_000},staff)).status,200);
    assert.equal((await patch("/admin/zones/"+zoneId,{studioEnabled:true},staff)).status,409);
    assert.equal((await patch("/admin/zones/"+zoneId,{state:"published"},staff)).status,409,
      "Zone cannot publish while its parent city is a draft");
    assert.equal((await patch("/admin/cities/"+cityId,{state:"published"},staff)).status,200);
    assert.equal((await patch("/admin/cities/"+cityId,{centerLat:25.5},staff)).status,422);
    assert.equal((await patch("/admin/cities/"+cityId,{centerLat:25.5,centerLng:81.7},staff)).status,200);
    const cityCatalogue=await read<{data:Array<{id:string;centerLat:number;centerLng:number}>}>(await get("/public/cities"));
    assert.equal(cityCatalogue.data.find(x=>x.id===cityId)?.centerLat,25.5);
    assert.equal(cityCatalogue.data.find(x=>x.id===cityId)?.centerLng,81.7);
    assert.equal((await patch("/admin/zones/"+zoneId,{state:"published"},staff)).status,200);
    const visits={min:40000,max:50000,scope:"Bridge crossings",basis:"Reported daily persons, September",source:"https://example.com/count"};
    assert.equal((await patch("/admin/zones/"+zoneId,{dailyVisitBenchmark:{...visits,source:"http://example.com"}},staff)).status,422);
    assert.equal((await patch("/admin/zones/"+zoneId,{dailyVisitBenchmark:visits},staff)).status,200);
    const enabledStudio=await read<{data:{studioEnabled:boolean}}>(await patch("/admin/zones/"+zoneId,{studioEnabled:true},staff));
    assert.equal(enabledStudio.data.studioEnabled,true);
    assert.ok(await db.auditEvent.count({where:{resourceId:zoneId,action:"geo.studio_area_enabled"}}));
    const inside={zoneId,slug:"site-one",name:"Approved location one",lat:25.455,lng:81.833};
    assert.equal((await post("/admin/locations",{...inside,lat:26},staff,"bad-site-"+seed)).status,422);
    const a=await post("/admin/locations",inside,staff,"site-one-"+seed);
    assert.equal(a.status,201);
    const site1=(await read<{data:{id:string;state:string}}>(a)).data;
    assert.equal(site1.state,"draft");
    const publicCityLocations="/public/locations?citySlug="+city.slug;
    const hidden=(await read<{data:unknown[]}>(await get(publicCityLocations))).data;
    assert.deepEqual(hidden,[],"Draft sites must not leak publicly");
    assert.equal((await patch("/admin/zones/"+zoneId,{centerLat:26.5},staff)).status,409,
      "Zone geometry locked once sites exist");
    assert.equal((await patch("/admin/locations/"+site1.id,{state:"published"},d1)).status,403);
    assert.equal((await patch("/admin/locations/"+site1.id,{state:"published"},staff)).status,200);
    assert.equal((await post("/admin/locations",{...inside,slug:"site-two",name:"Site two",lat:25.459},
      staff,"site-two-"+seed)).status,201);
    const locations=(await read<{data:Array<{id:string;lat:number;city:string;zone:string}>;meta:{
      limit:number;nextCursor:string|null}}>(await get(publicCityLocations))).data;
    assert.equal(locations.length,1);
    assert.equal(locations[0]!.id,site1.id);
    assert.equal(locations[0]!.city,city.name);
    assert.equal((await get("/locations",ads)).status,200);
    assert.deepEqual((await read<{data:Array<{id:string}>}>(await get("/public/locations?q=APPROVED%20LOCATION"))).data.map(x=>x.id),[site1.id]);
    assert.deepEqual((await read<{data:unknown[]}>(await get("/public/locations?q=not-a-match"))).data,[]);
    assert.equal((await get("/public/locations?q="+ "x".repeat(101))).status,422);
    const adminList=await get("/admin/locations",staff);
    assert.equal(adminList.status,200);
    assert.equal((await read<{data:unknown[]}>(adminList)).data.length,2);
    assert.equal((await get("/admin/locations",d1)).status,403);
    assert.equal((await get("/public/locations?minLat=24&minLng=80&maxLat=27")).status,422);
    assert.equal((await get("/public/locations?minLat=0&minLng=0&maxLat=90&maxLng=180")).status,422);
    assert.equal((await get("/public/locations?cursor=bogus")).status,422);
    assert.equal((await get("/public/locations?lat=25.45&lng=81.83")).status,422);
    const bboxes=[
      "/public/locations?minLat=25.44&minLng=81.82&maxLat=25.47&maxLng=81.84",
      "/public/locations?lat=25.454&lng=81.833&radiusMeters=700",
    ];
    for(const p of bboxes){
      const result=await get(p);assert.equal(result.status,200,p);
      assert.deepEqual((await read<{data:Array<{id:string}>}>(result)).data.map(x=>x.id),[site1.id]);
    }
    assert.deepEqual((await read<{data:unknown[]}>(await get(
      "/public/locations?lat=25.5&lng=81.9&radiusMeters=100"))).data,[]);
    assert.equal((await get("/public/locations?citySlug="+city.slug)).status,200);
    assert.equal((await get("/public/locations?citySlug=othercity")).status,200);
    const site2Row=await db.location.findFirstOrThrow({where:{zoneId,slug:"site-two"}});
    assert.equal((await patch("/admin/locations/"+site2Row.id,{state:"published"},staff)).status,200);
    const page1=await read<{data:Array<{id:string}>;meta:{nextCursor:string|null}}>(
      await get(publicCityLocations+"&limit=1"));
    assert.equal(page1.data.length,1);assert.ok(page1.meta.nextCursor);
    const page2=await read<{data:Array<{id:string}>;meta:{nextCursor:string|null}}>(
      await get(publicCityLocations+"&limit=1&cursor="+page1.meta.nextCursor));
    assert.equal(page2.data.length,1);assert.notEqual(page1.data[0]!.id,page2.data[0]!.id);
    assert.equal((await get("/public/formats")).status,200);
    const formats=(await read<{data:Array<{placement:string;description:string}>}>(
      await get("/public/formats"))).data;
    assert.deepEqual(formats.map(f=>f.placement),["bike_rear"]);
    assert.ok(formats.every(f=>f.placement!=="helmet"));
    assert.match(formats[0]!.description,/not bookable/i);
    assert.equal((await get("/public/formats?cursor=broken")).status,422);
    const formatPage=await read<{data:Array<{placement:string}>;meta:{nextCursor:string|null}}>(await get("/public/formats?limit=1"));
    assert.equal(formatPage.data[0]!.placement,"bike_rear");
    assert.equal(formatPage.meta.nextCursor,null);
    const vehicle=await db.vehicle.create({data:{driverUserId:driver.id,type:"CAR",
      model:"B9 Car",year:2025}});
    const screen=await db.screen.create({data:{vehicleId:vehicle.id,placement:"CAR_INTERIOR",
      state:"PAIRED",installationReference:"trusted-stage-test-reference"}});
    assert.equal((await send("PUT","/admin/screens/"+screen.id+"/location",staff,
      {locationId:site1.id})).status,409,"Unapproved driver cannot assign screen");
    await db.driverApplication.create({data:{driverUserId:driver.id,vehicleId:vehicle.id,
      vehicleCategory:"CAR",state:"APPROVED",completedStep:5,submittedAt:new Date(),
      city:city.name,experience:"ONE_TO_THREE",screenChoice:"Car interior screen",
      agreementTemplateVersion:"b9-test-only",confirmedReadiness:true}});
    assert.equal((await send("PUT","/admin/screens/"+screen.id+"/location",d1,
      {locationId:site1.id})).status,403);
    const assigned=await send("PUT","/admin/screens/"+screen.id+"/location",staff,{locationId:site1.id});
    assert.equal(assigned.status,200);
    const mapped=(await read<{data:{locationId:string;inventoryStatus:string}}>(assigned)).data;
    assert.equal(mapped.locationId,site1.id);
    assert.equal(mapped.inventoryStatus,"NOT_BOOKABLE");
    const inventory=await read<{data:Array<{id:string}>}>(await get("/inventory/screens?zoneId="+zoneId+"&q=Approved&placement=car_interior",ads));
    assert.deepEqual(inventory.data.map(x=>x.id),[screen.id]);
    assert.deepEqual((await read<{data:unknown[]}>(await get("/inventory/screens?q=no-match",ads))).data,[]);
    assert.equal((await get("/inventory/screens?zoneId=bad",ads)).status,422);
    assert.equal((await patch("/admin/locations/"+site1.id,{lat:25.452},staff)).status,409);
    const screens=await read<{data:Array<{screenId:string;bookable:boolean}>}>(
      await get("/admin/locations/"+site1.id+"/screens",staff));
    assert.equal(screens.data.length,1);assert.equal(screens.data[0]!.bookable,false);
    assert.equal((await get("/admin/locations/"+site1.id+"/screens",ads)).status,403);
    const bike=await db.vehicle.create({data:{driverUserId:outsider.id,type:"BIKE",model:"Synthetic Bike",year:2025,verification:"APPROVED"}});
    await db.driverApplication.create({data:{driverUserId:outsider.id,vehicleId:bike.id,vehicleCategory:"BIKE",state:"APPROVED",completedStep:5,submittedAt:new Date(),
     city:city.name,experience:"ONE_TO_THREE",screenChoice:"Bike bag screen",agreementTemplateVersion:"b9-test-only",confirmedReadiness:true}});
    const bikeScreen=await db.screen.create({data:{vehicleId:bike.id,placement:"BIKE_REAR",
      state:"PAIRED",locationId:site1.id,installationReference:"bike-ci-"+seed,
      credential:{create:{publicKeySpki:"synthetic",fingerprint:randomUUID().replaceAll("-","").repeat(2)}}}});
    const rate={areaId:zoneId,durationSeconds:15,pricePaise:300};
    assert.equal((await send("PUT","/admin/campaign-slots/rates",ads,rate)).status,403);
    assert.equal((await send("PUT","/admin/campaign-slots/rates",staff,rate,undefined,false)).status,403);
    assert.equal((await send("PUT","/admin/campaign-slots/rates",staff,rate)).status,200);
    assert.equal((await send("PUT","/admin/campaign-slots/rates",staff,{...rate,durationSeconds:30,pricePaise:400})).status,409);
    const catalogue=await read<{data:{states:Array<{id:string;screenCount:number;cities:Array<{id:string;screenCount:number;areas:Array<{id:string;screenCount:number;rates:Record<string,number>}>}>}>}}>(
      await get("/campaign-slots/catalogue",ads));
    const state=catalogue.data.states.find(state=>state.id==="UP");
    assert.ok(state&&state.screenCount>=1);
    const cityRow=state.cities.find(city=>city.id===cityId);
    assert.equal(cityRow?.screenCount,1,"Car equipment is not counted as Bike Bag inventory");
    assert.deepEqual(cityRow?.areas.find(x=>x.id===zoneId),{name:"Civil Lines",id:zoneId,screenCount:1,screenBasis:"paired",population:{min:20_000,max:40_000},dailyVisitBenchmark:visits,rates:{15:300}});
    const company=await db.business.create({data:{slug:"slot-advertiser-"+seed,displayName:"Synthetic business",ownerUserId:advertiser.id,
      memberships:{create:{role:"OWNER",userId:advertiser.id}}}});
    const scenario={businessId:company.id,areaId:zoneId,durationSeconds:15,mode:"daily",value:25000,
      startDate:"2027-01-04",endDate:"2027-01-10",weekdays:[1,2,3,4,5]};
    const estimate=await post("/campaign-slots/preview",scenario,ads);
    assert.equal(estimate.status,200);
    const result=await read<{data:{slotsPerDay:number;maxSlotsPerDay:number;estimatedTotalPaise:number;bookable:boolean;
      potentialReach:{min:number;max:number};funding:{availableBma:string;exactEstimateBma:string};checkout:{enabled:boolean}}}>(estimate);
    assert.deepEqual(result.data.potentialReach,{min:86,max:692});
    assert.equal(result.data.slotsPerDay,83);assert.equal(result.data.maxSlotsPerDay,2400);
    assert.equal(result.data.estimatedTotalPaise,124500);assert.equal(result.data.funding.exactEstimateBma,"1245");
    assert.equal(result.data.bookable,false);assert.equal(result.data.checkout.enabled,false);
    assert.equal((await post("/campaign-slots/preview",{...scenario,value:24999},ads)).status,422);
    assert.equal((await post("/campaign-slots/preview",{...scenario,durationSeconds:30},ads)).status,409);
    await db.deviceCredential.update({where:{screenId:bikeScreen.id},data:{revokedAt:new Date()}});
    assert.equal((await post("/campaign-slots/preview",scenario,ads)).status,409);
    // Production routing must reject old geography without rewriting historical records.
    assert.deepEqual(await read(await get("/public/pilot-city")),{data:{city:null}});
    await assert.rejects(assertDriverOnboardingCity(db,city.name),{code:"CITY_NOT_LAUNCHED"});
    await assert.rejects(assertPilotScreenScope(db,[screen.id]),{code:"CITY_NOT_LAUNCHED"});
    const pilotCity=await db.city.create({data:{slug:"synthetic-pilot-"+seed,name:"Synthetic pilot",
      countryCode:"IN",timeZone:"Asia/Kolkata"}});
    assert.equal((await patch("/admin/pilot-city",{cityId:pilotCity.id},d1)).status,403);
    assert.equal((await send("PATCH","/admin/pilot-city",staff,{cityId:pilotCity.id},undefined,false)).status,403);
    assert.equal((await patch("/admin/pilot-city",{cityId:pilotCity.id},staff)).status,409);
    assert.equal((await patch("/admin/cities/"+pilotCity.id,{state:"published"},staff)).status,200);
    const primary={id:pilotCity.id,name:pilotCity.name,slug:pilotCity.slug,timeZone:pilotCity.timeZone,countryCode:pilotCity.countryCode,centerLat:null,centerLng:null};
    const activate=await patch("/admin/pilot-city",{cityId:pilotCity.id},staff);
    assert.equal(activate.status,200);
    assert.deepEqual(await read(activate),{data:{city:primary}});
    assert.deepEqual(await read(await get("/public/pilot-city")),{data:{city:primary}});
    await assertDriverOnboardingCity(db,"  SYNTHETIC PILOT  ");
    await assertDriverOnboardingCity(db,pilotCity.slug);
    await assert.rejects(assertDriverOnboardingCity(db,city.name),{code:"CITY_NOT_LAUNCHED"});
    await db.city.update({where:{id:cityId},data:{driverOnboardingEnabled:true}});
    assert.equal((await assertDriverOnboardingCity(db,city.slug)).id,cityId);
    const driverCities=await getDriverOnboardingCities(db);
    assert.equal(driverCities[0]!.id,pilotCity.id,"The public pilot remains the first choice");
    assert.ok(driverCities.some(item=>item.id===cityId),"An independently enabled city accepts applications");
    const driverCitiesResponse=await get("/drivers/onboarding-cities",d1);
    assert.equal(driverCitiesResponse.status,200);
    assert.deepEqual((await read<{data:unknown[]}>(driverCitiesResponse)).data,driverCities);
    assert.equal((await get("/drivers/onboarding-cities",ads)).status,403);
    assert.deepEqual(await read(await get("/public/pilot-city")),{data:{city:primary}},
      "Opening applications in another city does not change the public pilot");

    assert.equal((await patch("/admin/cities/"+pilotCity.id,{state:"archived"},staff)).status,409);
    await assert.rejects(db.city.update({where:{id:cityId},data:{isPilot:true}}),{code:"P2002"});
    const switches=await Promise.all([patch("/admin/pilot-city",{cityId},staff),
      patch("/admin/pilot-city",{cityId:pilotCity.id},staff)]);
    assert.deepEqual(switches.map(response=>response.status),[200,200]);
    assert.equal(await db.city.count({where:{isPilot:true}}),1);
    assert.equal((await patch("/admin/pilot-city",{cityId:pilotCity.id},staff)).status,200);
    assert.ok(await db.auditEvent.count({where:{action:"geo.pilot_city_selected",resourceId:pilotCity.id,actorUserId:admin.id}}));
    const pilotZone=await db.zone.create({data:{cityId:pilotCity.id,slug:"synthetic-ci-zone",name:"Synthetic test zone",
      centerLat:26.85,centerLng:80.95,radiusMeters:1000,state:"PUBLISHED"}});
    const pilotSite=await db.location.create({data:{zoneId:pilotZone.id,slug:"synthetic-ci-site",name:"Synthetic CI site",
      latitude:26.85,longitude:80.95,state:"PUBLISHED"}});
    const pilotScreen=await db.screen.create({data:{vehicleId:vehicle.id,placement:"CAR_INTERIOR",
      state:"PAIRED",locationId:pilotSite.id,installationReference:"pilot-ci-"+seed}});
    await assertPilotScreenScope(db,[pilotScreen.id]);
    await assert.rejects(assertPilotScreenScope(db,[pilotScreen.id,screen.id]),{code:"CITY_NOT_LAUNCHED"});

    const productionGeo=express();
    productionGeo.use("/api/v1",createGeoRouter({...config,nodeEnv:"production"},{db,settings,sender:async()=>{}}));
    const productionServer=productionGeo.listen(0,"127.0.0.1");
    try {
      await once(productionServer,"listening");
      const productionRoot="http://127.0.0.1:"+(productionServer.address() as AddressInfo).port+"/api/v1";
      for(const [endpoint,id] of [["cities",pilotCity.id],["zones",pilotZone.id],["locations",pilotSite.id]]){
        const response=await fetch(productionRoot+"/public/"+endpoint);
        assert.equal(response.status,200,endpoint);
        assert.deepEqual((await read<{data:Array<{id:string}>}>(response)).data.map(row=>row.id),[id],endpoint);
      }
      const oldCity=await fetch(productionRoot+"/public/locations?citySlug="+city.slug);
      assert.equal(oldCity.status,200);
      assert.deepEqual((await read<{data:unknown[]}>(oldCity)).data,[]);
      assert.equal((await db.location.findUniqueOrThrow({where:{id:site1.id}})).zoneId,zoneId);
      assert.equal((await patch("/admin/pilot-city",{cityId},staff)).status,200);
      await assertPilotScreenScope(db,[screen.id]);
      await assert.rejects(assertPilotScreenScope(db,[pilotScreen.id]),{code:"CITY_NOT_LAUNCHED"});
      assert.equal((await patch("/admin/pilot-city",{cityId:pilotCity.id},staff)).status,200);
    }finally{
      await new Promise<void>((resolve,reject)=>productionServer.close(e=>e?reject(e):resolve()));
      await db.screen.delete({where:{id:pilotScreen.id}});
      await db.location.delete({where:{id:pilotSite.id}});
      await db.zone.delete({where:{id:pilotZone.id}});
      await db.city.delete({where:{id:pilotCity.id}});
    }
    const purge=(path:string,confirmation:string,expectedAreaIds:string[],who=staff,csrf=true)=>
      send("DELETE",path,who,{confirmation,expectedAreaIds},undefined,csrf);
    type ImpactResponse={data:{areas:{id:string;name:string}[];blockers:string[];verification:string}};
    const inUsePath="/admin/zones/"+zoneId;
    const impact=await read<ImpactResponse>(await get(inUsePath+"/deletion-impact",staff));
    assert.ok(impact.data.blockers.includes("Screen locations"));
    assert.ok(impact.data.blockers.includes("Campaign slot rates"));
    assert.equal((await get(inUsePath+"/deletion-impact",ads)).status,403);
    assert.equal((await purge(inUsePath,zoneData.slug,[zoneId])).status,409);
    assert.ok(await db.location.findUnique({where:{id:site1.id}}));

    const deleteCity=await db.city.create({data:{...city,slug:"disposable-city-"+seed,state:"PUBLISHED"}});
    const makeZone=(slug:string)=>db.zone.create({data:{...zoneData,cityId:deleteCity.id,slug,state:"PUBLISHED"}});
    const [area1,area2,area3]=await Promise.all([makeZone("delete-area-one"),makeZone("delete-area-two"),makeZone("delete-area-three")]);
    const cityPath="/admin/cities/"+deleteCity.id;
    const cityImpact=await read<ImpactResponse>(await get(cityPath+"/deletion-impact",staff));
    assert.deepEqual(cityImpact.data.areas.map(row=>row.id).sort(),[area1.id,area2.id,area3.id].sort());
    assert.deepEqual(cityImpact.data.blockers,[]);
    assert.equal(cityImpact.data.verification,"verified");
    assert.equal((await purge(cityPath,"wrong-slug",[area1.id,area2.id,area3.id])).status,422);
    assert.equal((await purge(cityPath,deleteCity.slug,[area1.id,area2.id])).status,409);
    assert.equal((await purge(cityPath,deleteCity.slug,[area1.id,area2.id,area3.id],ads)).status,403);
    assert.equal((await purge(cityPath,deleteCity.slug,[area1.id,area2.id,area3.id],staff,false)).status,403);
    assert.equal((await purge(cityPath,deleteCity.slug,[area1.id,area2.id,area3.id],await session(admin,false))).status,401);
    const pilot=await patch("/admin/pilot-city",{cityId:deleteCity.id},staff);
    assert.equal(pilot.status,200);
    assert.equal((await purge(cityPath,deleteCity.slug,[area1.id,area2.id,area3.id])).status,409);
    assert.equal((await patch("/admin/pilot-city",{cityId},staff)).status,200);

    const draft=await db.campaign.create({data:{ownerBusinessId:company.id,createdByUserId:advertiser.id,
      title:"Geo protection test",startDate:new Date("2027-01-04"),endDate:new Date("2027-01-10"),weekdays:[1],
      planning:{screenIds:[],slotDurationSeconds:15,slotSelection:{areaId:area3.id,mode:"daily",value:25000}}}});
    const area3Path="/admin/zones/"+area3.id;
    const draftImpact=await read<ImpactResponse>(await get(area3Path+"/deletion-impact",staff));
    assert.ok(draftImpact.data.blockers.includes("Campaign drafts, submissions or BMA orders"));
    assert.equal((await purge(area3Path,area3.slug,[area3.id])).status,409);
    assert.equal(await db.campaign.count({where:{id:draft.id}}),1);
    await db.campaign.delete({where:{id:draft.id}});
    const request=await db.studioQuoteRequest.create({data:{businessId:company.id,createdById:advertiser.id,
      estimate:{distribution:{cityId:deleteCity.id,citySlug:deleteCity.slug,areaIds:[area3.id],areas:[area3.name]}}}});
    const studioImpact=await read<ImpactResponse>(await get(area3Path+"/deletion-impact",staff));
    assert.ok(studioImpact.data.blockers.includes("Design Studio requests or orders"));
    assert.equal((await purge(area3Path,area3.slug,[area3.id])).status,409);
    assert.equal(await db.studioQuoteRequest.count({where:{id:request.id}}),1);
    await db.studioQuoteRequest.delete({where:{id:request.id}});

    const deleteArea=await purge("/admin/zones/"+area3.id,area3.slug,[area3.id]);
    const deleteAreaBody=await deleteArea.text();
    assert.equal(deleteArea.status,200,deleteAreaBody);
    assert.equal(await db.zone.findUnique({where:{id:area3.id}}),null);
    await db.campaignSlotCapacityKey.create({data:{areaId:area2.id}});
    assert.ok((await read<{data:Array<{id:string}>}>(await get("/public/cities"))).data.some(row=>row.id===deleteCity.id));
    const deletion=await purge(cityPath,deleteCity.slug,[area1.id,area2.id]);
    assert.equal(deletion.status,200,await deletion.text());
    assert.equal(await db.city.findUnique({where:{id:deleteCity.id}}),null);
    assert.equal(await db.zone.count({where:{id:{in:[area1.id,area2.id,area3.id]}}}),0);
    assert.equal(await db.campaignSlotCapacityKey.count({where:{areaId:area2.id}}),0);
    assert.equal(await db.auditEvent.count({where:{action:"geo.city_deleted",resourceId:deleteCity.id}}),1);
    assert.equal(await db.auditEvent.count({where:{action:"geo.zone_deleted",resourceId:area3.id}}),1);
    assert.ok(!(await read<{data:Array<{id:string}>}>(await get("/public/cities"))).data.some(row=>row.id===deleteCity.id));
    // Leave another pilot selected so the existing city can be archived.
    const replacementPilot=await db.city.create({data:{...city,slug:"replacement-pilot-"+seed,state:"PUBLISHED"}});
    assert.equal((await patch("/admin/pilot-city",{cityId:replacementPilot.id},staff)).status,200);
    await db.city.delete({where:{id:replacementPilot.id}});
    assert.equal((await patch("/admin/cities/"+cityId,{state:"archived"},staff)).status,200);
    assert.deepEqual((await read<{data:unknown[]}>(await get(publicCityLocations))).data,[],
      "Archiving the city hides all descendants without deleting linked screens");
    assert.equal((await patch("/admin/cities/"+cityId,{state:"published"},staff)).status,409);
    const indexes=await db.$queryRaw<Array<{indexname:string}>>(
      Prisma.sql`SELECT indexname FROM pg_indexes WHERE tablename='Location' AND indexname='Location_lonlat_gist_idx'`);
    assert.equal(indexes.length,1,"Native PostgreSQL GiST spatial index must exist");
    assert.ok(await db.auditEvent.count({where:{resourceType:"location",resourceId:site1.id}}));
    assert.ok((await db.screen.findUniqueOrThrow({where:{id:screen.id}})).locationId);
    assert.equal((await get("/public/locations?noSuchFilter=1")).status,422);
    assert.equal((await get("/admin/locations?lat=25.45&lng=81.83&radiusMeters=500",staff)).status,200);
    // Never store or return driver GPS trip logs at B9.
    assert.equal((await db.location.count({where:{zoneId}})),2);
    assert.equal((await get("/locations",d2)).status,200);
    assert.equal(outsider.role,"DRIVER");assert.equal(advertiser.role,"ADVERTISER");
  }finally{
    await new Promise<void>((resolve,reject)=>server.close(e=>e?reject(e):resolve()));
    await db.$disconnect();
  }
});
