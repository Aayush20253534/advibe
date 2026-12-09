"use client";

import {campaignAudiences,campaignGoals,campaignIndustryGroups,customCampaignIndustry,initialCampaignIndustry} from "@/data/campaign-taxonomy";
import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import {useRouter,useSearchParams} from "next/navigation";
import {
  ArrowRight, CalendarDays, Check, Clock3, FileImage, Film, FolderOpen,
  ImageUp, LockKeyhole, MapPin, Megaphone, Save, Search, ShieldCheck, X,
  Wallet
} from "lucide-react";
import {api,newIdempotencyKey} from "@/services/api-client";
import {useAuth,useCollection,formatDate,message,Notice,money,type Creative,type Campaign,type CampaignPlanning} from "./common";
import {useWorkflowProgress,type CampaignStep} from "./workflow-progress";
import { BuilderUpload,type UploadAsset } from "./builder-upload";
import { CampaignQrField,normalizeCampaignQrDestination } from "./campaign-qr-field";
import { SlotHoldCheckout } from "./slot-hold-checkout";
import {formatViews,ViewsInfo} from "./views";
import { LiveSlotAvailability } from "./live-slot-availability";
import { advertiserPlacementCatalogue, campaignPlacement } from "./placement-catalogue";
import "./saved-creative-picker.css";

