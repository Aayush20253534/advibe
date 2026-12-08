// No requests, credentials or user traffic: only public TLS handshakes for BlinkMyAd.
import {connect,createSecureContext} from "node:tls";

const hybrid="X25519MLKEM768";
const hosts=["www.blinkmyad.com","blinkmyad.com","api.blinkmyad.com","advibe-a6kl.onrender.com"];

function summarizeChain(socket){
 const chain=[];
 const seen=new Set();
 for(let cert=socket.getPeerX509Certificate();cert&&!seen.has(cert.fingerprint256);cert=cert.issuerCertificate){
  seen.add(cert.fingerprint256);
  const key=cert.publicKey;
  chain.push({subject:cert.subject.replaceAll("\n",", "),issuer:cert.issuer.replaceAll("\n",", "),
   key:key.asymmetricKeyType,curve:key.asymmetricKeyDetails?.namedCurve,rsaBits:key.asymmetricKeyDetails?.modulusLength,
   validTo:cert.validTo});
 }
 return chain;
}

function handshake(host,exactGroup){
 return new Promise((resolve)=>{
  const socket=connect({host,port:443,servername:host,rejectUnauthorized:true,minVersion:exactGroup?"TLSv1.3":"TLSv1.2",
   ...(exactGroup?{maxVersion:"TLSv1.3",ecdhCurve:exactGroup}:{})});
  socket.setTimeout(8000,()=>socket.destroy(Object.assign(new Error("Handshake timed out"),{code:"ETIMEDOUT"})));
  socket.once("error",error=>resolve({ok:false,error:error.code??"TLS_ERROR"}));
  socket.once("secureConnect",()=>{
   try{resolve({ok:true,protocol:socket.getProtocol(),chain:summarizeChain(socket)});}
   catch{resolve({ok:false,error:"CERTIFICATE_INSPECTION_FAILED"});}
   finally{socket.destroy();}
  });
 });
}

try{createSecureContext({minVersion:"TLSv1.3",ecdhCurve:hybrid});}
catch{console.error("Run with a Node runtime supporting X25519MLKEM768, such as up-to-date Node 24.");process.exit(2);}
const results=await Promise.all(hosts.map(async host=>{
 const strict=await handshake(host,hybrid);
 if(strict.ok)return {host,hybrid:"negotiated",...strict};
 const fallback=await handshake(host);
 return {host,hybrid:"not verified",hybridError:strict.error,...fallback};
}));
console.log(JSON.stringify(results,null,2));
if(results.some(x=>!x.ok))process.exitCode=1;
