/** @vitest-environment node */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("protege binário e metadados mesmo com permissões antigas no Storage", async () => {
  const db = new PGlite();
  const alice = "10000000-0000-0000-0000-000000000001";
  const bob = "10000000-0000-0000-0000-000000000002";
  const doc = "20000000-0000-0000-0000-000000000001";
  const file = alice + "/" + doc + ".pdf";
  const bucket = "caderno-study-pdfs";
  const session = async (who: string) => {
    await db.exec("RESET ROLE; SET ROLE authenticated;");
    await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [who]);
  };
  const objects = () => db.query("SELECT name FROM storage.objects WHERE bucket_id = $1", [bucket]);
  try {
    await db.exec(`
      CREATE ROLE authenticated; CREATE ROLE anon;
      CREATE SCHEMA auth; CREATE SCHEMA storage;
      CREATE TABLE auth.users(id uuid PRIMARY KEY);
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
        SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
      $$;
      GRANT USAGE ON SCHEMA auth, storage TO authenticated, anon;
      CREATE TABLE storage.buckets(id text PRIMARY KEY, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
      CREATE TABLE storage.objects(bucket_id text REFERENCES storage.buckets(id), name text, owner_id text, metadata jsonb, PRIMARY KEY(bucket_id,name));
      ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
      GRANT SELECT, INSERT, UPDATE, DELETE ON storage.objects TO authenticated, anon;
      CREATE POLICY legacy_test ON storage.objects FOR ALL TO authenticated USING (true) WITH CHECK (true);
      INSERT INTO storage.buckets(id) VALUES ('existing');
      INSERT INTO auth.users(id) VALUES ('${alice}'), ('${bob}');
    `);
    await db.exec(
      readFileSync(
        new URL("../../drizzle/migrations/0031_study_pdfs.sql", import.meta.url),
        "utf8",
      ),
    );
    expect(
      (
        await db.query(
          "SELECT public, file_size_limit, allowed_mime_types FROM storage.buckets WHERE id=$1",
          [bucket],
        )
      ).rows,
    ).toEqual([
      { public: false, file_size_limit: 20971520, allowed_mime_types: ["application/pdf"] },
    ]);
    await session(alice);
    await expect(
      db.query(
        "INSERT INTO public.study_pdfs(id,user_id,title,size_bytes) VALUES ($1,$2,'PDF',15)",
        [doc, bob],
      ),
    ).rejects.toThrow();
    await db.query("INSERT INTO public.study_pdfs(id,title,size_bytes) VALUES ($1,'PDF',15)", [
      doc,
    ]);
    const record = (objectName: string, owner: string, size = 15) =>
      db.query(
        "INSERT INTO storage.objects VALUES ($1,$2,$3,jsonb_build_object('size',$4::integer))",
        [bucket, objectName, owner, size],
      );
    await expect(record(alice + "/sem-reserva.pdf", alice)).rejects.toThrow();
    await expect(record(file, bob)).rejects.toThrow();
    const finalize = () => db.query("SELECT public.finalize_study_pdf($1) AS ok", [doc]);
    expect((await finalize()).rows).toEqual([{ ok: false }]);
    await record(file, alice, 16);
    expect((await finalize()).rows).toEqual([{ ok: false }]);
    await db.query("DELETE FROM storage.objects WHERE name=$1", [file]);
    await record(file, alice);
    expect(
      (await db.query("DELETE FROM public.study_pdfs WHERE id=$1 RETURNING id", [doc])).rows,
    ).toEqual([]);
    await expect(
      db.query("UPDATE public.study_pdfs SET ready=true WHERE id=$1", [doc]),
    ).rejects.toThrow();
    expect((await finalize()).rows).toEqual([{ ok: true }]);
    expect((await finalize()).rows).toEqual([{ ok: true }]);
    expect(
      (
        await db.query("UPDATE storage.objects SET metadata='{}' WHERE name=$1 RETURNING name", [
          file,
        ])
      ).rows,
    ).toHaveLength(0);
    expect(
      (
        await db.query("UPDATE public.study_pdfs SET last_page=8 WHERE id=$1 RETURNING last_page", [
          doc,
        ])
      ).rows,
    ).toEqual([{ last_page: 8 }]);
    await session(bob);
    expect((await db.query("SELECT id FROM public.study_pdfs")).rows).toHaveLength(0);
    expect((await objects()).rows).toHaveLength(0);
    expect((await finalize()).rows).toEqual([{ ok: false }]);
    expect(
      (await db.query("DELETE FROM storage.objects WHERE name=$1 RETURNING name", [file])).rows,
    ).toHaveLength(0);
    await expect(record(file, bob)).rejects.toThrow();
    // O novo limite de permissões não muda buckets já presentes.
    await db.query(
      "INSERT INTO storage.objects(bucket_id,name,owner_id) VALUES ('existing','arquivo',$1)",
      [bob],
    );
    expect(
      (await db.query("SELECT name FROM storage.objects WHERE bucket_id='existing'")).rows,
    ).toHaveLength(1);
    await db.exec("RESET ROLE; SET ROLE anon;");
    await expect(finalize()).rejects.toThrow();
    await session(alice);
    expect((await objects()).rows).toEqual([{ name: file }]);
    await db.query("DELETE FROM storage.objects WHERE name=$1", [file]);
    expect(
      (await db.query("DELETE FROM public.study_pdfs WHERE id=$1 RETURNING id", [doc])).rows,
    ).toEqual([{ id: doc }]);
  } finally {
    await db.close();
  }
}, 20000);
