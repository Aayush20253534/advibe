import {internalAgreementVersion,requireDriverOnboardingAgreement} from "../drivers/agreement.js";
import {indiaRegionCode} from "../tokens/india-regions.js";
import {accountCityNameSchema,ensureBmaAccountId,referralCodeSchema} from "../tokens/account-id.js";
import {takeAuthRateSlot} from "../auth/throttle.js";
import {eligibleReferrer} from "../tokens/referral-awards.js";
import {recordAdvertiserOnboardingRewards} from "../tokens/onboarding-rewards.js";
import { storageKeyFor, cloudinaryConfig } from "../../integrations/cloudinary.js";
import { requireIntegration } from "../../config/integrations.js";
import { createHash, createHmac, randomUUID } from "node:crypto";
import type { DriverDocument, Prisma } from "@prisma/client";
import { Router, type Request, type Response, type NextFunction } from "express";
import { z } from "zod";
import type { AppConfig } from "../../config/env.js";
import { HttpError } from "../../lib/http-error.js";
import { validateBody } from "../../middleware/validate.js";
import { serializableTransaction } from "../../db/transaction.js";
import type { AuthDependencies } from "../auth/routes.js";
import { constantTimeHexMatch, mac } from "../auth/security.js";
import { resolvePrincipal, requireRole, type AuthPrincipal } from "../auth/policy.js";
import { executeIdempotent } from "../drivers/idempotency.js";
import { createPrivateKycStorage, type PrivateKycStorage } from "./storage.js";
import { getKycPolicy, type KycPolicy } from "./settings.js";

export interface KycDependencies { storage?: PrivateKycStorage; policy?: KycPolicy; }
const safe = (handler: (req: Request, res: Response) => Promise<void>) =>
  (req: Request, res: Response, next: NextFunction): void => { void handler(req, res).catch(next); };
const uploadInput = z.strictObject({
  applicationId: z.uuid(), kind: z.enum(["licence","registration","insurance","other","pan"]),
  contentType: z.enum(["application/pdf","image/jpeg","image/png"]),
  sizeBytes: z.int().min(1).max(10 * 1024 * 1024),
});
const scanInput = z.strictObject({
  eventId: z.string().min(8).max(100).regex(/^[A-Za-z0-9_-]+$/),
  documentId: z.uuid(), verdict: z.enum(["clean","rejected"]),
  sha256: z.string().regex(/^[0-9a-f]{64}$/), versionId: z.string().min(1).max(200),
  timestamp: z.int().positive(),
});
const agreementInput = z.strictObject({
  templateVersion: z.string().min(1).max(100),
  templateSha256: z.string().regex(/^[0-9a-f]{64}$/),
  privacyVersion: z.string().min(1).max(100),
  acceptAgreement: z.literal(true), privacyConsent: z.literal(true),
});
const docDecision = z.strictObject({
  decision: z.enum(["verified","rejected"]), reason: z.string().trim().min(8).max(1000),
});
const reviewInput = z.strictObject({
  decision: z.enum(["approved","rejected","changes_requested"]),
  reason: z.string().trim().min(8).max(2000),
});
function documentOutput(d: DriverDocument) {
  return { id: d.id, applicationId: d.applicationId, kind: d.kind.toLowerCase(),
    contentType: d.contentType, sizeBytes: d.sizeBytes, status: d.status.toLowerCase(),
    uploadedAt: d.uploadedAt?.toISOString() ?? null,
    reviewedAt: d.reviewedAt?.toISOString() ?? null,
    retentionUntil: d.retentionUntil.toISOString() };
}
function csrf(req: Request, config: AppConfig, principal: AuthPrincipal, settings: AuthDependencies["settings"]): void {
  const origin = req.get("origin");
  if (origin && !config.corsOrigins.includes(origin)) throw new HttpError(403, "ORIGIN_FORBIDDEN", "Origin not permitted");
  if (req.get("sec-fetch-site") === "cross-site") throw new HttpError(403, "CROSS_SITE_FORBIDDEN", "Cross-site mutation blocked");
  if (config.nodeEnv === "production" && !origin &&
      !["same-origin","same-site"].includes(req.get("sec-fetch-site") || "")) {
    throw new HttpError(403, "ORIGIN_REQUIRED", "Verified origin required");
  }
  if (!constantTimeHexMatch(req.get("x-csrf-token") || "", mac(settings, "csrf", principal.tokenHash)))
    throw new HttpError(403, "CSRF_FAILED", "CSRF token required");
  if (!req.is("application/json")) throw new HttpError(415, "UNSUPPORTED_MEDIA_TYPE", "JSON body required");
}
function idParam(req: Request, key: string): string {
  const parsed = z.uuid().safeParse(req.params[key]);
  if (!parsed.success) throw new HttpError(404,"NOT_FOUND","Resource not found");
  return parsed.data;
}
function page(req: Request): {limit:number; cursor?:string} {
  const raw = req.query.limit;
  const n = raw === undefined ? 20 : Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > 100 || (raw !== undefined && typeof raw !== "string"))
    throw new HttpError(422, "VALIDATION_ERROR", "Invalid limit");
  if (req.query.cursor === undefined) return { limit:n };
  if (typeof req.query.cursor !== "string") throw new HttpError(422,"VALIDATION_ERROR","Invalid cursor");
  let id: string;
  try { id = Buffer.from(req.query.cursor,"base64url").toString("utf8"); }
  catch { throw new HttpError(422,"VALIDATION_ERROR","Invalid cursor"); }
  if (!z.uuid().safeParse(id).success) throw new HttpError(422,"VALIDATION_ERROR","Invalid cursor");
  return { limit:n, cursor:id };
}
function encode(id:string) { return Buffer.from(id).toString("base64url"); }
function waitingQueue(req:Request){
  const value=req.query.queue;
  if(value!==undefined&&value!=="waiting")
    throw new HttpError(422,"VALIDATION_ERROR","Invalid review queue filter");
  return value==="waiting";
}

