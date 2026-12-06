"use client";

import {useId} from "react";
import {usePilotCity} from "@/services/pilot-city";

/** The background is an illustration. This approximation is only for the city marker. */
export function PilotMap(){
 const titleId=useId(),{city,busy,error}=usePilotCity();
 const lat=city?.centerLat,lng=city?.centerLng;
 const pin=city?.countryCode==="IN"&&typeof lat==="number"&&typeof lng==="number"&&
  Number.isFinite(lat)&&Number.isFinite(lng)&&lat>=8&&lat<=37&&lng>=68&&lng<=98
  ?{x:lng*14.25-824.08335,y:631.60781-lat*14.3}:null;
 const title=city?"Starting in "+city.name:busy?"Reading the active pilot city…":error?"Pilot city temporarily unavailable":"No pilot city published yet";
 return <figure className="relative m-0 overflow-hidden rounded-lg bg-[#071f3d]">
  <svg viewBox="0 0 720 590" className="block w-full" role="img" aria-labelledby={titleId}>
   <title id={titleId}>{title}. Illustrative map, not screen coverage.</title>
   <image href="/images/coverage/india-map.svg" width="720" height="590"/>
   {pin&&<g data-pilot-marker={city?.slug}>
    <circle cx={pin.x} cy={pin.y} r="25" fill="#ff6a00" opacity=".24"/>
    <circle cx={pin.x} cy={pin.y} r="8" fill="#ff6a00" stroke="#fff" strokeWidth="2.5"/>
   </g>}
  </svg>
  <figcaption className="absolute inset-x-2 top-2 rounded-md bg-[#08254b]/90 p-2 text-xs font-semibold text-white sm:inset-x-3 sm:top-3 sm:text-sm">{title}</figcaption>
 </figure>;
}
