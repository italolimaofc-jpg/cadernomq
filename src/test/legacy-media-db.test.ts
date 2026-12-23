// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { beforeAll, afterAll, describe, expect, it } from "vitest";

const id=(n:number)=>"fea00000-0000-4000-8000-"+String(n).padStart(12,"0");
const A=id(1),B=id(2),C=id(3);
const path=(n:number)=>A+"/"+id(n)+".png";
let db:PGlite;
const migrate=async(tag:string)=>{const sql=await readFile(new URL(`../../drizzle/migrations/${tag}.sql`,import.meta.url),"utf8");try{return await db.exec(sql)}catch(e){const err=e as {position?:string;query?:string;internalPosition?:string;internalQuery?:string;where?:string};const pos=Number(err.position??err.internalPosition??0);const src=err.query??err.internalQuery??sql;console.error(tag,pos,src.slice(Math.max(0,pos-200),pos+200),err.where);throw e}};
const read=async<T>(query:string,args:unknown[]=[]):Promise<T>=>Object.values((await db.query(query,args)).rows[0]??{})[0] as T;
const login=async(u:string|null)=>{await db.exec("RESET ROLE");await read("SELECT set_config('test.uid',$1,false)",[u??""]);await db.exec("SET ROLE "+(u?"authenticated":"anon"));};
const register=(n:number)=>read<string>("SELECT public.caderno_media_register($1)",[path(n)]);
const mediaId=(url:string)=>url.split("/").at(-1)!;
const html=(url:string)=>'<p>Resumo</p><img src="'+url+'">';
const resolve=async(url:string)=>{await db.exec("RESET ROLE; SET ROLE service_role;");const value=await read<string|null>("SELECT public.caderno_media_delivery($1)",[mediaId(url)]);await db.exec("RESET ROLE");return value;};

beforeAll(async()=>{
 db=new PGlite();
 await db.exec(`
 CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role;
 CREATE SCHEMA auth;CREATE TABLE auth.users(id uuid PRIMARY KEY);GRANT USAGE ON SCHEMA auth TO anon,authenticated;
 CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid',true),'')::uuid $$;
 CREATE SCHEMA storage;GRANT USAGE ON SCHEMA storage TO authenticated;
 CREATE TABLE storage.objects(bucket_id text,name text,metadata jsonb);
 ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;GRANT SELECT,INSERT,DELETE ON storage.objects TO authenticated;
 CREATE FUNCTION storage.foldername(name text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$ SELECT (string_to_array(name,'/'))[1:cardinality(string_to_array(name,'/'))-1] $$;
 CREATE POLICY "qimg own delete" ON storage.objects FOR DELETE TO authenticated USING(bucket_id='question-images' AND (storage.foldername(name))[1]=auth.uid()::text);
 CREATE TABLE storage.buckets(id text PRIMARY KEY,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
 INSERT INTO storage.buckets VALUES('question-images','question-images',false,10485760,null);
 CREATE TABLE public.profiles(id uuid PRIMARY KEY,display_name text);
 CREATE TABLE public.public_questions(id uuid PRIMARY KEY,created_by uuid,area text,subject text,statement text,options jsonb,answer text,explanation text,images text[],tipo text);
 CREATE TABLE public.questions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid,area text,subject text,statement text,options jsonb,answer text,explanation text,images text[],source text);
 CREATE TABLE public.user_answers(id uuid PRIMARY KEY,user_id uuid,question_id uuid,bank text,selected text,correct boolean,answered_at timestamptz);
 CREATE TABLE public.notebook_publications(id uuid PRIMARY KEY,owner_id uuid,title text,cover_mime text,published_at timestamptz);
 CREATE TABLE public.notebook_publication_questions(publication_id uuid);
 `);
 for(const tag of ["0008_create_flashcards_module","0010_flashcard_image_side","0015_summaries","0016_community_decks_duplicates","0024_image_flashcard_decks","0025_multiple_flashcard_deck_images","0029_study_kits","0034_study_kit_shared_images","0036_private_study_groups"]) await migrate(tag);
 await db.query("INSERT INTO auth.users VALUES($1),($2),($3)",[A,B,C]);
 await db.query("INSERT INTO profiles VALUES($1,'Ana'),($2,'Beto'),($3,'Caio')",[A,B,C]);
 for(const n of [10,11,12,13,14,15,16])await db.query("INSERT INTO storage.objects VALUES('question-images',$1,'{\"mimetype\":\"image/png\"}')",[path(n)]);
 await migrate("0048_revocable_media_links");
 await migrate("0049_media_copy_grants");
 await migrate("0050_media_share_validation");
 await migrate("0051_legacy_media_migration");
 await migrate("0052_legacy_media_job");
 await migrate("0053_approved_shared_legacy_media");
 await db.exec("ALTER TABLE public.questions ADD COLUMN note text; CREATE TABLE public.other_reference(id uuid PRIMARY KEY, body text);");
},30000);
afterAll(async()=>{await db?.close()});

