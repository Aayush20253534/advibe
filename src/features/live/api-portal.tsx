"use client";
import * as React from "react";
import Link from "next/link";
import {ArrowUpRight} from "lucide-react";
import {usePathname} from "next/navigation";
import {type PortalRole} from "@/config/navigation";
import {PortalShell} from "@/components/portal/portal-shell";
import {PortalAccessRequired,PortalLoading} from "@/components/portal/portal-access";
import {usePortalSignOut} from "@/components/portal/use-portal-sign-out";
import {liveSession,type LiveSession} from "@/services/api-client";
import {useSessionExpiry} from "@/services/use-session-expiry";
type ApiPortalContextValue={role:PortalRole;session:LiveSession;expire:(message:string)=>void};
const ApiPortalContext=React.createContext<ApiPortalContextValue|null>(null);
/** Session and expiry callback for screens rendered inside ApiPortal (driver pages). */
export function useApiPortal(){
 const value=React.useContext(ApiPortalContext);
 if(!value)throw new Error("useApiPortal must be used inside ApiPortal");
 return value;
}
/** Session check, revalidation and sign-out for a generic API portal (rendered by the layout). */
export function ApiPortal({role,children}:{role:PortalRole;children:React.ReactNode}){
 const pathname=usePathname();
 const [session,setSession]=React.useState<LiveSession|null>(null);
 const [authError,setAuthError]=React.useState("");
 const [loading,setLoading]=React.useState(true),[error,setError]=React.useState("");
 const {signOut,busy,redirecting}=usePortalSignOut(session?.csrfToken,e=>setError(e instanceof Error?e.message:"Could not sign out"));
 React.useEffect(()=>{
  const ac=new AbortController();
  void liveSession(ac.signal).then(current=>{
   if(current.role!==role){setAuthError("Your authenticated account does not have access to the "+role+" portal.");return;}
   setSession(current);setAuthError("");
  }).catch(e=>{if(!ac.signal.aborted){setSession(null);setAuthError(e instanceof Error?e.message:"Unable to verify live session");}})
  .finally(()=>{if(!ac.signal.aborted)setLoading(false);});
  return ()=>ac.abort();
 },[role]);
 React.useEffect(()=>{
  let active=true;
  async function revalidate(){
   if(document.visibilityState!=="visible")return;
   try{
    const current=await liveSession();
    if(!active)return;
    if(current.role!==role){
     setSession(null);
     setAuthError("Your account does not have access to this portal.");
    }else{
     setSession(old=>old?.csrfToken===current.csrfToken?old:current);
    }
   }catch{
    if(!active)return;
    setSession(null);
    setAuthError("Your session is unavailable or has expired. Sign in again.");
   }
  }
  document.addEventListener("visibilitychange",revalidate);
  return ()=>{active=false;document.removeEventListener("visibilitychange",revalidate);};
 },[role]);
 const expire=React.useCallback((message:string)=>{setSession(null);setAuthError(message);},[]);
 useSessionExpiry(session,React.useCallback(()=>expire("Your session has expired. Sign in again."),[expire]));
 const context=React.useMemo(()=>session?{role,session,expire}:null,[role,session,expire]);
 const driverDescriptions:Record<string,string>={
  home:"Follow your application, verification, assignments and earnings in one place.",
  onboarding:"Complete the available onboarding stages and follow the partner agreement status.",
  verification:"Track vehicle and document checks before any approved installation.",
  vehicle:"Manage registered vehicles and see your screen setup information.",
  "assigned-ads":"Check verified screen assignments and their current availability.",
  campaigns:"See campaigns confirmed for your vehicle or screen.",
  earnings:"Review recorded earnings without implied or guaranteed payouts.",
  payouts:"See settlement and payout records confirmed by the platform.",
  delivery:"See confirmed campaign and screen activity when connected.",
  trips:"Understand trip tracking availability and recorded route information.",
  "phone-player":"Connect and run the private Prayagraj test screen.",
  maintenance:"Raise issues and monitor maintenance cases for assigned devices.",
  notifications:"Review important application, vehicle and account notices.",
  support:"Get help and track your submitted support requests.",
  profile:"Review your account and document information."
 };
 const driverSection=pathname.split("/")[2]??"home";
 const playerPage=role==="driver"&&driverSection==="phone-player";
 const driverActions=role==="driver"&&driverSection!=="onboarding"&&!playerPage
  ?<Link className="bma-driver-header-action" href="/driver/onboarding">View onboarding <ArrowUpRight aria-hidden="true" /></Link>
  :undefined;
 if(redirecting)return <PortalLoading message="Returning to the home page"/>;
 if(authError||(!loading&&!session))return <PortalAccessRequired title="Live session required"
  message={authError||"Sign in with a verified account."}
  signInHref={"/login?next="+encodeURIComponent(pathname)} signInLabel="Secure sign in"/>;
 if(!session||!context)return <PortalLoading/>;
 return <ApiPortalContext.Provider value={context}>
  <PortalShell role={role} pathname={pathname} signingOut={busy} title={playerPage?"Phone Screen Player":undefined}
   description={role==="driver"?(driverDescriptions[driverSection]??driverDescriptions.home):undefined}
   actions={driverActions} onSignOut={()=>void signOut()}>
   {error&&<div role="alert" className="rounded-md border border-danger-border bg-danger-bg p-4 text-sm text-danger-fg">{error}</div>}
   {children}
  </PortalShell>
 </ApiPortalContext.Provider>;
}
