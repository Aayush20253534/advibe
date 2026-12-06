import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight, ArrowRight, Eye, Layers3, ChartNoAxesCombined, Play, UserRound, Target, UsersRound, CheckCircle2, MapPin, Monitor, Check } from "lucide-react";
import { publicMetadata } from "@/config/public-metadata";
import { FormatCatalogue } from "@/components/public/format-catalogue";
import "@/components/public/ad-formats.css";

export const metadata = publicMetadata(
  "/ad-formats",
  "Ad Formats | Digital Outdoor Advertising",
  "Explore seven BlinkMyAd digital outdoor advertising formats, starting with the bike bag screen for the Lucknow pilot. All other formats are coming soon.",
);
const bikePhoto = "/images/blinkmyad/homepage/formats/bike-rear.webp";
const benefits = [
  { icon: Eye, title: "High city visibility", text: "Designed for busy, real routes." },
  { icon: Layers3, title: "Multiple formats", text: "Options for different campaign goals." },
  { icon: ChartNoAxesCombined, title: "Campaign control", text: "Plan, review and launch with confidence." },
];
const reasons = [
  { icon: UserRound, title: "Mobile reach", text: "Connect with people on the move." },
  { icon: Target, title: "Contextual visibility", text: "Be present in everyday travel moments." },
  { icon: UsersRound, title: "Diverse options", text: "Formats for local and larger-scale campaigns." },
];

export default function Page() {
  return (
    <div className="bma-formats-page bma-formats-v2">
      <section className="bma-formats-hero" aria-labelledby="formats-title">
        <div className="bma-formats-container bma-formats-hero-inner">
          <div className="bma-formats-hero-copy">
            <p className="bma-formats-eyebrow">Vehicle-screen advertising</p>
            <h1 id="formats-title">Ad Formats Built for <span>Real-World Visibility</span></h1>
            <p className="bma-formats-hero-description">Choose from our vehicle-based and outdoor ad formats and find the right placement for your campaign goals.</p>
            <div className="bma-formats-hero-actions">
              <Link href="/signup?role=advertiser" className="bma-formats-button">Create a campaign <ArrowUpRight aria-hidden="true"/></Link>
              <Link href="/how-it-works" className="bma-formats-button bma-formats-button-outline">How it works <Play aria-hidden="true"/></Link>
            </div>
          </div>
          <figure className="bma-v2-hero-photo">
            <Image src={bikePhoto} alt="Illustrative bike bag screen on a motorcycle rider in an urban street" fill preload sizes="(max-width: 900px) 92vw, 55vw"/>
            <div className="bma-v2-hero-overlay">
              <span className="bma-v2-status bma-v2-status-pilot"><CheckCircle2 aria-hidden="true"/> Pilot priority</span>
              <h2>Bike bag screen</h2>
              <p>A high-impact digital screen on the rider’s rear bag.</p>
            </div>
            <figcaption>Illustrative placement concept</figcaption>
          </figure>
        </div>
      </section>
      <div className="bma-formats-container">
        <ul className="bma-v2-proof" aria-label="Advertising benefits">
          {benefits.map(({icon:Icon,title,text})=><li key={title}><Icon aria-hidden="true"/><div><strong>{title}</strong><p>{text}</p></div></li>)}
        </ul>
        <section id="format-explorer" className="bma-formats-explorer" aria-labelledby="explorer-title">
          <p className="bma-formats-eyebrow">Our ad formats</p>
          <h2 id="explorer-title">Explore all advertising formats</h2>
          <p className="bma-formats-section-description">From two-wheelers to cars, autos and larger outdoor screens — choose what fits your brand.</p>
          <FormatCatalogue/>
        </section>
        <section className="bma-v2-reasons" aria-labelledby="format-reasons">
          <h2 id="format-reasons">Why choose<br/> BlinkMyAd formats?</h2>
          {reasons.map(({icon:Icon,title,text})=><article key={title}><Icon aria-hidden="true"/><div><h3>{title}</h3><p>{text}</p></div></article>)}
        </section>
        <section id="selected-format-panel" className="bma-v2-focus" aria-labelledby="format-details">
          <div className="bma-v2-focus-image"><Image src={bikePhoto} alt="Illustrative rear-facing bike bag advertising screen" fill sizes="(max-width: 700px) 90vw, 30vw"/></div>
          <div className="bma-v2-focus-copy">
            <p className="bma-v2-focus-kicker">Format in focus</p>
            <div className="bma-v2-focus-title"><h2 id="format-details">Bike bag screen</h2><span className="bma-v2-status bma-v2-status-pilot"><CheckCircle2 aria-hidden="true"/> Pilot priority</span></div>
            <p>Our priority format for the Lucknow pilot, designed for visibility on city routes. Live inventory and launch dates are subject to confirmation.</p>
            <dl className="bma-v2-specs">
              {([{icon:Monitor,label:"Example screen",value:"10–12 inch"},{icon:MapPin,label:"Placement",value:"On rider’s rear bag"},{icon:UsersRound,label:"Best for",value:"Local & area campaigns"}]).map(({icon:Icon,label,value})=><div key={label}><Icon aria-hidden="true"/><dt>{label}</dt><dd>{value}</dd></div>)}
            </dl>
          </div>
          <div className="bma-v2-ideal">
            <h3>Ideal for</h3>
            <ul>{["Local business promotions","Product and service launches","Event and college campaigns","Awareness and brand building"].map(text=><li key={text}><Check aria-hidden="true"/>{text}</li>)}</ul>
            <Link href="/signup?role=advertiser" className="bma-formats-button">Create a campaign <ArrowUpRight aria-hidden="true"/></Link>
          </div>
        </section>
      </div>
      <section className="bma-formats-closing" aria-labelledby="formats-closing-title">
        <div className="bma-v2-closing-copy">
          <h2 id="formats-closing-title">Let’s get your<br/><span>brand moving.</span></h2>
          <div><p>Plan a vehicle-screen campaign that reaches real people, in real places.</p><Link href="/signup?role=advertiser" className="bma-formats-button bma-formats-button-white">Create a campaign <ArrowUpRight aria-hidden="true"/></Link></div>
        </div>
      </section>
    </div>
  );
}
