// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const migration = (name: string) => readFileSync(new URL(`../../drizzle/migrations/${name}`, import.meta.url), "utf8");
const owner = "11111111-1111-1111-1111-111111111111";
const other = "22222222-2222-2222-2222-222222222222";
const admin = "33333333-3333-3333-3333-333333333333";
const image = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa.jpg";
const item = "44444444-4444-4444-4444-444444444444";

describe("lote 1: políticas PostgreSQL e projeção pública", () => {
  let db: PGlite;
  async function login(id: string) {
    await db.exec("RESET ROLE; SET ROLE authenticated;");
    await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [id]);
  }
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`
      CREATE ROLE anon NOLOGIN;
      CREATE ROLE authenticated NOLOGIN;
      CREATE ROLE service_role NOLOGIN;
      CREATE SCHEMA auth;
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      GRANT USAGE ON SCHEMA auth TO anon, authenticated;
      CREATE TYPE public.app_role AS ENUM ('admin','user');
      CREATE TABLE public.user_roles(user_id uuid, role public.app_role);
      INSERT INTO public.user_roles VALUES ('${admin}', 'admin');
      CREATE FUNCTION public.has_role(_user_id uuid,_role public.app_role) RETURNS boolean LANGUAGE sql SECURITY DEFINER AS $$ SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id=_user_id AND role=_role) $$;
      CREATE SCHEMA storage;
      CREATE TABLE storage.objects(id uuid DEFAULT gen_random_uuid(), bucket_id text NOT NULL, name text NOT NULL);
      CREATE FUNCTION storage.foldername(name text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$ SELECT (string_to_array(name,'/'))[1:cardinality(string_to_array(name,'/'))-1] $$;
      GRANT USAGE ON SCHEMA storage TO authenticated;
      GRANT INSERT ON storage.objects TO authenticated;
      ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
      CREATE POLICY caderno_avatar_upload ON storage.objects FOR INSERT TO authenticated
       WITH CHECK(bucket_id='caderno-profile-avatars' AND name ~ ('^'||auth.uid()::text||'/[0-9a-f-]{36}[.]jpg$'));
      CREATE TABLE public.question_filter_meta(kind text, parent text, value text, n integer);
      INSERT INTO public.question_filter_meta VALUES ('subject','Cardiologia','ECG',8), ('subject','Outra','Vazio',0), ('institution','','UFPE',8), ('subject','Pediatria','Asma',4);
      ALTER TABLE public.question_filter_meta ENABLE ROW LEVEL SECURITY;
      GRANT SELECT ON public.question_filter_meta TO authenticated;
      CREATE POLICY "authenticated taxonomy" ON public.question_filter_meta FOR SELECT TO authenticated USING(true);
    `);
    await db.exec(migration("0009_question_reports.sql"));
    await db.exec(migration("0035_security_permissions.sql"));
    await db.exec(migration("0045_security_lot1.sql"));
    await db.exec(migration("0045_security_lot1.sql")); // idempotent
  }, 30000);
  afterAll(async () => { await db?.close(); });

  it("anon obtém somente áreas e assuntos de registros elegíveis, sem acesso à tabela", async () => {
    await db.exec("SET ROLE anon;");
    const r = await db.query<{ value: unknown }>("SELECT public.caderno_public_catalog() AS value");
    expect(r.rows[0]?.value).toEqual([{ parent: "Cardiologia", value: "ECG" }, { parent: "Pediatria", value: "Asma" }]);
    await expect(db.query("SELECT * FROM public.question_filter_meta")).rejects.toThrow();
  });
  it("usuário pode criar relato pendente, mas não forjar status, data ou proprietário", async () => {
    await login(owner);
    const base = "INSERT INTO public.question_reports(question_id,user_id,category,status,resolved_at) VALUES ($1,$2,'gabarito',$3,$4)";
    await db.query(base, [item, owner, "pendente", null]);
    await expect(db.query(base, [item, owner, "resolvido", null])).rejects.toThrow();
    await expect(db.query(base, [item, owner, "pendente", "2026-01-01T00:00:00Z"])).rejects.toThrow();
    await expect(db.query(base, [item, other, "pendente", null])).rejects.toThrow();
    const update = await db.query("UPDATE public.question_reports SET status='resolvido' WHERE question_id=$1", [item]);
    expect(update.affectedRows).toBe(0);
    await login(admin);
    const resolved = await db.query("UPDATE public.question_reports SET status='resolvido',resolved_at=now() WHERE question_id=$1", [item]);
    expect(resolved.affectedRows).toBe(1);
  });
  it("avatar só permite a pasta própria, caminho de um nível, jpg e bucket correto", async () => {
    await login(owner);
    const insert = (bucket: string, name: string) => db.query("INSERT INTO storage.objects(bucket_id,name) VALUES ($1,$2)", [bucket, name]);
    await insert("caderno-profile-avatars", `${owner}/${image}`);
    await expect(insert("caderno-profile-avatars", `${other}/${image}`)).rejects.toThrow();
    await expect(insert("caderno-profile-avatars", `${owner}/sub/${image}`)).rejects.toThrow();
    await expect(insert("caderno-profile-avatars", `${owner}/${image}.png`)).rejects.toThrow();
    await expect(insert("other-bucket", `${owner}/${image}`)).rejects.toThrow();
  });
});
