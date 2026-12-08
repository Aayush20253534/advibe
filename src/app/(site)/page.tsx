import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight, Megaphone, MapPin, Layers3, ShieldCheck, ChartNoAxesCombined, ImagePlus, CalendarCheck, UserRound, ArrowRight, Info, Rocket, TrendingUp, CalendarDays, Check, Eye, Route } from "lucide-react";
import { publicMetadata } from "@/config/public-metadata";
import { BrandLogo } from "@/components/brand/brand-logo";
import { DeferredHeroVideo } from "@/components/landing/deferred-hero-video";

import { PilotCityHeading } from "@/services/pilot-city";

import "@/components/landing/phase-two-home.css";
import "@/components/landing/home-premium-middle.css";
import "@/components/landing/home-approved-sections.css";

export const metadata = publicMetadata("/", "Outdoor advertising. In motion.", "Put your brand on the journeys that matter. Explore BlinkMyAd vehicle advertising and create your next campaign, starting with a single-city pilot.");

const formats = [
  { name: "Bike bag screens", image: "bike-bag-portrait", description: "Vertical reel-style displays.", alt: "Illustrative vertical ad screen on a motorcycle rider’s backpack", href: "/ad-formats#bike_rear", status: "Pilot priority" },
  { name: "Car interior screens", image: "car-interior", description: "Passenger-facing advertising.", alt: "Illustrative screen behind a car headrest", href: "/ad-formats#car_interior", status: "Future concept" },
  { name: "Bike basket displays", image: "basket", description: "A future mobile display placement.", alt: "Concept screen mounted on an enclosed motorcycle delivery box", href: "/ad-formats#bike_basket", status: "Future concept" },
  { name: "Auto interior screens", image: "auto-interior", description: "A central display facing passengers.", alt: "Concept display behind an auto driver", href: "/ad-formats#auto_interior", status: "Future concept" },
  { name: "LED vans", image: "van", description: "Large mobile displays for city routes.", alt: "Illustrative van with a large side-mounted LED display", href: "/ad-formats#led_van", status: "Future concept" },
  { name: "Traffic Pole Screens", image: "traffic-pole-landscape", description: "Fixed horizontal displays on city streets.", alt: "Illustrative horizontal roadside digital display mounted on a traffic pole", href: "/ad-formats#traffic_pole", status: "Future concept" },
] as const;

const benefits = [
  { icon: MapPin, title: "Targeted locations", text: "Plan around published pilot areas." },
  { icon: Layers3, title: "Multiple formats", text: "Explore pilot and future placements." },
  { icon: ShieldCheck, title: "Clear campaign review", text: "Review creative, dates and costs before booking." },
  { icon: ChartNoAxesCombined, title: "Campaign reporting", text: "Review recorded delivery when available." },
];

const steps = [
  { icon: UserRound, title: "Create a profile", text: "Set up an advertiser account." },
  { icon: ImagePlus, title: "Upload your ad creative", text: "Add your image or video and prepare it for approval." },
  { icon: MapPin, title: "Select locations and formats", text: "Choose your preferred areas and advertising formats." },
  { icon: CalendarCheck, title: "Review and launch", text: "Confirm inventory, quote and approval before launch." },
];

