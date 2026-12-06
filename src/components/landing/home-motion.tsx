"use client";

import * as React from "react";
import Image, { getImageProps } from "next/image";
import { motion, useReducedMotion, useScroll, useTransform } from "motion/react";
import { ClipboardCheck, MonitorPlay, UploadCloud, UserRound } from "lucide-react";
import type { LucideIcon } from "lucide-react";

/** Motion is progressive enhancement. The content is never conditional on animations. */
export function ScrollReveal({ children, className = "", delay = 0, direction = "up" }: {
  children: React.ReactNode;
  className?: string;
  delay?: number;
  direction?: "up" | "left" | "right";
}) {
  const reduced = useReducedMotion();
  const x = direction === "left" ? -26 : direction === "right" ? 26 : 0;
  const y = direction === "up" ? 26 : 0;
  return (
    <motion.div
      className={className}
      data-scroll-reveal
      initial={reduced ? false : { opacity: 1, x, y }}
      whileInView={reduced ? undefined : { opacity: 1, x: 0, y: 0 }}
      viewport={{ once: true, amount: 0.13, margin: "0px 0px -42px 0px" }}
      transition={{ duration: 0.62, delay, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </motion.div>
  );
}

// One responsive image selection avoids preloading both desktop and mobile artwork.
const heroImage = getImageProps({ src: "/images/hero/hero-city.webp", alt: "", fill: true, sizes: "100vw", loading: "eager", fetchPriority: "high" }).props;
const stillImage = getImageProps({ src: "/images/hero/hero-static.webp", alt: "", fill: true, sizes: "100vw" }).props;

/** Layered vehicle motion with a static mobile/reduced-motion image. */
export function CinematicHeroArt() {
  const reduced = useReducedMotion();
  const first = (x: number, delay: number) => ({
    initial: reduced ? false : { opacity: 0, x, y: 18 },
    animate: { opacity: 1, x: 0, y: 0 },
    transition: { duration: 1.15, delay, ease: [0.22, 1, 0.36, 1] as [number, number, number, number] },
  });
  return (
    <div className="av-hero-media absolute inset-0 overflow-hidden" aria-hidden="true">
      <picture className="av-hero-still absolute inset-0">
        <source media="(max-width: 1023px), (prefers-reduced-motion: reduce)" srcSet={stillImage.srcSet} sizes="100vw" />
        {/* Next getImageProps supplies the optimized responsive sources for this picture. */}
        <img {...heroImage} alt="" className="object-cover object-center" />
      </picture>
      <div className="av-hero-moving absolute inset-0">
        <motion.div className="av-vehicle av-vehicle-car" {...first(68, 0.25)}>
          <Image src="/images/hero/hero-car.png" alt="" fill sizes="360px" className="object-contain object-bottom" />
        </motion.div>
        <motion.div className="av-vehicle av-vehicle-bike" {...first(-70, 0.48)}>
          <Image src="/images/hero/hero-bike.png" alt="" fill sizes="260px" className="object-contain object-bottom" />
        </motion.div>
        <motion.div className="av-vehicle av-vehicle-auto" {...first(110, 0.78)}>
          <Image src="/images/hero/hero-auto.png" alt="" fill sizes="440px" className="object-contain object-bottom" />
        </motion.div>
        <svg className="av-hero-trail absolute inset-0 size-full" viewBox="0 0 1440 780" preserveAspectRatio="none" aria-hidden="true">
          <motion.path d="M690 708 C875 654 970 740 1135 680 S1340 684 1470 633" fill="none" stroke="#FF6A00" strokeWidth="7" strokeLinecap="round" opacity="0.25" initial={reduced ? false : { pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 1.5, delay: 0.78, ease: "easeOut" }} />
          <motion.path d="M690 708 C875 654 970 740 1135 680 S1340 684 1470 633" fill="none" stroke="#FF8A37" strokeWidth="2" strokeLinecap="round" initial={reduced ? false : { pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 1.5, delay: 0.78, ease: "easeOut" }} />
        </svg>
      </div>
      <div className="absolute inset-0 bg-[linear-gradient(90deg,rgba(3,21,44,.99)_0%,rgba(3,21,44,.94)_23%,rgba(3,21,44,.67)_43%,rgba(3,21,44,.12)_79%),linear-gradient(0deg,rgba(3,21,44,.80)_0%,transparent_35%)]" />
    </div>
  );
}

const steps: { title: string; text: string; icon: LucideIcon }[] = [
  { title: "Advertiser", text: "Uploads a creative and builds a campaign draft", icon: UploadCloud },
  { title: "Review", text: "A BlinkMyAd admin reviews the creative and campaign", icon: ClipboardCheck },
  { title: "Vehicle screen", text: "Approved ads play on assigned screens", icon: MonitorPlay },
  { title: "Driver partner", text: "Earnings are recorded for the driver carrying the screen", icon: UserRound },
];

function TimelineStep({ step, index, progress }: {
  step: (typeof steps)[number]; index: number; progress: ReturnType<typeof useScroll>["scrollYProgress"];
}) {
  const reduced = useReducedMotion();
  const scale = useTransform(progress, [index * .23, index * .23 + .13], [.985, 1]);
  const Icon = step.icon;
  return (
    <motion.li style={reduced ? { scale: 1 } : { scale }} className="relative z-10 flex min-h-64 flex-col items-start rounded-2xl border border-[#27517f] bg-[#09284c]/95 p-7 shadow-[0_20px_50px_rgba(0,0,0,.14)] sm:min-h-60">
      <span className="absolute -top-4 left-7 flex size-9 items-center justify-center rounded-full bg-[#FF6A00] font-heading font-extrabold text-[#041B3D] shadow-[0_4px_20px_rgba(255,106,0,.2)]">{index + 1}</span>
      <span className="mb-6 inline-flex size-15 items-center justify-center rounded-xl border border-[#4b7298] bg-[#143e68] text-[#cbe5ff]"><Icon className="size-8" aria-hidden="true" /></span>
      <h3 className="font-heading text-xl font-bold text-white">{step.title}</h3>
      <p className="mt-3 text-sm leading-6 text-[#c3d0e4]">{step.text}</p>
    </motion.li>
  );
}

export function CampaignTimeline() {
  const ref = React.useRef<HTMLOListElement>(null);
  const reduced = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start 88%", "end 36%"] });
  return (
    <div className="relative mt-18">
    <ol ref={ref} className="relative z-10 grid gap-9 md:grid-cols-4 md:gap-5" aria-label="Campaign review and playback process">
      {steps.map((step, index) => <TimelineStep key={step.title} step={step} index={index} progress={scrollYProgress} />)}
    </ol>
    <div className="pointer-events-none absolute bottom-20 left-[31px] top-8 w-[2px] bg-[#365779] md:bottom-auto md:left-10 md:right-10 md:top-24 md:h-[2px] md:w-auto" aria-hidden="true" />
    <motion.div style={reduced ? undefined : { scaleY: scrollYProgress }} className="pointer-events-none absolute bottom-20 left-[31px] top-8 w-[2px] origin-top bg-[#FF6A00] md:hidden" aria-hidden="true" />
    <motion.div style={reduced ? undefined : { scaleX: scrollYProgress }} className="pointer-events-none absolute left-10 right-10 top-24 hidden h-[2px] origin-left bg-[#FF6A00] md:block" aria-hidden="true" />
    </div>
  );
}

export {PilotMap as IndiaNetworkMap} from "./pilot-map";
