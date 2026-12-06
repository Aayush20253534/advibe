"use client";
import * as React from "react";
import {api,clearApiReadCache} from "@/services/api-client";
export function usePortalSignOut(token:string|undefined,onFailure:(error:unknown)=>void){
 const pending=React.useRef(false);
 const [busy,setBusy]=React.useState(false),[redirecting,setRedirecting]=React.useState(false);
 async function signOut(){
  if(!token||pending.current)return;
  pending.current=true;setBusy(true);clearApiReadCache();
  try{await api("/auth/logout",{method:"POST",csrfToken:token,body:{}});}
  catch(error){pending.current=false;setBusy(false);onFailure(error);return;}
  setRedirecting(true);
  window.location.replace("/");
 }
 return {signOut,busy,redirecting};
}
