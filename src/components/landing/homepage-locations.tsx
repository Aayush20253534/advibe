"use client";

import { pilotCity } from "@/config/brand";
import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, MapPin, ChevronDown, Info } from "lucide-react";
import { apiPage } from "@/services/api-client";

type PublishedArea = { id: string; name: string; zone: string; citySlug: string };
type Catalogue =
  | { state: "loading" | "error"; areas: PublishedArea[] }
  | { state: "ready"; areas: PublishedArea[]; more: boolean };

export function HomepageLocations() {
  const [catalogue, setCatalogue] = useState<Catalogue>({ state: "loading", areas: [] });
  const [area, setArea] = useState("");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void apiPage<PublishedArea>("/public/locations?citySlug=" + pilotCity.slug + "&limit=20", controller.signal)
      .then(({ data, meta }) => {
        if (controller.signal.aborted) return;
        const areas = data.filter(item => item.citySlug === pilotCity.slug);
        setCatalogue({ state: "ready", areas, more: Boolean(meta.nextCursor) });
      })
      .catch(() => {
        if (!controller.signal.aborted) setCatalogue({ state: "error", areas: [] });
      });
    return () => controller.abort();
  }, [revision]);

  const selected = catalogue.areas.find(item => item.id === area);
  return <aside className="bma-home-location" aria-labelledby="homepage-location-title">
    <div className="bma-home-location-head"><span><MapPin aria-hidden="true"/></span><div><h2 id="homepage-location-title">Select locations</h2><p>Discover the published areas for our Lucknow pilot.</p></div></div>
    <div className="bma-home-location-fields">
      <div><span className="bma-home-label">City</span><p className="bma-home-fixed-field"><MapPin size={16} aria-hidden="true"/>Lucknow, Uttar Pradesh</p></div>
      <label className="bma-home-label">Area / zone
        <span className="bma-premium-location-select"><select value={area} onChange={event => setArea(event.target.value)} disabled={catalogue.state !== "ready" || catalogue.areas.length === 0}>
          <option value="">Choose a published area</option>
          {catalogue.areas.map(item => <option key={item.id} value={item.id}>{item.name} · {item.zone}</option>)}
        </select><ChevronDown size={15} aria-hidden="true"/></span>
      </label>
    </div>
    <div className="bma-home-location-feedback" aria-live="polite">
      {catalogue.state === "loading" ? "Loading published locations…" : catalogue.state === "error" ? <p>Coverage data is temporarily unavailable. <button type="button" onClick={() => {setCatalogue({ state: "loading", areas: [] }); setArea(""); setRevision(value => value + 1);}}>Retry</button></p> : catalogue.areas.length === 0 ? "No locations have been published yet." : selected ? <p><strong>{selected.name}</strong> · {selected.zone}. Published area, not confirmed screen inventory.</p> : "Choose a published area to explore coverage."}
      {catalogue.state === "ready" && catalogue.more && <p>More areas are listed in the coverage explorer.</p>}
    </div>
    <p className="bma-home-note bma-premium-location-note"><Info size={16} aria-hidden="true"/>Screen quantities and dates are confirmed during campaign planning.</p>
    <Link className="bma-ref-button" href="/locations#coverage-explorer">Explore published coverage <ArrowUpRight aria-hidden="true"/></Link>
  </aside>;
}
