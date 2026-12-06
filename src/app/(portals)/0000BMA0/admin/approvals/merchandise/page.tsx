import type {Metadata} from "next";
import {StudioReviewQueue} from "@/features/design-studio/review-queue";

export const metadata:Metadata={title:"Merchandise quote reviews",robots:{index:false,follow:false}};
export default function Page(){return <StudioReviewQueue/>;}
