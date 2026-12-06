import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight, Megaphone, MapPin, Layers3, ShieldCheck, ChartNoAxesCombined, ImagePlus, CalendarCheck, MonitorPlay, UserRound, ArrowRight, Info } from "lucide-react";
import { publicMetadata } from "@/config/public-metadata";
import { CampaignPreview, BrandGlyph } from "@/components/landing/campaign-preview";

import { HomepageLocations } from "@/components/landing/homepage-locations";
import "@/components/landing/phase-two-home.css";
import "@/components/landing/home-premium-middle.css";

export const metadata = publicMetadata("/", "Outdoor advertising. In motion.", "Put your brand on the journeys that matter. Explore BlinkMyAd vehicle advertising and create your next campaign, starting in Prayagraj.");

const formats = [
  { name: "Bike bag screens", image: "bike-rear", description: "The proposed first rollout format.", alt: "Illustrative advertising display mounted on a motorcycle rider’s backpack", href: "/ad-formats#bike_rear", status: "Pilot priority" },
  { name: "Car interior screens", image: "car-interior", description: "Passenger-facing advertising.", alt: "Illustrative screen behind a car headrest", href: "/ad-formats#car_interior", status: "Future concept" },
  { name: "Bike basket displays", image: "basket", description: "A future mobile display placement.", alt: "Concept screen fixed to a scooter cargo basket", href: "/ad-formats#future", status: "Future concept" },
  { name: "Auto interior screens", image: "auto-interior", description: "A central display facing passengers.", alt: "Concept display behind an auto driver", href: "/ad-formats#future", status: "Future concept" },
] as const;

const benefits = [
  { icon: MapPin, title: "Targeted locations", text: "Plan around published Prayagraj areas." },
  { icon: Layers3, title: "Multiple formats", text: "Explore pilot and future placements." },
  { icon: ShieldCheck, title: "Clear campaign review", text: "Review creative, dates and costs before booking." },
  { icon: ChartNoAxesCombined, title: "Campaign reporting", text: "Review recorded delivery when available." },
];

const steps = [
  { icon: UserRound, title: "Create a profile", text: "Set up an advertiser account." },
  { icon: ImagePlus, title: "Upload your ad", text: "Prepare your image or video for review." },
  { icon: MapPin, title: "Select locations", text: "Choose your preferred areas and formats." },
  { icon: CalendarCheck, title: "Review & launch", text: "Confirm inventory, quote and approval before launch." },
];

