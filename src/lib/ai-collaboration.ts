import type { Json } from "@/integrations/supabase/types";
export type QuestaoIA = { id:string; area:string; assunto:string; enunciado:string; alternativas:Json; resposta:string|null; explicacao:string|null; attention_required:boolean; instituicao:string|null; ano:number|null; tipo:string; modalidade:string|null; especialidade_prova:string|null; imagens_count?:number; image_presentation?:Json; imagens?:string[] };
export type AcessoIA = {label:string;area:string;expires_at:string;questions:QuestaoIA[];remaining:number;next_cursor:string|null};
export type FiltroIA = 'all' | 'yes' | 'no';
export type FacetasIA = {areas:{area:string;available:number}[];subjects:{subject:string;available:number;areas:string[]}[];available:number};
export const PAGE_SIZE=50;
export type RespostaIA = {id:string;explicacao:string;resposta_proposta?:string;justificativa?:string};
export const tokenPattern=/^[0-9a-f]{64}$/;
export const MAX_BATCH_BYTES=1_100_000;
export const MAX_BATCH_ITEMS=50;
// PostgreSQL's jsonb text representation adds whitespace around keys/values.
// Leave headroom rather than raising the database or proxy limits.
const SAFE_BATCH_BYTES=MAX_BATCH_BYTES-10_000;
export const INSTRUCOES_IA = "Responda SOMENTE com um array JSON de objetos { id, explicacao, resposta_proposta?, justificativa? }. Preserve os IDs. Não altere enunciados, alternativas ou imagens. Comentário em Markdown: **Resumo do conteúdo** com pelo menos seis parágrafos completos separados por linhas em branco; **Resolução** com análise individual de cada alternativa em ordem original, ou de cada assertiva V/F, ou resposta-modelo completa nas discursivas; **Pontos-chave para prova**; **Atenção** se necessário; **Fontes consultadas** com referências oficiais e links verificáveis. Use diretrizes clínicas e sociedades médicas. Revise integralmente o comentário anterior, se existir, ou escreva um novo. Leia as imagens fornecidas quando necessárias; se uma imagem não puder ser interpretada, sinalize a limitação no comentário e não invente achados. Se o gabarito estiver ausente ou errado, proponha resposta_proposta com a letra exata de uma alternativa disponível (inclusive C/E ou V/F singulares), ou uma sequência V/F com a mesma quantidade de assertivas, conforme o tipo; justifique cientificamente e use proposta diferente do gabarito original. Questões discursivas recebem a resposta-modelo em Resolução e não devem ter resposta_proposta. A proposta aguarda a decisão administrativa e não altera o gabarito automaticamente. Não inclua HTML nem imagens na resposta de comentário. Retorne uma entrada por questão; não invente IDs. Você pode reunir em um único array os comentários de várias páginas deste mesmo acesso temporário, sem precisar dividir manualmente em grupos de 50. A página enviará automaticamente em lotes seguros. Para o ZIP de exportação integral, leia o manifesto e todos os arquivos JSON na sequência; cada imagem possui link temporário autorizado que deve ser aberto quando necessário.";
function hex(bytes:Uint8Array){return Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");}
export async function newAccessToken(){
  const raw=hex(crypto.getRandomValues(new Uint8Array(32)));
  const hash=hex(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(raw))));
  return {raw,hash};
}
export function parseSubmission(text:string):RespostaIA[]{
  const data:unknown=JSON.parse(text);
  if(!Array.isArray(data)||data.length<1)throw new Error("Forneça um array JSON com pelo menos um comentário.");
  const ids=new Set<string>();
  for(const row of data){
    if(!row||typeof row!=="object"||Array.isArray(row)||Object.keys(row).some(k=>!["id","explicacao","resposta_proposta","justificativa"].includes(k))||typeof row.id!=="string"||!(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(row.id))||typeof row.explicacao!=="string"||ids.has(row.id.toLowerCase()))throw new Error("ID inválido, repetido ou campos não permitidos.");
    if(row.resposta_proposta!=null&&(typeof row.resposta_proposta!=="string"||!/^(?:[A-E]|[VF]{1,100})$/.test(row.resposta_proposta)||typeof row.justificativa!=="string"))throw new Error("Proposta de gabarito exige uma letra A–E e justificativa.");
    if(row.justificativa!=null&&typeof row.justificativa!=="string")throw new Error("Justificativa inválida.");
    ids.add(row.id.toLowerCase());
  }
  // Accept equivalent Markdown heading lines from external AIs, while keeping
  // the canonical bold section names required by the database validator.
  return (data as RespostaIA[]).map(row=>({
    ...row,
    explicacao:row.explicacao.replace(/^#{1,6}[ \t]+(Resumo do conteúdo|Resolução|Pontos-chave para prova|Atenção|Fontes consultadas)[ \t]*$/gim,"**$1**"),
  }));
}
// Validate and partition the entire editable file before any write. There is no
// item-count ceiling for the file; only individual requests have a ceiling.
export function splitSubmission(items:readonly RespostaIA[]): RespostaIA[][] {
  const encoder=new TextEncoder();
  const batches:RespostaIA[][]=[];
  let batch:RespostaIA[]=[];
  let bytes=2;
  for(const item of items){
    const itemBytes=encoder.encode(JSON.stringify(item)).length;
    if(itemBytes+2>SAFE_BATCH_BYTES)throw new Error("O comentário da questão "+item.id+" excede o tamanho seguro de um envio.");
    const addition=itemBytes+(batch.length?1:0);
    if(batch.length>=MAX_BATCH_ITEMS || bytes+addition>SAFE_BATCH_BYTES){
      batches.push(batch);
      batch=[];
      bytes=2;
    }
    bytes+=itemBytes+(batch.length?1:0);
    batch.push(item);
  }
  if(batch.length)batches.push(batch);
  return batches;
}
export type SubmissionReceipt={applied:number;already_applied:number};
export function validateSubmissionReceipt(value:SubmissionReceipt,count:number){
  if(!value||!Number.isInteger(value.applied)||!Number.isInteger(value.already_applied)||value.applied<0||value.already_applied<0||value.applied+value.already_applied!==count)
    throw new Error("Não foi possível confirmar o último lote. Tente novamente com os mesmos comentários.");
  return value;
}
export async function portalRpc<T>(name:"ai_collab_read"|"ai_collab_read_page"|"ai_collab_export_page"|"ai_collab_submit"|"ai_collab_image",token:string,items?:RespostaIA[]|{p_after:string|null;p_limit:number}|{p_id:string;p_index:number},signal?:AbortSignal):Promise<T>{
  if(!tokenPattern.test(token))throw new Error("Acesso inválido ou expirado.");
  const url=import.meta.env['VITE_SUPABASE_URL']?.replace(/\/+$/,"");
  const key=import.meta.env['VITE_SUPABASE_PUBLISHABLE_KEY'];
  if(!url||!key)throw new Error("Serviço indisponível.");
  const headers=new Headers({"Content-Type":"application/json",apikey:key});
  if(!key.startsWith("sb_publishable_"))headers.set("Authorization","Bearer "+key);
  const response=await fetch(url+"/rest/v1/rpc/"+name,{method:"POST",headers,body:JSON.stringify({p_token:token,...(name==="ai_collab_read_page"||name==="ai_collab_export_page"?{p_after:items&&!Array.isArray(items)&&"p_after" in items?items.p_after:null,p_limit:PAGE_SIZE}:name==="ai_collab_image"&&items&&!Array.isArray(items)&&"p_id" in items?{p_id:items.p_id,p_index:items.p_index}:items?{p_items:items}:{})}),credentials:"omit",cache:"no-store",referrerPolicy:"no-referrer",...(signal?{signal}:{})});
  if(!response.ok){
    const result:unknown=await response.json().catch(()=>null);
    const code=result&&typeof result==="object"&&"code" in result?result.code:null;
    if(code==="42501")throw new Error("Acesso inválido, expirado, revogado ou questão fora do lote.");
    if(code==="40001")throw new Error("Uma questão mudou ou já foi processada. Nenhuma alteração deste envio foi gravada.");
    if(code==="22023"||code==="22P02")throw new Error("JSON ou estrutura de comentário inválidos. Confira as instruções.");
    throw new Error("Não foi possível concluir. Tente novamente.");
  }
  return await response.json() as T;
}
export function downloadJson(name:string,data:unknown){
  const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:"application/json"}));const a=document.createElement("a");a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}

