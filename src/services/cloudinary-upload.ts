export type CloudinaryUploadFields=Record<string,string>;
export async function uploadCloudinaryForm(url:string,fields:CloudinaryUploadFields|undefined,file:File){
 const target=new URL(url);
 if(target.origin!=="https://api.cloudinary.com"||target.username||target.password||target.search||target.hash||!/^\/v1_1\/[a-zA-Z0-9_-]+\/raw\/upload$/.test(target.pathname)||!fields||fields.type!=="authenticated"||fields.overwrite!=="false"||fields.backup!=="false")throw Error("Secure Cloudinary upload unavailable.");
 const required=["public_id","type","overwrite","backup","timestamp","api_key","signature"];
 if(required.some(k=>typeof fields[k]!=="string"||!fields[k])||Object.keys(fields).some(k=>!required.includes(k)))throw Error("Invalid private upload intent.");
 const body=new FormData();for(const k of required)body.append(k,fields[k]!);
 body.append("file",file,"upload."+fields.public_id!.split(".").pop());
 return fetch(target,{method:"POST",body,credentials:"omit",redirect:"error",referrerPolicy:"no-referrer",signal:AbortSignal.timeout(180000)});
}
