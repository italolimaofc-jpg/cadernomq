// @vitest-environment node
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { beforeAll,afterAll,expect,it } from "vitest";
const db=new PGlite({extensions:{pg_trgm}});
const uid="00000000-0000-4000-8000-000000000001";
const origin="SES-PE 2024.I Grupo 01";
const args=["SES-PE",2024,"acesso_direto",origin,"Clínica"];
const read=async (sql:string,params:unknown[]=[]) => (await db.query<any>(sql,params)).rows[0]?.v;
beforeAll(async()=>{
 await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth; CREATE SCHEMA extensions; CREATE SCHEMA storage; GRANT USAGE ON SCHEMA auth TO authenticated;
 CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,raw_user_meta_data jsonb); CREATE TABLE storage.objects(name text,bucket_id text);
 CREATE FUNCTION storage.foldername(text) RETURNS text[] LANGUAGE sql AS $$ SELECT string_to_array($1,'/') $$;
 CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid',true),'')::uuid $$;`);
 for(const n of ["0000_profiles_and_questions","0001_add_area","0002_question_images","0004_difficulty_highlights","0005_public_bank_roles_answers","0006_public_instituicao_tipo","0007_detailed_answers_vf","0012_question_bank_scale","0014_indexed_bank_filter_path","0018_public_question_tags","0021_question_notebooks","0027_notebook_bulk_questions","0039_public_catalog_delta","0063_public_exam_taxonomy","0074_public_exam_incidence","0075_incidence_performance"]) await db.exec(readFileSync(`drizzle/migrations/${n}.sql`,"utf8"));
 await db.query("INSERT INTO auth.users(id,email) VALUES($1,'fixture@example.org')",[uid]);
 await db.query(`INSERT INTO public.public_questions(created_by,area,subject,statement,answer,tipo,instituicao,ano,modalidade,instituicao_original,tags) VALUES
 ($1,'Clínica','Asma','A','A','fechada','SES-PE',2024,'acesso_direto','SES-PE 2024.I Grupo 01; SES-PE 2024.II Grupo 01',ARRAY['DRGE','drge','Terapia']),
 ($1,'Clínica','Asma','B','A','fechada','SES-PE',2024,'acesso_direto','SES-PE 2024.I Grupo 01',ARRAY['Drge','Terapia']),
 ($1,'Clínica','Asma','C','A','fechada','SES-PE',2024,'acesso_direto','SES-PE 2024.II Grupo 01',ARRAY['Outro']),
 ($1,'Clínica','Sono','D','A','fechada','SES-PE',2024,'acesso_direto','SES-PE 2024.I Grupo 01','{}'),
 ($1,'Clínica','Asma','E','A','fechada','SES-PE',2024,'r_mais','SES-PE 2024.I Grupo 01',ARRAY['R+']),
 ($1,'Pediatria','Asma','F','A','fechada','UFPE',2024,'graduacao','UFPE',ARRAY['asma'])`,[uid]);
 await db.query("SELECT set_config('test.uid',$1,false)",[uid]); await db.exec("SET ROLE authenticated");
},30000);
afterAll(()=>db.close());
it("separa área/assunto, caderno exato, modalidade e tags duplicadas/empatadas",async()=>{
 const all=await read("SELECT public.public_incidence_rank() v");expect(all).toMatchObject({total:6,subjects:3,tagged:5});
 const rank=await read("SELECT public.public_incidence_rank($1,$2,$3,$4,$5) v",args);expect(rank).toMatchObject({total:3,subjects:2,tagged:2,rows:[{subject:"Asma",total:2,topTag:"DRGE",tagTotal:2,ties:2},{subject:"Sono",total:1,topTag:null,ties:0}]});
 const tags=await read("SELECT public.public_incidence_tags($1,$2,$3,$4,$5,$6,$7) v",["Clínica","Asma",...args]);expect(tags).toMatchObject({total:2,tagCount:2,tags:[{key:"drge",total:2},{key:"terapia",total:2}]});
 const next=await read("SELECT public.public_incidence_rank($1,$2,$3,$4,$5,1,1) v",args);expect(next.rows).toHaveLength(1);expect(next.rows[0].subject).toBe("Sono");
 const opts=await read("SELECT public.public_incidence_options($1,$2,$3) v",args.slice(0,3));expect(opts.origins).toEqual([origin,"SES-PE 2024.II Grupo 01"]);
 const f=JSON.stringify({area:["Clínica"],subject:["Asma"],banca:["SES-PE"],ano:["2024"],modalidade:["acesso_direto"],origem:origin});
 expect((await read("SELECT public.public_questions_page($1::jsonb) v",[f])).total).toBe(2);
 expect(await read("SELECT public.public_question_navigation_index(auth.uid(),$1::jsonb) v",[f])).toHaveLength(2);
 expect(await read("SELECT public.simulado_pick_ids($1::jsonb,30,false) v",[f])).toHaveLength(2);
 const candidates=await db.query("SELECT id FROM public.notebook_batch_candidates(auth.uid(),NULL,false,$1::jsonb)",[JSON.stringify({banks:["public"],areas:["Clínica"],subjects:["Asma"],institutions:["SES-PE"],years:["2024"],modalidade:["acesso_direto"],origem:origin})]);expect(candidates.rows).toHaveLength(2);
});
it("mantém revisão de incidência após editar comentário e muda quando tags ou taxonomia mudam",async()=>{
 const before=await read("SELECT public.public_incidence_rank() v");
 const rev=await read("SELECT public.public_incidence_version() v");
 expect(before.incidenceRevision).toBe(rev.revisao);expect(before.incidenceGeneration).toBe(rev.geracao);
 await db.exec("RESET ROLE");
 await db.query("UPDATE public.public_questions SET explanation='Revisado' WHERE statement='A'");
 await db.exec("SET ROLE authenticated");
 const comments=await read("SELECT public.public_incidence_rank() v");
 expect(comments.revision).not.toBe(before.revision);
 expect(comments.incidenceRevision).toBe(before.incidenceRevision);
 expect(comments.rows).toEqual(before.rows);
 await db.exec("RESET ROLE");
 await db.query("UPDATE public.public_questions SET tags=ARRAY['Novo assunto'] WHERE statement='A'");
 await db.exec("SET ROLE authenticated");
 const changed=await read("SELECT public.public_incidence_rank() v");
 expect(changed.incidenceRevision).not.toBe(before.incidenceRevision);
 expect(changed.total).toBe(before.total);
 await db.exec("RESET ROLE");
 await db.query("UPDATE public.public_questions SET tags=ARRAY['DRGE','drge','Terapia'] WHERE statement='A'");
 await db.query("UPDATE public.public_questions SET especialidade_prova='Cardiologia' WHERE statement='E'");
 await db.exec("SET ROLE authenticated");
 const specific=await read("SELECT public.public_incidence_rank('SES-PE',2024,'r_mais:Cardiologia') v");
 expect(specific.total).toBe(1);
 const modeOptions=await read("SELECT public.public_incidence_options('SES-PE',2024,'r_mais:Cardiologia') v");
 expect(modeOptions.origins).toEqual([origin]);
 expect(await read("SELECT public.public_incidence_rank('SES-PE',2024,'r_mais') v")).toMatchObject({total:1});
 await expect(db.query("SELECT * FROM incidence_internal.revision")).rejects.toMatchObject({code:"42501"});
});
it("invalida cache por revisão após inserir e bloqueia acesso anônimo e acesso ao cache",async()=>{
 const before=await read("SELECT public.public_incidence_rank() v");await expect(db.query("SELECT * FROM incidence_internal.cache")).rejects.toMatchObject({code:"42501"});await db.exec("RESET ROLE");
 await db.query("INSERT INTO public.public_questions(created_by,area,subject,statement,answer,instituicao,ano,tipo) VALUES($1,'Clínica','Asma','G','A','UFPE',2024,'fechada')",[uid]);await db.exec("SET ROLE authenticated");
 const after=await read("SELECT public.public_incidence_rank() v");expect(after.total).toBe(before.total+1);expect(after.revision).not.toBe(before.revision);expect(after.incidenceRevision).not.toBe(before.incidenceRevision);
 await db.exec("RESET ROLE; SET ROLE anon");await expect(db.query("SELECT public.public_incidence_rank()")).rejects.toMatchObject({code:"42501"});await db.exec("RESET ROLE; SET ROLE authenticated");await db.query("SELECT set_config('test.uid','',false)");await expect(db.query("SELECT public.public_incidence_rank()")).rejects.toMatchObject({code:"42501"});
});
it("rollback específico e reaplicação preservam questões e semântica",async()=>{
 await db.exec("RESET ROLE");
 await db.query("SELECT set_config('test.uid',$1,false)",[uid]);
 const count=await read("SELECT count(*)::int v FROM public.public_questions");
 await db.exec(readFileSync("drizzle/rollback/0075_incidence_performance.sql","utf8"));
 expect(await read("SELECT count(*)::int v FROM public.public_questions")).toBe(count);
 await db.exec("SET ROLE authenticated");
 expect((await read("SELECT public.public_incidence_rank() v")).total).toBe(count);
 await db.exec("RESET ROLE");
 await db.exec(readFileSync("drizzle/migrations/0075_incidence_performance.sql","utf8"));
 await db.exec("SET ROLE authenticated");
 expect((await read("SELECT public.public_incidence_rank() v")).total).toBe(count);
});
