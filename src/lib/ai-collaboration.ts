import type { Json } from "@/integrations/supabase/types";
export type QuestaoIA = { id:string; area:string; assunto:string; enunciado:string; alternativas:Json; resposta:string|null; explicacao:string|null; attention_required:boolean; instituicao:string|null; ano:number|null; tipo:string; modalidade:string|null; especialidade_prova:string|null };
export type AcessoIA = {label:string;area:string;expires_at:string;questions:QuestaoIA[];remaining:number;next_cursor:string|null};
export type FiltroIA = 'all' | 'yes' | 'no';
export type FacetasIA = {areas:{area:string;available:number}[];subjects:{subject:string;available:number}[];available:number};
export const PAGE_SIZE=50;
export type RespostaIA = {id:string;explicacao:string;resposta_proposta?:string;justificativa?:string};
export const tokenPattern=/^[0-9a-f]{64}$/;
export const MAX_BATCH_BYTES=1_100_000;
export const INSTRUCOES_IA = "Responda SOMENTE com um array JSON de objetos { id, explicacao, resposta_proposta?, justificativa? }. Preserve os IDs. Não altere enunciados ou alternativas. Comentário em Markdown: **Resumo do conteúdo** com pelo menos seis parágrafos completos separados por linhas em branco; **Resolução** com análise individual de cada alternativa na ordem original; **Pontos-chave para prova**; **Atenção** se necessário; **Fontes consultadas** com referências oficiais e links verificáveis. Use diretrizes clínicas e sociedades médicas. Revise integralmente o comentário anterior, se existir, ou escreva um novo. Se o gabarito estiver ausente ou errado, proponha resposta_proposta (A-E, diferente da resposta original quando existente) e justificativa científica, quando uma letra for defensável. A proposta aguarda a decisão administrativa e não altera o gabarito automaticamente. Não inclua HTML nem imagens. Retorne uma entrada por questão; não invente IDs.";
function hex(bytes:Uint8Array){return Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");}
export async function newAccessToken(){
  const raw=hex(crypto.getRandomValues(new Uint8Array(32)));
  const hash=hex(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(raw))));
  return {raw,hash};
}
export function parseSubmission(text:string):RespostaIA[]{
  if(new TextEncoder().encode(text).length>MAX_BATCH_BYTES)throw new Error("Arquivo muito grande.");
  const data:unknown=JSON.parse(text);
  if(!Array.isArray(data)||data.length<1||data.length>50)throw new Error("Forneça de 1 a 50 comentários por envio. O link pode conter mais questões; use as próximas páginas.");
  const ids=new Set<string>();
  for(const row of data){
    if(!row||typeof row!=="object"||Array.isArray(row)||Object.keys(row).some(k=>!["id","explicacao","resposta_proposta","justificativa"].includes(k))||typeof row.id!=="string"||!(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(row.id))||typeof row.explicacao!=="string"||ids.has(row.id.toLowerCase()))throw new Error("ID inválido, repetido ou campos não permitidos.");
    if(row.resposta_proposta!=null&&(!/^[A-E]$/.test(row.resposta_proposta)||typeof row.justificativa!=="string"))throw new Error("Proposta de gabarito exige uma letra A–E e justificativa.");
    if(row.justificativa!=null&&typeof row.justificativa!=="string")throw new Error("Justificativa inválida.");
    ids.add(row.id.toLowerCase());
  }
  return data as RespostaIA[];
}
export async function portalRpc<T>(name:"ai_collab_read"|"ai_collab_read_page"|"ai_collab_submit",token:string,items?:RespostaIA[]|{p_after:string|null;p_limit:number},signal?:AbortSignal):Promise<T>{
  if(!tokenPattern.test(token))throw new Error("Acesso inválido ou expirado.");
  const url=import.meta.env['VITE_SUPABASE_URL']?.replace(/\/+$/,"");
  const key=import.meta.env['VITE_SUPABASE_PUBLISHABLE_KEY'];
  if(!url||!key)throw new Error("Serviço indisponível.");
  const headers=new Headers({"Content-Type":"application/json",apikey:key});
  if(!key.startsWith("sb_publishable_"))headers.set("Authorization","Bearer "+key);
  const response=await fetch(url+"/rest/v1/rpc/"+name,{method:"POST",headers,body:JSON.stringify({p_token:token,...(name==="ai_collab_read_page"?{p_after:items&&!Array.isArray(items)?items.p_after:null,p_limit:PAGE_SIZE}:items?{p_items:items}:{})}),credentials:"omit",cache:"no-store",referrerPolicy:"no-referrer",...(signal?{signal}:{})});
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
