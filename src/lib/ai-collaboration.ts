import type { Json } from "@/integrations/supabase/types";
export type QuestaoIA = { id:string; area:string; assunto:string; enunciado:string; alternativas:Json; resposta:string|null; explicacao:string|null; attention_required:boolean; instituicao:string|null; ano:number|null; tipo:string; modalidade:string|null; especialidade_prova:string|null; imagens_count?:number; image_presentation?:Json; imagens?:string[] };
export type AcessoIA = {label:string;area:string;expires_at:string;questions:QuestaoIA[];remaining:number;next_cursor:string|null};
export type FiltroIA = 'all' | 'yes' | 'no';
export type FacetasIA = {areas:{area:string;available:number}[];subjects:{subject:string;available:number}[];available:number};
export const PAGE_SIZE=50;
export type RespostaIA = {id:string;explicacao:string;resposta_proposta?:string;justificativa?:string};
export const tokenPattern=/^[0-9a-f]{64}$/;
export const MAX_BATCH_BYTES=1_100_000;
export const MAX_BATCH_ITEMS=50;
// PostgreSQL's jsonb text representation adds whitespace around keys/values.
// Leave headroom rather than raising the database or proxy limits.
const SAFE_BATCH_BYTES=MAX_BATCH_BYTES-10_000;
export const INSTRUCOES_IA = "Responda SOMENTE com um array JSON de objetos { id, explicacao, resposta_proposta?, justificativa? }. Preserve os IDs. Não altere enunciados, alternativas ou imagens. Comentário em Markdown: **Resumo do conteúdo** com pelo menos seis parágrafos completos separados por linhas em branco; **Resolução** com análise individual de cada alternativa em ordem original, ou de cada assertiva V/F, ou resposta-modelo completa nas discursivas; **Pontos-chave para prova**; **Atenção** se necessário; **Fontes consultadas** com referências oficiais e links verificáveis. Use diretrizes clínicas e sociedades médicas. Revise integralmente o comentário anterior, se existir, ou escreva um novo. Leia as imagens fornecidas quando necessárias; se uma imagem não puder ser interpretada, sinalize a limitação no comentário e não invente achados. Se o gabarito estiver ausente ou errado, proponha resposta_proposta com a letra exata de uma alternativa disponível (inclusive C/E ou V/F singulares), ou uma sequência V/F com a mesma quantidade de assertivas, conforme o tipo; justifique cientificamente e use proposta diferente do gabarito original. Questões discursivas recebem a resposta-modelo em Resolução e não devem ter resposta_proposta. A proposta aguarda a decisão administrativa e não altera o gabarito automaticamente. Não inclua HTML nem imagens na resposta de comentário. Retorne uma entrada por questão; não invente IDs. Você pode reunir em um único array os comentários de várias páginas deste mesmo acesso temporário, sem precisar dividir manualmente em grupos de 50. A página enviará automaticamente em lotes seguros.";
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
export async function portalRpc<T>(name:"ai_collab_read"|"ai_collab_read_page"|"ai_collab_submit"|"ai_collab_image",token:string,items?:RespostaIA[]|{p_after:string|null;p_limit:number}|{p_id:string;p_index:number},signal?:AbortSignal):Promise<T>{
  if(!tokenPattern.test(token))throw new Error("Acesso inválido ou expirado.");
  const url=import.meta.env['VITE_SUPABASE_URL']?.replace(/\/+$/,"");
  const key=import.meta.env['VITE_SUPABASE_PUBLISHABLE_KEY'];
  if(!url||!key)throw new Error("Serviço indisponível.");
  const headers=new Headers({"Content-Type":"application/json",apikey:key});
  if(!key.startsWith("sb_publishable_"))headers.set("Authorization","Bearer "+key);
  const response=await fetch(url+"/rest/v1/rpc/"+name,{method:"POST",headers,body:JSON.stringify({p_token:token,...(name==="ai_collab_read_page"?{p_after:items&&!Array.isArray(items)&&"p_after" in items?items.p_after:null,p_limit:PAGE_SIZE}:name==="ai_collab_image"&&items&&!Array.isArray(items)&&"p_id" in items?{p_id:items.p_id,p_index:items.p_index}:items?{p_items:items}:{})}),credentials:"omit",cache:"no-store",referrerPolicy:"no-referrer",...(signal?{signal}:{})});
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
