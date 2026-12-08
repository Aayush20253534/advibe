"use client";

import {Info} from "lucide-react";
export type ViewRange={min:number;max:number};
export function formatViews(range:ViewRange|null|undefined):string{
 if(!range)return "—";
 const min=range.min.toLocaleString("en-IN"),max=range.max.toLocaleString("en-IN");
 return range.min===range.max?min:min+"–"+max;
}
export function ViewsInfo({planned=false}:{planned?:boolean}){
 return <details className="bma-views-info mt-1 text-xs text-ink-muted">
  <summary className="inline-flex cursor-pointer list-none items-center rounded focus-visible:outline-2 focus-visible:outline-offset-2"
   aria-label="How Views are calculated"><Info size={14} aria-hidden="true"/></summary>
  <p className="my-1 max-w-48">Range based on area data and {planned?"booked":"confirmed"} airtime. Not an audience measurement.</p>
 </details>;
}
