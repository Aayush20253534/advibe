import { Router } from "express";
import { z } from "zod";
import type { AppConfig } from "../../config/env.js";
import { HttpError } from "../../lib/http-error.js";
import { requireAdminToolMfa } from "../auth/policy.js";
import type { AuthDependencies } from "../auth/routes.js";
import { takeAuthRateSlot } from "../auth/throttle.js";
import { admin, advertiser, mutation } from "../pricing/guard.js";

const workflow = z.enum(["onboarding", "campaign"]);
const issue = z.enum(["load_failed","upload_failed","save_failed","submit_failed","validation","quote_failed","unavailable"]);
const observation = z.discriminatedUnion("workflow", [
  z.strictObject({workflow:z.literal("onboarding"),step:z.enum(["profile","documents","terms","approval"]),issue:issue.optional()}),
  z.strictObject({workflow:z.literal("campaign"),step:z.enum(["details","formats","creative","locations","schedule","review","saved"]),issue:issue.optional()}),
]);
const query = z.strictObject({
  workflow:workflow.optional(),
  issues:z.literal("true").optional(),
  days:z.enum(["1","7","30"]).default("7"),
  limit:z.enum(["25","50","100"]).default("50"),
  userId:z.uuid().optional(),
});
const daysMs = (days:number)=>days*86400000;

export function createWorkflowProgressRouter(config:AppConfig,{db,settings}:AuthDependencies){
  const router=Router();
  router.post("/me/workflow-progress",async(req,res)=>{
    const actor=await advertiser(req,db,settings);
    mutation(req,config,actor,settings.secret);
    await takeAuthRateSlot(db,settings,"workflow-progress-write",actor.userId,40,60);
    const parsed=observation.safeParse(req.body);
    if(Object.keys(req.query).length||!parsed.success)throw new HttpError(422,"INVALID_OBSERVATION","Choose a supported workflow observation");
    const {workflow,step,issue}=parsed.data;
    if(workflow==="campaign"&&!actor.advertiserKycApproved)
      throw new HttpError(403,"ADVERTISER_KYC_REQUIRED","Complete advertiser onboarding before accessing the campaign workspace");
    // A single row per account and workflow. The database, never the browser, sets the observed time.
    await db.$executeRaw`
      INSERT INTO "AdvertiserWorkflowProgress" ("userId","workflow","step","observedAt","issue","issueStep","issueAt")
      VALUES (${actor.userId}::uuid,${workflow},${step},statement_timestamp(),${issue??null},
        ${issue?step:null},CASE WHEN ${Boolean(issue)} THEN statement_timestamp() ELSE NULL END)
      ON CONFLICT ("userId","workflow") DO UPDATE SET
        "step"=EXCLUDED."step","observedAt"=EXCLUDED."observedAt",
        "issue"=COALESCE(EXCLUDED."issue","AdvertiserWorkflowProgress"."issue"),
        "issueStep"=COALESCE(EXCLUDED."issueStep","AdvertiserWorkflowProgress"."issueStep"),
        "issueAt"=COALESCE(EXCLUDED."issueAt","AdvertiserWorkflowProgress"."issueAt")
      WHERE "AdvertiserWorkflowProgress"."observedAt" <= EXCLUDED."observedAt"
    `;
    res.set("Cache-Control","no-store").json({data:{recorded:true}});
  });
  router.get("/admin/workflow-progress",async(req,res)=>{
    const actor=await admin(req,db,settings);
    requireAdminToolMfa(actor,settings,"workflow-read");
    await takeAuthRateSlot(db,settings,"workflow-progress-read",actor.userId,90,60);
    const parsed=query.safeParse(req.query);
    if(!parsed.success)throw new HttpError(422,"INVALID_FILTER","Check the workflow, account ID and date filters");
    const {workflow,issues,userId,days,limit}=parsed.data;
    const cutoff=new Date(Date.now()-daysMs(Number(days)));
    const take=Number(limit);
    const rows=await db.advertiserWorkflowProgress.findMany({
      where:{observedAt:{gte:cutoff},workflow,userId,user:{role:"ADVERTISER",status:"ACTIVE"},...(issues?{issueAt:{gte:cutoff}}:{})},
      select:{userId:true,workflow:true,step:true,observedAt:true,issue:true,issueAt:true,issueStep:true,user:{select:{displayName:true}}},
      orderBy:[{observedAt:"desc"},{userId:"asc"},{workflow:"asc"}],take:take+1,
    });
    res.set("Cache-Control","private, no-store").json({data:{
      rows:rows.slice(0,take).map(({user,...row})=>({
        ...(row.issueAt&&row.issueAt>=cutoff?row:{...row,issue:null,issueAt:null,issueStep:null}),
        accountName:user.displayName,
      })),
      limit:take,truncated:rows.length>take,
    }});
  });
  return router;
}
