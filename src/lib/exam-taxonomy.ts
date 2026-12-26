export const MODALIDADE_LABELS = {
  acesso_direto: "Acesso direto",
  r_mais: "R+ (todas)",
  revalida: "Revalida",
  graduacao: "Provas de graduação",
  titulo_especialista: "Provas de título de especialista",
  nao_identificada: "Não identificada",
} as const;
export type Modalidade = Exclude<keyof typeof MODALIDADE_LABELS, "nao_identificada">;
export type ExamTaxonomy = {
  modalidade?: Modalidade | null;
  especialidade_prova?: string | null;
  subtipo_prova?: "pre_requisito" | "ano_adicional" | "area_atuacao" | null;
  instituicao_original?: string | null;
};
export function modalityLabel(token: string) {
  return token.startsWith("r_mais:") ? "R+ — " + token.slice(7) : MODALIDADE_LABELS[token as keyof typeof MODALIDADE_LABELS] ?? token;
}
export function modalityTokens(meta: {kind:string;value:string;parent:string;n:number}[]) {
  return [
    "acesso_direto", "r_mais",
    ...[...new Set(meta.filter(m=>m.kind==="especialidade_prova" && m.parent==="r_mais").map(m=>"r_mais:"+m.value))].sort((a,b)=>a.localeCompare(b,"pt-BR")),
    "revalida","graduacao","titulo_especialista","nao_identificada",
  ];
}
export function modalityCounts(meta: {kind:string;value:string;n:number}[]) {
  return Object.fromEntries(meta.filter(m=>m.kind==="modalidade" || m.kind==="especialidade_prova").map(m=>[modalityLabel(m.kind==="especialidade_prova"?"r_mais:"+m.value:m.value),Number(m.n)]));
}
export function toggleModality(selected: string[], token:string) {
  if(selected.includes(token)) return selected.filter(v=>v!==token);
  if(token==="r_mais") return [...selected.filter(v=>!v.startsWith("r_mais:")),token];
  if(token.startsWith("r_mais:")) return [...selected.filter(v=>v!=="r_mais"),token];
  return [...selected,token];
}
const clean=(v:unknown)=>typeof v==="string"?v.replaceAll("\u0000","").trim():"";
const key=(v:unknown)=>clean(v).normalize("NFD").replace(/\p{Diacritic}/gu,"").toLowerCase().replace(/[^a-z0-9+]+/g,"_").replace(/^_|_$/g,"");
export function parseExamTaxonomy(raw: Record<string,unknown>, source: string|null): ExamTaxonomy {
  const mode=key(raw["modalidade"]);
  const aliases: Record<string,Modalidade>={acesso_direto:"acesso_direto",r_mais:"r_mais","r+":"r_mais",revalida:"revalida",graduacao:"graduacao",provas_de_graduacao:"graduacao",titulo_especialista:"titulo_especialista",provas_de_titulo_de_especialista:"titulo_especialista"};
  const modalidade=aliases[mode];
  if(mode && !modalidade && mode!=="nao_identificada") throw new Error("Modalidade inválida no JSON: "+clean(raw["modalidade"]));
  const specialty=clean(raw["especialidade_prova"]);
  const subtype=key(raw["subtipo_prova"]);
  if(subtype && !["pre_requisito","ano_adicional","area_atuacao","area_de_atuacao"].includes(subtype)) throw new Error("Subtipo R+ inválido no JSON.");
  if((specialty||subtype)&&modalidade && modalidade!=="r_mais") throw new Error("Especialidade e subtipo são permitidos apenas em R+.");
  return {
    ...(mode?{modalidade:modalidade??null}:{}),
    ...(specialty?{especialidade_prova:specialty}:{}),
    ...(subtype?{subtipo_prova:(subtype==="area_de_atuacao"?"area_atuacao":subtype) as NonNullable<ExamTaxonomy["subtipo_prova"]>}:{}),
    ...(clean(raw["instituicao_original"]) || source ? {instituicao_original:clean(raw["instituicao_original"]) || source} : {}),
  };
}
/** PostgREST OR syntax: escape filter string values, never interpolate untrusted operators. */
export function modalityOr(tokens:string[]) {
  const quote=(v:string)=>'"'+v.replace(/\\/g,"\\\\").replace(/"/g,'\\"')+'"';
  return tokens.flatMap(t=>t==="nao_identificada"?["modalidade.is.null"]:t.startsWith("r_mais:")?["and(modalidade.eq.r_mais,especialidade_prova.eq."+quote(t.slice(7))+")"]:Object.hasOwn(MODALIDADE_LABELS,t)?["modalidade.eq."+t]:[]).join(",");
}