const origin="https://legacy.example.com";
const legacy=(n:number)=>origin+"/storage/v1/object/sign/question-images/"+path(n)+"?token=abc.def-ghi.jkl";
const hash="a".repeat(64);
const insertObject=async(n:number,size=12)=>db.query("INSERT INTO storage.objects VALUES('question-images',$1,$2::jsonb)",[path(n),JSON.stringify({mimetype:"image/png",size})]);
const plan=async()=>{await db.exec("RESET ROLE;SET ROLE service_role");const p=await read<{counts:Record<string,number>;missing_objects:number;eligible:{path:string;refs:{table:string;id:string;count:number}[]}[]}>("SELECT public.caderno_media_legacy_plan($1)",[origin]);await db.exec("RESET ROLE");return p;};
const reserve=async(n:number,dest:number)=>{await db.exec("RESET ROLE;SET ROLE service_role");try{return await read<boolean>("SELECT public.caderno_media_legacy_reserve($1,$2,$3)",[path(n),path(dest),hash]);}finally{await db.exec("RESET ROLE")}};
const commit=async(n:number,dest:number,refs:unknown)=>{await db.exec("RESET ROLE;SET ROLE service_role");try{return await read<{status:string;rows:number}>("SELECT public.caderno_media_legacy_commit($1,$2,$3,$4,$5::jsonb)",[origin,path(n),path(dest),hash,JSON.stringify(refs)]);}finally{await db.exec("RESET ROLE")}};
const summary=async(u:string,n:number,body=html(legacy(n)))=>read<string>("INSERT INTO summaries(user_id,title,area,subject,content,is_public) VALUES($1,'Resumo','Cardio','ECG',$2,false) RETURNING id",[u,body]);
describe("migração de mídia legada",()=>{
 it("somente serviço pode planejar ou aplicar; plano não muda conteúdo",async()=>{
  await login(A);await expect(read("SELECT public.caderno_media_legacy_plan($1)",[origin])).rejects.toThrow();
  await expect(read("SELECT public.caderno_media_legacy_commit($1,$2,$3,$4,'[]'::jsonb)",[origin,path(10),path(11),hash])).rejects.toThrow();
  await db.exec("RESET ROLE");await insertObject(20);await reserve(20,21);await insertObject(21);
  const s=await summary(A,20);
  const p=await plan();expect(p.eligible.find(x=>x.path===path(20))?.refs).toEqual([{table:"summaries",id:s,count:1}]);
  expect(await read("SELECT content FROM summaries WHERE id=$1",[s])).toBe(html(legacy(20)));
  expect(await read("SELECT count(*)::int FROM caderno_media_internal.assets")).toBe(0);
  await login(A);expect(await read("SELECT public.caderno_media_legacy_read($1)",[path(21)])).toBe(false);
  expect(await read("SELECT public.caderno_media_can_delete($1)",[path(21)])).toBe(false);
  await expect(register(21)).rejects.toThrow();await db.exec("RESET ROLE");
 });
 it("bloqueia referências de outras contas, campos não rastreados, URL de fora e edições revogadas",async()=>{
  await insertObject(22);await summary(B,22);
  await insertObject(23);await summary(A,23);await db.query("INSERT INTO other_reference VALUES($1,$2)",[id(77),legacy(23)]);
  await insertObject(24);await summary(A,24,html(legacy(24).replace(origin,"https://another.example.com")));
  await insertObject(25);await summary(A,25,html(legacy(25)+"&extra=1"));
  const p=await plan();
  expect(p.counts['foreign_or_inactive_reference']).toBe(1);
  expect(p.counts['unsupported_reference']).toBe(3);
  expect(p.eligible.some(x=>[22,23,24,25].some(n=>x.path===path(n)))).toBe(false);
 });
 it("substitui links exatos em HTML, texto, array e JSON; valida registro; mantém original e torna retry idempotente",async()=>{
  const s=await read<string>("SELECT id FROM summaries WHERE content=$1",[html(legacy(20))]);
  const q=id(110);await db.query("INSERT INTO public_questions(id,created_by,statement,options,images) VALUES($1,$2,$3,$4::jsonb,$5)",[q,A,"texto "+legacy(20),JSON.stringify([{text:legacy(20)}]),[legacy(20),"https://example.com/f.png"]]);
  const p=await plan(),refs=p.eligible.find(x=>x.path===path(20))!.refs;
  expect(refs).toHaveLength(2);
  expect(await commit(20,21,refs)).toEqual({status:"committed",rows:2});
  const url=await read<string>("SELECT origin||'/api/media/'||id FROM caderno_media_internal.assets WHERE object_path=$1",[path(21)]);
  expect(await read("SELECT content FROM summaries WHERE id=$1",[s])).toBe(html(url));
  const row=(await db.query("SELECT statement,options,images FROM public_questions WHERE id=$1",[q])).rows[0];
  expect(row).toEqual({statement:"texto "+url,options:[{text:url}],images:[url,"https://example.com/f.png"]});
  expect(await resolve(url)).toBe(path(21));
  expect(await read("SELECT count(*)::int FROM storage.objects WHERE name=$1",[path(20)])).toBe(1);
  expect(await commit(20,21,refs)).toEqual({status:"already_committed",rows:2});
  await db.query("DELETE FROM summaries WHERE id=$1",[s]);await db.query("DELETE FROM public_questions WHERE id=$1",[q]);
  expect(await resolve(url)).toBeNull();
 });
 it("mudança concorrente e tamanho divergente não alteram nenhum registro nem criam ativo",async()=>{
  await insertObject(30);await reserve(30,31);await insertObject(31,13);
  const s=await summary(A,30);const p=await plan();const refs=p.eligible.find(x=>x.path===path(30))!.refs;
  await expect(commit(30,31,refs)).rejects.toThrow("metadados divergentes");
  await db.query("UPDATE summaries SET content=$1 WHERE id=$2",[html(legacy(30))+html(legacy(30)),s]);
  await db.query("UPDATE storage.objects SET metadata=$1::jsonb WHERE name=$2",[JSON.stringify({mimetype:"image/png",size:12}),path(31)]);
  await expect(commit(30,31,refs)).rejects.toThrow("Vínculo alterado");
  expect(await read("SELECT count(*)::int FROM caderno_media_internal.assets WHERE object_path=$1",[path(31)])).toBe(0);
  expect(await read("SELECT content FROM summaries WHERE id=$1",[s])).toBe(html(legacy(30))+html(legacy(30)));
 });
});

