import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const db=new PGlite();
const N=Number(process.argv[2]||223079);
const ms=()=>performance.now();
async function measured(name,fn){const t=ms();const v=await fn();console.log(name,Math.round(ms()-t)+"ms");return v}
try{
await db.exec(`
 CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
 CREATE SCHEMA incidence_internal; CREATE SCHEMA caderno_taxonomia;
 CREATE TABLE incidence_internal.cache(key text);
 CREATE TABLE caderno_taxonomia.registro(singleton boolean);
 INSERT INTO caderno_taxonomia.registro VALUES(true);
 CREATE TABLE caderno_taxonomia.areas(id int,nome text);
 CREATE TABLE caderno_taxonomia.assuntos(id int,area_id int,nome text);
 CREATE TABLE caderno_taxonomia.aliases(area_anterior text,assunto_anterior text,assunto_id int);
 CREATE FUNCTION caderno_taxonomia.rotulos_para_busca(a text,s text) RETURNS TABLE(area text,assunto text) LANGUAGE sql STABLE AS $$SELECT a,s$$;
 CREATE FUNCTION public.proof_origin_tokens(text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$SELECT ARRAY[$1]$$;
 CREATE FUNCTION public.public_tag_key(text) RETURNS text LANGUAGE sql IMMUTABLE AS $$SELECT lower($1)$$;
 CREATE TABLE public.public_questions(
 id uuid PRIMARY KEY, area text NOT NULL,subject text NOT NULL, modalidade text,
 especialidade_prova text, institution_filter text, instituicao_original text, ano int,
 tags text[] NOT NULL,tag_keys text[] NOT NULL, tipo text,statement text,images text[],explanation text, options jsonb, answer text);
 CREATE TABLE public.daily_questions(day date PRIMARY KEY,question_id uuid NOT NULL,area text NOT NULL,subject text NOT NULL,statement text NOT NULL,source_options jsonb NOT NULL,options jsonb NOT NULL,correct text NOT NULL,explanation text NOT NULL);
 CREATE INDEX daily_questions_question_day_idx ON public.daily_questions(question_id,day DESC);
 CREATE FUNCTION incidence_internal.capture() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NULL; END $$;
 CREATE TRIGGER incidence_revision_insert AFTER INSERT ON public.public_questions FOR EACH STATEMENT EXECUTE FUNCTION incidence_internal.capture();
 CREATE TRIGGER incidence_revision_delete AFTER DELETE ON public.public_questions FOR EACH STATEMENT EXECUTE FUNCTION incidence_internal.capture();
 CREATE TRIGGER incidence_revision_update AFTER UPDATE ON public.public_questions FOR EACH STATEMENT EXECUTE FUNCTION incidence_internal.capture();
 CREATE TRIGGER incidence_revision_truncate AFTER TRUNCATE ON public.public_questions FOR EACH STATEMENT EXECUTE FUNCTION incidence_internal.capture();
`);
const daily=readFileSync("drizzle/migrations/0030_daily_question.sql","utf8");
await db.exec(daily.slice(daily.indexOf("CREATE FUNCTION public._daily_question_candidate"),daily.indexOf("CREATE FUNCTION public.get_daily_question")));
const canonical=readFileSync("drizzle/migrations/0084_public_taxonomy_incidence.sql","utf8");
await db.exec(canonical.slice(canonical.indexOf("CREATE OR REPLACE FUNCTION incidence_internal.compute"),canonical.indexOf("CREATE OR REPLACE FUNCTION incidence_internal.cached")));
await measured("seed",()=>db.exec(`
 INSERT INTO public.public_questions
 SELECT md5(g::text)::uuid,'Área '||((g%623)/11),'Assunto '||(g%623),
 CASE g%4 WHEN 0 THEN 'acesso_direto' WHEN 1 THEN 'r_mais' WHEN 2 THEN 'graduacao' END,
 CASE WHEN g%4=1 THEN 'Especialidade '||g%12 END,'Instituição '||g%81,'Prova '||g%81,2020+g%7,
 ARRAY['Tag '||(g%977),'Tag '||((g/11)%511),'Tag '||((g/17)%441)],
 ARRAY['tag '||(g%977),'tag '||((g/11)%511),'tag '||((g/17)%441)],
 'fechada', 'Questão de teste: '||repeat(md5(g::text),13),ARRAY[]::text[],repeat('Comentário demonstrativo ',10),
 '[{"letter":"A","text":"Opção A"},{"letter":"B","text":"Opção B"},{"letter":"C","text":"Opção C"}]'::jsonb,'A'
 FROM generate_series(1,${N}) g;
 ANALYZE public.public_questions;
`));
const read=async(sql)=>(await db.query(sql)).rows[0];
const legacyDaily=await measured("daily old (cold selection)",()=>read("SELECT (_daily_question_candidate('2026-12-30')).question_id id"));
const old=await measured("rank old (no cache)",()=>read("SELECT incidence_internal.compute('{\"kind\":\"rank\"}') v"));
await measured("install daily",()=>db.exec(readFileSync("drizzle/migrations/0086_daily_question_fast_seek.sql","utf8")));
await measured("install rank aggregate",()=>db.exec(readFileSync("drizzle/migrations/0087_incidence_general_summary.sql","utf8")));
const freshDaily=await measured("daily new (cold selection)",()=>read("SELECT (_daily_question_candidate('2026-12-30')).question_id id"));
assert.ok(legacyDaily.id);assert.ok(freshDaily.id);
const fresh=await measured("rank new (no cache)",()=>read("SELECT incidence_internal.compute('{\"kind\":\"rank\"}') v"));
assert.deepEqual(fresh.v,old.v);
await measured("rank new repeat",()=>read("SELECT incidence_internal.compute('{\"kind\":\"rank\"}') v"));
console.log("equivalence",JSON.stringify({questions:old.v.total,subjects:old.v.subjects,tagged:old.v.tagged,tagRows:(await read("SELECT count(*) n FROM incidence_internal.general_tag_counts")).n}));
await measured("bulk 800 metadata updates",()=>db.exec("UPDATE public.public_questions SET subject='Nova classificação' WHERE id IN (SELECT id FROM public.public_questions ORDER BY id LIMIT 800)"));
const after=await measured("rank after bulk",()=>read("SELECT incidence_internal.compute('{\"kind\":\"rank\"}') v"));
assert.deepEqual(after.v,(await read("SELECT incidence_internal.compute_scoped_legacy('{\"kind\":\"rank\"}') v")).v);
console.log("bulk equivalence OK");
}finally{await db.close()}
