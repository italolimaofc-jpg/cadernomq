// @vitest-environment node
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const db = new PGlite({ extensions: { pg_trgm } });
const owner = randomUUID();
const other = randomUUID();
const privateId = randomUUID();
const otherPrivate = randomUUID();
const notebook = randomUUID();
const secondNotebook = randomUUID();
const foreignNotebook = randomUUID();
const publicId = (n: number) => "a0000000-0000-4000-8000-" + String(n).padStart(12, "0");
const allPublic = { banks: ["public"] };
const all = { mode: "all", keys: [] };
const totalPublic = 2512;
type Preview = {
  total: number; selected: number; existing: number; token: string;
  rows: { id: string; bank: string; selected: boolean; excerpt: string }[];
};

beforeAll(async () => {
  await db.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE ROLE service_role;
    CREATE SCHEMA auth;
    CREATE SCHEMA extensions;
    CREATE SCHEMA storage;
    GRANT USAGE ON SCHEMA auth TO authenticated;
    CREATE TABLE auth.users (id uuid PRIMARY KEY, email text, raw_user_meta_data jsonb);
    CREATE TABLE storage.objects (name text, bucket_id text);
    CREATE FUNCTION storage.foldername(text) RETURNS text[] LANGUAGE sql AS
      $$ SELECT string_to_array($1, '/') $$;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
      $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
  `);
  const migrations = [
    "0000_profiles_and_questions", "0001_add_area", "0002_question_images", "0004_difficulty_highlights",
    "0005_public_bank_roles_answers", "0006_public_instituicao_tipo", "0007_detailed_answers_vf",
    "0012_question_bank_scale", "0014_indexed_bank_filter_path", "0018_public_question_tags",
    "0021_question_notebooks", "0027_notebook_bulk_questions",
  ];
  for (const name of migrations) {
    await db.exec(await readFile(new URL("../../drizzle/migrations/" + name + ".sql", import.meta.url), "utf8"));
  }
  await db.query("INSERT INTO auth.users (id, email) VALUES ($1, 'owner@example.org'), ($2, 'other@example.org')", [owner, other]);
  await db.query(`
    INSERT INTO public.question_notebooks (id, user_id, name)
    VALUES ($1, $4, 'Principal'), ($2, $4, 'Segundo'), ($3, $5, 'Alheio')
  `, [notebook, secondNotebook, foreignNotebook, owner, other]);
  await db.query(`
    INSERT INTO public.questions
      (id, user_id, source, area, subject, statement, options, answer, explanation, difficulty, images, tags, attempt, banca, ano)
    VALUES ($1, $2, 'prova.pdf', 'Clínica', 'Asma', '<b>Questão privada</b>',
        '[{"letter":"1","text":"Primeira"},{"letter":"2","text":"Segunda"}]', 'VF',
        'Comentário privado', 'Fácil', '{privada.png}', '{Respiração}',
        '{"selected":"VV","correct":false,"result":"errou","hist":[{"s":"VV","c":false}]}', 'UFPE', 2025),
      ($3, $4, 'restrito.pdf', 'Restrita', 'Privado', 'Questão alheia', '[]', 'A', 'Restrito',
        'Fácil', '{}', '{}', NULL, 'UFPE', 2025)
  `, [privateId, owner, otherPrivate, other]);
  await db.query(`
    INSERT INTO public.public_questions
      (id, created_by, area, subject, statement, instituicao, ano, tipo, answer, images, explanation, tags, created_at)
    SELECT ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, $1,
      CASE WHEN n % 2 = 1 THEN 'Clínica' ELSE 'Pediatria' END,
      CASE WHEN n % 3 = 1 THEN 'Asma' ELSE 'Vacinação' END,
      '<p>Questão pública ' || n || '</p>', 'UFPE', 2025, 'fechada', 'A',
      CASE WHEN n = 1 THEN ARRAY['publica.png'] ELSE '{}'::text[] END,
      CASE WHEN n = 1 THEN 'Comentário público' END,
      CASE WHEN n = 1 THEN ARRAY['Infecções'] ELSE '{}'::text[] END,
      now() - n * interval '1 second'
    FROM generate_series(1, $2::integer) n
  `, [owner, totalPublic]);
  await db.query(`
    INSERT INTO public.user_answers (user_id, question_id, bank, selected, correct, result, detail)
    VALUES ($1, $2, 'public', 'B', false, 'errou', '{"streak":0}')
  `, [owner, publicId(1)]);
}, 30_000);

afterAll(async () => { await db.close(); });

async function as<T>(uid: string, action: () => Promise<T>) {
  await db.query("SELECT set_config('test.uid', $1, false)", [uid]);
  await db.exec("SET ROLE authenticated");
  try { return await action(); }
  finally { await db.exec("RESET ROLE"); }
}

async function preview(
  target: string | null, filters: object, selection: object, page = 0, remove = false,
) {
  const result = await db.query<{ data: Preview }>(
    "SELECT public.notebook_batch_preview($1,$2,$3,$4,$5,$6) AS data",
    [owner, target, remove, filters, selection, page],
  );
  return result.rows[0]!.data;
}

async function apply(
  target: string | null, filters: object, selection: object, token: string,
  { operationId = randomUUID(), confirmed = false, remove = false, name = null }:
    { operationId?: string; confirmed?: boolean; remove?: boolean; name?: string | null } = {},
) {
  const result = await db.query<{ data: { affected: number; notebookId: string } }>(
    "SELECT public.notebook_batch_apply($1,$2,$3,$4,$5,$6,$7,$8,$9) AS data",
    [owner, target, remove, filters, selection, name, operationId, token, confirmed],
  );
  return result.rows[0]!.data;
}

describe("operações em lote nos cadernos", () => {
  it("combina filtros com OU na categoria e E entre categorias, sem expor questões privadas alheias", async () => {
    await as(owner, async () => {
      const filters = {
        ...allPublic, areas: ["Clínica", "Outra"], subjects: ["Asma"], institutions: ["UFPE", "UFRJ"],
        years: ["2024", "2025"], yearFrom: 2025, yearTo: 2025, types: ["fechada"],
        tags: ["Infecções", "Respiração"], images: true, comments: true, statuses: ["incorrect"],
      };
      const result = await preview(notebook, filters, all);
      expect(result).toMatchObject({ total: 1, selected: 1, existing: 0, rows: [{ id: publicId(1), excerpt: "Questão pública 1" }] });

      const restricted = await preview(notebook, { banks: ["private"], difficulties: ["Fácil"], sources: ["prova.pdf"], types: ["verdadeiro_falso"], tags: ["Respiracao"] }, all);
      expect(restricted).toMatchObject({ total: 1, rows: [{ id: privateId }] });
      expect(await preview(notebook, { banks: ["private"], questionId: otherPrivate }, all)).toMatchObject({ total: 0 });
      const { rows } = await db.query<{ data: { areas: string[]; subjects: { area: string; subject: string }[] } }>(
        "SELECT public.notebook_batch_facets($1,null,false,$2) AS data", [owner, JSON.stringify(["private"])],
      );
      expect(rows[0]!.data).toMatchObject({ areas: ["Clínica"], subjects: [{ area: "Clínica", subject: "Asma" }] });
    });
  });

  it("mantém seleção manual e exclusões entre páginas, com sorteio e prioridade reproduzíveis", async () => {
    await as(owner, async () => {
      const first = await preview(notebook, allPublic, all);
      const second = await preview(notebook, allPublic, all, 1);
      expect(first.rows).toHaveLength(20);
      expect(second.rows[0]?.id).not.toBe(first.rows[0]?.id);
      const ids = [first.rows[0]!.id, second.rows[0]!.id];
      const keys = ids.map(id => "public:" + id);
      const manual = { mode: "manual", keys };
      const selectedFirst = await preview(notebook, allPublic, manual);
      const selectedSecond = await preview(notebook, allPublic, manual, 1);
      expect(selectedFirst).toMatchObject({ selected: 2, token: selectedSecond.token });
      expect(selectedFirst.rows.filter(row => row.selected).map(row => row.id)).toEqual([ids[0]]);
      expect(selectedSecond.rows.filter(row => row.selected).map(row => row.id)).toEqual([ids[1]]);
      expect(await preview(notebook, allPublic, { ...all, keys }, 1)).toMatchObject({ selected: totalPublic - 2 });
      const random = { mode: "random", quantity: 300, seed: "sorteio", priority: "incorrect" };
      const sampled = await preview(notebook, allPublic, random);
      expect(sampled).toMatchObject({ total: totalPublic, selected: 300, rows: [{ id: publicId(1) }, ...sampled.rows.slice(1)] });
      expect((await preview(notebook, allPublic, random, 9)).token).toBe(sampled.token);
      expect((await preview(notebook, allPublic, { ...random, seed: "novo" })).token).not.toBe(sampled.token);
    });
  });

  it("adiciona uma e milhares de questões, exige confirmação e devolve o mesmo recibo após uma resposta perdida", async () => {
    await as(owner, async () => {
      const single = { mode: "manual", keys: ["public:" + publicId(1), "public:" + publicId(1)] };
      const first = await preview(notebook, allPublic, single);
      expect(await apply(notebook, allPublic, single, first.token)).toEqual({ notebookId: notebook, affected: 1 });
      const second = await preview(secondNotebook, allPublic, single);
      expect(await apply(secondNotebook, allPublic, single, second.token)).toEqual({ notebookId: secondNotebook, affected: 1 });

      const before = await preview(notebook, allPublic, all);
      expect(before).toMatchObject({ total: totalPublic, selected: totalPublic, existing: 1 });
      await expect(apply(notebook, allPublic, all, before.token)).rejects.toMatchObject({ code: "22023" });
      const operationId = randomUUID();
      const saved = await apply(notebook, allPublic, all, before.token, { operationId, confirmed: true });
      expect(saved).toEqual({ notebookId: notebook, affected: totalPublic - 1 });
      expect(await apply(notebook, allPublic, all, before.token, { operationId, confirmed: true })).toEqual(saved);
      const after = await preview(notebook, allPublic, all);
      expect(after.existing).toBe(totalPublic);
      expect(await apply(notebook, allPublic, all, after.token, { confirmed: true })).toEqual({ notebookId: notebook, affected: 0 });
      await expect(apply(notebook, allPublic, all, before.token, { confirmed: true })).rejects.toMatchObject({ code: "40001" });
    });
  }, 20_000);

  it("cria caderno e centenas de vínculos atomicamente, inclusive ao repetir a operação", async () => {
    await as(owner, async () => {
      const selection = { mode: "quantity", quantity: 420, priority: "unanswered" };
      const before = await preview(null, allPublic, selection);
      expect(before).toMatchObject({ selected: 420, existing: 0 });
      const operationId = randomUUID();
      const options = { operationId, name: "Revisão de clínica" };
      await db.exec("BEGIN");
      const rolledBack = await apply(null, allPublic, selection, before.token, options);
      expect(rolledBack.affected).toBe(420);
      await db.exec("ROLLBACK");
      const saved = await apply(null, allPublic, selection, before.token, options);
      expect(saved.notebookId).not.toBe(rolledBack.notebookId);
      expect(saved.affected).toBe(420);
      expect(await apply(null, allPublic, selection, before.token, options)).toEqual(saved);
      expect((await preview(saved.notebookId, {}, all, 0, true)).total).toBe(420);
    });
  });

  it("remove apenas os vínculos confirmados e preserva os bancos, a outra coleção e as tentativas", async () => {
    await as(owner, async () => {
      const publicFilters = { banks: ["public"], subjects: ["Asma"] };
      const publicQuestions = await preview(notebook, publicFilters, all);
      await apply(notebook, publicFilters, all, publicQuestions.token);
      const single = { mode: "manual", keys: ["public:" + publicId(1)] };
      const otherCollection = await preview(secondNotebook, allPublic, single);
      await apply(secondNotebook, allPublic, single, otherCollection.token);

      const privateFilters = { banks: ["private"] };
      const privateQuestion = await preview(notebook, privateFilters, all);
      await apply(notebook, privateFilters, all, privateQuestion.token, { confirmed: true });

      const filters = { banks: ["public", "private"], subjects: ["Asma"] };
      const removal = await preview(notebook, filters, all, 0, true);
      expect(removal.selected).toBeGreaterThan(600);
      await expect(apply(notebook, filters, all, removal.token, { remove: true })).rejects.toMatchObject({ code: "22023" });
      expect((await apply(notebook, filters, all, removal.token, { remove: true, confirmed: true })).affected).toBe(removal.selected);
      expect((await preview(notebook, filters, all, 0, true)).total).toBe(0);
      expect((await preview(secondNotebook, allPublic, all, 0, true)).total).toBe(1);
      expect((await preview(notebook, allPublic, all)).total).toBe(totalPublic);
      expect((await preview(notebook, privateFilters, all)).total).toBe(1);
      const { rows } = await db.query("SELECT selected, correct, detail FROM public.user_answers WHERE user_id=$1", [owner]);
      expect(rows).toEqual([{ selected: "B", correct: false, detail: { streak: 0 } }]);
      const original = await db.query("SELECT statement, answer, images, explanation, attempt FROM public.questions WHERE id=$1", [privateId]);
      expect(original.rows).toEqual([{
        statement: "<b>Questão privada</b>", answer: "VF", images: ["privada.png"], explanation: "Comentário privado",
        attempt: { selected: "VV", correct: false, result: "errou", hist: [{ s: "VV", c: false }] },
      }]);
    });
  });

  it("nega acesso a contas e cadernos alheios e a sessões anônimas", async () => {
    await as(other, async () => {
      await expect(preview(notebook, {}, all)).rejects.toMatchObject({ code: "42501" });
      await expect(apply(notebook, {}, all, "", { confirmed: true })).rejects.toMatchObject({ code: "42501" });
    });
    await as(owner, async () => {
      await expect(preview(foreignNotebook, {}, all)).rejects.toMatchObject({ code: "42501" });
      await expect(apply(foreignNotebook, {}, all, "", { confirmed: true, remove: true })).rejects.toMatchObject({ code: "42501" });
    });
    await db.exec("SET ROLE anon");
    try { await expect(preview(notebook, {}, all)).rejects.toMatchObject({ code: "42501" }); }
    finally { await db.exec("RESET ROLE"); }
  });
});
