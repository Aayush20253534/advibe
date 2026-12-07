import assert from "node:assert/strict";
import test from "node:test";
import {api,clearApiReadCache} from "../src/services/api-client";
import {bindWorkspaceQueryInvalidation,createWorkspaceQueryClient,workspaceReads} from "../src/features/advertiser-live/workspace-query";

test("advertiser reads dedupe and reuse fresh data only inside their workspace client",async()=>{
 const current=createWorkspaceQueryClient();
 const newScope=createWorkspaceQueryClient();
 const key=[...workspaceReads,"business-a","dashboard"];
 let calls=0;
 const queryFn=async()=>++calls;
 try{
  assert.deepEqual(await Promise.all([current.fetchQuery({queryKey:key,queryFn}),current.fetchQuery({queryKey:key,queryFn})]),[1,1]);
  assert.equal(await current.fetchQuery({queryKey:key,queryFn}),1);
  assert.equal(await newScope.fetchQuery({queryKey:key,queryFn}),2);
  assert.equal(await current.fetchQuery({queryKey:[...workspaceReads,"business-b","dashboard"],queryFn}),3);
 }finally{current.clear();newScope.clear();}
});

test("successful campaign writes invalidate summaries and lists; errors and preview requests do not",async()=>{
 const client=createWorkspaceQueryClient();
 const unsubscribe=bindWorkspaceQueryInvalidation(client);
 const org=[...workspaceReads,"business-a"];
 const dashboard=[...org,"dashboard"];
 const nextPage=[...org,"campaign-list","filter","cursor"];
 const original=globalThis.fetch;
 try{
  client.setQueryData(dashboard,{campaigns:1});
  client.setQueryData(nextPage,[]);
  globalThis.fetch=async()=>Response.json({data:{}});
  await api("/campaign-slots/preview",{method:"POST"});
  assert.equal(client.getQueryState(dashboard)?.isInvalidated,false);
  globalThis.fetch=async()=>Response.json({error:{code:"CLOSED",message:"Closed"}},{status:409});
  await assert.rejects(api("/campaigns/campaign-a",{method:"PATCH"}));
  assert.equal(client.getQueryState(dashboard)?.isInvalidated,false);
  globalThis.fetch=async()=>Response.json({data:{}});
  await api("/campaign-slots/bma-hold/campaign-a",{method:"POST"});
  assert.equal(client.getQueryState(dashboard)?.isInvalidated,true);
  assert.equal(client.getQueryState(nextPage)?.isInvalidated,true);
  clearApiReadCache();
  assert.equal(client.getQueryData(dashboard),undefined);
  assert.equal(client.getQueryData(nextPage),undefined);
 }finally{unsubscribe();client.clear();globalThis.fetch=original;}
});
