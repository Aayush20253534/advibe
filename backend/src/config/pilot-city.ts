import type { Prisma } from "@prisma/client";
import { HttpError } from "../lib/http-error.js";

export const publishedPilotCity = {state:"PUBLISHED",isPilot:true} as const;
export const pilotCitySelect = {id:true,slug:true,name:true,timeZone:true,countryCode:true,centerLat:true,centerLng:true} as const;

export function getPilotCity(db:Pick<Prisma.TransactionClient,"city">) {
  return db.city.findFirst({where:publishedPilotCity,select:pilotCitySelect});
}

export function matchesPilotCity(pilot:{name:string;slug:string}|null, city:string|null|undefined):boolean {
  const normalized=city?.trim().normalize("NFKC").toLowerCase();
  return Boolean(pilot&&normalized&&(normalized===pilot.slug||normalized===pilot.name.normalize("NFKC").toLowerCase()));
}

/** Driver applications can be opened separately without changing the public pilot. */
export function getDriverOnboardingCities(db:Pick<Prisma.TransactionClient,"city">) {
  return db.city.findMany({
    where:{state:"PUBLISHED",OR:[{isPilot:true},{driverOnboardingEnabled:true}]},
    orderBy:[{isPilot:"desc"},{name:"asc"},{id:"asc"}],
    select:{id:true,name:true,slug:true},
  });
}

export async function assertDriverOnboardingCity(db:Pick<Prisma.TransactionClient,"city">, city:string|null|undefined){
  const available=await getDriverOnboardingCities(db);
  const selected=available.find(candidate=>matchesPilotCity(candidate,city));
  if(!selected) throw new HttpError(422,"CITY_NOT_LAUNCHED",available.length
    ? "Choose a city currently accepting driver applications"
    : "No city is currently accepting driver applications");
  return selected;
}
