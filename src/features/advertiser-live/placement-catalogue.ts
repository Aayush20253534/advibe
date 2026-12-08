// The advertiser marketplace and campaign builder share these concept cards.
// Catalogue visibility is not booking or technical support.
const artRoot = "/images/blinkmyad/ad-formats/";

export const campaignPlacement = "bike_rear";

export const advertiserPlacementCatalogue = [
 {id:campaignPlacement,name:"Bike bag screens",image:artRoot+"bike-bag-portrait.webp",description:"Vertical LED display on the rider’s wearable backpack",status:"Pilot priority"},
 {id:"car_interior",name:"Car interior screens",image:artRoot+"car-interior.webp",description:"In-vehicle passenger display",status:"Future concept"},
 {id:"basket",name:"Bike basket displays",image:artRoot+"basket.webp",description:"Display on an enclosed bike delivery box",status:"Future concept"},
 {id:"auto_interior",name:"Auto interior screens",image:artRoot+"auto-interior.webp",description:"Passenger-facing auto-rickshaw display",status:"Future concept"},
 {id:"van",name:"LED vans",image:artRoot+"van.webp",description:"Vehicle-mounted LED display",status:"Future concept"},
 {id:"billboard",name:"Billboards",image:artRoot+"billboard.webp",description:"Large-format outdoor placement",status:"Future concept"},
 {id:"bus",name:"Bus seat-back screens",image:artRoot+"bus.webp",description:"Seat-back display inside a bus",status:"Future concept"},
 {id:"traffic_pole",name:"Traffic Pole Screens",image:"/images/blinkmyad/homepage/formats/traffic-pole-landscape.webp",description:"Pole-mounted display for city corridors",status:"Future concept"},
] as const;
