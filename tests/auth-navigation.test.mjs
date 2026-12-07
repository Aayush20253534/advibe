import test from "node:test";
import assert from "node:assert/strict";
import {safeAuthNext} from "../src/lib/auth-navigation.mjs";
import {portalHome,ADMIN_ROOT} from "../src/lib/admin-paths.mjs";
test("redirect destinations must stay within the server-authenticated role",()=>{
 for(const role of ["admin","advertiser","driver"]){
  const root=portalHome(role);
  assert.equal(safeAuthNext(null,role),root);
  assert.equal(safeAuthNext(root+"/campaigns?tab=open",role),root+"/campaigns?tab=open");
  for(const invalid of ["https://evil.example","//evil.example",root+"/../admin",
   root+"/%2e%2e/admin",root+"/%5cevil",root+"\\a","/other","/unknown"])
   assert.equal(safeAuthNext(invalid,role),root);
  for(const other of ["admin","driver","advertiser"].filter(x=>x!==role))
   assert.equal(safeAuthNext("/"+other,role),root);
 }
 assert.equal(safeAuthNext("/admin","not-a-role"),"/login");
 assert.equal(safeAuthNext("/admin","admin"),ADMIN_ROOT);
 assert.equal(safeAuthNext("/0000BMA0/admin/users","admin"),ADMIN_ROOT+"/users");
 assert.equal(safeAuthNext("/0000BMA0/admin/users","advertiser"),"/advertiser");
});

test("the standalone Screen Portal is a driver-only exact redirect",()=>{
 assert.equal(safeAuthNext("/screen","driver"),"/screen");
 for(const other of ["advertiser","admin"])
  assert.equal(safeAuthNext("/screen",other),portalHome(other));
 for(const invalid of ["/screen?other=foo","/screen#go","/screen/public","/screening"])
  assert.equal(safeAuthNext(invalid,"driver"),"/driver");
});
