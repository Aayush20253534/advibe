import { INDIA_REGION_GROUPS } from "@/data/india-regions";

export function IndiaRegionOptions() {
 return <><option value="">Select a state or union territory</option>
  {INDIA_REGION_GROUPS.map(([group,regions])=><optgroup key={group} label={group}>
   {regions.map(([code,name])=><option key={code} value={code}>{name}</option>)}
  </optgroup>)}
 </>;
}
