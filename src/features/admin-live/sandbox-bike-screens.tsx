"use client";

import * as React from "react";
import {FlaskConical} from "lucide-react";
import {ActionResult,Alert,Card,Confirm,date,FetchState,label,line,Pager,primary,secondary,Table,Tag,useAction,useRows} from "./common";

const endpoint="/admin/campaign-slots/sandbox-screens";
type City={id:string;name:string;state:string};
type Area={id:string;cityId:string;name:string;state:string};
type SandboxScreen={id:string;areaId:string;label:string;enabled:boolean;simulated:true;createdAt:string;updatedAt:string;cityName:string;areaName:string;areaPublished:boolean};
type Review={type:"add";areaId:string;areaName:string;label:string}|{type:"toggle";screen:SandboxScreen};
export function SandboxBikeScreens(){
 const cities=useRows<City>("/admin/cities"),areas=useRows<Area>("/admin/zones"),rows=useRows<SandboxScreen>(endpoint);
 const action=useAction();
 const [cityId,setCityId]=React.useState(""),[areaId,setAreaId]=React.useState(""),[screenLabel,setScreenLabel]=React.useState("");
 const [review,setReview]=React.useState<Review|null>(null);
 const pending=React.useRef(false);
 const cityOptions=cities.rows.filter(city=>city.state==="published");
 const areaOptions=areas.rows.filter(area=>area.cityId===cityId&&area.state==="published");
 const area=areaOptions.find(area=>area.id===areaId);
 const goodLabel=screenLabel.trim().length>=2&&screenLabel.trim().length<=100&&!/\p{C}/u.test(screenLabel.trim());
 const refresh=()=>{cities.refresh();areas.refresh();rows.refresh();};
 async function apply(){
  if(!review||pending.current)return;
  pending.current=true;
  try{
   const ok=review.type==="add"
    ?await action.mutate(endpoint,"POST",{areaId:review.areaId,label:review.label},"Planned Bike Bag screen added.")
    :await action.mutate(endpoint+"/"+review.screen.id,"PATCH",{expectedEnabled:review.screen.enabled,enabled:!review.screen.enabled},
     review.screen.enabled?"Screen removed from planned inventory.":"Screen restored to planned inventory.");
   if(ok){
    if(review.type==="add")setScreenLabel("");
    rows.first();rows.refresh();
   }
   setReview(null);
  }finally{pending.current=false;}
 }

 const removing=review?.type==="toggle"&&review.screen.enabled;
 const title=review?.type==="add"?"Add a planned Bike Bag screen?":removing?"Remove this planned screen?":"Restore this planned screen?";
 return <Card title="Planned Bike Bag screens" tools={<button type="button" className={secondary} onClick={refresh} disabled={action.busy||rows.loading}>Refresh planned screens</button>}>
  <div className="grid gap-5">
   <div className="flex items-start gap-3 rounded-xl border border-line bg-paper p-4">
    <FlaskConical className="mt-0.5 size-5 shrink-0 text-signal" aria-hidden="true"/>
    <div>
     <p className="font-semibold text-ink">Planned inventory · not paired or live</p>
     <p className="mt-1 text-sm text-ink-muted">Add Bike Bag screens before a driver or device is ready. Planned screens do not count as paired inventory or deliver ads. Register and pair the real hardware separately before live delivery.</p>
    </div>
   </div>
   {(cities.error||areas.error)&&<Alert type="error">{cities.error||areas.error}</Alert>}
   {!cities.loading&&!cities.error&&!cityOptions.length&&<p className="text-sm text-ink-muted">Publish a city and area before adding planned screens.</p>}
   <form className="grid gap-3 sm:grid-cols-2" onSubmit={e=>{
    e.preventDefault();
    if(area&&goodLabel&&!action.busy)setReview({type:"add",areaId:area.id,areaName:area.name,label:screenLabel.trim()});
   }}>
    <label className={label}>Published city
     <select required className={line} value={cityId} disabled={cities.loading||action.busy} onChange={e=>{
      setCityId(e.currentTarget.value);setAreaId("");action.clear();
     }}>
      <option value="">Choose a city</option>
      {cityOptions.map(city=><option key={city.id} value={city.id}>{city.name}</option>)}
     </select>
    </label>
    <label className={label}>Published area
     <select required className={line} value={areaId} disabled={!cityId||!areaOptions.length||areas.loading||action.busy} onChange={e=>{
      setAreaId(e.currentTarget.value);action.clear();
     }}>
      <option value="">{cityId&&!areas.loading&&!areaOptions.length?"No published areas":"Choose an area"}</option>
      {areaOptions.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}
     </select>
    </label>
    <label className={label}>Planned screen label
     <input className={line} value={screenLabel} required minLength={2} maxLength={100} disabled={action.busy} onChange={e=>setScreenLabel(e.currentTarget.value)} placeholder="Name this planned screen"/>
    </label>
    <button className={primary+" self-end justify-self-start"} type="submit" disabled={!area||!goodLabel||action.busy}>Add planned screen</button>
   </form>
   <FetchState state={rows} empty="No planned Bike Bag screens have been added yet."/>
   <Table caption="Planned Bike Bag screens" rows={rows.rows} rowKey={row=>row.id} cols={[
    {key:"label",header:"Planned screen",cell:row=><span className="font-medium break-words">{row.label}</span>},
    {key:"area",header:"Area",cell:row=><div>{row.areaName}<p className="text-xs text-ink-muted">{row.cityName}{row.areaPublished?"":" · Not published"}</p></div>},
    {key:"status",header:"Planning status",cell:row=><Tag value={row.enabled?"included in planning":"removed from planning"}/>},
    {key:"updated",header:"Updated",cell:row=>date(row.updatedAt)},
    {key:"action",header:"Action",cell:row=><button type="button" className={secondary} disabled={action.busy||(!row.enabled&&!row.areaPublished)}
     aria-label={(row.enabled?"Remove ":"Restore ")+row.label+" (planned screen)"} onClick={()=>{
      action.clear();setReview({type:"toggle",screen:row});
     }}>{row.enabled?"Remove":"Restore"}</button>},
   ]}/>
   {(rows.hasPrevious||rows.next)&&<Pager state={rows}/>}
   <ActionResult state={action}/>
   <Confirm open={!!review} onOpenChange={open=>{if(!open&&!action.busy)setReview(null);}} title={title}
    description="This changes planned inventory only. It does not create or pair a real screen or enable ad delivery. The change is recorded in the audit log."
    confirmLabel={review?.type==="add"?"Add planned screen":removing?"Remove from planning":"Restore to planning"}
    destructive={removing} busy={action.busy} onConfirm={()=>void apply()}>
    <p className="text-sm font-medium text-ink">{review?.type==="add"?review.label+" · "+review.areaName:
     review?review.screen.label+" · "+review.screen.areaName:""}</p>
   </Confirm>
  </div>
 </Card>;
}
