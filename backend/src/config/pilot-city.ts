/** Launch coverage, not a company address or a rewrite of historical records. */
export const PILOT_CITY={name:"Lucknow",slug:"lucknow"} as const;

export function isPilotCityName(city:string|null|undefined):boolean {
 return city?.trim().toLowerCase()===PILOT_CITY.slug;
}
