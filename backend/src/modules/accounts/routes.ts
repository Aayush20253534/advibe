import {listBmaHistory} from "./bma-history.js";
import {availableBma} from "../tokens/bma-balance.js";
import {accountCityNameSchema,accountPlaceSchema,ensureBmaAccountId,shortBmaAccountId} from "../tokens/account-id.js";
import {INDIA_REGIONS,indiaRegionCode} from "../tokens/india-regions.js";
import { randomUUID } from "node:crypto";
import argon2 from "argon2";
import { Prisma, type Business, type PrismaClient } from "@prisma/client";
import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import type { AppConfig } from "../../config/env.js";
import { serializableTransaction } from "../../db/transaction.js";
import { HttpError } from "../../lib/http-error.js";
import { validateBody } from "../../middleware/validate.js";
import type { AuthDependencies } from "../auth/routes.js";
import { clearSessionCookie, constantTimeHexMatch, mac, makeCode } from "../auth/security.js";
import { requireBusinessMembership, requireRole, resolvePrincipal,
  type AuthPrincipal } from "../auth/policy.js";
import { takeAuthRateSlot } from "../auth/throttle.js";
import { accountPasswordSchema } from "../auth/schemas.js";
import { businessProfileFields, createOwnedBusiness } from "../businesses/repository.js";
import { enqueueSupportNotice } from "../support/jobs.js";
import { phoneVerificationAvailable, startPhoneVerification, checkPhoneVerification } from "./phone-verification.js";
import { avatarDataUrl, avatarInput, normalizeAvatar } from "./avatar.js";
import type { CaptchaVerifier } from "../enquiries/captcha.js";

const safe = (handler: (req: Request, res: Response) => Promise<void>) =>
  (req: Request, res: Response, next: NextFunction): void => { void handler(req, res).catch(next); };
const uuid = z.uuid();
const accountInput = z.strictObject({
  displayName: z.string().trim().min(1).max(100).optional(),
  city: z.string().trim().min(1).max(100).nullable().optional(),
}).refine(body => Object.keys(body).length > 0);
const createBusinessInput = z.strictObject({
  ...businessProfileFields,
  slug: z.string().min(2).max(100).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  displayName: z.string().trim().min(1).max(160),
  city: z.string().trim().min(1).max(100),
  legalName: z.string().trim().min(1).max(220).optional(),
});
const updateBusinessInput = z.strictObject({
  ...businessProfileFields,
  displayName: z.string().trim().min(1).max(160).optional(),
  city: z.string().trim().min(1).max(100).nullable().optional(),
  legalName: z.string().trim().min(1).max(220).nullable().optional(),
}).refine(body => Object.keys(body).length > 0);
const enquiryInput = z.strictObject({
  name: z.string().trim().min(2).max(100),
  email: z.email().max(320).transform(v => v.trim().toLowerCase()),
  subject: z.string().trim().min(5).max(120),
  message: z.string().trim().min(15).max(1500),
  consent: z.literal(true),
  captchaToken: z.string().min(20).max(2048),
});

function outputBusiness(business: Business) {
  return {
    id: business.id, slug: business.slug, displayName: business.displayName,
    legalName: business.legalName, city: business.city,
    organizationType: business.organizationType, industry: business.industry, website: business.website,
    addressLine: business.addressLine, billingState: business.billingState, postalCode: business.postalCode,
    verificationStatus: business.verificationStatus.toLowerCase(),
    createdAt: business.createdAt.toISOString(), updatedAt: business.updatedAt.toISOString(),
  };
}
function csrfOrigin(req: Request, config: AppConfig, principal: AuthPrincipal, secret: string): void {
  const origin = req.get("origin");
  if (origin && !config.corsOrigins.includes(origin)) {
    throw new HttpError(403, "ORIGIN_FORBIDDEN", "Origin is not allowed");
  }
  if (req.get("sec-fetch-site") === "cross-site") {
    throw new HttpError(403, "CROSS_SITE_FORBIDDEN", "Cross-site request blocked");
  }
  if (config.nodeEnv === "production" && !origin &&
      !["same-site", "same-origin"].includes(req.get("sec-fetch-site") || "")) {
    throw new HttpError(403, "ORIGIN_REQUIRED", "Verified browser origin required");
  }
  const expected = mac({ secret } as AuthDependencies["settings"], "csrf", principal.tokenHash);
  if (!constantTimeHexMatch(req.get("x-csrf-token") || "", expected)) {
    throw new HttpError(403, "CSRF_FAILED", "CSRF token missing or invalid");
  }
  if (!req.is("application/json") && req.method !== "DELETE") {
    throw new HttpError(415, "UNSUPPORTED_MEDIA_TYPE", "JSON content type required");
  }
}
function checkPublicOrigin(req: Request, config: AppConfig): void {
  const origin = req.get("origin");
  if (origin && !config.corsOrigins.includes(origin)) {
    throw new HttpError(403, "ORIGIN_FORBIDDEN", "Origin is not allowed");
  }
  if (req.get("sec-fetch-site") === "cross-site") {
    throw new HttpError(403, "CROSS_SITE_FORBIDDEN", "Cross-site request blocked");
  }
  if (!req.is("application/json")) {
    throw new HttpError(415, "UNSUPPORTED_MEDIA_TYPE", "JSON content type required");
  }
}
function businessIdParam(req: Request): string {
  const parsed = uuid.safeParse(req.params.businessId);
  if (!parsed.success) throw new HttpError(404, "NOT_FOUND", "Business not found");
  return parsed.data;
}
function formatAccount(user: {
  id: string; displayName: string; email: string; city: string | null; role: string; status: string;
}) {
  return {
    id: user.id, displayName: user.displayName, email: user.email, city: user.city,
    roles: [user.role.toLowerCase()], status: user.status.toLowerCase(),
  };
}

