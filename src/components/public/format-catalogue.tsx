import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight, Bell, CheckCircle2, Info, LockKeyhole } from "lucide-react";

const formats = [
  {id:"bike_rear",file:"bike-rear",title:"Bike bag screen",description:"A high-impact digital screen on the rider’s rear bag, visible to traffic behind.",category:"Mobile",pilot:true},
  {id:"car_interior",file:"car-interior",title:"Car interior screen",description:"A seat-back screen that reaches passengers during the ride.",category:"In-vehicle",pilot:false},
  {id:"bike_basket",file:"basket",title:"Bike basket display",description:"A rear LED screen mounted on an enclosed delivery box for visibility on city streets.",category:"Mobile",pilot:false},
  {id:"auto_interior",file:"auto-interior",title:"Auto-rickshaw interior screen",description:"A passenger-facing display inside auto-rickshaws.",category:"In-vehicle",pilot:false},
  {id:"led_van",file:"van",title:"LED van",description:"A high-impact mobile screen for city-wide brand visibility.",category:"Large-format mobile",pilot:false},
  {id:"digital_billboard",file:"billboard",title:"Roadside digital billboard",description:"Large-format outdoor screens at high-traffic locations.",category:"Fixed outdoor",pilot:false},
  {id:"bus_interior",file:"bus",title:"Bus seat-back screen",description:"Passenger-facing screens inside city buses for extended reach.",category:"In-vehicle",pilot:false},
  {id:"traffic_pole",file:"traffic-pole",title:"Traffic Pole Screens",description:"Pole-mounted digital displays for visibility along busy city corridors.",category:"Fixed outdoor",pilot:false},
] as const;

export function FormatCatalogue(){
  return <div className="bma-format-catalogue bma-v2-catalogue">
    <ul className="bma-v2-grid" aria-label="All eight advertising formats">
      {formats.map(item=><li key={item.id} id={item.id}>
        <article className={"bma-v2-card"+(item.pilot?" bma-v2-card-pilot":" bma-v2-card-locked")}>
          <div className="bma-v2-card-image">
            <Image src={`/images/blinkmyad/homepage/formats/${item.file}.webp`} alt={`Illustrative ${item.title.toLowerCase()} placement`} fill sizes="(max-width: 479px) 90vw, (max-width: 900px) 45vw, 24vw"/>
            <span className={"bma-v2-status"+(item.pilot?" bma-v2-status-pilot":"")}>{item.pilot?<CheckCircle2 aria-hidden="true"/>:<LockKeyhole aria-hidden="true"/>}{item.pilot?"Pilot priority":"Coming soon"}</span>
          </div>
          <div className="bma-v2-card-copy">
            <p className="bma-v2-category">{item.category}</p>
            <h3>{item.title}</h3><p>{item.description}</p>
            {item.pilot?<Link href="/signup?role=advertiser" className="bma-v2-card-action bma-v2-card-action-primary" aria-label="Plan a campaign using bike bag screen">Use this format <ArrowUpRight aria-hidden="true"/></Link>:
            <Link href="/contact#get-in-touch" className="bma-v2-card-action" aria-label={`Enquire about updates for ${item.title}`}>Ask for updates <Bell aria-hidden="true"/></Link>}
          </div>
        </article>
      </li>)}
    </ul>
    <p id="future" className="bma-v2-notice"><Info aria-hidden="true"/>All images are illustrative. Bike bag is the current pilot priority; booking depends on verified inventory and approval. The seven coming-soon formats are locked and cannot be booked. Update enquiries do not create a notification subscription.</p>
  </div>;
}
