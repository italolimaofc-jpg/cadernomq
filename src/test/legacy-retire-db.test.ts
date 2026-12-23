// @vitest-environment node
import {PGlite} from "@electric-sql/pglite";
import {readFile} from "node:fs/promises";
import {beforeAll,afterAll,describe,it,expect} from "vitest";
const uid=(n:number)=>"fda00000-0000-4000-8000-"+String(n).padStart(12,"0");
const path=(n:number)=>uid(1)+"/"+uid(n)+".png", backupJob=uid(99), token="b".repeat(64),sha="a".repeat(64);
let db:PGlite;
const read=async<T>(sql:string,args:unknown[]=[]):Promise<T>=>Object.values((await db.query(sql,args)).rows[0]??{})[0] as T;
const service=async<T>(sql:string,args:unknown[]=[]):Promise<T>=>{await db.exec("SET ROLE service_role");try{return await read<T>(sql,args)}finally{await db.exec("RESET ROLE")}};
const object=async(bucket:string,name:string,etag:string)=>db.query("INSERT INTO storage.objects VALUES($1,$2,$3::jsonb)",[bucket,name,JSON.stringify({size:12,mimetype:"image/png",eTag:etag})]);
type Item={item:string;lease:string;path:string;pilot:boolean;target:string;target_bucket:string};
beforeAll(async()=>{
 db=new PGlite();
 await db.exec(`CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role;
 CREATE SCHEMA auth; CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT '${uid(1)}'::uuid $$;
 CREATE SCHEMA storage; CREATE TABLE storage.objects(bucket_id text,name text,metadata jsonb);
 CREATE SCHEMA caderno_media_internal;REVOKE ALL ON SCHEMA caderno_media_internal FROM PUBLIC,anon,authenticated;
 CREATE TABLE caderno_media_internal.assets(id uuid,object_path text);
 CREATE TABLE caderno_media_internal.refs(asset_id uuid);
 CREATE TABLE caderno_media_internal.legacy_migrations(old_path text,new_path text,asset_id uuid,sha256 text);
 CREATE TABLE caderno_media_internal.legacy_reservations(new_path text);
 CREATE TABLE caderno_media_internal.backup_jobs(id uuid,state text);
 CREATE TABLE caderno_media_internal.backup_items(job_id uuid,source_path text,backup_path text,sha256 text,state text,verified_at timestamptz);
 CREATE TABLE public.summaries(id uuid,content text);
 CREATE TABLE public.extra(id uuid,payload jsonb);`);
 await db.query("INSERT INTO caderno_media_internal.backup_jobs VALUES($1,'done')",[backupJob]);
 for(let n=2;n<=5;n++){
  await object("question-images",path(n),"etag"+n);await object("question-images",path(n+20),"etag"+n);
  await db.query("INSERT INTO caderno_media_internal.assets VALUES($1,$2)",[uid(n),path(n+20)]);
  await db.query("INSERT INTO caderno_media_internal.refs VALUES($1)",[uid(n)]);
  await db.query("INSERT INTO caderno_media_internal.legacy_migrations VALUES($1,$2,$3,$4)",[path(n),path(n+20),uid(n),sha]);
 }
 for(let n=6;n<=8;n++){
  await object("question-images",path(n),"etag"+n);const dest=backupJob+"/"+path(n);
  await object("caderno-legacy-backup",dest,"etag"+n);
  await db.query("INSERT INTO caderno_media_internal.backup_items VALUES($1,$2,$3,$4,'done',now())",[backupJob,path(n),dest,sha]);
 }
 await db.query("INSERT INTO public.summaries VALUES($1,$2)",[uid(101),"https://old.example/storage/v1/object/sign/question-images/"+path(2)+"?token=x"]);
 await db.exec(await readFile(new URL("../../drizzle/migrations/0055_retire_legacy_media.sql",import.meta.url),"utf8"));
 await db.exec(await readFile(new URL("../../drizzle/migrations/0056_retire_cache_aware_pilot.sql",import.meta.url),"utf8"));
});
afterAll(async()=>db?.close());
describe("revogação de mídia legada",()=>{
 let jid:string;
 it("exige manifesto exato, bloqueia reintrodução e começa em revisão",async()=>{
  const fingerprint=await read<string>("SELECT encode(sha256(convert_to(caderno_media_internal.retire_manifest($1)::text,'UTF8')),'hex')",[backupJob]);
  await expect(read("SELECT caderno_media_internal.start_retire_job($1,$2,$3,7)",[backupJob,token,sha])).rejects.toThrow("Manifesto alterado");
  const job=await read<{job_id:string;count:number;status:string}>("SELECT caderno_media_internal.start_retire_job($1,$2,$3,7)",[backupJob,token,fingerprint]);
  expect(job.status).toBe("review");jid=job.job_id;
  expect(await service("SELECT public.caderno_media_retire_claim($1)",[token])).toEqual({status:"review"});
  await expect(read("SELECT caderno_media_internal.activate_retire_job($1,'pilot')",[jid])).rejects.toThrow("Ainda há referências");
  await db.query("DELETE FROM public.summaries WHERE id=$1",[uid(101)]);
  await expect(db.query("INSERT INTO public.summaries VALUES($1,$2)",[uid(102),"https://old.example/"+path(2)])).rejects.toThrow("endereço antigo");
  await expect(db.query("INSERT INTO public.extra VALUES($1,$2::jsonb)",[uid(103),JSON.stringify({image:uid(2)+"%2epng"})])).rejects.toThrow("endereço antigo");
  await expect(db.query("INSERT INTO caderno_media_internal.assets VALUES($1,$2)",[uid(104),path(2)])).rejects.toThrow("desativado");
  expect(await read("SELECT public.caderno_media_legacy_read($1)",[path(2)])).toBe(false);
  expect(await read("SELECT public.caderno_media_can_delete($1)",[path(2)])).toBe(false);
  expect(await read("SELECT caderno_media_internal.activate_retire_job($1,'pilot')",[jid])).toEqual({status:"pilot"});
 });
 it("só permite cinco no piloto, exige verificação e bloqueia o restante até liberação",async()=>{
  await expect(read("SELECT caderno_media_internal.activate_retire_job($1,'full')",[jid])).rejects.toThrow("piloto");
  for(let n=0;n<5;n++){
   const item=await service<Item>("SELECT public.caderno_media_retire_claim($1)",[token]);
   expect(item.pilot).toBe(true);
   expect(await service("SELECT public.caderno_media_retire_checked($1,$2,$3,$4)",[token,item.item,item.lease,sha])).toBe(true);
   // Simulate successful Storage API deletion only in this isolated fixture.
   await db.query("DELETE FROM storage.objects WHERE bucket_id='question-images' AND name=$1",[item.path]);
   expect(await service("SELECT public.caderno_media_retire_finish($1,$2,$3,'ok',true)",[token,item.item,item.lease])).toMatchObject({completed:n+1,status:n===4?"pilot_done":"progress"});
   expect(await read("SELECT count(*)::int FROM storage.objects WHERE bucket_id=$1 AND name=$2",[item.target_bucket,item.target])).toBe(1);
  }
  expect(await service("SELECT public.caderno_media_retire_claim($1)",[token])).toEqual({status:"pilot_done"});
  expect(await read("SELECT count(*)::int FROM caderno_media_internal.retire_items WHERE state='pending'")).toBe(2);
  expect(await read("SELECT caderno_media_internal.activate_retire_job($1,'full')",[jid])).toEqual({status:"full"});
  const item=await service<Item>("SELECT public.caderno_media_retire_claim($1)",[token]);
  expect(item.pilot).toBe(false);
  expect(await service("SELECT public.caderno_media_retire_checked($1,$2,$3,$4)",[token,item.item,item.lease,sha])).toBe(true);
  expect(await service("SELECT public.caderno_media_retire_finish($1,$2,$3,'ok',false)",[token,item.item,item.lease])).toMatchObject({completed:5,status:"paused"});
  expect(await read("SELECT count(*)::int FROM storage.objects WHERE bucket_id='question-images' AND name=$1",[item.path])).toBe(1);
 });
});