type ExportPage = Pick<AcessoIA,"questions"|"next_cursor">;
type FileSink = {
  write(text:string):Promise<void>;
  close():Promise<void>;
  abort():Promise<void>;
};
type ExportReaders = {
  page(after:string|null,signal:AbortSignal):Promise<ExportPage>;
  image(questionId:string,index:number,signal:AbortSignal):Promise<{imagem:string;indice:number}>;
};

async function exportSink(name:string,toDisk:boolean):Promise<FileSink>{
  const browser=window as Window&{showSaveFilePicker?:(options:{
    suggestedName:string;types:{description:string;accept:{"application/json":string[]}}[];
  })=>Promise<{createWritable():Promise<FileSink>}>};
  if(toDisk&&browser.showSaveFilePicker){
    try{
      const file=await browser.showSaveFilePicker({suggestedName:name,types:[{description:"Questões JSON",accept:{"application/json":[".json"]}}]});
      return await file.createWritable();
    }catch(error){
      // Cancellation is intentional, while security policies may disable the
      // picker (for example in embedded browsers).
      if(!(error instanceof DOMException)||error.name!=="SecurityError")throw error;
    }
  }
  const parts:Blob[]=[];
  return {
    write:async(value)=>{parts.push(new Blob([value]));},
    close:async()=>{
      const url=URL.createObjectURL(new Blob(parts,{type:"application/json"}));
      try{
        const anchor=document.createElement("a");anchor.href=url;anchor.download=name;anchor.click();
      }finally{
        parts.length=0;setTimeout(()=>URL.revokeObjectURL(url),1000);
      }
    },
    abort:async()=>{parts.length=0;},
  };
}

