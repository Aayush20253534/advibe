"use client";

import { readPilotCity,type PilotCity } from "@/services/pilot-city";
import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, MapPin, ChevronDown, Info } from "lucide-react";
import { apiPage } from "@/services/api-client";

type PublishedArea = { id: string; name: string; zone: string; citySlug: string };
type Catalogue =
  | { state: "loading"; areas: PublishedArea[] }
  | { state: "error"; areas: PublishedArea[] }
  | { state: "ready"; areas: PublishedArea[]; more: boolean; city:PilotCity|null };

export function HomepageLocations() {
  const [catalogue, setCatalogue] = useState<Catalogue>({ state: "loading", areas: [] });
  const [area, setArea] = useState("");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void readPilotCity(controller.signal)
      .then(async city=>{
        if(!city)return {city,areas:[],more:false};
        const {data,meta}=await apiPage<PublishedArea>("/public/locations?citySlug="+encodeURIComponent(city.slug)+"&limit=20",controller.signal);
        return {city,areas:data.filter(item=>item.citySlug===city.slug),more:Boolean(meta.nextCursor)};
      }).then(state=>{if(!controller.signal.aborted)setCatalogue({state:"ready",...state});})
      .catch(() => {
        if (!controller.signal.aborted) setCatalogue({ state: "error", areas: [] });
      });
    return () => controller.abort();
  }, [revision]);

  const selected = catalogue.areas.find(item => item.id === area);
  return <aside className="bma-home-location" aria-labelledby="homepage-location-title">
    <div className="bma-home-location-head"><span><MapPin aria-hidden="true"/></span><div><h2 id="homepage-location-title">Select locations</h2><p>Discover the areas published for the current pilot.</p></div></div>
    <div className="bma-home-location-fields">
      <div><span className="bma-home-label">City</span><p className="bma-home-fixed-field"><MapPin size={16} aria-hidden="true"/>{catalogue.state==="ready"&&catalogue.city?catalogue.city.name:"Not confirmed yet"}</p></div>
      <label className="bma-home-label">Area / zone
        <span className="bma-premium-location-select"><select value={area} onChange={event => setArea(event.target.value)} disabled={catalogue.state !== "ready" || catalogue.areas.length === 0}>
          <option value="">Choose a published area</option>
          {catalogue.areas.map(item => <option key={item.id} value={item.id}>{item.name} · {item.zone}</option>)}
        </select><ChevronDown size={15} aria-hidden="true"/></span>
      </label>
    </div>
    <div className="bma-home-location-feedback" aria-live="polite">
      {catalogue.state === "loading" ? "Loading published locations…" : catalogue.state === "error" ? <p>Coverage data is temporarily unavailable. <button type="button" onClick={() => {setCatalogue({ state: "loading", areas: [] }); setArea(""); setRevision(value => value + 1);}}>Retry</button></p> : !catalogue.city ? "No pilot city has been published yet." : catalogue.areas.length === 0 ? "No locations have been published yet." : selected ? <p><strong>{selected.name}</strong> · {selected.zone}. Published area, not confirmed screen inventory.</p> : "Choose a published area to explore coverage."}
      {catalogue.state === "ready" && catalogue.more && <p>More areas are listed in the coverage explorer.</p>}
    </div>
    <p className="bma-home-note bma-premium-location-note"><Info size={16} aria-hidden="true"/>Screen quantities and dates are confirmed during campaign planning.</p>
    <Link className="bma-ref-button" href="/locations#coverage-explorer">Explore published coverage <ArrowUpRight aria-hidden="true"/></Link>
  </aside>;
}
