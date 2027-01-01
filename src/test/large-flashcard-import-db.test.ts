
// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { it, expect } from "vitest";
import { importUuid } from "@/lib/large-flashcard-import";
const owner="10000000-0000-0000-0000-000000000001",other="20000000-0000-0000-0000-000000000002";
const sql=(name:string)=>readFileSync(new URL("../../drizzle/migrations/"+name,import.meta.url),"utf8");
it("real database RLS and media trigger: retries never replace existing history",async()=>{
  const db=new PGlite();
  try{
    await db.exec("CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth; CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT current_setting('request.uid',true)::uuid $$; GRANT USAGE ON SCHEMA auth TO authenticated;");
    await db.exec(sql("0008_create_flashcards_module.sql"));
    await db.exec("ALTER TABLE flashcard_decks ADD COLUMN is_public boolean NOT NULL DEFAULT false; ALTER TABLE flashcards ADD COLUMN image_annotation jsonb; ALTER TABLE flashcards ADD COLUMN image_side text NOT NULL DEFAULT 'back';");
    const faces=sql("0080_flashcard_faces.sql");
    await db.exec(faces.slice(0,faces.indexOf("CREATE FUNCTION public.flashcard_photo"))+"COMMIT;");
    await db.exec("SET ROLE authenticated; SET request.uid='"+owner+"';");
    const deck=await importUuid(["deck",owner]),id=await importUuid(["card",owner,deck]);
    await db.query("INSERT INTO flashcard_decks(id,user_id,name,area,subject,is_public) VALUES($1,$2,'Med','Geral','Geral',false) ON CONFLICT(id) DO NOTHING",[deck,owner]);
    const img="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/HMsAAAAASUVORK5CYII=";
    const insert=()=>db.query("INSERT INTO flashcards(id,user_id,deck_id,front,back,front_images,back_images,origin) VALUES($1,$2,$3,'Pergunta','Resposta',ARRAY[$4::text],'{}','json') ON CONFLICT(id) DO NOTHING",[id,owner,deck,img]);
    await insert();
    await db.query("UPDATE flashcards SET reps=9, mastery='dominado' WHERE id=$1",[id]);
    await insert();
    const result=await db.query<{id:string;reps:number;front_count:number}>("SELECT id,reps,front_count FROM flashcards WHERE id=$1 AND user_id=$2 AND deck_id=$3",[id,owner,deck]);
    expect(result.rows).toEqual([{id,reps:9,front_count:1}]);
    await db.exec("SET request.uid='"+other+"';");
    expect((await db.query("SELECT id FROM flashcards WHERE id=$1",[id])).rows).toEqual([]);
    await expect(insert()).rejects.toThrow();
  }finally{await db.close();}
},30_000);
