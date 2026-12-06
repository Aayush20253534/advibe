import assert from "node:assert/strict";
import test from "node:test";
import {api,apiPage,clearApiReadCache,liveSession} from "../src/services/api-client";
const response=(data:unknown)=>new Response(JSON.stringify({data,meta:{nextCursor:null}}));
function asBrowser(fetcher:typeof fetch){
 const w=Object.getOwnPropertyDescriptor(globalThis,"window");
 const original=globalThis.fetch;
 Object.defineProperty(globalThis,"window",{configurable:true,value:{}});
 globalThis.fetch=fetcher;
 clearApiReadCache();
 return ()=>{
  clearApiReadCache();globalThis.fetch=original;
  if(w)Object.defineProperty(globalThis,"window",w);
  else Reflect.deleteProperty(globalThis,"window");
 };
}
test("public catalog reads are shared, independently abortable, isolated and invalidated",async()=>{
 let release:(value:Response)=>void=()=>{};
 let reads=0;
 const restore=asBrowser(async(_url,init)=>{
  if(init?.method==="PUT")return response({});
  reads++;
  if(reads===1)return new Promise<Response>(resolve=>{release=resolve;});
  return response([{value:reads}]);
 });
 try{
  const ctrl=new AbortController();
  const a=apiPage<{value:number}>("/public/locations?limit=20",ctrl.signal);
  const b=apiPage<{value:number}>("/public/locations?limit=20");
  ctrl.abort();
  await assert.rejects(a,{name:"AbortError"});
  release(response([{value:1}]));
  (await b).data[0]!.value=999;
  assert.equal((await apiPage<{value:number}>("/public/locations?limit=20")).data[0]?.value,1);
  assert.equal(reads,1);
  await api("/admin/pilot-city",{method:"PUT",body:{}});
  assert.equal((await apiPage<{value:number}>("/public/locations?limit=20")).data[0]?.value,2);
 }finally{restore();}
});
test("auth and wallets remain fresh, and catalogue dedupe ends on logout",async()=>{
 let sessions=0,catalogue=0,balances=0;
 const expiry=new Date(Date.now()+60000).toISOString();
 const restore=asBrowser(async(url)=>{
  const path=String(url);
  if(path.endsWith("/auth/session")){sessions++;return response({userId:"fixture",role:"advertiser",csrfToken:"fixture-csrf",expiresAt:expiry});}
  if(path.endsWith("/campaign-slots/catalogue"))return response({read:++catalogue});
  if(path.endsWith("/me/bma-wallet"))return response({read:++balances});
  return response({});
 });
 try{
  await liveSession();await liveSession();
  assert.equal(sessions,2);
  await Promise.all([api("/campaign-slots/catalogue"),api("/campaign-slots/catalogue")]);
  assert.equal(catalogue,1);
  await api("/campaign-slots/catalogue");
  assert.equal(catalogue,2);
  await Promise.all([api("/me/bma-wallet"),api("/me/bma-wallet")]);
  assert.equal(balances,2);
  await api("/auth/logout",{method:"POST"});
  await Promise.all([api("/campaign-slots/catalogue"),api("/campaign-slots/catalogue")]);
  assert.equal(catalogue,4);
 }finally{restore();}
});