export default function HomePage() {
  return <div className="bma-reference-home">
    <section className="bma-ref-hero" aria-labelledby="hero-title">
      <Image className="bma-ref-hero-art" src="/images/blinkmyad/homepage/01-hero-fleet.webp" alt="Illustrative concept of BlinkMyAd advertising on a white electric rickshaw and sedan" fill priority fetchPriority="high" sizes="100vw" unoptimized />
      <video
        className="bma-ref-hero-video"
        autoPlay
        muted
        loop
        playsInline
        preload="metadata"
        poster="/images/blinkmyad/homepage/01-hero-fleet.webp"
        aria-hidden="true"
        tabIndex={-1}
      >
        <source src="/images/blinkmyad/homepage/01-hero-fleet.mp4" type="video/mp4" />
      </video>
      <div className="bma-ref-wrap bma-ref-hero-inner"><div className="bma-ref-hero-copy">
        <p className="bma-ref-eyebrow bma-ref-hero-eyebrow"><span aria-hidden="true" />Outdoor advertising. In motion.</p>
        <h1 id="hero-title"><span>Turn heads.</span><span>Own the</span><span>streets.</span></h1>
        <p className="bma-ref-intro">Put your brand on the journeys that matter.<br className="bma-ref-desktop-break" /> Vehicle advertising, built around your campaign.</p>
        <div className="bma-ref-hero-actions"><Link className="bma-ref-button" href="/signup?role=advertiser">Create a campaign <ArrowUpRight aria-hidden="true" /></Link><Link className="bma-home-hero-secondary" href="/signup?role=driver">Become a driving partner <ArrowUpRight aria-hidden="true" /></Link></div>
      </div></div>
      <p className="bma-ref-hero-caption">Built for real-world attention.</p>
    </section>

    <div className="bma-home-proof-band"><div className="bma-ref-wrap bma-home-proof" aria-label="The BlinkMyAd approach">
      <span><MapPin aria-hidden="true" />Prayagraj pilot</span><span><Layers3 aria-hidden="true" />Flexible formats</span><span><Megaphone aria-hidden="true" />Campaign control</span><span><ShieldCheck aria-hidden="true" />Quote before booking</span>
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
      <div className="bma-home-section-head"><div><p className="bma-ref-eyebrow">02 / The formats</p><h2 id="formats-title">Advertising formats</h2><p>Explore proposed placements for the Prayagraj pilot.</p></div><Link href="/ad-formats" className="bma-ref-text-link bma-premium-outline">View all formats <ArrowUpRight aria-hidden="true" /></Link></div>
      <div className="bma-ref-format-grid bma-home-formats">{formats.map((format,index)=><article className="bma-ref-format bma-home-format" key={format.name}>
        <Link href={format.href} className="bma-ref-format-photo" aria-label={`Explore ${format.name}`}><Image src={`/images/blinkmyad/ad-formats/${format.image}.webp`} alt={format.alt} fill sizes="(min-width: 1100px) 25vw, (min-width: 701px) 33vw, 50vw"/></Link>
        <div className="bma-home-format-copy"><div className="bma-premium-card-meta"><span className="bma-home-format-status"><span aria-hidden="true"/>{format.status}</span><span className="bma-premium-card-index">0{index+1}</span></div><h3>{format.name}</h3><p>{format.description}</p><Link className="bma-premium-card-link" href={format.href}>Explore format <ArrowRight size={15} aria-hidden="true"/></Link></div>
      </article>)}</div><p className="bma-home-note bma-premium-format-note"><Info size={15} aria-hidden="true"/>Illustrative placements. No screen availability or installation is implied; booking is subject to confirmation.</p>
    </div></section>

    <section id="how-it-works" className="bma-ref-wrap bma-home-section bma-home-plan bma-premium-plan" aria-labelledby="journey-title">
      <div className="bma-home-process-copy"><p className="bma-ref-eyebrow">03 / From plan to placement</p><h2 id="journey-title">How it works</h2><p>A clear way forward for your next campaign.</p>
        <ol className="bma-home-steps" aria-label="How your campaign works">{steps.map(({icon:Icon,title,text},index)=><li key={title}><div className="bma-premium-step-top"><span className="bma-home-step-icon"><Icon aria-hidden="true" /></span><span className="bma-premium-step-number">0{index+1}</span></div><div className="bma-premium-step-connector" aria-hidden="true"><i/></div><h3>{index+1}. {title}</h3><p>{text}</p></li>)}</ol>
        
        <Link href="/how-it-works" className="bma-ref-text-link">See the full process <ArrowUpRight aria-hidden="true"/></Link>
      </div>
      <HomepageLocations />
    </section>

    <section className="bma-home-tint bma-premium-showcase" aria-label="Explore BlinkMyAd tools"><div className="bma-ref-wrap bma-home-section bma-home-tools">
      <article className="bma-home-tool bma-home-tool-dashboard"><div className="bma-home-tool-heading"><div className="bma-premium-tool-title"><span className="bma-premium-tool-icon"><MonitorPlay aria-hidden="true"/></span><div><p className="bma-ref-eyebrow">Your campaign workspace</p><h2>Advertiser dashboard</h2><p>Manage campaigns from one workspace.</p></div></div><span className="bma-premium-demo-label"><span aria-hidden="true"/> Interactive preview</span></div><div className="bma-premium-product-frame"><div className="bma-premium-product-bar" aria-hidden="true"><span><i/><i/><i/></span><span>BLINKMYAD / ADVERTISER WORKSPACE</span><span>Preview</span></div><CampaignPreview /></div><div className="bma-premium-tool-footer"><p className="bma-home-note">Interactive illustration, not live account data.</p><Link href="/login" className="bma-premium-outline bma-ref-text-link">Sign in to your dashboard <ArrowUpRight aria-hidden="true"/></Link></div></article>
    </div></section>

    <section className="bma-ref-city" aria-labelledby="city-title"><div className="bma-ref-wrap bma-ref-city-inner"><div className="bma-ref-city-copy"><p className="bma-ref-eyebrow">04 / Our first city</p><h2 id="city-title">Big ambition.<br />Starting in Prayagraj.</h2><p>A focused city pilot. Built around the places people move, meet and discover.</p><Link href="/locations" className="bma-ref-button bma-ref-button-outline">Explore Prayagraj <ArrowUpRight aria-hidden="true" /></Link></div><figure className="bma-ref-city-figure"><Image src="/images/blinkmyad/homepage/05-prayagraj-city.webp" alt="Illustrative white Prayagraj riverfront diorama with electric rickshaws following a blue route beside the ghats and bridge" width={1942} height={809} sizes="(min-width: 701px) 69vw, 100vw" /><video className="bma-ref-city-video" autoPlay muted loop playsInline preload="none" poster="/images/blinkmyad/homepage/05-prayagraj-city.webp" aria-hidden="true" tabIndex={-1}><source src="/images/blinkmyad/homepage/05-prayagraj-city.mp4" type="video/mp4" /></video></figure></div></section>

    <section className="bma-ref-closing" aria-labelledby="closing-title"><div className="bma-ref-wrap bma-ref-closing-inner"><h2 id="closing-title">Let’s get<br />your brand moving.</h2><div className="bma-ref-closing-action"><p>Outdoor advertising, built around your campaign.</p><Link href="/signup?role=advertiser" className="bma-ref-button bma-ref-button-white">Create a campaign <ArrowUpRight aria-hidden="true" /></Link></div><BrandGlyph className="bma-ref-closing-glyph" /></div></section>
  </div>;
}
