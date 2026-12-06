"use client";

import * as React from "react";
import Image from "next/image";
import { Camera, UserRound } from "lucide-react";
import { api } from "@/services/api-client";
import { message, Notice, secondary } from "./common";

type AvatarResponse = { avatar: string | null };
const avatarChanged = "advibe:profile-avatar-changed";
const maxSourceBytes = 10 * 1024 * 1024;
const maxJpegBytes = 45 * 1024;
const edge = 256;
const accepted = ["image/jpeg", "image/png", "image/webp"];

export function useAdvertiserAvatar(){
 const [avatar, setAvatar] = React.useState<string | null>(null);
 const [error, setError] = React.useState("");
 const [loading, setLoading] = React.useState(true);
 React.useEffect(() => {
  let current: AbortController | undefined;
  function refresh(){
   current?.abort();
   const controller = new AbortController();
   current = controller;
   void api<AvatarResponse>("/me/avatar", { signal: controller.signal }).then(result => {
    if(!controller.signal.aborted){setAvatar(result.avatar);setError("");}
   }).catch(e => {
    if(!controller.signal.aborted)setError(message(e));
   }).finally(() => {
    if(!controller.signal.aborted)setLoading(false);
   });
  }
  window.addEventListener(avatarChanged, refresh);
  refresh();
  return () => {current?.abort();window.removeEventListener(avatarChanged, refresh);};
 }, []);
 function update(value: string | null){
  setAvatar(value);setError("");
  window.dispatchEvent(new Event(avatarChanged));
 }
 return {avatar, error, loading, update};
}

async function encodeAvatar(file: File): Promise<string>{
 if(!accepted.includes(file.type) || !file.size || file.size > maxSourceBytes)
  throw Error("Choose a JPG, PNG or WebP image up to 10 MB.");
 const url = URL.createObjectURL(file);
 try{
  const source = new window.Image();
  source.src = url;
  try{await source.decode();}catch{throw Error("This photo could not be opened. Choose another image.");}
  const side = Math.min(source.naturalWidth, source.naturalHeight);
  if(side<1 || source.naturalWidth*source.naturalHeight>36_000_000)
   throw Error("This photo is too large. Choose one that is under 36 megapixels.");
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = edge;
  const ctx = canvas.getContext("2d");
  if(!ctx)throw Error("Photo processing is not available in this browser.");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0,0,edge,edge);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(source,(source.naturalWidth-side)/2,(source.naturalHeight-side)/2,side,side,0,0,edge,edge);
  for(const quality of [0.86,0.74,0.55,0.37]){
   const base64 = canvas.toDataURL("image/jpeg",quality).split(",")[1];
   if(base64 && base64.length <= maxJpegBytes*4/3)return base64;
  }
  throw Error("This photo could not be reduced to the upload limit. Choose another image.");
 }finally{URL.revokeObjectURL(url);}
}

export function AdvertiserProfilePhoto({csrfToken}:{csrfToken:string}){
 const {avatar, error: loadError, loading, update} = useAdvertiserAvatar();
 const [busy, setBusy] = React.useState(false);
 const [error, setError] = React.useState("");
 const [notice, setNotice] = React.useState("");
 const locked = React.useRef(false);
 const picker = React.useRef<HTMLInputElement>(null);
 async function change(file?: File){
  if(locked.current)return;
  locked.current=true;setBusy(true);setError("");setNotice("");
  try{
   const result = file
    ? await api<AvatarResponse>("/me/avatar", {method:"PUT",csrfToken,body:{jpeg:await encodeAvatar(file)}})
    : await api<AvatarResponse>("/me/avatar", {method:"DELETE",csrfToken});
   update(result.avatar);setNotice(file?"Profile photo updated.":"Profile photo removed.");
  }catch(e){setError(message(e));}
  finally{locked.current=false;setBusy(false);}
 }
 return <div className="space-y-3 rounded-xl border border-line p-4">
  <div className="flex flex-wrap items-center gap-4">
   <span className="relative flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-full bg-blue-50 text-blue-700">
    {avatar?<Image src={avatar} alt="Your profile photo" width={64} height={64} unoptimized className="size-full object-cover"/>:<UserRound size={24} aria-hidden="true"/>}
   </span>
   <div className="space-y-1.5">
    <h3 className="font-semibold">Profile photo</h3>
    <p id="profile-photo-hint" className="text-xs text-ink-muted">JPG, PNG or WebP, up to 10 MB. Your photo is cropped to a square.</p>
    <input ref={picker} type="file" hidden accept={accepted.join(",")} aria-label="Choose profile photo"
     disabled={busy||loading} onChange={event=>{const file=event.target.files?.[0];event.target.value="";if(file)void change(file);}}/>
    <div className="flex flex-wrap gap-2">
     <button type="button" className={secondary} aria-describedby="profile-photo-hint" disabled={busy||loading} onClick={()=>picker.current?.click()}>
      <Camera size={15} aria-hidden="true"/> {busy?"Saving photo…":avatar?"Change photo":"Upload photo"}
     </button>
     {avatar&&<button type="button" className={secondary} disabled={busy} onClick={()=>void change()}>Remove photo</button>}
    </div>
   </div>
  </div>
  {(error||loadError)&&<Notice kind="error">{error||loadError}</Notice>}
  {notice&&<Notice kind="success">{notice}</Notice>}
 </div>;
}
