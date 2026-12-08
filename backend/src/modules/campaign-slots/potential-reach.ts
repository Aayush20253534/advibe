export type ReachRange={min:number;max:number};

/** A planning model, not a speed/traffic sensor or a count of viewers.
 * Each hour of screen airtime models potential exposure to 0.25%–1% of
 * the area population bounds, capped at the population bounds.
 */
export function potentialReach(population:{populationMin:number|null;populationMax:number|null},airtimeMs:number):ReachRange|null{
 const {populationMin:min,populationMax:max}=population;
 if(min===null||max===null||!Number.isSafeInteger(min)||!Number.isSafeInteger(max)||min<1||max<min||
  !Number.isSafeInteger(airtimeMs)||airtimeMs<0)return null;
 const ms=BigInt(airtimeMs);
 const lowerDenominator=1_440_000_000n,upperDenominator=360_000_000n;
 return {min:ms>=lowerDenominator?min:Number(BigInt(min)*ms/lowerDenominator),
  max:ms>=upperDenominator?max:Number((BigInt(max)*ms+upperDenominator-1n)/upperDenominator)};
}

/** Area visit benchmarks can support the model when resident population is unavailable. */
export function modeledViews(population:Parameters<typeof potentialReach>[0],visits:ReachRange|null,airtimeMs:number):ReachRange|null{
 return potentialReach(population,airtimeMs)??(visits
  ?potentialReach({populationMin:visits.min,populationMax:visits.max},airtimeMs):null);
}
