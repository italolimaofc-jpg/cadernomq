import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { parsePublicSearch } from "@/lib/public-query";

const count = z.number().int().nonnegative();
const version = z.object({ generation:z.string(), revision:z.string(), incidenceGeneration:z.string().optional(), incidenceRevision:z.string().optional() });
export const incidenceResultVersion=(v:z.infer<typeof version>)=>`${v.incidenceGeneration??v.generation}/${v.incidenceRevision??v.revision}`;
export const catalogVersionSchema = z.object({ geracao:z.string(), revisao:z.string() });
export const incidenceRankSchema = version.extend({ total:count, tagged:count, classified:count, subjects:count,
  rows:z.array(z.object({ area:z.string(), subject:z.string(), total:count, topTag:z.string().nullable(), tagTotal:count.nullable(), ties:count })) });
export const incidenceTagsSchema = version.extend({ total:count, tagCount:count, tags:z.array(z.object({ tag:z.string(), key:z.string(), total:count })) });
export const incidenceOptionsSchema = version.extend({ years:z.array(z.number().int()), modalities:z.array(z.string()), origins:z.array(z.string()) });
export type IncidenceRow = z.infer<typeof incidenceRankSchema>["rows"][number];
export type IncidenceScope = { institution:string; year:string; modality:string; origin:string; area:string };
export const emptyIncidenceScope: IncidenceScope = {institution:"",year:"",modality:"",origin:"",area:""};
export const incidenceVersionKey = (owner:string) => ["incidence-version",owner] as const;
export function incidenceArgs(s:IncidenceScope) {
  return {...(s.institution ? {p_instituicao:s.institution}:{}), ...(s.year ? {p_ano:Number(s.year)}:{}),
    ...(s.modality ? {p_modalidade:s.modality}:{}), ...(s.origin ? {p_origem:s.origin}:{}), ...(s.area ? {p_area:s.area}:{})};
}
export function incidenceBankFilters(s:IncidenceScope,row:Pick<IncidenceRow,"area"|"subject">,tag?:string) {
  return parsePublicSearch({area:[row.area],subject:[row.subject],banca:s.institution?[s.institution]:[],ano:s.year?[s.year]:[],
    modalidade:s.modality?[s.modality]:[], ...(s.origin?{origem:s.origin}:{}),tags:tag?[tag]:[]});
}
export const incidencePercent=(value:number,total:number)=>total ? (100*value/total).toLocaleString("pt-BR",{minimumFractionDigits:0,maximumFractionDigits:2})+"%":"0%";
export const incidenceNumber=(value:number)=>value.toLocaleString("pt-BR");
export const incidenceRowKey=(row:Pick<IncidenceRow,"area"|"subject">)=>JSON.stringify([row.area,row.subject]);
export function incidenceRetry(failureCount:number,error:unknown) {
  return failureCount<3 && !!error && typeof error==="object" && "code" in error && ["55P03","40001","57014","PGRST003"].includes(String(error.code));
}
export async function loadIncidenceVersion(signal:AbortSignal) {
  const {data,error}=await supabase.rpc("public_incidence_version").abortSignal(signal);if(error)throw error;
  return catalogVersionSchema.parse(data);
}
export async function loadIncidenceRank(s:IncidenceScope,offset:number,limit:number,signal:AbortSignal) {
  const {data,error}=await supabase.rpc("public_incidence_rank",{...incidenceArgs(s),p_offset:offset,p_limit:limit}).abortSignal(signal);if(error)throw error;
  return incidenceRankSchema.parse(data);
}
// Fetch only cached ranking summaries, in bounded sequential pages, never the questions themselves.
export async function loadIncidenceSearchIndex(s:IncidenceScope,signal:AbortSignal) {
  const pageSize=50;
  const first=await loadIncidenceRank(s,0,pageSize,signal);
  const rows=[...first.rows];
  const snapshot=incidenceResultVersion(first);
  while(rows.length<first.subjects){
    if(signal.aborted)throw new DOMException("Aborted","AbortError");
    const page=await loadIncidenceRank(s,rows.length,pageSize,signal);
    if(incidenceResultVersion(page)!==snapshot||page.subjects!==first.subjects||!page.rows.length||page.total!==first.total)throw {code:"40001",message:"O ranking mudou durante a pesquisa."};
    rows.push(...page.rows);
  }
  if(rows.length!==first.subjects||new Set(rows.map(incidenceRowKey)).size!==rows.length)throw {code:"40001",message:"Ranking inconsistente."};
  return {...first,rows};
}
export const incidenceSearchText=(value:string)=>value.normalize("NFD").replace(/\p{M}/gu,"").toLocaleLowerCase("pt-BR").trim();
export async function loadIncidenceTags(s:IncidenceScope,row:IncidenceRow,offset:number,limit:number,signal:AbortSignal) {
  const {data,error}=await supabase.rpc("public_incidence_tags",{...incidenceArgs(s),p_subject_area:row.area,p_subject:row.subject,p_offset:offset,p_limit:limit}).abortSignal(signal);if(error)throw error;
  return incidenceTagsSchema.parse(data);
}
export async function loadIncidenceOptions(s:IncidenceScope,signal:AbortSignal) {
  const {data,error}=await supabase.rpc("public_incidence_options",{p_instituicao:s.institution,...(s.year?{p_ano:Number(s.year)}:{}),...(s.modality?{p_modalidade:s.modality}:{})}).abortSignal(signal);if(error)throw error;
  return incidenceOptionsSchema.parse(data);
}