// At most one page and one image request at a time. Never assemble the
// reservation into a single request, server buffer, or JSON string.
export async function writeAllReservedQuestions(
  readers:ExportReaders,sink:FileSink,signal:AbortSignal,onProgress:(count:number)=>void,
){
  const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  let after:string|null=null;let count=0;
  try{
    signal.throwIfAborted();
    await sink.write("[");
    for(;;){
      signal.throwIfAborted();
      const page=await readers.page(after,signal);
      signal.throwIfAborted();
      if(!Array.isArray(page.questions)||page.questions.length>PAGE_SIZE||
        (page.next_cursor!==null&&(!uuid.test(page.next_cursor)||page.next_cursor!==page.questions.at(-1)?.id))){
        throw new Error("A paginação do acesso mudou. Tente baixar novamente.");
      }
      let lastId=after;
      for(const q of page.questions){
        if(!q||!uuid.test(q.id)||(lastId!==null&&q.id<=lastId))throw new Error("Não foi possível validar a ordem das questões.");
        lastId=q.id;
        const imageCount=q.imagens_count??0;
        if(!Number.isSafeInteger(imageCount)||imageCount<0)throw new Error("Quantidade de imagens inválida.");
        const images:string[]=[];
        for(let index=1;index<=imageCount;index++){
          signal.throwIfAborted();
          const image=await readers.image(q.id,index,signal);
          if(image.indice!==index||typeof image.imagem!=="string"||!(/^((data:image\/[^;,]+;base64,)|(https:\/\/))/i.test(image.imagem))){
            throw new Error("Não foi possível validar uma imagem do lote.");
          }
          images.push(image.imagem);
        }
        signal.throwIfAborted();
        await sink.write((count?",\n":"\n")+JSON.stringify(imageCount?{...q,imagens:images}:q));
        onProgress(++count);
      }
      if(page.next_cursor===null)break;
      after=page.next_cursor;
    }
    signal.throwIfAborted();
    await sink.write(count?"\n]\n":"]\n");
    signal.throwIfAborted();
    await sink.close();
    return count;
  }catch(error){
    await sink.abort().catch(()=>{});
    throw error;
  }
}

export async function downloadAllReservedQuestions(token:string,signal:AbortSignal,onProgress:(count:number)=>void,toDisk=false){
  const sink=await exportSink("questoes-caderno-ia-todas.json",toDisk);
  return writeAllReservedQuestions({
    page:(p_after,pageSignal)=>portalRpc<ExportPage>("ai_collab_export_page",token,{p_after,p_limit:PAGE_SIZE},pageSignal),
    image:(p_id,p_index,imageSignal)=>portalRpc<{imagem:string;indice:number}>("ai_collab_image",token,{p_id,p_index},imageSignal),
  },sink,signal,onProgress);
}

export const ARCHIVE_THRESHOLD=500;
type ArchiveStatus={phase:"running"|"ready"|"failed"|"cancelled";processed:number;total:number;download_path?:string;message?:string};
async function archiveRequest(action:"start"|"status"|"cancel",token:string,signal?:AbortSignal){
  if(!tokenPattern.test(token))throw new Error("Acesso inválido ou expirado.");
  const response=await fetch("/api/ia-export/"+action,{method:"POST",headers:{"X-Caderno-Collab-Token":token},credentials:"omit",cache:"no-store",referrerPolicy:"no-referrer",...(signal?{signal}:{})});
  const result=await response.json().catch(()=>null) as ArchiveStatus|null;
  if(!response.ok||!result)throw new Error(result?.message||"Não foi possível gerar o ZIP. Tente novamente.");
  return result;
}
function waitArchive(signal:AbortSignal){
  return new Promise<void>((resolve,reject)=>{
    if(signal.aborted){reject(signal.reason);return;}
    const cancel=()=>{clearTimeout(timer);reject(signal.reason);};
    const timer=setTimeout(()=>{signal.removeEventListener("abort",cancel);resolve();},2000);
    signal.addEventListener("abort",cancel,{once:true});
  });
}
export async function downloadReservedArchive(token:string,signal:AbortSignal,onProgress:(count:number)=>void){
  let status=await archiveRequest("start",token,signal);
  while(status.phase==="running"){
    onProgress(status.processed);
    await waitArchive(signal);
    status=await archiveRequest("status",token,signal);
  }
  signal.throwIfAborted();
  if(status.phase!=="ready"||!status.download_path||!/^\/api\/ia-export\/file\/[a-f0-9]{64}$/.test(status.download_path)||status.processed!==status.total)
    throw new Error(status.message||"A geração foi interrompida. Tente novamente.");
  onProgress(status.processed);
  const a=document.createElement("a");a.href=status.download_path;a.download="questoes-caderno-ia.zip";a.referrerPolicy="no-referrer";a.click();
  return status.processed;
}
export async function cancelReservedArchive(token:string){await archiveRequest("cancel",token);}