"use client";

import {useEffect,useState} from "react";

export function DeferredHeroVideo({src,poster}:{src:string;poster:string}){
 const [play,setPlay]=useState(false);
 useEffect(()=>{
  const motion=window.matchMedia("(prefers-reduced-motion: reduce)");
  const connection=(navigator as Navigator&{connection?:{saveData?:boolean}}).connection;
  let timer:number|undefined;
  let idle:number|undefined;
  function schedule(){
   if(timer!==undefined)window.clearTimeout(timer);
   if(idle!==undefined)window.cancelIdleCallback?.(idle);
   if(motion.matches||connection?.saveData){setPlay(false);return;}
   if(document.readyState!=="complete")return;
   // Keep the poster and initial render ahead of the large decorative video.
   timer=window.setTimeout(()=>{
    if(window.requestIdleCallback)idle=window.requestIdleCallback(()=>setPlay(true),{timeout:1500});
    else setPlay(true);
   },800);
  }
  schedule();
  window.addEventListener("load",schedule);
  motion.addEventListener("change",schedule);
  return ()=>{
   window.removeEventListener("load",schedule);
   motion.removeEventListener("change",schedule);
   if(timer!==undefined)window.clearTimeout(timer);
   if(idle!==undefined)window.cancelIdleCallback?.(idle);
  };
 },[]);
 return <video key={String(play)} className="bma-ref-hero-video" autoPlay={play} muted loop playsInline
  preload="none" poster={poster} aria-hidden="true" tabIndex={-1}>
  {play&&<source src={src} type="video/mp4"/>}
 </video>;
}
