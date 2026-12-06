import type {Metadata} from "next";
import {WorkflowMonitoring} from "@/features/admin-live/workflow-monitoring";

export const metadata:Metadata={title:"Workflow monitoring",robots:{index:false,follow:false}};

export default function Page(){return <WorkflowMonitoring/>;}
