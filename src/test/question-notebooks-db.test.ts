// @vitest-environment node
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const db = new PGlite();
const alice = "10000000-0000-4000-8000-000000000001";
const bob = "10000000-0000-4000-8000-000000000002";
const itemA = "20000000-0000-4000-8000-000000000001";
const itemB = "20000000-0000-4000-8000-000000000002";
const publicItem = "30000000-0000-4000-8000-000000000001";
type Listing = { id: string; name: string; isDefault: boolean; questions: { bank: string; questionId: string }[] };

beforeAll(async () => {
  await db.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE ROLE service_role;
    CREATE SCHEMA auth;
    GRANT USAGE ON SCHEMA auth TO authenticated;
    CREATE TABLE auth.users (id uuid PRIMARY KEY);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
      $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
    CREATE TABLE public.questions (id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES auth.users(id));
    CREATE TABLE public.public_questions (id uuid PRIMARY KEY);
    ALTER TABLE public.questions ENABLE ROW LEVEL SECURITY;
    CREATE POLICY own_questions ON public.questions FOR SELECT TO authenticated USING (user_id = auth.uid());
    GRANT SELECT ON public.questions, public.public_questions TO authenticated;
  `);
  await db.query("INSERT INTO auth.users (id) VALUES ($1), ($2)", [alice, bob]);
  await db.query("INSERT INTO public.questions VALUES ($1, $2), ($3, $4)", [itemA, alice, itemB, bob]);
  await db.query("INSERT INTO public.public_questions VALUES ($1)", [publicItem]);
  await db.exec(await readFile(new URL("../../drizzle/migrations/0021_question_notebooks.sql", import.meta.url), "utf8"));
}, 30_000);

afterAll(async () => { await db.close(); });

async function as<T>(uid: string, action: () => Promise<T>) {
  await db.query("SELECT set_config('test.uid', $1, false)", [uid]);
  await db.exec("SET ROLE authenticated");
  try { return await action(); }
  finally { await db.exec("RESET ROLE"); }
}

async function list(uid: string) {
  const result = await db.query<{ items: Listing[] }>("SELECT public.notebook_list($1) AS items", [uid]);
  return result.rows[0]!.items;
}

describe("cadernos com persistência na conta", () => {
  it("cria o padrão uma vez e mantém listas separadas por conta", async () => {
    const a = await as(alice, () => list(alice));
    expect(a).toMatchObject([{ name: "Questões salvas", isDefault: true, questions: [] }]);
    const reload = await as(alice, () => list(alice));
    const b = await as(bob, () => list(bob));
    expect(reload).toEqual(a);
    expect(b[0]!.id).not.toBe(a[0]!.id);
    await as(bob, async () => {
      await expect(list(alice)).rejects.toThrow("Conta inválida");
      const found = await db.query("SELECT id FROM public.question_notebooks WHERE id = $1", [a[0]!.id]);
      expect(found.rows).toEqual([]);
    });
  });

  it("permite salvar públicas, não duplica e só guarda questões particulares do dono", async () => {
    await as(alice, async () => {
      const id = (await list(alice))[0]!.id;
      const change = "SELECT public.notebook_set_question($1,$2,$3,$4,$5)";
      await db.query(change, [alice, id, "public", publicItem, true]);
      await db.query(change, [alice, id, "public", publicItem, true]);
      await db.query(change, [alice, id, "private", itemA, true]);
      await expect(db.query(change, [alice, id, "private", itemB, true])).rejects.toThrow("row-level security");
      const saved = (await list(alice))[0]!.questions;
      expect(saved).toHaveLength(2);
      expect(saved).toEqual(expect.arrayContaining([
        { bank: "public", questionId: publicItem }, { bank: "private", questionId: itemA },
      ]));
      await db.query(change, [alice, id, "private", itemA, false]);
      expect((await list(alice))[0]!.questions).toEqual([{ bank: "public", questionId: publicItem }]);
    });
  });

  it("cria e vincula atomicamente e protege cadernos e referências contra outro usuário", async () => {
    const create = "SELECT public.notebook_create($1,$2,$3,$4) AS id";
    const id = await as(alice, async () => {
      await expect(db.query(create, [alice, "Não deve ficar", "private", itemB])).rejects.toThrow();
      const inserted = await db.query<{ id: string }>(create, [alice, "Minha revisão", "private", itemA]);
      const rows = await list(alice);
      expect(rows.some(row => row.name === "Não deve ficar")).toBe(false);
      expect(rows.find(row => row.name === "Minha revisão")?.questions).toEqual([{ bank: "private", questionId: itemA }]);
      return inserted.rows[0]!.id;
    });
    await as(bob, async () => {
      const found = await db.query("SELECT id FROM public.question_notebook_items WHERE notebook_id = $1", [id]);
      expect(found.rows).toEqual([]);
      await expect(db.query("SELECT public.notebook_set_question($1,$2,$3,$4,true)", [bob, id, "public", publicItem])).rejects.toThrow("Caderno indisponível");
      await expect(db.query("SELECT public.notebook_rename($1,$2,$3)", [bob, id, "Outro"])).rejects.toThrow("Caderno indisponível");
      await expect(db.query("SELECT public.notebook_delete($1,$2)", [bob, id])).rejects.toThrow("Caderno indisponível");
      await expect(db.query(
        "INSERT INTO public.question_notebook_items (notebook_id, user_id, public_question_id) VALUES ($1,$2,$3)", [id, bob, publicItem],
      )).rejects.toThrow("foreign key");
    });
    await as(alice, async () => {
      await db.query("SELECT public.notebook_rename($1,$2,$3)", [alice, id, "Renomeado"]);
      expect((await list(alice)).find(row => row.id === id)?.name).toBe("Renomeado");
      await db.query("SELECT public.notebook_delete($1,$2)", [alice, id]);
      expect((await list(alice)).find(row => row.id === id)).toBeUndefined();
      const source = await db.query("SELECT id FROM public.questions WHERE id = $1", [itemA]);
      expect(source.rows).toEqual([{ id: itemA }]);
    });
  });

  it("mantém o padrão e nega acesso anônimo", async () => {
    await as(alice, async () => {
      const id = (await list(alice))[0]!.id;
      await expect(db.query("SELECT public.notebook_delete($1,$2)", [alice, id])).rejects.toThrow("Caderno indisponível");
      expect((await list(alice))[0]!.id).toBe(id);
    });
    await db.exec("SET ROLE anon");
    try {
      await expect(list(alice)).rejects.toThrow("permission denied");
      await expect(db.query("SELECT * FROM public.question_notebooks")).rejects.toThrow("permission denied");
    } finally {
      await db.exec("RESET ROLE");
    }
  });
});
