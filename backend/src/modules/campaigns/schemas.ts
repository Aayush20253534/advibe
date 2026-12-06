import { z } from "zod";
import {slotSelection} from "../campaign-slots/estimate.js";
import { selectedDays } from "../pricing/money.js";
import { atUtc } from "../pricing/schemas.js";
export const uuid=z.uuid();
const iso=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(s=>{
 const d=atUtc(s);return !Number.isNaN(d.getTime())&&d.toISOString().slice(0,10)===s;
},"Invalid calendar date");
const hhmm=z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
const window=z.strictObject({start:hhmm,end:z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$|^24:00$/)});
const qrMaxLength=500;
// Keep the client/server normalization in sync. A QR destination is stored as
// plain data; accepting it does not fetch it or mark it approved for playback.
export function normalizeCampaignQrDestination(raw:string):string|null{
 const value=raw.trim();
 if(!value)return "";
 if(value.length>qrMaxLength||/\s/u.test(value)||value.includes("\\")||
   Array.from(value).some(c=>c.charCodeAt(0)<32||c.charCodeAt(0)===127))return null;
 const bare=!value.toLowerCase().startsWith("https://");
 if(bare?!/^[^/:?#]+\.[^/:?#]+(?:[/?#]|$)/u.test(value):!/^https:\/\/[^/?#]/iu.test(value))return null;
 let url:URL;
 try{url=new URL(bare?"https://"+value:value);}catch{return null;}
 const labels=url.hostname.split(".");
 const tld=labels.at(-1)??"";
 if(url.protocol!=="https:"||url.username||url.password||url.port||labels.length<2||
   labels.some(label=>!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label))||
   !/^(?:[a-z]{2,63}|xn--[a-z0-9-]{2,59})$/i.test(tld)||
   ["local","localhost","internal","test","invalid","example","onion","home","lan","corp"].includes(tld)||
   url.href.length>qrMaxLength)return null;
 return url.href;
}
const qrDestination=z.string().transform((value,ctx)=>{
 const normalized=normalizeCampaignQrDestination(value);
 if(normalized===null){
  ctx.addIssue({code:"custom",message:"Enter a public HTTPS website or social profile URL"});
  return z.NEVER;
 }
 return normalized||undefined;
}).optional();
export const planningInput=z.strictObject({
 slotDurationSeconds:z.union([z.literal(10),z.literal(15),z.literal(30)]).optional(),
 slotSelection:slotSelection.optional(),
 pendingMediaAssetId:uuid.optional(),
 qrDestinationUrl:qrDestination,
 objective:z.enum(["awareness","local_visits","promotion","product_launch","lead_generation","website_traffic",
  "app_installs","event_attendance","brand_recall","launch_location","recruitment","community_outreach",
  "fundraising","customer_retention","public_information","other"]),
 industry:z.string().trim().max(100),
 audience:z.enum(["general","commuters","local_shoppers","business_audience","students","young_professionals",
  "office_workers","families","senior_adults","tourists","residents","small_business_owners","commuters_drivers",
  "food_diners","health_fitness","event_goers","job_seekers","premium_shoppers","digital_consumers","other"]),
 screenIds:z.array(uuid).max(100).refine(a=>new Set(a).size===a.length),
 budgetPaise:z.int().min(1).max(100000000000).nullable(),
}).transform(data=>{
 const {qrDestinationUrl,...plan}=data;
 return {...plan,...(qrDestinationUrl?{qrDestinationUrl}:{})};
});
const fields={planning:planningInput.optional(),title:z.string().trim().min(1).max(180),creativeId:uuid.nullable().optional(),
 startDate:iso,endDate:iso,
 weekdays:z.array(z.int().min(0).max(6)).min(1).max(7)
  .refine(x=>new Set(x).size===x.length,"Weekdays must not repeat"),
 timeWindow:window.optional(),
};
export const createCampaignInput=z.strictObject({businessId:uuid,...fields})
 .refine(v=>v.startDate<=v.endDate,{message:"End must follow start"});
export const updateCampaignInput=z.strictObject({
 expectedRevision:z.int().min(1),planning:planningInput.optional(),title:fields.title.optional(),
 creativeId:fields.creativeId,startDate:iso.optional(),endDate:iso.optional(),
 weekdays:fields.weekdays.optional(),timeWindow:window.optional(),
}).refine(v=>Object.keys(v).length>1,"At least one campaign field must change");
export const decisionInput=z.strictObject({decision:z.enum(["approved","rejected","changes_requested"]),
 reason:z.string().trim().min(10).max(1000),expectedRevision:z.int().min(1)});
export function minutes(raw:string):number{
 const [h,m]=raw.split(":").map(Number);return h!*60+m!;
}
export function windowMinutes(input?:{start:string;end:string}):{startMinute:number;endMinute:number}{
 const startMinute=minutes(input?.start??"00:00"),endMinute=minutes(input?.end??"24:00");
 if(endMinute<=startMinute)throw new Error("Invalid time window");
 return {startMinute,endMinute};
}
export function formatMinute(v:number):string {
 return String(Math.floor(v/60)).padStart(2,"0")+":"+String(v%60).padStart(2,"0");
}
export function validateSchedule(start:string,end:string,weekdays:number[],submission=false){
 if(start>end)throw new Error("End before start");
 const span=Math.round((atUtc(end).getTime()-atUtc(start).getTime())/86400000)+1;
 if(span<1||span>60)throw new Error("Campaign duration must be 1–60 days");
 if(submission){
  const today=new Date().toISOString().slice(0,10);
  const delta=Math.round((atUtc(start).getTime()-atUtc(today).getTime())/86400000);
  if(delta<0||delta>180)throw new Error("Campaign start must be within 180 days");
 }
 selectedDays(start,end,weekdays);
}
