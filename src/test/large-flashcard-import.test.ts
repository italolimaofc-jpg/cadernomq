
// @vitest-environment node
import {beforeEach,expect,it,vi} from "vitest";
import {boundedCardWrites,importUuid,persistLargeDeckBatch,type ImportJob} from "@/lib/large-flashcard-import";

const M=vi.hoisted(()=>({decks:new Map<string,any>(),cards:new Map<string,any>(),requests:[] as any[],owner:"u",readFailure:false}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{
  auth:{getSession:async()=>({data:{session:{user:{id:M.owner}}},error:null})},
  from:(table:string)=>{
    const map=table==="flashcard_decks"?M.decks:M.cards;
    let data:any,filters:Record<string,any>={},mode="",ids:string[]=[];
    const b:any={
      upsert:(input:any,options:any)=>{mode="upsert";data=input;M.requests.push({table,input,options});return b;},
      select:()=>{mode="select";return b;},
      eq:(field:string,v:any)=>{filters[field]=v;return b;},
      in:(_field:string,v:string[])=>{ids=v;return b;},
      abortSignal:()=>b,
      maybeSingle:async()=>({data:[...map.values()].find(r=>Object.entries(filters).every(([k,v])=>r[k]===v))??null,error:null}),
      then:(resolve:any)=>{
        if(mode==="upsert"){
          for(const r of (Array.isArray(data)?data:[data]))if(!map.has(r.id))map.set(r.id,{...r});
          resolve({error:null,data:null});
        }else{
          if(M.readFailure&&table==="flashcards"){M.readFailure=false;resolve({error:Error("readback"),data:null});return;}
          resolve({error:null,data:[...map.values()].filter(r=>ids.includes(r.id)&&Object.entries(filters).every(([k,v])=>r[k]===v)).map(r=>({id:r.id}))});
        }
      },
    };return b;
  },
}}));
const job:ImportJob={version:1,owner:"u",fingerprint:"abc",destination:"subdecks",link:{area:"Geral",subject:"Geral"},processed:0,confirmed:0,skipped:0,reasons:{},finished:false};
const card={front:"Pergunta",back:"Resposta",area:"Geral",subject:"Geral",tags:["tag"],difficulty:null};
const parsed={deck:"Med::Cardio",cards:[card],images:[],duplicates:0};
beforeEach(()=>{M.decks.clear();M.cards.clear();M.requests=[];M.owner="u";M.readFailure=false;});
it("keeps stable identities and no overwrite after an ambiguous acknowledgement",async()=>{
  M.readFailure=true;
  await expect(persistLargeDeckBatch(job,parsed,new AbortController().signal)).rejects.toThrow();
  expect(M.cards.size).toBe(1);expect(M.decks.size).toBe(1);
  const existing=[...M.cards.values()][0];existing.reps=9;
  await expect(persistLargeDeckBatch(job,parsed,new AbortController().signal)).resolves.toBe(1);
  expect(M.cards.size).toBe(1);expect(M.decks.size).toBe(1);expect([...M.cards.values()][0].reps).toBe(9);
  expect(M.requests.every(r=>r.options.ignoreDuplicates&&r.options.onConflict==="id")).toBe(true);
});
it("blocks writes after account switch",async()=>{
  M.owner="other";
  await expect(persistLargeDeckBatch(job,parsed,new AbortController().signal)).rejects.toThrow(/conta mudou/);
  expect(M.requests).toHaveLength(0);
});
it("bounded request size and row count; stable UUIDs",async()=>{
  const r={id:"id",user_id:"u",deck_id:"d",...card,origin:"json",front_images:[],back_images:[],image:null,image_side:"back"};
  expect([...boundedCardWrites(Array.from({length:151},(_,i)=>({...r,id:String(i)})))].map(x=>x.length)).toEqual([50,50,50,1]);
  const id=await importUuid(["u","a"]);
  expect(id).toMatch(/^[0-9a-f-]{36}$/);expect(await importUuid(["u","a"])).toBe(id);expect(await importUuid(["u","b"])).not.toBe(id);
});

