
// @vitest-environment node
import {beforeEach,expect,it,vi} from "vitest";
import {boundedCardWrites,runBoundedCardWrites,importUuid,persistLargeDeckBatch,type ImportJob} from "@/lib/large-flashcard-import";

const M=vi.hoisted(()=>({decks:new Map<string,any>(),paths:new Map<string,string[]>(),prepareCalls:0,cards:new Map<string,any>(),requests:[] as any[],owner:"u",readFailure:false,rpcMissing:true,rpcFailure:false,rpcWrong:false,rpcCalls:0}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{
  auth:{getSession:async()=>({data:{session:{user:{id:M.owner}}},error:null})},
  rpc:(name:string,args:any)=>({abortSignal:async()=>{
    if(name==="prepare_flashcard_deck_path"){
      M.prepareCalls++;
      if(!M.decks.has(args.p_deck_id))M.decks.set(args.p_deck_id,{id:args.p_deck_id,user_id:M.owner,name:args.p_name,area:args.p_area,subject:args.p_subject});
      if(!M.paths.has(args.p_deck_id))M.paths.set(args.p_deck_id,args.p_path);
      return {data:args.p_deck_id,error:null};
    }
    if(name!=="caderno_import_flashcards_batch")throw Error(name);
    M.rpcCalls++;
    if(M.rpcMissing)return {error:{code:"PGRST202"},data:null};
    for(const card of args.p_cards)if(!M.cards.has(card.id))M.cards.set(card.id,{...card});
    if(M.rpcFailure)return {error:{code:"FETCH"},data:null};
    return {error:null,data:M.rpcWrong?["other"]:args.p_cards.map((card:any)=>card.id)};
  }}),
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
beforeEach(()=>{M.decks.clear();M.paths.clear();M.prepareCalls=0;M.cards.clear();M.requests=[];M.owner="u";M.readFailure=false;M.rpcMissing=true;M.rpcFailure=false;M.rpcWrong=false;M.rpcCalls=0;});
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
it("persists full organized paths once per deck per import run without merging paths or changing card identities",async()=>{
 const manual={...job,classification:{mode:"manual" as const}};const signal=new AbortController().signal,prepared=new Map<string,string>();
 const a={...parsed,deck:"Caderno organizado v1::Pediatria::Asma::Avicena::Clínica::Asma"},b={...parsed,deck:"Caderno organizado v1::Pneumologia::Geral::Avicena::Clínica::[Caderno origem 42]::Asma"};
 await persistLargeDeckBatch(manual,a,signal,undefined,prepared);
 await persistLargeDeckBatch(manual,a,signal,undefined,prepared);
 await persistLargeDeckBatch(manual,b,signal,undefined,prepared);
 expect(M.prepareCalls).toBe(2);expect(M.paths.size).toBe(2);expect(M.cards.size).toBe(2);expect(M.decks.size).toBe(2);
 expect([...M.paths.values()]).toEqual([a.deck.split("::"),b.deck.split("::")]);
});

it("uses one RPC per card batch, with exact acknowledgement and no fallback after uncertain outcomes",async()=>{
  M.rpcMissing=false;M.rpcFailure=true;
  await expect(persistLargeDeckBatch(job,parsed,new AbortController().signal)).rejects.toThrow();
  expect(M.rpcCalls).toBe(1);expect(M.requests.filter(r=>r.table==="flashcards")).toHaveLength(0);
  const row=[...M.cards.values()][0];row.reps=8;
  M.rpcFailure=false;
  await expect(persistLargeDeckBatch(job,parsed,new AbortController().signal)).resolves.toBe(1);
  expect(M.cards.size).toBe(1);expect(row.reps).toBe(8);
  M.rpcWrong=true;
  await expect(persistLargeDeckBatch(job,parsed,new AbortController().signal)).rejects.toThrow();
  expect(M.requests.filter(r=>r.table==="flashcards")).toHaveLength(0);
});
it("keeps two RPCs in flight and drains both before rejecting; stable IDs on retry",async()=>{
  M.rpcMissing=false;M.rpcFailure=true;
  const cards=Array.from({length:100},(_,i)=>({...card,front:"Pergunta "+i}));
  await expect(persistLargeDeckBatch(job,{...parsed,cards},new AbortController().signal)).rejects.toThrow();
  expect(M.rpcCalls).toBe(2);expect(M.cards.size).toBe(100);
  const first=[...M.cards.values()][0];first.reps=12;
  M.rpcFailure=false;
  await expect(persistLargeDeckBatch(job,{...parsed,cards},new AbortController().signal)).resolves.toBe(100);
  expect(M.cards.size).toBe(100);expect(first.reps).toBe(12);
});
it("does not overlap an oversized singleton and bounds each parallel group",async()=>{
  const row={id:"id",user_id:"u",deck_id:"d",...card,origin:"json",front_images:[],back_images:[],image:null,image_side:"back"};
  const rows=[{...row,id:"1",front:"x".repeat(2*1024*1024)},
              {...row,id:"2",front:"x".repeat(5*1024*1024)},
              ...Array.from({length:101},(_,i)=>({...row,id:"s"+i}))];
  let active=0,peak=0;
  const sends:number[]=[];
  await expect(runBoundedCardWrites(rows,new AbortController().signal,async batch=>{
    active++;peak=Math.max(peak,active);
    if(batch[0]?.id==="2")expect(active).toBe(1);
    sends.push(batch.length);
    await new Promise(resolve=>setTimeout(resolve,2));active--;return batch.length;
  })).resolves.toBe(rows.length);
  expect(peak).toBe(2);expect(sends).toEqual([1,1,50,50,1]);
});
it("stops scheduling after failure or abort and waits for the already started pair",async()=>{
  const row={id:"id",user_id:"u",deck_id:"d",...card,origin:"json",front_images:[],back_images:[],image:null,image_side:"back"};
  const rows=Array.from({length:151},(_,i)=>({...row,id:String(i)}));
  let finish!:()=>void,complete=false,calls=0;
  const waiting=new Promise<void>(resolve=>{finish=resolve;});
  const p=runBoundedCardWrites(rows,new AbortController().signal,async()=>{
    const n=++calls;if(n===1)throw Error("uncertain");await waiting;complete=true;return 50;
  });
  const observed=p.catch(e=>e);
  await new Promise(resolve=>setTimeout(resolve,0));expect(calls).toBe(2);expect(complete).toBe(false);
  finish();expect((await observed).message).toBe("uncertain");expect(complete).toBe(true);expect(calls).toBe(2);
  const ac=new AbortController();let abortedCalls=0;
  await expect(runBoundedCardWrites(rows,ac.signal,async()=>{abortedCalls++;ac.abort();return 50;})).rejects.toThrow();
  expect(abortedCalls).toBe(2);
});
it("synthetic timing: same requests, bounded concurrency vs serial",async()=>{
  const row={id:"id",user_id:"u",deck_id:"d",...card,origin:"json",front_images:[],back_images:[],image:null,image_side:"back"};
  const rows=Array.from({length:400},(_,i)=>({...row,id:String(i)}));
  async function bench(concurrency:1|2){
    let count=0,peak=0,active=0;const start=performance.now();
    const confirmed=await runBoundedCardWrites(rows,new AbortController().signal,async batch=>{
      count++;active++;peak=Math.max(peak,active);await new Promise(resolve=>setTimeout(resolve,40));active--;return batch.length;
    },concurrency);
    return {concurrency,ms:Math.round(performance.now()-start),count,peak,confirmed};
  }
  const serial=await bench(1),parallel=await bench(2);
  console.log("synthetic 8 requests / 40 ms delay",JSON.stringify({serial,parallel}));
  expect(serial.count).toBe(8);expect(parallel.count).toBe(8);
  expect(parallel.peak).toBe(2);expect(parallel.confirmed).toBe(serial.confirmed);
});
