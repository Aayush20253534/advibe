"use client";

import Link from "next/link";
import { useState } from "react";
import { Alert, EmptyState, SkeletonList } from "@/components/ui";
import { useDriverResource } from "./common";
import { PhonePlayerEntry } from "./phone-player";
import { DriverGpsControls, type DriverGpsSnapshot } from "./gps-controls";

type Screen={id:string;vehicle:string;placement:string;state:string;lastCheckIn:string|null};
type Trip={id:string;vehicle:string;placement:string;state:"active"|"ended"|"expired";startedAt:string;endedAt:string|null;verifiedPlays:number};
type Assignment={id:string;vehicle:string;placement:string;state:string;startsAt:string;endsAt:string;timeZone:string};
type PhoneAssignment={id:string;screenName:string;area:string|null;assignedAt:string;lastPlayedAt:string|null;
  status:"in_progress"|"played"|"unconfirmed";confirmedPlays:number;deliveredSeconds:number|null};
type Operations={asOf:string;screens:Screen[];trips:Trip[];assignments:Assignment[];phoneAssignments?:PhoneAssignment[];gps?:DriverGpsSnapshot};
type View="assignments"|"screens"|"trips";

const placement=(name:string)=>({bike_rear:"Bike rear",car_interior:"Car interior",auto_rear:"Auto rear"}[name]??"Screen placement");
const states:Record<string,string>={
  active:"Active", ended:"Ended", expired:"No longer active", unpaired:"Not paired", paired:"Paired",
  revoked:"Access revoked", scheduled:"Scheduled", paused:"Paused", completed:"Completed",
};
function dateTime(value:string,timeZone="Asia/Kolkata"){
  const d=new Date(value);
  try {
    return new Intl.DateTimeFormat("en-IN",{
      dateStyle:"medium",timeStyle:"short",timeZone,
    }).format(d);
  } catch { return "Time unavailable"; }
}

const copy={
  assignments:{header:"Assigned ads",help:"See actual ad dispatches to your paired player and separate scheduled windows. Scheduled windows do not count as plays.",empty:"No upcoming windows",description:"Confirmed assignments for your screens will appear here."},
  screens:{header:"Screen activity",help:"Pairing status and the last signed check-in. A check-in alone does not mean the screen is online now or that it played an ad.",empty:"No screens linked",description:"Once a screen has been provisioned for your vehicle, it will appear here."},
  trips:{header:"Recent trips",help:"This shows up to 30 trip records for your vehicles. No GPS coordinates are shown and viewing this page does not turn on tracking.",empty:"No trips recorded",description:"There are no trip sessions to show. No tracking is started from this page."},
} as const;

function Summary({title,vehicle,format,body,status}:{title:string;vehicle:string;format:string;body:string;status:string}){
  return <li className="flex flex-wrap items-start justify-between gap-3 py-4">
    <div className="min-w-0">
      <h3 className="font-semibold text-ink">{title}</h3>
      <p className="text-sm text-ink-muted">{vehicle} · {placement(format)}</p>
      <p className="mt-1 text-sm text-ink-muted">{body}</p>
    </div>
    <span className="rounded-full border border-line px-3 py-1 text-sm text-ink">{states[status]??"Not reported"}</span>
  </li>;
}

const phoneStatus={
  in_progress:"In progress",
  played:"Playback confirmed",
  unconfirmed:"No confirmed plays",
} as const;

