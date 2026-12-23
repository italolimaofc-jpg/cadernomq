// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { it, expect } from "vitest";

it("keeps private conversation previews and cover objects isolated, and public covers discoverable", async () => {
  const db = new PGlite();
  const id = (n: number) => "abc00000-0000-4000-8000-" + String(n).padStart(12, "0");
  const A = id(1),
    B = id(2),
    C = id(3);
  const read = async <T>(q: string, args: unknown[] = []): Promise<T> =>
    Object.values((await db.query(q, args)).rows[0] ?? {})[0] as T;
  const as = async (u: string | null) => {
    await db.exec("reset role");
    await read("select set_config('test.uid',$1,false)", [u ?? ""]);
    await db.exec("set role " + (u ? "authenticated" : "anon"));
  };
  try {
    await db.exec(`
 create role anon;create role authenticated;create role service_role;
 create schema auth;create table auth.users(id uuid primary key);grant usage on schema auth to anon,authenticated;
 create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid',true),'')::uuid $$;
 create schema storage;grant usage on schema storage to authenticated;create table storage.objects(bucket_id text,name text);alter table storage.objects enable row level security;grant select,insert,delete on storage.objects to authenticated;
 create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
 create table public.profiles(id uuid primary key,display_name text);
 create table public.public_questions(id uuid primary key,area text,subject text,statement text,options jsonb,answer text,explanation text,images text[],tipo text);
 create table public.questions(id uuid primary key default gen_random_uuid(),user_id uuid,area text,subject text,statement text,options jsonb,answer text,explanation text,images text[],source text);
 create table public.user_answers(id uuid primary key default gen_random_uuid(),user_id uuid not null,question_id uuid not null,bank text not null,selected text not null,correct boolean not null,answered_at timestamptz not null default now(),unique(user_id,question_id,bank));
 alter table public.user_answers enable row level security;grant insert,select,update on public.user_answers to authenticated;
 create policy own on public.user_answers for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
 create table public.notebook_publications(id uuid primary key,owner_id uuid,title text,cover_mime text,published_at timestamptz);
 create table public.notebook_publication_questions(publication_id uuid);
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
      "0037_study_group_join_modes",
      "0042_study_group_competitions",
      "0043_study_group_conversations",
    ]) {
      await db.exec(
        await readFile(
          new URL("../../drizzle/migrations/" + tag + ".sql", import.meta.url),
          "utf8",
        ),
      );
    }
    await db.query("insert into auth.users select unnest($1::uuid[])", [[A, B, C]]);
    await db.query(
      "insert into profiles(id,display_name) values($1,'Ana'),($2,'Beto'),($3,'Caio')",
      [A, B, C],
    );

    await as(A);
    const priv = await read<string>("select study_group_create('Privado','')");
    const pub = await read<string>(
      "select study_group_create_v2('Aberto','','direct','public',false)",
    );
    const path = priv + "/" + id(30) + ".jpg";
    const pubPath = pub + "/" + id(31) + ".jpg";
    const second = priv + "/" + id(32) + ".jpg";
    const token = await read<string>("select study_group_invite($1)", [priv]);
    const seq = await read<number>("select study_group_send($1,$2,'Mensagem privada',null)", [
      priv,
      id(50),
    ]);
    await db.query(
      "insert into storage.objects values('caderno-group-covers',$1),('caderno-group-covers',$2)",
      [path, pubPath],
    );
    await expect(read("select study_group_set_cover($1,$2)", [priv, pubPath])).rejects.toThrow(
      "Foto indisponível",
    );
    await read("select study_group_set_cover($1,$2)", [priv, path]);
    await read("select study_group_set_cover($1,$2)", [pub, pubPath]);
    expect(await read("select count(*)::int from storage.objects where name=$1", [path])).toBe(1);
    await db.query("delete from storage.objects where name=$1", [path]); // referenced object protected
    expect(await read("select count(*)::int from storage.objects where name=$1", [path])).toBe(1);

    await as(B);
    expect(await read("select count(*)::int from storage.objects where name=$1", [path])).toBe(0);
    expect(await read("select count(*)::int from storage.objects where name=$1", [pubPath])).toBe(
      1,
    );
    expect(await read("select study_group_list()")).toEqual([]);
    await expect(read("select study_group_set_cover($1,null)", [priv])).rejects.toThrow(
      "Apenas administradores",
    );
    await expect(
      db.query("insert into storage.objects values('caderno-group-covers',$1)", [second]),
    ).rejects.toThrow();
    const discovered = await read<{ id: string; cover_path: string }[]>(
      "select study_group_discover('',0)",
    );
    expect(discovered).toEqual([expect.objectContaining({ id: pub, cover_path: pubPath })]);
    await read("select study_group_join($1)", [token]);
    const pending = await read<Record<string, unknown>[]>("select study_group_list()");
    expect(pending[0]).toMatchObject({
      id: priv,
      active: false,
      cover_path: null,
      latest_preview: null,
      latest_at: null,
    });
    expect(await read("select count(*)::int from storage.objects where name=$1", [path])).toBe(0);
    await as(A);
    await read("select study_group_manage($1,'approve',$2)", [priv, B]);
    await as(B);
    const active = await read<Record<string, unknown>[]>("select study_group_list()");
    expect(active[0]).toMatchObject({
      id: priv,
      active: true,
      cover_path: path,
      latest_preview: "Mensagem privada",
      latest_author: "Ana",
      unread: 1,
    });
    expect(await read("select count(*)::int from storage.objects where name=$1", [path])).toBe(1);
    await read("select study_group_mark_read($1,$2)", [priv, seq]);
    expect((await read<Record<string, unknown>[]>("select study_group_list()"))[0]).toMatchObject({
      unread: 0,
    });
    await expect(read("select study_group_set_cover($1,$2)", [priv, path])).rejects.toThrow(
      "Apenas administradores",
    );
    await as(A);
    await db.query("insert into storage.objects values('caderno-group-covers',$1)", [second]);
    expect(await read("select study_group_set_cover($1,$2)", [priv, second])).toBe(path);
    await db.query("delete from storage.objects where name=$1", [path]);
    expect(await read("select count(*)::int from storage.objects where name=$1", [path])).toBe(0);
    await as(B);
    await read("select study_group_join_public($1)", [pub]);
    await as(A);
    await read("select study_group_manage($1,'remove',$2)", [pub, B]);
    expect(await read("select study_group_set_cover($1,null)", [priv])).toBe(second);
    await as(B);
    expect(await read("select count(*)::int from storage.objects where name=$1", [pubPath])).toBe(
      0,
    );
    expect(await read("select count(*)::int from storage.objects where name=$1", [second])).toBe(0);
    await as(C);
    expect(await read("select study_group_list()")).toEqual([]);
    await as(null);
    await expect(read("select study_group_list()")).rejects.toThrow();
    await expect(read("select study_group_set_cover($1,null)", [priv])).rejects.toThrow();
  } finally {
    await db.close();
  }
}, 30_000);
