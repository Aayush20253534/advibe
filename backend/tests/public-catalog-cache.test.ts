import assert from "node:assert/strict";
import test from "node:test";
import {createPublicCatalogCache,upstashPublicCatalogStore,type PublicCatalogStore} from "../src/lib/public-catalog-cache.js";

test("public catalog shares in-flight work and bounds in-memory fallback",async()=>{
  let clock=0,reads=0;
  const catalog=createPublicCatalogCache(undefined,()=>clock);
  const read=async()=>({data:[++reads]});
  const responses=await Promise.all(Array.from({length:32},()=>catalog.get("cities",read)));
  assert.ok(responses.every(value=>value.data[0]===1));
  assert.equal(reads,1);
  clock+=9_000;
  assert.deepEqual(await catalog.get("cities",read),{data:[1]});
  clock+=1_001;
  assert.deepEqual(await catalog.get("cities",read),{data:[2]});
  await catalog.invalidate();
  assert.deepEqual(await catalog.get("cities",read),{data:[3]});
});

test("shared cache is coherently invalidated and cannot be repopulated by an old load",async()=>{
  let generation="start";
  const entries=new Map<string,string>();
  const store:PublicCatalogStore={
    read:async key=>({generation,serialized:entries.get(generation+key)??null}),
    fill:async(key,gen,json)=>{entries.set(gen+key,json);},
    advance:async()=>{generation+="!";},
  };
  const a=createPublicCatalogCache(store), b=createPublicCatalogCache(store);
  await a.get("cities",async()=>({data:["original"]}));
  assert.deepEqual(await b.get("cities",async()=>{throw Error("expected shared hit");}),{data:["original"]});
  let start!:()=>void,finish!:()=>void;
  const entered=new Promise<void>(resolve=>{start=resolve;});
  const delayed=new Promise<void>(resolve=>{finish=resolve;});
  const pending=b.get("zones",async()=>{start();await delayed;return {data:["old"]};});
  await entered;
  await a.invalidate();
  finish();
  await pending;
  assert.deepEqual(await a.get("zones",async()=>({data:["new"]})),{data:["new"]});
  assert.deepEqual(await b.get("cities",async()=>({data:[]})),{data:[]});
});

test("slow or corrupt Upstash responses fall back without hiding Postgres errors",async()=>{
  let reads=0,offline=false,remoteValue="invalid",clock=0;
  const store:PublicCatalogStore={
    read:async()=>offline?new Promise(()=>{}):{generation:"v1",serialized:remoteValue},
    fill:async()=>{},
    advance:async()=>{throw Error("disconnected");},
  };
  const fetchFresh=async()=>({data:[++reads]});
  const cache=createPublicCatalogCache(store,()=>clock);
  assert.deepEqual(await cache.get("cities",fetchFresh),{data:[1]});
  offline=true;
  assert.deepEqual(await cache.get("cities",fetchFresh),{data:[1]});
  await cache.invalidate();
  offline=false;remoteValue=JSON.stringify({data:["stale"]});
  assert.deepEqual(await cache.get("cities",fetchFresh),{data:[2]});
  clock=15_100;
  remoteValue=JSON.stringify({data:["fresh"]});
  assert.deepEqual(await cache.get("cities",fetchFresh),{data:["fresh"]});
  offline=true;
  await assert.rejects(cache.get("pilot-city",async()=>{throw new Error("postgres down");}),/postgres down/);
});

test("Upstash only accepts its HTTPS origin and writes expiring data via authenticated REST", async () => {
  const calls: (string | number)[][] = [];
  const records=new Map<string,string>();
  const remote = async (url: string | URL | Request, options?: RequestInit) => {
    assert.equal(String(url), "https://fixture.upstash.io");
    assert.equal((options?.headers as Record<string,string>).Authorization, "Bearer fixture-token");
    assert.equal(options?.redirect, "error");
    assert.ok(options?.signal);
    const cmd=JSON.parse(String(options?.body)) as (string | number)[];
    calls.push(cmd);
    const [operation,key,value]=cmd as [string,string,string?];
    if(operation==="GET")return Response.json({result:records.get(key)??null});
    if(cmd.includes("NX")&&records.has(key))return Response.json({result:null});
    records.set(key,value!);
    return Response.json({result:"OK"});
  };
  assert.equal(upstashPublicCatalogStore(undefined,"fixture-token","pilot",undefined,remote),undefined);
  assert.equal(upstashPublicCatalogStore("https://fixture.upstash.io",undefined,"pilot",undefined,remote),undefined);
  assert.equal(upstashPublicCatalogStore("http://fixture.upstash.io","fixture-token","pilot",undefined,remote),undefined);
  assert.equal(upstashPublicCatalogStore("https://upstash.io.example.com","fixture-token","pilot",undefined,remote),undefined);
  assert.equal(upstashPublicCatalogStore("https://fixture.upstash.io/private","fixture-token","pilot",undefined,remote),undefined);
  const store=upstashPublicCatalogStore("https://fixture.upstash.io","fixture-token","pilot",undefined,remote)!;
  const before=await store.read("pilot-city");
  assert.ok(before);
  assert.equal(before.serialized,null);
  await store.fill("pilot-city",before.generation,'{"data":null}');
  assert.deepEqual((await store.read("pilot-city"))?.serialized,'{"data":null}');
  assert.deepEqual(calls.find(c=>c.includes("EX"))?.slice(-2),["EX",15]);
  await store.advance();
  assert.equal((await store.read("pilot-city"))?.serialized,null);
});
