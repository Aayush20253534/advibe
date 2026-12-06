import type {Metadata} from "next";
import {SlotOrderReview} from "@/features/admin-live/slot-order-review";

export const metadata:Metadata={title:"Slot order approvals",robots:{index:false,follow:false}};
export default async function Page({searchParams}:{searchParams:Promise<{campaignId?:string|string[]}>}){
 const selected=(await searchParams).campaignId;
 const campaignId=typeof selected==="string"&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(selected)?selected:undefined;
 return <SlotOrderReview key={campaignId??"all"} campaignId={campaignId}/>;
}
