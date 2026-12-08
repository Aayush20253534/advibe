type DeliverySpendInput={
 paidBma:string;
 bookedSlots:number;
 durationSeconds:number;
 airtimeMs:number;
};

/** Attribute credit value to confirmed airtime at ₹1 per BMA, expressed in paise. */
export function deliveredSpendPaise({paidBma,bookedSlots,durationSeconds,airtimeMs}:DeliverySpendInput):bigint|null{
 if(!/^\d+$/.test(paidBma)||!Number.isSafeInteger(bookedSlots)||bookedSlots<=0
  ||!Number.isSafeInteger(durationSeconds)||durationSeconds<=0
  ||!Number.isSafeInteger(airtimeMs)||airtimeMs<0)return null;
 const totalMs=BigInt(bookedSlots)*BigInt(durationSeconds)*BigInt(1000);
 const usedMs=BigInt(airtimeMs);
 const paidPaise=BigInt(paidBma)*BigInt(100);
 if(usedMs>=totalMs)return paidPaise;
 return (paidPaise*usedMs+totalMs/BigInt(2))/totalMs;
}

export function formatSpendRupees(paise:bigint|null):string{
 if(paise===null)return "Unavailable";
 const absolute=paise<BigInt(0)?-paise:paise;
 const rupees=absolute/BigInt(100);
 const fraction=(absolute%BigInt(100)).toString().padStart(2,"0");
 return (paise<BigInt(0)?"−":"")+"₹"+rupees.toLocaleString("en-IN")+"."+fraction;
}

/** Combine net rupee bookings and fulfilled BMA at ₹1 per credit; never show a partial total. */
export function dashboardTotalSpendPaise(bookings:string|null|undefined,delivered:string|null|undefined):bigint|null{
 if(typeof bookings!=="string"||!/^-?\d+$/.test(bookings)||typeof delivered!=="string"||!/^\d+$/.test(delivered))return null;
 return BigInt(bookings)+BigInt(delivered);
}
