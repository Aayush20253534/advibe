import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {allowedApiPath,backendOrigin} from "../src/services/api-route-policy.mjs";
const read=p=>fs.readFileSync(p,"utf8");
test("B22 bridge allows only validated browser API paths",()=>{
 assert.equal(allowedApiPath(["auth","session"],"GET"),true);
 const slotId="f964d7a5-37c1-4d21-8d6d-0e9efdfb7ef4";
 assert.equal(allowedApiPath(["campaign-slots","availability"],"GET"),true);
 assert.equal(allowedApiPath(["campaign-slots","availability"],"POST"),false);
 assert.equal(allowedApiPath(["campaign-slots","bma-hold",slotId],"GET"),true);
 assert.equal(allowedApiPath(["campaign-slots","bma-hold",slotId],"POST"),true);
 assert.equal(allowedApiPath(["campaign-slots","bma-hold",slotId,"cancel"],"POST"),true);
 assert.equal(allowedApiPath(["campaign-slots","bma-hold",slotId,"cancel"],"GET"),false);
 assert.equal(allowedApiPath(["campaign-slots","bma-hold","bad"],"POST"),false);
 assert.equal(allowedApiPath(["campaign-slots","bma-hold",slotId,"capture"],"POST"),false);
 assert.equal(allowedApiPath(["campaign-slots","bma-hold",slotId],"PATCH"),false);

 assert.equal(allowedApiPath(["auth","login"],"POST"),true);
 assert.equal(allowedApiPath(["enquiries"],"POST"),true);
 assert.equal(allowedApiPath(["enquiries"],"GET"),false);
 assert.equal(allowedApiPath(["enquiries","other"],"POST"),false);
 assert.equal(allowedApiPath(["admin","reports","export"],"GET"),true);
 assert.equal(allowedApiPath(["support","tickets","f964d7a5-37c1-4d21-8d6d-0e9efdfb7ef4","messages"],"POST"),true);
 assert.equal(allowedApiPath(["webhooks","cashfree","payouts"],"POST"),false);
 assert.equal(allowedApiPath(["devices","pair"],"POST"),false);
 assert.equal(allowedApiPath(["drivers","screens","123","trips","start"],"POST"),false);
 assert.equal(allowedApiPath(["drivers","vehicles","123","gps-consent"],"POST"),false);
 assert.equal(allowedApiPath(["auth","session"],"TRACE"),false);
 assert.equal(allowedApiPath(["auth","..","session"],"GET"),false);
 assert.equal(allowedApiPath(["auth","%2e%2e"],"GET"),false);
 assert.equal(allowedApiPath(["https:","//bad"],"GET"),false);
});
test("private phone pilot proxy admits exact player and booking actions without opening fleet device routes",()=>{
 const paths=[
  ["GET","phone-pilot/player"],["POST","phone-pilot/player/check-in"],["POST","phone-pilot/player/complete"],
  ["GET","phone-pilot/advertiser"],["POST","phone-pilot/advertiser/orders"],["POST","admin/phone-pilot/pairing"],["POST","admin/phone-pilot/disconnect"],
  ["POST","admin/phone-pilot/orders/f964d7a5-37c1-4d21-8d6d-0e9efdfb7ef4"],
 ];
 for(const [method,path] of paths)assert.equal(allowedApiPath(path.split("/"),method),true);
 for(const [method,path] of [["GET","phone-pilot/player/pair"],["POST","phone-pilot/player/rotate"],
  ["POST","admin/phone-pilot/orders/bad"],["POST","admin/devices/pairing-challenges"],["POST","devices/pair"]])
   assert.equal(allowedApiPath(path.split("/"),method),false);
});
test("B22 fails closed without a secure configured backend",()=>{
 assert.equal(backendOrigin(""),null);
 assert.equal(backendOrigin("https://example.com/api"),null);
 assert.equal(backendOrigin("https://user:secret@example.com"),null);
 assert.equal(backendOrigin("http://example.com"),null);
 assert.equal(backendOrigin("http://127.0.0.1:4000",true),null);
 assert.equal(backendOrigin("http://127.0.0.1:4000"),"http://127.0.0.1:4000");
 assert.equal(backendOrigin("https://api.example.com"),"https://api.example.com");
});
test("All portal layouts require authenticated API mode with no demo fallback",()=>{
 const bridge=read("src/app/api/backend/[...path]/route.ts");
 const layouts=["admin","advertiser","driver"].map(role=>
  read("src/app/(portals)/"+(role==="admin"?"0000BMA0/admin":role)+"/layout.tsx"));
 for(const layout of layouts){
  assert.doesNotMatch(layout,/NEXT_PUBLIC_DEMO_MODE|PortalGate|PortalShell/);
  // Each layout wraps its live pages in the authenticated portal (docs/redesign/ROUTING_PROPOSAL.md).
  assert.match(layout,/<ApiPortal role="driver">\{children\}<\/ApiPortal>|<AdvertiserPortal>\{children\}<\/AdvertiserPortal>|<AdminPortal>\{children\}<\/AdminPortal>/);
 }
 assert.match(bridge,/BACKEND_NOT_CONFIGURED/);
 assert.match(bridge,/BACKEND_UNAVAILABLE/);
 assert.match(bridge,/allowedApiPath/);
 assert.match(bridge,/getSetCookie/);
 assert.match(bridge,/redirect:"manual"/);
 assert.match(bridge,/no-store/);
 assert.doesNotMatch(bridge,/DEMO_USERS|useDemoStore|demoLogin/);
 const live=read("src/features/live/api-portal.tsx");
 assert.match(live,/liveSession/);
 assert.match(live,/csrfToken/);
 assert.match(read("src/features/advertiser-live/workflows.tsx"),/newIdempotencyKey/);
 assert.doesNotMatch(live,/useDemoStore|useDemoAuth|DEMO_USERS/);
});
test("B22 live routes include secure login, MFA and signup without browser-persisted secrets",()=>{
 for(const role of ["admin","driver","advertiser"]){
  assert.match(read("src/app/(portals)/"+(role==="admin"?"0000BMA0/admin":role)+"/layout.tsx"),/ApiPortal|AdvertiserPortal|AdminPortal/);
 }
 const auth=read("src/components/auth/api-auth-screen.tsx");
 assert.match(auth,/\/auth\/login/);
 assert.match(auth,/\/auth\/mfa\/verify/);
 assert.match(auth,/\/auth\/register/);
 assert.match(auth,/\/auth\/reset-password/);
 assert.doesNotMatch(auth,/sessionStorage|localStorage/);
 const client=read("src/services/api-client.ts");
 assert.match(client,/credentials:"same-origin"/);
 assert.match(client,/Cache|cache:"no-store"/);
 assert.doesNotMatch(client,/sessionStorage|localStorage/);
});

test("driver GPS portal relay only permits exact consent and trip actions",()=>{
 const id="11111111-1111-4111-8111-111111111111";
 const grant=["drivers","vehicles",id,"gps-consent"];
 const start=["drivers","screens",id,"trips","start"];
 const revoke=[...grant,"revoke"];
 const stop=["drivers","trips",id,"stop"];
 const enabled={driverGpsControls:true};
 for(const path of [grant,start]){
  assert.equal(allowedApiPath(path,"POST"),false,"New tracking must be disabled by default");
  assert.equal(allowedApiPath(path,"POST",enabled),true);
  for(const method of ["GET","PATCH","PUT","DELETE"])assert.equal(allowedApiPath(path,method,enabled),false);
 }
 for(const path of [revoke,stop]){
  assert.equal(allowedApiPath(path,"POST"),true,"Privacy actions must survive rollout-disable");
  assert.equal(allowedApiPath(path,"GET"),false);
 }
 assert.equal(allowedApiPath(["drivers","vehicles",id,"GPS-CONSENT"],"POST"),false);
 assert.equal(allowedApiPath(["drivers","screens","bad","trips","start"],"POST",enabled),false);
 assert.equal(allowedApiPath(["devices","trip-events"],"POST",enabled),false);
});
