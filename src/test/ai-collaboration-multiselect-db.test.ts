import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll,afterAll,expect,it } from "vitest";
const db=new PGlite();
const token="a".repeat(64),otherToken="b".repeat(64);
const hash=(value:string)=>createHash("sha256").update(value).digest("hex");
type Result={id?:string;reserved?:number;available?:number;questions?:{id:string;area:string;assunto:string}[];next_cursor?:string|null;subjects?:{subject:string;areas:string[];available:number}[]};
const call=async (fn:string,params:unknown[])=>(await db.query<{r:Result}>(`SELECT public.${fn}(${params.map((_,i)=>"$"+(i+1)).join(",")}) AS r`,params)).rows[0]!.r;
beforeAll(async()=>{
 await db.exec(`
 CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
 CREATE TYPE public.app_role AS ENUM('admin','user');
 CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT '00000000-0000-0000-0000-000000000001'::uuid $$;
 CREATE FUNCTION public.has_role(uuid,public.app_role) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT current_setting('test.admin',true)='yes' $$;
 CREATE TABLE public.public_questions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),statement text NOT NULL,options jsonb NOT NULL,answer text,area text NOT NULL,subject text NOT NULL,explanation text,images text[] NOT NULL DEFAULT '{}',image_presentation jsonb DEFAULT '{}',instituicao text,banca text,ano int,modalidade text,especialidade_prova text,tipo text NOT NULL DEFAULT 'fechada',created_by uuid DEFAULT gen_random_uuid(),tags text[] DEFAULT '{}');
 ALTER TABLE public.public_questions ENABLE ROW LEVEL SECURITY;
 GRANT USAGE ON SCHEMA auth TO authenticated;
 SET test.admin='yes';
 `);
 for(const n of ["0065_ai_collaboration.sql","0066_ai_collaboration_filters.sql","0067_ai_collaboration_admin_timeout.sql","0071_ai_collaboration_all_questions.sql","0078_ai_collaboration_multiselect.sql","0079_ai_collaboration_archive.sql"])await db.exec(readFileSync("drizzle/migrations/"+n,"utf8"));

 await db.exec(`
   INSERT INTO public.public_questions(statement,options,answer,area,subject)
   SELECT 'questão '||i,'[]'::jsonb,'A',
      CASE WHEN i<=32 THEN 'Pediatria' ELSE 'Cardiologia' END,
      CASE WHEN i<=32 THEN 'Asma' ELSE 'Arritmias' END
   FROM generate_series(1,64) i;
   INSERT INTO public.public_questions(statement,options,answer,area,subject)
   VALUES ('Outra área','[]'::jsonb,'A','Clínica','Asma'),
          ('Outro assunto','[]'::jsonb,'A','Cardiologia','Hipertensão');
 `);
},30000);
afterAll(()=>db.close());
it("filtra por múltiplas áreas e assuntos, exporta a reserva em páginas e respeita token/revogação",async()=>{
 await db.exec("SET ROLE authenticated; SET test.admin='no'");
 await expect(call("ai_collab_facets_multi",[[],[],"all","all","all"])).rejects.toMatchObject({code:"42501"});
 await db.exec("SET test.admin='yes'");
 const areas=["Pediatria","Cardiologia"], subjects=["Asma","Arritmias"];
 const scope=[areas,subjects,"all","all","all"];
 const facets=await call("ai_collab_facets_multi",scope);
 expect(facets.available).toBe(64);
 expect(facets.subjects).toContainEqual({subject:"Asma",areas:["Clínica","Pediatria"],available:32});
 await expect(call("ai_collab_facets_multi",[[null],[],"all","all","all"])).rejects.toMatchObject({code:"22023"});
 const grant=await call("ai_collab_create_multi",[hash(token),"Multi",...scope,null,24]);
 expect(grant.reserved).toBe(64);
 const old=await call("ai_collab_create_filtered",[hash(otherToken),"Legado","Clínica",null,"all","all","all",1,24]);
 expect(old.reserved).toBe(1);
 await db.exec("RESET ROLE; SET ROLE anon");
 const archive=await call("ai_collab_archive_page",[token,null,500]);expect(archive.questions).toHaveLength(64);expect(archive.next_cursor).toBeNull();expect(await call("ai_collab_archive_info",[token])).toMatchObject({remaining:64});await expect(call("ai_collab_archive_page",[token,null,501])).rejects.toMatchObject({code:"22023"});
 const first=await call("ai_collab_export_page",[token,null,50]);
 expect(first.questions).toHaveLength(50);
 const last=await call("ai_collab_export_page",[token,first.next_cursor,50]);
 expect(last.questions).toHaveLength(14);
 expect(last.next_cursor).toBeNull();
 const qs=[...(first.questions??[]),...(last.questions??[])];
 expect(new Set(qs.map(q=>q.id)).size).toBe(64);
 expect(qs.every(q=>areas.includes(q.area)&&subjects.includes(q.assunto))).toBe(true);
 const legacy=await call("ai_collab_export_page",[otherToken,null,50]);
 expect(legacy.questions?.map(q=>q.area)).toEqual(["Clínica"]);
 await expect(call("ai_collab_export_page",["invalid",null,50])).rejects.toMatchObject({code:"42501"});
 await expect(call("ai_collab_export_page",[token,null,51])).rejects.toMatchObject({code:"22023"});
 await db.exec("RESET ROLE");
 await db.query("UPDATE ai_collab.grants SET revoked_at=now() WHERE id=$1",[grant.id]);
 await db.exec("SET ROLE anon");
 await expect(call("ai_collab_export_page",[token,first.next_cursor,50])).rejects.toMatchObject({code:"42501"});
 await expect(call("ai_collab_archive_page",[token,null,500])).rejects.toMatchObject({code:"42501"});await expect(call("ai_collab_archive_info",[token])).rejects.toMatchObject({code:"42501"});
 await db.exec("RESET ROLE");
});
