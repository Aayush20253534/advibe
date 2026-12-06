/**
 * Activation requires an explicit reviewed policy. "none" preserves a perpetual
 * award by design; unset or malformed policy produces no promotional awards.
 */
export function promotionalExpiry(configured:string|undefined,awardedAt:Date):Date|null|undefined {
 if(configured==="none")return null;
 if(!configured||!/^[1-9][0-9]{0,3}$/.test(configured)||Number(configured)>3650)
  return undefined;
 return new Date(awardedAt.getTime()+Number(configured)*86_400_000);
}
