// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, writeFileSync } from "node:fs";
import { it, expect } from "vitest";
import { importUuid } from "@/lib/large-flashcard-import";

const owner="10000000-0000-0000-0000-000000000001",other="20000000-0000-0000-0000-000000000002";
const sql=(name:string)=>readFileSync(new URL("../../drizzle/migrations/"+name,import.meta.url),"utf8");
const img="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/HMsAAAAASUVORK5CYII=";
it("transactional RPC confirms exact IDs, preserves histories and rolls back collisions",async()=>{
 const db=new PGlite();
 try{
  await db.exec("CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth; CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.uid',true),'')::uuid $$; GRANT USAGE ON SCHEMA auth TO authenticated;");
  await db.exec(sql("0008_create_flashcards_module.sql"));
  await db.exec("ALTER TABLE flashcard_decks ADD COLUMN is_public boolean NOT NULL DEFAULT false; ALTER TABLE flashcards ADD COLUMN image_annotation jsonb; ALTER TABLE flashcards ADD COLUMN image_side text NOT NULL DEFAULT 'back';");
  const faces=sql("0080_flashcard_faces.sql"); await db.exec(faces.slice(0,faces.indexOf("CREATE FUNCTION public.flashcard_photo"))+"COMMIT;");
  await db.exec(sql("0093_large_flashcard_import_batch.sql"));
  expect((await db.query("SELECT prosecdef FROM pg_proc WHERE oid='public.caderno_import_flashcards_batch(uuid,jsonb)'::regprocedure")).rows).toEqual([{prosecdef:false}]);
  expect((await db.query("SELECT has_function_privilege('anon','public.caderno_import_flashcards_batch(uuid,jsonb)','EXECUTE') AS allowed")).rows).toEqual([{allowed:false}]);
  const deck=await importUuid(["deck",owner]),deck2=await importUuid(["deck2",owner]),foreign=await importUuid(["deck",other]);
  const id=await importUuid(["card",owner,deck]),fresh=await importUuid(["fresh",owner,deck]),otherId=await importUuid(["card",other,foreign]);
  const rpc=(d:string,cards:unknown)=>db.query<{ids:string[]}>("SELECT public.caderno_import_flashcards_batch($1,$2::jsonb) AS ids",[d,JSON.stringify(cards)]);
  function card(id:string,d=deck,u=owner){return {id,deck_id:d,user_id:u,front:"Frente",back:"Verso",area:"Geral",subject:"Geral",tags:["tag"],difficulty:null,origin:"json",front_images:[img],back_images:[],image:null,image_side:"back"};}
  await db.exec("SET ROLE authenticated; SET request.uid='"+owner+"';");
  for(const d of [deck,deck2])await db.query("INSERT INTO flashcard_decks(id,user_id,name) VALUES($1,$2,'Deck')",[d,owner]);
  expect((await rpc(deck,[card(id)])).rows[0]?.ids).toEqual([id]);
  await db.query("UPDATE flashcards SET reps=9, mastery='dominado' WHERE id=$1",[id]);
  expect((await rpc(deck,[{...card(id),front:"Alterado",reps:1}])).rows[0]?.ids).toEqual([id]);
  expect((await db.query("SELECT front,reps,mastery,front_count FROM flashcards WHERE id=$1",[id])).rows).toEqual([{front:"Frente",reps:9,mastery:"dominado",front_count:1}]);
  await expect(rpc(deck2,[card(id,deck2),card(fresh,deck2)])).rejects.toThrow();
  expect((await db.query("SELECT id FROM flashcards WHERE id=$1",[fresh])).rows).toEqual([]);
  await expect(rpc(deck,[card(id),card(id)])).rejects.toThrow();
  await expect(rpc(deck,Array.from({length:51},()=>card(id)))).rejects.toThrow();
  await expect(rpc(deck,{cards:[]})).rejects.toThrow();
  await expect(rpc(deck,[card(fresh,deck,other)])).rejects.toThrow();
  await expect(rpc(deck,[{...card(fresh),front_images:["invalid"]}])).rejects.toThrow();
  expect((await db.query("SELECT id FROM flashcards WHERE id=$1",[fresh])).rows).toEqual([]);
  await db.exec("SET request.uid='"+other+"';");
  await db.query("INSERT INTO flashcard_decks(id,user_id,name) VALUES($1,$2,'Outro')",[foreign,other]);
  expect((await rpc(foreign,[card(otherId,foreign,other)])).rows[0]?.ids).toEqual([otherId]);
  await expect(rpc(deck,[card(fresh,deck,other)])).rejects.toThrow();
  await db.exec("SET request.uid='"+owner+"';");
  await expect(rpc(deck,[card(otherId),card(fresh)])).rejects.toThrow();
  expect((await db.query("SELECT id FROM flashcards WHERE id=$1",[fresh])).rows).toEqual([]);
  // Synthetic DB-only timings. The real network latency is not represented by PGlite.
  const oldSql="INSERT INTO flashcards (id,user_id,deck_id,front,back,area,subject,tags,difficulty,origin,front_images,back_images,image,image_side) SELECT id,user_id,deck_id,front,back,area,subject,tags,difficulty,origin,front_images,back_images,image,image_side FROM jsonb_to_recordset($1::jsonb) AS c(id uuid,user_id uuid,deck_id uuid,front text,back text,area text,subject text,tags text[],difficulty text,origin text,front_images text[],back_images text[],image text,image_side text) ON CONFLICT(id) DO NOTHING";
  const batchCount=20; const batchSize=50;
  const timings={legacy:0,rpc:0};
  for(const pattern of ["legacy","rpc"] as const){
    const batches=await Promise.all(Array.from({length:batchCount},(_,n)=>Promise.all(Array.from({length:batchSize},async(_,i)=>card(await importUuid([pattern,n,i]))))));
    const t=performance.now();
    for(const batch of batches){
      if(pattern==="legacy"){
        await db.query(oldSql,[JSON.stringify(batch)]);
        const ids=batch.map(c=>c.id);
        const checked=await db.query("SELECT id FROM flashcards WHERE id=ANY($1::uuid[]) AND user_id=$2 AND deck_id=$3",[ids,owner,deck]);
        expect(checked.rows).toHaveLength(batchSize);
      }else expect((await rpc(deck,batch)).rows[0]?.ids).toHaveLength(batchSize);
    }
    timings[pattern]=Math.round(performance.now()-t);
  }
  const report=JSON.stringify({syntheticCardsPerPath:batchCount*batchSize,legacyQueries:batchCount*2,rpcQueries:batchCount,dbOnlyMilliseconds:timings});
  const destination=process.env["CADERNO_IMPORT_RPC_BENCH_REPORT"];
  if(destination){
    // Real PNG data URI, deterministic noise (~256 KiB encoded). 12 cards
    // per request approximates a 3 MiB media-heavy import sub-batch.
    const sharp=(await import("sharp")).default;
    const pixels=Buffer.alloc(256*256*3);let rng=123456;
    for(let i=0;i<pixels.length;i++){rng=(Math.imul(rng,1664525)+1013904223)|0;pixels[i]=(rng>>>24)&255;}
    const png=await sharp(pixels,{raw:{width:256,height:256,channels:3}}).png().toBuffer();
    const uri="data:image/png;base64,"+png.toString("base64");
    const mediaTimings={legacy:0,rpc:0};
    for(const pattern of ["legacy","rpc"] as const){
      const batches=await Promise.all(Array.from({length:4},(_,n)=>Promise.all(Array.from({length:12},async(_,i)=>({...card(await importUuid(["media",pattern,n,i])),front_images:[uri]})))));
      const t=performance.now();
      for(const batch of batches){
        if(pattern==="legacy"){
          await db.query(oldSql,[JSON.stringify(batch)]);
          const result=await db.query("SELECT id FROM flashcards WHERE id=ANY($1::uuid[]) AND user_id=$2 AND deck_id=$3",[batch.map(c=>c.id),owner,deck]);
          expect(result.rows).toHaveLength(12);
        }else expect((await rpc(deck,batch)).rows[0]?.ids).toHaveLength(12);
      }
      mediaTimings[pattern]=Math.round(performance.now()-t);
    }
    writeFileSync(destination,JSON.stringify({...JSON.parse(report),mediaCardsPerPath:48,mediaPayloadPerBatch:uri.length*12,mediaDBOnlyMilliseconds:mediaTimings}));
  }
  await db.exec("RESET ROLE; SET ROLE anon; SET request.uid='';");
  await expect(rpc(deck,[card(fresh)])).rejects.toThrow();
 }finally{await db.close();}
},30_000);
