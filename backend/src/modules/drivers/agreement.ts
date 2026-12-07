import {createHash} from "node:crypto";
import type {Prisma} from "@prisma/client";
import {HttpError} from "../../lib/http-error.js";

const version=/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
const digest=(text:string)=>createHash("sha256").update(text,"utf8").digest("hex");
const publishedText=(text:string)=>text.length>=80&&text.length<=24000&&!/(?:\[DRAFT\]|NOT FOR PUBLICATION|\[LEGAL ENTITY\])/i.test(text);

export function publishedDriverAgreement(env:NodeJS.ProcessEnv=process.env){
 const templateVersion=env.DRIVER_AGREEMENT_VERSION??"",privacyVersion=env.DRIVER_PRIVACY_VERSION??"";
 const templateSha256=env.DRIVER_AGREEMENT_SHA256??"",privacySha256=env.DRIVER_PRIVACY_SHA256??"";
 const agreementText=(env.DRIVER_AGREEMENT_TEXT??"").replace(/\r\n/g,"\n"),privacyText=(env.DRIVER_PRIVACY_NOTICE_TEXT??"").replace(/\r\n/g,"\n");
 if(!version.test(templateVersion)||!version.test(privacyVersion)||!publishedText(agreementText)||
    !publishedText(privacyText)||digest(agreementText)!==templateSha256||digest(privacyText)!==privacySha256)return null;
 return {templateVersion,templateSha256,privacyVersion,agreementText,privacyText};
}

export function requirePublishedDriverAgreement(){
 const publication=publishedDriverAgreement();
 if(!publication)throw new HttpError(503,"DRIVER_AGREEMENT_UNPUBLISHED","The driver agreement and privacy notice haven’t been published yet.");
 return publication;
}

export function acceptedDriverAgreement(db:Pick<Prisma.TransactionClient,"driverAgreement">,applicationId:string,driverUserId:string,publication:NonNullable<ReturnType<typeof publishedDriverAgreement>>){
 return db.driverAgreement.findFirst({where:{applicationId,driverUserId,templateVersion:publication.templateVersion,
  templateSha256:publication.templateSha256,privacyVersion:publication.privacyVersion},select:{id:true}});
}