describe("executor temporário com manifesto fechado",()=>{
 const jobOrigin="https://jobs.example.com";
 const tokenHash="b".repeat(64),nextHash="c".repeat(64);
 const joblink=(n:number)=>legacy(n).replace(origin,jobOrigin);
 async function service<T>(sql:string,args:unknown[]=[]):Promise<T>{
  await db.exec("RESET ROLE;SET ROLE service_role");
  try{return await read<T>(sql,args)}finally{await db.exec("RESET ROLE")}
 }
 it("autoriza um manifesto, reserva uma imagem e fecha após recibo íntegro",async()=>{
  await insertObject(40);await summary(A,40,html(joblink(40)));
  await login(A);await expect(read("SELECT public.caderno_media_job_claim($1)",[tokenHash])).rejects.toThrow();await db.exec("RESET ROLE");
  await expect(service("SELECT caderno_media_internal.start_legacy_job($1,$2,1)",[jobOrigin,tokenHash])).rejects.toThrow();
  const job=await read<{count:number;job_id:string}>("SELECT caderno_media_internal.start_legacy_job($1,$2,1)",[jobOrigin,tokenHash]);expect(job.count).toBe(1);
  expect(await service("SELECT public.caderno_media_job_claim($1)",["d".repeat(64)])).toBeNull();
  const item=await service<{status:string;item:string;lease:string;path:string;destination:string;refs:unknown[]}>("SELECT public.caderno_media_job_claim($1)",[tokenHash]);
  expect(item.status).toBe("claimed");expect(item.path).toBe(path(40));
  expect(await service("SELECT public.caderno_media_job_claim($1)",[tokenHash])).toEqual({status:"busy"});
  expect(await service("SELECT public.caderno_media_job_digest($1,$2,$3,$4)",[tokenHash,item.item,id(999),hash])).toBe(false);
  expect(await service("SELECT public.caderno_media_job_digest($1,$2,$3,$4)",[tokenHash,item.item,item.lease,hash])).toBe(true);
  expect(await service("SELECT public.caderno_media_legacy_reserve($1,$2,$3)",[item.path,item.destination,hash])).toBe(true);
  await db.query("INSERT INTO storage.objects VALUES('question-images',$1,$2::jsonb)",[item.destination,JSON.stringify({mimetype:"image/png",size:12})]);
  expect(await service("SELECT public.caderno_media_legacy_commit($1,$2,$3,$4,$5::jsonb)",[jobOrigin,item.path,item.destination,hash,JSON.stringify(item.refs)])).toEqual({status:"committed",rows:1});
  expect(await service("SELECT public.caderno_media_job_finish($1,$2,$3,'ok')",[tokenHash,item.item,item.lease])).toEqual({status:"done",completed:1,remaining:0});
  expect(await service("SELECT public.caderno_media_job_claim($1)",[tokenHash])).toEqual({status:"done"});
  expect(await read("SELECT count(*)::int FROM storage.objects WHERE name=$1",[path(40)])).toBe(1);
 });
 it("pausa se não houver recibo, nunca permite simular sucesso",async()=>{
  await insertObject(41);await summary(A,41,html(joblink(41)));
  const job=await read<{count:number}>("SELECT caderno_media_internal.start_legacy_job($1,$2,1)",[jobOrigin,nextHash]);expect(job.count).toBe(1);
  const item=await service<{item:string;lease:string}>("SELECT public.caderno_media_job_claim($1)",[nextHash]);
  expect(await service("SELECT public.caderno_media_job_finish($1,$2,$3,'ok')",[nextHash,item.item,item.lease])).toEqual({status:"paused",completed:0,remaining:1});
  expect(await service("SELECT public.caderno_media_job_claim($1)",[nextHash])).toEqual({status:"paused"});
 });
});