export default function HomePage() {
  return <div className="bma-reference-home">
    <section className="bma-ref-hero" aria-labelledby="hero-title">
      <Image className="bma-ref-hero-art" src="/images/blinkmyad/homepage/01-hero-fleet.webp" alt="Illustrative concept of BlinkMyAd advertising on a white electric rickshaw and sedan" fill priority fetchPriority="high" sizes="100vw" unoptimized />
      <DeferredHeroVideo src="/images/blinkmyad/homepage/01-hero-fleet.mp4"
        poster="/images/blinkmyad/homepage/01-hero-fleet.webp" />
      <div className="bma-ref-wrap bma-ref-hero-inner"><div className="bma-ref-hero-copy">
        <p className="bma-ref-eyebrow bma-ref-hero-eyebrow"><span aria-hidden="true" />Outdoor advertising. In motion.</p>
        <h1 id="hero-title"><span>Turn heads.</span><span>Own the</span><span>streets.</span></h1>
        <p className="bma-ref-intro">Put your brand on the journeys that matter.<br className="bma-ref-desktop-break" /> Vehicle advertising, built around your campaign.</p>
        <div className="bma-ref-hero-actions"><Link className="bma-ref-button" href="/signup?role=advertiser">Sign up <ArrowUpRight aria-hidden="true" /></Link><Link className="bma-home-hero-secondary" href="/signup?role=driver">Become a driving partner <ArrowUpRight aria-hidden="true" /></Link></div>
      </div></div>
      <p className="bma-ref-hero-caption">Built for real-world attention.</p>
    </section>

    <div className="bma-home-proof-band"><div className="bma-ref-wrap bma-home-proof" aria-label="The BlinkMyAd approach">
      <span><MapPin aria-hidden="true" />city pilot</span><span><Layers3 aria-hidden="true" />Flexible formats</span><span><Megaphone aria-hidden="true" />Campaign control</span><span><ShieldCheck aria-hidden="true" />Quote before booking</span>
    </div></div>

    <section className="bma-ref-wrap bma-home-section" aria-labelledby="profile-title">
      <div className="bma-home-section-head"><div><p className="bma-ref-eyebrow">01 / Get started</p><h2 id="profile-title">Choose your profile</h2><p>Advertise your business or join our driving partner network.</p></div></div>
      <div className="bma-home-profile-grid">
        <article className="bma-home-profile"><Image className="bma-role-photo" src="/images/blinkmyad/ad-formats/advertiser.webp" alt="" width={610} height={610} sizes="(max-width: 700px) 100vw, (max-width: 1100px) 50vw, 32vw" /><div><h3>I’m an advertiser</h3><p>Plan a local campaign, upload your creative and review the right placements for your brand.</p><Link className="bma-ref-button" href="/signup?role=advertiser">Create advertiser account <ArrowUpRight aria-hidden="true" /></Link><Link className="bma-home-small-link" href="/for-advertisers">Explore advertiser features</Link></div></article>
        <article className="bma-home-profile"><Image className="bma-role-photo" src="/images/blinkmyad/ad-formats/partner.webp" alt="" width={610} height={610} sizes="(max-width: 700px) 100vw, (max-width: 1100px) 50vw, 32vw" /><div><h3>I’m a driving partner</h3><p>Apply to join our network and explore advertising opportunities for your vehicle.</p><Link className="bma-ref-button" href="/signup?role=driver">Apply as a driving partner <ArrowUpRight aria-hidden="true" /></Link><Link className="bma-home-small-link" href="/for-drivers">Explore partner features</Link></div></article>
        <aside className="bma-home-benefits" aria-label="Platform benefits">{benefits.map(({icon:Icon,title,text})=><div key={title}><span><Icon aria-hidden="true" /></span><div><h3>{title}</h3><p>{text}</p></div></div>)}</aside>
      </div>
    </section>

    <section id="formats" className="bma-home-tint bma-premium-formats" aria-labelledby="formats-title"><div className="bma-ref-wrap bma-home-section">
      <div className="bma-home-section-head"><div><p className="bma-ref-eyebrow">02 / The formats</p><h2 id="formats-title">Advertising formats</h2><p>Explore proposed placements for the city pilot.</p></div><Link href="/ad-formats" className="bma-ref-text-link bma-premium-outline">View all formats <ArrowUpRight aria-hidden="true" /></Link></div>
      <div className="bma-ref-format-grid bma-home-formats">{formats.map((format,index)=><article className="bma-ref-format bma-home-format" key={format.name}>
        <Link href={format.href} className="bma-ref-format-photo" aria-label={`Explore ${format.name}`}><Image src={`/images/blinkmyad/homepage/formats/${format.image}.webp`} alt={format.alt} fill sizes="(max-width: 560px) 252px, (max-width: 859px) 45vw, (max-width: 1199px) 30vw, (max-width: 1500px) 16vw, 225px"/></Link>
        <div className="bma-home-format-copy"><div className="bma-premium-card-meta"><span className="bma-home-format-status"><span aria-hidden="true"/>{format.status}</span><span className="bma-premium-card-index">0{index+1}</span></div><h3>{format.name}</h3><p>{format.description}</p><Link className="bma-premium-card-link" href={format.href}>Explore format <ArrowRight size={15} aria-hidden="true"/></Link></div>
      </article>)}</div><p className="bma-home-note bma-premium-format-note"><Info size={15} aria-hidden="true"/>Illustrative placements. No screen availability or installation is implied; booking is subject to confirmation.</p>
    </div></section>

    <section id="how-it-works" className="bma-approved-plan bma-premium-plan" aria-labelledby="journey-title">
      <div className="bma-ref-wrap bma-approved-plan-inner">
        <div className="bma-approved-copy">
          <p className="bma-approved-kicker">03 / From plan to placement</p>
          <h2 id="journey-title">How it works</h2>
          <p className="bma-approved-intro">A clear, simple flow to get your brand on the move.</p>
          <ol className="bma-home-steps bma-approved-steps" aria-label="How your campaign works">{steps.map(({icon:Icon,title,text},index)=><li key={title}><span className="bma-home-step-icon"><Icon aria-hidden="true"/></span><div className="bma-premium-step-connector" aria-hidden="true"><i/></div><span className="bma-premium-step-number">0{index+1}</span><h3>{title}</h3><p>{text}</p></li>)}</ol>
          <div className="bma-approved-actions"><Link href="/how-it-works" className="bma-ref-button">See the full process <ArrowUpRight aria-hidden="true"/></Link><Link href="/locations#coverage-explorer" className="bma-ref-text-link">Explore published coverage <ArrowUpRight aria-hidden="true"/></Link></div>
        </div>
        <aside className="bma-approved-plan-card" aria-label="Campaign planning benefits">
          <div className="bma-approved-photo"><Image src="/images/blinkmyad/homepage/formats/bike-bag-portrait.webp" alt="Illustrative bike bag advertising placement" fill sizes="(max-width: 900px) 90vw, 32vw"/><span> <Megaphone size={15} aria-hidden="true"/> Your campaign in action · concept</span></div>
          {[
            {icon:MapPin,title:"Targeted locations",text:"Plan around published city areas."},
            {icon:Layers3,title:"Multiple formats",text:"Explore pilot and future placements."},
            {icon:Rocket,title:"Review and launch",text:"Confirm availability, quote and approval first."}
          ].map(({icon:Icon,title,text})=><div className="bma-approved-feature" key={title}><span className="bma-approved-icon"><Icon aria-hidden="true"/></span><div><h3>{title}</h3><p>{text}</p></div></div>)}
        </aside>
      </div>
    </section>

    <section className="bma-approved-workspace" aria-labelledby="workspace-title">
      <div className="bma-ref-wrap bma-approved-workspace-inner">
        <div className="bma-approved-copy">
          <p className="bma-approved-kicker">Your campaign workspace</p>
          <h2 id="workspace-title">Plan, launch and<br className="bma-approved-desktop-break"/> track <em>your campaigns.</em></h2>
          <p className="bma-approved-intro">A simple, powerful workspace to advertise on BlinkMyAd — from planning to real-world delivery.</p>
          <div className="bma-approved-feature-grid">{[
            {icon:MapPin,title:"Choose locations",text:"Explore published areas for your city."},
            {icon:CalendarDays,title:"Schedule campaigns",text:"Choose dates and campaign duration."},
            {icon:ChartNoAxesCombined,title:"Track performance",text:"Review recorded trips and delivery when available."},
            {icon:ShieldCheck,title:"Creative approvals",text:"Submit creative for review before launch."},
            {icon:Layers3,title:"Campaign control",text:"Manage campaign plans and status."},
            {icon:TrendingUp,title:"Actionable analytics",text:"Review campaign reporting when available."}
          ].map(({icon:Icon,title,text})=><div className="bma-approved-feature" key={title}><span className="bma-approved-icon"><Icon aria-hidden="true"/></span><div><h3>{title}</h3><p>{text}</p></div></div>)}</div>
          <div className="bma-approved-actions"><Link href="/signup?role=advertiser" className="bma-ref-button">Sign up <ArrowUpRight aria-hidden="true"/></Link><Link href="/how-it-works" className="bma-approved-outline">Explore how it works <ArrowUpRight aria-hidden="true"/></Link></div>
        </div>
        <figure className="bma-approved-preview" aria-label="Illustrative campaign workspace">
          <div className="bma-approved-preview-head"><BrandLogo href="" width={154}/><span className="bma-approved-preview-name">Campaign workspace</span><span className="bma-approved-preview-tag">Illustrative preview</span></div>
          <div className="bma-approved-preview-body">
            <div className="bma-approved-preview-grid">
              <div className="bma-approved-photo"><Image src="/images/blinkmyad/homepage/formats/bike-bag-portrait.webp" alt="Illustrative bike bag screen concept" fill sizes="(max-width: 700px) 90vw, 30vw"/><span><Megaphone size={17} aria-hidden="true"/> Bike bag screens</span></div>
              <div className="bma-approved-metrics">
                <span className="bma-approved-preview-tag">Sample campaign</span><h3>City launch campaign</h3>
                <div className="bma-approved-metric-grid">{[{icon:Eye,label:"Estimated reach"},{icon:Route,label:"Trips covered"},{icon:TrendingUp,label:"Delivery trend"}].map(({icon:Icon,label})=><div key={label}><Icon aria-hidden="true"/><strong>—</strong><small>{label}</small></div>)}</div>
                <svg viewBox="0 0 260 84" role="img" aria-label="Illustrative trend chart, not real performance" className="bma-approved-chart"><defs><linearGradient id="bma-workspace-chart" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#1746ff" stopOpacity=".25"/><stop offset="1" stopColor="#1746ff" stopOpacity="0"/></linearGradient></defs><path d="M0 66 C20 60 26 44 48 52 S75 36 93 43 S118 28 139 36 S165 18 184 24 S210 8 228 15 S246 4 260 3 V84 H0Z" fill="url(#bma-workspace-chart)"/><path d="M0 66 C20 60 26 44 48 52 S75 36 93 43 S118 28 139 36 S165 18 184 24 S210 8 228 15 S246 4 260 3" fill="none" stroke="#1746ff" strokeWidth="2.5" vectorEffect="non-scaling-stroke"/></svg>
              </div>
            </div>
            <ol className="bma-approved-preview-flow" aria-label="Illustrative campaign stages">{[{icon:MapPin,title:"Location"},{icon:CalendarCheck,title:"Schedule"},{icon:ImagePlus,title:"Creative"},{icon:ShieldCheck,title:"Review"},{icon:Rocket,title:"Launch"}].map(({icon:Icon,title},i)=><li key={title}><span><Icon aria-hidden="true"/>{i<4&&<Check className="bma-approved-flow-check" aria-hidden="true"/>}</span><b>{title}</b></li>)}</ol>
          </div>
          <figcaption className="bma-approved-preview-caption">Illustrative interface, not live account data. <Link href="/login">Sign in to your dashboard <ArrowUpRight size={14} aria-hidden="true"/></Link></figcaption>
        </figure>
      </div>
    </section>

    <section className="bma-ref-city bma-approved-city" aria-labelledby="city-title">
      <div className="bma-ref-wrap bma-approved-city-inner">
        <div className="bma-approved-copy">
          <p className="bma-approved-kicker">04 / Our first city</p>
          <h2 id="city-title">Big ambition.<br/><em>Starting locally.</em></h2>
          <p className="bma-approved-intro">A focused city pilot, built around the places people move, meet and discover.</p>
          <Link href="/locations" className="bma-ref-button">Explore pilot coverage <ArrowUpRight aria-hidden="true"/></Link>
        </div>
        <figure className="bma-ref-city-figure bma-approved-city-art"><Image src="/images/blinkmyad/homepage/06-lucknow-city-concept.webp" alt="Illustrative city architecture and vehicles on a blue route" width={1536} height={1024} sizes="(max-width: 900px) 100vw, 65vw"/>
          <div className="bma-approved-city-badge"><span className="bma-approved-icon"><MapPin aria-hidden="true"/></span><div><small>Pilot coverage</small><strong><PilotCityHeading variant="badge"/></strong></div><span className="bma-approved-preview-tag">Pilot</span></div>
          <div className="bma-approved-city-info">{[{icon:Layers3,top:"Coverage zone",bottom:"Published city areas"},{icon:Route,top:"Vehicle availability",bottom:"Subject to confirmation"},{icon:ShieldCheck,top:"Ad screens",bottom:"Quote before booking"}].map(({icon:Icon,top,bottom})=><div key={top}><span className="bma-approved-icon"><Icon aria-hidden="true"/></span><div><small>{top}</small><strong>{bottom}</strong></div></div>)}</div>
          <figcaption>City concept · illustrative artwork, not confirmed inventory.</figcaption>
        </figure>
      </div>
    </section>

    <section className="bma-ref-closing bma-approved-closing" aria-labelledby="closing-title">
      <div className="bma-ref-wrap bma-approved-closing-inner">
        <div className="bma-approved-closing-copy"><BrandLogo href="" inverse width={180}/><h2 id="closing-title">Let’s get your<br/><em>brand moving.</em></h2><p>Outdoor advertising, built around your campaign.<br className="bma-approved-desktop-break"/> Reach real people, in real places, across the city.</p><Link href="/signup?role=advertiser" className="bma-ref-button">Sign up <ArrowUpRight aria-hidden="true"/></Link></div>
        <div className="bma-approved-closing-photo"><Image src="/images/blinkmyad/homepage/formats/bike-bag-portrait.webp" alt="Illustrative bike-mounted advertising display" fill sizes="(max-width: 700px) 90vw, 48vw"/></div>
        <div className="bma-approved-closing-proof">{[{icon:MapPin,title:"City pilot coverage",text:"Explore published city areas."},{icon:Layers3,title:"Flexible formats",text:"Find the right placement concept."},{icon:Megaphone,title:"Campaign control",text:"Plan, review and launch with confidence."}].map(({icon:Icon,title,text})=><div key={title}><Icon aria-hidden="true"/><div><strong>{title}</strong><small>{text}</small></div></div>)}</div>
      </div>
    </section>
  </div>;
}