const weekdays=[["Sun",0],["Mon",1],["Tue",2],["Wed",3],["Thu",4],["Fri",5],["Sat",6]] as const;
const trackedSections=["details","formats","creative","locations","schedule"] as const;
function Section({number,title,description,id,children,onEnter}:{number:number;title:string;description:string;id:string;children:React.ReactNode;onEnter:(step:CampaignStep)=>void}){
 return <section id={id} onFocus={e=>{const next=trackedSections[number-1];if(next&&!e.currentTarget.contains(e.relatedTarget))onEnter(next);}} className="bma-ref-section bma-ref-builder-section">
  <div className="bma-ref-builder-title"><b>{number}</b><div><h2>{title}</h2><p>{description}</p></div></div>{children}
 </section>;
}
function SummaryItem({icon:Icon,label,value,children}:{icon:typeof Megaphone;label:string;value:string;children?:React.ReactNode}){
 return <div><Icon size={17} aria-hidden="true"/><div><span>{label}</span><strong>{value}</strong>{children}</div></div>;
}
function SummaryAreaRange({area}:{area:Area}){
 const visits=area.population?null:area.dailyVisitBenchmark;
 if(!area.population&&!visits)return null;
 return <div data-summary-area-range className="mt-2 rounded-md border border-blue-200 bg-blue-50 px-2.5 py-2 text-blue-950">
  <span>{area.population?"Area population":"Daily visits / crossings"}</span>
  <strong className="font-bold">{area.population?rangeText(area.population):visits&&(visits.min===visits.max?"≈"+count(visits.min):rangeText(visits))}</strong>
  {visits&&<small className="block">{visits.scope}</small>}
 </div>;
}
type Duration=10|15|30;
type BookingMode="slots"|"daily"|"weekly";
type ReachRange={min:number;max:number};
const rangeText=({min,max}:ReachRange)=>count(min)+"–"+count(max);
type Area={id:string;name:string;screenCount:number;population?:ReachRange|null;dailyVisitBenchmark?:(ReachRange&{scope:string;basis:string;source:string})|null;rates:Partial<Record<Duration,number>>};
type City={id:string;name:string;screenCount:number;areas:Area[]};
type Region={id:string;name:string;screenCount:number;cities:City[]};
type Catalogue={states:Region[];usableSecondsPerScreenDay:number;window:{start:string;end:string;timeZone:string}};
type SlotPreview={areaAllocations?:Record<string,{areaName:string;cityName:string;slotsPerDay:number;unitPricePaise:number}>;selectedCount?:number;bookedCount?:number;screenCount:number;slotDurationSeconds:Duration;unitPricePaise:number;activeDays:number;maxSlotsPerScreenDay:number;maxSlotsPerDay:number;slotsPerDay:number;totalSlots:number;potentialReach?:ReachRange|null;estimatedTotalPaise:number;budgetRemainderPaise:number|null;funding:{availableBma:string;exactEstimateBma:string|null;shortfallBma:string|null;assessment:string;payable:false}|null;bookable:false;checkout:{enabled:false;reason:string}};
const displayStart="09:00",displayEnd="21:00";
const bma=(paise:number)=>(paise/100).toLocaleString("en-IN",{maximumFractionDigits:2})+" BMA";
const modes=[
 {id:"slots",title:"Choose slots",detail:"Set total plays per active day across the area."},
 {id:"daily",title:"Daily budget",detail:"Start at ₹250 per active day."},
 {id:"weekly",title:"Weekly budget",detail:"Start at ₹1,750 per 7 active days."},
] as const;
const count=(value:number)=>value.toLocaleString("en-IN");
const wholeBma=(value:string)=>BigInt(value).toLocaleString("en-IN")+" BMA";
function savedCreativeError(creative:Creative,duration:Duration|null){
 if(creative.placement==="bike_rear"){
  if(creative.media?.processedMimeType!=="video/mp4")return "Bike Bag requires a vertical 9:16 video.";
  if(!creative.media.displayAspectVerified)return "Upload this video again to verify its display dimensions.";
  const {width,height}=creative.media;
  if(!width||!height||width*16!==height*9)return "Bike Bag requires a vertical 9:16 video.";
 }
 if(!duration||creative.media?.processedMimeType!=="video/mp4")return "";
 const length=creative.media.durationMs;
 return length===null||!Number.isFinite(length)||length<=0?"Video length not verified.":length>=duration*1000?"Video must be shorter than the selected slot.":"";
}
export function ReferenceCampaignBuilder(){
 const {business}=useAuth();
 const draftId=useSearchParams().get("draft");
 return draftId?<ResumeCampaignBuilder key={(business?.id??"none")+":"+draftId} id={draftId}/>
  :<CampaignBuilderWorkspace key={business?.id??"none"}/>;
}
function ResumeCampaignBuilder({id}:{id:string}){
 const {business}=useAuth();
 const [result,setResult]=React.useState<{campaign:Campaign|null;error:string}|null>(null);
 React.useEffect(()=>{
  const controller=new AbortController();
  void api<Campaign>("/campaigns/"+encodeURIComponent(id),{signal:controller.signal})
   .then(c=>{if(!controller.signal.aborted)setResult({campaign:c,error:""});})
   .catch(e=>{if(!controller.signal.aborted)setResult({campaign:null,error:message(e)});});
  return ()=>controller.abort();
 },[id]);
 if(!result)return <p role="status">Loading saved draft…</p>;
 if(result.error)return <Notice kind="error">{result.error}</Notice>;
 const draft=result.campaign;
 if(!draft||draft.status!=="draft"||draft.bmaReview||!draft.planning?.slotSelection||draft.ownerBusinessId!==business?.id)
  return <Notice kind="warning">This draft can’t be edited in the selected business. <Link className="underline" href={"/advertiser/campaigns/"+encodeURIComponent(id)}>Back to campaign</Link></Notice>;
 return <CampaignBuilderWorkspace initial={draft}/>;
}
function CampaignBuilderWorkspace({initial}:{initial?:Campaign}){
 const scope=initial?.planning?.slotSelection;
 const router=useRouter();
 const {session,business}=useAuth();
 const observe=useWorkflowProgress("campaign",session.csrfToken);
 const hasBusiness=Boolean(business);
 React.useEffect(()=>{if(hasBusiness)observe("details");},[hasBusiness,observe]);
 const linkedParam=useSearchParams().get("creative");
 const linkedId=initial?initial.creativeId:linkedParam;
 const [creativeTouched,setCreativeTouched]=React.useState(false);
 const [creativeSearch,setCreativeSearch]=React.useState("");
 const [creativeQuery,setCreativeQuery]=React.useState("");
 React.useEffect(()=>{const timer=window.setTimeout(()=>setCreativeQuery(creativeSearch.trim()),250);return()=>window.clearTimeout(timer);},[creativeSearch]);
 const creatives=useCollection<Creative>(business?"/creatives?limit=12&placement="+campaignPlacement+"&businessId="+business.id+(creativeQuery?"&q="+encodeURIComponent(creativeQuery):""):null);
 const [linked,setLinked]=React.useState<{id:string;data:Creative|null}|null>(null);
 const businessId=business?.id;
 React.useEffect(()=>{
  if(!linkedId||!businessId||! /^[a-f0-9-]{36}$/i.test(linkedId))return;
  const controller=new AbortController();
  void api<Creative>("/creatives/"+linkedId,{signal:controller.signal}).then(data=>{
   if(!controller.signal.aborted)setLinked({id:linkedId,data:data.ownerBusinessId===businessId?data:null});
  }).catch(()=>{if(!controller.signal.aborted)setLinked({id:linkedId,data:null});});
  return()=>controller.abort();
 },[linkedId,businessId]);
 const [title,setTitle]=React.useState(initial?.title??"");
 const [qrDestination,setQrDestination]=React.useState(initial?.planning?.qrDestinationUrl??"");
 const normalizedQr=normalizeCampaignQrDestination(qrDestination);
 const [objective,setObjective]=React.useState<CampaignPlanning["objective"]>(initial?.planning?.objective??"awareness");
 const [industry,setIndustry]=React.useState(()=>initialCampaignIndustry(initial?.planning?.industry??business?.industry));
 const [audience,setAudience]=React.useState<CampaignPlanning["audience"]>(initial?.planning?.audience??"general");
 const [stateId,setStateId]=React.useState("");
 const [cityId,setCityId]=React.useState("");
 const [areaId,setAreaId]=React.useState(scope?.areaId??"");
 const [targetKind,setTargetKind]=React.useState<"single"|"areas"|"cities"|"states"|"india">(scope?.target?.kind??"single");
 const [targetIds,setTargetIds]=React.useState<string[]>(scope?.target&&"ids" in scope.target?scope.target.ids:[]);
 const [mode,setMode]=React.useState<BookingMode>(scope?.mode??"slots");
 const [amount,setAmount]=React.useState(scope?String(scope.mode==="slots"?scope.value:scope.value/100):"");
 const [slotDuration,setSlotDuration]=React.useState<Duration|null>(initial?.planning?.slotDurationSeconds??null);
 const [saved,setSaved]=React.useState<{campaign:Campaign;key:string}|null>(null);
 const [uploaded,setUploaded]=React.useState<Creative|null>(null);
 const keys=React.useRef(new Map<string,string>());
 function idem(key:string){let id=keys.current.get(key);if(!id){id=newIdempotencyKey();keys.current.set(key,id);}return id;}
 const placement=campaignPlacement;
 const [selection,setSelection]=React.useState<Creative|null>(null);
 const [pendingSelected,setPendingSelected]=React.useState<string|null>(initial?.planning?.pendingMediaAssetId??null);
 const pendingUploads=useCollection<UploadAsset&{mimeType:string;uploadedAt:string|null}>(
  business?"/creatives/assets?businessId="+business.id:null,
 );
 const availableUploads=pendingUploads.rows.filter(a=>a.mimeType==="video/mp4"&&["uploaded","processing","ready"].includes(a.state));
 const [startDate,setStartDate]=React.useState(initial?.startDate??"");
 const [endDate,setEndDate]=React.useState(initial?.endDate??"");
 const [days,setDays]=React.useState<number[]>(initial?.weekdays??[0,1,2,3,4,5,6]);
 const [busy,setBusy]=React.useState(false);
 const [error,setError]=React.useState("");
 const [attempted,setAttempted]=React.useState(false);
 const matching=creatives.rows.filter(c=>c.placement===placement);
 const linkedCreative=linked?.id===linkedId&&linked?.data&&linked.data.placement===placement&&
   (initial?linked.data.approval!=="rejected":linked.data.approval==="approved"&&linked.data.media?.state==="ready")?linked.data:null;
 const selectionCandidate=pendingSelected?null:selection??(creativeTouched?null:linkedCreative);
 for(const extra of [uploaded,selectionCandidate]){
  if(extra?.placement===placement&&!matching.some(c=>c.id===extra.id))matching.unshift(extra);
 }
 const selected=matching.find(c=>c.id===selectionCandidate?.id);
 const chosen=selected&&selected.approval!=="rejected"&&!savedCreativeError(selected,slotDuration)?selected:null;
 const creativeId=chosen?.id??(!creativeTouched&&!pendingSelected?initial?.creativeId??"":"");
 const format=advertiserPlacementCatalogue[0];
 const datesValid=/^\d{4}-\d{2}-\d{2}$/.test(startDate)&&/^\d{4}-\d{2}-\d{2}$/.test(endDate)&&startDate<=endDate;
 const duration=datesValid?Math.round((Date.parse(endDate+"T00:00:00Z")-Date.parse(startDate+"T00:00:00Z"))/86400000)+1:0;
 const activeDates=datesValid&&duration<=60?Array.from({length:Math.max(0,duration)},(_,i)=>new Date(Date.parse(startDate+"T00:00:00Z")+i*86400000))
  .filter(d=>days.includes(d.getUTCDay())).map(d=>d.toISOString().slice(0,10)):[];
 const activeDays=activeDates.length;
 const [catalogueVersion,setCatalogueVersion]=React.useState(0);
 const [catalogue,setCatalogue]=React.useState<{version:number;data:Catalogue|null;error:string}|null>(null);
 React.useEffect(()=>{
  if(!hasBusiness)return;
  const controller=new AbortController();
  void api<Catalogue>("/campaign-slots/catalogue",{signal:controller.signal}).then(data=>{
   if(!controller.signal.aborted)setCatalogue({version:catalogueVersion,data,error:""});
  }).catch(e=>{
   if(!controller.signal.aborted)setCatalogue({version:catalogueVersion,data:null,error:message(e)});
  });
  return ()=>controller.abort();
 },[catalogueVersion,hasBusiness]);
 const catalogueBusy=catalogue?.version!==catalogueVersion;
 const catalogueError=catalogue?.version===catalogueVersion?catalogue.error:"";
 const states=catalogue?.data?.states??[];
 const savedState=states.find(s=>s.cities.some(c=>c.areas.some(a=>a.id===areaId)));
 const savedCity=savedState?.cities.find(c=>c.areas.some(a=>a.id===areaId));
 const selectedState=states.find(state=>state.id===(stateId||savedState?.id));
 const selectedCity=selectedState?.cities.find(city=>city.id===(cityId||savedCity?.id));
 const selectedArea=selectedCity?.areas.find(area=>area.id===areaId);
 const target=targetKind==="single"?undefined:targetKind==="india"?{kind:targetKind}:{kind:targetKind,ids:[...targetIds].sort()};
 const locationRequest=target?{target}:{areaId};
 const locationReady=targetKind==="single"?Boolean(selectedArea):targetKind==="india"?states.length>0:targetIds.length>0;
 const chosenLocations=states.flatMap(state=>targetKind==="states"?(targetIds.includes(state.id)?[state.name]:[]):
  state.cities.flatMap(city=>targetKind==="cities"?(targetIds.includes(city.id)?[city.name]:[]):
   city.areas.filter(area=>targetIds.includes(area.id)).map(area=>area.name+" · "+city.name)));
 const targetLabel=targetKind==="single"?(selectedArea&&selectedCity?selectedArea.name+" · "+selectedCity.name:""):
  targetKind==="india"?"All India":chosenLocations.join(", ");
 const addTarget=(id:string)=>{if(id)setTargetIds(ids=>ids.includes(id)?ids:[...ids,id]);};
 const [slotPreview,setSlotPreview]=React.useState<{key:string;data:SlotPreview|null;error:string}|null>(null);
 const [previewVersion,refreshPreview]=React.useReducer((n:number)=>n+1,0);
 const [requestingKey,setRequestingKey]=React.useState("");
 const [checkoutKey,setCheckoutKey]=React.useState<string|null>(null);
 const checkoutAnchor=React.useRef<HTMLDivElement>(null);
 const saving=React.useRef(false);
 const numericAmount=Number(amount);
 const value=mode==="slots"?numericAmount:Math.round(numericAmount*100);
 const amountValid=(mode==="slots"?/^\d+$/:/^\d+(?:\.\d{1,2})?$/).test(amount)&&Number.isSafeInteger(value)&&value<=100_000_000_000&&value>=(mode==="slots"?1:mode==="daily"?25000:175000);
 const industryName=industry.option===customCampaignIndustry?industry.custom.trim():industry.option;
 const industryValid=industry.option!==customCampaignIndustry||Boolean(industryName);
 const previewNote=!slotDuration?"Choose 10, 15 or 30 seconds.":!locationReady?"Choose at least one campaign location.":!datesValid?"Choose a valid start and end date.":duration>60?"Campaigns must last no more than 60 days.":!activeDays?"Select weekdays that occur in the campaign dates.":!amountValid?(mode==="slots"?"Enter a whole number of slots.":mode==="daily"?"Enter a daily budget of at least ₹250.":"Enter a weekly budget of at least ₹1,750."):"";
 const previewKey=previewNote||!businessId?"":JSON.stringify({businessId,...locationRequest,durationSeconds:slotDuration,mode,value,startDate,endDate,weekdays:days});
 const currentPreview=previewKey&&slotPreview?.key===previewKey?slotPreview.data:null;
 const previewError=previewKey&&slotPreview?.key===previewKey?slotPreview.error:"";
 const previewBusy=!!previewKey&&(requestingKey===previewKey||slotPreview?.key!==previewKey);
 const draftIssue=!title.trim()?"Enter a campaign name.":!industryValid?"Enter your custom industry.":normalizedQr===null?"Enter a valid website or social profile URL, or leave the QR field blank.":previewNote;
 const planning={objective,industry:industryName,audience,screenIds:initial?.planning?.screenIds??[],budgetPaise:initial?.planning?.budgetPaise??null,slotDurationSeconds:slotDuration,slotSelection:{...locationRequest,mode,value},...(normalizedQr?{qrDestinationUrl:normalizedQr}:{}),...(pendingSelected&&!creativeId?{pendingMediaAssetId:pendingSelected}:{})};
 const fields={creativeId:creativeId||null,title:title.trim(),startDate,endDate,weekdays:days,timeWindow:{start:displayStart,end:displayEnd},planning};
 const key=JSON.stringify(fields);
 const completed=[!!title.trim()&&industryValid,!!format,!!chosen,locationReady,!previewNote];
 const listedRate=slotDuration&&targetKind==="single"?selectedArea?.rates?.[slotDuration]:undefined;
 const requestedSlots=amountValid?(mode==="slots"?value:listedRate?Math.floor(Math.floor(value/(mode==="weekly"?7:1))/listedRate):null):null;
 const checkoutOpen=checkoutKey===key&&saved?.key===key;
 const creativeHoldIssue=!creativeId&&!pendingSelected?"Upload a creative or choose a private upload from your library before checking out.":"";
 const checkoutIssue=draftIssue||(!currentPreview||previewError?"Wait for an up-to-date slot estimate.":currentPreview.slotsPerDay===0?"No slots are available for this plan.":"");
 React.useEffect(()=>{
  if(!previewKey)return;
  let active=true;
  let controller:AbortController|null=null;
  function refresh(){
   if(!active||controller||document.hidden)return;
   const next=new AbortController();
   controller=next;
   setRequestingKey(previewKey);
   void api<SlotPreview>("/campaign-slots/preview",{method:"POST",csrfToken:session.csrfToken,body:JSON.parse(previewKey),signal:next.signal})
    .then(data=>{if(active)setSlotPreview({key:previewKey,data,error:""});})
    .catch(e=>{if(active&&!next.signal.aborted)setSlotPreview({key:previewKey,data:null,error:message(e)});})
    .finally(()=>{if(active&&controller===next){controller=null;setRequestingKey(current=>current===previewKey?"":current);}});
  }
  const timer=window.setTimeout(refresh,400);
  const polling=window.setInterval(refresh,15_000);
  document.addEventListener("visibilitychange",refresh);
  return()=>{active=false;controller?.abort();window.clearTimeout(timer);window.clearInterval(polling);document.removeEventListener("visibilitychange",refresh);};
 },[previewKey,previewVersion,session.csrfToken]);
 React.useEffect(()=>{
  if(!checkoutOpen)return;
  checkoutAnchor.current?.focus({preventScroll:true});
  checkoutAnchor.current?.scrollIntoView({block:"start"});
 },[checkoutOpen]);
 async function save(destination:"draft"|"checkout"){
  setAttempted(true);setError("");
  if(!business||saving.current)return;
  const invalid=destination==="checkout"?checkoutIssue:draftIssue;
  if(invalid){observe(!title.trim()||!industryValid?"details":!chosen?"creative":!locationReady?"locations":"schedule","validation");return;}
  saving.current=true;setBusy(true);
  try{
   let campaign=saved?.campaign??initial;
   if(!campaign){
    campaign=await api<Campaign>("/campaigns",{method:"POST",csrfToken:session.csrfToken,idempotencyKey:idem("draft:"+key),body:{businessId:business.id,...fields}});
   }else if(saved?.key!==key){
    campaign=await api<Campaign>("/campaigns/"+campaign.id,{method:"PATCH",csrfToken:session.csrfToken,body:{expectedRevision:campaign.revision,...fields}});
   }
   setSaved({campaign,key});
   observe("saved");
   if(destination==="checkout")setCheckoutKey(key);
   else router.push("/advertiser/campaigns/"+campaign.id);
  }catch(e){setError(message(e));observe("schedule","save_failed");}
  finally{saving.current=false;setBusy(false);}
 }
 if(!business)return <Notice kind="warning">Register a business in <Link className="font-bold underline" href="/advertiser/settings">Profile &amp; settings</Link> before creating campaigns.</Notice>;
 return <div className="bma-ref-wizard-layout bma-builder-v7">
  <div className="bma-ref-wizard-main">
   <div className="bma-builder-hero"><div><small>BLINKMYAD / CAMPAIGN WORKSPACE</small><h2>{initial?"Edit saved draft":"Make your next move visible."}</h2><p>{initial?"Update this campaign and save it, or continue to BMA checkout.":"Build your brief, select a placement, and prepare your campaign for review."}</p></div><div className="bma-builder-progress"><strong>{completed.filter(Boolean).length}/5</strong><span>sections prepared</span><progress max={5} value={completed.filter(Boolean).length} aria-label="Campaign preparation progress"/></div></div>
   <nav aria-label="Campaign creation sections" className="bma-ref-stepper">
    {[
     {label:"Campaign details",href:"#campaign-details"},
     {label:"Ad format",href:"#campaign-formats"},
     {label:"Creative",href:"#campaign-creative"},
     {label:"Locations & screens",href:"#campaign-locations"},
     {label:"Schedule & checkout",href:"#campaign-schedule"}
    ].map((step,i)=><React.Fragment key={step.href}>{i>0&&<span className="bma-ref-step-line"/>}<a href={step.href} onClick={()=>observe(trackedSections[i]!)} className="bma-ref-step" data-complete={completed[i]?"true":undefined} style={{textDecoration:"none"}}><b>{completed[i]?<Check size={14}/>:i+1}</b>{step.label}</a></React.Fragment>)}
   </nav>
   <Section onEnter={observe} number={1} id="campaign-details" title="Campaign Details" description="Name your campaign and choose a format for your advertising creative.">
    <div className="bma-ref-form-grid">
     <label>Campaign name *<input required maxLength={180} value={title} onChange={e=>setTitle(e.target.value)} placeholder="e.g. Winter brand campaign"/></label>
     <label>Campaign goal<select value={objective} onChange={e=>setObjective(e.target.value as CampaignPlanning["objective"])} aria-label="Campaign goal">{Object.entries(campaignGoals).map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
     <label>Industry<select value={industry.option} onChange={e=>setIndustry(old=>({...old,option:e.target.value}))}>
      <option value="">Select an industry (optional)</option>
      {campaignIndustryGroups.map(([group,industries])=><optgroup key={group} label={group}>{industries.map(name=><option key={name} value={name}>{name}</option>)}</optgroup>)}
      <option value={customCampaignIndustry}>Other (type your own)</option>
     </select></label>
     {industry.option===customCampaignIndustry&&<label>Custom industry <span aria-hidden="true">*</span><input required maxLength={100} value={industry.custom} onChange={e=>setIndustry(old=>({...old,custom:e.target.value}))} placeholder="Enter your industry"/></label>}
     <label>Target audience<select value={audience} onChange={e=>setAudience(e.target.value as CampaignPlanning["audience"])} aria-label="Audience">{Object.entries(campaignAudiences).map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
    </div>
    <p className="bma-ref-footnote" style={{marginTop:11}}>The campaign brief is saved with your draft. Audience preferences describe your intent; demographic targeting is not connected.</p>
   </Section>
   <Section onEnter={observe} number={2} id="campaign-formats" title="Choose Ad Format" description="Explore the full catalogue. Only Bike Bag is selectable during the pilot.">
    <div className="bma-ref-format-grid">{advertiserPlacementCatalogue.map(item=>{
     const canSelect=item.id===placement;
     return <button type="button" key={item.id} disabled={!canSelect} aria-label={item.name}
      aria-describedby={"campaign-format-status-"+item.id} aria-pressed={canSelect}
      data-selected={canSelect?"true":undefined} className="bma-ref-format-card"
      onClick={()=>document.getElementById("campaign-creative")?.scrollIntoView({behavior:"smooth",block:"start"})}>
      <Image src={item.image} width={768} height={256} alt=""/>
      <span className="bma-ref-format-check" aria-hidden="true">{canSelect?<Check size={14}/>:<LockKeyhole size={13}/>}</span>
      <strong>{item.name}</strong><small>{item.description}</small>
      <small className="bma-ref-format-availability" id={"campaign-format-status-"+item.id}>{canSelect?"Selected for your campaign":"Not available for new campaigns"}</small>
     </button>;
    })}</div>
    <p className="bma-ref-footnote" style={{marginTop:12}}>Illustrations are placement concepts. Actual screen availability is checked separately.</p>
   </Section>
   <Section onEnter={observe} number={3} id="campaign-creative" title="Upload or Select Creative" description="Bike Bag screens play vertical 9:16 videos. Upload an MP4 or pick one from your Creative Library.">
    <fieldset className="bma-slot-booker-fieldset">
     <legend>Ad duration *</legend>
     <p>Choose your playback length before uploading or selecting a creative.</p>
     <div className="bma-slot-booker-options">{([10,15,30] as const).map(seconds=><label key={seconds} data-selected={slotDuration===seconds}>
      <input type="radio" name="slotDuration" checked={slotDuration===seconds} onChange={()=>{setSlotDuration(seconds);}}/>
      <span><strong>{seconds} seconds</strong><small>{seconds===10?"Short spot":seconds===15?"Standard spot":"Extended spot"}</small></span>
     </label>)}</div>
    </fieldset>
    {slotDuration===null?<p className="bma-ref-footnote">Choose an ad duration to open the creative picker.</p>:<>
    <BuilderUpload key={placement+slotDuration} slotDuration={slotDuration} businessId={business.id} csrfToken={session.csrfToken} placement={placement} onUploadFailed={()=>observe("creative","upload_failed")} onUploaded={asset=>{setCreativeTouched(true);setPendingSelected(asset.id);pendingUploads.refresh();}} onCreated={creative=>{setCreativeTouched(true);setUploaded(creative);setSelection(creative);setPendingSelected(null);creatives.refresh();pendingUploads.refresh();}}/>
    <section className="bma-saved-picker" aria-labelledby="saved-creative-heading">
     <header className="bma-saved-picker__header">
      <div className="bma-saved-picker__intro">
       <span className="bma-saved-picker__icon"><FolderOpen size={19} aria-hidden="true"/></span>
       <div><h3 id="saved-creative-heading">Saved creatives</h3><p>Reuse a Bike Bag creative without uploading it again.</p></div>
      </div>
      <Link href="/advertiser/creatives" className="bma-saved-picker__link">Open Creative Library <ArrowRight size={15} aria-hidden="true"/></Link>
     </header>
     <div className="bma-saved-picker__search" role="search" aria-label="Saved creatives">
      <Search size={18} aria-hidden="true"/>
      <input type="search" value={creativeSearch} maxLength={100} onChange={e=>setCreativeSearch(e.target.value)} aria-label="Search Creative Library" placeholder="Search by creative name"/>
      {creativeSearch&&<button type="button" aria-label="Clear creative search" onClick={()=>setCreativeSearch("")}><X size={17} aria-hidden="true"/></button>}
     </div>
     {linkedId&&!linkedCreative&&linked?.id===linkedId&&<p className="bma-saved-picker__message" role="status">That creative isn’t available for reuse here. Choose another saved file.</p>}
     {creatives.error?<div className="bma-saved-picker__message"><p role="alert">{creatives.error}</p><button type="button" className="bma-saved-picker__link" onClick={creatives.refresh}>Retry loading creatives</button></div>:
      creatives.busy?<p className="bma-saved-picker__message" role="status">Loading saved creatives…</p>:
      matching.length?<fieldset className="bma-saved-picker__results">
       <legend className="sr-only">Choose a Bike Bag creative</legend>
       {matching.map(c=>{
        const durationIssue=savedCreativeError(c,slotDuration);
        const unavailable=c.approval==="rejected"?"Upload a revised file.":durationIssue;
        const isVideo=c.media?.processedMimeType==="video/mp4";
        const typeLabel=isVideo?"Video":c.media?.processedMimeType?.startsWith("image/")?"Image":"Creative";
        const details=[typeLabel,isVideo&&c.media?.durationMs?new Intl.NumberFormat("en-IN",{maximumFractionDigits:3}).format(c.media.durationMs/1000)+"s":null].filter(Boolean).join(" · ");
        const isSelected=creativeId===c.id;
        const review=c.approval==="approved"?"Approved":c.approval==="rejected"?"Rejected":"Awaiting approval";
        return <label className="bma-saved-picker__choice" key={c.id} data-disabled={!!unavailable} data-selected={isSelected}>
         <input type="radio" name="creative" value={c.id} checked={isSelected} disabled={!!unavailable} onChange={()=>{setCreativeTouched(true);setPendingSelected(null);setSelection(c);}}/>
         <span className="bma-saved-picker__file">{isVideo?<Film size={17} aria-hidden="true"/>:<FileImage size={17} aria-hidden="true"/>}</span>
         <span className="bma-saved-picker__details"><strong>{c.title}</strong><small>{details}{unavailable?" · "+unavailable:""}</small></span>
         <span className="bma-saved-picker__badge" data-state={isSelected?"selected":c.approval}>{isSelected?"Selected":review}</span>
        </label>;
       })}
      </fieldset>:<div className="bma-saved-picker__empty">
       <span className="bma-saved-picker__file">{creativeQuery?<Search size={18} aria-hidden="true"/>:<FileImage size={18} aria-hidden="true"/>}</span>
       <div><strong>{creativeQuery?"No matching creatives":"No saved creatives yet"}</strong><p>{creativeQuery?"Try a different name or clear the search.":"Upload a vertical Bike Bag video above to start your library."}</p></div>
      </div>}
     {(availableUploads.length>0||pendingSelected)&&<fieldset className="bma-saved-picker__results">
      <legend className="bma-ref-footnote">Private uploads awaiting checks</legend>
      {availableUploads.map(a=><label key={a.id} className="bma-saved-picker__choice" data-selected={pendingSelected===a.id}>
       <input type="radio" name="creative" checked={pendingSelected===a.id} onChange={()=>{setCreativeTouched(true);setPendingSelected(a.id);}}/>
       <span className="bma-saved-picker__file">{a.mimeType==="video/mp4"?<Film size={17} aria-hidden="true"/>:<FileImage size={17} aria-hidden="true"/>}</span>
       <span className="bma-saved-picker__details"><strong>{a.mimeType==="video/mp4"?"Private video upload":"Private image upload"}</strong><small>{a.uploadedAt?new Intl.DateTimeFormat("en-IN",{dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Kolkata"}).format(new Date(a.uploadedAt)):"Received privately"}</small></span>
       <span className="bma-saved-picker__badge" data-state={pendingSelected===a.id?"selected":a.state}>{pendingSelected===a.id?"Selected":"Pending checks"}</span>
      </label>)}
      {pendingSelected&&!availableUploads.some(a=>a.id===pendingSelected)&&<p className="bma-saved-picker__message">Private upload selected. Checkout rechecks that the upload is still available.</p>}
      {pendingSelected&&<button type="button" className="bma-saved-picker__link" onClick={()=>{setCreativeTouched(true);setPendingSelected(null);setSelection(null);}}>Remove pending upload from this plan</button>}
     </fieldset>}
     {(creatives.hasPrevious||creatives.next)&&<div className="bma-saved-picker__pages" aria-label="Saved creative pages">
      <button type="button" className="bma-saved-picker__link" disabled={!creatives.hasPrevious||creatives.busy} onClick={creatives.first}>First page</button>
      <button type="button" className="bma-saved-picker__link" disabled={!creatives.next||creatives.busy} onClick={creatives.more}>Next page <ArrowRight size={15} aria-hidden="true"/></button>
     </div>}
    </section>
    </>}
    <CampaignQrField value={qrDestination} onChange={setQrDestination}/>
    <div className="bma-ref-step-actions"><button type="button" className="bma-ref-btn-light" onClick={()=>{observe("locations");document.getElementById("campaign-locations")?.scrollIntoView({behavior:"smooth",block:"start"});}}>Continue to schedule <ArrowRight size={14} aria-hidden="true"/></button></div>
   </Section>
   <Section onEnter={observe} number={4} id="campaign-locations" title="Select Location" description="Choose where your ad can run. BlinkMyAd assigns eligible screens automatically.">
    <label className="bma-ref-form-grid">Coverage<select value={targetKind} onChange={e=>{setTargetKind(e.target.value as typeof targetKind);setTargetIds([]);}}>
     <option value="single">One area</option><option value="areas">Multiple areas</option><option value="cities">Whole city or multiple cities</option>
     <option value="states">Whole state or multiple states</option><option value="india">All India</option>
    </select></label>
    {targetKind==="single"?<div className="bma-ref-form-grid bma-slot-booker-geography">
     <label>State<select value={selectedState?.id??""} onChange={e=>{setStateId(e.target.value);setCityId("");setAreaId("");}}><option value="">Select a state</option>{states.map(s=><option key={s.id} value={s.id}>{s.name} ({count(s.screenCount)})</option>)}</select></label>
     <label>City<select value={selectedCity?.id??""} disabled={!selectedState} onChange={e=>{setCityId(e.target.value);setAreaId("");}}><option value="">Select a city</option>{selectedState?.cities.map(c=><option key={c.id} value={c.id}>{c.name} ({count(c.screenCount)})</option>)}</select></label>
     <label>Area<select value={areaId} disabled={!selectedCity} onChange={e=>setAreaId(e.target.value)}><option value="">Select an area</option>{selectedCity?.areas.map(a=><option key={a.id} value={a.id}>{a.name} ({count(a.screenCount)})</option>)}</select></label>
    </div>:targetKind==="india"?<p className="bma-ref-footnote">All published Indian markets with eligible inventory and a configured rate are included in the estimate.</p>:
     <><div className="bma-ref-form-grid bma-slot-booker-geography">
      {targetKind==="areas"&&<>
       <label>State<select value={selectedState?.id??""} onChange={e=>{setStateId(e.target.value);setCityId("");}}><option value="">Select a state</option>{states.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
       <label>City<select value={selectedCity?.id??""} disabled={!selectedState} onChange={e=>setCityId(e.target.value)}><option value="">Select a city</option>{selectedState?.cities.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      </>}
      <label>{targetKind==="areas"?"Add area":targetKind==="cities"?"Add whole city":"Add whole state"}<select value="" onChange={e=>addTarget(e.target.value)}>
       <option value="">Choose location</option>
       {(targetKind==="areas"?(selectedCity?.areas??[]):targetKind==="cities"?states.flatMap(s=>s.cities):states).map(x=><option key={x.id} value={x.id} disabled={targetIds.includes(x.id)}>{x.name} ({count(x.screenCount)} screens)</option>)}
      </select></label>
     </div>{targetIds.length>0&&<ul aria-label="Selected locations" className="flex flex-wrap gap-2">
      {targetIds.map(id=>{const label=states.find(s=>s.id===id)?.name??states.flatMap(s=>s.cities).find(c=>c.id===id)?.name??
       states.flatMap(s=>s.cities.flatMap(c=>c.areas)).find(a=>a.id===id)?.name??"Unavailable location";
       return <li key={id}><button type="button" className="bma-ref-btn-light" onClick={()=>setTargetIds(ids=>ids.filter(x=>x!==id))} aria-label={"Remove "+label}>{label} ×</button></li>;})}
     </ul>}</>}
    {catalogueBusy&&<p className="bma-ref-footnote">Loading configured areas…</p>}
    {catalogueError&&<Notice kind="error">{catalogueError} <button type="button" className="underline" onClick={()=>setCatalogueVersion(v=>v+1)}>Retry</button></Notice>}
    {!catalogueBusy&&!catalogueError&&!states.length&&<p className="bma-ref-footnote">No Bike Bag booking areas are configured yet.</p>}
    {targetKind==="single"&&selectedArea&&<div className="bma-slot-booker-info"><MapPin aria-hidden="true" size={19}/><div><strong>{selectedArea.name}, {selectedCity?.name}</strong><small>Area population: {selectedArea.population?rangeText(selectedArea.population):"Not available"}</small>
     {selectedArea.dailyVisitBenchmark&&<small>Daily visits / crossings: {selectedArea.dailyVisitBenchmark.min===selectedArea.dailyVisitBenchmark.max?
      "≈"+count(selectedArea.dailyVisitBenchmark.min):rangeText(selectedArea.dailyVisitBenchmark)} · {selectedArea.dailyVisitBenchmark.scope}. {selectedArea.dailyVisitBenchmark.basis}{" "}
      <a className="underline" href={selectedArea.dailyVisitBenchmark.source} target="_blank" rel="noopener noreferrer">Source</a></small>}</div></div>}
   </Section>
   <Section onEnter={observe} number={5} id="campaign-schedule" title="Schedule & Budget" description="Set your flight dates and weekdays, then preview the slots and cost.">
    <div className="bma-ref-form-grid">
     <label>Start date *<input aria-label="First day" type="date" value={startDate} onChange={e=>setStartDate(e.target.value)}/></label>
     <label>End date *<input aria-label="Last day" type="date" value={endDate} onChange={e=>setEndDate(e.target.value)}/></label>
    </div>
    <div className="bma-slot-booker-info"><Clock3 aria-hidden="true" size={19}/><div><strong>09:00–21:00 IST · fixed display schedule</strong><small>Each screen has 10 hours (36,000 seconds) of eligible advertising time per day.</small></div></div>
    <fieldset style={{marginTop:17}}><legend style={{fontSize:12,fontWeight:750}}>Active days *</legend>
     <div style={{display:"flex",flexWrap:"wrap",gap:7,marginTop:8}}>
      {weekdays.map(([label,day])=><label key={day} style={{display:"flex",alignItems:"center",gap:5,fontSize:11,padding:"7px 9px",border:"1px solid #d7e4f5",borderRadius:6,background:days.includes(day)?"#ecf5ff":"#fff",cursor:"pointer"}}>
       <input type="checkbox" checked={days.includes(day)} onChange={e=>setDays(old=>e.target.checked?[...old,day].sort():old.filter(d=>d!==day))} style={{accentColor:"#096bfb"}}/>{label}
      </label>)}
     </div>
    </fieldset>
    <fieldset className="bma-slot-booker-fieldset">
     <legend>How would you like to plan your slots?</legend>
     <div className="bma-slot-booker-options">{modes.map(option=><label key={option.id} data-selected={mode===option.id}>
      <input type="radio" name="slotBookingMode" value={option.id} checked={mode===option.id} onChange={()=>{setMode(option.id);setAmount(option.id==="daily"?"250":option.id==="weekly"?"1750":"");}}/>
      <span><strong>{option.title}</strong><small>{option.detail}</small></span>
     </label>)}</div>
    </fieldset>
    <div className="bma-ref-form-grid">
     <label>{mode==="slots"?"Slots per active day":mode==="daily"?"Daily budget (₹)":"Weekly budget (₹)"}<input inputMode={mode==="slots"?"numeric":"decimal"} type="number" min={mode==="slots"?1:mode==="daily"?250:1750} step={mode==="slots"?1:".01"} value={amount} onChange={e=>setAmount(e.target.value)} placeholder={mode==="slots"?"Enter slots":mode==="daily"?"Minimum ₹250":"Minimum ₹1,750"}/></label>
     <label>Active campaign days<input readOnly value={activeDays?String(activeDays):"Select dates and days"}/></label>
    </div>
    {requestedSlots!==null&&<p className="bma-ref-footnote">
     {mode==="slots"?<>{count(requestedSlots)} slots requested per active day{listedRate?" · "+bma(requestedSlots*listedRate)+" per day at the listed rate":""}.</>:<>At {bma(listedRate??0)} per slot, your budget buys up to <strong>{count(requestedSlots)} slots per active day</strong>, before checking availability.</>}
    </p>}
    <LiveSlotAvailability areaId={targetKind==="single"?selectedArea?.id??null:null} areaName={targetKind==="single"?selectedArea?.name??null:null} duration={slotDuration} dates={activeDates} requestedSlots={requestedSlots}/>
    <fieldset className="bma-slot-booker-fieldset">
     <legend>Payment option</legend>
     <div className="bma-slot-booker-options bma-slot-booker-payment">
      <label data-selected="true"><input type="radio" name="slotPayment" checked readOnly/><span><strong>BMA credits</strong><small>1 BMA = ₹1</small></span></label>
      <label data-disabled="true"><input type="radio" name="slotPayment" disabled/><span><strong>Rupee funds</strong><small>Not available for slot bookings</small></span></label>
     </div>
    </fieldset>
    <div className="bma-slot-booker-preview" aria-live="polite" id="slot-estimate">
     {previewError&&<Notice kind="error">{previewError}</Notice>}
     {currentPreview?<><div className="bma-slot-booker-preview-heading"><div><small>SERVER ESTIMATE · NOT RESERVED</small><strong>{bma(currentPreview.estimatedTotalPaise)}</strong></div><span>{money(currentPreview.estimatedTotalPaise)} equivalent</span></div>
      <dl><div><dt>Per slot</dt><dd>{currentPreview.unitPricePaise?bma(currentPreview.unitPricePaise):"Varies by area"}</dd></div><div><dt>Slots you get per active day</dt><dd>{count(currentPreview.slotsPerDay)} of {count(currentPreview.maxSlotsPerDay)} available</dd></div><div><dt>Total slots</dt><dd>{count(currentPreview.totalSlots)}</dd></div>{mode==="weekly"&&<div><dt>Slots per 7 active days</dt><dd>{count(currentPreview.slotsPerDay*7)}</dd></div>}<div><dt>Active days</dt><dd>{count(currentPreview.activeDays)}</dd></div></dl>
      {currentPreview.areaAllocations&&<details className="bma-ref-footnote"><summary>{currentPreview.bookedCount} of {currentPreview.selectedCount} published areas in this slot estimate</summary><ul>
       {Object.entries(currentPreview.areaAllocations).map(([id,a])=><li key={id}>{a.areaName}, {a.cityName}: {count(a.slotsPerDay)} slots/day at {bma(a.unitPricePaise)} per slot</li>)}
      </ul></details>}
      <section className="bma-slot-booker-info" aria-label="Views">
       <Megaphone size={19} aria-hidden="true"/><div><strong>Views: {formatViews(currentPreview.potentialReach)}</strong><ViewsInfo planned/></div>
      </section>
      {currentPreview.budgetRemainderPaise!==null&&currentPreview.budgetRemainderPaise>0&&<p>Unused {mode==="weekly"?"weekly":"daily"} budget: {money(currentPreview.budgetRemainderPaise)}.</p>}
      {!currentPreview.funding&&<p>BMA balance could not be checked here. Checkout verifies it before confirming.</p>}
      {currentPreview.funding&&<div className="bma-slot-booker-funding">
       <strong>{wholeBma(currentPreview.funding.availableBma)} available</strong>
       {currentPreview.funding.assessment==="INSUFFICIENT_BMA"&&currentPreview.funding.shortfallBma&&<p>Your BMA balance is {wholeBma(currentPreview.funding.shortfallBma)} below this estimate.</p>}
       {currentPreview.funding.assessment==="ESTIMATE_COVERED"&&<p>Your available BMA covers this estimate.</p>}
       {currentPreview.funding.assessment==="ESTIMATE_NOT_POSITIVE"&&<p>No slots fit this budget at the current rate.</p>}
       {currentPreview.funding.assessment==="NON_WHOLE_BMA_AMOUNT"&&<p>This estimate does not convert to whole BMA credits.</p>}
      </div>}
      {currentPreview.areaAllocations&&<p>{currentPreview.checkout.reason}</p>}
      <p>Availability uses the day with the fewest remaining slots in your selected schedule. This estimate does not reserve slots or charge BMA.</p>
     </>:<p>{previewNote||(previewBusy?"Checking current rates and remaining slots…":"Could not calculate the estimate. Retry below.")}</p>}
    </div>
    <button type="button" className="bma-ref-btn-light" aria-label="Refresh slot estimate" disabled={!!previewNote||previewBusy} onClick={()=>refreshPreview()}><Wallet size={16}/>{previewBusy?"Calculating…":currentPreview?"Refresh slot estimate":"Calculate slot estimate"}</button>
    {attempted&&draftIssue&&<p className="bma-ref-validation" role="alert" style={{marginTop:12}}>{draftIssue}</p>}
    {error&&<p className="bma-ref-error" role="alert" style={{marginTop:12}}>{error}</p>}
    <div style={{display:"flex",gap:10,justifyContent:"flex-end",flexWrap:"wrap",borderTop:"1px solid #edf1f7",paddingTop:17,marginTop:18}}>
     <Link href="/advertiser/campaigns" className="bma-ref-btn-light">Back to campaigns</Link>
     <button type="button" className="bma-ref-btn-primary" onClick={()=>void save("draft")} disabled={busy}><Save size={16}/>{initial?"Save draft changes":"Save campaign draft"}</button>
     <button type="button" className="bma-ref-btn-primary" disabled={busy||!!checkoutIssue||checkoutOpen} onClick={()=>void save("checkout")}><Wallet size={16}/>{busy?"Saving…":creativeHoldIssue?"Preview BMA checkout":"Continue to BMA checkout"}</button>
    </div>
    {!chosen&&!pendingSelected&&<p className="bma-ref-footnote">You can save now and add a creative later.</p>}
    {checkoutIssue&&<p className="bma-ref-footnote">To open checkout: {checkoutIssue}</p>}
    {!checkoutIssue&&creativeHoldIssue&&<p className="bma-ref-footnote">You can review the estimate now. Before checkout: {creativeHoldIssue}</p>}
    {checkoutOpen&&saved&&<div id="campaign-bma-checkout" className="mt-4 scroll-mt-28" ref={checkoutAnchor} tabIndex={-1} aria-label="Campaign BMA checkout">
     <SlotHoldCheckout key={saved.campaign.id+":"+saved.campaign.revision} campaignId={saved.campaign.id} onHoldPlaced={()=>router.push("/advertiser/campaigns/"+saved.campaign.id+"#campaign-checkout")}/>
    </div>}
   </Section>
  </div>
  <aside className="bma-ref-wizard-aside" aria-label="Campaign summary and actions">
   <div id="campaign-summary" onFocus={e=>{if(!e.currentTarget.contains(e.relatedTarget))observe("review");}} className="bma-ref-section bma-ref-summary">
    <h2>Campaign Summary</h2>
    <div className="bma-ref-summary-image"><Image src={format.image} alt={"Advertising format illustration: "+format.name} width={768} height={256}/></div>
    <strong style={{display:"block",marginTop:12,fontSize:13,color:"#172e51",overflowWrap:"anywhere"}}>{title.trim()||"Untitled campaign"}</strong>
    <span style={{fontSize:11,color:"#7086a2"}}>Draft · {business.displayName}</span>
    <div className="bma-ref-summary-list">
     <SummaryItem icon={Megaphone} label="Format" value={format.name}/>
     <SummaryItem icon={FileImage} label="Creative" value={chosen?.title??(pendingSelected?"Private upload · checks pending":"Not selected")}/>
     <SummaryItem icon={MapPin} label="Location" value={targetLabel||"Select a location"}>
      {targetKind==="single"&&selectedArea&&<SummaryAreaRange area={selectedArea}/>}
     </SummaryItem>
     <SummaryItem icon={CalendarDays} label="Campaign dates" value={datesValid?formatDate(startDate)+" – "+formatDate(endDate)+" ("+activeDays+" active days)":"Select dates"}/>
     <SummaryItem icon={Clock3} label="Ad duration" value={slotDuration?slotDuration+" seconds":"Not selected"}/>
     <SummaryItem icon={Wallet} label="Payment option" value="BMA credits"/>
    </div>
    <div className="bma-builder-price"><span>Server slot estimate</span><strong>{currentPreview?bma(currentPreview.estimatedTotalPaise):"Not calculated"}</strong><small>{currentPreview?count(currentPreview.totalSlots)+" slots · "+money(currentPreview.estimatedTotalPaise)+" equivalent":"Set your area, ad duration and schedule to calculate."}</small><p>Not reserved · no charge</p></div>
    <div className="bma-ref-summary-actions">
     <button type="button" className="bma-ref-btn-light" disabled={busy} onClick={()=>void save("draft")}><Save size={16}/> Save draft from summary</button>
     <Link href="/advertiser/creatives" className="bma-ref-btn-light"><ImageUp size={15}/> Manage creatives</Link>
    </div>
   </div>
   <div className="bma-ref-section" style={{padding:15,background:"#f1f7ff"}}>
    <ShieldCheck size={22} color="#0b66ef"/>
    <h3 style={{fontSize:13,fontWeight:800,margin:"8px 0"}}>Review &amp; availability</h3>
    <p style={{fontSize:11,lineHeight:1.7,color:"#647b99"}}>Save a draft to finish later, or review BMA checkout here. A completed private upload can enter checkout before media checks. Submitted campaigns go to Admin review. Approved, paid campaigns are sent to eligible screens during the booked window.</p>
    <Link href="/advertiser/campaigns" className="bma-ref-btn-light" style={{display:"flex",marginTop:8}}>Open saved campaigns <ArrowRight size={14} aria-hidden="true"/></Link>
    <Link href="/advertiser/support" style={{display:"inline-flex",alignItems:"center",gap:6,marginTop:12,color:"#0964e9",fontWeight:800,fontSize:11}}>Contact support <ArrowRight size={13}/></Link>
   </div>
  </aside>
 </div>;
}
