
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
