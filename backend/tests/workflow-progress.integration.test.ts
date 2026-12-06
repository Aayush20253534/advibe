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
import {loadAuthSettings,type AuthSettings} from "../src/modules/auth/settings.js";

const uri=process.env.DATABASE_URL;
if(process.env.NODE_ENV!=="test"||process.env.DB_TEST_ALLOWED!=="true"||!uri)
 throw new Error("Workflow monitoring tests require isolated PostgreSQL");
const target=new URL(uri);
if(!["localhost","127.0.0.1","[::1]"].includes(target.hostname)||
 !/(^|[_-])(test|ci)([_-]|$)/.test(target.pathname.slice(1)))
 throw new Error("Workflow monitoring tests refuse shared PostgreSQL");

test("workflow progress uses session identity, bounds data, and is visible only to verified admins",async()=>{
 const db=new PrismaClient();
 const config=loadConfig({NODE_ENV:"test",LOG_LEVEL:"silent"});
 const settings:AuthSettings={...loadAuthSettings({AUTH_SECRET:"ci_only_dev_test_auth_secret_32_characters_long_value",
  MFA_ENCRYPTION_KEY:"3f4e8bb1976542ac8ef51b03d9607a2acb8970645a1ed3c0b7d14982f63a0e57"},config),adminMfaRequired:false};
 const app=createApp(config,createLogger(config),undefined,{db,settings,sender:async()=>{}});
 const server=app.listen(0,"127.0.0.1");
 const actorIds:string[]=[];
 try{
  await once(server,"listening");
  const base="http://127.0.0.1:"+(server.address() as AddressInfo).port+"/api/v1";
  async function actor(role:"ADVERTISER"|"ADMIN"|"DRIVER",approved=false,mfa:"none"|"stale"|"verified"="none"){
   const user=await db.user.create({data:{email:randomUUID()+"@example.invalid",displayName:"Synthetic workflow account",role,
    status:"ACTIVE",emailVerifiedAt:new Date(),passwordHash:"synthetic-session-only",
    ...(approved?{advertiserKycStatus:"APPROVED" as const,advertiserKycApprovedAt:new Date()}:{}),
   }});
   actorIds.push(user.id);
   const token=makeSessionToken(),tokenHash=hashToken(token);
   if(mfa!=="none")await db.adminMfaCredential.create({data:{userId:user.id,secretCipher:"synthetic fixture only",enabledAt:new Date(Date.now()-50_000)}});
   await db.session.create({data:{userId:user.id,tokenHash,expiresAt:new Date(Date.now()+60_000),
    ...(role==="ADMIN"?{adminPasswordVerifiedAt:new Date()}:{}),
    ...(mfa==="none"?{}:{mfaVerifiedAt:new Date(Date.now()-(mfa==="stale"?120_000:0))}),
   }});
   return {id:user.id,cookie:"advibe_dev_session="+token,csrf:mac(settings,"csrf",tokenHash)};
  }
  const pending=await actor("ADVERTISER"), active=await actor("ADVERTISER",true);
  const driver=await actor("DRIVER"), admin=await actor("ADMIN",false,"verified");
  const staleAdmin=await actor("ADMIN",false,"stale"), passwordAdmin=await actor("ADMIN");
  const post=(a:typeof pending,body:unknown,csrf=true)=>fetch(base+"/me/workflow-progress",{
   method:"POST",headers:{"Content-Type":"application/json",Cookie:a.cookie,Origin:"http://localhost:3000",...(csrf?{"X-CSRF-Token":a.csrf}:{})},
   body:JSON.stringify(body),
  });
  const get=(a:typeof pending,qs="")=>fetch(base+"/admin/workflow-progress"+qs,{headers:{Cookie:a.cookie}});
  const start={workflow:"onboarding",step:"profile"}, campaign={workflow:"campaign",step:"details"};
  assert.equal((await fetch(base+"/admin/workflow-progress")).status,401);
  assert.equal((await get(active)).status,403);
  assert.equal((await get(staleAdmin)).status,403);
  assert.equal((await get(passwordAdmin)).status,403);
  settings.adminPilotToolsUntil="yesterday";
  assert.equal((await get(passwordAdmin)).status,403);
  settings.adminPilotToolsUntil=new Date(Date.now()+48*3_600_000).toISOString();
  assert.equal((await get(passwordAdmin)).status,403);
  settings.adminPilotToolsUntil=new Date(Date.now()+600_000).toISOString();
  assert.equal((await get(passwordAdmin)).status,200);
  assert.equal((await get(active)).status,403);
  settings.adminMfaRequired=true;
  assert.equal((await get(passwordAdmin)).status,401);
  settings.adminMfaRequired=false;
  settings.adminPilotToolsUntil=new Date(Date.now()-10_000).toISOString();
  assert.equal((await get(passwordAdmin)).status,403);
  assert.equal((await post(driver,start)).status,403);
  assert.equal((await post(pending,start,false)).status,403);
  assert.equal((await post(pending,campaign)).status,403);
  assert.equal((await post(pending,{...start,userId:active.id})).status,422);
  assert.equal((await post(pending,{...start,issue:"customer@example.invalid"})).status,422);
  assert.equal((await post(pending,{...start,step:"locations"})).status,422);
  assert.equal((await post(pending,{...start,observedAt:"2000-01-01"})).status,422);
  assert.equal((await post(pending,{...start,issue:"save_failed"})).status,200);
  assert.equal((await post(pending,{...start,step:"documents"})).status,200);
  assert.equal((await post(active,campaign)).status,200);
  assert.equal((await get(admin,"?days=365")).status,422);
  assert.equal((await get(admin,"?limit=5000")).status,422);
  const response=await get(admin,"?workflow=onboarding&issues=true&userId="+pending.id);
  assert.equal(response.status,200);
  assert.equal(response.headers.get("cache-control"),"private, no-store");
  const {data}=await response.json() as {data:{rows:Array<Record<string,unknown>>}};
  assert.equal(data.rows.length,1);
  const [row]=data.rows;
  assert.deepEqual(Object.keys(row!).sort(),["accountName","issue","issueAt","issueStep","observedAt","step","userId","workflow"]);
  assert.equal(row?.userId,pending.id);
  assert.equal(row?.accountName,"Synthetic workflow account");
  assert.equal(row?.step,"documents");
  assert.equal(row?.issue,"save_failed");
  assert.equal(row?.issueStep,"profile");
  assert.ok(Date.parse(String(row?.observedAt))<=Date.now()&&Date.parse(String(row?.issueAt))<=Date.parse(String(row?.observedAt)));
  const staleDate=new Date(Date.now()-8*86_400_000);
  await db.advertiserWorkflowProgress.updateMany({where:{userId:pending.id},data:{issueAt:staleDate}});
  const recent=(await (await get(admin,"?userId="+pending.id)).json()) as {data:{rows:Array<{issue:string|null}>}};
  assert.equal(recent.data.rows[0]?.issue,null);
  const cutoff=(await (await get(admin,"?issues=true&userId="+pending.id)).json()) as {data:{rows:unknown[]}};
  assert.equal(cutoff.data.rows.length,0);
  await db.user.update({where:{id:pending.id},data:{status:"SUSPENDED"}});
  const suspended=(await (await get(admin,"?userId="+pending.id)).json()) as {data:{rows:unknown[]}};
  assert.equal(suspended.data.rows.length,0);
  const limited=await Promise.all(Array.from({length:41},()=>post(active,campaign)));
  assert.ok(limited.some(result=>result.status===429));
  assert.equal(await db.advertiserWorkflowProgress.count({where:{userId:{in:actorIds}}}),2);
 }finally{
  await new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve()));
  await db.session.deleteMany({where:{userId:{in:actorIds}}});
  await db.adminMfaCredential.deleteMany({where:{userId:{in:actorIds}}});
  await db.user.deleteMany({where:{id:{in:actorIds}}});
  await db.$disconnect();
 }
});
