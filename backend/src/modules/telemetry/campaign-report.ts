import type {Prisma} from "@prisma/client";
import {HttpError} from "../../lib/http-error.js";

const DAY=86_400_000;
const MINUTE=60_000;
const ZONE="Asia/Kolkata";
const METHOD="b17-v1";
const HEARTBEAT_FRESHNESS_MS=5*MINUTE;

const isoDate=(d:Date)=>d.toISOString().slice(0,10);
function day(text:unknown){
 if(typeof text!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(text))return null;
 const d=new Date(text+"T00:00:00.000Z");
 return Number.isFinite(d.getTime())&&isoDate(d)===text?d:null;
}

export function campaignReportPeriod(query:Record<string,unknown>,now=new Date()){
 if(Object.keys(query).some(k=>k!=="from"&&k!=="to"))
  throw new HttpError(422,"INVALID_REPORT_PERIOD","Only from and to dates are supported");
 const localDay=new Date(now.getTime()+5.5*60*MINUTE);
 const today=day(isoDate(localDay))!;
 const to=query.to===undefined?today:day(query.to);
 const from=query.from===undefined&&to?new Date(to.getTime()-13*DAY):day(query.from);
 if(!to||!from||to>today||from>to||to.getTime()-from.getTime()>30*DAY)
  throw new HttpError(422,"INVALID_REPORT_PERIOD","Choose up to 31 dates ending today or earlier");
 return {from,to,timeZone:ZONE};
}

export function campaignReportDays(from:Date,to:Date,rows:Array<{serviceDate:Date;count:number}>){
 const days=new Map(rows.map(r=>[isoDate(r.serviceDate),r.count]));
 return Array.from({length:Math.round((to.getTime()-from.getTime())/DAY)+1},(_,i)=>{
  const date=isoDate(new Date(from.getTime()+i*DAY));
  return {date,qualifiedPlaybackCount:days.get(date)??0};
 });
}

export async function campaignReport(tx:Prisma.TransactionClient,
 campaign:{id:string;ownerBusinessId:string},period:ReturnType<typeof campaignReportPeriod>,now:Date){
 const [playback,windows]=await Promise.all([
  tx.exposureAggregate.groupBy({by:["serviceDate"],where:{campaignId:campaign.id,
   businessId:campaign.ownerBusinessId,methodVersion:METHOD,
   serviceDate:{gte:period.from,lte:period.to}},_sum:{qualifiedPlaybackCount:true}}),
  tx.deliveryWindow.findMany({where:{startsAt:{lte:now},endsAt:{gt:now},
   plan:{campaignId:campaign.id,businessId:campaign.ownerBusinessId,
    state:{in:["ACTIVE","SCHEDULED"]},hold:{state:"CONFIRMED"}}},
   select:{screenId:true},distinct:["screenId"]}),
 ]);
 const screens=windows.length?await tx.screen.findMany({
  where:{id:{in:windows.map(w=>w.screenId)},state:"PAIRED",credential:{is:{revokedAt:null}}},
  select:{credential:{select:{heartbeats:{
   where:{observedAt:{lte:now},receivedAt:{lte:now}},
   orderBy:[{receivedAt:"desc"},{id:"desc"}],take:1,select:{observedAt:true,receivedAt:true},
  }}}},
 }):[];
 const freshness=now.getTime()-HEARTBEAT_FRESHNESS_MS;
 const heartbeats=screens.flatMap(s=>s.credential?.heartbeats??[]);
 const recent=heartbeats.filter(h=>h.observedAt.getTime()>=freshness&&h.receivedAt.getTime()>=freshness).length;
 const latest=heartbeats.reduce((max,h)=>Math.max(max,h.observedAt.getTime()),0);
 const days=campaignReportDays(period.from,period.to,playback.map(r=>({
  serviceDate:r.serviceDate,count:r._sum.qualifiedPlaybackCount??0,
 })));
 return {campaignId:campaign.id,methodVersion:METHOD,classification:"qualified_device_report_only",
  period:{from:isoDate(period.from),to:isoDate(period.to),timeZone:period.timeZone},
  qualifiedPlaybackCount:days.reduce((total,d)=>total+d.qualifiedPlaybackCount,0),
  estimatedHumanViews:null,days,monitoring:{asOf:now.toISOString(),
   scheduledScreens:windows.length,recentCheckInScreens:recent,staleCheckInScreens:heartbeats.length-recent,
   noCheckInScreens:windows.length-heartbeats.length,
   lastCheckInAt:latest?new Date(Math.floor(latest/MINUTE)*MINUTE).toISOString():null,
   freshnessMinutes:HEARTBEAT_FRESHNESS_MS/MINUTE,
  }};
}

export function campaignReportCsv(days:ReturnType<typeof campaignReportDays>){
 return ["service_date_ist,qualified_device_playbacks",
  ...days.map(row=>row.date+","+row.qualifiedPlaybackCount)].join("\r\n")+"\r\n";
}
