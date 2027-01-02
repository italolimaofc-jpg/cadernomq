
import { supabase } from "@/integrations/supabase/client";
import { mediaFields } from "./card-media";
import { ankiDeckLeafName } from "./anki-deck-name";
import { ankiHierarchyPath } from "./flashcard-deck-hierarchy";
import type { ParsedDeck } from "./flashcard-json";
import type { MaterialLink } from "./study-material-link";
import type { AnkiTaxonomyClassifier } from "./anki-taxonomy";

const encoder=new TextEncoder();
const MiB=1024*1024;
export async function importUuid(parts:unknown[]):Promise<string>{
  const bytes=new Uint8Array(await crypto.subtle.digest("SHA-256",encoder.encode(JSON.stringify(parts))));
  bytes[6]=(bytes[6]!&15)|0x80;
  bytes[8]=(bytes[8]!&63)|0x80;
  const h=Array.from(bytes.subarray(0,16),x=>x.toString(16).padStart(2,"0")).join("");
  return h.slice(0,8)+"-"+h.slice(8,12)+"-"+h.slice(12,16)+"-"+h.slice(16,20)+"-"+h.slice(20,32);
}

export type ImportJob = {
  version:1; owner:string; fingerprint:string;
  destination:"subdecks"|string;
  link:MaterialLink;
  processed:number; confirmed:number; skipped:number;
  reasons:Record<string,number>; finished:boolean;
  classification?:{mode:"auto"|"manual";manifestHash?:string};
  classificationCounts?:{subject:number;area:number;unlinked:number};
  review?:Record<string,{area:string;subject:string;count:number}>;
  reviewOverflow?:number;
};

export const jobKey=(owner:string,fingerprint:string)=>"caderno:bulk-flashcards:v1:"+owner+":"+fingerprint;
export function readImportJob(owner:string,fingerprint:string):ImportJob|null{
  try {
    const job=JSON.parse(localStorage.getItem(jobKey(owner,fingerprint))??"null") as ImportJob|null;
    if(job?.version!==1 || job.owner!==owner || job.fingerprint!==fingerprint ||
       !Number.isSafeInteger(job.processed) || job.processed<0 || !Number.isSafeInteger(job.confirmed) ||
       job.confirmed<0 || !job.link || typeof job.destination!=="string")return null;
    return job;
  } catch { return null; }
}
export function saveImportJob(job:ImportJob){localStorage.setItem(jobKey(job.owner,job.fingerprint),JSON.stringify(job));}

async function requireOwner(job:ImportJob,signal:AbortSignal){
  signal.throwIfAborted();
  const {data,error}=await supabase.auth.getSession();
  if(error||data.session?.user.id!==job.owner)throw Error("A conta mudou. Entre na conta original para retomar.");
  signal.throwIfAborted();
}

// No image response payload or all-cards cache; each request contains only a bounded payload.
type BulkRow = {
  id:string; user_id:string; deck_id:string; front:string; back:string; area:string; subject:string;
  tags:string[]; difficulty:string|null; origin:string;
  front_images:string[]; back_images:string[]; image:string|null; image_side:string;
};

function* sizedCardWrites(rows:BulkRow[]){
  let batch:BulkRow[]=[], size=2;
  for(const row of rows){
    const cost=encoder.encode(JSON.stringify(row)).length+1;
    if(cost>28*MiB)throw Error("Um cartão excede o limite de envio.");
    if(batch.length&&(batch.length>=50||size+cost>4*MiB)){yield {rows:batch,bytes:size};batch=[];size=2;}
    batch.push(row);size+=cost;
    if(size>=4*MiB){yield {rows:batch,bytes:size};batch=[];size=2;}
  }
  if(batch.length)yield {rows:batch,bytes:size};
}

export function* boundedCardWrites(rows:BulkRow[]){
  for(const batch of sizedCardWrites(rows))yield batch.rows;
}

// The database contract remains 50 rows / 4 MiB per request. Only two modest
// requests can overlap; an oversized single card is always sent by itself.
// Wait for every started request, even after an ambiguous error, before allowing
// the caller to pause or retry from its previous contiguous checkpoint.
export async function runBoundedCardWrites(
  rows:BulkRow[], signal:AbortSignal, send:(batch:BulkRow[])=>Promise<number>,
  concurrency:1|2=2,
):Promise<number>{
  let group:{rows:BulkRow[];bytes:number}[]=[],bytes=0,confirmed=0;
  async function drain(){
    if(!group.length)return;
    signal.throwIfAborted();
    const work=group;group=[];bytes=0;
    const settled=await Promise.allSettled(work.map(batch=>Promise.resolve().then(()=>send(batch.rows))));
    for(const item of settled)if(item.status==="rejected")throw item.reason;
    signal.throwIfAborted();
    for(const item of settled)if(item.status==="fulfilled")confirmed+=item.value;
  }
  for(const batch of sizedCardWrites(rows)){
    signal.throwIfAborted();
    if(group.length&&(group.length>=concurrency||batch.bytes>4*MiB||bytes+batch.bytes>8*MiB))await drain();
    group.push(batch);bytes+=batch.bytes;
    if(group.length>=concurrency||batch.bytes>4*MiB)await drain();
  }
  await drain();
  return confirmed;
}

