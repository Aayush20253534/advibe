import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { HttpError } from "../../lib/http-error.js";
import { sniffMime } from "./schemas.js";
export interface ProcessedCreative { bytes:Buffer; mimeType:"image/png"|"video/mp4";
  width:number;height:number;durationMs:number|null;displayAspectVerified?:boolean }
export interface CreativeMediaProcessor {
  convert(bytes:Buffer,mimeType:string):Promise<ProcessedCreative>;
}
export const localMediaProcessor:CreativeMediaProcessor={
  async convert(bytes,mimeType){
    if(sniffMime(bytes)!==mimeType)
      throw new HttpError(422,"MEDIA_MAGIC_MISMATCH","Source bytes do not match expected format");
    const dir=mkdtempSync(join(tmpdir(),"advibe-media-"));
    try{
      const input=join(dir,"input.bin");
      const video=mimeType==="video/mp4";
      const output=join(dir,video?"output.mp4":"output.png");
      writeFileSync(input,bytes,{mode:0o600});
      const database=process.env.CREATIVE_CLAM_DATABASE;
      execFileSync("clamscan",["--no-summary",...(database?["--database",database]:[]),input],{timeout:60000});
      const info=JSON.parse(execFileSync("ffprobe",[
        "-v","error","-protocol_whitelist","file","-show_entries","stream=width,height,codec_type:format=duration",
        "-of","json",input],{encoding:"utf8",timeout:20000})) as {
          streams?:Array<{width?:number;height?:number;codec_type?:string}>;
          format?:{duration?:string} };
      const stream=info.streams?.find(x=>x.codec_type==="video");
      if(!stream?.width||!stream.height||stream.width>8192||stream.height>8192)
        throw new HttpError(422,"MEDIA_DIMENSIONS","Unsupported media dimensions");
      const duration=Number(info.format?.duration??0);
      if(video&&(!Number.isFinite(duration)||duration<=0||duration>60))
        throw new HttpError(422,"MEDIA_DURATION","Video must be under 60 seconds");
      execFileSync("ffmpeg",video?[
        "-v","error","-nostdin","-protocol_whitelist","file","-i",input,"-map","0:v:0","-an",
        "-c:v","libx264","-pix_fmt","yuv420p","-t","60","-y",output]:[
        "-v","error","-nostdin","-protocol_whitelist","file","-i",input,"-map","0:v:0",
        "-frames:v","1","-y",output],{timeout:120000});
      const processed=readFileSync(output);
      if(processed.length<16||processed.length>104857600||
        sniffMime(processed)!==(video?"video/mp4":"image/png"))
        throw new HttpError(422,"MEDIA_OUTPUT_INVALID","Invalid processed output");
      // Do not round down across a paid slot boundary. Recheck the sanitized
      // file too: transcoding can alter timestamps or extend the final frame.
      const outputInfo=video?JSON.parse(execFileSync("ffprobe",[
        "-v","error","-protocol_whitelist","file","-select_streams","v:0","-show_entries",
        "stream=width,height,sample_aspect_ratio:stream_side_data=rotation:format=duration","-of","json",output,
      ],{encoding:"utf8",timeout:20000})) as {
        streams?:Array<{width?:number;height?:number;sample_aspect_ratio?:string;side_data_list?:Array<{rotation?:number}>}>;
        format?:{duration?:string}
      }:null;
      const outputDuration=Number(outputInfo?.format?.duration??0);
      if(video&&(!Number.isFinite(outputDuration)||outputDuration<=0||outputDuration>60))
        throw new HttpError(422,"MEDIA_DURATION","Processed video duration must be verified and at most 60 seconds");
      // Capture the rendered output geometry, not source-coded dimensions (rotation may be baked in).
      let width=stream.width,height=stream.height;
      if(video){
        const rendition=outputInfo?.streams?.[0];
        if(!rendition?.width||!rendition.height)throw new HttpError(422,"MEDIA_DIMENSIONS","Processed video dimensions unavailable");
        const ratio=rendition.sample_aspect_ratio;
        const [num,den]=!ratio||ratio==="N/A"?[1,1]:ratio.split(":").map(Number);
        const rotation=rendition.side_data_list?.find(item=>item.rotation!==undefined)?.rotation??0;
        if(!num||!den||!Number.isSafeInteger(num)||!Number.isSafeInteger(den)||num<1||den<1||rotation%90!==0)
          throw new HttpError(422,"MEDIA_DIMENSIONS","Processed video display geometry is unsupported");
        width=rendition.width*num;height=rendition.height*den;
        if(!Number.isSafeInteger(width)||!Number.isSafeInteger(height))throw new HttpError(422,"MEDIA_DIMENSIONS","Processed video dimensions are unsupported");
        if(rotation%180!==0)[width,height]=[height,width];
        if(num!==den){
          let a=width,b=height;
          while(b){[a,b]=[b,a%b];}
          width/=a;height/=a;
        }else{
          width/=num;height/=den;
        }
      }
      return {bytes:processed,mimeType:video?"video/mp4":"image/png",
        width,height,displayAspectVerified:video,
        durationMs:video?Math.ceil(Math.max(duration,outputDuration)*1000):null};
    }finally{rmSync(dir,{recursive:true,force:true});}
  },
};
