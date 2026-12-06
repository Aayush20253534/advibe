"use client";
import * as React from "react";
import {api} from "./api-client";
export type PilotCity={id:string;slug:string;name:string;timeZone:string;countryCode?:string;centerLat?:number|null;centerLng?:number|null};
export async function readPilotCity(signal?:AbortSignal):Promise<PilotCity|null>{
 const payload=await api<{city:PilotCity|null}>("/public/pilot-city",{signal});
 const city=payload?.city;
 if(city===null)return null;
 if(!city||typeof city.id!=="string"||typeof city.slug!=="string"||typeof city.name!=="string"||typeof city.timeZone!=="string")
  throw Error("Pilot city could not be read");
 return city;
}
export function usePilotCity(){
 const [result,setResult]=React.useState<{revision:number;city:PilotCity|null;error:boolean}|null>(null);
 const [revision,refresh]=React.useReducer((n:number)=>n+1,0);
 React.useEffect(()=>{
  const controller=new AbortController();
  void readPilotCity(controller.signal)
   .then(city=>{if(!controller.signal.aborted)setResult({revision,city,error:false});})
   .catch(()=>{if(!controller.signal.aborted)setResult({revision,city:null,error:true});});
  return ()=>controller.abort();
 },[revision]);
 const settled=result?.revision===revision;
 return {city:settled?result.city:null,busy:!settled,error:settled?result.error:false,refresh};
}
export function PilotCityHeading({variant="heading"}:{variant?:"heading"|"badge"}={}){
 const {city}=usePilotCity();
 if(variant==="badge")return <>{city?city.name+" city":"Pilot city not yet confirmed"}</>;
 return <>{city?"Starting in "+city.name+".":"Starting locally."}</>;
}
