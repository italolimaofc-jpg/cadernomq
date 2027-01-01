
import type {TaxonomyV2} from "./canonical-taxonomy";
import {AREA_ONLY_SUBJECT,UNLINKED,type MaterialLink} from "./study-material-link";
import type {ParsedDeck} from "./flashcard-json";

export const PREPARED_ANKI_ROOT = "Caderno organizado v1";
export const isPreparedAnkiPath = (path:string) => path.split("::")[0] === PREPARED_ANKI_ROOT;
type Pair=MaterialLink & {id:string;forms:string[]};
type Evidence={link:MaterialLink;kind:"subject"|"area"|"unlinked";reason:string};
export type AnkiTaxonomyClassifier={
  manifestHash:string;
  deck:(path:string)=>Evidence;
  card:(path:string,tags:readonly string[])=>Evidence;
};

const normalize=(s:string)=>s.replace(/&amp;/gi," e ").replace(/&nbsp;/gi," ").normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu," ").trim().replace(/\s+/g," ");
const boundary=(hay:string,needle:string)=>(" "+hay+" ").includes(" "+needle+" ");
const stop=new Set(["a","o","as","os","da","de","do","das","dos","e","em","na","no","nas","nos","para","por","com","sem",
  "teoria","parte","modulo","aula","flashcard","flashcards","questao","questoes","cartao","cartoes","resumo","revisao",
  "atualizacao","atualizacoes","geral","introducao","topico","topicos","medicina","clinica","clinico","clinicos","clinicas","cirurgica"]);
const generic=new Set(["doenca","doencas","sindrome","sindromes","patologia","patologias","disturbio","disturbios",
  "diagnostico","tratamento","avaliacao","abordagem","manejo","conduta","prevencao","principios","gerais","alteracoes",
  "medico","medica","saude","paciente","infancia","adolescencia","pediatrica","pediatrico","neonatal","renal","cardiaca",
  "cirurgia","anatomia","fisiologia","semiologia","ultrassonografia","emergencia","urgencia","principios"]);
const words=(s:string)=>normalize(s).split(" ").filter(w=>w&&!stop.has(w)&&!/^(\d+|[ivxlcdm]{1,4})$/.test(w));
const informative=(w:string)=>w.length>=4&&!generic.has(w);
const unlinked=(reason:string):Evidence=>({link:{...UNLINKED},kind:"unlinked",reason});
const areaOnly=(area:string,reason:string):Evidence=>({link:{area,subject:AREA_ONLY_SUBJECT},kind:"area",reason});
const subject=(p:Pair,reason:string):Evidence=>({link:{area:p.area,subject:p.subject},kind:"subject",reason});

// Only recognized specialty abbreviations, never an invented destination.
const areaAliases:Record<string,string>={
  preventiva:"Medicina Preventiva",
  gastrologia:"Gastroenterologia",
  cardiologia:"Cardiologia",
  mfc:"Medicina de Família e Comunidade",
  medicinaintensiva:"Medicina Intensiva",
  otorrino:"Otorrinolaringologia",
  oftalmo:"Oftalmologia",
};
// Narrow, scope-sensitive synonyms for exact existing canonical subjects. Missing destinations are ignored.
const topicAliases:[string,string,string[]][]=[
  ["Pediatria","Infecções respiratórias na infância",["pneumonia","pneumonia pediatrica","pneumonia na pediatria"]],
  ["Pediatria","Alergia alimentar",["aletgia alimentar"]],
  ["Obstetrícia","Diabetes na gestação",["diabetes mellitus gestacional","diabetes gestacional"]],
  ["Obstetrícia","Gestação múltipla",["gestacao gemelar","gestacao multipla"]],
  ["Obstetrícia","Ruptura prematura de membranas",["rotura prematura de membranas ovulares","ruptura prematura de membranas ovulares"]],
  ["Cardiologia","Parada cardiorrespiratória",["pcr","parada cardiorrespiratoria"]],
  ["Gastroenterologia","Doenças pancreáticas",["pancreatite","pancreatite aguda e cronica pancreatites"]],
  ["Pediatria","Diarreia aguda e desidratação",["diarreia aguda","diarreia e desidratacao"]],
  ["Pediatria","Asma na infância e adolescência",["asma infantil","asma pediatrica"]],
  ["Medicina Preventiva","Pesquisa epidemiológica e bioestatística",["estatistica medica","bioestatistica"]],
  ["Medicina Preventiva","Gestão, financiamento e organização do SUS",["financiamento do sus","gestao do sus"]],
  ["Medicina Preventiva","SUS: história, legislação, princípios e diretrizes",["principios e diretrizes do sus"]],
  ["Medicina Preventiva","Processo saúde-doença e determinantes sociais",["processo saudedoenca","processo saude doenca"]],
  ["Neonatologia","Icterícia",["ictericia neonatal"]],
  ["Neurologia","Doenças cerebrovasculares",["avc","acidente vascular cerebral"]],
];

