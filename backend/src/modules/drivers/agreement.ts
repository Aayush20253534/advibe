import {createHash} from "node:crypto";
import type {Prisma} from "@prisma/client";
import {HttpError} from "../../lib/http-error.js";

const version=/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
export const internalAgreementVersion="internal-test-driver-v1";
const internalPrivacyVersion="internal-test-driver-privacy-v1";
const accountId=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const digest=(text:string)=>createHash("sha256").update(text,"utf8").digest("hex");
const publishedText=(text:string)=>text.length>=80&&text.length<=24000&&!/(?:\[DRAFT\]|NOT FOR PUBLICATION|\[LEGAL ENTITY\])/i.test(text);

export function publishedDriverAgreement(env:NodeJS.ProcessEnv=process.env){
 const templateVersion=env.DRIVER_AGREEMENT_VERSION??"",privacyVersion=env.DRIVER_PRIVACY_VERSION??"";
 const templateSha256=env.DRIVER_AGREEMENT_SHA256??"",privacySha256=env.DRIVER_PRIVACY_SHA256??"";
 const agreementText=(env.DRIVER_AGREEMENT_TEXT??"").replace(/\r\n/g,"\n"),privacyText=(env.DRIVER_PRIVACY_NOTICE_TEXT??"").replace(/\r\n/g,"\n");
 if(!version.test(templateVersion)||templateVersion.startsWith("internal-test-")||!version.test(privacyVersion)||!publishedText(agreementText)||
    !publishedText(privacyText)||digest(agreementText)!==templateSha256||digest(privacyText)!==privacySha256)return null;
 return {templateVersion,templateSha256,privacyVersion,agreementText,privacyText,internalTest:false};
}

type DriverAgreementPublication=NonNullable<ReturnType<typeof publishedDriverAgreement>>;

export function driverOnboardingAgreement(driverUserId:string,env:NodeJS.ProcessEnv=process.env,now=Date.now()):DriverAgreementPublication|null{
 const published=publishedDriverAgreement(env);
 if(published)return published;
 const id=env.DRIVER_ONBOARDING_TEST_USER_ID??"";
 const until=env.DRIVER_ONBOARDING_TEST_UNTIL??"";
 const expires=Date.parse(until);
 if(!accountId.test(id)||id.toLowerCase()!==driverUserId.toLowerCase()||
    !Number.isFinite(expires)||new Date(expires).toISOString()!==until||expires<=now||expires-now>7*86400000)return null;
 const agreementText="BlinkMyAd internal onboarding test. Continue only if you are testing this flow. This is not the Driver Partner Agreement. It does not approve your application, authorize work or activate equipment, campaigns, or payouts.";
 const privacyText="This private test saves your onboarding progress, a test acknowledgment and a test submission timestamp to your account. It does not submit your application to the real review queue or turn on location tracking. Do not provide extra documents or personal data for this test.";
 return {templateVersion:internalAgreementVersion,templateSha256:digest(agreementText),privacyVersion:internalPrivacyVersion,
  agreementText,privacyText,internalTest:true};
}

export function requireDriverOnboardingAgreement(driverUserId:string){
 const publication=driverOnboardingAgreement(driverUserId);
 if(!publication)throw new HttpError(503,"DRIVER_AGREEMENT_UNPUBLISHED","The driver agreement and privacy notice haven’t been published yet.");
 return publication;
}

export function acceptedDriverAgreement(db:Pick<Prisma.TransactionClient,"driverAgreement">,applicationId:string,driverUserId:string,publication:DriverAgreementPublication){
 return db.driverAgreement.findFirst({where:{applicationId,driverUserId,templateVersion:publication.templateVersion,
  templateSha256:publication.templateSha256,privacyVersion:publication.privacyVersion},select:{id:true}});
}
