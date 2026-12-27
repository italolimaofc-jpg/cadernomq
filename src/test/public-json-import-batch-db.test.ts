import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, it } from "vitest";
const db = new PGlite();
const migration = (name: string) => readFileSync(new URL("../../drizzle/migrations/" + name, import.meta.url), "utf8");
type Row = { id: string; statement: string; options: unknown; answer: string };
const options = [{letter:"A",text:"sim"},{letter:"B",text:"não"}];
let rows: Row[];
const payload = (row: Row, incoming: Record<string,unknown>) => ({id:row.id,expected:{statement:row.statement,options:row.options,answer:row.answer},incoming});
const run = async (items: unknown[]) => (await db.query<{updated:number;unchanged:number}>("SELECT * FROM public.public_json_import_replace_batch_v1($1::jsonb)",[JSON.stringify(items)])).rows[0];
const revision = async () => Number((await db.query<{revision:string}>("SELECT revision FROM public.public_catalog_revision")).rows[0]!.revision);
beforeAll(async () => {
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE SCHEMA auth;
    CREATE TYPE public.app_role AS ENUM('admin','user');
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT '00000000-0000-0000-0000-000000000001'::uuid $$;
    CREATE FUNCTION public.has_role(uuid,public.app_role) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT current_setting('test.admin',true)='yes' $$;
    CREATE TABLE public.public_questions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),statement text NOT NULL,options jsonb NOT NULL,answer text NOT NULL,area text NOT NULL DEFAULT 'Geral',subject text NOT NULL DEFAULT 'Geral',explanation text,images text[] NOT NULL DEFAULT '{}',tags text[] NOT NULL DEFAULT '{}',instituicao text,banca text,ano int,modalidade text,especialidade_prova text,subtipo_prova text,image_presentation jsonb NOT NULL DEFAULT '{}',tipo text NOT NULL DEFAULT 'fechada');
    CREATE TABLE public.user_answers(question_id uuid REFERENCES public.public_questions(id),answer text);
    ALTER TABLE public.public_questions ENABLE ROW LEVEL SECURITY;
    CREATE POLICY read_questions ON public.public_questions FOR SELECT TO authenticated USING (true);
    CREATE POLICY admin_update ON public.public_questions FOR UPDATE TO authenticated USING (public.has_role(auth.uid(),'admin')) WITH CHECK(public.has_role(auth.uid(),'admin'));
    GRANT USAGE ON SCHEMA auth TO authenticated;
    GRANT SELECT, UPDATE ON public.public_questions TO authenticated;
    SET test.admin='yes';
  `);
  await db.exec(migration("0039_public_catalog_delta.sql"));
  await db.exec(migration("0064_public_json_import_replace_batch.sql"));
  rows=(await db.query<Row>("INSERT INTO public.public_questions(statement,options,answer,area,subject,explanation,images,tags,instituicao,ano,modalidade,especialidade_prova,subtipo_prova,image_presentation) SELECT 'Pergunta '||i,$1::jsonb,'A','Cardiologia','Asma','Comentário',ARRAY['foto.jpg'],ARRAY['tag'],'ENARE',2025,'r_mais','Cardiologia','ano_adicional','{\"zoom\":1}'::jsonb FROM generate_series(1,2000) i RETURNING id,statement,options,answer",[JSON.stringify(options)])).rows;
  await db.query("INSERT INTO public.user_answers VALUES($1,'A')",[rows[0]!.id]);
},30000);
afterAll(()=>db.close());
it("preserva comentários, imagens, apresentação, tags, taxonomia, IDs e histórico; pula gravação idêntica",async()=>{
  const r=rows[0]!;
  const before=await revision();
  await db.exec("SET ROLE authenticated");
  expect(await run([payload(r,{area:"Geral",explanation:"",images:[],tags:[],modalidade:null})])).toEqual({updated:0,unchanged:1});
  expect(await run([payload(r,{subject:"Asma revisada",images:["foto.jpg"]})])).toEqual({updated:1,unchanged:0});
  await db.exec("RESET ROLE");
  expect(await revision()).toBe(before+1);
  expect((await db.query("SELECT id,subject,explanation,images,tags,modalidade,especialidade_prova,image_presentation FROM public.public_questions WHERE id=$1",[r.id])).rows[0]).toMatchObject({id:r.id,subject:"Asma revisada",explanation:"Comentário",images:["foto.jpg"],tags:["tag"],modalidade:"r_mais",especialidade_prova:"Cardiologia",image_presentation:{zoom:1}});
  expect((await db.query("SELECT * FROM public.user_answers WHERE question_id=$1",[r.id])).rows).toHaveLength(1);
});
it("é atômico por lote e rejeita identidade divergente, IDs repetidos e não admins",async()=>{
  const [a,b]=rows;
  await db.exec("SET ROLE authenticated");
  await expect(run([payload(a!,{subject:"Não gravar"}),payload({...b!,answer:"B"},{subject:"Não gravar"})])).rejects.toMatchObject({code:"40001"});
  await expect(run([payload(a!,{}),payload(a!,{})])).rejects.toMatchObject({code:"22023"});
  await db.exec("SET test.admin='no'");
  await expect(run([payload(a!,{subject:"Não gravar"})])).rejects.toMatchObject({code:"42501"});
  await db.exec("RESET ROLE; SET test.admin='yes'");
  expect((await db.query("SELECT count(*)::int n FROM public.public_questions WHERE subject='Não gravar'")).rows[0]).toEqual({n:0});
});
it("processa 500, 1.000 e 2.000 em lotes, com uma revisão por lote e zero revisões para reenvio idêntico",async()=>{
  for(const n of [500,1000,2000]){
    const input=rows.slice(0,n).map(r=>payload(r,{subject:"Lote "+n}));
    const before=await revision(); let t=performance.now();
    await db.exec("SET ROLE authenticated");
    for(let i=0;i<n;i+=100) expect(await run(input.slice(i,i+100))).toEqual({updated:100,unchanged:0});
    const elapsed=performance.now()-t;
    await db.exec("RESET ROLE");
    expect(await revision()).toBe(before+n/100);
    expect((await db.query("SELECT count(*)::int AS count FROM catalog_sync.changes WHERE revision>$1",[before])).rows[0]).toEqual({count:n});
    t=performance.now();
    await db.exec("SET ROLE authenticated");
    for(let i=0;i<n;i+=100) expect(await run(input.slice(i,i+100))).toEqual({updated:0,unchanged:100});
    console.log(JSON.stringify({n,batchCalls:n/100,elapsedMs:Math.round(elapsed),sameMs:Math.round(performance.now()-t)}));
    await db.exec("RESET ROLE");
    expect(await revision()).toBe(before+n/100);
  }
},30000);


it("replaces discursive images in place, preserves model answer and does not erase existing images on an empty retry", async () => {
  const row = (await db.query<Row>("INSERT INTO public.public_questions(statement,options,answer,tipo,explanation) VALUES ('Discursive with image','[]'::jsonb,'','discursiva','Old model') RETURNING id,statement,options,answer")).rows[0]!;
  const images = ["data:image/png;base64,AA", "data:image/jpeg;base64,BB"];
  await db.exec("SET ROLE authenticated");
  expect(await run([payload(row, { images, explanation: "New model and comment" })])).toEqual({ updated: 1, unchanged: 0 });
  expect(await run([payload(row, { images: [], explanation: "" })])).toEqual({ updated: 0, unchanged: 1 });
  await db.exec("RESET ROLE");
  expect((await db.query("SELECT id,tipo,options,answer,images,explanation FROM public.public_questions WHERE id=$1", [row.id])).rows[0]).toMatchObject({
    id: row.id, tipo: "discursiva", options: [], answer: "", images, explanation: "New model and comment",
  });
});