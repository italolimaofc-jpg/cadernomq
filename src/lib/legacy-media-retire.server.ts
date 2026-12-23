import { supabaseAdmin } from "../integrations/supabase/client.server";

export const LEGACY_RETIRE_PATH="/api/maintenance/legacy-retire";
const SOURCE="question-images", BACKUP="caderno-legacy-backup";
const UUID=/^[a-f0-9-]{36}$/, PATH=/^[a-f0-9-]{36}\/[a-f0-9-]{36}\.(png|jpg|jpeg|webp|gif)$/, BACKUP_PATH=/^[a-f0-9-]{36}\/[a-f0-9-]{36}\/[a-f0-9-]{36}\.(png|jpg|jpeg|webp|gif)$/, HASH=/^[a-f0-9]{64}$/;
type Claim={status:"claimed";item:string;lease:string;path:string;target_bucket:typeof SOURCE|typeof BACKUP;target:string;mime:string;bytes:number;sha256:string;pilot:boolean;previously_checked:boolean};
type Outcome="ok"|"preflight_failed"|"delete_failed"|"verify_failed"|"invalid";
type IO={
 claim(hash:string):Promise<unknown>;
 checked(hash:string,item:Claim,sha:string):Promise<boolean>;
 download(bucket:string,path:string):Promise<Blob|null>;
 signed(path:string):Promise<string|null>;
 readSigned(url:string,expected:number,fresh?:boolean):Promise<{ok:boolean;absent:boolean;sha:string|null}>;
 remove(path:string):Promise<boolean>;
 finish(hash:string,item:Claim,code:Outcome,linkDenied:boolean):Promise<unknown>;
};
const obj=(x:unknown):Record<string,unknown>|null=>x!==null&&typeof x==="object"&&!Array.isArray(x)?x as Record<string,unknown>:null;
function valid(v:unknown):v is Claim{
 const x=obj(v);if(!x||x["status"]!=="claimed")return false;
 const {item,lease,path,target_bucket,target,mime,bytes,sha256,pilot,previously_checked}=x;
 return typeof item==="string"&&UUID.test(item)&&typeof lease==="string"&&UUID.test(lease)&&typeof path==="string"&&PATH.test(path)&&
 typeof target==="string"&&((target_bucket===SOURCE&&PATH.test(target)&&target!==path&&target.split("/")[0]===path.split("/")[0])||(target_bucket===BACKUP&&BACKUP_PATH.test(target)&&target.endsWith("/"+path)))&&
 ["image/png","image/jpeg","image/webp","image/gif"].includes(String(mime))&&typeof bytes==="number"&&Number.isInteger(bytes)&&bytes>=1&&bytes<=10*1024*1024&&
 typeof sha256==="string"&&HASH.test(sha256)&&typeof pilot==="boolean"&&typeof previously_checked==="boolean";
}
async function hash(buffer:ArrayBuffer):Promise<string>{return [...new Uint8Array(await crypto.subtle.digest("SHA-256",buffer))].map(b=>b.toString(16).padStart(2,"0")).join("");}
async function blobHash(blob:Blob|null,bytes:number):Promise<string|null>{return blob&&blob.size===bytes?hash(await blob.arrayBuffer()):null;}
export async function retireOne(tokenHash:string,item:Claim,io:IO):Promise<{code:Outcome;linkDenied:boolean}>{
 let phase:Outcome="preflight_failed";
 try{
  // The destination must independently match the recorded source checksum.
  if(await blobHash(await io.download(item.target_bucket,item.target),item.bytes)!==item.sha256)return {code:phase,linkDenied:false};
  const source=await io.download(SOURCE,item.path);
  // An interrupted non-pilot deletion may be acknowledged only after a
  // previous checked receipt and a verified target. SQL still checks absence.
  if(!source&&item.previously_checked&&!item.pilot)return {code:"ok",linkDenied:false};
  if(await blobHash(source,item.bytes)!==item.sha256)return {code:phase,linkDenied:false};
  let link:string|null=null;
  if(item.pilot){
   link=await io.signed(item.path);if(!link)return {code:phase,linkDenied:false};
   const pre=await io.readSigned(link,item.bytes);if(!pre.ok||pre.sha!==item.sha256)return {code:phase,linkDenied:false};
  }
  if(!await io.checked(tokenHash,item,item.sha256))return {code:phase,linkDenied:false};
  phase="delete_failed";
  if(!await io.remove(item.path))return {code:phase,linkDenied:false};
  phase="verify_failed";
  // A post-delete SDK download can be cached. SQL finish independently
  // requires the original Storage metadata row to be absent.
  if(await blobHash(await io.download(item.target_bucket,item.target),item.bytes)!==item.sha256)return {code:phase,linkDenied:false};
  if(link){const after=await io.readSigned(link,item.bytes,true);if(after.ok||!after.absent)return {code:phase,linkDenied:false};}
  return {code:"ok",linkDenied:link!==null};
 }catch{return {code:phase,linkDenied:false};}
}
const io:IO={
 async claim(h){const {data,error}=await supabaseAdmin.rpc("caderno_media_retire_claim",{p_token_hash:h});if(error)throw Error("claim");return data;},
 async checked(h,i,sha){const {data,error}=await supabaseAdmin.rpc("caderno_media_retire_checked",{p_token_hash:h,p_item:i.item,p_lease:i.lease,p_sha256:sha});return !error&&data===true;},
 async download(bucket,path){const {data,error}=await supabaseAdmin.storage.from(bucket).download(path);return error?null:data;},
 async signed(path){const {data,error}=await supabaseAdmin.storage.from(SOURCE).createSignedUrl(path,120);return error?null:data.signedUrl;},
 async readSigned(url,expected,fresh=false){
  const parsed=new URL(url),backend=new URL(process.env["SUPABASE_URL"]??"https://invalid.example");
  if(parsed.origin!==backend.origin||!parsed.pathname.includes("/storage/v1/object/sign/question-images/"))return {ok:false,absent:false,sha:null};
  if(fresh)parsed.searchParams.set("cacheNonce",crypto.randomUUID());
  const r=await fetch(parsed,{cache:"no-store",redirect:"error",signal:AbortSignal.timeout(15000)});
  if(!r.ok)return {ok:false,absent:[400,403,404].includes(r.status),sha:null};
  const b=await r.blob();return {ok:true,absent:false,sha:await blobHash(b,expected)};
 },
 async remove(path){const {error}=await supabaseAdmin.storage.from(SOURCE).remove([path]);return !error;},
 async finish(h,i,code,denied){const {data,error}=await supabaseAdmin.rpc("caderno_media_retire_finish",{p_token_hash:h,p_item:i.item,p_lease:i.lease,p_code:code,p_link_denied:denied});if(error)throw Error("finish");return data;}
};
const headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"};
const reply=(status:number,data:Record<string,unknown>)=>Response.json(data,{status,headers});
export async function responderLegacyRetire(request:Request,ops:IO=io):Promise<Response>{
 const url=new URL(request.url);
 if(request.method!=="POST"||url.pathname!==LEGACY_RETIRE_PATH||url.search||(request.headers.get("content-length")!==null&&request.headers.get("content-length")!=="0"))return reply(404,{status:"unavailable"});
 const token=request.headers.get("X-Caderno-Retire-Token");if(!token||!HASH.test(token))return reply(404,{status:"unavailable"});
 try{
  const tokenHash=await hash(new TextEncoder().encode(token).buffer as ArrayBuffer);
  const c=await ops.claim(tokenHash),claim=obj(c);if(!claim)return reply(404,{status:"unavailable"});
  if(["done","paused","busy","review","pilot_done"].includes(String(claim["status"])))return reply(200,{status:claim["status"]});
  if(!valid(c))return reply(503,{status:"unavailable"});
  const outcome=await retireOne(tokenHash,c,ops);
  const result=obj(await ops.finish(tokenHash,c,outcome.code,outcome.linkDenied));
  if(!result||!["progress","paused","pilot_done","done"].includes(String(result["status"]))||typeof result["completed"]!=="number"||typeof result["remaining"]!=="number")return reply(503,{status:"unavailable"});
  return reply(200,{status:result["status"],completed:result["completed"],remaining:result["remaining"]});
 }catch{return reply(503,{status:"unavailable"});}
}
