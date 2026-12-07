"use client";

import {useCallback,useEffect,useRef,useState} from "react";
import {ApiError,api} from "@/services/api-client";
import {StatusBadge,type StatusTone} from "@/components/ui";

export type PilotMode="sandbox"|"live";
export type PilotOrder={id:string;title:string;amount:number|string;state:"processing"|"scheduled"|"running"|"delivered"|"cancelled"|"expired";createdAt:string;expiresAt:string;mode:PilotMode};

const states:Record<PilotOrder["state"],{label:string;tone:StatusTone}>={
 processing:{label:"Processing",tone:"info"},
 scheduled:{label:"Scheduled",tone:"info"},
 running:{label:"Running",tone:"info"},
 delivered:{label:"Delivered",tone:"success"},
 cancelled:{label:"Cancelled",tone:"neutral"},
 expired:{label:"Expired",tone:"warning"},
};
export const activeOrder=(order:PilotOrder)=>["processing","scheduled","running"].includes(order.state);
export const amountText=(amount:number|string)=>String(amount).replace(/\B(?=(\d{3})+(?!\d))/g,",");
const dateFormat=new Intl.DateTimeFormat("en-IN",{dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Kolkata"});
export const localDate=(iso:string)=>Number.isFinite(Date.parse(iso))?dateFormat.format(new Date(iso))+" IST":"—";

/** Only show records returned by the current authenticated request. Never persist pilot data in browser storage. */
export function usePhonePilotResource<T extends {enabled:boolean}>(path:string){
 const [data,setData]=useState<T|null>(null);
 const [error,setError]=useState("");
 const request=useRef<AbortController|null>(null);
 const refresh=useCallback(()=>{
  request.current?.abort();
  const controller=new AbortController();
  request.current=controller;
  return api<T>(path,{signal:controller.signal}).then(result=>{
   if(controller.signal.aborted)return;
   setData(result?.enabled?result:null);setError("");
  }).catch((err:unknown)=>{
   if(controller.signal.aborted)return;
   if(err instanceof ApiError&&(err.status===404||err.status===403||err.status===401)){
    setData(null);setError("");
   }else setError(err instanceof Error?err.message:"Could not load the phone pilot.");
  });
 },[path]);
 useEffect(()=>{
  void refresh();
  return ()=>request.current?.abort();
 },[refresh]);
 const enabled=data?.enabled===true;
 useEffect(()=>{
  if(!enabled)return;
  const refreshIfVisible=()=>{if(document.visibilityState==="visible"&&!request.current?.signal.aborted)void refresh();};
  const interval=window.setInterval(refreshIfVisible,12_000);
  document.addEventListener("visibilitychange",refreshIfVisible);
  return ()=>{window.clearInterval(interval);document.removeEventListener("visibilitychange",refreshIfVisible);};
 },[enabled,refresh]);
 return {data,error,refresh};
}

export function PilotOrders({orders,actions}:{orders:PilotOrder[];actions?:(order:PilotOrder)=>React.ReactNode}){
 return orders.length?<ul className="divide-y divide-line rounded-xl border border-line bg-surface" aria-label="Private phone pilot orders">
  {orders.map(order=>{
   const state=states[order.state];
   return <li key={order.id} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
    <div className="min-w-0">
     <p className="break-words text-sm font-semibold text-ink">{order.title}</p>
     <p className="mt-1 text-xs text-ink-muted">{localDate(order.createdAt)} · {order.mode==="sandbox"?"Test value: ":""}{amountText(order.amount)} BMA</p>
     {activeOrder(order)&&<p className="mt-1 text-xs text-ink-muted">Hold expires {localDate(order.expiresAt)}</p>}
    </div>
    <div className="flex flex-wrap items-center gap-2">
     {state&&<StatusBadge tone={state.tone}>{state.label}</StatusBadge>}{actions?.(order)}
    </div>
    {order.state==="scheduled"&&<p className="w-full text-xs text-ink-muted">Approved and waiting for the next eligible screen.</p>}
    {order.state==="running"&&<p className="w-full text-xs text-ink-muted">Playback authorization sent. Completion hasn’t been confirmed yet.</p>}
    {order.state==="delivered"&&<p className="w-full text-xs font-medium text-ink-muted">1 of 1 plays completed. This is device playback, not an audience impression.</p>}
   </li>;
  })}
 </ul>:<p className="rounded-xl border border-dashed border-line px-4 py-3 text-sm text-ink-muted">No phone pilot orders yet.</p>;
}
