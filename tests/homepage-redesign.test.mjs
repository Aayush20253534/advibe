import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const page = read("src/app/(site)/page.tsx");
const motion = read("src/components/landing/brand-experience.tsx");
const shell = read("src/components/layout/public-shell.tsx");
const css = read("src/components/landing/homepage.css");
const homepageFooter = read("src/components/landing/homepage-chrome.tsx");

test("public narrative retains advertiser, partner, format and location routes", () => {
  for (const href of ["/signup?role=advertiser", "/for-drivers", "/for-advertisers", "/ad-formats", "/locations", "/help-center"]) assert.ok((page + homepageFooter).includes(href),href);
  assert.match(page,/PilotCityHeading/);
  assert.doesNotMatch(page,/Lucknow pilot|Starting in Lucknow/);
  assert.match(page,/A focused city pilot/);
});
test("approved format artwork is prepared and represented as illustrative", () => {
  for (const asset of ["fleet", ...["bike-bag-portrait","basket","auto-interior","car-interior","bus","billboard","van"].map(name=>"ad-formats/"+name)]) assert.ok(existsSync(new URL(`../public/images/blinkmyad/${asset}.webp`,import.meta.url)),asset);
  assert.ok(!existsSync(new URL("../public/images/blinkmyad/ad-formats/helmet.webp",import.meta.url)));
  assert.match(page,/Illustrative concept/);
  assert.match(motion,/Illustrative concept/);
  assert.match(read("src/config/brand.ts"),/Blink My Ad Pvt Ltd/);
  assert.doesNotMatch(read("src/components/public/contact-enquiry.tsx"),/mailto:|support@advibe/);
});
test("format and campaign explainers expose their selected state and labelled content", () => {
  assert.match(motion,/aria-pressed=\{selected === index\}/);
  assert.match(motion,/aria-controls="format-stage"/);
  assert.match(motion,/aria-controls="campaign-explanation"/);
  assert.match(motion,/aria-live="polite"/);
  assert.doesNotMatch(motion,/setInterval/);
});
test("content is available without animation and respects reduced motion", () => {
  assert.match(motion,/prefers-reduced-motion: reduce/);
  assert.match(motion,/IntersectionObserver/);
  assert.match(motion,/observer.disconnect/);
  assert.match(css,/prefers-reduced-motion:reduce/);
  assert.match(css,/\.bma-reveal\{opacity:1;transform:none\}/);
  assert.match(css,/focus-within\{opacity:1/);
});
test("navigation keeps public pages, portals and keyboard focus containment", () => {
  for (const href of ["/about", "/contact", "/help-center", "/terms", "/privacy", "/advertiser", "/driver", "/signup", "/login"]) assert.ok(shell.includes(href),href);
  assert.match(shell,/trapOverlayTab/);
  assert.match(shell,/inert=\{mobileOpen\}/);
});


test("public placement catalogue and sample no longer advertise auto exterior or car rear-window screens", () => {
  for (const path of ["src/components/public/format-catalogue.tsx", "src/components/public/marketing-blocks.tsx", "src/components/public/driver-vehicle-tabs.tsx", "src/components/landing/campaign-preview.tsx", "src/components/landing/brand-experience.tsx", "src/app/(site)/about/page.tsx", "src/app/(site)/contact/page.tsx", "src/app/(site)/for-advertisers/page.tsx", "src/app/(site)/how-it-works/page.tsx"]) {
    assert.doesNotMatch(read(path), /auto[-_]rear|auto[-_]side|car[-_]rear|rear-window displays|rear or side screen/i, path);
  }
  assert.match(read("src/components/public/format-catalogue.tsx"), /seven coming-soon formats are locked and cannot be booked/);
});


test("placement master source and deterministic generation are present", () => {
  assert.ok(existsSync(new URL("../assets/placement-concepts/blue-wave-grid.png", import.meta.url)));
  assert.match(read("package.json"), /"prebuild": "npm run assets:placements"/);
  assert.match(read("scripts/prepare-placement-assets.mjs"), /1536/);
});


test("placement framing retains full source panels without additional cover cropping",()=>{
 assert.match(read("scripts/prepare-placement-assets.mjs"),/width: 768, height: 256/);
 assert.match(read("src/components/landing/phase-two-home.css"),/bma-home-format \.bma-ref-format-photo img \{ object-fit:contain/);
});


test("premium middle sections retain the hero video and interactive preview with truthful city artwork",()=>{
 assert.match(page,/bma-premium-formats/);assert.match(page,/bma-premium-plan/);assert.match(page,/bma-approved-workspace/);
 assert.match(page,/src="\/images\/blinkmyad\/homepage\/01-hero-fleet\.mp4"/);
 assert.match(page,/06-lucknow-city-concept\.webp/);
 assert.doesNotMatch(page,/05-prayagraj-city/);
 const premium=read("src/components/landing/home-premium-middle.css");
 assert.doesNotMatch(premium,/\.bma-ref-(hero|city|closing)/);
 assert.match(premium,/object-fit:contain/);
});

test("homepage and secondary pages share one light navbar and navigation",()=>{
 assert.match(shell,/primaryNavigation\.map/);
 assert.doesNotMatch(shell,/homeNavigation|inverse=\{isHome\}/);
 assert.doesNotMatch(read("src/components/landing/phase-two-home.css"),/data-homepage=.*> header/);
});

test("seven 1536×1024 concept images are independent of the collage build",async()=>{
 const {default:sharp}=await import("sharp");
 assert.match(page,/homepage\/formats\//);
 for(const name of ["bike-bag-portrait","car-interior","basket","auto-interior","van","billboard","bus"]){
  const src=new URL("../public/images/blinkmyad/homepage/formats/"+name+".webp",import.meta.url);
  const {width,height}=await sharp(readFileSync(src)).metadata();
  assert.deepEqual([width,height],[1536,1024]);
 }
});

test("compact homepage refinements preserve clear art and the interactive preview",()=>{
 const premium=read("src/components/landing/home-premium-middle.css");
 assert.match(premium,/@media\(min-width:1200px\)\{\s*\.bma-premium-formats \.bma-home-formats\{grid-template-columns:repeat\(6,minmax\(0,1fr\)\)/);
 assert.match(page,/name: "LED vans".*href: "\/ad-formats#led_van", status: "Future concept"/);
 assert.match(page,/name: "Traffic Pole Screens".*href: "\/ad-formats#traffic_pole", status: "Future concept"/);
 assert.match(premium,/min\(92%,880px\)/);
 assert.match(read("src/components/landing/phase-two-home.css"),/07-brand-in-motion\.webp/);
 assert.ok(existsSync(new URL("../public/images/blinkmyad/homepage/07-brand-in-motion.webp",import.meta.url)));
 assert.match(read("src/components/public/format-catalogue.tsx"),/Coming soon/);
});

test("pilot geography comes from the database and is selected via admin",()=>{
 assert.match(read("src/services/pilot-city.tsx"),/\/public\/pilot-city/);
 assert.match(read("src/features/admin-live/catalog.tsx"),/\/admin\/pilot-city/);
 assert.doesNotMatch(read("src/config/brand.ts"),/launchCity|Lucknow|Prayagraj/);
});


test("approved four-section homepage layout preserves safe claims and responsive styles",()=>{
 const approved=read("src/components/landing/home-approved-sections.css");
 for(const selector of ["bma-approved-plan","bma-approved-workspace","bma-approved-city","bma-approved-closing"]) {assert.ok(page.includes(selector));assert.ok(approved.includes(selector));}
 assert.match(page,/PilotCityHeading variant="badge"/);
 assert.match(page,/Illustrative interface, not live account data/);
 assert.match(page,/Subject to confirmation/);
 assert.doesNotMatch(page,/2\.8M|94K|1,000\+|2,500\+|\+32%/);
 assert.match(approved,/max-width:700px/);
 assert.match(page,/\/locations#coverage-explorer/);
});


test("Ad Formats approved layout displays eight placement concepts with only bike bag pilot priority",()=>{
 const catalogue=read("src/components/public/format-catalogue.tsx");
 const formatsPage=read("src/app/(site)/ad-formats/page.tsx");
 assert.equal((catalogue.match(/pilot:true/g)||[]).length,1);
 assert.equal((catalogue.match(/pilot:false/g)||[]).length,7);
 for(const file of ["bike-bag-portrait","car-interior","basket","auto-interior","van","billboard","bus","traffic-pole-landscape"]) assert.ok(catalogue.includes('file:"'+file+'"'));
 assert.match(catalogue,/cannot be booked/);
 assert.doesNotMatch(formatsPage,/Placements under consideration/);
 assert.match(formatsPage,/bma-v2-focus/);
 assert.match(catalogue,/\/contact#get-in-touch/);
});


test("approved About editorial layout uses real overview controls and clearly labelled concepts",()=>{
 const about=read("src/app/(site)/about/page.tsx");
 for(const section of ["bma-about-hero","bma-about-story-v2","bma-about-mission","bma-about-approach","bma-about-values","bma-about-cta"])assert.ok(about.includes(section),section);
 assert.match(about,/<video controls playsInline/);
 assert.match(about,/bike bag screen is our pilot priority/);
 assert.match(about,/illustrative placement concepts/i);
});

test("the dashboard map renders the published pilot from the city catalogue",()=>{
 const map=read("public/images/coverage/india-map.svg");
 const component=read("src/components/landing/pilot-map.tsx");
 assert.doesNotMatch(map,/Lucknow|Prayagraj|<circle/);
 assert.match(component,/usePilotCity\(\)/);
 assert.match(component,/city\.name/);
 assert.match(component,/centerLat/);
 assert.match(component,/centerLng/);
 assert.match(read("src/features/advertiser-live/reference-pages.tsx"),/<PilotMap\/>/);
});
