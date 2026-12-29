// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { beforeAll, afterAll, describe, expect, it } from "vitest";

const id = (n: number) => "fea00000-0000-4000-8000-" + String(n).padStart(12, "0");
const A = id(1),
  B = id(2),
  C = id(3);
const path = (n: number) => A + "/" + id(n) + ".png";
let db: PGlite;
const migrate = async (tag: string) => {
  const sql = await readFile(
    new URL(`../../drizzle/migrations/${tag}.sql`, import.meta.url),
    "utf8",
  );
  try {
    return await db.exec(sql);
  } catch (e) {
    const err = e as {
      position?: string;
      query?: string;
      internalPosition?: string;
      internalQuery?: string;
      where?: string;
    };
    const pos = Number(err.position ?? err.internalPosition ?? 0);
    const src = err.query ?? err.internalQuery ?? sql;
    console.error(tag, pos, src.slice(Math.max(0, pos - 200), pos + 200), err.where);
    throw e;
  }
};
const read = async <T>(query: string, args: unknown[] = []): Promise<T> =>
  Object.values((await db.query(query, args)).rows[0] ?? {})[0] as T;
const login = async (u: string | null) => {
  await db.exec("RESET ROLE");
  await read("SELECT set_config('test.uid',$1,false)", [u ?? ""]);
  await db.exec("SET ROLE " + (u ? "authenticated" : "anon"));
};
const register = (n: number) => read<string>("SELECT public.caderno_media_register($1)", [path(n)]);
const mediaId = (url: string) => url.split("/").at(-1)!;
const html = (url: string) => '<p>Resumo</p><img src="' + url + '">';
const resolve = async (url: string) => {
  await db.exec("RESET ROLE; SET ROLE service_role;");
  const value = await read<string | null>("SELECT public.caderno_media_delivery($1)", [
    mediaId(url),
  ]);
  await db.exec("RESET ROLE");
  return value;
};

beforeAll(async () => {
  db = new PGlite();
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
  for (const tag of [
    "0008_create_flashcards_module",
    "0010_flashcard_image_side",
    "0015_summaries",
    "0016_community_decks_duplicates",
    "0024_image_flashcard_decks",
    "0025_multiple_flashcard_deck_images",
    "0029_study_kits",
    "0034_study_kit_shared_images",
    "0036_private_study_groups",
  ])
    await migrate(tag);
  await db.query("INSERT INTO auth.users VALUES($1),($2),($3)", [A, B, C]);
  await db.query("INSERT INTO profiles VALUES($1,'Ana'),($2,'Beto'),($3,'Caio')", [A, B, C]);
  for (const n of [10, 11, 12, 13, 14, 15, 16])
    await db.query(
      "INSERT INTO storage.objects VALUES('question-images',$1,'{\"mimetype\":\"image/png\"}')",
      [path(n)],
    );
  await migrate("0048_revocable_media_links");
  await migrate("0049_media_copy_grants");
  await migrate("0050_media_share_validation");
  await migrate("0080_flashcard_faces");
}, 30000);
afterAll(async () => {
  await db?.close();
});

