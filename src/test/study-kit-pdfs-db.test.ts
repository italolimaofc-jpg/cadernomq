// @vitest-environment node
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";

it("só vincula PDFs prontos do dono e desvincula sem excluir o PDF original", async () => {
  const db = new PGlite();
  const id = (n: number) => `1c000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const a = id(1),
    b = id(2),
    ka = id(3),
    kb = id(4),
    da = id(5),
    dbb = id(6),
    pending = id(7);
  const as = async (owner: string | null) => {
    await db.exec("reset role");
    await db.query("select set_config('test.uid',$1,false)", [owner ?? ""]);
    await db.exec(`set role ${owner ? "authenticated" : "anon"}`);
  };
  const attach = (kit: string, pdf: string) =>
    db.query("select public.link_study_kit_pdf($1::uuid,$2::uuid) as linked", [kit, pdf]);
  const links = () => db.query("select kit_id,pdf_id,owner_id from public.study_kit_pdfs");
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema auth; grant usage on schema auth to authenticated,anon;
      create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid',true),'')::uuid $$;
      create table public.profiles(id uuid primary key, display_name text);
      create table public.public_questions(id uuid primary key,area text,subject text,statement text);
      create table public.questions(id uuid primary key,user_id uuid,area text,subject text,statement text);
      create schema storage; grant usage on schema storage to authenticated,anon;
      create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
      create table storage.objects(bucket_id text, name text, owner_id text, metadata jsonb default '{}');
      alter table storage.objects enable row level security;
      grant select,insert,update,delete on storage.objects to authenticated,anon;
    `);
    for (const tag of [
      "0008_create_flashcards_module",
      "0010_flashcard_image_side",
      "0015_summaries",
      "0016_community_decks_duplicates",
      "0024_image_flashcard_decks",
      "0025_multiple_flashcard_deck_images",
      "0029_study_kits",
      "0031_study_pdfs",
      "0032_study_kit_pdfs",
    ])
      await db.exec(
        await readFile(new URL(`../../drizzle/migrations/${tag}.sql`, import.meta.url), "utf8"),
      );
    await db.query("insert into auth.users(id) values ($1),($2)", [a, b]);
    await db.query(
      "insert into public.study_kits(id,owner_id,title) values ($1,$2,'A'),($3,$4,'B')",
      [ka, a, kb, b],
    );
    await db.query(
      `insert into public.study_pdfs(id,user_id,title,size_bytes,ready)
      values ($1,$2,'Documento A',24,true),($3,$4,'Documento B',25,true),($5,$2,'Incompleto',26,false)`,
      [da, a, dbb, b, pending],
    );

    await as(null);
    await expect(attach(ka, da)).rejects.toMatchObject({ code: "42501" });
    await as(a);
    await expect(attach(kb, da)).rejects.toMatchObject({ code: "42501" });
    await expect(attach(ka, dbb)).rejects.toMatchObject({ code: "42501" });
    await expect(attach(ka, pending)).rejects.toMatchObject({ code: "42501" });
    await expect(
      db.query("insert into public.study_kit_pdfs(kit_id,pdf_id,owner_id) values ($1,$2,$3)", [
        ka,
        dbb,
        a,
      ]),
    ).rejects.toMatchObject({ code: "42501" });
    for (let retry = 0; retry < 2; retry++)
      expect((await attach(ka, da)).rows).toEqual([{ linked: true }]);
    expect((await links()).rows).toEqual([{ kit_id: ka, pdf_id: da, owner_id: a }]);

    await as(b);
    expect((await links()).rows).toEqual([]);
    expect(
      (await db.query("delete from public.study_kit_pdfs where kit_id=$1 returning pdf_id", [ka]))
        .rows,
    ).toEqual([]);
    await expect(attach(ka, da)).rejects.toMatchObject({ code: "42501" });

    await as(a);
    expect(
      (await db.query("delete from public.study_kit_pdfs where kit_id=$1 returning pdf_id", [ka]))
        .rows,
    ).toEqual([{ pdf_id: da }]);
    expect((await db.query("select title from public.study_pdfs where id=$1", [da])).rows).toEqual([
      { title: "Documento A" },
    ]);
    await attach(ka, da);
    await as(null);
    await db.exec("reset role");
    await db.query("delete from public.study_kits where id=$1", [ka]);
    expect((await links()).rows).toEqual([]);
    expect((await db.query("select count(*)::int as n from public.study_pdfs")).rows).toEqual([
      { n: 3 },
    ]);
    await as(b);
    await attach(kb, dbb);
    await db.exec("reset role");
    await db.query("delete from public.study_pdfs where id=$1", [dbb]);
    expect((await links()).rows).toEqual([]);
  } finally {
    await db.close();
  }
}, 20_000);
