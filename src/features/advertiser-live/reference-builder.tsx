"use client";

import {campaignAudiences,campaignGoals,campaignIndustryGroups,customCampaignIndustry,initialCampaignIndustry} from "@/data/campaign-taxonomy";
import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import {useRouter} from "next/navigation";
import {
  ArrowRight, CalendarDays, Check, Clock3, FileImage,
  ImageUp, LockKeyhole, MapPin, Megaphone, Save, ShieldCheck,
  Wallet
} from "lucide-react";
import {api,newIdempotencyKey} from "@/services/api-client";
import {useAuth,useCollection,formatDate,message,Notice,money,type Creative,type Campaign,type CampaignPlanning} from "./common";
import {useWorkflowProgress,type CampaignStep} from "./workflow-progress";
import { BuilderUpload } from "./builder-upload";
import { advertiserPlacementCatalogue, campaignPlacement } from "./placement-catalogue";

const weekdays=[["Sun",0],["Mon",1],["Tue",2],["Wed",3],["Thu",4],["Fri",5],["Sat",6]] as const;
const trackedSections=["details","formats","creative","locations","schedule"] as const;
function Section({number,title,description,id,children,onEnter}:{number:number;title:string;description:string;id:string;children:React.ReactNode;onEnter:(step:CampaignStep)=>void}){
 return <section id={id} onFocus={e=>{const next=trackedSections[number-1];if(next&&!e.currentTarget.contains(e.relatedTarget))onEnter(next);}} className="bma-ref-section bma-ref-builder-section">
  <div className="bma-ref-builder-title"><b>{number}</b><div><h2>{title}</h2><p>{description}</p></div></div>{children}
 </section>;
}
function SummaryItem({icon:Icon,label,value}:{icon:typeof Megaphone;label:string;value:string}){
 return <div><Icon size={17} aria-hidden="true"/><div><span>{label}</span><strong>{value}</strong></div></div>;
}
type Duration=10|15|30;
type BookingMode="slots"|"daily"|"weekly";
type Area={id:string;name:string;screenCount:number;rates:Partial<Record<Duration,number>>};
type City={id:string;name:string;screenCount:number;areas:Area[]};
type Region={id:string;name:string;screenCount:number;cities:City[]};
type Catalogue={states:Region[];usableSecondsPerScreenDay:number;window:{start:string;end:string;timeZone:string}};
type SlotPreview={screenCount:number;slotDurationSeconds:Duration;unitPricePaise:number;activeDays:number;maxSlotsPerScreenDay:number;maxSlotsPerDay:number;slotsPerDay:number;totalSlots:number;estimatedTotalPaise:number;budgetRemainderPaise:number|null;funding:{availableBma:string;exactEstimateBma:string|null;shortfallBma:string|null;assessment:string;payable:false};bookable:false;checkout:{enabled:false;reason:string}};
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
 if(!duration||creative.media?.processedMimeType!=="video/mp4")return "";
 const length=creative.media.durationMs;
 return length===null||!Number.isFinite(length)||length<=0?"Video length not verified.":length>duration*1000?"Video exceeds the selected slot duration.":"";
}
export function ReferenceCampaignBuilder(){
 const {business}=useAuth();
 return <CampaignBuilderWorkspace key={business?.id??"none"}/>;
}
function CampaignBuilderWorkspace(){
 const router=useRouter();
 const {session,business}=useAuth();
 const observe=useWorkflowProgress("campaign",session.csrfToken);
 const hasBusiness=Boolean(business);
 React.useEffect(()=>{if(hasBusiness)observe("details");},[hasBusiness,observe]);
 const creatives=useCollection<Creative>(business?"/creatives?limit=100&businessId="+business.id:null);
 const [title,setTitle]=React.useState("");
 const [objective,setObjective]=React.useState<CampaignPlanning["objective"]>("awareness");
 const [industry,setIndustry]=React.useState(()=>initialCampaignIndustry(business?.industry));
 const [audience,setAudience]=React.useState<CampaignPlanning["audience"]>("general");
 const [stateId,setStateId]=React.useState("");
 const [cityId,setCityId]=React.useState("");
 const [areaId,setAreaId]=React.useState("");
 const [mode,setMode]=React.useState<BookingMode>("slots");
 const [amount,setAmount]=React.useState("");
 const [slotDuration,setSlotDuration]=React.useState<Duration|null>(null);
 const [saved,setSaved]=React.useState<{campaign:Campaign;key:string}|null>(null);
 const [uploaded,setUploaded]=React.useState<Creative|null>(null);
 const keys=React.useRef(new Map<string,string>());
 function idem(key:string){let id=keys.current.get(key);if(!id){id=newIdempotencyKey();keys.current.set(key,id);}return id;}
 const placement=campaignPlacement;
 const [creativeId,setCreativeId]=React.useState("");
 const [startDate,setStartDate]=React.useState("");
 const [endDate,setEndDate]=React.useState("");
 const [days,setDays]=React.useState<number[]>([0,1,2,3,4,5,6]);
 const [busy,setBusy]=React.useState(false);
 const [error,setError]=React.useState("");
 const [attempted,setAttempted]=React.useState(false);
 const matching=creatives.rows.filter(c=>c.placement===placement);
 if(uploaded?.placement===placement&&!matching.some(c=>c.id===uploaded.id))matching.unshift(uploaded);
 const chosen=matching.find(c=>c.id===creativeId&&!savedCreativeError(c,slotDuration));
 const format=advertiserPlacementCatalogue[0];
 const datesValid=/^\d{4}-\d{2}-\d{2}$/.test(startDate)&&/^\d{4}-\d{2}-\d{2}$/.test(endDate)&&startDate<=endDate;
 const duration=datesValid?Math.round((Date.parse(endDate+"T00:00:00Z")-Date.parse(startDate+"T00:00:00Z"))/86400000)+1:0;
 const activeDays=datesValid&&duration<=60?Array.from({length:Math.max(0,duration)},(_,i)=>new Date(Date.parse(startDate+"T00:00:00Z")+i*86400000).getUTCDay()).filter(d=>days.includes(d)).length:0;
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
 const selectedState=states.find(state=>state.id===stateId);
 const selectedCity=selectedState?.cities.find(city=>city.id===cityId);
 const selectedArea=selectedCity?.areas.find(area=>area.id===areaId);
 const [slotPreview,setSlotPreview]=React.useState<{key:string;data:SlotPreview|null;error:string}|null>(null);
 const [previewBusy,setPreviewBusy]=React.useState(false);
 const numericAmount=Number(amount);
 const value=mode==="slots"?numericAmount:Math.round(numericAmount*100);
 const amountValid=(mode==="slots"?/^\d+$/:/^\d+(?:\.\d{1,2})?$/).test(amount)&&Number.isSafeInteger(value)&&value<=100_000_000_000&&value>=(mode==="slots"?1:mode==="daily"?25000:175000);
 const industryName=industry.option===customCampaignIndustry?industry.custom.trim():industry.option;
 const industryValid=industry.option!==customCampaignIndustry||Boolean(industryName);
 const previewNote=!slotDuration?"Choose 10, 15 or 30 seconds.":!selectedArea?"Select a state, city and area.":!datesValid?"Choose a valid start and end date.":duration>60?"Campaigns must last no more than 60 days.":!activeDays?"Select weekdays that occur in the campaign dates.":!amountValid?(mode==="slots"?"Enter a whole number of slots.":mode==="daily"?"Enter a daily budget of at least ₹250.":"Enter a weekly budget of at least ₹1,750."):"";
 const previewBody={businessId:business?.id,areaId,durationSeconds:slotDuration,mode,value,startDate,endDate,weekdays:days};
 const previewKey=JSON.stringify(previewBody);
 const currentPreview=slotPreview?.key===previewKey?slotPreview.data:null;
 const previewError=slotPreview?.key===previewKey?slotPreview.error:"";
 const note=!title.trim()?"Enter a campaign name.":!industryValid?"Enter your custom industry.":!slotDuration?previewNote:!chosen?"Select a creative matching your ad duration.":previewNote;
 const planning={objective,industry:industryName,audience,screenIds:[],budgetPaise:null,slotDurationSeconds:slotDuration,slotSelection:{areaId,mode,value}};
 const fields={creativeId,title:title.trim(),startDate,endDate,weekdays:days,timeWindow:{start:displayStart,end:displayEnd},planning};
 const key=JSON.stringify(fields);
 const completed=[!!title.trim()&&industryValid,!!format,!!chosen,!!selectedArea,!previewNote];
 async function calculate(){
  if(!business||previewBusy||previewNote)return;
  setPreviewBusy(true);
  setSlotPreview(null);
  try{
   const data=await api<SlotPreview>("/campaign-slots/preview",{method:"POST",csrfToken:session.csrfToken,body:previewBody});
   setSlotPreview({key:previewKey,data,error:""});
   observe("review");
  }catch(e){setSlotPreview({key:previewKey,data:null,error:message(e)});observe("review","quote_failed");}
  finally{setPreviewBusy(false);}
 }
 async function save(action:"draft"|"review"="draft"){
  setAttempted(true);setError("");
  if(!business||busy)return;
  if(note){observe(!title.trim()||!industryValid?"details":!chosen?"creative":!selectedArea?"locations":"schedule","validation");return;}
  if(action==="review"&&(!currentPreview||currentPreview.totalSlots<1)){setError("Calculate an estimate with at least one slot before submitting for review.");observe("schedule","validation");return;}
  if(action==="review"&&chosen?.approval!=="approved"){setError("The creative must be approved before submitting for review.");observe("creative","validation");return;}
  setBusy(true);
  let failure:"save_failed"|"submit_failed"="save_failed";
  try{
   let campaign=saved?.campaign;
   if(!campaign){
    campaign=await api<Campaign>("/campaigns",{method:"POST",csrfToken:session.csrfToken,idempotencyKey:idem("draft:"+key),body:{businessId:business.id,...fields}});
   }else if(saved?.key!==key){
    campaign=await api<Campaign>("/campaigns/"+campaign.id,{method:"PATCH",csrfToken:session.csrfToken,body:{expectedRevision:campaign.revision,...fields}});
   }
   setSaved({campaign,key});
   if(action==="review"){failure="submit_failed";await api("/campaigns/"+campaign.id+"/submit",{method:"POST",csrfToken:session.csrfToken,idempotencyKey:idem("review:"+campaign.id+":"+key),body:{}});}
   observe("saved");
   router.push("/advertiser/campaigns/"+campaign.id);
  }catch(e){setError(message(e));observe(action==="draft"?"schedule":"review",failure);}
  finally{setBusy(false);}
 }
 if(!business)return <Notice kind="warning">Register a business in <Link className="font-bold underline" href="/advertiser/settings">Profile &amp; settings</Link> before creating campaigns.</Notice>;
 return <div className="bma-ref-wizard-layout bma-builder-v7">
  <div className="bma-ref-wizard-main">
   <div className="bma-builder-hero"><div><small>BLINKMYAD / CAMPAIGN WORKSPACE</small><h2>Make your next move visible.</h2><p>Build your brief, select a placement, and prepare your campaign for review.</p></div><div className="bma-builder-progress"><strong>{completed.filter(Boolean).length}/5</strong><span>sections prepared</span><progress max={5} value={completed.filter(Boolean).length} aria-label="Campaign preparation progress"/></div></div>
   <nav aria-label="Campaign creation sections" className="bma-ref-stepper">
    {[
     {label:"Campaign details",href:"#campaign-details"},
     {label:"Ad format",href:"#campaign-formats"},
     {label:"Creative",href:"#campaign-creative"},
     {label:"Locations & screens",href:"#campaign-locations"},
     {label:"Schedule & review",href:"#campaign-schedule"}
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
   <Section onEnter={observe} number={3} id="campaign-creative" title="Upload or Select Creative" description="Use an existing image or video for the selected format, or visit your creative library to upload media.">
    <fieldset className="bma-slot-booker-fieldset">
     <legend>Ad duration *</legend>
     <p>Choose your playback length before uploading or selecting a creative.</p>
     <div className="bma-slot-booker-options">{([10,15,30] as const).map(seconds=><label key={seconds} data-selected={slotDuration===seconds}>
      <input type="radio" name="slotDuration" checked={slotDuration===seconds} onChange={()=>{setSlotDuration(seconds);setCreativeId("");}}/>
      <span><strong>{seconds} seconds</strong><small>{seconds===10?"Short spot":seconds===15?"Standard spot":"Extended spot"}</small></span>
     </label>)}</div>
    </fieldset>
    {slotDuration===null?<p className="bma-ref-footnote">Choose an ad duration to open the creative picker.</p>:<>
    <BuilderUpload key={placement+slotDuration} slotDuration={slotDuration} businessId={business.id} csrfToken={session.csrfToken} placement={placement} onUploadFailed={()=>observe("creative","upload_failed")} onCreated={creative=>{setUploaded(creative);setCreativeId(creative.id);creatives.refresh();}}/>
    {creatives.error&&<p className="bma-ref-error" role="alert" style={{marginTop:12}}>{creatives.error}</p>}
    {creatives.busy?<p className="bma-ref-footnote" style={{marginTop:14}}>Loading saved creatives…</p>:
     matching.length?<fieldset style={{marginTop:14}}><legend style={{fontSize:12,fontWeight:800}}>Choose a {format.name.toLowerCase()} creative *</legend>
      <div className="bma-ref-creative-list">{matching.map(c=>{const durationIssue=savedCreativeError(c,slotDuration);return <label className="bma-ref-creative-choice" key={c.id}>
       <input type="radio" name="creative" value={c.id} checked={creativeId===c.id} disabled={!!durationIssue} onChange={()=>setCreativeId(c.id)}/>
       <span><strong>{c.title}</strong><small>{durationIssue||"Review status: "+c.approval.replaceAll("_"," ")}</small></span>
       {c.approval==="approved"&&<ShieldCheck size={17} color="#169d66" aria-label="Approved"/>}
      </label>;})}</div>
     </fieldset>:<p className="bma-ref-footnote" style={{marginTop:13}}>No saved creatives for this format yet. Use the secure uploader above.</p>}
    </>}
    <div className="bma-ref-step-actions"><button type="button" className="bma-ref-btn-light" onClick={()=>{observe("locations");document.getElementById("campaign-locations")?.scrollIntoView({behavior:"smooth",block:"start"});}}>Continue to schedule <ArrowRight size={14} aria-hidden="true"/></button></div>
   </Section>
   <Section onEnter={observe} number={4} id="campaign-locations" title="Select Location & Screens" description="Choose your state, city and area to see configured Bike Bag screens.">
    <div className="bma-ref-form-grid bma-slot-booker-geography">
     <label>State<select value={stateId} onChange={e=>{setStateId(e.target.value);setCityId("");setAreaId("");}}><option value="">Select a state</option>{states.map(s=><option key={s.id} value={s.id}>{s.name} ({count(s.screenCount)})</option>)}</select></label>
     <label>City<select value={cityId} disabled={!selectedState} onChange={e=>{setCityId(e.target.value);setAreaId("");}}><option value="">Select a city</option>{selectedState?.cities.map(c=><option key={c.id} value={c.id}>{c.name} ({count(c.screenCount)})</option>)}</select></label>
     <label>Area<select value={areaId} disabled={!selectedCity} onChange={e=>setAreaId(e.target.value)}><option value="">Select an area</option>{selectedCity?.areas.map(a=><option key={a.id} value={a.id}>{a.name} ({count(a.screenCount)})</option>)}</select></label>
    </div>
    {catalogueBusy&&<p className="bma-ref-footnote">Loading configured areas…</p>}
    {catalogueError&&<Notice kind="error">{catalogueError} <button type="button" className="underline" onClick={()=>setCatalogueVersion(v=>v+1)}>Retry</button></Notice>}
    {!catalogueBusy&&!catalogueError&&!states.length&&<p className="bma-ref-footnote">No Bike Bag booking areas are configured yet.</p>}
    {selectedArea&&<div className="bma-slot-booker-info"><MapPin aria-hidden="true" size={19}/><div><strong>{count(selectedArea.screenCount)} configured Bike Bag {selectedArea.screenCount===1?"screen":"screens"}</strong><small>{selectedArea.name}, {selectedCity?.name}. Availability depends on your dates and play plan.</small></div></div>}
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
      <input type="radio" name="slotBookingMode" value={option.id} checked={mode===option.id} onChange={()=>{setMode(option.id);setAmount("");}}/>
      <span><strong>{option.title}</strong><small>{option.detail}</small></span>
     </label>)}</div>
    </fieldset>
    <div className="bma-ref-form-grid">
     <label>{mode==="slots"?"Slots per active day":mode==="daily"?"Daily budget (₹)":"Weekly budget (₹)"}<input inputMode={mode==="slots"?"numeric":"decimal"} type="number" min={mode==="slots"?1:mode==="daily"?250:1750} step={mode==="slots"?1:".01"} value={amount} onChange={e=>setAmount(e.target.value)} placeholder={mode==="slots"?"Enter slots":mode==="daily"?"Minimum ₹250":"Minimum ₹1,750"}/></label>
     <label>Active campaign days<input readOnly value={activeDays?String(activeDays):"Select dates and days"}/></label>
    </div>
    <fieldset className="bma-slot-booker-fieldset">
     <legend>Payment option</legend>
     <div className="bma-slot-booker-options bma-slot-booker-payment">
      <label data-selected="true"><input type="radio" name="slotPayment" checked readOnly/><span><strong>BMA credits</strong><small>1 BMA = ₹1</small></span></label>
      <label data-disabled="true"><input type="radio" name="slotPayment" disabled/><span><strong>Rupee funds</strong><small>Not available for slot bookings</small></span></label>
     </div>
    </fieldset>
    <div className="bma-slot-booker-preview" aria-live="polite">
     {previewError&&<Notice kind="error">{previewError}</Notice>}
     {currentPreview?<><div className="bma-slot-booker-preview-heading"><div><small>SERVER ESTIMATE · NOT RESERVED</small><strong>{bma(currentPreview.estimatedTotalPaise)}</strong></div><span>{money(currentPreview.estimatedTotalPaise)} equivalent</span></div>
      <dl><div><dt>Per slot</dt><dd>{bma(currentPreview.unitPricePaise)}</dd></div><div><dt>Slots per active day</dt><dd>{count(currentPreview.slotsPerDay)}</dd></div><div><dt>Total slots</dt><dd>{count(currentPreview.totalSlots)}</dd></div>{mode==="weekly"&&<div><dt>Slots per 7 active days</dt><dd>{count(currentPreview.slotsPerDay*7)}</dd></div>}<div><dt>Configured screens</dt><dd>{count(currentPreview.screenCount)}</dd></div><div><dt>Active days</dt><dd>{count(currentPreview.activeDays)}</dd></div><div><dt>Capacity per screen / day</dt><dd>{count(currentPreview.maxSlotsPerScreenDay)} slots</dd></div></dl>
      {currentPreview.budgetRemainderPaise!==null&&currentPreview.budgetRemainderPaise>0&&<p>Unused {mode==="weekly"?"weekly":"daily"} budget: {money(currentPreview.budgetRemainderPaise)}.</p>}
      {currentPreview.funding&&<div className="bma-slot-booker-funding">
       <strong>{wholeBma(currentPreview.funding.availableBma)} available</strong>
       {currentPreview.funding.assessment==="INSUFFICIENT_BMA"&&currentPreview.funding.shortfallBma&&<p>Your BMA balance is {wholeBma(currentPreview.funding.shortfallBma)} below this estimate.</p>}
       {currentPreview.funding.assessment==="ESTIMATE_COVERED"&&<p>Your available BMA covers this estimate.</p>}
       {currentPreview.funding.assessment==="ESTIMATE_NOT_POSITIVE"&&<p>No slots fit this budget at the current rate.</p>}
       {currentPreview.funding.assessment==="NON_WHOLE_BMA_AMOUNT"&&<p>This estimate does not convert to whole BMA credits.</p>}
      </div>}
      <p>This is an estimate, not a booking or a charge. {currentPreview.checkout.reason}</p>
     </>:<p>{previewNote||"Calculate to see the latest configured rates and slot totals."}</p>}
    </div>
    <button type="button" className="bma-ref-btn-light" disabled={previewBusy||!!previewNote} onClick={()=>void calculate()}><Wallet size={16}/>{previewBusy?"Calculating…":currentPreview?"Refresh slot estimate":"Calculate slot estimate"}</button>
    {attempted&&note&&<p className="bma-ref-validation" role="alert" style={{marginTop:12}}>{note}</p>}
    {error&&<p className="bma-ref-error" role="alert" style={{marginTop:12}}>{error}</p>}
    <div style={{display:"flex",gap:10,justifyContent:"flex-end",flexWrap:"wrap",borderTop:"1px solid #edf1f7",paddingTop:17,marginTop:18}}>
     <Link href="/advertiser/campaigns" className="bma-ref-btn-light">Back to campaigns</Link>
     <button type="button" className="bma-ref-btn-primary" onClick={()=>void save()} disabled={busy}><Save size={16}/>{busy?"Saving…":"Save campaign draft"}</button>
    </div>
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
     <SummaryItem icon={FileImage} label="Creative" value={chosen?.title??"Not selected"}/>
     <SummaryItem icon={MapPin} label="Location" value={selectedArea&&selectedCity?selectedArea.name+" · "+selectedCity.name:"Select an area"}/>
     <SummaryItem icon={CalendarDays} label="Campaign dates" value={datesValid?formatDate(startDate)+" – "+formatDate(endDate)+" ("+activeDays+" active days)":"Select dates"}/>
     <SummaryItem icon={Clock3} label="Ad duration" value={slotDuration?slotDuration+" seconds":"Not selected"}/>
     <SummaryItem icon={Wallet} label="Payment option" value="BMA credits"/>
    </div>
    <div className="bma-builder-price"><span>Server slot estimate</span><strong>{currentPreview?bma(currentPreview.estimatedTotalPaise):"Not calculated"}</strong><small>{currentPreview?count(currentPreview.totalSlots)+" slots · "+money(currentPreview.estimatedTotalPaise)+" equivalent":"Set your area, ad duration and schedule to calculate."}</small><p>Not reserved · no charge</p></div>
    <div className="bma-ref-summary-actions">
     <button type="button" className="bma-ref-btn-primary" disabled={busy||!!note||!currentPreview||currentPreview.totalSlots<1||chosen?.approval!=="approved"} onClick={()=>void save("review")}><ShieldCheck size={16}/> Submit for review</button>
     <button type="button" className="bma-ref-btn-light" disabled={busy} onClick={()=>void save()}><Save size={16}/> Save draft from summary</button>
     <Link href="/advertiser/creatives" className="bma-ref-btn-light"><ImageUp size={15}/> Manage creatives</Link>
    </div>
   </div>
   <div className="bma-ref-section" style={{padding:15,background:"#f1f7ff"}}>
    <ShieldCheck size={22} color="#0b66ef"/>
    <h3 style={{fontSize:13,fontWeight:800,margin:"8px 0"}}>Review &amp; availability</h3>
    <p style={{fontSize:11,lineHeight:1.7,color:"#647b99"}}>Saving a draft and submitting for review do not book screens or charge BMA. Estimate your slots once an area is configured, then submit after your creative is approved.</p>
    <Link href="/advertiser/campaigns" className="bma-ref-btn-light" style={{display:"flex",marginTop:8}}>Open saved campaigns <ArrowRight size={14} aria-hidden="true"/></Link>
    <Link href="/advertiser/support" style={{display:"inline-flex",alignItems:"center",gap:6,marginTop:12,color:"#0964e9",fontWeight:800,fontSize:11}}>Contact support <ArrowRight size={13}/></Link>
   </div>
  </aside>
 </div>;
}
