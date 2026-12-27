import { randomBytes, createHash } from "node:crypto";
import { open, mkdtemp, rm, stat } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { deflateRaw, crc32 } from "node:zlib";
import { promisify } from "node:util";
import type { QuestaoIA } from "./ai-collaboration";

export const ARCHIVE_PREFIX = "/api/ia-export/";
const PAGE = 500;
const MAX_BYTES = 512 * 1024 * 1024;
const MAX_JOBS = 8;
const HEX = /^[a-f0-9]{64}$/;
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'" };
const reply = (status: number, data: object) => Response.json(data, { status, headers });
const digest = (s: string) => createHash("sha256").update(s).digest("hex");
const secret = () => randomBytes(32).toString("hex");
const compress = promisify(deflateRaw);
type Info = { remaining: number; expires_at: string };
type Page = { questions: QuestaoIA[]; next_cursor: string | null };
type Image = { imagem: string; indice: number };
type IO = { info(token:string, signal?:AbortSignal):Promise<Info>; page(token:string, after:string|null, signal?:AbortSignal):Promise<Page>; image(token:string, id:string, index:number):Promise<Image>; origin():string };
type Part = { arquivo:string; quantidade:number; sha256:string };

// ZIP32, one small JSON chunk at a time. Compression runs in the libuv thread pool;
// local files are never assembled into a full-size JS buffer.
export class ChunkZip {
  private offset=0;
  private central:Buffer[]=[];
  private constructor(private file:Awaited<ReturnType<typeof open>>) {}
  static async create(path:string) { return new ChunkZip(await open(path,"wx",0o600)); }
  private async write(buf:Buffer) { if(this.offset+buf.length>MAX_BYTES)throw new Error("archive_limit"); await this.file.writeFile(buf); this.offset+=buf.length; }
  async add(name:string, contents:Buffer) {
    if(!/^[a-z0-9_.-]+$/.test(name)||this.central.length>=65535||contents.length>MAX_BYTES)throw new Error("archive_limit");
    const n=Buffer.from(name), data=await compress(contents,{level:1}), crc=crc32(contents), offset=this.offset;
    const local=Buffer.alloc(30);local.writeUInt32LE(0x04034b50,0);local.writeUInt16LE(20,4);local.writeUInt16LE(8,8);local.writeUInt16LE(33,12);local.writeUInt32LE(crc,14);local.writeUInt32LE(data.length,18);local.writeUInt32LE(contents.length,22);local.writeUInt16LE(n.length,26);
    const cd=Buffer.alloc(46);cd.writeUInt32LE(0x02014b50,0);cd.writeUInt16LE(20,4);cd.writeUInt16LE(20,6);cd.writeUInt16LE(8,10);cd.writeUInt16LE(33,14);cd.writeUInt32LE(crc,16);cd.writeUInt32LE(data.length,20);cd.writeUInt32LE(contents.length,24);cd.writeUInt16LE(n.length,28);cd.writeUInt32LE(offset,42);
    await this.write(local);await this.write(n);await this.write(data);this.central.push(Buffer.concat([cd,n]));
  }
  async finish() {
    const start=this.offset;
    for(const part of this.central) await this.write(part);
    const footer=Buffer.alloc(22);footer.writeUInt32LE(0x06054b50,0);footer.writeUInt16LE(this.central.length,8);footer.writeUInt16LE(this.central.length,10);footer.writeUInt32LE(this.offset-start,12);footer.writeUInt32LE(start,16);
    await this.write(footer);await this.file.close();return this.offset;
  }
  async close() { await this.file.close().catch(()=>{}); }
}

async function rpc<T>(name:string, token:string, args:object={}, signal?:AbortSignal):Promise<T> {
  const url=process.env["SUPABASE_URL"]?.replace(/\/+$/,"");
  const key=process.env["SUPABASE_ANON_KEY"]||import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"];
  if(!url||!key)throw new Error("unavailable");
  const h=new Headers({apikey:key,"Content-Type":"application/json"});
  if(!key.startsWith("sb_publishable_"))h.set("Authorization","Bearer "+key);
  const timeout=AbortSignal.timeout(25_000);
  const res=await fetch(url+"/rest/v1/rpc/"+name,{method:"POST",headers:h,body:JSON.stringify({p_token:token,...args}),cache:"no-store",signal:signal?AbortSignal.any([signal,timeout]):timeout});
  if(!res.ok)throw new Error(res.status===401||res.status===403?"denied":"unavailable");
  return await res.json() as T;
}
const live:IO={
  info:(token,signal)=>rpc("ai_collab_archive_info",token,{},signal),
  page:(token,after,signal)=>rpc("ai_collab_archive_page",token,{p_after:after,p_limit:PAGE},signal),
  image:(token,id,index)=>rpc("ai_collab_image",token,{p_id:id,p_index:index}),
  origin:()=>{const u=new URL(import.meta.env["VITE_SUPABASE_URL"]||"");if(u.protocol!=="https:"||u.username||u.password)throw new Error("unavailable");return u.origin;},
};
type Job = { token:string; key:string; download:string; images:string; expected:number; expires:number; processed:number; phase:"running"|"ready"|"failed"|"cancelled"; controller:AbortController; dir?:string; bytes?:number; readers:number; created:number };
type Status = { phase:Job["phase"]; processed:number; total:number; download_path?:string; message?:string };

