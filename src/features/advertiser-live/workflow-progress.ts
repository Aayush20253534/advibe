"use client";
import * as React from "react";
import {api} from "@/services/api-client";
export type OnboardingStep="profile"|"documents"|"terms"|"approval";
export type CampaignStep="details"|"formats"|"creative"|"locations"|"schedule"|"review"|"saved";
type Issue="load_failed"|"upload_failed"|"save_failed"|"submit_failed"|"validation"|"quote_failed"|"unavailable";
type Step<T>=T extends "onboarding"?OnboardingStep:CampaignStep;

/** Best-effort metadata only; never pass form input, errors, files or IDs here. */
export function useWorkflowProgress<T extends "onboarding"|"campaign">(workflow:T,csrfToken:string) {
 const last=React.useRef<{key:string;at:number}|null>(null);
 const queue=React.useRef<Promise<unknown>>(Promise.resolve());
 return React.useCallback((step:Step<T>,issue?:Issue)=>{
  const key=step+":"+String(issue??"");
  const at=Date.now();
  if(last.current?.key===key&&at-last.current.at<15000)return;
  last.current={key,at};
  // Ordering matters when a quick transition follows a failed action. Do not retry or delay the user's work.
  queue.current=queue.current.then(()=>api("/me/workflow-progress",{
   method:"POST",csrfToken,body:{workflow,step,...(issue?{issue}:{})},signal:AbortSignal.timeout(3500)
  })).catch(()=>undefined);
 },[csrfToken,workflow]);
}
