// @vitest-environment node
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, afterAll, test, expect } from "vitest";
const db = new PGlite();
const owner = "10000000-0000-0000-0000-000000000000",
  other = "20000000-0000-0000-0000-000000000000";
const id = "30000000-0000-0000-0000-000000000000",
  publicId = "40000000-0000-0000-0000-000000000000";
const image = owner + "/" + id + "/50000000-0000-0000-0000-000000000000.webp";
const sql = (name: string) =>
  readFileSync(
    new URL("../../drizzle/migrations/" + name, import.meta.url),
    "utf8",
  );
beforeAll(async () => {
  await db.exec(`CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role;CREATE SCHEMA auth;CREATE SCHEMA storage;
 CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.uid',true),'')::uuid $$;
 GRANT USAGE ON SCHEMA auth,storage TO authenticated,anon,service_role;
 CREATE TABLE storage.buckets(id text PRIMARY KEY,name text,public bool,file_size_limit bigint,allowed_mime_types text[]);
 CREATE TABLE storage.objects(bucket_id text,name text,metadata jsonb,PRIMARY KEY(bucket_id,name));
 ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;GRANT SELECT,INSERT,DELETE,UPDATE ON storage.objects TO authenticated;
 `);
  await db.exec(sql("0015_summaries.sql"));
  await db.exec(sql("0089_summary_covers.sql"));
  await db.exec(
    `INSERT INTO public.summaries(id,user_id,title,area,subject,content,is_public) VALUES ('${id}','${owner}','Private','Cardiologia','Arritmias','protected',false),('${publicId}','${owner}','Public','Pediatria','Asma','public',true)`,
  );
}, 30_000);
afterAll(() => db.close());
async function role(uid: string) {
  await db.exec(
    "RESET ROLE; SET ROLE authenticated; SET request.uid='" + uid + "'",
  );
}
async function save(
  summary: string,
  rev: number,
  design = 1,
  tone = 1,
  path: string | null = null,
) {
  return (
    await db.query<{ revision: number }>(
      "SELECT (public.summary_cover_save($1,$2,$3,$4,$5)).revision",
      [summary, rev, design, tone, path],
    )
  ).rows[0]!.revision;
}
test("owner uploads only valid private path and saves with revision; stale write cannot replace; summary content unchanged", async () => {
  await role(owner);
  expect(await save(id, 0, 3, 9)).toBe(1);
  await expect(save(id, 0)).rejects.toThrow(/alterada/);
  await expect(save(id, 1, 11)).rejects.toThrow(/inválida/);
  await expect(save(id, 1, 2, 1, image)).rejects.toThrow(/inválida/);
  await expect(
    db.query(
      'INSERT INTO storage.objects VALUES (\'summary-covers\',$1,\'{"mimetype":"image/webp","size":1000}\')',
      [other + "/" + id + "/50000000-0000-0000-0000-000000000000.webp"],
    ),
  ).rejects.toThrow();
  await db.query(
    'INSERT INTO storage.objects VALUES (\'summary-covers\',$1,\'{"mimetype":"image/webp","size":1000}\')',
    [image],
  );
  expect(await save(id, 1, 3, 9, image)).toBe(2);
  expect(
    (
      await db.query(
        "DELETE FROM storage.objects WHERE name=$1 RETURNING name",
        [image],
      )
    ).rows,
  ).toHaveLength(0);
  expect(
    (await db.query("SELECT content FROM public.summaries WHERE id=$1", [id]))
      .rows,
  ).toEqual([{ content: "protected" }]);
  expect(await save(publicId, 0, 8, 6)).toBe(1);
});
test("nonowner sees only public cover, cannot save or read private storage, cannot directly mutate", async () => {
  await role(other);
  expect(
    (await db.query("SELECT summary_id FROM public.summary_covers")).rows,
  ).toEqual([{ summary_id: publicId }]);
  expect(
    (await db.query("SELECT name FROM storage.objects")).rows,
  ).toHaveLength(0);
  await expect(save(id, 2)).rejects.toThrow(/autorizado/);
  await expect(save(publicId, 1)).rejects.toThrow(/autorizado/);
  await expect(
    db.query("UPDATE public.summary_covers SET tone=2 WHERE summary_id=$1", [
      publicId,
    ]),
  ).rejects.toThrow();
  await role(owner);
  expect(await save(id, 2)).toBe(3);
  expect(
    (
      await db.query(
        "DELETE FROM storage.objects WHERE name=$1 RETURNING name",
        [image],
      )
    ).rows,
  ).toHaveLength(1);
});
test("anonymous denied metadata and write; cascade removes metadata, no summary row rewrite", async () => {
  await db.exec("RESET ROLE; SET ROLE anon");
  await expect(
    db.query("SELECT * FROM public.summary_covers"),
  ).rejects.toThrow();
  await expect(save(publicId, 1)).rejects.toThrow();
  await role(owner);
  await db.query("DELETE FROM public.summaries WHERE id=$1", [id]);
  expect(
    (
      await db.query(
        "SELECT summary_id FROM public.summary_covers WHERE summary_id=$1",
        [id],
      )
    ).rows,
  ).toHaveLength(0);
});
test("public cover image access is revoked with summary visibility; competing revisions cannot both save", async () => {
  const path =
    owner + "/" + publicId + "/60000000-0000-0000-0000-000000000000.webp";
  await role(owner);
  await db.query(
    'INSERT INTO storage.objects VALUES (\'summary-covers\',$1,\'{"mimetype":"image/webp","size":1000}\')',
    [path],
  );
  const both = await Promise.allSettled([
    save(publicId, 1, 2, 4, path),
    save(publicId, 1, 3, 5, path),
  ]);
  expect(both.filter((v) => v.status === "fulfilled")).toHaveLength(1);
  expect(both.filter((v) => v.status === "rejected")).toHaveLength(1);
  await role(other);
  expect(
    (await db.query("SELECT name FROM storage.objects WHERE name=$1", [path]))
      .rows,
  ).toEqual([{ name: path }]);
  await role(owner);
  await db.query("UPDATE public.summaries SET is_public=false WHERE id=$1", [
    publicId,
  ]);
  await role(other);
  expect(
    (await db.query("SELECT name FROM storage.objects WHERE name=$1", [path]))
      .rows,
  ).toHaveLength(0);
  expect(
    (
      await db.query(
        "SELECT * FROM public.summary_covers WHERE summary_id=$1",
        [publicId],
      )
    ).rows,
  ).toHaveLength(0);
});
