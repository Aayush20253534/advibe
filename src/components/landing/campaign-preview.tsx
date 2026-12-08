"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight, ChevronDown, MapPin, RotateCw } from "lucide-react";
import { usePilotCity } from "@/services/pilot-city";
import "./campaign-preview.css";

export function BrandGlyph({ className = "" }: { className?: string }) {
  return <svg className={className} viewBox="0 0 100 100" fill="currentColor" aria-hidden="true"><path d="M23 3H68C88 3 99 13 95 28C92 40 76 47 47 49L9 39L23 3Z M47 51C73 50 90 57 88 72C85 90 65 98 41 98H2L11 63L47 51Z" /></svg>;
}

const formats = [
  { name: "Auto interior screens", image: "auto-interior" },
  { name: "In-car screens", image: "car-interior" },
  { name: "Bike basket screens", image: "basket" },
  { name: "Bike bag screens", image: "bike-bag-portrait" },
] as const;
const palettes = ["Cobalt", "Sky", "Midnight"] as const;

/** A small, explicitly illustrative planner, not a preview of live account data. */
export function CampaignPreview() {
  const [format, setFormat] = useState<(typeof formats)[number]["name"]>(formats[0].name);
  const { city } = usePilotCity();
  const [creative, setCreative] = useState(0);
  const artwork = formats.find((item) => item.name === format)?.image ?? formats[0].image;

  return (
    <figure className="bma-compact-preview" aria-label="Illustrative campaign planner">
      <figcaption className="sr-only">Try an example placement and creative. These examples do not represent available inventory.</figcaption>
      <div className="bma-compact-preview-media bma-placement-sample" data-creative={creative}>
        <Image src={`/images/blinkmyad/homepage/formats/${artwork}.webp`} width={1536} height={1024} sizes="(min-width: 700px) 360px, 480px" alt="" />
        <span className="bma-compact-placement-label">Placement concept</span>
        <span className="bma-compact-creative-swatch" aria-hidden="true"><BrandGlyph /><span>YOUR BRAND<br />HERE</span></span>
      </div>
      <div className="bma-compact-preview-controls">
        <p className="bma-compact-preview-city"><MapPin aria-hidden="true" />{city ? city.name : "Pilot location to be confirmed"}</p>
        <label className="bma-compact-format">
          <span>Ad format</span>
          <span className="bma-compact-select">
            <select aria-label="Preview ad format" value={format} onChange={(event) => {
              const next = formats.find((item) => item.name === event.target.value);
              if (next) setFormat(next.name);
            }}>
              {formats.map(({ name }) => <option key={name}>{name}</option>)}
            </select>
            <ChevronDown aria-hidden="true" />
          </span>
        </label>
        <button className="bma-compact-creative" type="button" onClick={() => setCreative((value) => (value + 1) % palettes.length)} aria-label="Change sample creative">
          <RotateCw aria-hidden="true" /> Sample creative <span>{palettes[creative]}</span>
        </button>
        <p className="sr-only" role="status">{format}. Sample creative {creative + 1} of {palettes.length}: {palettes[creative]}.</p>
        <Link href="/signup?role=advertiser" className="bma-compact-preview-cta">Review campaign <ArrowUpRight aria-hidden="true" /></Link>
      </div>
    </figure>
  );
}