function PhoneAssignments({items,reload}:{items:PhoneAssignment[];reload:()=>void}){
  return <section aria-labelledby="paired-player-assignments" className="space-y-3 rounded-2xl border border-line p-4 sm:p-5">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 id="paired-player-assignments" className="font-semibold text-ink">Paired screen ads</h2>
        <p className="text-sm text-ink-muted">Recent ad dispatches and confirmed playback, up to the last 30 days.</p>
      </div>
      <button type="button" className="text-sm text-ink underline" onClick={reload}>Refresh</button>
    </div>
    {items.length===0?<EmptyState title="No ads dispatched yet"
      description="When a campaign is sent to your paired screen, its playback progress will appear here."/>:
      <ul className="divide-y divide-line">
        {items.map(a=><li key={a.id} className="space-y-2 py-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 className="break-words font-semibold text-ink">{a.screenName}</h3>
              <p className="text-sm text-ink-muted">{a.area??"Area unavailable"} · Last assigned {dateTime(a.assignedAt)} IST</p>
            </div>
            <span className="rounded-full border border-line px-3 py-1 text-sm text-ink">{phoneStatus[a.status]}</span>
          </div>
          <p className="text-sm text-ink">
            {a.confirmedPlays.toLocaleString("en-IN")} confirmed {a.confirmedPlays===1?"play":"plays"}
            {a.deliveredSeconds===null?" · Full airtime not recorded":` · ${a.deliveredSeconds.toLocaleString("en-IN",{maximumFractionDigits:2})}s played`}
          </p>
          {a.lastPlayedAt&&<p className="text-xs text-ink-muted">Last confirmed play {dateTime(a.lastPlayedAt)} IST</p>}
        </li>)}
      </ul>}
  </section>;
}

export function DriverOperations({view,allowGpsStart=false}:{view:View;allowGpsStart?:boolean}){
  const [notice,setNotice]=useState("");
  const result=useDriverResource<Operations>("/drivers/me/operations","one");
  const labels=copy[view];
  if(result.loading)return <SkeletonList rows={3} label="Loading driver activity"/>;
  if(result.error)return <Alert tone="danger">
    <p>{result.error}</p>
    <button className="mt-2 underline" type="button" onClick={result.reload}>Try again</button>
  </Alert>;
  const data=result.data;
  return <section className="max-w-3xl space-y-4" aria-label={labels.header}>
    <nav aria-label="Driver operations" className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
      <Link className="underline" href="/driver/assigned-ads" aria-current={view==="assignments"?"page":undefined}>Assigned ads</Link>
      <Link className="underline" href="/driver/delivery" aria-current={view==="screens"?"page":undefined}>Screens</Link>
      <Link className="underline" href="/driver/trips" aria-current={view==="trips"?"page":undefined}>Trips</Link>
    </nav>
    <p className="text-sm text-ink-muted">{labels.help}</p>
    {view==="assignments"&&<PhoneAssignments items={data?.phoneAssignments??[]} reload={result.reload}/>}
    {view==="assignments"&&<h2 className="font-semibold text-ink">Scheduled windows</h2>}
    {view==="screens"&&<PhonePlayerEntry/>}
    {notice&&<Alert tone="success">{notice}</Alert>}
    {view==="trips"&&<DriverGpsControls gps={data?.gps??null} asOf={data?.asOf??""} allowStart={allowGpsStart}
      onChanged={message=>{setNotice(message);result.reload();}}/>}
    {!data?.[view]?.length
      ? <EmptyState title={labels.empty} description={labels.description}/>
      : <ul className="divide-y divide-line">
        {view==="assignments"&&data.assignments.map(a=><Summary key={a.id} title={dateTime(a.startsAt,a.timeZone)} vehicle={a.vehicle}
          format={a.placement} body={`Ends ${dateTime(a.endsAt,a.timeZone)} (${a.timeZone})`} status={a.state}/>)}
        {view==="screens"&&data.screens.map(s=><Summary key={s.id} title={placement(s.placement)+" screen"} vehicle={s.vehicle}
          format={s.placement} body={s.lastCheckIn?`Last check-in ${dateTime(s.lastCheckIn)} IST`:"No recent check-in on record"} status={s.state}/>)}
        {view==="trips"&&data.trips.map(t=><Summary key={t.id} title={dateTime(t.startedAt)+" IST"} vehicle={t.vehicle}
          format={t.placement} body={`${t.verifiedPlays} verified ${t.verifiedPlays===1?"play":"plays"}${t.endedAt?` · Ended ${dateTime(t.endedAt)} IST`:""}`} status={t.state}/>)}
      </ul>}
  </section>;
}
