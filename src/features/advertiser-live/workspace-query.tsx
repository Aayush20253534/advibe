"use client";

import {useEffect,useState,type ReactNode} from "react";
import {QueryClient,QueryClientProvider} from "@tanstack/react-query";
import {subscribeToApiChanges} from "@/services/api-client";

export const workspaceReads = ["advertiser-workspace"] as const;

export function createWorkspaceQueryClient(){
 return new QueryClient({defaultOptions:{queries:{
  staleTime:10_000,
  gcTime:60_000,
  // The API already has a bounded timeout. Let the UI surface errors and retry.
  retry:false,
  networkMode:"always",
 }}});
}

export function bindWorkspaceQueryInvalidation(client:QueryClient){
 return subscribeToApiChanges(path=>{
  if(path===null){client.clear();return;}
  if(/^\/(?:campaigns|creatives)(?:\/|$)/.test(path)||/^\/campaign-slots\/bma-hold\//.test(path)){
   void client.invalidateQueries({queryKey:workspaceReads});
  }
 });
}

/** The portal keys this provider by verified session + business. Never persisted or shared across requests. */
export function WorkspaceQueries({children}:{children:ReactNode}){
 const [client]=useState(createWorkspaceQueryClient);
 useEffect(()=>{
  const unsubscribe=bindWorkspaceQueryInvalidation(client);
  return ()=>{
   unsubscribe();
   // Cancel requests on account/business change, without tearing down active
   // observers during React's development effect replay.
   void client.cancelQueries();
  };
 },[client]);
 return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
