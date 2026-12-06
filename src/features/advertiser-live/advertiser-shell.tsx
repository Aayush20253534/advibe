"use client";
import {BmaWalletBadge} from "./bma-wallet";

import * as React from "react";
import Link from "next/link";
import Image from "next/image";
import {useAdvertiserAvatar} from "./profile-avatar";
import {usePathname, useRouter} from "next/navigation";
import {
  Bell, ChevronDown, ChevronRight, CircleHelp, LogOut, Menu,
  Search, X, ArrowRight
} from "lucide-react";
import {PageHeading} from "./foundation";
import {BrandLogo} from "@/components/brand/brand-logo";
import {portalNavigation} from "@/config/navigation";
import {api} from "@/services/api-client";

type Props={
  title:string;description?:React.ReactNode;actions?:React.ReactNode;
  context?:React.ReactNode;businessName?:string;onSignOut:()=>void;children:React.ReactNode;
};
const nav=portalNavigation.advertiser;
const primary=nav.filter(x=>x.group!=="account");
const account=nav.filter(x=>x.group==="account");
function SideLinks({items,pathname,onNavigate}:{items:typeof nav;pathname:string;onNavigate:()=>void}){
 return <ul className="bma-ref-menu-list">{items.map(item=>{
  const active=pathname===item.href||(item.href!=="/advertiser"&&pathname.startsWith(item.href+"/"));
  const Icon=item.icon;
  return <li key={item.href}><Link href={item.href} onClick={onNavigate} aria-current={active?"page":undefined} className="bma-ref-menu-link" data-active={active?"true":undefined}>
   <Icon size={19} strokeWidth={1.9} aria-hidden="true"/><span>{item.label}</span>
  </Link></li>;
 })}</ul>;
}
function Sidebar({pathname,close}:{pathname:string;close:()=>void}){
 return <div className="bma-ref-sidebar-inner">
  <div className="bma-ref-logo"><BrandLogo href="/advertiser" inverse width={172}/><span>Advertiser workspace</span></div>
  <nav aria-label="Advertiser portal" className="bma-ref-sidebar-nav">
   <SideLinks items={primary} pathname={pathname} onNavigate={close}/>
   <p className="bma-ref-nav-caption">ACCOUNT</p>
   <SideLinks items={account} pathname={pathname} onNavigate={close}/>
  </nav>
  <Link href="/advertiser/create-campaign" onClick={close} className="bma-ref-side-promo">
   <span className="bma-ref-side-promo-kicker">GROW YOUR BRAND</span>
   <strong>Take your next campaign further.</strong>
   <small>Reach people where they travel, shop and live.</small>
   <span className="bma-ref-side-promo-cta">Create campaign <ArrowRight size={14} aria-hidden="true"/></span>
  </Link>
  <div className="bma-ref-side-copyright">© {new Date().getFullYear()} BlinkMyAd</div>
 </div>;
}
export function AdvertiserReferenceShell({title,description,actions,context,businessName,onSignOut,children}:Props){
 const pathname=usePathname(),router=useRouter();
 const {avatar}=useAdvertiserAvatar();
 const [mobileOpen,setMobileOpen]=React.useState(false);
 const [accountOpen,setAccountOpen]=React.useState(false);
 const [query,setQuery]=React.useState("");
 const [searchOpen,setSearchOpen]=React.useState(false);
 const [displayName,setDisplayName]=React.useState("Advertiser");
 const [greeting,setGreeting]=React.useState("Hello");
 const searchRef=React.useRef<HTMLDivElement>(null);
 const accountRef=React.useRef<HTMLDivElement>(null);
 React.useEffect(()=>{
  if(!accountOpen&&!searchOpen)return;
  const dismiss=(event:Event)=>{
   if(!(event.target instanceof Node))return;
   if(!searchRef.current?.contains(event.target))setSearchOpen(false);
   if(!accountRef.current?.contains(event.target))setAccountOpen(false);
  };
  document.addEventListener("pointerdown",dismiss);
  document.addEventListener("focusin",dismiss);
  return ()=>{document.removeEventListener("pointerdown",dismiss);document.removeEventListener("focusin",dismiss);};
 },[accountOpen,searchOpen]);
 const menuTriggerRef=React.useRef<HTMLButtonElement>(null);
 const menuDialogRef=React.useRef<HTMLElement>(null);
 const menuCloseRef=React.useRef<HTMLButtonElement>(null);
 React.useEffect(()=>{
  let active=true;
  const frame=window.requestAnimationFrame(()=>{const hour=new Date().getHours();setGreeting(hour<12?"Good morning":hour<17?"Good afternoon":"Good evening");});
  void api<{displayName?:string}>("/me").then(profile=>{if(active&&profile.displayName)setDisplayName(profile.displayName);}).catch(()=>{});
  return ()=>{active=false;window.cancelAnimationFrame(frame);};
 },[]);
 React.useEffect(()=>{
  if(!mobileOpen)return;
  const previous=document.body.style.overflow;
  const trigger=menuTriggerRef.current;
  document.body.style.overflow="hidden";
  menuCloseRef.current?.focus();
  const key=(event:KeyboardEvent)=>{
   if(event.key==="Escape"){event.preventDefault();setMobileOpen(false);return;}
   if(event.key!=="Tab"||!menuDialogRef.current)return;
   const nodes=Array.from(menuDialogRef.current.querySelectorAll<HTMLElement>("a[href],button:not([disabled]),input:not([disabled]),[tabindex]:not([tabindex=\"-1\"])")).filter(x=>x.getClientRects().length>0);
   const first=nodes[0],last=nodes[nodes.length-1];
   if(!first||!last)return;
   if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}
   else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
  };
  const desktop=window.matchMedia("(min-width:961px)");
  const close=()=>setMobileOpen(false);
  desktop.addEventListener("change",close);
  window.addEventListener("keydown",key);
  return ()=>{desktop.removeEventListener("change",close);document.body.style.overflow=previous;trigger?.focus();window.removeEventListener("keydown",key);};
 },[mobileOpen]);
 const results=React.useMemo(()=>{
  const q=query.trim().toLowerCase();
  if(!q)return [];
  return nav.filter(item=>[item.label,item.description,...(item.keywords??[])].some(value=>value.toLowerCase().includes(q))).slice(0,6);
 },[query]);
 const go=(href:string)=>{setSearchOpen(false);setQuery("");router.push(href);};
 const initials=displayName.trim().split(/\s+/).slice(0,2).map(x=>x.charAt(0)).join("").toUpperCase()||"AD";
 const isDashboard=pathname==="/advertiser";
 return <div className="bma-advertiser-portal bma-reference-portal" data-portal="advertiser" data-portal-page={pathname}>
  <a inert={mobileOpen} className="bma-ref-skip" href="#advertiser-content">Skip to content</a>
  <aside className="bma-ref-sidebar"><Sidebar pathname={pathname} close={()=>setMobileOpen(false)}/></aside>
  {mobileOpen&&<div className="bma-ref-mobile-layer">
   <button tabIndex={-1} className="bma-ref-mobile-backdrop" type="button" aria-label="Close navigation" onClick={()=>setMobileOpen(false)}/>
   <aside ref={menuDialogRef} role="dialog" aria-modal="true" aria-label="Advertiser portal menu" className="bma-ref-mobile-sidebar"><button ref={menuCloseRef} className="bma-ref-mobile-close" type="button" aria-label="Close menu" onClick={()=>setMobileOpen(false)}><X size={20}/></button><Sidebar pathname={pathname} close={()=>setMobileOpen(false)}/></aside>
  </div>}
  <div inert={mobileOpen} className="bma-ref-workspace">
   <header className="bma-ref-topbar">
    <button type="button" ref={menuTriggerRef} className="bma-ref-mobile-trigger" aria-label="Open menu" aria-expanded={mobileOpen} onClick={()=>setMobileOpen(true)}><Menu size={21}/></button>
    <div ref={searchRef} className="bma-ref-search-box" onKeyDown={e=>{
     if(e.key==="Escape"){e.preventDefault();searchRef.current?.querySelector("input")?.focus();setSearchOpen(false);}
     if(e.key==="ArrowDown"||e.key==="ArrowUp"){
      const items=Array.from(searchRef.current?.querySelectorAll("button")??[]);
      if(!items.length)return;
      e.preventDefault();
      const index=items.findIndex(item=>item===document.activeElement);
      items[e.key==="ArrowDown"?(index+1)%items.length:index<=0?items.length-1:index-1].focus();
     }
    }}>
     <Search size={18} aria-hidden="true"/>
     <form role="search" onSubmit={e=>{e.preventDefault();if(results[0])go(results[0].href);}}>
      <input type="search" aria-label="Search advertiser pages" value={query} onChange={e=>{setQuery(e.target.value);setSearchOpen(true);}} onFocus={()=>setSearchOpen(true)} placeholder="Search pages"/>
     </form>
     {searchOpen&&query.trim()&&<div className="bma-ref-search-results" role="group" aria-label="Search matches">
       {results.length?results.map(item=><button type="button" key={item.href} onClick={()=>go(item.href)}>
        <item.icon size={16} aria-hidden="true"/><span>{item.label}</span><ChevronRight size={15} aria-hidden="true"/>
       </button>):<p role="status">No matching pages</p>}
     </div>}
    </div>
    <div className="bma-ref-topbar-actions">
     <BmaWalletBadge/>
     <Link href="/advertiser/notifications" className="bma-ref-bell" aria-label="Notifications"><Bell size={21}/></Link>
     <button type="button" className="bma-ref-signout" aria-label="Sign out" title="Sign out" onClick={onSignOut}><LogOut size={18} aria-hidden="true"/></button>
     <span className="bma-ref-topbar-separator"/>
     <div ref={accountRef} className="bma-ref-account-wrap" onKeyDown={e=>{if(e.key==="Escape"){setAccountOpen(false);accountRef.current?.querySelector("button")?.focus();}}}>
      <button type="button" className="bma-ref-account" aria-label={"Account for "+displayName} aria-expanded={accountOpen} aria-controls="bma-ref-account-menu" onClick={()=>setAccountOpen(x=>!x)}>
       <span className="bma-ref-avatar overflow-hidden">{avatar?<Image src={avatar} alt="" width={40} height={40} unoptimized className="size-full object-cover"/>:initials}</span>
       <span className="bma-ref-account-copy"><strong>{displayName}</strong><small>Advertiser</small></span><ChevronDown size={15} aria-hidden="true"/>
      </button>
      {accountOpen&&<div id="bma-ref-account-menu" className="bma-ref-account-menu">
       <Link href="/advertiser/settings" onClick={()=>setAccountOpen(false)}>Profile &amp; settings</Link>
       <Link href="/advertiser/support" onClick={()=>setAccountOpen(false)}><CircleHelp size={15} aria-hidden="true"/> Help &amp; support</Link>
       <button type="button" onClick={()=>{setAccountOpen(false);onSignOut();}}><LogOut size={16} aria-hidden="true"/> Sign out</button>
      </div>}
     </div>
    </div>
   </header>
   <main id="advertiser-content" tabIndex={-1} className="bma-ref-main">
    <PageHeading
     trail={<nav className="bma-ref-breadcrumb" aria-label="Breadcrumb"><Link href="/advertiser">Advertiser portal</Link><ChevronRight size={13} aria-hidden="true"/><span>{title}</span></nav>}
     label={isDashboard?"Dashboard":pathname==="/advertiser/campaigns"?"My campaigns":undefined}
     title={isDashboard?<>{greeting}{businessName?.trim()?`, ${businessName.trim()}`:""}!</>:title}
     description={isDashboard?"Here's what's happening with your campaigns today.":description}
     actions={<>{context}{actions}</>}
    />
    {children}
   </main>
  </div>
 </div>;
}