describe("referências revogáveis de imagens", () => {
  it("registra apenas objeto raster próprio e não permite consultar caminho ao anônimo/autenticado", async () => {
    await login(B);
    await expect(register(10)).rejects.toThrow("Imagem indisponível");
    await login(A);
    const url = await register(10);
    expect(url).toMatch(/^https:\/\/cadernomq\.lovable\.app\/api\/media\/[0-9a-f-]{36}$/);
    expect(await register(10)).toBe(url);
    expect(await read("SELECT count(*)::int FROM storage.objects WHERE name=$1", [path(10)])).toBe(
      0,
    );
    expect(await read("SELECT count(*)::int FROM storage.objects WHERE name=$1", [path(11)])).toBe(
      1,
    );
    expect(url).not.toContain(A);
    await expect(
      read("SELECT public.caderno_media_delivery($1)", [mediaId(url)]),
    ).rejects.toThrow();
    await login(null);
    await expect(register(10)).rejects.toThrow();
    expect(await resolve(url)).toBe(path(10));
    await db.query(
      "UPDATE caderno_media_internal.assets SET created_at=now()-interval '2 days' WHERE id=$1",
      [mediaId(url)],
    );
    expect(await resolve(url)).toBeNull();
  });
  it("revoga referência após remover último vínculo, sem apagar o objeto e sem depender de prazo de rascunho", async () => {
    await login(A);
    const url = await register(11);
    const s = await read<string>(
      "INSERT INTO summaries(user_id,title,area,subject,content,is_public) VALUES($1,'Resumo','Cardio','ECG',$2,false) RETURNING id",
      [A, html(url)],
    );
    expect(await resolve(url)).toBe(path(11));
    await login(A);
    expect(await read("SELECT public.caderno_media_can_delete($1)", [path(11)])).toBe(false);
    await db.query("UPDATE summaries SET content='<p>Removida</p>' WHERE id=$1", [s]);
    expect(await resolve(url)).toBeNull();
    await login(A);
    expect(await read("SELECT public.caderno_media_can_delete($1)", [path(11)])).toBe(true);
    expect(await register(11)).toBe(url);
    expect(await resolve(url)).toBeNull(); // registration retry must never renew removed URL
  });
  it("referência estrangeira não autorizada não prolonga acesso e não gera grant por fork", async () => {
    await login(A);
    const url = await register(12);
    const source = await read<string>(
      "INSERT INTO summaries(user_id,title,area,subject,content,is_public) VALUES($1,'Privada','Cardio','ECG',$2,false) RETURNING id",
      [A, html(url)],
    );
    await login(B);
    const fake = await read<string>(
      "INSERT INTO summaries(user_id,title,area,subject,content,is_public) VALUES($1,'Tentativa','Cardio','ECG',$2,true) RETURNING id",
      [B, html(url)],
    );
    await login(C);
    await read("SELECT fork_summary($1)", [fake]);
    await login(A);
    await db.query("DELETE FROM summaries WHERE id=$1", [source]);
    expect(await resolve(url)).toBeNull();
  });
  it("cópia legítima pública preserva a mídia depois que o original é apagado", async () => {
    await login(A);
    const url = await register(13);
    const source = await read<string>(
      "INSERT INTO summaries(user_id,title,area,subject,content,is_public) VALUES($1,'Público','Cardio','ECG',$2,true) RETURNING id",
      [A, html(url)],
    );
    await login(B);
    const copy = await read<string>("SELECT fork_summary($1)", [source]);
    await login(A);
    await db.query("DELETE FROM summaries WHERE id=$1", [source]);
    expect(await resolve(url)).toBe(path(13));
    await login(B);
    await db.query("DELETE FROM summaries WHERE id=$1", [copy]);
    expect(await resolve(url)).toBeNull();
  });
  it("baralho com foto gerenciada pode ser compartilhado em kit e importado sem perder a foto", async () => {
    await login(A);
    const url = await register(14);
    const d = await read<string>(
      "INSERT INTO flashcard_decks(user_id,name,area,subject) VALUES($1,'Deck','Cardio','ECG') RETURNING id",
      [A],
    );
    await db.query(
      "INSERT INTO flashcards(user_id,deck_id,front,back,image) VALUES($1,$2,'F','B',$3)",
      [A, d, url],
    );
    const src =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aJ1kAAAAASUVORK5CYII=";
    await read("SELECT import_flashcard_deck_images($1,'Kit','[]',$2::jsonb)", [
      d,
      JSON.stringify([
        {
          front: "",
          back: "",
          area: "Geral",
          subject: "ECG",
          front_images: [src],
          back_images: [src, src],
        },
      ]),
    ]);
    const k = id(100);
    await read("SELECT study_kit_save($1,'Kit','',$2::jsonb)", [
      k,
      JSON.stringify([{ kind: "deck", id: d }]),
    ]);
    const edition = await read<string>("SELECT study_kit_share($1,'community')", [k]);
    await login(B);
    const imported = await read<{ id: string }>(
      "SELECT study_kit_import($1,$2,$3::jsonb,true,true)",
      [
        edition,
        id(101),
        JSON.stringify({ ["deck:" + d]: { area: "Sem vínculo", subject: "Sem vínculo" } }),
      ],
    );
    expect(imported.id).toBeTruthy();
    const copied = await read<string>("SELECT id FROM flashcards WHERE user_id=$1 AND image=$2", [
      B,
      url,
    ]);
    expect(copied).toBeTruthy();
    expect(
      await read("SELECT back_images FROM flashcards WHERE user_id=$1 AND front_count=1", [B]),
    ).toEqual([src, src]);
    await login(A);
    await read("SELECT study_kit_withdraw($1,false)", [k]);
    await db.query("DELETE FROM flashcard_decks WHERE id=$1", [d]);
    expect(await resolve(url)).toBe(path(14));
    await login(B);
    await db.query("DELETE FROM flashcards WHERE id=$1", [copied]);
    expect(await resolve(url)).toBeNull();
  });
  it("material de grupo mantém a imagem e a cópia só após importação autorizada", async () => {
    await login(A);
    const url = await register(15);
    const source = await read<string>(
      "INSERT INTO summaries(user_id,title,area,subject,content,is_public) VALUES($1,'Grupo','Cardio','ECG',$2,false) RETURNING id",
      [A, html(url)],
    );
    const group = await read<string>("SELECT study_group_create('Grupo','')");
    const invite = await read<string>("SELECT study_group_invite($1)", [group]);
    await read("SELECT study_group_share($1,$2,'summary',$3,'',true,'{}')", [
      group,
      id(120),
      source,
    ]);
    await db.exec("RESET ROLE");
    const material = await read<string>("SELECT id FROM study_group_materials WHERE group_id=$1", [
      group,
    ]);
    await login(B);
    await read("SELECT study_group_join($1)", [invite]);
    await login(A);
    await read("SELECT study_group_manage($1,'approve',$2)", [group, B]);
    await login(C);
    await expect(read("SELECT study_group_import($1,$2)", [group, material])).rejects.toThrow();
    await login(B);
    const copied = await read<{ id: string }>("SELECT study_group_import($1,$2)", [
      group,
      material,
    ]);
    expect(copied.id).toBeTruthy();
    await login(A);
    await db.query("DELETE FROM summaries WHERE id=$1", [source]);
    expect(await resolve(url)).toBe(path(15));
    await db.exec("RESET ROLE");
    await db.query("DELETE FROM study_group_messages WHERE material_id=$1", [material]);
    await db.query("DELETE FROM study_group_materials WHERE id=$1", [material]);
    expect(await resolve(url)).toBe(path(15));
    await login(B);
    await db.query("DELETE FROM summaries WHERE id=$1", [copied.id]);
    expect(await resolve(url)).toBeNull();
  });
});

