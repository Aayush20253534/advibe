import type {Metadata} from "next";
import {SlotOrderReview} from "@/features/admin-live/slot-order-review";

export const metadata:Metadata={title:"Slot order approvals",robots:{index:false,follow:false}};
export default function Page(){return <SlotOrderReview/>;}
