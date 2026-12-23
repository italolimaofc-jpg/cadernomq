// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { it, expect } from "vitest";

it("draws common stable daily goals, records progress before opening the competition, and rejects manual creation", async () => {
  const db = new PGlite();
  const id = (n: number) => "abc00000-0000-4000-8000-" + String(n).padStart(12, "0");
  const A = id(1),
    B = id(2),
    C = id(3),
    Q = id(4),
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
      "0043_study_group_conversations",
      "0044_automatic_group_goals",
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
      "insert into public_questions values($1,'Cardiologia','IC','Q','[]','A','Exp','{}','multipla_escolha')",
      [Q],
    );
    await db.query(
      "insert into flashcard_decks(id,user_id,name,area,subject,is_public) values($1,$2,'Baralho público','Cardiologia','IC',true)",
      [D, B],
    );
    await db.query(
      "insert into flashcards(id,user_id,deck_id,front,back,area,subject) values($1,$2,$3,'Frente','Verso','Cardiologia','IC')",
      [F, B, D],
    );
    await as(A);
    const g = await read<string>("select study_group_create_v2('Grupo','','direct','public',true)");
    const other = await read<string>(
      "select study_group_create_v2('Outro','','direct','public',false)",
    );
    await as(B);
    await read("select study_group_join_public($1)", [g]);
    await read("select study_group_join_public($1)", [other]);
    // Normal study before first viewing the goals must already count.
    await db.query(
      "insert into user_answers(user_id,question_id,bank,selected,correct) values($1,$2,'public','A',true)",
      [B, Q],
    );
    await db.query(
      "insert into flashcard_reviews(id,user_id,card_id,rating) values($1,$2,$3,'sei'),($4,$2,$3,'sei')",
      [id(9), B, F, id(10)],
    );
    type Goal = {
      id: string;
      kind: string;
      area: string;
      subject: string;
      target: number;
      bonus: number;
      progress: number;
      automatic: boolean;
    };
    const b = await read<{ day: string; goals: Goal[] }>(
      "select study_competition_goals_today($1)",
      [g],
    );
    expect(b.goals.map((x) => [x.kind, x.target, x.progress, x.automatic])).toEqual([
      ["question", 1, 1, true],
      ["deck", 1, 1, true],
    ]);
    const rank = await read<{ me: { points: number } }>(
      "select study_competition_ranking($1,'week',0)",
      [g],
    );
    expect(rank.me.points).toBe(6);
    await as(A);
    const a = await read<{ day: string; goals: Goal[] }>(
      "select study_competition_goals_today($1)",
      [g],
    );
    expect(a.goals.map((x) => ({ ...x, progress: 1 }))).toEqual(b.goals);
    expect(a.goals.map((x) => x.progress)).toEqual([0, 0]);
    expect(await read("select study_competition_goals_today($1)", [g])).toEqual(a);
    await expect(
      read(
        "select study_competition_create_goal($1,$2::date,'question','Cardiologia','IC',1,100)",
        [g, a.day],
      ),
    ).rejects.toThrow("sorteadas automaticamente");
    await expect(read("select study_competition_goals_today($1)", [other])).rejects.toThrow(
      "Competição indisponível",
    );
    await as(C);
    await expect(read("select study_competition_goals_today($1)", [g])).rejects.toThrow(
      "Competição indisponível",
    );
    await expect(
      read("select caderno_groups_internal.ensure_daily_goals($1,current_date)", [g]),
    ).rejects.toThrow();
    await db.exec("reset role");
    expect(await read("select count(*)::int from caderno_groups_internal.goal_catalog_day")).toBe(
      1,
    );
    expect(
      await read("select count(*)::int from public.study_competition_goals where group_id=$1", [g]),
    ).toBe(2);
    // Simulate the next Brasilia day by moving the prior rows to yesterday and
    // emptying public decks. The new date uses the official catalog fallback without
    // reading private deck metadata.
    await db.exec(
      "update public.study_competition_goals set day=day-1; update caderno_groups_internal.goal_draw_day set day=day-1; delete from caderno_groups_internal.goal_catalog_day; update public.flashcard_decks set is_public=false",
    );
    await as(A);
    const next = await read<{ day: string; goals: Goal[] }>(
      "select study_competition_goals_today($1)",
      [g],
    );
    expect(next.goals.map((x) => x.id)).not.toEqual(a.goals.map((x) => x.id));
    expect(next.goals[1]).toMatchObject({
      kind: "deck",
      area: "Cardiologia",
      subject: "IC",
      source: "catalog",
      automatic: true,
    });
    expect(next.goals[1]!.target).toBeGreaterThanOrEqual(10);
    await as(B);
    expect(
      (await read<{ goals: Goal[] }>("select study_competition_goals_today($1)", [g])).goals.map(
        (x) => x.id,
      ),
    ).toEqual(next.goals.map((x) => x.id));
    await as(A);
    const sharedGroup = await read<string>(
      "select study_group_create_v2('Só compartilhou baralho','','direct','public',true)",
    );
    await db.exec("reset role");
    await db.query(
      "insert into public.study_group_materials(group_id,author_id,kind,title,area,subject,allow_import,payload) values($1,$2,'deck','ECG','Cardiologia','ECG',true,$3::jsonb)",
      [sharedGroup, A, JSON.stringify({ items: [{ cards: [{ front: "Q", back: "A" }] }] })],
    );
    await as(A);
    const local = await read<{ goals: Goal[] }>("select study_competition_goals_today($1)", [
      sharedGroup,
    ]);
    expect(local.goals[1]).toMatchObject({
      kind: "deck",
      area: "Cardiologia",
      source: "group",
      target: 1,
    });
    await as(B);
    await expect(read("select study_competition_goals_today($1)", [sharedGroup])).rejects.toThrow(
      "Competição indisponível",
    );
    await as(null);
    await expect(read("select study_competition_goals_today($1)", [g])).rejects.toThrow();
  } finally {
    await db.close();
  }
}, 30_000);
