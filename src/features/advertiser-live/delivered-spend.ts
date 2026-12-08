type DeliverySpendInput={
 paidBma:string;
 bookedSlots:number;
 durationSeconds:number;
 airtimeMs:number;
};

/** Attribute the already-paid BMA proportionally to confirmed airtime, not play count. */
export function deliveredSpendHundredths({paidBma,bookedSlots,durationSeconds,airtimeMs}:DeliverySpendInput):bigint|null{
 if(!/^\d+$/.test(paidBma)||!Number.isSafeInteger(bookedSlots)||bookedSlots<=0
  ||!Number.isSafeInteger(durationSeconds)||durationSeconds<=0
  ||!Number.isSafeInteger(airtimeMs)||airtimeMs<0)return null;
 const totalMs=BigInt(bookedSlots)*BigInt(durationSeconds)*BigInt(1000);
 const usedMs=BigInt(airtimeMs);
 const paidHundredths=BigInt(paidBma)*BigInt(100);
 if(usedMs>=totalMs)return paidHundredths;
 return (paidHundredths*usedMs+totalMs/BigInt(2))/totalMs;
}

export function formatBmaHundredths(amount:bigint|null):string{
 if(amount===null)return "Unavailable";
 const suffix=(amount%BigInt(100)).toString().padStart(2,"0").replace(/0+$/,"");
 return (amount/BigInt(100)).toLocaleString("en-IN")+(suffix?"."+suffix:"")+" BMA";
}
