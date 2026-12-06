import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight, PlayCircle, Eye, Layers3, Zap, UsersRound, ChartNoAxesCombined, Sparkles, Leaf } from "lucide-react";
import { publicMetadata } from "@/config/public-metadata";
import "./about.css";

export const metadata = publicMetadata(
  "/about",
  "About BlinkMyAd | Vision & Mission",
  "Learn about BlinkMyAd's vision for a city-first outdoor advertising network connecting brands and driver partners, beginning with the Lucknow pilot.",
);
const root = "/images/blinkmyad/homepage/";
const pillars = [
  { title: "Real visibility", text: "Designed for high-traffic, everyday city routes.", icon: Eye },
  { title: "Flexible and scalable", text: "Multiple format concepts for different campaign goals.", icon: Layers3 },
  { title: "Built for local impact", text: "Start locally and grow with verified on-ground reach.", icon: Zap },
];
const values = [
  { title: "Trust", text: "Transparent availability, human review and responsible data handling.", icon: UsersRound },
  { title: "Impact", text: "Report recorded delivery, not projections as results.", icon: ChartNoAxesCombined },
  { title: "Simplicity", text: "A straightforward campaign planning experience.", icon: Sparkles },
  { title: "Responsible growth", text: "City-first, people-first and clear about what is ready.", icon: Leaf },
];

export default function AboutPage() {
  return (
    <div className="bma-about bma-about-v2">
      <section className="bma-about-hero" aria-labelledby="about-title">
        <div className="bma-about-container bma-about-hero-inner">
          <div className="bma-about-hero-copy">
            <p className="bma-about-eyebrow">About BlinkMyAd</p>
            <h1 id="about-title"><span>Built for brands.</span><span>Made for the move.</span></h1>
            <p className="bma-about-hero-description">Vehicle-screen advertising designed to put your brand in front of real people, on real routes, every day.</p>
            <div className="bma-about-actions">
              <Link href="/signup?role=advertiser" className="bma-about-button">Create a campaign <ArrowUpRight aria-hidden="true"/></Link>
              <a href="#our-story" className="bma-about-button bma-about-button-secondary"><PlayCircle aria-hidden="true"/> Watch overview</a>
            </div>
          </div>
          <figure className="bma-about-hero-art">
            <Image src={root+"06-lucknow-city-concept.webp"} alt="Illustrative Lucknow city architecture and vehicle advertising concepts" fill preload sizes="(max-width: 850px) 100vw, 65vw"/>
            <figcaption>Lucknow pilot · illustrative placement concepts</figcaption>
          </figure>
        </div>
      </section>
      <div className="bma-about-container">
        <section id="our-story" className="bma-about-editorial bma-about-story-v2" aria-labelledby="why-heading">
          <div className="bma-about-editorial-copy">
            <p className="bma-about-eyebrow">Our story</p>
            <h2 id="why-heading">Taking outdoor advertising from static to <em>in motion.</em></h2>
            <p>BlinkMyAd started with a simple idea — to make outdoor advertising more accessible, flexible and local. By exploring everyday vehicles like bikes, autos and cars as media, we aim to turn regular city movement into meaningful brand visibility.</p>
          </div>
          <figure className="bma-about-video">
            <video controls playsInline preload="none" poster={root+"formats/bike-rear.webp"} aria-label="BlinkMyAd illustrative vehicle advertising overview">
              <source src={root+"01-hero-fleet.mp4"} type="video/mp4"/>
              Your browser does not support video playback.
            </video>
            <figcaption>Concept overview · not footage of confirmed installations or live coverage.</figcaption>
          </figure>
        </section>
        <section className="bma-about-mission" aria-labelledby="mission-title">
          <div>
            <p className="bma-about-eyebrow">Our mission</p>
            <h2 id="mission-title">What we’re<br/> building</h2>
          </div>
          <p className="bma-about-mission-copy">A modern, city-first advertising network that helps brands reach real people in relevant, high-visibility moments across everyday travel.</p>
          <div className="bma-about-mission-art" aria-hidden="true"/>
        </section>
        <div className="bma-about-pillar-grid" aria-label="Our mission priorities">
          {pillars.map(({title,text,icon:Icon})=><article key={title} className="bma-about-mini"><span className="bma-about-icon-tile"><Icon aria-hidden="true"/></span><div><h3>{title}</h3><p>{text}</p></div></article>)}
        </div>
        <section className="bma-about-editorial bma-about-approach" aria-labelledby="approach-title">
          <div className="bma-about-editorial-copy">
            <p className="bma-about-eyebrow">Our approach</p>
            <h2 id="approach-title">Built for<br/> the <em>real world.</em></h2>
            <p>We combine technology, driver partner verification and a simple campaign flow to build practical outdoor advertising for Indian cities. The bike bag screen is our Lucknow pilot priority; other formats are coming soon.</p>
          </div>
          <figure className="bma-about-approach-art">
            <Image src={root+"01-hero-fleet.webp"} alt="Illustrative vehicle advertising network with multiple placement concepts" fill sizes="(max-width: 850px) 92vw, 58vw"/>
            <figcaption>Placement concepts · availability subject to confirmation</figcaption>
          </figure>
        </section>
        <section className="bma-about-values" aria-label="Our values">
          <p className="bma-about-eyebrow">Our values</p>
          <div className="bma-about-value-grid">
            {values.map(({title,text,icon:Icon})=><article key={title} className="bma-about-mini"><span className="bma-about-icon-tile"><Icon aria-hidden="true"/></span><div><h3>{title}</h3><p>{text}</p></div></article>)}
          </div>
        </section>
      </div>
      <section className="bma-about-cta" aria-labelledby="about-cta-heading">
        <div className="bma-about-cta-inner">
          <h2 id="about-cta-heading">Be part of a<br/><em>moving media network.</em></h2>
          <p>Run a campaign or partner with us and reach real people, across real routes.</p>
          <Link href="/signup?role=advertiser" className="bma-about-contact">Create a campaign <ArrowUpRight aria-hidden="true"/></Link>
        </div>
      </section>
    </div>
  );
}
