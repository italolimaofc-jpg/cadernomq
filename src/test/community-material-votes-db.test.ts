// @vitest-environment node
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";

it("counts one vote per account for public materials, hides private materials and voter identities", async () => {
  const db = new PGlite();
  const id = (n: number) => `abc00000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const a = id(1),
    b = id(2),
    pub = id(3),
    hidden = id(4),
    gone = id(5);
  try {
    await db.exec(`
      create role anon; create role authenticated; create schema auth;
      grant usage on schema auth to authenticated,anon;
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid',true),'')::uuid $$;
      create table auth.users(id uuid primary key);
      create table public.summaries(id uuid primary key, is_public boolean not null);
      create table public.flashcard_decks(id uuid primary key, is_public boolean not null);
      create table public.notebook_publications(id uuid primary key);
      create table public.study_kit_editions(id uuid primary key, visibility text, revoked_at timestamptz);
    `);
    await db.exec(
      await readFile(
        new URL("../../drizzle/migrations/0062_community_material_votes.sql", import.meta.url),
        "utf8",
      ),
    );
    await db.query("insert into auth.users values ($1),($2)", [a, b]);
    await db.query("insert into summaries values($1,true),($2,false),($3,true)", [
      pub,
      hidden,
      gone,
    ]);
    await db.query("insert into flashcard_decks values($1,true),($2,false)", [pub, hidden]);
    await db.query("insert into notebook_publications values($1)", [pub]);
    await db.query(
      "insert into study_kit_editions values($1,'community',null),($2,'link',null),($3,'community',now())",
      [pub, hidden, gone],
    );
    const as = async (who: string | null) => {
      await db.exec("reset role");
      await db.query("select set_config('test.uid',$1,false)", [who ?? ""]);
      await db.exec(`set role ${who ? "authenticated" : "anon"}`);
    };
    const counts = async (kind: string, ids: string[]) =>
      (await db.query("select * from community_material_vote_counts($1,$2::uuid[])", [kind, ids]))
        .rows;
    const vote = async (kind: string, target: string, value: number) =>
      (
        await db.query<{ state: { likes: number; dislikes: number; my_vote: number } }>(
          "select community_material_vote_set($1,$2,$3::smallint) as state",
          [kind, target, value],
        )
      ).rows[0]!.state;
    await as(null);
    await expect(counts("summary", [pub])).rejects.toThrow(/permission denied/);
    await expect(vote("summary", pub, 1)).rejects.toThrow(/permission denied/);
    await as(a);
    for (const kind of ["summary", "deck", "notebook", "kit"]) {
      expect(await counts(kind, [pub, hidden, pub])).toEqual([
        { material_id: pub, likes: 0, dislikes: 0, my_vote: 0 },
      ]);
      await expect(vote(kind, hidden, 1)).rejects.toThrow(/indisponivel/);
      expect(await vote(kind, pub, 1)).toMatchObject({ likes: 1, dislikes: 0, my_vote: 1 });
      expect(await vote(kind, pub, 1)).toMatchObject({ likes: 1, dislikes: 0, my_vote: 1 });
    }
    await expect(vote("kit", gone, 1)).rejects.toThrow(/indisponivel/);
    await expect(vote("summary", pub, 2)).rejects.toThrow(/invalido/);
    await expect(db.query("select * from community_material_votes")).rejects.toThrow(
      /permission denied/,
    );
    await expect(db.query("delete from community_material_votes")).rejects.toThrow(
      /permission denied/,
    );
    await as(b);
    expect(await counts("summary", [pub])).toEqual([
      { material_id: pub, likes: 1, dislikes: 0, my_vote: 0 },
    ]);
    expect(await vote("summary", pub, -1)).toMatchObject({ likes: 1, dislikes: 1, my_vote: -1 });
    await as(a);
    expect(await vote("summary", pub, -1)).toMatchObject({ likes: 0, dislikes: 2, my_vote: -1 });
    expect(await vote("summary", pub, 0)).toMatchObject({ likes: 0, dislikes: 1, my_vote: 0 });
    expect(await vote("summary", pub, 0)).toMatchObject({ likes: 0, dislikes: 1, my_vote: 0 });
    expect(await vote("summary", gone, 1)).toMatchObject({ likes: 1 });
    await db.exec("reset role");
    await db.query("delete from summaries where id=$1", [gone]);
    expect(
      (
        await db.query(
          "select * from community_material_votes where kind='summary' and material_id=$1",
          [gone],
        )
      ).rows,
    ).toHaveLength(0);
    await db.query("update summaries set is_public=false where id=$1", [pub]);
    await db.query("update study_kit_editions set revoked_at=now() where id=$1", [pub]);
    await as(a);
    expect(await counts("summary", [pub])).toHaveLength(0);
    expect(await counts("kit", [pub])).toHaveLength(0);
    await expect(vote("summary", pub, 1)).rejects.toThrow(/indisponivel/);
    await expect(vote("kit", pub, -1)).rejects.toThrow(/indisponivel/);
  } finally {
    await db.close();
  }
}, 30000);