it("stores canonical deck and card links while keeping the same import identity",async()=>{
  const classifier={manifestHash:"manifest",deck:()=>({kind:"area" as const,reason:"path",link:{area:"Pediatria",subject:"Sem assunto"}}),card:()=>({kind:"subject" as const,reason:"tag",link:{area:"Pediatria",subject:"Asma na infância e adolescência"}})};
  const auto={...job,classification:{mode:"auto" as const,manifestHash:"manifest"}};
  await expect(persistLargeDeckBatch(auto,parsed,new AbortController().signal,classifier)).resolves.toBe(1);
  expect([...M.decks.values()][0]).toMatchObject({area:"Pediatria",subject:"Sem assunto"});
  const row=[...M.cards.values()][0];expect(row).toMatchObject({area:"Pediatria",subject:"Asma na infância e adolescência",tags:card.tags});
  row.reps=7;
  await expect(persistLargeDeckBatch(auto,parsed,new AbortController().signal,classifier)).resolves.toBe(1);
  expect(M.cards.size).toBe(1);expect([...M.cards.values()][0].reps).toBe(7);
  await expect(persistLargeDeckBatch({...auto,classification:{mode:"auto",manifestHash:"other"}},parsed,new AbortController().signal,classifier)).rejects.toThrow(/taxonomia mudou/);
});

it("keeps an existing deck linkage when categorizing imported cards",async()=>{
  M.decks.set("already",{id:"already",user_id:"u",area:"Ginecologia",subject:"Endometriose e adenomiose"});
  const classifier={manifestHash:"manifest",deck:()=>({kind:"area" as const,reason:"path",link:{area:"Pediatria",subject:"Sem assunto"}}),card:()=>({kind:"subject" as const,reason:"tag",link:{area:"Pediatria",subject:"Asma na infância e adolescência"}})};
  await persistLargeDeckBatch({...job,destination:"already",classification:{mode:"auto",manifestHash:"manifest"}},parsed,new AbortController().signal,classifier);
  expect(M.decks.get("already")).toMatchObject({area:"Ginecologia",subject:"Endometriose e adenomiose"});
  expect([...M.cards.values()][0]).toMatchObject({deck_id:"already",area:"Pediatria",subject:"Asma na infância e adolescência"});
});

it("names distinct Anki subdecks by their leaf without merging their original paths",async()=>{
  const manual={...job,classification:{mode:"manual" as const}};
  const signal=new AbortController().signal;
  await persistLargeDeckBatch(manual,{...parsed,deck:"Medicina::Pediatria::Asma"},signal);
  await persistLargeDeckBatch(manual,{...parsed,deck:"Medicina::Pneumologia::Asma"},signal);
  expect(M.decks.size).toBe(2);
  expect(new Set([...M.decks.values()].map(d=>d.name))).toEqual(new Set(["Asma"]));
  expect(M.cards.size).toBe(2);
  const ids=[...M.decks.keys()];
  await persistLargeDeckBatch(manual,{...parsed,deck:"Medicina::Pediatria::Asma"},signal);
  expect([...M.decks.keys()]).toEqual(ids);
  expect(M.cards.size).toBe(2);
});
it("keeps the original title when importing a large ZIP or resuming a legacy job",async()=>{
  await persistLargeDeckBatch(job,parsed,new AbortController().signal);
  expect([...M.decks.values()][0].name).toBe("Med::Cardio");
});
it("preserves precise organized deck titles and stores explicit private Geral classification",async()=>{
  const {makeAnkiTaxonomyClassifier}=await import("@/lib/anki-taxonomy");
  const taxonomy={
    version:2 as const,manifestHash:"a".repeat(64),revision:1,
    areas:[{id:"ped",nome:"Pediatria",slug:"pediatria",grupo_navegacao:"x"}],
    assuntos:[{id:"asma",area_id:"ped",nome:"Asma na infância e adolescência",slug:"asma"}],
    aliases:[],legados:[],destinos:[],facetas:[{area:"Pediatria",assunto:"Asma na infância e adolescência",quantidade:2,canonico:true}]
  };
  const classifier=makeAnkiTaxonomyClassifier(taxonomy);
  const auto={...job,classification:{mode:"auto" as const,manifestHash:classifier.manifestHash}};
  const signal=new AbortController().signal;
  await persistLargeDeckBatch(auto,{...parsed,deck:"Caderno organizado v1::Pediatria::Asma na infância e adolescência::Asma clínica"},signal,classifier);
  await persistLargeDeckBatch(auto,{...parsed,deck:"Caderno organizado v1::Pediatria::Geral::Temas mistos"},signal,classifier);
  await persistLargeDeckBatch(auto,{...parsed,deck:"Caderno organizado v1::Geral::Geral::Miscelânea"},signal,classifier);
  expect([...M.decks.values()].map(d=>[d.name,d.area,d.subject])).toEqual([
    ["Asma clínica","Pediatria","Asma na infância e adolescência"],["Temas mistos","Pediatria","Geral"],["Miscelânea","Geral","Geral"]
  ]);
  expect([...M.cards.values()].map(d=>[d.area,d.subject])).toEqual([
    ["Pediatria","Asma na infância e adolescência"],["Pediatria","Geral"],["Geral","Geral"]
  ]);
});