describe("migração autorizada entre contas",()=>{
 it("exige manifesto exato e concessão limitada à conta já vinculada",async()=>{
  await db.exec("RESET ROLE");
  const targetOrigin="https://shared.example.com";
  const sharedLink=legacy(60).replace(origin,targetOrigin);
  const token="e".repeat(64);
  await insertObject(60);
  const original=await summary(A,60,html(sharedLink)), copy=await summary(B,60,html(sharedLink));
  const fingerprint=await read<string>("SELECT encode(sha256(convert_to(caderno_media_internal.shared_legacy_manifest($1,$2)::text,'UTF8')),'hex')",[targetOrigin,A]);
  await login(A);await expect(read("SELECT caderno_media_internal.start_shared_legacy_job($1,$2,$3,$4,1)",[targetOrigin,A,token,fingerprint])).rejects.toThrow();await db.exec("RESET ROLE");
  await expect(read("SELECT caderno_media_internal.start_shared_legacy_job($1,$2,$3,$4,1)",[targetOrigin,A,token,hash])).rejects.toThrow("Manifesto mudou");
  expect(await read<{count:number}>("SELECT caderno_media_internal.start_shared_legacy_job($1,$2,$3,$4,1)",[targetOrigin,A,token,fingerprint])).toMatchObject({count:1});
  await db.exec("SET ROLE service_role");
  const item=await read<{item:string;lease:string;path:string;destination:string;refs: {table:string;id:string;count:number;owner:string}[]}>("SELECT public.caderno_media_job_claim($1)",[token]);
  expect(item.refs).toHaveLength(2);
  expect(await read("SELECT public.caderno_media_job_digest($1,$2,$3,$4)",[token,item.item,item.lease,hash])).toBe(true);
  expect(await read("SELECT public.caderno_media_legacy_reserve($1,$2,$3)",[item.path,item.destination,hash])).toBe(true);
  await db.exec("RESET ROLE");await db.query("INSERT INTO storage.objects VALUES('question-images',$1,$2::jsonb)",[item.destination,JSON.stringify({mimetype:"image/png",size:12})]);
  const other=await summary(C,60,html(sharedLink));
  const forged=item.refs.map(r=>r.owner===B?{...r,id:other,owner:C}:r);
  const apply=async(refs:unknown)=>{await db.exec("RESET ROLE;SET ROLE service_role");try{return await read("SELECT public.caderno_media_legacy_commit($1,$2,$3,$4,$5::jsonb)",[targetOrigin,item.path,item.destination,hash,JSON.stringify(refs)])}finally{await db.exec("RESET ROLE")}};
  await expect(apply(forged)).rejects.toThrow("Vínculo alterado");
  expect(await read("SELECT count(*)::int FROM caderno_media_internal.assets WHERE object_path=$1",[item.destination])).toBe(0);
  // A changed account must abort even when it still holds the original URL.
  await db.query("UPDATE summaries SET user_id=$1 WHERE id=$2",[C,copy]);
  await expect(apply(item.refs)).rejects.toThrow("Vínculo alterado");
  await db.query("UPDATE summaries SET user_id=$1 WHERE id=$2",[B,copy]);
  expect(await apply(item.refs)).toEqual({status:"committed",rows:2});
  const url=await read<string>("SELECT origin||'/api/media/'||id FROM caderno_media_internal.assets WHERE object_path=$1",[item.destination]);
  expect(await read("SELECT content FROM summaries WHERE id=$1",[original])).toBe(html(url));
  expect(await read("SELECT content FROM summaries WHERE id=$1",[copy])).toBe(html(url));
  expect(await read("SELECT content FROM summaries WHERE id=$1",[other])).toBe(html(sharedLink));
  expect(await read("SELECT caderno_media_internal.may_attach($1,$2)",[mediaId(url),B])).toBe(true);
  expect(await read("SELECT caderno_media_internal.may_attach($1,$2)",[mediaId(url),C])).toBe(false);
  expect(await resolve(url)).toBe(item.destination);
  expect(await read("SELECT count(*)::int FROM storage.objects WHERE name=$1",[item.path])).toBe(1);
  await db.exec("SET ROLE service_role");
  expect(await read("SELECT public.caderno_media_job_finish($1,$2,$3,'ok')",[token,item.item,item.lease])).toEqual({status:"done",completed:1,remaining:0});
  await db.exec("RESET ROLE");
 });
});
