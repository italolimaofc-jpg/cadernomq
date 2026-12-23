import { supabaseAdmin } from "../integrations/supabase/client.server";
import type { Json } from "../integrations/supabase/types";

export const LEGACY_JOB_PATH = "/api/maintenance/legacy-images";
const PATH = /^[a-f0-9-]{36}\/[a-f0-9-]{36}\.(png|jpg|jpeg|webp|gif)$/;
const UUID = /^[a-f0-9-]{36}$/;
const HASH = /^[a-f0-9]{64}$/;
const MIME = new Set(["image/png","image/jpeg","image/webp","image/gif"]);
const MAX_BYTES = 10*1024*1024;
type Claim = {
  status: "claimed"; item:string; lease:string; origin:string; path:string;
  destination:string; mime:string; refs:Json[]; sha256:string|null;
};
type Outcome = "ok"|"invalid"|"source_failed"|"copy_failed"|"commit_failed"|"delivery_failed";
type JobIO = {
 claim(hash:string):Promise<unknown>;
 digest(hash:string,item:Claim,sha:string):Promise<boolean>;
 reserve(item:Claim,sha:string):Promise<boolean>;
 download(path:string):Promise<Blob|null>;
 upload(path:string,blob:Blob,mime:string):Promise<void>;
 commit(item:Claim,sha:string):Promise<unknown>;
 finish(hash:string,item:Claim,code:Outcome):Promise<unknown>;
};
const obj=(x:unknown):Record<string,unknown>|null=>x!==null&&typeof x==="object"&&!Array.isArray(x)?x as Record<string,unknown>:null;
function validClaim(v:unknown):v is Claim {
 const x=obj(v);if(!x||x["status"]!=="claimed")return false;
 const {item,lease,origin,path,destination,mime,refs,sha256}=x;
 return typeof item==="string"&&UUID.test(item)&&typeof lease==="string"&&UUID.test(lease)&&
  typeof origin==="string"&&/^https:\/\/[a-z0-9.-]+$/.test(origin)&&
  typeof path==="string"&&PATH.test(path)&&typeof destination==="string"&&PATH.test(destination)&&
  path!==destination&&path.split("/")[0]===destination.split("/")[0]&&path.split(".").at(-1)===destination.split(".").at(-1)&&
  typeof mime==="string"&&MIME.has(mime)&&Array.isArray(refs)&&refs.length>=1&&refs.length<=500&&
  (sha256===null||(typeof sha256==="string"&&HASH.test(sha256)));
}
async function digest(buffer:ArrayBuffer):Promise<string> {
 return [...new Uint8Array(await crypto.subtle.digest("SHA-256",buffer))].map(x=>x.toString(16).padStart(2,"0")).join("");
}
async function integrity(blob:Blob|null,mime:string):Promise<string|null> {
 if(!blob||blob.size<12||blob.size>MAX_BYTES)return null;
 const bytes=await blob.arrayBuffer();const b=new Uint8Array(bytes);
 const ascii=(a:number,z:number)=>String.fromCharCode(...b.subarray(a,z));
 const valid=mime==="image/png"?[137,80,78,71,13,10,26,10].every((x,i)=>b[i]===x):
  mime==="image/jpeg"?b[0]===255&&b[1]===216&&b[2]===255:
  mime==="image/webp"?ascii(0,4)==="RIFF"&&ascii(8,12)==="WEBP":mime==="image/gif"&&["GIF87a","GIF89a"].includes(ascii(0,6));
 return valid?digest(bytes):null;
}
export async function runClaim(hash:string,item:Claim,io:JobIO):Promise<Outcome> {
 let phase:Outcome="source_failed";
 try {
  const source=await io.download(item.path), sha=await integrity(source,item.mime);
  if(!source||!sha||(item.sha256!==null&&item.sha256!==sha))return "source_failed";
  if(!await io.digest(hash,item,sha))return "source_failed";
  phase="copy_failed";
  if(!await io.reserve(item,sha))return phase;
  let dest=await io.download(item.destination);
  if(!dest){await io.upload(item.destination,source,item.mime);dest=await io.download(item.destination);}
  if((await integrity(dest,item.mime))!==sha)return phase;
  if((await integrity(await io.download(item.path),item.mime))!==sha)return "source_failed";
  phase="commit_failed";
  const result=obj(await io.commit(item,sha));
  if(!result||!["committed","already_committed"].includes(String(result["status"]))||result["rows"]!==item.refs.length)return phase;
  return "ok";
 } catch {return phase;}
}
const io:JobIO={
 async claim(hash){const {data,error}=await supabaseAdmin.rpc("caderno_media_job_claim",{p_token_hash:hash});if(error)throw new Error("claim");return data;},
 async digest(hash,item,sha){const {data,error}=await supabaseAdmin.rpc("caderno_media_job_digest",{p_token_hash:hash,p_item:item.item,p_lease:item.lease,p_sha256:sha});return !error&&data===true;},
 async reserve(item,sha){const {data,error}=await supabaseAdmin.rpc("caderno_media_legacy_reserve",{p_old:item.path,p_new:item.destination,p_sha256:sha});return !error&&data===true;},
 async download(path){const {data,error}=await supabaseAdmin.storage.from("question-images").download(path);return error?null:data;},
 async upload(path,blob,mime){await supabaseAdmin.storage.from("question-images").upload(path,blob,{contentType:mime,cacheControl:"0",upsert:false});},
 async commit(item,sha){const {data,error}=await supabaseAdmin.rpc("caderno_media_legacy_commit",{p_origin:item.origin,p_old:item.path,p_new:item.destination,p_sha256:sha,p_refs:item.refs});if(error)throw new Error("commit");return data;},
 async finish(hash,item,code){const {data,error}=await supabaseAdmin.rpc("caderno_media_job_finish",{p_token_hash:hash,p_item:item.item,p_lease:item.lease,p_code:code});if(error)throw new Error("finish");return data;}
};
const headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"};
const reply=(status:number,data:Record<string,unknown>)=>Response.json(data,{status,headers});
/** Not a public administrative API: an expiring, SQL-editor-created, hashed
 * one-job capability can request only the next pre-approved item. The request
 * never supplies a path, action, blob, destination, or references. */
export async function responderLegacyJob(request:Request,ops:JobIO=io):Promise<Response>{
 const url=new URL(request.url);
 if(request.method!=="POST"||url.pathname!==LEGACY_JOB_PATH||url.search||(request.headers.get("content-length")!==null && request.headers.get("content-length")!=="0"))return reply(404,{status:"unavailable"});
 const token=request.headers.get("X-Caderno-Migration-Token");
 if(!token||!HASH.test(token))return reply(404,{status:"unavailable"});
 try {
  const bytes=new TextEncoder().encode(token);
  const hash=await digest(bytes.buffer as ArrayBuffer);
  const c=await ops.claim(hash), claim=obj(c);
  if(!claim)return reply(404,{status:"unavailable"});
  if(["done","paused","busy"].includes(String(claim["status"])))return reply(200,{status:claim["status"]});
  if(!validClaim(c))return reply(503,{status:"unavailable"});
  const outcome=await runClaim(hash,c,ops);
  const result=obj(await ops.finish(hash,c,outcome));
  if(!result||!["progress","paused","done"].includes(String(result["status"]))||
   typeof result["completed"]!=="number"||typeof result["remaining"]!=="number")return reply(503,{status:"unavailable"});
  return reply(200,{status:result["status"],completed:result["completed"],remaining:result["remaining"]});
 } catch {return reply(503,{status:"unavailable"});}
}
