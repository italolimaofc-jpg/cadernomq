// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { it, expect } from "vitest";

it("isolates groups and profiles; credits unique, linked study activities and goals exactly once", async () => {
  const db = new PGlite();
  const id = (n: number) => "abc00000-0000-4000-8000-" + String(n).padStart(12, "0");
  const A = id(1),
    B = id(2),
    C = id(3),
    Q = id(4),
    Q2 = id(5),
    Q3 = id(6),
    D = id(7),
    F = id(8);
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
    await db.query(
      "insert into public_questions values($1,'Cardiologia','Asma','Q','[]','A','Exp','{}','multipla_escolha'),($2,'Cardiologia','Asma','Q2','[]','A','Exp','{}','multipla_escolha'),($3,'Pediatria','Asma','Q3','[]','A','Exp','{}','multipla_escolha')",
      [Q, Q2, Q3],
    );
    await db.query(
      "insert into flashcard_decks(id,user_id,name,area,subject) values($1,$2,'Baralho','Cardiologia','Asma')",
      [D, B],
    );
    await db.query(
      "insert into flashcards(id,user_id,deck_id,front,back,area,subject) values($1,$2,$3,'Frente','Verso','Pediatria','Outro')",
      [F, B, D],
    );
    await as(A);
    const priv = await read<string>("select study_group_create('Privado','')");
    const pub = await read<string>(
      "select study_group_create_v2('Público','','direct','public',true)",
    );
    const off = await read<string>(
      "select study_group_create_v2('Sem competição','','direct','public',false)",
    );
    const day = await read<string>("select (now() at time zone 'America/Sao_Paulo')::date::text");
    await read(
      "select study_competition_create_goal($1,$2::date,'question','Cardiologia','Asma',2,50)",
      [pub, day],
    );
    await read(
      "select study_competition_create_goal($1,$2::date,'deck','Cardiologia','Asma',1,20)",
      [pub, day],
    );
    await as(B);
    const discovered = await read<Array<{ id: string }>>("select study_group_discover('',0)");
    expect(discovered.map((g) => g.id)).toContain(pub);
    expect(discovered.map((g) => g.id)).not.toContain(priv);
    await expect(read("select study_group_join_public($1)", [priv])).rejects.toThrow(
      "Grupo indisponível",
    );
    await expect(read("select study_group_messages_list($1)", [pub])).rejects.toThrow(
      "Grupo indisponível",
    );
    await read("select study_group_join_public($1)", [pub]);
    await read("select study_group_join_public($1)", [pub]);
    await read("select study_group_join_public($1)", [off]);
    await expect(
      read(
        "select study_competition_create_goal($1,$2::date,'question','Cardiologia','Asma',2,50)",
        [pub, day],
      ),
    ).rejects.toThrow("Apenas administradores");
    await expect(read("select study_competition_ranking($1,'week',0)", [off])).rejects.toThrow(
      "Competição indisponível",
    );
    const answer = async (q: string) =>
      db.query(
        "insert into user_answers(user_id,question_id,bank,selected,correct) values($1,$2,'public','A',true) on conflict(user_id,question_id,bank) do update set answered_at=clock_timestamp()",
        [B, q],
      );
    await answer(Q);
    await answer(Q);
    await answer(Q2);
    await answer(Q3);
    await db.query(
      "insert into flashcard_reviews(id,user_id,card_id,rating) values($1,$2,$3,'sei'),($4,$2,$3,'sei')",
      [id(9), B, F, id(10)],
    );
    const goals = await read<{ goals: { progress: number }[] }>(
      "select study_competition_goals_today($1)",
      [pub],
    );
    expect(goals.goals.map((g) => g.progress)).toEqual([2, 1]);
    for (const period of ["week", "month", "all"]) {
      const rank = await read<{
        me: { points: number; rank: number };
        podium: { points: number }[];
        total: number;
      }>("select study_competition_ranking($1,$2,0)", [pub, period]);
      expect(rank.me.points).toBe(77);
      expect(rank.me.rank).toBe(1);
      expect(rank.podium).toHaveLength(1);
      expect(rank.total).toBe(2);
    }
    await expect(read("select * from study_competition_events")).rejects.toThrow();
    await expect(read("select caderno_profile_save($1,'Outro',null)", [A])).rejects.toThrow();
    const avatar = B + "/" + id(21) + ".jpg";
    await expect(
      db.query("insert into storage.objects values('caderno-profile-avatars',$1)", [
        A + "/" + id(21) + ".jpg",
      ]),
    ).rejects.toThrow();
    await db.query("insert into storage.objects values('caderno-profile-avatars',$1)", [avatar]);
    await expect(
      read("select caderno_profile_save($1,'Beto Editado',$2)", [B, A + "/" + id(21) + ".jpg"]),
    ).rejects.toThrow("Foto indisponível");
    await read("select caderno_profile_save($1,'Beto Editado',$2)", [B, avatar]);
    const rank = await read<{ me: { name: string; avatar_path: string } }>(
      "select study_competition_ranking($1,'week',0)",
      [pub],
    );
    expect(rank.me.name).toBe("Beto Editado");
    expect(rank.me.avatar_path).toBe(avatar);
    await as(A);
    await read("select study_group_set_competition($1,false)", [pub]);
    await as(B);
    await expect(read("select study_competition_ranking($1,'week',0)", [pub])).rejects.toThrow(
      "Competição indisponível",
    );
    await as(A);
    await read("select study_group_set_competition($1,true)", [pub]);
    await read("select study_group_manage($1,'remove',$2)", [pub, B]);
    await as(B);
    await expect(read("select study_group_join_public($1)", [pub])).rejects.toThrow(
      "Grupo indisponível",
    );
    await as(C);
    await expect(read("select study_competition_ranking($1,'week',0)", [priv])).rejects.toThrow(
      "Competição indisponível",
    );
    await as(null);
    await expect(read("select study_group_discover('',0)")).rejects.toThrow();
  } finally {
    await db.close();
  }
}, 30000);
