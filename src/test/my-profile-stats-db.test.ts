// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { it, expect } from "vitest";

it("self stats count only the authenticated user's answers and distinct reviewed cards with member-profile semantics", async () => {
  const db = new PGlite();
  const id = (n: number) => "abc00000-0000-4000-8000-" + String(n).padStart(12, "0");
  const A = id(1), B = id(2), C = id(3);
  const read = async (user: string) => (await db.query("select public.caderno_my_profile_stats($1) as stats", [user])).rows[0];
  const as = async (user: string | null) => {
    await db.exec("reset role");
    await db.query("select set_config('test.uid',$1,false)", [user ?? ""]);
    await db.exec("set role " + (user ? "authenticated" : "anon"));
  };
  try {
    await db.exec(
      "create role anon; create role authenticated; create schema auth; " +
      "grant usage on schema auth to anon,authenticated; " +
      "create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid',true),'')::uuid$$; " +
      "create table public.user_answers(user_id uuid not null,result text); " +
      "create table public.flashcard_reviews(user_id uuid not null,card_id uuid not null); " +
      "alter table public.user_answers enable row level security; " +
      "alter table public.flashcard_reviews enable row level security; " +
      "grant select on public.user_answers,public.flashcard_reviews to authenticated; " +
      "create policy own_answers on public.user_answers for select to authenticated using (auth.uid()=user_id); " +
      "create policy own_reviews on public.flashcard_reviews for select to authenticated using (auth.uid()=user_id);"
    );
    await db.exec(await readFile(new URL("../../drizzle/migrations/0094_my_profile_stats.sql", import.meta.url), "utf8"));
    await db.query("insert into public.user_answers values ($1,'acertou'),($1,'acertou'),($1,'errou'),($1,'parcial'),($1,null),($2,'acertou')", [A, B]);
    await db.query("insert into public.flashcard_reviews values ($1,$3),($1,$3),($1,$4),($2,$3)", [A,B,id(4),id(5)]);
    await as(A);
    expect(await read(A)).toEqual({ stats: { questions: 5, accuracy: 50, flashcards: 2 } });
    await expect(read(B)).rejects.toThrow("Estatísticas indisponíveis");
    await expect(db.query("select public.caderno_my_profile_stats(null)")).rejects.toThrow("Estatísticas indisponíveis");
    await as(B);
    expect(await read(B)).toEqual({ stats: { questions: 1, accuracy: 100, flashcards: 1 } });
    await expect(read(A)).rejects.toThrow("Estatísticas indisponíveis");
    await as(C);
    expect(await read(C)).toEqual({ stats: { questions: 0, accuracy: null, flashcards: 0 } });
    await as(null);
    await expect(read(A)).rejects.toThrow(/permission denied/);
    await db.exec("reset role; set role authenticated");
    await expect(read(A)).rejects.toThrow("Estatísticas indisponíveis");
    await db.exec("reset role");
    const acl = (await db.query("select prosecdef, has_function_privilege('anon','public.caderno_my_profile_stats(uuid)','EXECUTE') as anon_execute,has_function_privilege('authenticated','public.caderno_my_profile_stats(uuid)','EXECUTE') as auth_execute from pg_proc where oid='public.caderno_my_profile_stats(uuid)'::regprocedure")).rows[0];
    expect(acl).toEqual({ prosecdef: false, anon_execute: false, auth_execute: true });
    expect((await db.query("select count(*)::int as n from public.user_answers")).rows[0]).toEqual({ n: 6 });
    expect((await db.query("select count(*)::int as n from public.flashcard_reviews")).rows[0]).toEqual({ n: 4 });
  } finally {
    await db.close();
  }
}, 30_000);