async function deckFor(job:ImportJob,name:string,signal:AbortSignal,link:MaterialLink=job.link,prepared?:Map<string,string>){
  await requireOwner(job,signal);
  const id=job.destination==="subdecks"
    ?await importUuid(["caderno-deck-v1",job.owner,job.fingerprint,name])
    :job.destination;
  if(job.destination==="subdecks" && job.classification){
    const key=JSON.stringify([job.owner,job.fingerprint,job.destination,name]);
    if(prepared?.get(key)===id)return id;
    const result=await supabase.rpc("prepare_flashcard_deck_path",{
      p_deck_id:id,p_name:ankiDeckLeafName(name),p_area:link.area,p_subject:link.subject,
      p_path:ankiHierarchyPath(name),
    }).abortSignal(signal);
    if(result.error||result.data!==id)throw Error("Não foi possível preparar o subbaralho hierárquico.");
    prepared?.set(key,id);
    return id;
  }
  if(job.destination==="subdecks"){
    const result=await supabase.from("flashcard_decks").upsert({
      id,user_id:job.owner,name:job.classification?ankiDeckLeafName(name):name.trim()||"Baralho importado",area:link.area,subject:link.subject,is_public:false,
    },{onConflict:"id",ignoreDuplicates:true}).abortSignal(signal);
    if(result.error)throw Error("Não foi possível preparar o subbaralho.");
  }
  const {data,error}=await supabase.from("flashcard_decks").select("id").eq("id",id).eq("user_id",job.owner).abortSignal(signal).maybeSingle();
  if(error||data?.id!==id)throw Error("Não foi possível confirmar o baralho de destino.");
  return id;
}

export async function persistLargeDeckBatch(job:ImportJob,parsed:ParsedDeck,signal:AbortSignal,classifier?:AnkiTaxonomyClassifier,prepared?:Map<string,string>):Promise<number>{
  if(!parsed.cards.length)return 0;
  if(parsed.images.length)throw Error("O arquivo grande não aceita cartões por imagem anotada.");
  const automatic=job.classification?.mode==="auto";
  if(automatic&&(!classifier||job.classification?.manifestHash!==classifier.manifestHash))throw Error("A taxonomia mudou ou não foi carregada. Retome com o mesmo catálogo antes de gravar.");
  const deckLink=automatic?classifier!.deck(parsed.deck).link:job.link;
  const deckId=await deckFor(job,parsed.deck,signal,deckLink,prepared);
  const unique=new Map<string,BulkRow>();
  for(const card of parsed.cards){
    signal.throwIfAborted();
    // Specific source/destination/card content identity: retrying after an uncertain write is idempotent.
    // No existing card/progress is ever updated on conflict.
    const media=mediaFields(card);
    const identity=await importUuid(["caderno-card-v1",job.owner,job.fingerprint,deckId,parsed.deck,
      card.front,card.back,card.area,card.subject,card.tags,card.difficulty,media.front_images,media.back_images,card.image??null,card.image_side??"back"]);
    // Keep identity derived from the original card, not the assigned taxonomy. Resume does not duplicate a card.
    const assigned=automatic?classifier!.card(parsed.deck,card.tags).link:
      job.classification?.mode==="manual"?job.link:{area:card.area,subject:card.subject};
    unique.set(identity,{
      id:identity,user_id:job.owner,deck_id:deckId,front:card.front,back:card.back,
      area:assigned.area,subject:assigned.subject,tags:card.tags,difficulty:card.difficulty,origin:"json",
      ...media,image:card.image??null,image_side:card.image_side??"back",
    });
  }
  return runBoundedCardWrites([...unique.values()],signal,async batch=>{
    await requireOwner(job,signal);
    const ids=batch.map(x=>x.id);
    const rpc=await supabase.rpc("caderno_import_flashcards_batch" as never,
      {p_deck_id:deckId,p_cards:batch} as never).abortSignal(signal);
    const exactly=(value:unknown) => Array.isArray(value) && value.length===ids.length &&
      new Set(value).size===ids.length && ids.every(id=>value.includes(id));
    if(!rpc.error){
      if(!exactly(rpc.data))throw Error("Não foi possível conferir os cartões enviados. Retome o mesmo arquivo para verificar.");
    }else if(rpc.error.code==="PGRST202"||rpc.error.code==="42883"){
      // Compatibility with a server not yet migrated. Unknown/ambiguous outcomes never
      // enter this path; a retry uses the same IDs and does not overwrite progress.
      await requireOwner(job,signal);
      const result=await supabase.from("flashcards").upsert(batch,{onConflict:"id",ignoreDuplicates:true}).abortSignal(signal);
      if(result.error)throw Error("Não foi possível confirmar o envio deste lote. Você pode retomar sem duplicá-lo.");
      const read=await supabase.from("flashcards").select("id").eq("deck_id",deckId).eq("user_id",job.owner).in("id",ids).abortSignal(signal);
      if(read.error||!exactly(read.data?.map(x=>x.id)))
        throw Error("Não foi possível conferir os cartões enviados. Retome o mesmo arquivo para verificar.");
    }else throw Error("Não foi possível confirmar o envio deste lote. Você pode retomar sem duplicá-lo.");
    return ids.length;
  });
}
