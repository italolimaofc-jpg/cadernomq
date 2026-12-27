// @vitest-environment node
import { expect, it, vi } from "vitest";
import JSZip from "jszip";
import { createArchiveService } from "@/lib/ai-collaboration-archive.server";
import type { QuestaoIA } from "@/lib/ai-collaboration";
const token="a".repeat(64);
const question=(i:number):QuestaoIA=>({id:"11111111-1111-4111-8111-"+i.toString().padStart(12,"0"),area:"Pediatria",assunto:"Asma",enunciado:"Questão de teste "+i+" "+("Texto clínico ".repeat(60)),alternativas:[],resposta:null,explicacao:null,attention_required:false,instituicao:null,ano:null,tipo:"discursiva",modalidade:null,especialidade_prova:null,imagens_count:i%100===1?1:0});
const req=(path:string,method="GET",key?:string)=>new Request("https://caderno.example/api/ia-export/"+path,{method,...(key?{headers:{"X-Caderno-Collab-Token":key}}:{})});
it("gera 22.008 questões em um ZIP íntegro e paginado sem carregar imagens na exportação",async()=>{
 const total=22008, expires=new Date(Date.now()+3600000).toISOString();let remaining=total;
 const info=vi.fn(async(t:string)=>{if(t!==token)throw new Error("denied");return {remaining,expires_at:expires};});
 const page=vi.fn(async(t:string,after:string|null)=>{if(t!==token)throw new Error("denied");const start=after?Number(after.slice(-12)):0;const questions=Array.from({length:Math.min(500,total-start)},(_,i)=>question(start+i+1));return {questions,next_cursor:start+questions.length<total?questions.at(-1)!.id:null};});
 const image=vi.fn(async(t:string,id:string,index:number)=>{if(t!==token||id!==question(1).id||index!==1)throw new Error("denied");return {imagem:"data:image/png;base64,iVBORw0KGgo=",indice:1};});
 const svc=createArchiveService({info,page,image,origin:()=>"https://caderno.example"});
 try {
  expect((await svc.handle(req("start","POST","b".repeat(64)))).status).toBe(403);
  const started=await svc.handle(new Request("https://caderno.example/api/ia-export/start",{method:"POST",body:"",headers:{"X-Caderno-Collab-Token":token,"Content-Length":"0"}}));expect(started.status).toBe(202);
  let status=await started.json();
  while(status.phase==="running"){await new Promise(r=>setTimeout(r,50));status=await (await svc.handle(req("status","POST",token))).json();}
  expect(status).toMatchObject({phase:"ready",processed:total,total});
  expect(page).toHaveBeenCalledTimes(45);
  expect(image).not.toHaveBeenCalled();
  const file=await svc.handle(new Request("https://caderno.example"+status.download_path));expect(file.status).toBe(200);
  const zip=await JSZip.loadAsync(await file.arrayBuffer(),{checkCRC32:true});
  const manifest=JSON.parse(await zip.file("manifesto.json")!.async("string"));
  expect(manifest.quantidade).toBe(total);expect(manifest.arquivos).toHaveLength(45);
  const ids=new Set<string>();let link="";
  for(const part of manifest.arquivos){const items:QuestaoIA[]=JSON.parse(await zip.file(part.arquivo)!.async("string"));expect(items.length).toBe(part.quantidade);expect(items.length).toBeLessThanOrEqual(500);for(const q of items){ids.add(q.id);if(q.id===question(1).id)link=q.imagens![0]!;}}
  expect(ids.size).toBe(total);expect(link).toMatch(/^https:\/\/caderno.example\/api\/ia-export\/image\/[a-f0-9]{64}\//);expect(link).not.toContain(token);
  const pic=await svc.handle(new Request(link));expect(pic.status).toBe(200);expect(pic.headers.get("Content-Type")).toBe("image/png");
  expect((await svc.handle(new Request(link.replace(question(1).id,question(2).id)))).status).toBe(403);
  remaining--;
  expect((await svc.handle(new Request("https://caderno.example"+status.download_path))).status).toBe(409);
 } finally {await svc.dispose();}
},30000);
it("não disponibiliza arquivo se a reserva mudar durante a geração",async()=>{
 const expiry=new Date(Date.now()+3600000).toISOString();let n=2;
 const svc=createArchiveService({info:async()=>({remaining:n,expires_at:expiry}),page:async()=>{n=1;return {questions:[question(1)],next_cursor:null};},image:vi.fn(),origin:()=>"https://caderno.example"});
 try {await svc.handle(req("start","POST",token));let status;
  do {await new Promise(r=>setTimeout(r,20));status=await (await svc.handle(req("status","POST",token))).json();}while(status.phase==="running");
  expect(status.phase).toBe("failed");expect(status.download_path).toBeUndefined();
 }finally{await svc.dispose();}
});