describe("reconciliação explícita de piloto com cache",()=>{
 it("preserva falha original, exige cinco novos testes e não libera cedo",async()=>{
  const newBackup=uid(299),newToken="c".repeat(64);
  await db.query("INSERT INTO caderno_media_internal.backup_jobs VALUES($1,'done')",[newBackup]);
  for(let n=102;n<=105;n++){
   await object("question-images",path(n),"etag"+n);await object("question-images",path(n+20),"etag"+n);
   await db.query("INSERT INTO caderno_media_internal.assets VALUES($1,$2)",[uid(n),path(n+20)]);
   await db.query("INSERT INTO caderno_media_internal.refs VALUES($1)",[uid(n)]);
   await db.query("INSERT INTO caderno_media_internal.legacy_migrations VALUES($1,$2,$3,$4)",[path(n),path(n+20),uid(n),sha]);
  }
  for(let n=106;n<=108;n++){
   await object("question-images",path(n),"etag"+n);const dest=newBackup+"/"+path(n);
   await object("caderno-legacy-backup",dest,"etag"+n);
   await db.query("INSERT INTO caderno_media_internal.backup_items VALUES($1,$2,$3,$4,'done',now())",[newBackup,path(n),dest,sha]);
  }
  const fingerprint=await read<string>("SELECT encode(sha256(convert_to(caderno_media_internal.retire_manifest($1)::text,'UTF8')),'hex')",[newBackup]);
  const j=await read<{job_id:string}>("SELECT caderno_media_internal.start_retire_job($1,$2,$3,7)",[newBackup,newToken,fingerprint]);
  const jid=j.job_id;
  await read("SELECT caderno_media_internal.activate_retire_job($1,'pilot')",[jid]);
  const first=await service<Item>("SELECT public.caderno_media_retire_claim($1)",[newToken]);
  expect(await service("SELECT public.caderno_media_retire_checked($1,$2,$3,$4)",[newToken,first.item,first.lease,sha])).toBe(true);
  await db.query("DELETE FROM storage.objects WHERE bucket_id='question-images' AND name=$1",[first.path]);
  expect(await service("SELECT public.caderno_media_retire_finish($1,$2,$3,'verify_failed',false)",[newToken,first.item,first.lease])).toMatchObject({status:"paused",completed:0});
  await expect(read("SELECT caderno_media_internal.reconcile_first_retire_pilot($1)",[jid])).rejects.toThrow();
  await db.query("UPDATE caderno_media_internal.retire_items SET checked_at=now()-interval '61 seconds' WHERE id=$1",[first.item]);
  expect(await read("SELECT caderno_media_internal.reconcile_first_retire_pilot($1)",[jid])).toEqual({status:"pilot",reconciled:1,signed_tests_remaining:5});
  expect(await read("SELECT pilot_link_denied FROM caderno_media_internal.retire_items WHERE id=$1",[first.item])).toBe(false);
  for(let n=0;n<5;n++){
   const item=await service<Item>("SELECT public.caderno_media_retire_claim($1)",[newToken]);expect(item.pilot).toBe(true);
   expect(await service("SELECT public.caderno_media_retire_checked($1,$2,$3,$4)",[newToken,item.item,item.lease,sha])).toBe(true);
   await db.query("DELETE FROM storage.objects WHERE bucket_id='question-images' AND name=$1",[item.path]);
   expect(await service("SELECT public.caderno_media_retire_finish($1,$2,$3,'ok',true)",[newToken,item.item,item.lease])).toMatchObject({completed:n+2,status:n===4?"pilot_done":"progress"});
  }
  expect(await read("SELECT count(*)::int FROM caderno_media_internal.retire_items WHERE job_id=$1 AND pilot_link_denied",[jid])).toBe(5);
  expect(await read("SELECT caderno_media_internal.activate_retire_job($1,'full')",[jid])).toEqual({status:"full"});
 });
});
