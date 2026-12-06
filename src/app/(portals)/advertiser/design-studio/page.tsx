import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { canAccessStudio } from "@/features/design-studio/access.mjs";
import { DesignStudio } from "@/features/design-studio/studio";

export const dynamic="force-dynamic";
export const metadata:Metadata={title:"Design Studio",robots:{index:false,follow:false}};
export default async function DesignStudioPage(){
 const requestHeaders=await headers();
 if(!await canAccessStudio(requestHeaders.get("cookie"),null))notFound();
 return <DesignStudio/>;
}