export function createArchiveService(io:IO=live) {
  const jobs=new Map<string,Job>();
  let active:Job|null=null;
  let imageActive=0;
  const remove=async(job:Job)=>{if(job.readers>0)return false;jobs.delete(job.key);if(job.dir)await rm(job.dir,{recursive:true,force:true}).catch(()=>{});return true;};
  async function prune() {
    for(const job of jobs.values()) {
      if(job.expires<=Date.now()||((job.phase==="failed"||job.phase==="cancelled")&&Date.now()-job.created>60_000)){
        if(job.phase==="running"){job.controller.abort();continue;}
        await remove(job);
      }
    }
  }
  function status(job:Job):Status {
    return {phase:job.phase,processed:job.processed,total:job.expected,...(job.phase==="ready"?{download_path:ARCHIVE_PREFIX+"file/"+job.download}:{}),...(job.phase==="failed"?{message:"A reserva mudou ou a geração falhou. Tente novamente."}:{} )};
  }
  async function run(job:Job) {
    let zip:ChunkZip|undefined;
    try {
      const signal=job.controller.signal;
      job.dir=await mkdtemp(join(tmpdir(),"caderno-ia-export-"));
      zip=await ChunkZip.create(join(job.dir,"questoes.zip"));
      const parts:Part[]=[];let after:string|null=null;
      const origin=io.origin();
      for(;;){
        signal.throwIfAborted();
        const page=await io.page(job.token,after,signal);
        if(!Array.isArray(page.questions)||page.questions.length>PAGE||(page.next_cursor!==null&&(!UUID.test(page.next_cursor)||page.next_cursor!==page.questions.at(-1)?.id)))throw new Error("pagination");
        let last=after;const list:QuestaoIA[]=[];
        for(const q of page.questions){
          if(!UUID.test(q.id)||(last!==null&&q.id<=last))throw new Error("pagination");
          last=q.id;
          const n=q.imagens_count??0;
          if(!Number.isSafeInteger(n)||n<0||n>1000)throw new Error("image_count");
          const imagens=Array.from({length:n},(_,i)=>origin+ARCHIVE_PREFIX+"image/"+job.images+"/"+q.id+"/"+(i+1));
          list.push({...q,imagens});
        }
        if(list.length){
          const name="questoes-"+String(parts.length+1).padStart(5,"0")+".json";
          const data=Buffer.from(JSON.stringify(list));
          await zip.add(name,data);
          parts.push({arquivo:name,quantidade:list.length,sha256:createHash("sha256").update(data).digest("hex")});
          job.processed+=list.length;
          if(job.processed>job.expected)throw new Error("changed");
        }
        if(page.next_cursor===null)break;
        after=page.next_cursor;
        // Yield between pages so ordinary web requests have priority.
        await new Promise<void>(resolve=>setTimeout(resolve,20));
      }
      signal.throwIfAborted();
      const final=await io.info(job.token,signal);
      if(final.remaining!==job.expected||job.processed!==job.expected||Date.parse(final.expires_at)!==job.expires)throw new Error("changed");
      await zip.add("manifesto.json",Buffer.from(JSON.stringify({versao:1,quantidade:job.processed,expira_em:final.expires_at,arquivos:parts,instrucoes:"Leia os JSONs em sequência. Preserve IDs. As imagens são links temporários autorizados pelo acesso; abra quando necessário. Envie os comentários no portal."},null,2)));
      job.bytes=await zip.finish();zip=undefined;
      signal.throwIfAborted();job.phase="ready";
    } catch {
      job.phase=job.controller.signal.aborted?"cancelled":"failed";
      if(zip)await zip.close();
      if(job.dir)await rm(job.dir,{recursive:true,force:true}).catch(()=>{});
      delete job.dir;
    } finally { if(active===job)active=null; }
  }
  // Expired exports use no permanent storage. The timer is unref'ed in Node.
  const timer=setInterval(()=>{void prune();},60_000);
  timer.unref?.();
  async function handle(request:Request):Promise<Response> {
    const url=new URL(request.url);
    if(url.search||!url.pathname.startsWith(ARCHIVE_PREFIX))return reply(404,{message:"Indisponível."});
    const path=url.pathname.slice(ARCHIVE_PREFIX.length).split("/");
    await prune();
    try {
      if(request.method==="POST"&&path.length===1&&["start","status","cancel"].includes(path[0]!)){
        const token=request.headers.get("X-Caderno-Collab-Token");
        const length=request.headers.get("content-length");
        if(!token||!HEX.test(token)||(length!==null&&length!=="0")||request.headers.has("transfer-encoding"))return reply(404,{message:"Acesso inválido."});
        const key=digest(token);let job=jobs.get(key);
        if(path[0]==="cancel"){
          if(job?.phase==="running")job.controller.abort();
          else if(job)await remove(job);
          return reply(200,{phase:"cancelled"});
        }
        if(path[0]==="status"){
          if(!job)return reply(404,{message:"Geração não encontrada. Inicie novamente."});
          return reply(200,status(job));
        }
        const info=await io.info(token);
        const expires=Date.parse(info.expires_at);
        if(!Number.isSafeInteger(info.remaining)||info.remaining<1||!Number.isFinite(expires)||expires<=Date.now())return reply(409,{message:"Nenhuma questão pendente ou acesso expirado."});
        if(job?.phase==="running"||(job?.phase==="ready"&&job.expected===info.remaining&&job.expires===expires))return reply(200,status(job));
        if(active)return reply(429,{message:"Outra exportação está em andamento. Tente novamente em instantes."});
        if(job){if(!await remove(job))return reply(429,{message:"Download em andamento. Tente novamente em instantes."});job=undefined;}
        if(active)return reply(429,{message:"Outra exportação está em andamento. Tente novamente em instantes."});
        if(jobs.size>=MAX_JOBS)return reply(429,{message:"As exportações temporárias estão ocupadas. Tente novamente mais tarde."});
        job={token,key,download:secret(),images:secret(),expected:info.remaining,expires,processed:0,phase:"running",controller:new AbortController(),readers:0,created:Date.now()};
        jobs.set(key,job);active=job;void run(job);
        return reply(202,status(job));
      }
      if(request.method==="GET"&&path[0]==="file"&&path.length===2&&HEX.test(path[1]!)){
        const job=[...jobs.values()].find(j=>j.download===path[1]);
        if(!job||job.phase!=="ready"||!job.dir)return reply(404,{message:"Arquivo indisponível."});
        const info=await io.info(job.token);
        if(info.remaining!==job.expected||Date.parse(info.expires_at)!==job.expires||job.expires<=Date.now())return reply(409,{message:"A reserva mudou. Gere o arquivo novamente."});
        if(job.readers>=1)return reply(429,{message:"Download já em andamento."});
        const filename=join(job.dir,"questoes.zip");const size=(await stat(filename)).size;
        job.readers+=1;
        const stream=createReadStream(filename);stream.once("close",()=>{job.readers-=1;});
        return new Response(Readable.toWeb(stream) as ReadableStream<Uint8Array>,{headers:{...headers,"Content-Type":"application/zip","Content-Length":String(size),"Content-Disposition":'attachment; filename="questoes-caderno-ia.zip"'}});
      }
      if(request.method==="GET"&&path[0]==="image"&&path.length===4&&HEX.test(path[1]!)&&UUID.test(path[2]!)&&/^[1-9][0-9]{0,2}$|^1000$/.test(path[3]!)){
        const job=[...jobs.values()].find(j=>j.images===path[1]);
        if(!job||job.phase!=="ready"||job.expires<=Date.now())return reply(404,{message:"Imagem indisponível."});
        if(imageActive>=2)return reply(429,{message:"Tente novamente em instantes."});
        imageActive++;
        try {
          const index=Number(path[3]),image=await io.image(job.token,path[2]!,index);
          if(image.indice!==index||typeof image.imagem!=="string")return reply(404,{message:"Imagem indisponível."});
          // Redirect only to HTTPS URLs already stored in the authorized question.
          if(image.imagem.startsWith("https://")){
            const target=new URL(image.imagem);
            if(target.username||target.password)return reply(404,{message:"Imagem indisponível."});
            return new Response(null,{status:302,headers:{...headers,Location:target.href}});
          }
          const match=/^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,([a-zA-Z0-9+/=\r\n]+)$/.exec(image.imagem);
          if(!match||match[2]!.length>28*1024*1024)return reply(404,{message:"Imagem indisponível."});
          const body=Buffer.from(match[2]!,"base64");
          return new Response(new Uint8Array(body),{headers:{...headers,"Content-Type":match[1]!,"Content-Length":String(body.length)}});
        } finally {imageActive--;}
      }
      return reply(404,{message:"Indisponível."});
    }catch(err){return reply(err instanceof Error&&err.message==="denied"?403:503,{message:"Acesso expirado ou serviço indisponível. Tente novamente."});}
  }
  return {handle, dispose:async()=>{clearInterval(timer);if(active)active.controller.abort();for(const job of jobs.values())if(job.phase!=="running")await remove(job);}};
}
let service:ReturnType<typeof createArchiveService>|undefined;
export async function responderArchive(request:Request){if(process.env["CADERNO_LOCAL"]!=="1")return reply(404,{message:"Indisponível."});return (service??=createArchiveService()).handle(request);}
