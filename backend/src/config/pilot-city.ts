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

export async function assertPilotDriverCity(db:Pick<Prisma.TransactionClient,"city">, city:string|null|undefined){
  const pilot=await getPilotCity(db);
  if(!matchesPilotCity(pilot,city))
    throw new HttpError(422,"CITY_NOT_LAUNCHED",pilot
      ? `Driver onboarding is available in ${pilot.name} only`
      : "Driver onboarding is unavailable until a pilot city is selected");
}
