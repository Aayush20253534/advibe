import test from "node:test";
import assert from "node:assert/strict";
import {existsSync,readFileSync} from "node:fs";
import {canAccessStudio,privateStudioHeaders} from "../src/features/design-studio/access.mjs";
import {assetFor,studioProducts} from "../src/features/design-studio/catalogue.mjs";

const businessId="46804c5d-ef31-4536-80b5-65a3be2eab87";
const foreignId="46804c5d-ef31-4536-80b5-65a3be2eab89";
const cookie="__Host-advibe_session="+"A".repeat(43);
const env={ADVIBE_BACKEND_ORIGIN:"https://backend.example.invalid",NODE_ENV:"production"};
const safeSession={role:"advertiser",advertiserKycApproved:true,expiresAt:new Date(Date.now()+60_000).toISOString()};
function mock(session=safeSession,business={id:businessId},seen=[]){
 return async(url,opts)=>{
  assert.equal(opts.headers.Cookie,cookie);
  assert.equal(opts.redirect,"manual");
  assert.equal(opts.cache,"no-store");
  seen.push(url);
  return Response.json({data:url.endsWith("/auth/session")?session:url.endsWith("limit=1")?(business?[business]:[]):business});
 };
}
test("page and every exact business asset request independently check live KYC and active membership",async()=>{
 const seen=[];
 assert.equal(await canAccessStudio(cookie,null,mock(safeSession,{id:businessId},seen),env),true);
 assert.equal(await canAccessStudio(cookie,businessId,mock(safeSession,{id:businessId},seen),env),true);
 assert.deepEqual(seen.map(s=>new URL(s).pathname),["/api/v1/auth/session","/api/v1/businesses","/api/v1/auth/session","/api/v1/businesses/"+businessId]);
 assert.equal(await canAccessStudio(cookie,foreignId,mock(),env),false);
 assert.equal(await canAccessStudio(cookie,businessId,mock(safeSession,null),env),false);
 for(const session of [{...safeSession,role:"driver"},{...safeSession,role:"admin"},{...safeSession,advertiserKycApproved:false},{...safeSession,expiresAt:"2000-01-01T01:01:00.000Z"}])
  assert.equal(await canAccessStudio(cookie,businessId,mock(session),env),false);
 assert.equal(await canAccessStudio(cookie,businessId,async()=>Response.redirect("https://elsewhere.invalid"),env),false);
 assert.equal(await canAccessStudio(cookie,businessId,async()=>{throw Error("outage");},env),false);
 assert.equal(await canAccessStudio(null,businessId,()=>assert.fail(),env),false);
 assert.equal(await canAccessStudio(cookie,"../foreign",()=>assert.fail(),env),false);
});
test("preview catalogue exposes only fixed server-held WebPs and never public artwork",()=>{
 assert.equal(studioProducts.length,6);
 for(const p of studioProducts)for(const view of ["blank","example"]){
  const path=assetFor(p.id,view);
  assert.equal(existsSync(path),true);
  const body=readFileSync(path);
  assert.equal(body.toString("ascii",8,12),"WEBP");
  assert.equal(existsSync("public/"+path),false);
 }
 for(const args of [["../", "blank"],["cups", "template.svg"],["cups", "../blank"],["constructor","blank"]])assert.equal(assetFor(...args),null);
 assert.match(privateStudioHeaders["Cache-Control"],/private, no-store/);
 assert.equal(privateStudioHeaders["Cross-Origin-Resource-Policy"],"same-origin");
});
