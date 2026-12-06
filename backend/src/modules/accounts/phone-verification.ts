import { HttpError } from "../../lib/http-error.js";
function config(){
 const service=process.env.TWILIO_VERIFY_SERVICE_SID??"",key=process.env.TWILIO_VERIFY_API_KEY??"",secret=process.env.TWILIO_VERIFY_API_SECRET??"";
 return /^VA[0-9a-f]{32}$/i.test(service)&&/^SK[0-9a-f]{32}$/i.test(key)&&secret.length>=16?{service,key,secret}:null;
}
export function phoneVerificationAvailable(){return config()!==null;}
async function call(path:"Verifications"|"VerificationCheck",body:Record<string,string>){
 const c=config();if(!c)throw new HttpError(503,"SMS_UNAVAILABLE","Verified phone changes are not configured");
 try{
  const res=await fetch("https://verify.twilio.com/v2/Services/"+c.service+"/"+path,{method:"POST",headers:{Authorization:"Basic "+Buffer.from(c.key+":"+c.secret).toString("base64"),"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams(body),redirect:"error",signal:AbortSignal.timeout(10000)});
  if(res.status===404||res.status===400)return null;
  if(!res.ok)throw Error("Provider unavailable");
  return await res.json() as {sid?:string;status?:string;to?:string;valid?:boolean};
 }catch{throw new HttpError(503,"SMS_UNAVAILABLE","SMS verification is temporarily unavailable");}
}
export async function startPhoneVerification(to:string){
 const r=await call("Verifications",{To:to,Channel:"sms"});
 if(r?.status!=="pending"||r.to!==to||!r.sid||!/^VE[0-9a-f]{32}$/i.test(r.sid))throw new HttpError(503,"SMS_UNAVAILABLE","SMS verification could not be started");
 return r.sid;
}
export async function checkPhoneVerification(sid:string,to:string,code:string){
 const r=await call("VerificationCheck",{VerificationSid:sid,Code:code});
 return r?.status==="approved"&&r.valid===true&&r.to===to&&r.sid===sid;
}
