"use client";

import * as React from "react";
import { QrCode } from "lucide-react";

const qrMaxLength=500;
// Keep the client/server normalization in sync. A QR destination is stored as
// plain data; accepting it does not fetch it or mark it approved for playback.
export function normalizeCampaignQrDestination(raw:string):string|null{
 const value=raw.trim();
 if(!value)return "";
 if(value.length>qrMaxLength||/\s/u.test(value)||value.includes("\\")||
   Array.from(value).some(c=>c.charCodeAt(0)<32||c.charCodeAt(0)===127))return null;
 const bare=!value.toLowerCase().startsWith("https://");
 if(bare?!/^[^/:?#]+\.[^/:?#]+(?:[/?#]|$)/u.test(value):!/^https:\/\/[^/?#]/iu.test(value))return null;
 let url:URL;
 try{url=new URL(bare?"https://"+value:value);}catch{return null;}
 const labels=url.hostname.split(".");
 const tld=labels.at(-1)??"";
 if(url.protocol!=="https:"||url.username||url.password||url.port||labels.length<2||
   labels.some(label=>!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label))||
   !/^(?:[a-z]{2,63}|xn--[a-z0-9-]{2,59})$/i.test(tld)||
   ["local","localhost","internal","test","invalid","example","onion","home","lan","corp"].includes(tld)||
   url.href.length>qrMaxLength)return null;
 return url.href;
}

export function CampaignQrField({value,onChange}:{value:string;onChange:(value:string)=>void}){
 const id=React.useId();
 const [touched,setTouched]=React.useState(false);
 const invalid=touched&&normalizeCampaignQrDestination(value)===null;
 return <section className="my-4 rounded-xl border border-line bg-paper p-4" aria-labelledby={id+"-heading"}>
  <div className="flex items-start gap-3">
   <span className="rounded-lg bg-blue-100 p-2 text-blue-700"><QrCode size={19} aria-hidden="true"/></span>
   <div className="min-w-0 flex-1">
    <h3 className="font-semibold text-ink" id={id+"-heading"}>Campaign QR link <span className="ml-1 text-xs font-normal text-ink-muted">Optional</span></h3>
    <p className="mt-1 text-sm text-ink-muted" id={id+"-help"}>Add your company website or paste the full link to your social profile. The link is saved with this campaign for a QR code to be added later.</p>
    <label className="mt-3 block text-sm font-medium text-ink" htmlFor={id}>Website or social profile URL</label>
    <input id={id} className="mt-1 block w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink" type="text" inputMode="url" autoCapitalize="none" autoComplete="url" spellCheck={false} maxLength={qrMaxLength} placeholder="yourcompany.com or instagram.com/yourcompany" value={value} onChange={event=>onChange(event.target.value)} onBlur={()=>setTouched(true)} aria-invalid={invalid||undefined} aria-describedby={id+"-help"+(invalid?" "+id+"-error":"")}/>
    {invalid&&<p className="mt-2 text-sm text-red-700" id={id+"-error"}>Enter a public HTTPS website or paste the full profile link.</p>}
   </div>
  </div>
 </section>;
}
