// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import {readFile} from "node:fs/promises";
import {beforeAll,afterAll,describe,it,expect} from "vitest";
const uid=(n:number)=>"fca00000-0000-4000-8000-"+String(n).padStart(12,"0");
const path=(n:number)=>uid(1)+"/"+uid(n)+".png", sha="a".repeat(64), token="b".repeat(64);
let db:PGlite;
const read=async<T>(sql:string,args:unknown[]=[]):Promise<T>=>Object.values((await db.query(sql,args)).rows[0]??{})[0] as T;
const service=async<T>(sql:string,args:unknown[]=[]):Promise<T>=>{await db.exec("SET ROLE service_role");try{return await read<T>(sql,args)}finally{await db.exec("RESET ROLE")}};
const object=async(bucket:string,name:string,size=12)=>db.query("INSERT INTO storage.objects(bucket_id,name,metadata) VALUES($1,$2,$3::jsonb)",[bucket,name,JSON.stringify({mimetype:"image/png",size,eTag:'etag-'+name})]);
beforeAll(async()=>{
 db=new PGlite();
 await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
 CREATE SCHEMA storage; GRANT USAGE ON SCHEMA storage TO anon,authenticated;
 CREATE TABLE storage.buckets(id text PRIMARY KEY,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
 CREATE TABLE storage.objects(bucket_id text,name text,metadata jsonb);
 ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
 GRANT SELECT,INSERT,UPDATE,DELETE ON storage.objects TO anon,authenticated;
 CREATE POLICY "broad user policy" ON storage.objects FOR ALL TO anon,authenticated USING(true) WITH CHECK(true);
 CREATE SCHEMA caderno_media_internal; REVOKE ALL ON SCHEMA caderno_media_internal FROM PUBLIC,anon,authenticated;
 CREATE TABLE caderno_media_internal.assets(object_path text);
 CREATE TABLE caderno_media_internal.legacy_migrations(old_path text);
 CREATE TABLE caderno_media_internal.legacy_reservations(new_path text);`);
 for(let n=2;n<=6;n++)await object("question-images",path(n));
 await db.query("INSERT INTO caderno_media_internal.assets VALUES($1)",[path(6)]);
 await db.exec(await readFile(new URL("../../drizzle/migrations/0054_private_legacy_backup.sql",import.meta.url),"utf8"));
});
afterAll(async()=>db?.close());
type Item={job:string;item:string;lease:string;path:string;destination:string;sha256:string|null};
describe("backup privado legado",()=>{
 it("privado mesmo com política de storage permissiva; manifesta apenas arquivos não gerenciados",async()=>{
  expect(await read("SELECT public FROM storage.buckets WHERE id='caderno-legacy-backup'")).toBe(false);
  await object("caderno-legacy-backup",path(2));
  for(const role of ["anon","authenticated"]){
   await db.exec("SET ROLE "+role);
   expect(await read("SELECT count(*)::int FROM storage.objects WHERE bucket_id='caderno-legacy-backup'")).toBe(0);
   await expect(read("INSERT INTO storage.objects VALUES('caderno-legacy-backup','x','{}') RETURNING name")).rejects.toThrow();
   await expect(read("SELECT public.caderno_media_backup_claim($1)",[token])).rejects.toThrow();
   await db.exec("RESET ROLE");
  }
  expect(await read("SELECT jsonb_array_length(caderno_media_internal.backup_manifest())")).toBe(4);
  await expect(service("SELECT caderno_media_internal.start_backup_job($1,$2,4)",[token,sha])).rejects.toThrow();
 });
 it("requer fingerprint exato, limita três leases, verifica cópia e preserva original",async()=>{
  const digest=await read<string>("SELECT encode(sha256(convert_to(caderno_media_internal.backup_manifest()::text,'UTF8')),'hex')");
  await expect(read("SELECT caderno_media_internal.start_backup_job($1,$2,4)",[token,sha])).rejects.toThrow("Inventário alterado");
  expect(await read("SELECT caderno_media_internal.start_backup_job($1,$2,4)",[token,digest])).toMatchObject({count:4});
  expect(await service("SELECT public.caderno_media_backup_claim($1)",["f".repeat(64)])).toBeNull();
  const first=await service<Item>("SELECT public.caderno_media_backup_claim($1)",[token]);
  const second=await service<Item>("SELECT public.caderno_media_backup_claim($1)",[token]);
  const third=await service<Item>("SELECT public.caderno_media_backup_claim($1)",[token]);
  expect(await service("SELECT public.caderno_media_backup_claim($1)",[token])).toEqual({status:"busy"});
  expect(first.destination).toBe(first.job+"/"+first.path);
  expect(await service("SELECT public.caderno_media_backup_digest($1,$2,$3,$4)",[token,first.item,uid(99),sha])).toBe(false);
  expect(await service("SELECT public.caderno_media_backup_digest($1,$2,$3,$4)",[token,first.item,first.lease,sha])).toBe(true);
  await object("caderno-legacy-backup",first.destination);
  expect(await service("SELECT public.caderno_media_backup_finish($1,$2,$3,'ok',$4)",[token,first.item,first.lease,sha])).toEqual({status:"progress",completed:1,remaining:3});
  expect(await read("SELECT count(*)::int FROM storage.objects WHERE bucket_id='question-images' AND name=$1",[first.path])).toBe(1);
  expect(await service("SELECT public.caderno_media_backup_digest($1,$2,$3,$4)",[token,second.item,second.lease,sha])).toBe(true);
  expect(await service("SELECT public.caderno_media_backup_finish($1,$2,$3,'ok',$4)",[token,second.item,second.lease,sha])).toEqual({status:"paused",completed:1,remaining:3});
  expect(await service("SELECT public.caderno_media_backup_claim($1)",[token])).toEqual({status:"paused"});
  expect(third.path).not.toBe(first.path);
 });
});
