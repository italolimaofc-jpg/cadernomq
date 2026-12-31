// @vitest-environment node
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, afterAll, test, expect } from "vitest";
import gallery from "@/lib/summary-cover-gallery.json";

const db = new PGlite();
const owner = "10000000-0000-0000-0000-000000000001";
const other = "20000000-0000-0000-0000-000000000002";
const id = "30000000-0000-0000-0000-000000000003";
const publicId = "40000000-0000-0000-0000-000000000004";
const image = owner + "/" + id + "/50000000-0000-0000-0000-000000000005.webp";
const sql = (name: string) =>
  readFileSync(new URL("../../drizzle/migrations/" + name, import.meta.url), "utf8");
const role = (uid: string) =>
  db.exec("RESET ROLE; SET ROLE authenticated; SET request.uid='" + uid + "'");
const v1 = (summary: string, revision: number, design = 1, tone = 4, path: string | null = null) =>
  db.query("SELECT * FROM public.summary_cover_save($1,$2,$3,$4,$5)", [
    summary,
    revision,
    design,
    tone,
    path,
  ]);
const v2 = (
  summary: string,
  revision: number,
  slug: string | null = "ortopedia",
  original: boolean | null = true,
  path: string | null = null,
  design = 1,
  tone = 4,
) =>
  db.query("SELECT * FROM public.summary_cover_save_v2($1,$2,$3,$4,$5,$6,$7)", [
    summary,
    revision,
    design,
    tone,
    path,
    slug,
    original,
  ]);

beforeAll(async () => {
  await db.exec(`CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role;CREATE SCHEMA auth;CREATE SCHEMA storage;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.uid',true),'')::uuid $$;
    GRANT USAGE ON SCHEMA auth,storage TO authenticated,anon,service_role;
    CREATE TABLE storage.buckets(id text PRIMARY KEY,name text,public bool,file_size_limit bigint,allowed_mime_types text[]);
    CREATE TABLE storage.objects(bucket_id text,name text,metadata jsonb,PRIMARY KEY(bucket_id,name));
    ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
    GRANT SELECT,INSERT,DELETE,UPDATE ON storage.objects TO authenticated;`);
  await db.exec(sql("0015_summaries.sql"));
  await db.exec(sql("0089_summary_covers.sql"));
  await db.exec(`INSERT INTO public.summaries(id,user_id,title,area,subject,content,is_public)
    VALUES ('${id}','${owner}','Private','Cardiologia','Arritmias','protected',false),
    ('${publicId}','${owner}','Public','Pediatria','Asma','public',true)`);
  await role(owner);
  await v1(id, 0, 1, 4);
  await db.exec("RESET ROLE");
  await db.exec(sql("0090_summary_cover_gallery.sql"));
}, 30_000);
afterAll(() => db.close());

test("migration keeps existing revision, design, tone, and adds own area/original defaults", async () => {
  await role(owner);
  expect(
    (
      await db.query(
        "SELECT revision,design,tone,cover_area,cover_original FROM public.summary_covers WHERE summary_id=$1",
        [id],
      )
    ).rows,
  ).toEqual([{ revision: 1, design: 1, tone: 4, cover_area: null, cover_original: true }]);
});

test("all exact 56 slugs are legal, cross-area save stays isolated from taxonomy, stale/invalid writes roll back", async () => {
  await role(owner);
  let revision = 1;
  for (const slug of Object.keys(gallery)) {
    const result = await v2(id, revision, slug, false);
    revision++;
    expect(result.rows[0]).toMatchObject({
      revision,
      cover_area: slug,
      cover_original: false,
      design: 1,
      tone: 4,
    });
  }
  const snapshot = (await db.query("SELECT * FROM public.summary_covers WHERE summary_id=$1", [id]))
    .rows;
  await expect(v2(id, revision, "../falso")).rejects.toMatchObject({ code: "22023" });
  await expect(v2(id, revision, "ortopedia", null)).rejects.toMatchObject({ code: "22023" });
  await expect(v2(id, revision - 1, "ortopedia")).rejects.toMatchObject({ code: "PT409" });
  await expect(v1(id, revision - 1)).rejects.toMatchObject({ code: "40001" });
  await expect(v2(id, revision, "ortopedia", true, image)).rejects.toMatchObject({ code: "22023" });
  expect(
    (await db.query("SELECT * FROM public.summary_covers WHERE summary_id=$1", [id])).rows,
  ).toEqual(snapshot);
  expect(
    (await db.query("SELECT title,area,subject,content FROM public.summaries WHERE id=$1", [id]))
      .rows,
  ).toEqual([
    { title: "Private", area: "Cardiologia", subject: "Arritmias", content: "protected" },
  ]);
});

test("legacy standard save resets cross-area even if design stays same; custom upload preserves v2 metadata", async () => {
  await role(owner);
  const rev = 57;
  const art = await v2(id, rev, "ortopedia", true);
  expect(art.rows[0]).toMatchObject({
    revision: 58,
    cover_area: "ortopedia",
    cover_original: true,
  });
  const older = await v1(id, 58, 1, 4);
  expect(older.rows[0]).toMatchObject({ revision: 59, cover_area: null, cover_original: false });
  await v2(id, 59, "ortopedia", true);
  await db.query(
    'INSERT INTO storage.objects VALUES (\'summary-covers\',$1,\'{"mimetype":"image/webp","size":1000}\')',
    [image],
  );
  const custom = await v1(id, 60, 1, 4, image);
  expect(custom.rows[0]).toMatchObject({
    revision: 61,
    cover_area: "ortopedia",
    cover_original: true,
    image_path: image,
  });
  expect(
    (await db.query("DELETE FROM storage.objects WHERE name=$1 RETURNING name", [image])).rows,
  ).toHaveLength(0);
  const reset = await v2(id, 61, null, true);
  expect(reset.rows[0]).toMatchObject({
    revision: 62,
    cover_area: null,
    cover_original: true,
    image_path: null,
  });
  expect(
    (await db.query("DELETE FROM storage.objects WHERE name=$1 RETURNING name", [image])).rows,
  ).toHaveLength(1);
});

test("owner only, public metadata readable by other account, private/anon denied, v1/v2 contention increments once", async () => {
  await role(owner);
  const attempts = await Promise.allSettled([v1(publicId, 0, 1, 1), v2(publicId, 0, "urologia")]);
  expect(attempts.filter((x) => x.status === "fulfilled")).toHaveLength(1);
  expect(attempts.filter((x) => x.status === "rejected")).toHaveLength(1);
  await role(other);
  expect((await db.query("SELECT summary_id,revision FROM public.summary_covers")).rows).toEqual([
    { summary_id: publicId, revision: 1 },
  ]);
  await expect(v2(id, 62)).rejects.toMatchObject({ code: "42501" });
  await expect(v2(publicId, 1)).rejects.toMatchObject({ code: "42501" });
  await expect(
    db.query("UPDATE public.summary_covers SET cover_area='ortopedia' WHERE summary_id=$1", [
      publicId,
    ]),
  ).rejects.toThrow();
  await db.exec("RESET ROLE; SET ROLE anon");
  await expect(v2(publicId, 1)).rejects.toMatchObject({ code: "42501" });
  await expect(db.query("SELECT * FROM public.summary_covers")).rejects.toThrow();
});