export function createKycRouter(config: AppConfig, auth: AuthDependencies,
  injected: KycDependencies = {}): Router {
  const { db, settings } = auth;
  const storage = injected.storage ?? createPrivateKycStorage();
  const policy = () => injected.policy ?? getKycPolicy();
  const router = Router();
  const driver = async (req:Request) => {
    const p = await resolvePrincipal(req,db,settings); requireRole(p,"DRIVER"); return p;
  };
  const admin = async (req:Request) => {
    const p = await resolvePrincipal(req,db,settings); requireRole(p,"ADMIN"); return p;
  };
  // Advertiser uploads share the versioned, private storage and authenticated scanner.
  // Identity checks are distinct from upload integrity and malware checks.
  const advertiser = async (req:Request) => {
    const p = await resolvePrincipal(req,db,settings); requireRole(p,"ADVERTISER"); return p;
  };
  // Only receipt-mode onboarding may omit malware scanning. Driver KYC and independent review remain unchanged.
  const scanRequired=config.advertiserKycVerificationEnabled!==false||config.advertiserKycSafetyCheckEnabled!==false;
  const advertiserPolicy = () => {
    const terms=process.env.ADVERTISER_TERMS_TEXT?.trim()??"";
    const privacy=process.env.ADVERTISER_PRIVACY_TEXT?.trim()??"";
    const retention=Number(process.env.KYC_RETENTION_DAYS);
    const scanSecret=process.env.KYC_SCAN_SECRET??"";
    if(!terms||!privacy||terms.length>30000||privacy.length>30000||!Number.isInteger(retention)||retention<1||retention>365||(scanRequired&&scanSecret.length<32))
      throw new HttpError(503,"KYC_POLICY_UNAVAILABLE","Approved legal and private document policy is not configured");
    const digest=createHash("sha256").update(JSON.stringify(scanRequired?[terms,privacy]:[terms,privacy,"unscanned-document-receipt-v1"])).digest("hex");
    return {terms,privacy,digest,retention,scanSecret};
  };
  const pendingAdvertiser = async (userId:string) => {
    const u=await db.user.findUniqueOrThrow({where:{id:userId}});
    if(!u.advertiserProfileSavedAt||!u.advertiserOnboardingBusinessId||!["PENDING","REJECTED"].includes(u.advertiserKycStatus))
      throw new HttpError(409,"ONBOARDING_LOCKED","Complete your profile or contact support about your application");
    return u;
  };
  router.get("/me/onboarding/documents",safe(async(req,res)=>{
    const p=await advertiser(req);
    const docs=await db.advertiserDocument.findMany({where:{userId:p.userId,retentionUntil:{gt:new Date()}},orderBy:[{createdAt:"desc"},{id:"desc"}],take:100});
    let legal:null|{terms:string;privacy:string;digest:string}=null;
    let policyConfigured=false;
    let storageEnabled=config.integrations.cloudStorage;
    if(storageEnabled&&process.env.CLOUD_STORAGE_PROVIDER==="cloudinary"){try{cloudinaryConfig(process.env);}catch{storageEnabled=false;}}
    try{const pol=advertiserPolicy();policyConfigured=true;if(storageEnabled)legal={terms:pol.terms,privacy:pol.privacy,digest:pol.digest};}catch{/* explicitly unavailable */}
    res.set("Cache-Control","private, no-store").json({data:{
      verificationEnabled:config.advertiserKycVerificationEnabled!==false,safetyCheckEnabled:scanRequired,legal,readiness:{storageEnabled,policyConfigured},
      documents:docs.map(d=>({id:d.id,kind:d.kind,status:d.status.toLowerCase(),retentionUntil:d.retentionUntil.toISOString()})),
    }});
  }));
  const advertiserUpload=z.strictObject({
    kind:z.enum(["aadhaar","pan","bank","gst"]),
    contentType:z.enum(["application/pdf","image/jpeg","image/png"]),
    sizeBytes:z.int().min(1).max(10*1024*1024),
    privacyDigest:z.string().regex(/^[a-f0-9]{64}$/),acceptPrivacy:z.literal(true),
  });
  router.post("/me/onboarding/documents",validateBody(advertiserUpload),safe(async(req,res)=>{
    const p=await advertiser(req);csrf(req,config,p,settings);
    requireIntegration(config.integrations,"cloudStorage");
    const pol=advertiserPolicy(),input=advertiserUpload.parse(req.body);
    if(input.privacyDigest!==pol.digest)throw new HttpError(409,"TERMS_CHANGED","Read the current privacy notice before uploading");
    await pendingAdvertiser(p.userId);
    const doc=await serializableTransaction(db,async tx=>{
      const u=await tx.user.findUniqueOrThrow({where:{id:p.userId}});
      if(!u.advertiserProfileSavedAt||!["PENDING","REJECTED"].includes(u.advertiserKycStatus))throw new HttpError(409,"ONBOARDING_LOCKED","Application locked");
      const count=await tx.advertiserDocument.count({where:{userId:p.userId,createdAt:{gte:new Date(Date.now()-86400000)}}});
      if(count>=24)throw new HttpError(429,"UPLOAD_LIMIT","Daily document upload limit reached");
      const id=randomUUID();
      const row=await tx.advertiserDocument.create({data:{id,userId:p.userId,kind:input.kind,contentType:input.contentType,sizeBytes:input.sizeBytes,
        storageKey:storageKeyFor("kyc/advertiser/"+p.userId+"/"+id,input.contentType),uploadExpiresAt:new Date(Date.now()+300000),
        retentionUntil:new Date(Date.now()+pol.retention*86400000)}});
      await tx.auditEvent.create({data:{actorUserId:p.userId,action:"advertiser.document_intent",resourceType:"advertiser_document",resourceId:id,metadata:{privacyDigest:pol.digest}}});
      return row;
    });
    const signed=await storage.presignPut(doc.storageKey,doc.contentType,doc.sizeBytes,300);
    res.set("Cache-Control","private, no-store").status(201).json({data:{id:doc.id,uploadUrl:signed.url,requiredHeaders:signed.headers,uploadMethod:signed.method??"PUT",uploadFields:signed.fields}});
  }));
  router.post("/me/onboarding/documents/:documentId/complete",safe(async(req,res)=>{
    const p=await advertiser(req);csrf(req,config,p,settings);requireIntegration(config.integrations,"cloudStorage");
    advertiserPolicy();await pendingAdvertiser(p.userId);
    const id=idParam(req,"documentId");
    const doc=await db.advertiserDocument.findFirst({where:{id,userId:p.userId,status:"PENDING_UPLOAD"}});
    if(!doc||doc.uploadExpiresAt<=new Date())throw new HttpError(404,"NOT_FOUND","Active upload unavailable");
    const head=await storage.head(doc.storageKey);
    if(head.sizeBytes!==doc.sizeBytes||head.contentType!==doc.contentType||!head.versionId||head.versionId==="null")
      throw new HttpError(422,"UPLOAD_MISMATCH","Private upload metadata mismatch");
    const changed=await db.advertiserDocument.updateMany({where:{id,userId:p.userId,status:"PENDING_UPLOAD",user:{advertiserKycStatus:{in:["PENDING","REJECTED"]}}},
      data:{status:"UPLOADED",storageVersionId:head.versionId}});
    if(changed.count!==1)throw new HttpError(409,"DOCUMENT_LOCKED","Upload no longer active");
    res.status(201).json({data:{message:scanRequired?"Document received; safety scan pending":"Document received; not malware scanned"}});
  }));
  router.post("/webhooks/kyc/advertiser-document-scan",validateBody(scanInput),safe(async(req,res)=>{
    requireIntegration(config.integrations,"cloudStorage");
    const input=scanInput.parse(req.body),pol=advertiserPolicy();
    if(pol.scanSecret.length<32)throw new HttpError(503,"KYC_SCAN_UNAVAILABLE","Scanner authentication unavailable");
    const canonical=JSON.stringify(["advertiser",input.eventId,input.documentId,input.verdict,input.sha256,input.versionId,input.timestamp]);
    if(Math.abs(Date.now()-input.timestamp)>300000||!constantTimeHexMatch(req.get("x-kyc-signature")||"",createHmac("sha256",pol.scanSecret).update(canonical).digest("hex")))
      throw new HttpError(401,"INVALID_SIGNATURE","Invalid safety scan notification");
    const changed=await db.advertiserDocument.updateMany({where:{id:input.documentId,status:"UPLOADED",storageVersionId:input.versionId},
      data:{status:input.verdict==="clean"?"SCAN_CLEAN":"SCAN_REJECTED",sha256:input.sha256}});
    if(changed.count!==1)throw new HttpError(409,"INVALID_SCAN_STATE","Document scan already processed or version mismatch");
    res.status(201).json({data:{received:true}});
  }));
  const submission=z.strictObject({termsDigest:z.string().regex(/^[a-f0-9]{64}$/),acceptTerms:z.literal(true),acceptPrivacy:z.literal(true),referralCode:referralCodeSchema.nullable().optional(),
    bank:z.strictObject({holder:z.string().trim().min(2).max(160),ifsc:z.string().trim().toUpperCase().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/),last4:z.string().regex(/^\d{4}$/)})});
  router.post("/me/onboarding/submit",validateBody(submission),safe(async(req,res)=>{
    const p=await advertiser(req);csrf(req,config,p,settings);requireIntegration(config.integrations,"cloudStorage");
    const pol=advertiserPolicy(),input=submission.parse(req.body);
    if(input.termsDigest!==pol.digest)throw new HttpError(409,"TERMS_CHANGED","Read the latest terms and privacy notice");
    const u=await pendingAdvertiser(p.userId);
    if(input.referralCode)await takeAuthRateSlot(db,settings,"bma-referral-submit",p.userId,12,3600);
    const docs=await db.advertiserDocument.findMany({where:{userId:p.userId,retentionUntil:{gt:new Date()}},orderBy:[{createdAt:"desc"},{id:"desc"}],take:100});
    const latest=["aadhaar","pan","bank","gst"].map(kind=>docs.find(d=>d.kind===kind));
    const acceptable=(d:NonNullable<typeof latest[number]>)=>!!d.storageVersionId&&((d.status==="SCAN_CLEAN"&&!!d.sha256)||(!scanRequired&&d.status==="UPLOADED"));
    if(latest.slice(0,3).some(d=>!d)||latest.some(d=>d&&!acceptable(d)))
      throw new HttpError(409,"DOCUMENTS_INCOMPLETE",scanRequired?"Required uploads must finish safety checks before submission":"Required private uploads must be received; rejected files must be replaced");
    const evidence=latest.filter((d):d is NonNullable<typeof d>=>Boolean(d));
    for(const d of evidence){const head=await storage.head(d.storageKey);if(head.versionId!==d.storageVersionId||head.sizeBytes!==d.sizeBytes||head.contentType!==d.contentType)throw new HttpError(409,"DOCUMENT_VERSION_CHANGED","Upload changed; replace the document");}
    const uploadOnly=config.advertiserKycVerificationEnabled===false;
    const result=await serializableTransaction(db,async tx=>{
      const current=await tx.user.findUniqueOrThrow({where:{id:p.userId}});
      if(!["PENDING","REJECTED"].includes(current.advertiserKycStatus)||current.advertiserOnboardingBusinessId!==u.advertiserOnboardingBusinessId||current.updatedAt.getTime()!==u.updatedAt.getTime())
        throw new HttpError(409,"ONBOARDING_LOCKED","Application changed; refresh and retry");
      const currentDocs=await tx.advertiserDocument.findMany({where:{userId:p.userId,retentionUntil:{gt:new Date()}},orderBy:[{createdAt:"desc"},{id:"desc"}],take:100});
      if(["aadhaar","pan","bank","gst"].some((kind,i)=>currentDocs.find(d=>d.kind===kind)?.id!==latest[i]?.id||currentDocs.find(d=>d.kind===kind)?.status!==latest[i]?.status||currentDocs.find(d=>d.kind===kind)?.storageVersionId!==latest[i]?.storageVersionId))
        throw new HttpError(409,"DOCUMENT_VERSION_CHANGED","Document list changed");
      const business=await tx.business.findFirst({where:{id:u.advertiserOnboardingBusinessId!,ownerUserId:p.userId,archivedAt:null,memberships:{some:{userId:p.userId,role:"OWNER",revokedAt:null}}}});
      if(!business)throw new HttpError(409,"ONBOARDING_BUSINESS_UNAVAILABLE","Profile unavailable");
      const state=indiaRegionCode(business.billingState??"");
      if(!state||!accountCityNameSchema.safeParse(business.city).success)
        throw new HttpError(422,"BMA_LOCATION_REQUIRED","Edit your saved profile and select a valid state and city before submitting.");
      const code=input.referralCode===undefined?current.bmaRequestedReferralCode:input.referralCode;
      if(input.referralCode&&!await eligibleReferrer(tx,current,input.referralCode))
        throw new HttpError(422,"REFERRAL_UNAVAILABLE","Enter an eligible advertiser’s account ID or leave the referral field blank.");
      await ensureBmaAccountId(tx,p.userId,"ADVERTISER",state,business.city!);
      const now=new Date();
      await tx.user.update({where:{id:p.userId},data:{bmaRequestedReferralCode:code,advertiserKycStatus:uploadOnly?"APPROVED":"UNDER_REVIEW",
        advertiserKycApprovedAt:uploadOnly?now:null,advertiserApprovalBasis:uploadOnly?"DOCUMENT_RECEIPT":null,
        advertiserTermsDigest:pol.digest,advertiserTermsAcceptedAt:now,advertiserBankHolder:input.bank.holder,advertiserBankIfsc:input.bank.ifsc,advertiserBankLast4:input.bank.last4}});
      await tx.auditEvent.create({data:{actorUserId:p.userId,action:uploadOnly?"advertiser.upload_policy_approved":"advertiser.kyc_submitted",
        resourceType:"user",resourceId:p.userId,metadata:{documentIds:evidence.map(d=>d.id),termsDigest:pol.digest,externalVerificationPerformed:false,safetyChecksRequired:scanRequired,unscannedDocumentIds:evidence.filter(d=>d.status==="UPLOADED").map(d=>d.id)}}});
      if(uploadOnly)await recordAdvertiserOnboardingRewards(tx,p.userId,p.userId,"DOCUMENT_RECEIPT",config.integrations.cashfree);
      return {approved:uploadOnly,approvalBasis:uploadOnly?"document_receipt":null};
    });
    res.status(201).json({data:result});
  }));

  // Admin review is separate from upload receipt approval. No provider result is fabricated.
  router.get("/admin/advertiser-kyc",safe(async(req,res)=>{
    await admin(req);const {limit,cursor}=page(req);
    const where:Prisma.UserWhereInput={role:"ADVERTISER",advertiserProfileSavedAt:{not:null},
      ...(waitingQueue(req)?{status:"ACTIVE",emailVerifiedAt:{not:null},advertiserKycStatus:"UNDER_REVIEW"}:{}),
      ...(cursor?{id:{gt:cursor}}:{})};
    const rows=await db.user.findMany({where,select:{id:true,displayName:true,email:true,advertiserKycStatus:true,
      advertiserApprovalBasis:true,advertiserTermsAcceptedAt:true},orderBy:{id:"asc"},take:limit+1});
    const items=rows.slice(0,limit);
    res.set("Cache-Control","private, no-store").json({data:items.map(u=>({
      id:u.id,name:u.displayName,email:u.email,status:u.advertiserKycStatus.toLowerCase(),
      approvalBasis:u.advertiserApprovalBasis?.toLowerCase()??null,submittedAt:u.advertiserTermsAcceptedAt?.toISOString()??null,
    })),meta:{limit,nextCursor:rows.length>limit&&items.length?encode(items[items.length-1]!.id):null}});
  }));
  router.get("/admin/advertiser-kyc/:userId",safe(async(req,res)=>{
    await admin(req);const id=idParam(req,"userId");
    const u=await db.user.findFirst({where:{id,role:"ADVERTISER",advertiserProfileSavedAt:{not:null}},select:{
      id:true,displayName:true,email:true,advertiserKycStatus:true,advertiserApprovalBasis:true,
      advertiserTermsAcceptedAt:true,advertiserTermsDigest:true,advertiserOnboardingBusinessId:true}});
    if(!u)throw new HttpError(404,"NOT_FOUND","Advertiser unavailable");
    const docs=await db.advertiserDocument.findMany({where:{userId:id,retentionUntil:{gt:new Date()}},orderBy:[{createdAt:"desc"},{id:"desc"}],take:100});
    const review=await db.auditEvent.findMany({where:{resourceType:"user",resourceId:id,
      action:{in:["advertiser.upload_policy_approved","advertiser.kyc_submitted","advertiser.kyc_reviewed"]}},select:{id:true,action:true,createdAt:true,actorUserId:true},orderBy:{createdAt:"desc"},take:20});
    res.set("Cache-Control","private, no-store").json({data:{id:u.id,name:u.displayName,email:u.email,
      status:u.advertiserKycStatus.toLowerCase(),approvalBasis:u.advertiserApprovalBasis?.toLowerCase()??null,
      submittedAt:u.advertiserTermsAcceptedAt?.toISOString()??null,
      documents:docs.map(d=>({id:d.id,kind:d.kind,status:d.status.toLowerCase(),retentionUntil:d.retentionUntil.toISOString()})),
      reviewHistory:review.map(r=>({...r,createdAt:r.createdAt.toISOString()})),
      verificationEnabled:config.advertiserKycVerificationEnabled!==false}});
  }));
  router.get("/admin/advertiser-documents/:documentId/download-url",safe(async(req,res)=>{
    const p=await admin(req);requireIntegration(config.integrations,"cloudStorage");
    const id=idParam(req,"documentId");
    const doc=await db.advertiserDocument.findFirst({where:{id,status:"SCAN_CLEAN",retentionUntil:{gt:new Date()},
      user:{role:"ADVERTISER",advertiserKycStatus:{in:["UNDER_REVIEW","APPROVED"]}}}});
    if(!doc?.storageVersionId||!doc.sha256)throw new HttpError(404,"NOT_FOUND","Reviewed private document unavailable");
    const url=await storage.presignGet(doc.storageKey,doc.storageVersionId);
    await db.auditEvent.create({data:{actorUserId:p.userId,action:"advertiser.document_download_requested",resourceType:"advertiser_document",resourceId:id}});
    res.set("Cache-Control","private, no-store").json({data:{url}});
  }));
  const advertiserDecision=z.strictObject({
    decision:z.enum(["approved","rejected"]),
    reason:z.string().trim().min(10).max(500),
    verificationReference:z.string().trim().regex(/^[A-Za-z0-9._-]{6,100}$/).optional(),
  });
  router.post("/admin/advertiser-kyc/:userId/decision",validateBody(advertiserDecision),safe(async(req,res)=>{
    const p=await admin(req);csrf(req,config,p,settings);const id=idParam(req,"userId");
    const input=advertiserDecision.parse(req.body);
    if(input.decision==="approved"){
      if(config.advertiserKycVerificationEnabled===false||!input.verificationReference||process.env.ADVERTISER_MANUAL_VERIFICATION_APPROVED!=="true")
        throw new HttpError(409,"VERIFICATION_NOT_AVAILABLE","Approved independent review procedure and external reference required");
      requireIntegration(config.integrations,"cloudStorage");advertiserPolicy();
    }
    await serializableTransaction(db,async tx=>{
      const u=await tx.user.findFirst({where:{id,role:"ADVERTISER",advertiserKycStatus:"UNDER_REVIEW",status:"ACTIVE",emailVerifiedAt:{not:null}}});
      if(!u?.advertiserTermsAcceptedAt||!u.advertiserOnboardingBusinessId)throw new HttpError(409,"REVIEW_UNAVAILABLE","Submitted advertiser application required");
      if(input.decision==="approved"){
        const docs=await tx.advertiserDocument.findMany({where:{userId:id,retentionUntil:{gt:new Date()}},orderBy:[{createdAt:"desc"},{id:"desc"}],take:100});
        if(["aadhaar","pan","bank"].some(kind=>{const d=docs.find(x=>x.kind===kind);return !d||d.status!=="SCAN_CLEAN"||!d.storageVersionId||!d.sha256;}))
          throw new HttpError(409,"DOCUMENTS_INCOMPLETE","Complete clean document evidence required");
      }
      const approved=input.decision==="approved";
      const updated=await tx.user.updateMany({where:{id,role:"ADVERTISER",advertiserKycStatus:"UNDER_REVIEW"},
        data:{advertiserKycStatus:approved?"APPROVED":"REJECTED",advertiserKycApprovedAt:approved?new Date():null,
          advertiserApprovalBasis:approved?"MANUAL_ATTESTATION":null}});
      if(updated.count!==1)throw new HttpError(409,"REVIEW_UNAVAILABLE","Review already decided");
      if(approved)await recordAdvertiserOnboardingRewards(tx,id,p.userId,"MANUAL_ATTESTATION",config.integrations.cashfree);
      await tx.auditEvent.create({data:{actorUserId:p.userId,action:"advertiser.kyc_reviewed",resourceType:"user",resourceId:id,
        metadata:{decision:input.decision,reason:input.reason,verificationReference:input.verificationReference??null,externalProviderCalled:false}}});
    });
    res.set("Cache-Control","private, no-store").json({data:{status:input.decision}});
  }));

  router.post("/drivers/documents/upload-intents", validateBody(uploadInput), safe(async (req,res) => {
    const p = await driver(req); csrf(req,config,p,settings);
    requireIntegration(config.integrations,"cloudStorage");
    const selected = uploadInput.parse(req.body);
    if(selected.kind==="pan"&&!settings.driverOnboardingGateEnabled)
      throw new HttpError(503,"DRIVER_PAN_UNAVAILABLE","PAN upload is not available until private driver onboarding is enabled");
    const pol = policy(); // Refuse uploads until legal retention and scan provider policy exist.
    const key = req.get("idempotency-key");
    const result = await executeIdempotent(db,p,key,"/api/v1/drivers/documents/upload-intents","POST",selected, async tx => {
      const app = await tx.driverApplication.findFirst({
        where: { id:selected.applicationId, driverUserId:p.userId, state: { in:["SUBMITTED","CHANGES_REQUESTED"] } },
      });
      if (!app) throw new HttpError(404,"NOT_FOUND","Submitted application not found");
      const id = randomUUID();
      await tx.driverDocument.create({ data: {
        id, applicationId:app.id,driverUserId:p.userId,kind:selected.kind.toUpperCase() as
          "LICENCE"|"REGISTRATION"|"INSURANCE"|"OTHER"|"PAN",
        contentType:selected.contentType,sizeBytes:selected.sizeBytes,
        storageKey:settings.driverOnboardingGateEnabled?"kyc/"+p.userId+"/"+app.id+"/"+id:storageKeyFor("kyc/"+p.userId+"/"+app.id+"/"+id,selected.contentType),
        uploadExpiresAt:new Date(Date.now()+5*60_000),
        retentionUntil:new Date(Date.now()+pol.retentionDays*86_400_000),
      } });
      await tx.auditEvent.create({ data:{ actorUserId:p.userId,action:"kyc.upload_intent_created",
        resourceType:"driver_document",resourceId:id } });
      return id;
    });
    const doc = await db.driverDocument.findFirst({
      where:{id:result.resourceId,driverUserId:p.userId},
    });
    if (!doc) throw new HttpError(404,"NOT_FOUND","Document not found");
    if (doc.status !== "PENDING_UPLOAD" || doc.uploadExpiresAt<=new Date()) {
      throw new HttpError(409,"UPLOAD_INTENT_EXPIRED","Create a new private upload intent");
    }
    const remainingSeconds = Math.floor((doc.uploadExpiresAt.getTime() - Date.now()) / 1000);
    if (remainingSeconds < 1) throw new HttpError(409,"UPLOAD_INTENT_EXPIRED","Upload window expired");
    const signed = await storage.presignPut(doc.storageKey,doc.contentType,doc.sizeBytes,remainingSeconds);
    res.status(201).set("Cache-Control","private, no-store").json({data:{assetId:doc.id,uploadUrl:signed.url,
      expiresAt:doc.uploadExpiresAt.toISOString(), requiredHeaders:signed.headers,uploadMethod:signed.method??"PUT",uploadFields:signed.fields}});
  }));

  router.post("/drivers/documents/:documentId/complete", safe(async (req,res) => {
    const p = await driver(req);csrf(req,config,p,settings);
    requireIntegration(config.integrations,"cloudStorage");
    const id = idParam(req,"documentId");
    const doc = await db.driverDocument.findFirst({where:{id,driverUserId:p.userId}});
    if (!doc) throw new HttpError(404,"NOT_FOUND","Document not found");
    if (doc.status!=="PENDING_UPLOAD") throw new HttpError(409,"DOCUMENT_LOCKED","Document already finalized");
    const head = await storage.head(doc.storageKey);
    if (head.sizeBytes!==doc.sizeBytes || head.contentType!==doc.contentType || !head.versionId || head.versionId==="null")
      throw new HttpError(422,"UPLOAD_MISMATCH","Uploaded private object metadata does not match");
    const changed = await db.driverDocument.updateMany({
      where:{id,driverUserId:p.userId,status:"PENDING_UPLOAD"},
      data:{status:"UPLOADED",storageVersionId:head.versionId,uploadedAt:new Date()},
    });
    if(changed.count!==1)throw new HttpError(409,"DOCUMENT_LOCKED","Document already finalized");
    res.status(201).json({data:{message:"Uploaded document awaits independent scan"}});
  }));

  router.get("/drivers/applications/:applicationId/documents",safe(async(req,res)=>{
    const p=await driver(req);const id=idParam(req,"applicationId");
    const app=await db.driverApplication.findFirst({where:{id,driverUserId:p.userId},select:{id:true}});
    if(!app)throw new HttpError(404,"NOT_FOUND","Application not found");
    const docs=await db.driverDocument.findMany({where:{applicationId:id,driverUserId:p.userId},
      orderBy:[{createdAt:"desc"},{id:"desc"}]});
    res.set("Cache-Control","private, no-store").json({data:docs.map(documentOutput)});
  }));

  router.post("/drivers/applications/:applicationId/accept-agreement",validateBody(agreementInput),safe(async(req,res)=>{
    const p=await driver(req);csrf(req,config,p,settings);
    const id=idParam(req,"applicationId");
    const input=agreementInput.parse(req.body);
    const publication=config.nodeEnv==="production"||input.templateVersion===internalAgreementVersion?
      requireDriverOnboardingAgreement(p.userId):null;
    const pol=!publication?.internalTest?policy():null;
    const expected=publication??{templateVersion:pol!.agreementVersion,templateSha256:pol!.agreementSha256,privacyVersion:pol!.privacyVersion};
    if(input.templateVersion!==expected.templateVersion||input.templateSha256!==expected.templateSha256||
        input.privacyVersion!==expected.privacyVersion||
        (pol&&(input.templateVersion!==pol.agreementVersion||input.templateSha256!==pol.agreementSha256||
          input.privacyVersion!==pol.privacyVersion)))
      throw new HttpError(409,"AGREEMENT_VERSION_CHANGED","Review the current published agreement and privacy notice");
    const result=await serializableTransaction(db,async tx=>{
      const app=await tx.driverApplication.findFirst({where:{id,driverUserId:p.userId,
        state:{in:publication?.internalTest?["DRAFT"]:["DRAFT","SUBMITTED","CHANGES_REQUESTED"]}}});
      if(!app)throw new HttpError(404,"NOT_FOUND","Application not found");
      if(app.agreementTemplateVersion!==input.templateVersion)
        throw new HttpError(409,"AGREEMENT_NOT_SELECTED","Select the current agreement version in onboarding");
      const existing=await tx.driverAgreement.findFirst({where:{
        applicationId:id,templateVersion:input.templateVersion,templateSha256:input.templateSha256}});
      if(existing){
        if(existing.privacyVersion!==input.privacyVersion)throw new HttpError(409,"AGREEMENT_VERSION_CHANGED",
          "Privacy notice changed; the operator must issue a new agreement version before acceptance.");
        return existing;
      }
      const receipt=await tx.driverAgreement.create({data:{
        applicationId:id,driverUserId:p.userId,templateVersion:expected.templateVersion,
        templateSha256:expected.templateSha256,privacyVersion:expected.privacyVersion,
        acceptedIpHash:mac(settings,"agreement-ip",req.ip||req.socket.remoteAddress||"unknown"),
      }});
      await tx.auditEvent.create({data:{actorUserId:p.userId,action:publication?.internalTest?"driver.internal_test_terms_acknowledged":"driver.agreement_accepted",
        resourceType:"driver_agreement",resourceId:receipt.id}});
      return receipt;
    });
    res.status(201).json({data:{id:result.id,applicationId:id,templateVersion:result.templateVersion,
      templateSha256:result.templateSha256,privacyVersion:result.privacyVersion,
      acceptedAt:result.acceptedAt.toISOString()}});
  }));

  router.post("/drivers/applications/:applicationId/reopen",safe(async(req,res)=>{
    const p=await driver(req);csrf(req,config,p,settings);const id=idParam(req,"applicationId");
    const result=await serializableTransaction(db,async tx=>{
      const changed=await tx.driverApplication.updateMany({where:{id,driverUserId:p.userId,
        state:"CHANGES_REQUESTED"},data:{state:"DRAFT",submittedAt:null,version:{increment:1}}});
      if(changed.count!==1)throw new HttpError(409,"REOPEN_UNAVAILABLE","Application is not awaiting changes");
      await tx.auditEvent.create({data:{actorUserId:p.userId,action:"driver.application_reopened",
        resourceType:"driver_application",resourceId:id}});
      return tx.driverApplication.findUniqueOrThrow({where:{id}});
    });
    res.status(201).json({data:{id:result.id,state:"draft",version:result.version}});
  }));

  router.post("/webhooks/kyc/document-scan",validateBody(scanInput),safe(async(req,res)=>{
    requireIntegration(config.integrations,"cloudStorage");
    const pol=policy();
    const input=scanInput.parse(req.body);
    if(Math.abs(Date.now()-input.timestamp)>300_000)throw new HttpError(401,"INVALID_SIGNATURE","Expired scan notification");
    const canonical=JSON.stringify([input.eventId,input.documentId,input.verdict,input.sha256,
      input.versionId,input.timestamp]);
    const expected=createHmac("sha256",pol.scanSecret).update(canonical).digest("hex");
    if(!constantTimeHexMatch(req.get("x-kyc-signature")||"",expected))
      throw new HttpError(401,"INVALID_SIGNATURE","Invalid scan notification");
    const applied=await serializableTransaction(db,async tx=>{
      const doc=await tx.driverDocument.findUnique({where:{id:input.documentId}});
      if(!doc || doc.status!=="UPLOADED" || doc.storageVersionId!==input.versionId)
        throw new HttpError(409,"INVALID_SCAN_STATE","Document is not ready for this scan");
      const event=await tx.kycScanEvent.create({data:{providerEventId:input.eventId,
        documentId:doc.id,verdict:input.verdict,digest:input.sha256}});
      const changed=await tx.driverDocument.updateMany({where:{id:doc.id,status:"UPLOADED",
        storageVersionId:input.versionId},data:{status:input.verdict==="clean"?"SCAN_CLEAN":"SCAN_REJECTED",
        sha256:input.sha256,scannedAt:new Date()}});
      if(changed.count!==1)throw new HttpError(409,"INVALID_SCAN_STATE","Document scan already processed");
      return event.id;
    });
    res.status(201).json({data:{received:true,eventId:applied}});
  }));

  router.get("/admin/driver-applications",safe(async(req,res)=>{
    await admin(req);const {limit,cursor}=page(req);
    const where:Prisma.DriverApplicationWhereInput={state:waitingQueue(req)?
      {in:["SUBMITTED","UNDER_REVIEW"]}:{not:"DRAFT"}};
    if(cursor && !await db.driverApplication.findFirst({where:{...where,id:cursor},select:{id:true}}))
      throw new HttpError(422,"VALIDATION_ERROR","Invalid cursor");
    const results=await db.driverApplication.findMany({where,
      orderBy:[{createdAt:"desc"},{id:"desc"}],take:limit+1,
      ...(cursor?{cursor:{id:cursor},skip:1}:{})});
    const values=results.slice(0,limit);
    res.json({data:values.map(v=>({id:v.id,state:v.state.toLowerCase(),
      completedStep:v.completedStep,submittedAt:v.submittedAt?.toISOString()??null})),
      meta:{limit,nextCursor:results.length>limit&&values.length?encode(values[values.length-1]!.id):null}});
  }));

  router.get("/admin/driver-applications/:applicationId",safe(async(req,res)=>{
    await admin(req);const id=idParam(req,"applicationId");
    const app=await db.driverApplication.findUnique({where:{id},include:{
      documents:true,agreements:true,reviews:{orderBy:{createdAt:"desc"},take:10},
    }});
    if(!app || app.state==="DRAFT")throw new HttpError(404,"NOT_FOUND","Application not found");
    res.json({data:{id:app.id,driverUserId:app.driverUserId,state:app.state.toLowerCase(),
      completedStep:app.completedStep,submittedAt:app.submittedAt?.toISOString(),
      vehicleId:app.vehicleId,agreementTemplateVersion:app.agreementTemplateVersion,
      documents:app.documents.map(documentOutput),
      agreements:app.agreements.map(v=>({id:v.id,templateVersion:v.templateVersion,
        templateSha256:v.templateSha256,privacyVersion:v.privacyVersion,
        acceptedAt:v.acceptedAt.toISOString()})),
      reviews:app.reviews.map(v=>({id:v.id,decision:v.decision.toLowerCase(),reason:v.reason,
        createdAt:v.createdAt.toISOString()}))}});
  }));

  router.get("/admin/driver-documents/:documentId/download-url",safe(async(req,res)=>{
    const p=await admin(req);const id=idParam(req,"documentId");
    requireIntegration(config.integrations,"cloudStorage");
    const doc=await db.driverDocument.findUnique({where:{id}});
    if(!doc || !doc.storageVersionId || doc.status==="PENDING_UPLOAD" ||
       doc.retentionUntil<=new Date())throw new HttpError(404,"NOT_FOUND","Document unavailable");
    const url=await storage.presignGet(doc.storageKey,doc.storageVersionId);
    await db.auditEvent.create({data:{actorUserId:p.userId,action:"kyc.document_accessed",
      resourceType:"driver_document",resourceId:id}});
    res.json({data:{url,expiresInSeconds:60}});
  }));

  router.post("/admin/driver-documents/:documentId/decision",validateBody(docDecision),safe(async(req,res)=>{
    const p=await admin(req);csrf(req,config,p,settings);
    const id=idParam(req,"documentId");const input=docDecision.parse(req.body);
    const doc=await db.driverDocument.findUnique({where:{id}});
    if(!doc || !["SCAN_CLEAN","SCAN_REJECTED"].includes(doc.status))
      throw new HttpError(409,"DOCUMENT_NOT_READY","Only independently scanned documents can be reviewed");
    if(doc.retentionUntil<=new Date())throw new HttpError(409,"DOCUMENT_EXPIRED","Document retention expired");
    if(input.decision==="verified"){
      if(doc.status!=="SCAN_CLEAN" || doc.uploadExpiresAt>new Date())
        throw new HttpError(409,"DOCUMENT_NOT_READY","Clean scan and completed upload window required");
      requireIntegration(config.integrations,"cloudStorage");
      const head=await storage.head(doc.storageKey);
      if(head.versionId!==doc.storageVersionId || head.sizeBytes!==doc.sizeBytes ||
         head.contentType!==doc.contentType)
        throw new HttpError(409,"DOCUMENT_VERSION_CHANGED","Private document version changed since scanning");
    }
    const updated=await serializableTransaction(db,async tx=>{
      const changed=await tx.driverDocument.updateMany({where:{id,status:doc.status},
        data:{status:input.decision==="verified"?"VERIFIED":"REJECTED",
          reviewedByUserId:p.userId,reviewedAt:new Date()}});
      if(changed.count!==1)throw new HttpError(409,"DOCUMENT_NOT_READY","Document review already completed");
      await tx.auditEvent.create({data:{actorUserId:p.userId,
        action:"kyc.document_"+input.decision,resourceType:"driver_document",resourceId:id,
        metadata:{reason:input.reason}}});
      return tx.driverDocument.findUniqueOrThrow({where:{id}});
    });
    res.status(201).json({data:documentOutput(updated)});
  }));

  router.post("/admin/driver-applications/:applicationId/decision",validateBody(reviewInput),safe(async(req,res)=>{
    const p=await admin(req);csrf(req,config,p,settings);
    const id=idParam(req,"applicationId");const input=reviewInput.parse(req.body);
    const pol=policy();
    const result=await executeIdempotent(db,p,req.get("idempotency-key"),
      "/api/v1/admin/driver-applications/"+id+"/decision","POST",input,async tx=>{
        const app=await tx.driverApplication.findUnique({where:{id},
          include:{documents:true,agreements:true}});
        if(!app || !["SUBMITTED","UNDER_REVIEW"].includes(app.state))
          throw new HttpError(409,"REVIEW_NOT_ALLOWED","Application not available for review");
        const evidence=app.documents.filter(d=>d.status==="VERIFIED"&&d.retentionUntil>new Date());
        const kinds=new Set(evidence.map(d=>d.kind));
        const accepted=app.agreements.some(a=>a.templateVersion===pol.agreementVersion &&
          a.templateSha256===pol.agreementSha256 && a.privacyVersion===pol.privacyVersion &&
          a.templateVersion===app.agreementTemplateVersion);
        const requiredDocumentKinds=settings.driverOnboardingGateEnabled
          ?(["LICENCE","REGISTRATION","INSURANCE","PAN"] as const):(["LICENCE","REGISTRATION","INSURANCE"] as const);
        if(input.decision==="approved" &&
          (!accepted || !requiredDocumentKinds.every(kind=>kinds.has(kind))))
          throw new HttpError(422,"EVIDENCE_INCOMPLETE","Verified documents and current agreement required");
        const newState=input.decision.toUpperCase() as "APPROVED"|"REJECTED"|"CHANGES_REQUESTED";
        const changed=await tx.driverApplication.updateMany({where:{id,state:app.state},
          data:{state:newState,version:{increment:1}}});
        if(changed.count!==1)throw new HttpError(409,"REVIEW_CONFLICT","Application changed");
        const review=await tx.driverApplicationReview.create({data:{applicationId:id,
          adminUserId:p.userId,decision:newState,reason:input.reason,evidence:{
            documentIds:evidence.map(d=>d.id),agreementAccepted:accepted,
            requiredDocumentKinds,
          }}});
        await tx.auditEvent.create({data:{actorUserId:p.userId,action:"driver.application_reviewed",
          resourceType:"driver_application",resourceId:id,metadata:{reviewId:review.id,decision:input.decision}}});
        await tx.outboxEvent.create({data:{aggregateType:"driver_application",aggregateId:id,
          eventType:"driver.application_reviewed",payload:{applicationId:id,decision:input.decision}}});
        return id;
      });
    const app=await db.driverApplication.findUnique({where:{id:result.resourceId}});
    if(!app)throw new HttpError(404,"NOT_FOUND","Application not found");
    res.status(201).json({data:{id:app.id,state:app.state.toLowerCase(),
      completedStep:app.completedStep,submittedAt:app.submittedAt?.toISOString()??null}});
  }));

  return router;
}
