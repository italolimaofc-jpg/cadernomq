// @vitest-environment node
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, afterAll, test, expect } from "vitest";
import gallery from "@/lib/summary-cover-gallery.json";
import { groupStudyAreas, studyAreaCoverKey } from "@/lib/study-area-groups";
const db = new PGlite();
const owner = "10000000-0000-0000-0000-000000000001",
  other = "20000000-0000-0000-0000-000000000002";
const img = owner + "/cardiologia/50000000-0000-0000-0000-000000000005.webp";
const setRole = (uid: string) =>
  db.exec("RESET ROLE; SET ROLE authenticated; SET request.uid='" + uid + "'");
const save = (
  key: string,
  rev: number,
  slug: string | null = null,
  path: string | null = null,
  design = 1,
) =>
  db.query("SELECT * FROM public.study_area_cover_save($1,$2,$3,$4,$5,$6,$7)", [
    key,
    rev,
    design,
    1,
    path,
    slug,
    true,
  ]);
beforeAll(async () => {
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth; CREATE SCHEMA storage;
 CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT nullif(current_setting('request.uid',true),'')::uuid$$;
 GRANT USAGE ON SCHEMA auth,storage TO anon,authenticated,service_role;
 CREATE TABLE storage.buckets(id text PRIMARY KEY,name text,public bool,file_size_limit bigint,allowed_mime_types text[]);
 CREATE TABLE storage.objects(bucket_id text,name text,metadata jsonb,PRIMARY KEY(bucket_id,name));
 ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY; GRANT SELECT,INSERT,DELETE,UPDATE ON storage.objects TO authenticated;`);
  await db.exec(
    readFileSync(
      new URL("../../drizzle/migrations/0095_study_area_covers.sql", import.meta.url),
      "utf8",
    ),
  );
}, 30000);
afterAll(() => db.close());
test("macro sections cover exactly all 56 specialties, unknown labels retained", () => {
  const rows = Object.values(gallery).map((name) => ({ name }));
  rows.push({ name: "Minha especialidade" });
  const result = groupStudyAreas(rows);
  expect(result.map((r) => r.rows.length)).toEqual([29, 16, 4, 3, 4, 1]);
  expect(result.flatMap((r) => r.rows).length).toBe(57);
  expect(studyAreaCoverKey("ÉTICA Médica")).toBe("etica_medica");
  expect(studyAreaCoverKey("área especial")).not.toBe(studyAreaCoverKey("area especial"));
  expect(studyAreaCoverKey("a".repeat(300))).toBeNull();
});
test("every gallery art accepted, owner-only, CAS including first write and missing row", async () => {
  await setRole(owner);
  let revision = 0;
  for (const slug of Object.keys(gallery)) {
    expect((await save("cardiologia", revision++, slug)).rows[0]).toMatchObject({
      user_id: owner,
      area_key: "cardiologia",
      cover_area: slug,
      revision,
    });
  }
  await expect(save("cardiologia", 0)).rejects.toMatchObject({ code: "PT409" });
  await expect(save("pediatria", 1)).rejects.toMatchObject({ code: "PT409" });
  await expect(save("cardiologia", revision, "../evil")).rejects.toMatchObject({ code: "22023" });
  await expect(save("cardiologia/../x", 0)).rejects.toMatchObject({ code: "22023" });
  await expect(save("cardiologia", revision, null, null, 99)).rejects.toMatchObject({
    code: "22023",
  });
  expect((await db.query("SELECT * FROM public.study_area_covers")).rows).toHaveLength(1);
  await expect(db.exec("UPDATE public.study_area_covers SET design=2")).rejects.toMatchObject({
    code: "42501",
  });
  await setRole(other);
  expect((await db.query("SELECT * FROM public.study_area_covers")).rows).toHaveLength(0);
  expect((await save("cardiologia", 0, "pediatria")).rows[0]).toMatchObject({
    user_id: other,
    revision: 1,
  });
  await setRole(owner);
  expect((await db.query("SELECT * FROM public.study_area_covers")).rows[0]).toMatchObject({
    user_id: owner,
    revision,
  });
});
test("private immutable object scoped to account and area; active objects cannot be deleted; malformed metadata rejected", async () => {
  await setRole(owner);
  const key = "cardiologia";
  const revision = (
    await db.query<{ revision: number }>(
      "SELECT revision FROM public.study_area_covers WHERE area_key='cardiologia'",
    )
  ).rows[0]!.revision;
  await expect(save(key, revision, null, img)).rejects.toMatchObject({ code: "22023" });
  await db.query("INSERT INTO storage.objects VALUES('study-area-covers',$1,$2)", [
    img,
    JSON.stringify({ mimetype: "image/webp", size: 200 }),
  ]);
  expect((await save(key, revision, null, img)).rows[0]).toMatchObject({
    image_path: img,
    revision: revision + 1,
  });
  expect(
    (await db.query("DELETE FROM storage.objects WHERE name=$1 RETURNING name", [img])).rows,
  ).toHaveLength(0);
  await expect(save("pediatria", 0, null, img)).rejects.toMatchObject({ code: "22023" });
  await setRole(other);
  expect(
    (await db.query("SELECT name FROM storage.objects WHERE name=$1", [img])).rows,
  ).toHaveLength(0);
  await expect(save("cardiologia", 1, null, img)).rejects.toMatchObject({ code: "22023" });
  await expect(
    db.query("INSERT INTO storage.objects VALUES('study-area-covers',$1,$2)", [
      owner + "/cardiologia/60000000-0000-0000-0000-000000000006.webp",
      JSON.stringify({ mimetype: "image/webp", size: 100 }),
    ]),
  ).rejects.toMatchObject({ code: "42501" });
  await setRole(owner);
  await save(key, revision + 1);
  expect(
    (await db.query("DELETE FROM storage.objects WHERE name=$1 RETURNING name", [img])).rows,
  ).toHaveLength(1);
  const invalid = owner + "/cardiologia/70000000-0000-0000-0000-000000000007.webp";
  await db.query("INSERT INTO storage.objects VALUES('study-area-covers',$1,$2)", [
    invalid,
    JSON.stringify({ mimetype: "image/webp", size: "bogus" }),
  ]);
  await expect(save(key, revision + 2, null, invalid)).rejects.toMatchObject({ code: "22023" });
});
test("anonymous cannot read or save", async () => {
  await db.exec("RESET ROLE; SET ROLE anon; SET request.uid=''");
  await expect(save("cardiologia", 0)).rejects.toMatchObject({ code: "42501" });
  await expect(db.query("SELECT * FROM public.study_area_covers")).rejects.toMatchObject({
    code: "42501",
  });
});
