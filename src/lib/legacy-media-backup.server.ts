import { supabaseAdmin } from "../integrations/supabase/client.server";

export const LEGACY_BACKUP_PATH="/api/maintenance/legacy-backup";
const SOURCE="question-images", BACKUP="caderno-legacy-backup";
const UUID=/^[a-f0-9-]{36}$/, PATH=/^[a-f0-9-]{36}\/[a-f0-9-]{36}\.(png|jpg|jpeg|webp|gif)$/, HASH=/^[a-f0-9]{64}$/;
const MIME=new Set(["image/png","image/jpeg","image/webp","image/gif"]);
type Claim={status:"claimed";job:string;item:string;lease:string;path:string;destination:string;mime:string;bytes:number;sha256:string|null};
type Outcome="ok"|"source_failed"|"copy_failed"|"invalid";
type IO={
 claim(hash:string):Promise<unknown>;
 digest(hash:string,item:Claim,sha:string):Promise<boolean>;
 source(path:string):Promise<Blob|null>;
 backup(path:string):Promise<Blob|null>;
 upload(path:string,blob:Blob,mime:string):Promise<void>;
 finish(hash:string,item:Claim,code:Outcome,sha:string):Promise<unknown>;
};
const obj=(x:unknown):Record<string,unknown>|null=>x!==null&&typeof x==="object"&&!Array.isArray(x)?x as Record<string,unknown>:null;
function valid(v:unknown):v is Claim{
 const x=obj(v);if(!x||x["status"]!=="claimed")return false;
 const {job,item,lease,path,destination,mime,bytes,sha256}=x;
 return typeof job==="string"&&UUID.test(job)&&typeof item==="string"&&UUID.test(item)&&typeof lease==="string"&&UUID.test(lease)&&
 typeof path==="string"&&PATH.test(path)&&destination===job+"/"+path&&typeof mime==="string"&&MIME.has(mime)&&
 typeof bytes==="number"&&Number.isInteger(bytes)&&bytes>=1&&bytes<=10*1024*1024&&(sha256===null||typeof sha256==="string"&&HASH.test(sha256));
}
async function hash(buffer:ArrayBuffer):Promise<string>{
 return [...new Uint8Array(await crypto.subtle.digest("SHA-256",buffer))].map(b=>b.toString(16).padStart(2,"0")).join("");
}
async function blobHash(blob:Blob|null,bytes:number):Promise<string|null>{
 return blob&&blob.size===bytes?hash(await blob.arrayBuffer()):null;
}
export async function copyBackup(hashToken:string,item:Claim,io:IO):Promise<{code:Outcome;sha:string}>{
 let sha="";let phase:Outcome="source_failed";
 try{
  const source=await io.source(item.path);const sourceHash=await blobHash(source,item.bytes);
  if(!source||!sourceHash||(item.sha256!==null&&item.sha256!==sourceHash))return {code:phase,sha};
  sha=sourceHash;
  if(!await io.digest(hashToken,item,sha))return {code:phase,sha};
  phase="copy_failed";
  let backup=await io.backup(item.destination);
  if(!backup){await io.upload(item.destination,source,item.mime);backup=await io.backup(item.destination);}
  if(await blobHash(backup,item.bytes)!==sha)return {code:phase,sha};
  // Read both stored copies, never trust the upload response alone.
  if(await blobHash(await io.source(item.path),item.bytes)!==sha)return {code:"source_failed",sha};
  return {code:"ok",sha};
 }catch{return {code:phase,sha};}
}
const io:IO={
 async claim(hashToken){const {data,error}=await supabaseAdmin.rpc("caderno_media_backup_claim",{p_token_hash:hashToken});if(error)throw Error("claim");return data;},
 async digest(hashToken,item,sha){const {data,error}=await supabaseAdmin.rpc("caderno_media_backup_digest",{p_token_hash:hashToken,p_item:item.item,p_lease:item.lease,p_sha256:sha});return !error&&data===true;},
 async source(path){const {data,error}=await supabaseAdmin.storage.from(SOURCE).download(path);return error?null:data;},
 async backup(path){const {data,error}=await supabaseAdmin.storage.from(BACKUP).download(path);return error?null:data;},
 async upload(path,blob,mime){await supabaseAdmin.storage.from(BACKUP).upload(path,blob,{contentType:mime,cacheControl:"0",upsert:false});},
 async finish(hashToken,item,code,sha){const {data,error}=await supabaseAdmin.rpc("caderno_media_backup_finish",{p_token_hash:hashToken,p_item:item.item,p_lease:item.lease,p_code:code,p_sha256:sha});if(error)throw Error("finish");return data;}
};
const headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"};
const reply=(status:number,data:Record<string,unknown>)=>Response.json(data,{status,headers});
export async function responderLegacyBackup(request:Request,ops:IO=io):Promise<Response>{
 const url=new URL(request.url);
 if(request.method!=="POST"||url.pathname!==LEGACY_BACKUP_PATH||url.search||(request.headers.get("content-length")!==null&&request.headers.get("content-length")!=="0"))return reply(404,{status:"unavailable"});
 const token=request.headers.get("X-Caderno-Backup-Token");
 if(!token||!HASH.test(token))return reply(404,{status:"unavailable"});
 try{
  const tokenHash=await hash(new TextEncoder().encode(token).buffer as ArrayBuffer);
  const c=await ops.claim(tokenHash),claim=obj(c);
  if(!claim)return reply(404,{status:"unavailable"});
  if(["done","paused","busy"].includes(String(claim["status"])))return reply(200,{status:claim["status"]});
  if(!valid(c))return reply(503,{status:"unavailable"});
  const outcome=await copyBackup(tokenHash,c,ops);
  const result=obj(await ops.finish(tokenHash,c,outcome.code,outcome.sha));
  if(!result||!["progress","paused","done"].includes(String(result["status"]))||typeof result["completed"]!=="number"||typeof result["remaining"]!=="number")return reply(503,{status:"unavailable"});
  return reply(200,{status:result["status"],completed:result["completed"],remaining:result["remaining"]});
 }catch{return reply(503,{status:"unavailable"});}
}
