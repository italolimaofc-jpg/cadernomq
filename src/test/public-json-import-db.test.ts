// @vitest-environment node
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, it } from "vitest";
import { fingerprint, publicImportStatementKey } from "../lib/duplicates";

const db = new PGlite();
const options = [{ letter: "A", text: "Sim" }, { letter: "B", text: "Não" }];
const id = (n: number) => "00000000-0000-0000-0000-" + n.toString().padStart(12, "0");
beforeAll(async () => {
  await db.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE TABLE public.public_questions (id uuid PRIMARY KEY, statement text NOT NULL,
      options jsonb NOT NULL, answer text NOT NULL, hidden boolean DEFAULT false);
    ALTER TABLE public.public_questions ENABLE ROW LEVEL SECURITY;
    GRANT SELECT ON public.public_questions TO authenticated, anon;
    CREATE POLICY visible ON public.public_questions FOR SELECT USING (NOT hidden);
  `);
  await db.exec(await readFile(new URL("../../drizzle/migrations/0028_public_json_import_candidates.sql", import.meta.url), "utf8"));
  await db.query(`
    INSERT INTO public.public_questions (id, statement, options, answer, hidden) VALUES
      ($1, '  QUESTÃO AçÚCAR 123 ', $5, 'A', false), ($2, 'Questão açucar 123', $5, 'B', false),
      ($3, 'Questão Açúcar 123', $5, 'A', true), ($4, '東京', '[]', '', false)
  `, [id(0), id(1), id(2), id(3), JSON.stringify(options)]);
}, 30_000);
afterAll(() => db.close());

it("projeção SQL e JS coincidem em textos compostos, decompostos, multilíngues e vazios", async () => {
  const examples = ["  QUESTA\u0303O AçÚCAR 123 ", "İ àáÄ\u212A Σσς", "ſ\u0130‐ ABC", "東京", "👩🏻‍⚕️", "A".repeat(300), "", "𝐀 abc \u00a0\t 12️3"];
  const r = await db.query<{ key: string }>("SELECT public.public_import_statement_key_v1(s) key FROM unnest($1::text[]) s", [examples]);
  expect(r.rows.map((row) => row.key)).toEqual(examples.map(publicImportStatementKey));
  expect(fingerprint({ statement: "QUESTA\u0303O AçÚCAR 123" })).toBe(fingerprint({ statement: "  questão açúcar 123 " }));
});

it("consulta candidatos sem mudar RLS e mantém a decisão exata sobre gabarito e alternativas no cliente", async () => {
  await db.exec("SET ROLE authenticated");
  try {
    const q = { statement: "questão açúcar 123", answer: "A", options };
    const r = await db.query<typeof q & { id: string }>(
      "SELECT * FROM public.public_json_import_candidates_v1($1)",
      [[publicImportStatementKey(q.statement)]],
    );
    expect(r.rows.map((row) => row.id)).toEqual([id(0), id(1)]);
    expect(r.rows.filter((row) => fingerprint(row) === fingerprint(q)).map((row) => row.id)).toEqual([id(0)]);
    expect((await db.query("SELECT * FROM public.public_json_import_candidates_v1($1, $2)", [[publicImportStatementKey(q.statement)], id(0)])).rows).toHaveLength(1);
    expect((await db.query("SELECT * FROM public.public_json_import_candidates_v1($1)", [[""]])).rows).toHaveLength(1);
    await expect(db.query("DELETE FROM public.public_questions")).rejects.toMatchObject({ code: "42501" });
  } finally { await db.exec("RESET ROLE"); }
  await db.exec("SET ROLE anon");
  try {
    await expect(db.query("SELECT * FROM public.public_json_import_candidates_v1(ARRAY['a'])")).rejects.toMatchObject({ code: "42501" });
  } finally { await db.exec("RESET ROLE"); }
});

it("percorre o lote candidato pelo cursor sem falsos negativos quando o prefixo se repete", async () => {
  const repeated = "Guia clínico ".repeat(20);
  await db.query(`
    INSERT INTO public.public_questions (id, statement, options, answer)
    SELECT ('10000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid,
      $1 || n, '[]'::jsonb, 'A'
    FROM generate_series(1,405) AS n
  `, [repeated]);
  const k = publicImportStatementKey(repeated);
  const first = await db.query<{ id: string }>("SELECT id FROM public.public_json_import_candidates_v1($1)", [[k]]);
  const next = await db.query<{ id: string }>("SELECT id FROM public.public_json_import_candidates_v1($1, $2)", [[k], first.rows.at(-1)?.id]);
  expect(first.rows).toHaveLength(400);
  expect(next.rows).toHaveLength(5);
  expect(new Set([...first.rows, ...next.rows].map((row) => row.id)).size).toBe(405);
});
