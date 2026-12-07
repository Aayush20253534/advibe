// Shared by the server proxy and Node contract tests. No Next/React runtime required.
const firstSegments=new Set([
 "auth","me","businesses","public","enquiries","drivers","admin","locations","screens",
 "creatives","pricing","campaigns","reservations","payments","driver","reports","inventory",
 "campaign-slots","phone-pilot","tickets","notifications","support","maintenance","integrations",
]);
const forbiddenPaths=[
 /^admin\/devices(?:\/|$)/,
 /^devices(?:\/|$)/,
 /^webhooks(?:\/|$)/,
 /^auth\/mfa\/enroll(?:\/|$)/,
 /^drivers\/screens\/[^/]+\/trips\/start$/i,
 /^drivers\/trips\/[^/]+\/stop$/i,
 /^drivers\/vehicles\/[^/]+\/gps-consent(?:\/|$)/i,
];
export function allowedApiPath(parts,method,options={}){
 if(!Array.isArray(parts)||parts.length<1||parts.length>12||
  !["GET","POST","PATCH","PUT","DELETE"].includes(method))return false;
 if(parts.some(p=>typeof p!=="string"||p.length>180||
   !/^[A-Za-z0-9_-]+$/.test(p)))return false;
 if(!firstSegments.has(parts[0]))return false;
 if(parts[0]==="enquiries")return parts.length===1&&method==="POST";
 const joined=parts.join("/");
 const id="[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
 if(parts[0]==="phone-pilot")return (
  (method==="GET"&&["phone-pilot/player","phone-pilot/advertiser"].includes(joined))||
  (method==="POST"&&["phone-pilot/player/pair","phone-pilot/player/lock","phone-pilot/player/check-in","phone-pilot/player/complete","phone-pilot/player/stop","phone-pilot/advertiser/orders"].includes(joined)));
 if(joined==="admin/phone-pilot"||joined.startsWith("admin/phone-pilot/"))return (
  (method==="GET"&&joined==="admin/phone-pilot")||
  (method==="POST"&&(["admin/phone-pilot/configure","admin/phone-pilot/pairing","admin/phone-pilot/test","admin/phone-pilot/unlock","admin/phone-pilot/disconnect"].includes(joined)||
   new RegExp("^admin/phone-pilot/orders/"+id+"$","i").test(joined))));
 if(parts[0]==="campaign-slots")return (method==="GET"&&["campaign-slots/catalogue","campaign-slots/availability"].includes(joined))||(method==="POST"&&joined==="campaign-slots/preview")||
  (["GET","POST"].includes(method)&&new RegExp("^campaign-slots/bma-hold/"+id+"$","i").test(joined))||
  (method==="POST"&&new RegExp("^campaign-slots/bma-hold/"+id+"/cancel$","i").test(joined));
 // Strict POST paths only; withdrawing consent or ending a trip remains
 // possible when new consent and tracking have been switched off.
 if(method==="POST"&&new RegExp("^drivers/(trips/"+id+"/stop|vehicles/"+id+"/gps-consent/revoke)$","i").test(joined))return true;
 if(options.driverGpsControls===true&&method==="POST"&&
  new RegExp("^drivers/(screens/"+id+"/trips/start|vehicles/"+id+"/gps-consent)$","i").test(joined))return true;
 // Admin may inspect sanitized player health, never call device pairing or provisioning through this relay.
 if(method==="GET"&&/^admin\/devices\/[0-9a-f-]{36}\/player-status$/.test(joined))return true;
 return !forbiddenPaths.some(pattern=>pattern.test(joined));
}
export function backendOrigin(raw,production=false){
 if(typeof raw!=="string"||!raw.trim())return null;
 try {
  const u=new URL(raw);
  if(u.username||u.password||u.search||u.hash||u.pathname!=="/"||
   u.origin!==raw||!(u.protocol==="https:"||
    (!production&&u.protocol==="http:"&&["localhost","127.0.0.1"].includes(u.hostname))))
   return null;
  return u.origin;
 }catch{return null;}
}
