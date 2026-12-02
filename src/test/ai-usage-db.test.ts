// @vitest-environment node
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
const db = new PGlite();
const admin = "00000000-0000-0000-0000-000000000001";
const ordinary = "00000000-0000-0000-0000-000000000002";
beforeAll(async () => {
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.user', true), '')::uuid $$;
    create type public.app_role as enum ('admin', 'user');
    create table public.user_roles(user_id uuid, role public.app_role);
    insert into public.user_roles values ('${admin}', 'admin');
    create function public.has_role(_user_id uuid, _role public.app_role) returns boolean language sql stable as $$ select exists(select 1 from public.user_roles where user_id=_user_id and role=_role) $$;
  `);
  await db.exec(await readFile(new URL("../../drizzle/migrations/0011_ai_usage_guard.sql", import.meta.url), "utf8"));
}, 30000);
afterAll(async () => { await db.close(); });
async function asUser(id: string) { await db.query("select set_config('test.user', $1, false)", [id]); }
describe("Regras de IA executadas no PostgreSQL", () => {
  it("nega consumo de créditos a usuário comum", async () => {
    await asUser(ordinary);
    await expect(db.query("select public.reserve_ai_usage('extractQuestions','workspace')")).rejects.toThrow("AI_ADMIN_ONLY");
  });
  it("permite chave própria e registra o dono da chamada", async () => {
    await asUser(ordinary);
    await db.query("select public.reserve_ai_usage('extractQuestions','byok')");
    const result = await db.query<{ user_id: string; source: string }>("select user_id, source from public.ai_usage where user_id=$1", [ordinary]);
    expect(result.rows).toEqual([{ user_id: ordinary, source: "byok" }]);
  });
  it("permite a chamada 300 e rejeita a 301 em 24 horas", async () => {
    await asUser(admin);
    await db.query("insert into public.ai_usage(user_id,fn,source) select $1,'deepenChat','workspace' from generate_series(1,299)", [admin]);
    await db.query("select public.reserve_ai_usage('generateFlashcards','workspace')");
    await expect(db.query("select public.reserve_ai_usage('deepenChat','workspace')")).rejects.toThrow("AI_DAILY_LIMIT");
    const result = await db.query<{ count: number }>("select count(*)::int as count from public.ai_usage where user_id=$1 and source='workspace'", [admin]);
    expect(result.rows[0]?.count).toBe(300);
  });
  it("libera novamente quando as chamadas têm mais de 24 horas", async () => {
    await asUser(admin);
    await db.query("update public.ai_usage set created_at=now()-interval '25 hours' where user_id=$1", [admin]);
    await expect(db.query("select public.reserve_ai_usage('deepenChat','workspace')")).resolves.toBeDefined();
  });
  it("usuário comum só pode ler o próprio histórico e não inserir diretamente", async () => {
    await asUser(ordinary);
    await db.exec("set role authenticated");
    try {
      const result = await db.query<{ user_id: string }>("select user_id from public.ai_usage");
      expect(result.rows).toEqual([{ user_id: ordinary }]);
      await expect(db.query("insert into public.ai_usage(user_id,fn,source) values ($1,'deepenChat','workspace')", [ordinary])).rejects.toThrow("permission denied");
    } finally { await db.exec("reset role"); }
  });
});