function scopeMatches(scope:ReadonlySet<string>,area:string){
  if(!scope.size||scope.has(area))return true;
  // A pediatric parent can legitimately contain a dedicated neonatal/emergency/neuropediatric leaf.
  return [...scope].some(a=>normalize(a)==="pediatria")&&
    ["neonatologia","emergencias pediatricas","neuropediatria"].includes(normalize(area));
}

export function makeAnkiTaxonomyClassifier(taxonomy:TaxonomyV2):AnkiTaxonomyClassifier{
  const pairKey=(area:string,subject:string)=>area+"\x1f"+subject;
  // Use only current canonical pairs and the public catalog. No legacy or private labels are invented.
  const active=new Set(taxonomy.facetas.filter(f=>f.canonico&&f.quantidade>0).map(f=>pairKey(f.area,f.assunto)));
  const areaById=new Map(taxonomy.areas.map(a=>[a.id,a.nome]));
  const pairs:Pair[]=taxonomy.assuntos.flatMap(s=>{
    const a=areaById.get(s.area_id);
    if(!a||!active.has(pairKey(a,s.nome)))return [];
    return [{id:s.id,area:a,subject:s.nome,forms:[normalize(s.nome)]}];
  });
  const pairsById=new Map(pairs.map(p=>[p.id,p]));
  const areas=new Set(pairs.map(p=>p.area));
  const areaNames=new Map<string,string>();
  for(const a of areas)areaNames.set(normalize(a),a);
  for(const [label,area] of Object.entries(areaAliases)){
    const actual=[...areas].find(a=>normalize(a)===normalize(area));
    if(actual)areaNames.set(label,actual);
  }
  const approved=new Map<string,Set<string>>();
  for(const a of taxonomy.aliases){
    if(!pairsById.has(a.assunto_id))continue;
    const key=pairKey(normalize(a.area_anterior),normalize(a.assunto_anterior));
    const candidates=approved.get(key)??new Set<string>();candidates.add(a.assunto_id);approved.set(key,candidates);
  }
  // Alias candidates with multiple canonical destinations are deliberately not activated.
  const exactAliases=new Map<string,Pair[]>();
  for(const [key,ids] of approved){
    const label=key.split("\x1f")[1]!;
    if(ids.size===1){const p=pairsById.get([...ids][0]!)!;const list=exactAliases.get(label)??[];list.push(p);exactAliases.set(label,list);}
  }
  for(const [area,name,forms] of topicAliases){
    const p=pairs.find(x=>normalize(x.area)===normalize(area)&&normalize(x.subject)===normalize(name));
    if(!p)continue;
    for(const form of forms){const n=normalize(form);const list=exactAliases.get(n)??[];list.push(p);exactAliases.set(n,list);}
  }
  const cached=new Map<string,Evidence>();
  const sortedAreas=[...areaNames.keys()].sort((a,b)=>b.length-a.length);
  const splitHeading=(raw:string)=>raw.split(/\s+[-–—]\s*|\s*[-–—]\s+/).map(x=>x.trim()).filter(Boolean);
  function segmentAreas(raw:string){
    const n=normalize(raw),exact=areaNames.get(n);
    if(exact)return new Set([exact]);
    const found=new Set<string>();
    // Use the most specific nested heading before a more generic specialty prefix.
    for(const fragment of [...splitHeading(raw)].reverse()){
      const f=normalize(fragment);
      const exactFragment=areaNames.get(f);
      if(exactFragment)return new Set([exactFragment]);
      const first=sortedAreas.find(name=>f.startsWith(name+" "));
      if(first){found.add(areaNames.get(first)!);
        const rest=f.slice(first.length).trim();
        if(rest.startsWith("e ")){const second=areaNames.get(rest.slice(2));if(second)found.add(second);}
        return found;
      }
    }
    return found;
  }
  function clean(raw:string){
    let n=normalize(raw);
    const last=splitHeading(raw).at(-1);
    if(last&&areaNames.has(normalize(last)))return "";
    // Remove pure specialty headings (including repeated and compound headings).
    while(n){
      if(areaNames.has(n))return "";
      const prefix=sortedAreas.find(a=>n.startsWith(a+" "));
      if(!prefix)break;
      n=n.slice(prefix.length).trim().replace(/^e\s+/,"");
    }
    return words(n).join(" ");
  }
  function candidates(label:string,scope:ReadonlySet<string>){
    const n=normalize(label),cleaned=clean(label),tokens=words(cleaned);
    if(!cleaned)return [];
    if(!tokens.some(informative)){
      const exact=[...(exactAliases.get(n)??[]),...(exactAliases.get(cleaned)??[])].filter(p=>scopeMatches(scope,p.area));
      return exact.length?exact.map(p=>({p,score:100})): [];
    }
    const result=new Map<string,{p:Pair;score:number}>();
    const add=(p:Pair,score:number)=>{
      if(scopeMatches(scope,p.area)&&(result.get(p.id)?.score??0)<score)result.set(p.id,{p,score});
    };
    for(const p of exactAliases.get(n)??[])add(p,100);
    for(const p of exactAliases.get(cleaned)??[])add(p,100);
    for(const p of pairs){
      for(const form of p.forms){
        const formWords=words(form), significant=formWords.filter(informative);
        if(n===form||cleaned===form||tokens.join(" ")===formWords.join(" "))add(p,100);
        else if(significant.length&&boundary(n,form))add(p,94);
        else if(scope.size&&tokens.some(informative)&&tokens.every(w=>formWords.includes(w)))add(p,80);
      }
    }
    return [...result.values()];
  }
  function best(items:{p:Pair;score:number}[],scope:Set<string>):Evidence|null{
    if(!items.length)return null;
    const max=Math.max(...items.map(x=>x.score));
    // A shorter exact subject plus another explicit subject in a compound label is still ambiguous.
    const competitive=items.filter(x=>max-x.score<=10||!scope.size);
    const unique=new Map(competitive.map(x=>[x.p.id,x.p]));
    if(unique.size===1)return subject([...unique.values()][0]!,"Correspondência canônica segura");
    const common=new Set([...unique.values()].map(x=>x.area));
    return common.size===1?areaOnly([...common][0]!,"Mais de um assunto possível"):unlinked("Áreas ou assuntos concorrentes");
  }
  function fromPath(path:string):Evidence{
    const segments=path.split(/::|[>]/).map(x=>x.trim()).filter(Boolean);
    let scope=new Set<string>();
    for(const part of [...segments].reverse()){
      const found=segmentAreas(part);
      if(found.size){scope=found;break;}
    }
    // A clinically specific unmatched leaf must not silently inherit an unrelated topic from an upper-level folder.
    for(const part of [...segments].reverse()){
      const term=clean(part);
      if(!term){if(segmentAreas(part).size)break;continue;}
      const compound=part.split(/\s+\+\s+|\s+&\s+/).filter(Boolean);
      const found=compound.length>1?compound.flatMap(term=>candidates(term,scope)):candidates(part,scope);
      const match=best(found,scope);
      if(match)return match;
      if(words(term).some(informative)){
        // An exact canonical parent subject is useful for a named subtopic, but only within
        // a known area and only if no other explicit canonical topic is suggested by the leaf.
        if(scope.size===1 && !candidates(part,new Set()).some(x=>x.score>=94)){
          const at=segments.lastIndexOf(part);
          const parent=segments[at-1];
          if(parent){
            const parentLabel=clean(parent);
            const parentMatches=candidates(parent,scope).filter(x=>x.score===100&&
              x.p.forms.some(f=>f===normalize(parent)||words(f).join(" ")===parentLabel));
            const broad=/^(infeccoes respiratorias|urgencias clinicas|doencas benignas|principios|miscelanea|outros)/.test(parentLabel);
            const inherited=!broad&&parentMatches.length===1?parentMatches[0]!.p:null;
            if(inherited)return subject(inherited,"Assunto canônico da pasta-pai");
          }
        }
        break;
      }
    }
    return scope.size===1?areaOnly([...scope][0]!,"Área reconhecida; assunto não identificado"):unlinked(scope.size?"Área ambígua":"Caminho não identificado");
  }
  // Explicitly organized private APKGs opt in by this exact schema.
  // Validate both labels against the current catalog; never create a public area or topic.
  function prepared(path:string):Evidence|null {
    if(!isPreparedAnkiPath(path))return null;
    const [,area,subjectName,...title]=path.split("::");
    if(!area||!subjectName||!title.length||title.some(s=>!s.trim()))return unlinked("Estrutura do baralho organizado inválida");
    if(area==="Geral"&&subjectName==="Geral")return {link:{area,subject:subjectName},kind:"unlinked",reason:"Geral: sem classificação segura"};
    if(!areas.has(area))return unlinked("Área do baralho organizado não cadastrada");
    if(subjectName==="Geral")return {link:{area,subject:subjectName},kind:"area",reason:"Área revisada; assunto Geral"};
    const match=pairs.find(p=>p.area===area&&p.subject===subjectName);
    return match?subject(match,"Classificação explícita validada do baralho organizado"):unlinked("Assunto do baralho organizado não cadastrado");
  }
  function deck(path:string){
    const explicit=prepared(path);
    if(explicit)return explicit;
    let m=cached.get(path);
    if(!m){m=fromPath(path);cached.set(path,m);}
    return m;
  }
  function card(path:string,tags:readonly string[]):Evidence{
    const explicit=prepared(path); if(explicit)return explicit;
    const byDeck=deck(path);
    if(!tags.length)return byDeck;
    const scope=byDeck.kind==="unlinked"?new Set<string>():new Set([byDeck.link.area]);
    const matches=new Map<string,Pair>();
    for(const tag of tags){
      if(!tag||/^https?:|www\./i.test(tag))continue;
      // Do not reinterpret an explicit tag from a different specialty as this deck\u0027s subject.
      let explicit=new Set<string>();
      for(const part of tag.split(/::|[>]/).reverse()){const found=segmentAreas(part);if(found.size){explicit=found;break;}}
      if(scope.size&&explicit.size&&![...explicit].some(a=>scopeMatches(scope,a)))return unlinked("A tag indica área diferente do subbaralho");
      const tagMatch=fromPath(tag);
      const candidatesInScope=candidates(tag.split("::").at(-1)??tag,scope);
      const direct=best(candidatesInScope,scope);
      const chosen=direct?.kind==="subject"?direct:tagMatch.kind==="subject"&&scopeMatches(scope,tagMatch.link.area)?tagMatch:null;
      if(chosen){
        const p=pairs.find(p=>pairKey(p.area,p.subject)===pairKey(chosen.link.area,chosen.link.subject));
        if(p)matches.set(p.id,p);
      }
    }
    if(matches.size===0)return byDeck;
    if(matches.size===1){
      const tag=[...matches.values()][0]!;
      if(byDeck.kind==="subject"&&pairKey(byDeck.link.area,byDeck.link.subject)!==pairKey(tag.area,tag.subject))
        return byDeck.link.area===tag.area?areaOnly(tag.area,"Tag e caminho indicam assuntos diferentes"):unlinked("Tag e caminho divergentes");
      return subject(tag,"Tag correspondente à taxonomia");
    }
    const areas=new Set([...matches.values()].map(x=>x.area));
    if(byDeck.kind==="subject")areas.add(byDeck.link.area);
    return areas.size===1?areaOnly([...areas][0]!,"Tags indicam mais de um assunto"):unlinked("Tags indicam áreas diferentes");
  }
  // Lock effective canonical membership across a resumed import, not fluctuating question counts.
  let activeHash=2166136261;
  for(const ch of pairs.map(p=>p.id).sort().join("|"))activeHash=Math.imul(activeHash^ch.charCodeAt(0),16777619);
  return {manifestHash:taxonomy.manifestHash+":"+((activeHash>>>0).toString(16)),deck,card};
}

export function classifyAnkiDeck(parsed:ParsedDeck,classifier:AnkiTaxonomyClassifier):ParsedDeck{
  return {...parsed,cards:parsed.cards.map(c=>({...c,...classifier.card(parsed.deck,c.tags).link}))};
}
