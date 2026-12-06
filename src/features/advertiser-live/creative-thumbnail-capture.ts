import {api} from "@/services/api-client";

const width=96,height=72;
export const creativeThumbnailUpdated="bma:creative-thumbnail-ready";

/** The browser decodes only the user's local file. Original video is never downloaded for a thumbnail. */
export async function creativeThumbnailPixels(file:File):Promise<string>{
 const url=URL.createObjectURL(file);
 let stop:()=>void=()=>{};
 try{
  const frame=await new Promise<CanvasImageSource>((resolve,reject)=>{
   const failure=()=>reject(Error("This file couldn’t be previewed on this device."));
   const timer=window.setTimeout(failure,4500);
   if(file.type==="video/mp4"){
    const video=document.createElement("video");
    stop=()=>{window.clearTimeout(timer);video.removeAttribute("src");video.load();};
    video.muted=true;video.playsInline=true;video.preload="auto";
    video.addEventListener("error",failure,{once:true});
    video.addEventListener("loadedmetadata",()=>{
     if(!Number.isFinite(video.duration)||video.duration<=0||!video.videoWidth||!video.videoHeight){failure();return;}
     const time=Math.min(video.duration*0.2,1);
     video.addEventListener("seeked",()=>resolve(video),{once:true});
     video.currentTime=time;
    },{once:true});
    video.src=url;
   }else if(file.type==="image/png"||file.type==="image/jpeg"){
    const img=new Image();
    stop=()=>window.clearTimeout(timer);
    img.addEventListener("error",failure,{once:true});
    img.addEventListener("load",()=>resolve(img),{once:true});
    img.src=url;
   }else{
    window.clearTimeout(timer);failure();
   }
  });
  const [fw,fh]=frame instanceof HTMLVideoElement?[frame.videoWidth,frame.videoHeight]:
    frame instanceof HTMLImageElement?[frame.naturalWidth,frame.naturalHeight]:[0,0];
  if(!fw||!fh)throw Error("This file has no previewable frame.");
  const canvas=document.createElement("canvas");
  canvas.width=width;canvas.height=height;
  const ctx=canvas.getContext("2d",{willReadFrequently:true});
  if(!ctx)throw Error("Creative preview unavailable on this device.");
  const scale=Math.max(width/fw,height/fh);
  const sw=width/scale,sh=height/scale;
  ctx.fillStyle="#102343";
  ctx.fillRect(0,0,width,height);
  ctx.drawImage(frame,(fw-sw)/2,(fh-sh)/2,sw,sh,0,0,width,height);
  const {data}=ctx.getImageData(0,0,width,height);
  let rgb="";
  for(let i=0;i<data.length;i+=4)rgb+=String.fromCharCode(data[i]!,data[i+1]!,data[i+2]!);
  return btoa(rgb);
 }finally{stop();URL.revokeObjectURL(url);}
}

export async function saveCreativeThumbnail(assetId:string,sha256:string,rgb:string,csrfToken:string){
 await api<{saved:boolean}>("/creatives/assets/"+encodeURIComponent(assetId)+"/thumbnail",{
  method:"POST",csrfToken,body:{sourceSha256:sha256,rgb},
 });
 window.dispatchEvent(new CustomEvent(creativeThumbnailUpdated,{detail:assetId}));
}