export function createAccountsRouter(
  config: AppConfig, { db, settings, sender }: AuthDependencies, verifyCaptcha: CaptchaVerifier,
): Router {
  const router = Router();
  const principalFor = (req: Request) => resolvePrincipal(req, db, settings);
  const mutation = (req: Request, p: AuthPrincipal) => csrfOrigin(req, config, p, settings.secret);

  // Self-declared profile stage only; this endpoint cannot approve identity.
  const onboardingProfile = z.strictObject({
    name: z.string().trim().min(2).max(100),
    organizationType: z.enum(["individual","proprietorship","firm","company","trust_society","government","other"]),
    businessName: z.string().trim().max(160),
    industry: z.string().trim().min(1).max(100),
    addressLine: z.string().trim().min(3).max(250),
    city: accountCityNameSchema,
    billingState: z.string().trim().max(100).transform(indiaRegionCode)
      .refine(Boolean,"Select an Indian state or union territory")
      .transform(code=>INDIA_REGIONS.find(([key])=>key===code)![1]),
    postalCode: z.string().regex(/^[1-9][0-9]{5}$/),
  }).refine(v => v.businessName.length >= 2 || (v.organizationType === "individual" && !v.businessName),
    { message: "Enter a business name of at least two characters", path: ["businessName"] });

  router.get("/me/onboarding", safe(async (req, res) => {
    const p = await principalFor(req);
    requireRole(p, "ADVERTISER");
    const user = await db.user.findUniqueOrThrow({where:{id:p.userId},select:{
      displayName:true, email:true, advertiserKycStatus:true, advertiserKycApprovedAt:true,
      advertiserProfileSavedAt:true, advertiserOnboardingBusinessId:true, advertiserApprovalBasis:true,bmaRequestedReferralCode:true,
    }});
    const business = user.advertiserOnboardingBusinessId ? await db.business.findFirst({
      where:{id:user.advertiserOnboardingBusinessId,ownerUserId:p.userId,archivedAt:null},
    }) : null;
    res.set("Cache-Control","private, no-store").json({data:{
      name:user.displayName,email:user.email,referralCode:user.bmaRequestedReferralCode,
      status:user.advertiserKycStatus.toLowerCase(),
      approved:user.advertiserKycStatus==="APPROVED"&&user.advertiserKycApprovedAt!==null,
      approvalBasis:user.advertiserApprovalBasis?.toLowerCase()??null,
      profileSaved:Boolean(user.advertiserProfileSavedAt&&business),
      profile:business?outputBusiness(business):null,
      // No verification provider or approved legal terms integration has been enabled here.
      identityVerificationAvailable:false,bankVerificationAvailable:false,termsAvailable:false,
    }});
  }));

  router.patch("/me/onboarding/profile", validateBody(onboardingProfile), safe(async (req,res)=>{
    const p=await principalFor(req);
    requireRole(p,"ADVERTISER");
    mutation(req,p);
    const input=onboardingProfile.parse(req.body);
    await serializableTransaction(db,async tx=>{
      const user=await tx.user.findUniqueOrThrow({where:{id:p.userId},select:{
        advertiserKycStatus:true,advertiserOnboardingBusinessId:true,
      }});
      if(!["PENDING","REJECTED"].includes(user.advertiserKycStatus))
        throw new HttpError(409,"ONBOARDING_LOCKED","Profile cannot be changed while under review or approved");
      const name=input.businessName||input.name;
      const values={displayName:name,legalName:input.businessName||null,organizationType:input.organizationType,
        industry:input.industry,addressLine:input.addressLine,city:input.city,
        billingState:input.billingState,postalCode:input.postalCode};
      let businessId=user.advertiserOnboardingBusinessId;
      if(businessId){
        const changed=await tx.business.updateMany({where:{
          id:businessId,ownerUserId:p.userId,archivedAt:null,verificationStatus:{in:["PENDING","REJECTED"]},
          memberships:{some:{userId:p.userId,role:"OWNER",revokedAt:null}},
        },data:values});
        if(changed.count!==1)throw new HttpError(409,"ONBOARDING_BUSINESS_UNAVAILABLE","Contact support about the existing profile");
      }else{
        // Existing businesses must be reviewed/mapped during rollout, not duplicated or auto-approved.
        if(await tx.businessMembership.count({where:{userId:p.userId,revokedAt:null,business:{archivedAt:null}}}))
          throw new HttpError(409,"ONBOARDING_LEGACY_REVIEW","Contact support to review your existing business profile");
        const business=await tx.business.create({data:{
          ...values,ownerUserId:p.userId,slug:"onboarding-"+p.userId,
          memberships:{create:{userId:p.userId,role:"OWNER"}},
        }});
        businessId=business.id;
        await tx.outboxEvent.create({data:{aggregateType:"business",aggregateId:business.id,
          eventType:"business.created",payload:{businessId:business.id}}});
      }
      const updated=await tx.user.updateMany({where:{id:p.userId,advertiserKycStatus:{in:["PENDING","REJECTED"]}},
        data:{displayName:input.name,city:input.city,advertiserOnboardingBusinessId:businessId,
          advertiserProfileSavedAt:new Date()}});
      if(updated.count!==1)throw new HttpError(409,"ONBOARDING_LOCKED","Onboarding state changed");
      await tx.auditEvent.create({data:{actorUserId:p.userId,action:"advertiser.onboarding_profile_saved",
        resourceType:"user",resourceId:p.userId}});
    });
    res.set("Cache-Control","private, no-store").json({data:{message:"Profile saved. KYC approval is still required."}});
  }));

  router.get("/me/avatar", safe(async (req, res) => {
    const p = await principalFor(req);
    requireRole(p, "ADVERTISER");
    const picture = await db.advertiserAvatar.findUnique({ where: { userId: p.userId } });
    res.set("Cache-Control", "private, no-store").json({ data: { avatar: avatarDataUrl(picture?.jpeg) } });
  }));

  router.put("/me/avatar", validateBody(avatarInput), safe(async (req, res) => {
    const p = await principalFor(req);
    requireRole(p, "ADVERTISER");
    mutation(req, p);
    await takeAuthRateSlot(db, settings, "avatar-upload-user", p.userId, 10, 3600);
    const jpeg = await normalizeAvatar(avatarInput.parse(req.body).jpeg);
    await serializableTransaction(db, async tx => {
      await tx.advertiserAvatar.upsert({ where: { userId: p.userId }, create: { userId: p.userId, jpeg }, update: { jpeg } });
      await tx.auditEvent.create({ data: { actorUserId: p.userId, action: "account.avatar_updated",
        resourceType: "user", resourceId: p.userId } });
    });
    res.set("Cache-Control", "private, no-store").json({ data: { avatar: avatarDataUrl(jpeg) } });
  }));

  router.delete("/me/avatar", safe(async (req, res) => {
    const p = await principalFor(req);
    requireRole(p, "ADVERTISER");
    mutation(req, p);
    await serializableTransaction(db, async tx => {
      const removed = await tx.advertiserAvatar.deleteMany({ where: { userId: p.userId } });
      if (removed.count) await tx.auditEvent.create({ data: { actorUserId: p.userId, action: "account.avatar_removed",
        resourceType: "user", resourceId: p.userId } });
    });
    res.set("Cache-Control", "private, no-store").json({ data: { avatar: null } });
  }));

  router.get("/me/bma-wallet",safe(async(req,res)=>{
    const p=await principalFor(req);
    requireRole(p,"ADVERTISER","DRIVER");
    const data=await db.$transaction(async tx=>{
      const user=await tx.user.findUniqueOrThrow({where:{id:p.userId},select:{bmaAccountCode:true,bmaAccountNumber:true}});
      return {accountId:user.bmaAccountCode?shortBmaAccountId(user.bmaAccountCode):null,hasCurrentId:user.bmaAccountNumber!==null,
        balance:(p.role==="ADVERTISER"?await availableBma(tx,p.userId):0n).toString()};
    },{isolationLevel:"RepeatableRead"});
    res.set("Cache-Control","private, no-store").json({data});
  }));

  router.get("/me/bma-transactions",safe(async(req,res)=>{
    const p=await principalFor(req);
    requireRole(p,"ADVERTISER");
    res.set("Cache-Control","private, no-store").json(await listBmaHistory(db,p.userId,req.query));
  }));

  router.put("/me/bma-account", validateBody(accountPlaceSchema), safe(async (req,res)=>{
    const p=await principalFor(req);
    requireRole(p,"ADVERTISER","DRIVER");
    mutation(req,p);
    await takeAuthRateSlot(db,settings,"bma-account-user",p.userId,12,3600);
    const input=accountPlaceSchema.parse(req.body);
    const bmaAccountCode=await serializableTransaction(db,async tx=>{
      const user=await tx.user.findUniqueOrThrow({where:{id:p.userId},select:{
        role:true,status:true,emailVerifiedAt:true,advertiserKycStatus:true,advertiserKycApprovedAt:true,
      }});
      if(user.status!=="ACTIVE"||!user.emailVerifiedAt||
        (user.role==="ADVERTISER"&&(user.advertiserKycStatus!=="APPROVED"||!user.advertiserKycApprovedAt)))
        throw new HttpError(409,"BMA_PROFILE_INCOMPLETE","Complete onboarding before claiming your account ID here.");
      return ensureBmaAccountId(tx,p.userId,user.role==="DRIVER"?"DRIVER":"ADVERTISER",input.state,input.city);
    });
    res.set("Cache-Control","private, no-store").json({data:{bmaAccountCode}});
  }));

  router.get("/me", safe(async (req, res) => {
    const p = await principalFor(req);
    const user = await db.user.findUniqueOrThrow({
      where: { id: p.userId },
      select: { id: true, displayName: true, email: true, city: true, role: true, status: true },
    });
    res.json({ data: formatAccount(user) });
  }));

  router.patch("/me", validateBody(accountInput), safe(async (req, res) => {
    const p = await principalFor(req);
    mutation(req, p);
    const changes = accountInput.parse(req.body);
    const updated = await serializableTransaction(db, async tx => {
      const user = await tx.user.update({
        where: { id: p.userId },
        data: { ...changes },
        select: { id: true, displayName: true, email: true, city: true, role: true, status: true },
      });
      await tx.auditEvent.create({ data: {
        actorUserId: p.userId, action: "account.profile_updated",
        resourceType: "user", resourceId: p.userId,
      } });
      return user;
    });
    res.json({ data: formatAccount(updated) });
  }));

  router.post("/me/password", validateBody(z.strictObject({
    currentPassword: z.string().min(1).max(256),
    newPassword: accountPasswordSchema,
  }).refine(v => v.currentPassword !== v.newPassword, { message: "Choose a different password" })), safe(async (req, res) => {
    const p = await principalFor(req);
    requireRole(p, "ADVERTISER", "DRIVER");
    mutation(req, p);
    await takeAuthRateSlot(db, settings, "change-password-user", p.userId, 5, 900);
    const input = req.body as { currentPassword: string; newPassword: string };
    const user = await db.user.findUniqueOrThrow({ where: { id: p.userId }, select: { passwordHash: true } });
    if (!user.passwordHash || !(await argon2.verify(user.passwordHash, input.currentPassword)))
      throw new HttpError(401, "INVALID_CREDENTIALS", "Current password is incorrect");
    const hash = await argon2.hash(input.newPassword, { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 });
    await serializableTransaction(db, async tx => {
      const changed = await tx.user.updateMany({ where: { id: p.userId, status: "ACTIVE",
        role: { in: ["ADVERTISER", "DRIVER"] }, passwordHash: user.passwordHash }, data: { passwordHash: hash } });
      if (changed.count !== 1) throw new HttpError(409, "ACCOUNT_CHANGED", "Account changed; sign in again");
      await tx.session.updateMany({ where: { userId: p.userId, revokedAt: null }, data: { revokedAt: new Date() } });
      await tx.otpChallenge.updateMany({ where: { userId: p.userId, purpose: "PASSWORD_RESET", consumedAt: null }, data: { consumedAt: new Date() } });
      await tx.auditEvent.create({ data: { actorUserId: p.userId, action: "account.password_changed", resourceType: "user", resourceId: p.userId } });
    });
    clearSessionCookie(res, settings);
    res.set("Cache-Control", "private, no-store").json({ data: { message: "Password updated. Sign in again." } });
  }));

  // Contact changes are separate from signup; a new destination must prove possession.
  const contactStart=z.strictObject({channel:z.enum(["email","phone"]),target:z.string().trim().max(320),currentPassword:z.string().min(1).max(256)});
  router.get("/me/contact",safe(async(req,res)=>{
    const p=await principalFor(req);requireRole(p,"ADVERTISER");
    const u=await db.user.findUniqueOrThrow({where:{id:p.userId},select:{email:true,phone:true,phoneVerifiedAt:true}});
    res.set("Cache-Control","private, no-store").json({data:{email:u.email,phone:u.phone,phoneVerified:Boolean(u.phoneVerifiedAt),smsAvailable:phoneVerificationAvailable()}});
  }));
  router.post("/me/contact/start",validateBody(contactStart),safe(async(req,res)=>{
    const p=await principalFor(req);requireRole(p,"ADVERTISER");mutation(req,p);
    const input=contactStart.parse(req.body);
    const target=input.channel==="email"?input.target.toLowerCase():input.target;
    if(input.channel==="email"?!z.email().safeParse(target).success:!/^\+[1-9][0-9]{7,14}$/.test(target))throw new HttpError(422,"CONTACT_INVALID","Enter a valid email or international phone number");
    await takeAuthRateSlot(db,settings,"contact-start-user",p.userId,5,3600);
    await takeAuthRateSlot(db,settings,"contact-start-target",target,4,3600);
    const u=await db.user.findUniqueOrThrow({where:{id:p.userId}});
    if(!u.passwordHash||!await argon2.verify(u.passwordHash,input.currentPassword))throw new HttpError(401,"INVALID_CREDENTIALS","Current password is incorrect");
    if(target===(input.channel==="email"?u.email:u.phone))throw new HttpError(422,"CONTACT_UNCHANGED","Choose a different contact");
    if(input.channel==="phone"&&!phoneVerificationAvailable())throw new HttpError(503,"SMS_UNAVAILABLE","Verified phone changes are not configured");
    const id=randomUUID(),code=makeCode(),expiresAt=new Date(Date.now()+600000);
    const proof=mac(settings,"contact-password",u.passwordHash);
    await serializableTransaction(db,async tx=>{
      await tx.contactChange.updateMany({where:{userId:p.userId,channel:input.channel,consumedAt:null},data:{consumedAt:new Date()}});
      await tx.contactChange.create({data:{id,userId:p.userId,sessionId:p.sessionId,channel:input.channel,target,passwordProof:proof,
        codeHash:input.channel==="email"?mac(settings,"contact-email",id+"."+code):null,expiresAt}});
    });
    try{
      if(input.channel==="email")await sender({to:target,subject:"BlinkMyAd contact change code",text:"Your new email verification code is "+code+". It expires in 10 minutes. Ignore if you did not request this."});
      else{const providerSid=await startPhoneVerification(target);await db.contactChange.updateMany({where:{id,consumedAt:null},data:{providerSid}});}
    }catch{await db.contactChange.updateMany({where:{id,consumedAt:null},data:{consumedAt:new Date()}});throw new HttpError(503,"DELIVERY_UNAVAILABLE","Contact verification could not be sent");}
    res.set("Cache-Control","private, no-store").status(201).json({data:{challengeId:id,expiresAt:expiresAt.toISOString()}});
  }));
  const contactFinish=z.strictObject({challengeId:uuid,code:z.string().regex(/^\d{6}$/)});
  router.post("/me/contact/verify",validateBody(contactFinish),safe(async(req,res)=>{
    const p=await principalFor(req);requireRole(p,"ADVERTISER");mutation(req,p);const input=contactFinish.parse(req.body);
    await takeAuthRateSlot(db,settings,"contact-confirm-user",p.userId,15,900);
    const c=await db.contactChange.findFirst({where:{id:input.challengeId,userId:p.userId,sessionId:p.sessionId,consumedAt:null,expiresAt:{gt:new Date()},attempts:{lt:5}}});
    const u=await db.user.findUniqueOrThrow({where:{id:p.userId}});
    if(!c||!u.passwordHash||!constantTimeHexMatch(c.passwordProof,mac(settings,"contact-password",u.passwordHash)))throw new HttpError(401,"INVALID_CODE","Invalid or expired contact code");
    const attempt=await db.contactChange.updateMany({where:{id:c.id,consumedAt:null,expiresAt:{gt:new Date()},attempts:{lt:5}},data:{attempts:{increment:1}}});
    if(attempt.count!==1)throw new HttpError(401,"INVALID_CODE","Invalid or expired contact code");
    const valid=c.channel==="email"?Boolean(c.codeHash&&constantTimeHexMatch(c.codeHash,mac(settings,"contact-email",c.id+"."+input.code))):Boolean(c.providerSid&&await checkPhoneVerification(c.providerSid,c.target,input.code));
    if(!valid)throw new HttpError(401,"INVALID_CODE","Invalid or expired contact code");
    try{await serializableTransaction(db,async tx=>{
      const consumed=await tx.contactChange.updateMany({where:{id:c.id,consumedAt:null,expiresAt:{gt:new Date()}},data:{consumedAt:new Date()}});
      if(consumed.count!==1)throw new HttpError(409,"CONTACT_CHANGED","Request a new verification");
      const changed=await tx.user.updateMany({where:{id:p.userId,status:"ACTIVE",passwordHash:u.passwordHash,email:u.email,phone:u.phone},data:c.channel==="email"?{email:c.target,emailVerifiedAt:new Date()}:{phone:c.target,phoneVerifiedAt:new Date()}});
      if(changed.count!==1)throw new HttpError(409,"CONTACT_CHANGED","Account changed; request a new verification");
      await tx.contactChange.updateMany({where:{userId:p.userId,consumedAt:null},data:{consumedAt:new Date()}});
      await tx.session.updateMany({where:{userId:p.userId,revokedAt:null},data:{revokedAt:new Date()}});
      await tx.otpChallenge.updateMany({where:{userId:p.userId,consumedAt:null},data:{consumedAt:new Date()}});
      await tx.auditEvent.create({data:{actorUserId:p.userId,action:"account."+c.channel+"_changed",resourceType:"user",resourceId:p.userId}});
    });}catch(e){if(e instanceof Prisma.PrismaClientKnownRequestError&&e.code==="P2002")throw new HttpError(409,"CONTACT_UNAVAILABLE","Contact cannot be assigned");throw e;}
    clearSessionCookie(res,settings);
    try{await sender({to:u.email,subject:"BlinkMyAd account contact changed",text:"A verified contact on your account was changed. All sessions were signed out. Contact support if you did not authorize this."});}catch{/* committed account change remains successful */}
    res.set("Cache-Control","private, no-store").json({data:{message:"Contact updated. Sign in again."}});
  }));

  router.get("/me/notification-preferences",safe(async(req,res)=>{
    const p=await principalFor(req);requireRole(p,"ADVERTISER");
    const u=await db.user.findUniqueOrThrow({where:{id:p.userId},select:{notificationView:true,marketingEmailOptIn:true}});
    res.set("Cache-Control","private, no-store").json({data:u});
  }));
  const notificationPreferences=z.strictObject({notificationView:z.enum(["all","unread"]),marketingEmailOptIn:z.boolean()});
  router.patch("/me/notification-preferences",validateBody(notificationPreferences),safe(async(req,res)=>{
    const p=await principalFor(req);requireRole(p,"ADVERTISER");mutation(req,p);
    const input=notificationPreferences.parse(req.body);
    await serializableTransaction(db,async tx=>{
      await tx.user.update({where:{id:p.userId},data:input});
      await tx.auditEvent.create({data:{actorUserId:p.userId,action:"account.notification_preferences_updated",resourceType:"user",resourceId:p.userId,metadata:input}});
    });
    res.set("Cache-Control","private, no-store").json({data:input});
  }));

  // A deactivation request notifies BMA; it never deletes records or bypasses financial review.
  router.get("/me/deactivation",safe(async(req,res)=>{
    const p=await principalFor(req);requireRole(p,"ADVERTISER");
    const t=await db.supportTicket.findFirst({where:{createdByUserId:p.userId,subject:"Account deactivation request"},orderBy:{createdAt:"desc"},select:{id:true,status:true,createdAt:true}});
    res.set("Cache-Control","private, no-store").json({data:t?{id:t.id,status:t.status.toLowerCase(),createdAt:t.createdAt.toISOString()}:null});
  }));
  const deactivate=z.strictObject({reason:z.string().trim().min(12).max(1000),confirm:z.literal(true)});
  router.post("/me/deactivation",validateBody(deactivate),safe(async(req,res)=>{
    const p=await principalFor(req);requireRole(p,"ADVERTISER");mutation(req,p);const input=deactivate.parse(req.body);
    const t=await serializableTransaction(db,async tx=>{
      const existing=await tx.supportTicket.findFirst({where:{createdByUserId:p.userId,subject:"Account deactivation request",status:{in:["OPEN","IN_PROGRESS"]}}});
      if(existing)return existing;
      const ticket=await tx.supportTicket.create({data:{createdByUserId:p.userId,category:"GENERAL",subject:"Account deactivation request",description:input.reason}});
      const admins=await tx.user.findMany({where:{role:"ADMIN",status:"ACTIVE",emailVerifiedAt:{not:null}},select:{id:true},take:100});
      await enqueueSupportNotice(tx,"account-deactivation:"+ticket.id,admins.map(a=>a.id),ticket.id,"SUPPORT","Account deactivation requested","Review active campaigns and financial obligations before deactivation.");
      await tx.auditEvent.create({data:{actorUserId:p.userId,action:"account.deactivation_requested",resourceType:"support_ticket",resourceId:ticket.id}});
      return ticket;
    });
    res.set("Cache-Control","private, no-store").status(201).json({data:{id:t.id,status:t.status.toLowerCase(),createdAt:t.createdAt.toISOString()}});
  }));

  // Session identifiers are opaque record IDs, never cookie tokens or hashes.
  router.get("/me/sessions", safe(async (req, res) => {
    const p = await principalFor(req);
    const rows = await db.session.findMany({
      where: { userId: p.userId, revokedAt: null, expiresAt: { gt: new Date() } },
      select: { id: true, createdAt: true, expiresAt: true, lastSeenAt: true },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 100,
    });
    res.set("Cache-Control", "private, no-store").json({ data: rows.map(s => ({
      id: s.id, current: s.id === p.sessionId, createdAt: s.createdAt.toISOString(),
      expiresAt: s.expiresAt.toISOString(), lastSeenAt: s.lastSeenAt?.toISOString() ?? null,
    })) });
  }));

  router.delete("/me/sessions/:sessionId", safe(async (req, res) => {
    const p = await principalFor(req);
    mutation(req, p);
    const parsed = uuid.safeParse(req.params.sessionId);
    if (!parsed.success) throw new HttpError(404, "NOT_FOUND", "Session unavailable");
    if (parsed.data === p.sessionId) throw new HttpError(422, "CURRENT_SESSION", "Use sign out for the current session");
    await serializableTransaction(db, async tx => {
      const changed = await tx.session.updateMany({
        where: { id: parsed.data, userId: p.userId, revokedAt: null, expiresAt: { gt: new Date() } },
        data: { revokedAt: new Date() },
      });
      if (changed.count !== 1) throw new HttpError(404, "NOT_FOUND", "Session unavailable");
      await tx.auditEvent.create({ data: {
        actorUserId: p.userId, action: "account.session_revoked",
        resourceType: "user", resourceId: p.userId,
      } });
    });
    res.set("Cache-Control", "private, no-store").json({ data: { message: "Session signed out" } });
  }));

  // Active membership roster is visible only to current members; expose no emails or credentials.
  router.get("/businesses/:businessId/team", safe(async (req, res) => {
    const p = await principalFor(req);
    requireRole(p, "ADVERTISER");
    const businessId = businessIdParam(req);
    const business = await db.business.findFirst({
      where: { id: businessId, archivedAt: null,
        memberships: { some: { userId: p.userId, revokedAt: null } } },
      select: { id: true },
    });
    if (!business) throw new HttpError(404, "NOT_FOUND", "Business not found");
    const rows = await db.businessMembership.findMany({
      where: { businessId, revokedAt: null, business: { archivedAt: null,
        memberships: { some: { userId: p.userId, revokedAt: null } } } },
      select: { id: true, userId: true, role: true, createdAt: true, user: { select: { displayName: true } } },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }], take: 100,
    });
    res.set("Cache-Control", "private, no-store").json({ data: rows.map(row => ({
      id: row.id, name: row.user.displayName, role: row.role.toLowerCase(),
      current: row.userId === p.userId, joinedAt: row.createdAt.toISOString(),
    })) });
  }));

  // Team invites require acceptance by an existing verified, independently eligible advertiser.
  const ownerScope=(businessId:string,userId:string)=>({id:businessId,ownerUserId:userId,archivedAt:null,memberships:{some:{userId,role:"OWNER" as const,revokedAt:null}}});
  const inviteInput=z.strictObject({email:z.email().max(320).transform(v=>v.toLowerCase()),role:z.enum(["MANAGER","VIEWER"])});
  router.get("/businesses/:businessId/invitations",safe(async(req,res)=>{
    const p=await principalFor(req);requireRole(p,"ADVERTISER");const businessId=businessIdParam(req);
    if(!await db.business.findFirst({where:ownerScope(businessId,p.userId)}))throw new HttpError(404,"NOT_FOUND","Business unavailable");
    const rows=await db.teamInvitation.findMany({where:{businessId,acceptedAt:null,revokedAt:null,expiresAt:{gt:new Date()}},include:{invitee:{select:{displayName:true}}},take:100,orderBy:{createdAt:"desc"}});
    res.set("Cache-Control","private, no-store").json({data:rows.map(v=>({id:v.id,name:v.invitee.displayName,role:v.role.toLowerCase(),expiresAt:v.expiresAt.toISOString()}))});
  }));
  router.post("/businesses/:businessId/invitations",validateBody(inviteInput),safe(async(req,res)=>{
    const p=await principalFor(req);requireRole(p,"ADVERTISER");mutation(req,p);const businessId=businessIdParam(req),input=inviteInput.parse(req.body);
    await takeAuthRateSlot(db,settings,"team-invite",p.userId,20,3600);
    const result=await serializableTransaction(db,async tx=>{
      const business=await tx.business.findFirst({where:ownerScope(businessId,p.userId)});
      if(!business)throw new HttpError(404,"NOT_FOUND","Business unavailable");
      const invitee=await tx.user.findFirst({where:{email:input.email,role:"ADVERTISER",status:"ACTIVE",emailVerifiedAt:{not:null},advertiserKycStatus:"APPROVED",advertiserKycApprovedAt:{not:null},id:{not:p.userId}}});
      if(!invitee)throw new HttpError(422,"INVITEE_UNAVAILABLE","Invite an existing eligible advertiser account");
      if(await tx.businessMembership.findFirst({where:{businessId,userId:invitee.id,revokedAt:null}}))throw new HttpError(409,"ALREADY_MEMBER","Advertiser is already a member");
      const pending=await tx.teamInvitation.count({where:{businessId,acceptedAt:null,revokedAt:null,expiresAt:{gt:new Date()}}});
      if(pending>=50)throw new HttpError(409,"INVITE_LIMIT","Too many pending invitations");
      const data={inviterUserId:p.userId,role:input.role,expiresAt:new Date(Date.now()+7*86400000),acceptedAt:null,revokedAt:null};
      const invitation=await tx.teamInvitation.upsert({where:{businessId_inviteeUserId:{businessId,inviteeUserId:invitee.id}},create:{businessId,inviteeUserId:invitee.id,...data},update:data});
      await tx.auditEvent.create({data:{actorUserId:p.userId,action:"business.invitation_created",resourceType:"team_invitation",resourceId:invitation.id}});
      return {invitation,email:invitee.email};
    });
    try{await sender({to:result.email,subject:"BlinkMyAd team invitation",text:"You have a pending team invitation. Sign in to BlinkMyAd and open advertiser settings to review it. No access is granted until you accept."});}catch{/* in-app invitation persists */}
    res.status(201).json({data:{id:result.invitation.id,expiresAt:result.invitation.expiresAt.toISOString()}});
  }));
  router.get("/me/team-invitations",safe(async(req,res)=>{
    const p=await principalFor(req);requireRole(p,"ADVERTISER");
    const rows=await db.teamInvitation.findMany({where:{inviteeUserId:p.userId,acceptedAt:null,revokedAt:null,expiresAt:{gt:new Date()},business:{archivedAt:null}},include:{business:{select:{displayName:true}}},take:100,orderBy:{createdAt:"desc"}});
    res.set("Cache-Control","private, no-store").json({data:rows.map(v=>({id:v.id,name:v.business.displayName,role:v.role.toLowerCase(),expiresAt:v.expiresAt.toISOString()}))});
  }));
  router.post("/me/team-invitations/:invitationId/accept",validateBody(z.strictObject({})),safe(async(req,res)=>{
    const p=await principalFor(req);requireRole(p,"ADVERTISER");mutation(req,p);const id=uuid.parse(req.params.invitationId);
    await serializableTransaction(db,async tx=>{
      const inv=await tx.teamInvitation.findFirst({where:{id,inviteeUserId:p.userId,acceptedAt:null,revokedAt:null,expiresAt:{gt:new Date()}}});
      if(!inv||!await tx.business.findFirst({where:ownerScope(inv.businessId,inv.inviterUserId)}))throw new HttpError(404,"NOT_FOUND","Invitation unavailable");
      if(await tx.businessMembership.findFirst({where:{businessId:inv.businessId,userId:p.userId,revokedAt:null}}))throw new HttpError(409,"ALREADY_MEMBER","Already a team member");
      if(await tx.businessMembership.count({where:{businessId:inv.businessId,revokedAt:null}})>=100)throw new HttpError(409,"TEAM_LIMIT","Team member limit reached");
      const updated=await tx.teamInvitation.updateMany({where:{id,acceptedAt:null,revokedAt:null,expiresAt:{gt:new Date()}},data:{acceptedAt:new Date()}});
      if(updated.count!==1)throw new HttpError(409,"INVITE_CHANGED","Invitation unavailable");
      await tx.businessMembership.upsert({where:{businessId_userId:{businessId:inv.businessId,userId:p.userId}},create:{businessId:inv.businessId,userId:p.userId,role:inv.role},update:{role:inv.role,revokedAt:null}});
      await tx.auditEvent.create({data:{actorUserId:p.userId,action:"business.invitation_accepted",resourceType:"team_invitation",resourceId:id}});
    });res.json({data:{accepted:true}});
  }));
  router.delete("/businesses/:businessId/invitations/:invitationId",safe(async(req,res)=>{
    const p=await principalFor(req);requireRole(p,"ADVERTISER");mutation(req,p);const businessId=businessIdParam(req),id=uuid.parse(req.params.invitationId);
    await serializableTransaction(db,async tx=>{
      const changed=await tx.teamInvitation.updateMany({where:{id,businessId,acceptedAt:null,revokedAt:null,business:ownerScope(businessId,p.userId)},data:{revokedAt:new Date()}});
      if(changed.count!==1)throw new HttpError(404,"NOT_FOUND","Invitation unavailable");
      await tx.auditEvent.create({data:{actorUserId:p.userId,action:"business.invitation_revoked",resourceType:"team_invitation",resourceId:id}});
    });res.json({data:{revoked:true}});
  }));
  router.patch("/businesses/:businessId/team/:membershipId",validateBody(z.strictObject({role:z.enum(["MANAGER","VIEWER"])})),safe(async(req,res)=>{
    const p=await principalFor(req);requireRole(p,"ADVERTISER");mutation(req,p);const businessId=businessIdParam(req),id=uuid.parse(req.params.membershipId);
    const input=z.strictObject({role:z.enum(["MANAGER","VIEWER"])}).parse(req.body);
    await serializableTransaction(db,async tx=>{
      const changed=await tx.businessMembership.updateMany({where:{id,businessId,revokedAt:null,role:{in:["MANAGER","VIEWER"]},userId:{not:p.userId},business:ownerScope(businessId,p.userId)},data:{role:input.role}});
      if(changed.count!==1)throw new HttpError(404,"NOT_FOUND","Membership unavailable");
      await tx.auditEvent.create({data:{actorUserId:p.userId,action:"business.member_role_changed",resourceType:"business_membership",resourceId:id,metadata:{role:input.role}}});
    });res.json({data:{role:input.role.toLowerCase()}});
  }));

  // Only the actual active owner may remove non-owner memberships.
  router.delete("/businesses/:businessId/team/:membershipId", safe(async (req, res) => {
    const p = await principalFor(req);
    requireRole(p, "ADVERTISER");
    mutation(req, p);
    const businessId = businessIdParam(req);
    const membershipId = uuid.safeParse(req.params.membershipId);
    if (!membershipId.success) throw new HttpError(404, "NOT_FOUND", "Membership unavailable");
    await serializableTransaction(db, async tx => {
      const removed = await tx.businessMembership.updateMany({
        where: { id: membershipId.data, businessId, revokedAt: null,
          role: { in: ["MANAGER", "VIEWER"] }, userId: { not: p.userId },
          business: { ownerUserId: p.userId, archivedAt: null,
            memberships: { some: { userId: p.userId, revokedAt: null, role: "OWNER" } } } },
        data: { revokedAt: new Date() },
      });
      if (removed.count !== 1) throw new HttpError(404, "NOT_FOUND", "Membership unavailable");
      await tx.auditEvent.create({ data: {
        actorUserId: p.userId, action: "business.member_revoked",
        resourceType: "business_membership", resourceId: membershipId.data,
      } });
    });
    res.set("Cache-Control", "private, no-store").json({ data: { message: "Membership removed" } });
  }));

  router.post("/businesses", validateBody(createBusinessInput), safe(async (req, res) => {
    const p = await principalFor(req);
    requireRole(p, "ADVERTISER");
    mutation(req, p);
    const input = createBusinessInput.parse(req.body);
    let business: Business;
    try {
      business = await createOwnedBusiness(db, p.userId, input);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new HttpError(409, "BUSINESS_EXISTS", "Business slug is already registered");
      }
      if (error instanceof Error && error.message.startsWith("Maximum ten")) {
        throw new HttpError(409, "BUSINESS_LIMIT", "Maximum active business count reached");
      }
      throw error;
    }
    res.status(201).json({ data: outputBusiness(business) });
  }));

  // A legacy single-business alias; requires the same current DB membership as detail reads.
  router.get("/businesses/me", safe(async (req, res) => {
    const p = await principalFor(req);
    requireRole(p, "ADVERTISER", "ADMIN");
    const entry = await db.businessMembership.findFirst({
      where: { userId: p.userId, revokedAt: null, business: { archivedAt: null } },
      include: { business: true },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });
    if (!entry) throw new HttpError(404, "NOT_FOUND", "Business not found");
    res.json({ data: outputBusiness(entry.business) });
  }));

  router.patch("/businesses/me", validateBody(updateBusinessInput), safe(async (req, res) => {
    const p = await principalFor(req);
    requireRole(p, "ADVERTISER");
    mutation(req, p);
    const owned = await db.business.findFirst({
      where: { ownerUserId: p.userId, archivedAt: null },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { id: true },
    });
    if (!owned) throw new HttpError(404, "NOT_FOUND", "Business not found");
    const business = await updateBusiness(db, p, owned.id, updateBusinessInput.parse(req.body));
    res.json({ data: outputBusiness(business) });
  }));

  router.get("/businesses", safe(async (req, res) => {
    const p = await principalFor(req);
    requireRole(p, "ADVERTISER", "ADMIN");
    const n = Number(req.query.limit ?? "20");
    if (!Number.isInteger(n) || n < 1 || n > 100) {
      throw new HttpError(422, "VALIDATION_ERROR", "limit must be between 1 and 100");
    }
    let cursor: string | undefined;
    if (req.query.cursor !== undefined) {
      if (typeof req.query.cursor !== "string") throw new HttpError(422, "VALIDATION_ERROR", "Invalid cursor");
      try { cursor = Buffer.from(req.query.cursor, "base64url").toString("utf8"); }
      catch { throw new HttpError(422, "VALIDATION_ERROR", "Invalid cursor"); }
      if (!uuid.safeParse(cursor).success) throw new HttpError(422, "VALIDATION_ERROR", "Invalid cursor");
      const visible = await db.businessMembership.findFirst({
        where: { id: cursor, userId: p.userId, revokedAt: null, business: { archivedAt: null } },
        select: { id: true },
      });
      if (!visible) throw new HttpError(422, "VALIDATION_ERROR", "Invalid cursor");
    }
    const memberships = await db.businessMembership.findMany({
      where: { userId: p.userId, revokedAt: null, business: { archivedAt: null } },
      include: { business: true },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      take: n + 1,
    });
    const items = memberships.slice(0, n);
    const next = memberships.length > n && items.length
      ? Buffer.from(items[items.length - 1]!.id, "utf8").toString("base64url") : null;
    res.json({ data: items.map(row => outputBusiness(row.business)),
      meta: { nextCursor: next, limit: n } });
  }));

  router.get("/businesses/:businessId", safe(async (req, res) => {
    const p = await principalFor(req);
    requireRole(p, "ADVERTISER", "ADMIN");
    const businessId = businessIdParam(req);
    await requireBusinessMembership(db, p, businessId);
    const business = await db.business.findFirst({
      where: { id: businessId, archivedAt: null,
        memberships: { some: { userId: p.userId, revokedAt: null } } },
    });
    if (!business) throw new HttpError(404, "NOT_FOUND", "Business not found");
    res.json({ data: outputBusiness(business) });
  }));

  router.patch("/businesses/:businessId", validateBody(updateBusinessInput), safe(async (req, res) => {
    const p = await principalFor(req);
    requireRole(p, "ADVERTISER");
    mutation(req, p);
    const businessId = businessIdParam(req);
    const business = await updateBusiness(db, p, businessId, updateBusinessInput.parse(req.body));
    res.json({ data: outputBusiness(business) });
  }));

  router.delete("/businesses/:businessId", safe(async (req, res) => {
    const p = await principalFor(req);
    requireRole(p, "ADVERTISER");
    mutation(req, p);
    const id = businessIdParam(req);
    await serializableTransaction(db, async tx => {
      const closed = await tx.business.updateMany({
        where: { id, ownerUserId: p.userId, archivedAt: null,
          memberships: { some: { userId: p.userId, revokedAt: null, role: "OWNER" } } },
        data: { archivedAt: new Date() },
      });
      if (closed.count !== 1) throw new HttpError(404, "NOT_FOUND", "Business not found");
      await tx.businessMembership.updateMany({
        where: { businessId: id, revokedAt: null }, data: { revokedAt: new Date() },
      });
      await tx.auditEvent.create({ data: {
        actorUserId: p.userId, action: "business.archived", resourceType: "business", resourceId: id,
      } });
      await tx.outboxEvent.create({ data: {
        aggregateType: "business", aggregateId: id,
        eventType: "business.archived", payload: { businessId: id },
      } });
    });
    res.json({ data: { message: "Business archived" } });
  }));

  router.post("/enquiries", validateBody(enquiryInput), safe(async (req, res) => {
    checkPublicOrigin(req, config);
    const input = enquiryInput.parse(req.body);
    const ip = req.ip || req.socket.remoteAddress || "unknown";
    await takeAuthRateSlot(db, settings, "enquiry-ip", ip, 10, 3600);
    await takeAuthRateSlot(db, settings, "enquiry-email", input.email, 3, 3600);
    const valid = await verifyCaptcha(input.captchaToken, ip);
    if (!valid) throw new HttpError(422, "CAPTCHA_FAILED", "Enquiry verification failed");
    const now = new Date();
    const id = randomUUID();
    const submitterHash = mac(settings, "enquiry-submitter", ip);
    await db.$transaction([
      db.enquiry.create({ data: { id, name: input.name, email: input.email,
        subject: input.subject, message: input.message, consentAt: now,
        captchaVerifiedAt: now, submitterHash } }),
      db.outboxEvent.create({ data: { aggregateType: "enquiry", aggregateId: id,
        eventType: "enquiry.received", payload: { enquiryId: id } } }),
    ]);
    res.status(201).json({ data: { message: "Your enquiry has been received" } });
  }));

  return router;
}

async function updateBusiness(
  db: PrismaClient, principal: AuthPrincipal, id: string,
  values: z.output<typeof updateBusinessInput>,
): Promise<Business> {
  return serializableTransaction(db, async tx => {
    const updated = await tx.business.updateMany({
      where: { id, archivedAt: null, memberships: { some: {
        userId: principal.userId, revokedAt: null, role: { in: ["OWNER", "MANAGER"] },
      } } },
      data: values,
    });
    if (updated.count !== 1) throw new HttpError(404, "NOT_FOUND", "Business not found");
    const business = await tx.business.findUniqueOrThrow({ where: { id } });
    await tx.auditEvent.create({ data: {
      actorUserId: principal.userId, action: "business.updated", resourceType: "business", resourceId: id,
    } });
    await tx.outboxEvent.create({ data: {
      aggregateType: "business", aggregateId: id,
      eventType: "business.updated", payload: { businessId: id },
    } });
    return business;
  });
}
