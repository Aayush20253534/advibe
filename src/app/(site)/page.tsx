import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight, Megaphone, CarFront, MapPin, Layers3, ShieldCheck, ChartNoAxesCombined, ImagePlus, CalendarCheck, MonitorPlay, CupSoda, Shirt, Package } from "lucide-react";
import { publicMetadata } from "@/config/public-metadata";
import { CampaignPreview, BrandGlyph } from "@/components/landing/campaign-preview";

import { HomepageLocations } from "@/components/landing/homepage-locations";
import "@/components/landing/phase-two-home.css";

export const metadata = publicMetadata("/", "Outdoor advertising. In motion.", "Put your brand on the journeys that matter. Explore BlinkMyAd vehicle advertising and create your next campaign, starting in Prayagraj.");

const formats = [
  { name: "Bike-mounted LED screens", image: "bike-rear", description: "The proposed first rollout format.", alt: "Illustrative bike-mounted advertising display", href: "/ad-formats#bike_rear", status: "Pilot priority" },
  { name: "Car interior screens", image: "car-interior", description: "Passenger-facing advertising.", alt: "Illustrative screen behind a car headrest", href: "/ad-formats#car_interior", status: "Coming soon" },
  { name: "Bike basket displays", image: null, description: "A future mobile display placement.", alt: "", href: "/contact", status: "Coming soon" },
  { name: "Helmet advertising", image: "helmet", description: "Physical branding on the move.", alt: "Illustrative branded helmet", href: "/ad-formats#helmet", status: "Coming soon" },
  { name: "Other formats", image: "auto-rear", description: "Autos, car rear screens and future outdoor formats.", alt: "Illustrative auto rickshaw screen", href: "/ad-formats", status: "Coming soon" },
] as const;

const benefits = [
  { icon: MapPin, title: "Targeted locations", text: "Plan around published Prayagraj areas." },
  { icon: Layers3, title: "Multiple formats", text: "Explore pilot and future placements." },
  { icon: ShieldCheck, title: "Clear campaign review", text: "Review creative, dates and costs before booking." },
  { icon: ChartNoAxesCombined, title: "Campaign reporting", text: "Review recorded delivery when available." },
];

const steps = [
  { icon: Megaphone, title: "Create a profile", text: "Set up an advertiser account." },
  { icon: ImagePlus, title: "Upload your ad", text: "Prepare your image or video for review." },
  { icon: MapPin, title: "Select locations", text: "Choose your preferred areas and formats." },
  { icon: CalendarCheck, title: "Review & launch", text: "Confirm inventory, quote and approval before launch." },
];

function BasketConcept() {
  return <svg viewBox="0 0 320 190" role="img" aria-label="Concept illustration of a bike basket-mounted screen" className="bma-home-basket-art">
    <defs><linearGradient id="basketBackdrop" x2="1" y2="1"><stop stopColor="#eaf0ff"/><stop offset="1" stopColor="#aebddd"/></linearGradient><linearGradient id="basketScreen" x2="1" y2="1"><stop stopColor="#1958f5"/><stop offset="1" stopColor="#192c76"/></linearGradient></defs>
    <rect width="320" height="190" fill="url(#basketBackdrop)"/><ellipse cx="160" cy="168" rx="105" ry="10" fill="#182d57" opacity=".14"/>
    <circle cx="83" cy="144" r="25" fill="#202a39"/><circle cx="83" cy="144" r="12" fill="#aeb8c9"/><circle cx="243" cy="144" r="25" fill="#202a39"/><circle cx="243" cy="144" r="12" fill="#aeb8c9"/>
    <path d="M83 141L119 103H194L243 141H151L119 103" fill="none" stroke="#354865" strokeWidth="10" strokeLinejoin="round"/><path d="M225 135L209 73L229 66" fill="none" stroke="#354865" strokeWidth="7" strokeLinecap="round"/><path d="M145 94H190" stroke="#252d39" strokeWidth="12" strokeLinecap="round"/>
    <rect x="60" y="31" width="94" height="74" rx="7" fill="#162033"/><rect x="67" y="38" width="80" height="60" rx="4" fill="url(#basketScreen)"/><text x="107" y="64" fill="white" fontSize="12" textAnchor="middle" fontWeight="700">YOUR</text><text x="107" y="80" fill="white" fontSize="12" textAnchor="middle" fontWeight="700">BRAND</text>
  </svg>;
}

