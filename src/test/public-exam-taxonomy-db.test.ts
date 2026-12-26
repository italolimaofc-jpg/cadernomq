// @vitest-environment node
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll,beforeAll,expect,it } from "vitest";
const db=new PGlite();
const sql=readFileSync(new URL("../../drizzle/migrations/0063_public_exam_taxonomy.sql",import.meta.url),"utf8");
const labels=["SES DF Acesso direto","SES-DF Acesso direto","ENARE - Ano Adicional - Cardiologia","INTO R+ Cirurgia da Mão","REVALIDA INEP - 2022/1","Revalida UFMT","FEBRASGO TEGO","UFPE","Revalida / Residência",null];
beforeAll(async()=>{
 await db.exec(`
 CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
 CREATE SCHEMA auth; CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT '00000000-0000-0000-0000-000000000001'::uuid $$;
 CREATE TABLE public.public_questions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),created_at timestamptz DEFAULT now(),area text DEFAULT 'Geral',subject text DEFAULT 'Assunto',instituicao text,banca text,institution_filter text GENERATED ALWAYS AS(coalesce(instituicao,banca)) STORED,ano int,tipo text DEFAULT 'fechada',tag_keys text[] DEFAULT ARRAY[]::text[],statement text DEFAULT 'teste');
 CREATE TABLE public.user_answers(id uuid PRIMARY KEY,question_id uuid,user_id uuid,bank text,correct bool,detail jsonb);
 CREATE TABLE public.question_filter_meta(kind text,value text,parent text,n bigint,PRIMARY KEY(kind,value,parent));
 CREATE TABLE public.public_catalog_revision(singleton bool,generation uuid,revision bigint);
 INSERT INTO public.public_catalog_revision VALUES(true,gen_random_uuid(),1);
 CREATE FUNCTION public.public_tag_keys(labels text[]) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$ SELECT labels $$;
 CREATE FUNCTION public.public_question_status_matches(a public.user_answers,f jsonb) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT true $$;
 GRANT USAGE ON SCHEMA auth TO authenticated;
 GRANT SELECT ON public.public_questions, public.user_answers TO authenticated;
 `);
 for(const label of labels)await db.query("INSERT INTO public.public_questions(instituicao) VALUES($1)",[label]);
 const original=readFileSync(new URL("../../drizzle/migrations/0018_public_question_tags.sql",import.meta.url),"utf8");
 await db.exec(sql);
 await db.exec(original.slice(original.indexOf("CREATE OR REPLACE FUNCTION public.public_questions_page(")));
},30000);
afterAll(()=>db.close());
it("normalizes explicit metadata only and preserves original labels",async()=>{
 const rows=(await db.query("SELECT instituicao,modalidade,especialidade_prova,subtipo_prova,instituicao_original FROM public.public_questions")).rows as Record<string,unknown>[];
 const by=(x:string)=>rows.find(r=>r["instituicao_original"]===x);
 expect(by(labels[0]!)).toMatchObject({instituicao:"SES-DF",modalidade:"acesso_direto"});
 expect(by(labels[1]!)).toMatchObject({instituicao:"SES-DF",modalidade:"acesso_direto"});
 expect(by(labels[2]!)).toMatchObject({instituicao:"ENARE",modalidade:"r_mais",especialidade_prova:"Cardiologia",subtipo_prova:"ano_adicional"});
 expect(by(labels[3]!)).toMatchObject({instituicao:"INTO",modalidade:"r_mais",especialidade_prova:"Cirurgia da Mão",subtipo_prova:null});
 expect(by(labels[4]!)).toMatchObject({instituicao:"INEP",modalidade:"revalida"});
 expect(by(labels[5]!)).toMatchObject({instituicao:"UFMT",modalidade:"revalida"});
 expect(by(labels[6]!)).toMatchObject({instituicao:"FEBRASGO",modalidade:"titulo_especialista"});
 expect(by(labels[7]!)).toMatchObject({instituicao:"UFPE",modalidade:null});
 expect(by(labels[8]!)).toMatchObject({instituicao:"Revalida / Residência",modalidade:null});
 expect(rows).toHaveLength(labels.length);
});
it("applies exact OR filters and maintains facets and sync capability",async()=>{
 const filters=(m:string[])=>JSON.stringify({modalidade:m});
 for(const [m,n] of [[["r_mais"],2],[["r_mais:Cardiologia"],1],[["revalida","nao_identificada"],5]] as const){
 const result=await db.query<{n:number}>("SELECT count(*)::int AS n FROM public.public_questions q WHERE public.scale_question_matches(q,$1::jsonb)",[filters([...m])]);
 expect(result.rows[0]?.n).toBe(n);
 }
 const nav=await db.query<{v:unknown[]}>("SELECT public.public_question_navigation_index(auth.uid(),$1::jsonb) v",[filters(["r_mais:Cardiologia"])]); expect(nav.rows[0]?.v).toHaveLength(1);
 const page=await db.query<{v:{total:number}}>("SELECT public.public_questions_page($1::jsonb) v",[filters(["revalida"])]); expect(page.rows[0]?.v.total).toBe(2);
 const pick=await db.query<{v:string[]}>("SELECT public.simulado_pick_ids($1::jsonb,30,false) v",[filters(["r_mais"])]); expect(pick.rows[0]?.v).toHaveLength(2);
 const v=(await db.query<{v:Record<string,unknown>}>("SELECT public.public_catalog_version() v")).rows[0]?.v;
 expect(v).toMatchObject({delta:1,taxonomia:1});
 await db.query("INSERT INTO public.public_questions(instituicao,modalidade) VALUES('UFPE','graduacao')");
 expect((await db.query<{n:number}>("SELECT n::int FROM public.question_filter_meta WHERE kind='modalidade' AND value='graduacao'")).rows[0]?.n).toBe(1);
 const original=readFileSync(new URL("../../drizzle/migrations/0018_public_question_tags.sql",import.meta.url),"utf8");
 await db.exec(sql);
 await db.exec(original.slice(original.indexOf("CREATE OR REPLACE FUNCTION public.public_questions_page(")));
 expect((await db.query<{n:number}>("SELECT count(*)::int n FROM public.public_questions")).rows[0]?.n).toBe(11);
 expect((await db.query<{n:number}>("SELECT n::int FROM public.question_filter_meta WHERE kind='modalidade' AND value='graduacao'")).rows[0]?.n).toBe(1);
});