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
import {encryptTotpSecret} from "../src/modules/auth/mfa.js";

const url=process.env.DATABASE_URL;
if(process.env.NODE_ENV!=="test"||process.env.DB_TEST_ALLOWED!=="true"||!url)
 throw Error("Phase 11 requires disposable local PostgreSQL");
const target=new URL(url);
if(!["localhost","127.0.0.1","::1"].includes(target.hostname)||!/(^|[_-])(test|ci)([_-]|$)/.test(target.pathname.slice(1)))
 throw Error("Phase 11 refuses a non-test database");

type Estimate={fingerprint:string;subtotalPaise:number};
type Summary={id:string;estimate:Estimate;status:string};
async function data<T>(response:Response):Promise<T>{
 return (await response.json() as {data:T}).data;
}
test("Studio Express routes enforce tenant and MFA gates, snapshot immutable requests, and audit a single decision",async ()=>{
 const db=new PrismaClient(),tag=randomUUID().slice(0,8),createdIds:string[]=[];
 const config=loadConfig({NODE_ENV:"test",LOG_LEVEL:"silent"});
 const settings=loadAuthSettings({AUTH_SECRET:"ci_only_dev_test_auth_secret_32_characters_long_value",
  MFA_ENCRYPTION_KEY:"3f4e8bb1976542ac8ef51b03d9607a2acb8970645a1ed3c0b7d14982f63a0e57"},config);
 const fixtureKeys=["STUDIO_MERCHANDISE_ESTIMATES_ENABLED","STUDIO_MERCHANDISE_REQUESTS_ENABLED","STUDIO_MERCHANDISE_CATALOGUE"] as const;
 const previous=fixtureKeys.map(key=>process.env[key]);
 const set=(enabled:boolean,rate:number)=>{
  process.env.STUDIO_MERCHANDISE_ESTIMATES_ENABLED=String(enabled);
  process.env.STUDIO_MERCHANDISE_REQUESTS_ENABLED=String(enabled);
  process.env.STUDIO_MERCHANDISE_CATALOGUE=JSON.stringify({version:"fixture",
   variants:[{id:"fixture-cup",productId:"cups",label:"Synthetic cup",minQuantity:50,maxQuantity:500,unitPaise:rate}]});
 };
 const now=new Date();
 const actor=async(role:"ADMIN"|"ADVERTISER",label:string)=>{
  const user=await db.user.create({data:{role,displayName:label,status:"ACTIVE",emailVerifiedAt:now,
   passwordHash:"hash-not-used-with-fixture-session",email:"p11-"+label+"-"+tag+"@example.invalid",
   ...(role==="ADVERTISER"?{advertiserKycStatus:"APPROVED" as const,advertiserKycApprovedAt:now}:{})}});
  createdIds.push(user.id);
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
 let businessId:string|undefined;
 try{
  await once(server,"listening");
  const root="http://127.0.0.1:"+(server.address() as AddressInfo).port+"/api/v1";
  const owner=await actor("ADVERTISER","owner"),viewer=await actor("ADVERTISER","viewer");
  const stranger=await actor("ADVERTISER","stranger"),admin=await actor("ADMIN","admin");
  const business=await db.business.create({data:{ownerUserId:owner.id,slug:"studio-"+tag,displayName:"Synthetic studio",
   memberships:{create:[{role:"OWNER",userId:owner.id},{role:"VIEWER",userId:viewer.id}]}}});
  businessId=business.id;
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
  assert.equal((await send(tenant+"/estimate",owner,{variantId:"fixture-cup",quantity:49})).status,422);
  const input={variantId:"fixture-cup",quantity:60};
  assert.equal((await send(tenant+"/estimate",owner,input,undefined,false)).status,403);
  const old=await data<Estimate>(await send(tenant+"/estimate",owner,input));
  set(true,1700);
  const requests=tenant+"/quote-requests";
  assert.equal((await send(requests,owner,{...input,fingerprint:old.fingerprint},randomUUID())).status,409);
  const fresh=await data<Estimate>(await send(tenant+"/estimate",owner,input));
  assert.equal(fresh.subtotalPaise,102000);
  const key=randomUUID(),request={...input,fingerprint:fresh.fingerprint,designName:"Synthetic concept"};
  assert.equal((await send(requests,viewer,request,key)).status,404);
  const submitted=await send(requests,owner,request,key);
  assert.equal(submitted.status,201);
  const row=await data<Summary>(submitted);
  assert.equal(row.estimate.subtotalPaise,102000);
  assert.equal(row.status,"REQUESTED");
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
  assert.equal(history[0].estimate.subtotalPaise,102000);
  assert.equal(Object.hasOwn(history[0],"reviewReason"),false);
 }finally{
  const stopped=once(server,"close");server.closeAllConnections();server.close();await stopped;
  for(const [index,key] of fixtureKeys.entries()){
   if(previous[index]===undefined)delete process.env[key];
   else process.env[key]=previous[index];
  }
  if(businessId){
   await db.studioQuoteRequest.deleteMany({where:{businessId}});
   await db.businessMembership.deleteMany({where:{businessId}});
   await db.business.delete({where:{id:businessId}});
  }
  await db.auditEvent.deleteMany({where:{actorUserId:{in:createdIds}}});
  await db.idempotencyRecord.deleteMany({where:{actorScope:{in:createdIds}}});
  await db.session.deleteMany({where:{userId:{in:createdIds}}});
  await db.adminMfaCredential.deleteMany({where:{userId:{in:createdIds}}});
  await db.user.deleteMany({where:{id:{in:createdIds}}});
  await db.$disconnect();
 }
});