function StudioArtwork() {
  return <svg viewBox="0 0 500 225" className="bma-home-studio-art" role="img" aria-label="Illustrative branded bottle, paper cup, napkin and T-shirt product concepts">
    <defs><linearGradient id="studioBottle"><stop stopColor="#b8c8e9"/><stop offset=".45" stopColor="#fff"/><stop offset="1" stopColor="#9eafd2"/></linearGradient><linearGradient id="studioCup"><stop stopColor="#d3dbea"/><stop offset=".5" stopColor="#fff"/><stop offset="1" stopColor="#bbc8df"/></linearGradient><linearGradient id="studioShirt"><stop stopColor="#fff"/><stop offset="1" stopColor="#ccd7eb"/></linearGradient></defs>
    <ellipse cx="250" cy="199" rx="222" ry="14" fill="#29497a" opacity=".10"/>
    <rect x="53" y="25" width="34" height="23" rx="4" fill="#263d68"/><rect x="44" y="46" width="52" height="142" rx="18" fill="url(#studioBottle)"/><path d="M44 118H96V165H44Z" fill="#1958f5"/><text x="70" y="144" fill="#fff" fontSize="9" fontWeight="700" textAnchor="middle">BMA</text>
    <path d="M125 86H208L195 188H139Z" fill="url(#studioCup)" stroke="#bac9df"/><rect x="121" y="78" width="91" height="12" rx="5" fill="#263d68"/><path d="M134 137L201 121L197 154L137 167Z" fill="#1958f5"/><text x="168" y="148" fill="#fff" fontSize="10" fontWeight="700" textAnchor="middle">YOUR AD</text>
    <rect x="221" y="105" width="82" height="82" rx="3" fill="#d3dcea" transform="rotate(-8 262 146)"/><rect x="227" y="99" width="82" height="82" rx="3" fill="#fff" stroke="#c8d3e6" transform="rotate(-8 268 140)"/><path d="M236 169L301 130V169Z" fill="#1958f5"/><text x="266" y="137" fontSize="11" fontWeight="700" fill="#1958f5" textAnchor="middle">BMA</text>
    <path d="M366 58L387 48Q402 68 417 48L439 58L475 88L453 115L438 104V185H365V104L350 115L327 88Z" fill="url(#studioShirt)" stroke="#bdc9dd"/><path d="M365 155L438 131V185H365Z" fill="#1958f5"/><text x="402" y="111" fontSize="12" fontWeight="700" fill="#1958f5" textAnchor="middle">YOUR</text><text x="402" y="125" fontSize="12" fontWeight="700" fill="#1958f5" textAnchor="middle">BRAND</text>
  </svg>;
}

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
        <article className="bma-home-profile"><span className="bma-home-role-icon"><Megaphone aria-hidden="true" /></span><div><h3>I’m an advertiser</h3><p>Plan a local campaign, upload your creative and review the right placements for your brand.</p><Link className="bma-ref-button" href="/signup?role=advertiser">Create advertiser account <ArrowUpRight aria-hidden="true" /></Link><Link className="bma-home-small-link" href="/for-advertisers">Explore advertiser features</Link></div></article>
        <article className="bma-home-profile"><span className="bma-home-role-icon bma-home-role-partner"><CarFront aria-hidden="true" /></span><div><h3>I’m a driving partner</h3><p>Apply to join our network and explore advertising opportunities for your vehicle.</p><Link className="bma-ref-button" href="/signup?role=driver">Apply as a driving partner <ArrowUpRight aria-hidden="true" /></Link><Link className="bma-home-small-link" href="/for-drivers">Explore partner features</Link></div></article>
        <aside className="bma-home-benefits" aria-label="Platform benefits">{benefits.map(({icon:Icon,title,text})=><div key={title}><span><Icon aria-hidden="true" /></span><div><h3>{title}</h3><p>{text}</p></div></div>)}</aside>
      </div>
    </section>

    <section id="formats" className="bma-home-tint" aria-labelledby="formats-title"><div className="bma-ref-wrap bma-home-section">
      <div className="bma-home-section-head"><div><p className="bma-ref-eyebrow">02 / The formats</p><h2 id="formats-title">Advertising formats</h2><p>Different journeys. One powerful presence.</p></div><Link href="/ad-formats" className="bma-ref-text-link">View all formats <ArrowUpRight aria-hidden="true" /></Link></div>
      <div className="bma-ref-format-grid bma-home-formats">{formats.map(format=><article className="bma-ref-format bma-home-format" key={format.name}>
        <Link href={format.href} className="bma-ref-format-photo" aria-label={`Explore ${format.name}`}>{format.image?<Image src={`/images/blinkmyad/ad-formats/${format.image}.webp`} alt={format.alt} fill sizes="(min-width: 1100px) 20vw, (min-width: 701px) 33vw, 50vw"/>:<BasketConcept />}</Link>
        <div className="bma-home-format-copy"><span className="bma-home-format-status">{format.status}</span><h3>{format.name}</h3><p>{format.description}</p></div>
      </article>)}</div><p className="bma-home-note">Illustrative placements. No screen availability or installation is implied; booking is subject to confirmation.</p>
    </div></section>

    <section id="how-it-works" className="bma-ref-wrap bma-home-section bma-home-plan" aria-labelledby="journey-title">
      <div className="bma-home-process-copy"><p className="bma-ref-eyebrow">03 / From plan to placement</p><h2 id="journey-title">How it works</h2><p>A clear way forward for your next campaign.</p>
        <ol className="bma-home-steps" aria-label="How your campaign works">{steps.map(({icon:Icon,title,text},index)=><li key={title}><span className="bma-home-step-icon"><Icon aria-hidden="true" /></span><h3>{index+1}. {title}</h3><p>{text}</p></li>)}</ol>
        <svg className="bma-ref-route bma-home-route" viewBox="0 0 600 66" fill="none" aria-hidden="true"><path className="bma-ref-route-base" d="M10 50H330C350 50 350 26 373 26H600"/><path className="bma-ref-route-draw" d="M10 50H330C350 50 350 26 373 26H600" pathLength="1"/><circle cx="10" cy="50" r="7"/></svg>
        <Link href="/how-it-works" className="bma-ref-text-link">See the full process <ArrowUpRight aria-hidden="true"/></Link>
      </div>
      <HomepageLocations />
    </section>

    <section className="bma-home-tint" aria-label="Explore BlinkMyAd tools"><div className="bma-ref-wrap bma-home-section bma-home-tools">
      <article className="bma-home-tool bma-home-tool-dashboard"><div className="bma-home-tool-heading"><MonitorPlay aria-hidden="true"/><div><h2>Advertiser dashboard</h2><p>Manage campaigns from one workspace.</p></div></div><CampaignPreview /><p className="bma-home-note">Interactive illustration, not live account data.</p><Link href="/login" className="bma-home-small-link">Sign in to your dashboard <ArrowUpRight aria-hidden="true"/></Link></article>
      <article id="design-studio" className="bma-home-tool bma-home-studio"><div className="bma-home-tool-heading"><Package aria-hidden="true"/><div><h2>Design Studio</h2><p>Branded products, designed around your business.</p></div><span className="bma-home-format-status">Coming soon</span></div>
        <ul className="bma-home-product-categories" aria-label="Planned product categories"><li>Water bottles</li><li>Paper cups</li><li>Napkins</li><li>Sachets</li><li>T-shirts</li></ul>
        <StudioArtwork />
        <div className="bma-home-studio-foot"><span><CupSoda aria-hidden="true"/> Product sizes</span><span><ImagePlus aria-hidden="true"/> Logo & artwork</span><span><Shirt aria-hidden="true"/> Custom branding</span></div>
        <p className="bma-home-note">Concept preview. Product pricing, minimum quantities and ordering are not available yet.</p><Link href="/contact" className="bma-ref-button">Ask about Design Studio <ArrowUpRight aria-hidden="true"/></Link>
      </article>
    </div></section>

    <section className="bma-ref-city" aria-labelledby="city-title"><div className="bma-ref-wrap bma-ref-city-inner"><div className="bma-ref-city-copy"><p className="bma-ref-eyebrow">04 / Our first city</p><h2 id="city-title">Big ambition.<br />Starting in Prayagraj.</h2><p>A focused city pilot. Built around the places people move, meet and discover.</p><Link href="/locations" className="bma-ref-button bma-ref-button-outline">Explore Prayagraj <ArrowUpRight aria-hidden="true" /></Link></div><figure className="bma-ref-city-figure"><Image src="/images/blinkmyad/homepage/05-prayagraj-city.webp" alt="Illustrative white Prayagraj riverfront diorama with electric rickshaws following a blue route beside the ghats and bridge" width={1942} height={809} sizes="(min-width: 701px) 69vw, 100vw" /><video className="bma-ref-city-video" autoPlay muted loop playsInline preload="none" poster="/images/blinkmyad/homepage/05-prayagraj-city.webp" aria-hidden="true" tabIndex={-1}><source src="/images/blinkmyad/homepage/05-prayagraj-city.mp4" type="video/mp4" /></video></figure></div></section>

    <section className="bma-ref-closing" aria-labelledby="closing-title"><div className="bma-ref-wrap bma-ref-closing-inner"><h2 id="closing-title">Let’s get<br />your brand moving.</h2><div className="bma-ref-closing-action"><p>Outdoor, mobile and future branded products.</p><Link href="/signup?role=advertiser" className="bma-ref-button bma-ref-button-white">Create a campaign <ArrowUpRight aria-hidden="true" /></Link></div><BrandGlyph className="bma-ref-closing-glyph" /></div></section>
  </div>;
}