it("preserva imagens em cópia, exportação, edição e rollback", async () => {
  await login(A);
  const img =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aJ1kAAAAASUVORK5CYII=";
  const d = await read<string>(
    "INSERT INTO flashcard_decks(user_id,name,area,subject) VALUES($1,'Faces','Geral','Geral') RETURNING id",
    [A],
  );
  const card = await read<string>(
    "INSERT INTO flashcards(user_id,deck_id,front,back,front_images,back_images) VALUES($1,$2,'','',ARRAY[$3::text],ARRAY[$3::text,$3::text]) RETURNING id",
    [A, d, img],
  );
  const version = await read("SELECT media_version FROM flashcards WHERE id=$1", [card]);
  expect(await read("SELECT flashcard_photo($1,$2,2)", [card, version])).toBe(img);
  const fork = await read("SELECT fork_deck($1)", [d]);
  expect(await read("SELECT export_flashcard_deck($1)->'cards'->0->'back_images'", [fork])).toEqual(
    [img, img],
  );
  await db.query("UPDATE flashcards SET back_images=front_images WHERE id=$1", [card]);
  expect(await read("SELECT flashcard_photo($1,$2,0)", [card, version])).toBeNull();
  await login(B);
  expect(await read("SELECT flashcard_photo($1,$2,0)", [card, version])).toBeNull();
  await db.exec("RESET ROLE");
  await db.exec(await readFile(new URL("../../docs/0080-rollback.sql", import.meta.url), "utf8"));
  expect(
    await read("SELECT back_images FROM flashcard_faces_backup_0080 WHERE id=$1", [card]),
  ).toEqual([img]);
});
