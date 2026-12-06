"use client";

import {campaignAudiences,campaignGoals,campaignIndustryGroups,customCampaignIndustry,initialCampaignIndustry} from "@/data/campaign-taxonomy";
import { usePilotCity } from "@/services/pilot-city";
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
import {useAuth,useCollection,formatDate,message,Notice,money,Pagination,type Creative,type Campaign,type CampaignPlanning,type Site,type Quote} from "./common";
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
type Screen={id:string;placement:string;location:string;zone:string;city:string};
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
 const approved=useCollection<Campaign>(business?"/campaigns?limit=8&status=approved&sort=newest&businessId="+encodeURIComponent(business.id):null);
 const {city:activePilot}=usePilotCity();
 const locations=useCollection<Site>("/public/locations?limit=100");
 const [title,setTitle]=React.useState("");
 const [objective,setObjective]=React.useState<CampaignPlanning["objective"]>("awareness");
 const [industry,setIndustry]=React.useState(()=>initialCampaignIndustry(business?.industry));
 const [audience,setAudience]=React.useState<CampaignPlanning["audience"]>("general");
 const [zone,setZone]=React.useState("");
 const [screenIds,setScreenIds]=React.useState<string[]>([]);
 const [budget,setBudget]=React.useState("");
 const [saved,setSaved]=React.useState<{campaign:Campaign;key:string}|null>(null);
 const [quote,setQuote]=React.useState<{data:Quote;key:string}|null>(null);
 const [uploaded,setUploaded]=React.useState<Creative|null>(null);
 const keys=React.useRef(new Map<string,string>());
 function idem(key:string){let id=keys.current.get(key);if(!id){id=newIdempotencyKey();keys.current.set(key,id);}return id;}
 const placement=campaignPlacement;
 const [creativeId,setCreativeId]=React.useState("");
 const [startDate,setStartDate]=React.useState("");
 const [endDate,setEndDate]=React.useState("");
 const [fromTime,setFromTime]=React.useState("09:00");
 const [toTime,setToTime]=React.useState("21:00");
 const [days,setDays]=React.useState<number[]>([0,1,2,3,4,5,6]);
 const [busy,setBusy]=React.useState(false);
 const [error,setError]=React.useState("");
 const [attempted,setAttempted]=React.useState(false);
 const inventory=useCollection<Screen>("/inventory/screens?limit=20&placement="+placement+(zone?"&zoneId="+encodeURIComponent(zone):""));
 const matching=creatives.rows.filter(c=>c.placement===placement);
 if(uploaded?.placement===placement&&!matching.some(c=>c.id===uploaded.id))matching.unshift(uploaded);
 const chosen=matching.find(c=>c.id===creativeId);
 const zones=Array.from(new Map(locations.rows.filter(s=>s.zoneId).map(s=>[s.zoneId,s.zone])).entries());
 const format=advertiserPlacementCatalogue[0];
 const datesValid=/^\d{4}-\d{2}-\d{2}$/.test(startDate)&&/^\d{4}-\d{2}-\d{2}$/.test(endDate)&&startDate<=endDate;
 const duration=datesValid?Math.round((Date.parse(endDate+"T00:00:00Z")-Date.parse(startDate+"T00:00:00Z"))/86400000)+1:0;
 const activeDays=datesValid&&duration<=60?Array.from({length:Math.max(0,duration)},(_,i)=>new Date(Date.parse(startDate+"T00:00:00Z")+i*86400000).getUTCDay()).filter(d=>days.includes(d)).length:0;
 const budgetPaise=budget.trim()===""?null:Math.round(Number(budget)*100);
 const budgetValid=budgetPaise===null||(Number.isSafeInteger(budgetPaise)&&budgetPaise>0&&budgetPaise<=100000000000);
 const industryName=industry.option===customCampaignIndustry?industry.custom.trim():industry.option;
 const industryValid=industry.option!==customCampaignIndustry||Boolean(industryName);
 const valid=Boolean(business&&title.trim()&&industryValid&&chosen&&activeDays>0&&datesValid&&duration>=1&&duration<=60&&fromTime&&toTime&&fromTime<toTime&&budgetValid);
 const note=!title.trim()?"Enter a campaign name.":!industryValid?"Enter your custom industry.":!chosen?"Select a creative matching the chosen format.":!datesValid?"Choose a valid start and end date.":duration>60?"Campaigns must last no more than 60 days.":!activeDays?"Select weekdays that occur in the campaign dates.":!fromTime||!toTime||fromTime>=toTime?"Daily end time must be after start time.":!budgetValid?"Enter a valid positive budget or leave it blank.":"";
 const planning:CampaignPlanning={objective,industry:industryName,audience,screenIds,budgetPaise};
 const fields={creativeId,title:title.trim(),startDate,endDate,weekdays:days,timeWindow:{start:fromTime,end:toTime},planning};
 const key=JSON.stringify(fields);
 const currentQuote=quote?.key===key?quote.data:null;
 const completed=[!!title.trim()&&industryValid,!!format,!!chosen,screenIds.length>0,activeDays>0&&fromTime<toTime&&budgetValid];
 async function save(action:"draft"|"quote"|"review"="draft"){
  setAttempted(true);setError("");
  if(!business||busy)return;
  if(!valid){observe(!title.trim()||!industryValid?"details":!chosen?"creative":"schedule","validation");return;}
  if(action==="quote"&&!screenIds.length){setError("Select at least one listed screen before requesting a quote.");observe("locations","validation");return;}
  if(action==="review"&&chosen?.approval!=="approved"){setError("The creative must be approved before submitting for review.");observe("creative","validation");return;}
  setBusy(true);
  let failure:"save_failed"|"quote_failed"|"submit_failed"="save_failed";
  try{
   let campaign=saved?.campaign;
   if(!campaign){
    campaign=await api<Campaign>("/campaigns",{method:"POST",csrfToken:session.csrfToken,idempotencyKey:idem("draft:"+key),body:{businessId:business.id,...fields}});
   }else if(saved?.key!==key){
    campaign=await api<Campaign>("/campaigns/"+campaign.id,{method:"PATCH",csrfToken:session.csrfToken,body:{expectedRevision:campaign.revision,...fields}});
   }
   setSaved({campaign,key});
   if(action==="quote"){
    failure="quote_failed";
    const result=await api<Quote>("/pricing/quotes",{method:"POST",csrfToken:session.csrfToken,idempotencyKey:idem("quote:"+campaign.id+":"+key),body:{businessId:business.id,campaignId:campaign.id,screenIds,startDate,endDate,weekdays:days}});
    setQuote({data:result,key});observe("review");
   }else{
    if(action==="review"){failure="submit_failed";await api("/campaigns/"+campaign.id+"/submit",{method:"POST",csrfToken:session.csrfToken,idempotencyKey:idem("review:"+campaign.id+":"+key),body:{}});}
    observe("saved");
    router.push("/advertiser/campaigns/"+campaign.id+(action==="review"?"#campaign-checkout":""));
   }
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
    <BuilderUpload key={placement} businessId={business.id} csrfToken={session.csrfToken} placement={placement} onUploadFailed={()=>observe("creative","upload_failed")} onCreated={creative=>{setUploaded(creative);setCreativeId(creative.id);creatives.refresh();}}/>
    {creatives.error&&<p className="bma-ref-error" role="alert" style={{marginTop:12}}>{creatives.error}</p>}
    {creatives.busy?<p className="bma-ref-footnote" style={{marginTop:14}}>Loading saved creatives…</p>:
     matching.length?<fieldset style={{marginTop:14}}><legend style={{fontSize:12,fontWeight:800}}>Choose a {format.name.toLowerCase()} creative *</legend>
      <div className="bma-ref-creative-list">{matching.map(c=><label className="bma-ref-creative-choice" key={c.id}>
       <input type="radio" name="creative" value={c.id} checked={creativeId===c.id} onChange={()=>setCreativeId(c.id)}/>
       <span><strong>{c.title}</strong><small>Review status: {c.approval.replaceAll("_"," ")}</small></span>
       {c.approval==="approved"&&<ShieldCheck size={17} color="#169d66" aria-label="Approved"/>}
      </label>)}</div>
     </fieldset>:<p className="bma-ref-footnote" style={{marginTop:13}}>No saved creatives for this format yet. Use the secure uploader above.</p>}
    <div className="bma-ref-step-actions"><button type="button" className="bma-ref-btn-light" onClick={()=>{observe("locations");document.getElementById("campaign-locations")?.scrollIntoView({behavior:"smooth",block:"start"});}}>Continue to schedule <ArrowRight size={14} aria-hidden="true"/></button></div>
   </Section>
   <Section onEnter={observe} number={4} id="campaign-locations" title="Select Location & Screens" description="Explore currently published areas before requesting placement availability.">
    <div className="bma-ref-form-grid"><label>Current pilot city<input value={activePilot?.name??"No pilot city published"} readOnly/></label><label>Published area<select value={zone} onChange={e=>setZone(e.target.value)}><option value="">All areas</option>{zones.map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label></div>
    <div className="bma-builder-inventory-head"><strong>Preferred screens</strong><span>{screenIds.length} selected · not reserved</span></div>
    {inventory.error?<Notice kind="error">{inventory.error} <button className="underline" onClick={inventory.refresh}>Retry</button></Notice>:inventory.busy?<p className="bma-ref-footnote">Loading listed screens…</p>:inventory.rows.length?<div className="bma-builder-screen-list">{inventory.rows.map(s=><label key={s.id} data-selected={screenIds.includes(s.id)?"true":undefined}><input type="checkbox" checked={screenIds.includes(s.id)} disabled={!screenIds.includes(s.id)&&screenIds.length>=100} onChange={e=>setScreenIds(old=>e.target.checked?[...old,s.id]:old.filter(id=>id!==s.id))}/><MapPin size={18}/><div><strong>{s.location}</strong><small>{s.zone} · {s.city}</small></div><span>Listed</span></label>)}</div>:<p className="bma-ref-footnote">No listed screens for this format and area. You can still save a draft.</p>}
    <Pagination busy={inventory.busy} next={inventory.next} hasPrevious={inventory.hasPrevious} more={inventory.more} first={inventory.first}/>
    {screenIds.length>0&&<button type="button" className="bma-ref-btn-light" onClick={()=>setScreenIds([])}>Clear selected screens ({screenIds.length})</button>}
    {locations.error&&<p className="bma-ref-footnote">{locations.error}</p>}
    <p className="bma-ref-footnote">Preferred screens are saved for planning only. Approval, availability and payments remain separate.</p>
   </Section>
   <Section onEnter={observe} number={5} id="campaign-schedule" title="Schedule & Budget" description="Set your flight dates and active display hours, then save your campaign as a draft.">
    <div className="bma-ref-form-grid">
     <label>Start date *<input aria-label="First day" type="date" value={startDate} onChange={e=>setStartDate(e.target.value)}/></label>
     <label>End date *<input aria-label="Last day" type="date" value={endDate} onChange={e=>setEndDate(e.target.value)}/></label>
     <label>Daily start time *<input type="time" value={fromTime} onChange={e=>setFromTime(e.target.value)}/></label>
     <label>Daily end time *<input type="time" value={toTime} onChange={e=>setToTime(e.target.value)}/></label>
    </div>
    <fieldset style={{marginTop:17}}><legend style={{fontSize:12,fontWeight:750}}>Active days *</legend>
     <div style={{display:"flex",flexWrap:"wrap",gap:7,marginTop:8}}>
      {weekdays.map(([label,day])=><label key={day} style={{display:"flex",alignItems:"center",gap:5,fontSize:11,padding:"7px 9px",border:"1px solid #d7e4f5",borderRadius:6,background:days.includes(day)?"#ecf5ff":"#fff",cursor:"pointer"}}>
       <input type="checkbox" checked={days.includes(day)} onChange={e=>setDays(old=>e.target.checked?[...old,day].sort():old.filter(d=>d!==day))} style={{accentColor:"#096bfb"}}/>{label}
      </label>)}
     </div>
    </fieldset>
    <div className="bma-ref-step-actions"><button type="button" className="bma-ref-btn-light" onClick={()=>{observe("review");document.getElementById("campaign-summary")?.scrollIntoView({behavior:"smooth",block:"start"});}}>Continue to review <ArrowRight size={14} aria-hidden="true"/></button></div>
    <div className="bma-ref-form-grid" style={{marginTop:16}}><label>Planning budget (₹, optional)<input type="number" min="0.01" max="1000000000" step=".01" value={budget} onChange={e=>setBudget(e.target.value)} placeholder="Enter your target budget"/></label><label>Active campaign days<input readOnly value={activeDays?String(activeDays):"Select dates and days"}/></label></div>
    <div className="bma-ref-city-info" style={{marginTop:16}}><Wallet size={19} color="#1672ee"/>This planning budget does not charge you. Complete checkout from the saved campaign after approval. <Link style={{color:"#0968ec",fontWeight:750}} href={saved?"/advertiser/campaigns/"+saved.campaign.id+"#campaign-checkout":"/advertiser/campaigns"}>Open campaign checkout</Link></div>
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
     <SummaryItem icon={MapPin} label="Pilot region" value={(activePilot?.name??"No pilot city published")+" · "+screenIds.length+" preferred screens"}/>
     <SummaryItem icon={CalendarDays} label="Duration" value={datesValid?formatDate(startDate)+" – "+formatDate(endDate)+" ("+duration+" days)":"Select dates"}/>
     <SummaryItem icon={Clock3} label="Display hours" value={fromTime+" – "+toTime}/>
     <SummaryItem icon={Wallet} label="Planning budget" value={budgetPaise&&budgetValid?money(budgetPaise):"Not set"}/>
    </div>
    <div className="bma-builder-price"><span>Server quote estimate</span><strong>{currentQuote?money(currentQuote.totalPaise):"Quote required"}</strong><small>{currentQuote?"Tax "+money(currentQuote.taxPaise)+" · expires "+formatDate(currentQuote.expiresAt):"Select screens and a schedule to request current rates."}</small><p>Reach not measured · no booking or charge</p></div>
    <div className="bma-ref-summary-actions">
     {attempted&&note&&<p className="bma-ref-validation" role="alert">{note}</p>}
     {error&&<p className="bma-ref-error" role="alert">{error}</p>}
     <button type="button" className="bma-ref-btn-primary" disabled={busy||!valid||chosen?.approval!=="approved"} onClick={()=>void save("review")}><ShieldCheck size={16}/> Submit for review</button>
     <button type="button" className="bma-ref-btn-light" disabled={busy||!valid||!screenIds.length} onClick={()=>void save("quote")}><Wallet size={16}/> Request quote estimate</button>
     <button type="button" className="bma-ref-btn-light" disabled={busy} onClick={()=>void save()}><Save size={16}/> Save draft from summary</button>
     <Link href="/advertiser/creatives" className="bma-ref-btn-light"><ImageUp size={15}/> Manage creatives</Link>
    </div>
   </div>
   <div className="bma-ref-section" style={{padding:15,background:"#f1f7ff"}}>
    <ShieldCheck size={22} color="#0b66ef"/>
    <h3 style={{fontSize:13,fontWeight:800,margin:"8px 0"}}>Review &amp; checkout</h3>
    <p style={{fontSize:11,lineHeight:1.7,color:"#647b99"}}>Saving a draft does not book screens or charge money. Submit for admin review once your creative is approved. After approval, open the saved campaign to get a current quote and complete checkout there.</p>
    {approved.rows.filter(c=>c.status==="approved").slice(0,5).map(c=><Link href={"/advertiser/campaigns/"+c.id+"#campaign-checkout"} key={c.id} className="bma-ref-btn-light" style={{display:"flex",marginTop:8}}>{c.title} · Checkout <ArrowRight size={14} aria-hidden="true"/></Link>)}
    <Link href="/advertiser/campaigns" className="bma-ref-btn-light" style={{display:"flex",marginTop:8}}>Open saved campaigns <ArrowRight size={14} aria-hidden="true"/></Link>
    <Link href="/advertiser/support" style={{display:"inline-flex",alignItems:"center",gap:6,marginTop:12,color:"#0964e9",fontWeight:800,fontSize:11}}>Contact support <ArrowRight size={13}/></Link>
   </div>
  </aside>
 </div>;
}
