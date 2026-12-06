// @vitest-environment node
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parsePublicSearch } from "@/lib/public-query";
import { publicTagArrayFilter, publicTagKey } from "@/lib/public-tags";

const db = new PGlite();
const admin = "00000000-0000-0000-0000-000000000001";
const reader = "00000000-0000-0000-0000-000000000002";
const moved = "10000000-0000-0000-0000-000000000001";
const destination = "10000000-0000-0000-0000-000000000002";
const editedLater = "10000000-0000-0000-0000-000000000003";
const otherArea = "10000000-0000-0000-0000-000000000004";
const migration = (name: string) =>
  readFile(new URL("../../drizzle/migrations/" + name + ".sql", import.meta.url), "utf8");
const deferredMigration = (name: string) =>
  readFile(new URL("../../docs/migrations-adiadas/tags-primeiro/" + name + ".sql", import.meta.url), "utf8");
const sqlDoc = (name: string) =>
  readFile(new URL("../../docs/sql/" + name + ".sql", import.meta.url), "utf8");

let initialPreview: {
  source_count: number;
  target_count: number;
  projected_target_count: number;
}[];

beforeAll(async () => {
  await db.exec(
    "create role anon; create role authenticated; create role service_role;" +
      "create schema auth; grant usage on schema auth to authenticated;" +
      "create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb);" +
      "create function auth.uid() returns uuid language sql stable as $$ " +
      "select nullif(current_setting('test.user', true), '')::uuid $$;",
  );
  for (const name of [
    "0000_profiles_and_questions",
    "0001_add_area",
    "0005_public_bank_roles_answers",
    "0006_public_instituicao_tipo",
    "0007_detailed_answers_vf",
    "0012_question_bank_scale",
    "0013_public_bank_aggregated_stats",
    "0014_indexed_bank_filter_path",
  ]) {
    const sql = await migration(name);
    // PGlite lacks pg_trgm; skip only that extension and its statement index.
    await db.exec(
      sql
        .replace(/create extension if not exists pg_trgm[^;]+;/i, "")
        .replace(/create index if not exists pq_statement_trgm_idx[^;]+;/i, ""),
    );
  }

  await db.query(
    "insert into auth.users (id, email) values ($1, 'admin@example.org'), ($2, 'user@example.org')",
    [admin, reader],
  );
  await db.query("insert into public.user_roles (user_id, role) values ($1, 'admin')", [admin]);
  await db.query(
    "insert into public.public_questions (id, created_by, area, subject, statement, answer, instituicao, ano) values " +
      "($1, $5, 'Pediatria', 'ITU', 'Questão Clínica de controle', 'A', 'UFPE', 2025)," +
      "($2, $5, 'Pediatria', 'Infecções do trato urinário (ITU)', 'Questão Clínica', 'B', 'UFPE', 2025)," +
      "($3, $5, 'Pediatria', 'ITU', 'Questão Clínica', 'C', 'UFPE', 2025)," +
      "($4, $5, 'Ginecologia', 'ITU', 'Questão Clínica', 'D', 'UFPE', 2025)",
    [moved, destination, editedLater, otherArea, admin],
  );
  await db.query(
    "insert into public.questions (user_id, source, subject, statement, tags) values ($1, 'PDF', 'ITU', 'Privada', array['Tag Privada'])",
    [reader],
  );
  await db.query(
    "insert into public.user_answers (user_id, question_id, bank, selected, correct, detail) values ($1, $2, 'public', 'B', false, '{\"hist\":[{\"at\":123}]}')",
    [reader, moved],
  );

  const [preview, totals] = await db.exec(await sqlDoc("public-subject-preview"));
  initialPreview = (preview?.rows ?? []) as typeof initialPreview;
  expect(totals?.rows).toEqual([
    { total_questions: 4, areas: 2, area_subject_pairs: 3, empty_subjects: 0 },
  ]);
  const subjects = await deferredMigration("0017_standardize_public_subjects");
  const tags = await migration("0018_public_question_tags");
  await db.exec("BEGIN;\n" + subjects + "\n" + tags + "\nCOMMIT;");
  await db.exec("BEGIN;\n" + subjects + "\nCOMMIT;");
}, 30000);

afterAll(async () => {
  await db.close();
});

async function asAccount<T>(id: string, action: () => Promise<T>) {
  await db.query("select set_config('test.user', $1, false)", [id]);
  await db.exec("set role authenticated");
  try {
    return await action();
  } finally {
    await db.exec("reset role");
  }
}

async function readQuestion(id: string) {
  return (
    await db.query<{
      area: string;
      subject: string;
      statement: string;
      answer: string;
      tags: string[];
    }>("select area, subject, statement, answer, tags from public.public_questions where id = $1", [
      id,
    ])
  ).rows[0];
}

async function page(filters: object, offset = 0, limit = 25) {
  return (
    await db.query<{ result: { total: number; rows: { id: string; tags: string[] }[] } }>(
      "select public.public_questions_page($1,$2,$3) as result",
      [JSON.stringify(filters), offset, limit],
    )
  ).rows[0]?.result;
}

async function pick(filters: object, unanswered = false) {
  return (
    await db.query<{ ids: string[] }>("select public.simulado_pick_ids($1, 200, $2) as ids", [
      JSON.stringify(filters),
      unanswered,
    ])
  ).rows[0]?.ids;
}

describe("Assuntos do Banco Público", () => {
  it("faz a prévia e aplica apenas pares exatos, preservando IDs, contadores, histórico e tags privadas", async () => {
    expect(initialPreview).toHaveLength(16);
    expect(initialPreview.filter((r) => r.source_count > 0)).toEqual([
      expect.objectContaining({ source_count: 2, target_count: 1, projected_target_count: 3 }),
    ]);
    expect(await readQuestion(moved)).toEqual({
      area: "Pediatria",
      subject: "Infecções do trato urinário (ITU)",
      statement: "Questão Clínica de controle",
      answer: "A",
      tags: [],
    });
    expect((await readQuestion(otherArea))?.subject).toBe("ITU");
    const meta = await db.query(
      "select value, n from public.question_filter_meta where kind = 'subject' and parent = 'Pediatria' order by n",
    );
    expect(meta.rows).toEqual([
      { value: "ITU", n: 0 },
      { value: "Infecções do trato urinário (ITU)", n: 3 },
    ]);
    expect(
      (await db.query("select question_id from public.public_subject_normalization_log")).rows,
    ).toHaveLength(2);
    expect(
      (await db.query("select question_id, selected, detail from public.user_answers")).rows,
    ).toEqual([{ question_id: moved, selected: "B", detail: { hist: [{ at: 123 }] } }]);
    expect((await db.query("select tags from public.questions")).rows).toEqual([
      { tags: ["Tag Privada"] },
    ]);
  });

  it("reverte só IDs registrados e preserva mudanças posteriores, inclusive uma mudança de assunto desfeita", async () => {
    await db.exec("BEGIN");
    try {
      await asAccount(admin, async () => {
        await db.query(
          "update public.public_questions set statement = 'Enunciado revisto' where id = $1",
          [moved],
        );
        await db.query("update public.public_questions set subject = 'Outro' where id = $1", [
          editedLater,
        ]);
        await db.query(
          "update public.public_questions set subject = 'Infecções do trato urinário (ITU)' where id = $1",
          [editedLater],
        );
      });
      await db.exec(await sqlDoc("public-subject-rollback"));
      expect(await readQuestion(moved)).toMatchObject({
        subject: "ITU",
        statement: "Enunciado revisto",
      });
      expect((await readQuestion(destination))?.subject).toBe("Infecções do trato urinário (ITU)");
      expect((await readQuestion(editedLater))?.subject).toBe("Infecções do trato urinário (ITU)");
      expect(
        (
          await db.query(
            "select value, n from public.question_filter_meta where kind = 'subject' and parent = 'Pediatria' and n > 0 order by n",
          )
        ).rows,
      ).toEqual([
        { value: "ITU", n: 1 },
        { value: "Infecções do trato urinário (ITU)", n: 2 },
      ]);
    } finally {
      await db.exec("ROLLBACK");
    }
  });
});

describe("Tags oficiais do Banco Público", () => {
  it("aplica os limites no banco, remove duplicatas e restringe a escrita pela RLS", async () => {
    await asAccount(admin, async () => {
      await db.query("update public.public_questions set tags = $2 where id = $1", [
        moved,
        ["  Pré\u00a0\u2002Natal ", "PRE NATAL", "REVISÃO", "revisao", 'Vírgula, "aspas" \\ {x}'],
      ]);
      expect((await readQuestion(moved))?.tags).toEqual([
        "Pré Natal",
        "REVISÃO",
        'Vírgula, "aspas" \\ {x}',
      ]);
      for (const tags of [
        ["Á".repeat(41)],
        ["  "],
        [null],
        Array.from({ length: 11 }, (_, i) => "tag " + i),
      ]) {
        await expect(
          db.query("update public.public_questions set tags = $2 where id = $1", [moved, tags]),
        ).rejects.toMatchObject({ code: "23514" });
      }
      await db.query("update public.public_questions set tags = $2 where id = $1", [
        destination,
        ["pre natal"],
      ]);
    });
    await asAccount(reader, async () => {
      expect((await readQuestion(moved))?.tags).toContain("Pré Natal");
      expect(
        (await db.query("select * from public.search_public_tags('PRE NÁT', 1)")).rows,
      ).toEqual([{ label: "Pré Natal", key: "pre natal" }]);
      expect(
        (
          await db.query(
            "update public.public_questions set tags = '{}' where id = $1 returning id",
            [moved],
          )
        ).rows,
      ).toEqual([]);
      await expect(
        db.query(
          "insert into public.public_questions (subject, statement, answer, tags) values ('Assunto', 'Texto', 'A', array['Tag'])",
        ),
      ).rejects.toMatchObject({ code: "42501" });
      expect((await readQuestion(moved))?.tags).toContain("REVISÃO");
      await expect(
        db.query("select * from public.public_subject_normalization_log"),
      ).rejects.toMatchObject({ code: "42501" });
    });
    await asAccount(admin, async () => {
      await db.query("update public.public_questions set tags = '{}' where id = $1", [destination]);
      expect((await readQuestion(destination))?.tags).toEqual([]);
    });
    await db.exec("set role anon");
    try {
      await expect(
        db.query("select * from public.search_public_tags('pre')"),
      ).rejects.toMatchObject({ code: "42501" });
    } finally {
      await db.exec("reset role");
    }
  });

  it("combina as tags antes de contar, paginar, ordenar e sortear nos dois caminhos", async () => {
    await asAccount(admin, async () => {
      await db.query("update public.public_questions set tags = $2 where id = $1", [
        moved,
        ["Pré Natal", "REVISÃO", 'Vírgula, "aspas" \\ {x}'],
      ]);
      await db.query("update public.public_questions set tags = $2 where id = $1", [
        destination,
        ["pré natal"],
      ]);
      await db.query("update public.public_questions set tags = $2 where id = $1", [
        otherArea,
        ["pré natal", "revisão"],
      ]);
    });
    await asAccount(reader, async () => {
      const filters = parsePublicSearch({
        tags: ["PRE NÁTAL", "revisao", "Revisão", 'VÍRGULA, "aspas" \\ {x}'],
        area: ["Pediatria"],
        subject: ["Infecções do trato urinário (ITU)"],
        banca: ["UFPE"],
        ano: ["2025"],
        tipo: ["fechada"],
        search: "Clínica",
        sort: "random",
      });
      expect(filters.tags).toHaveLength(3);
      const direct = await db.query(
        "select id, count(*) over ()::int as total from public.public_questions " +
          "where tag_keys @> $1::text[] and area = $2 and subject = $3 and institution_filter = $4 " +
          "and ano = $5 and tipo = $6 and statement ilike $7 order by created_at desc, id limit 1",
        [
          publicTagArrayFilter(filters.tags),
          filters.area[0],
          filters.subject[0],
          filters.banca[0],
          2025,
          "fechada",
          "%Clínica%",
        ],
      );
      expect(direct.rows).toEqual([{ id: moved, total: 1 }]);
      expect(await page(filters, 0, 1)).toMatchObject({ total: 1, rows: [{ id: moved }] });
      expect(await page(filters, 1, 1)).toEqual({ total: 1, rows: [] });
      expect(await page({ ...filters, status: "Erradas" })).toMatchObject({ total: 1 });
      expect(await page({ ...filters, status: "Não respondidas" })).toEqual({ total: 0, rows: [] });
      expect(await pick({ ...filters, status: "Erradas" })).toEqual([moved]);
      expect(await pick(filters, true)).toEqual([]);
      expect(await page({})).toMatchObject({ total: 4 });
      expect(await page({ tags: [] })).toMatchObject({ total: 4 });
      expect(
        (await db.query("select public.public_tag_key($1) as key", ["  ÇÃo\u00a0 \u2002ÚTERO "]))
          .rows,
      ).toEqual([{ key: publicTagKey("  ÇÃo\u00a0 \u2002ÚTERO ") }]);
    });
  });
});

describe("Instituições do Banco Público", () => {
  it("normaliza só os aliases autorizados e mantém ENARE filtrável por ano, inclusive depois de importar", async () => {
    await db.exec("BEGIN");
    try {
      const { rows: prior } = await db.query<{
        id: string;
        instituicao: string | null;
        ano: number;
        banca: string;
        answer: string;
      }>(
        "insert into public.public_questions (created_by, area, subject, statement, answer, ano, banca, instituicao) " +
          "select $1, 'Medicina', 'Instituições', 'Questão de teste', 'A', v.ano, v.banca, v.instituicao " +
          "from (values " +
          "('ENARE - Exame Nacional de Residência Médica', 2024, 'Banca A', 4)," +
          "('Exame Nacional de Residência Médica - ENARE', 2025, 'Banca B', 6)," +
          "('Exame Nacional de Residência Médica EBSERH - ENARE', 2023, 'Banca C', 1)," +
          "('Unicamp', 2024, 'Comvest', 1),('ENARE', 2025, 'Banca A', 1)," +
          "('UNICAMP', 2024, 'Comvest', 1),('ENARE / ENAMED', 2025, 'Banca D', 1)," +
          "('Unicamp ', 2024, 'Comvest', 1),(null, 2022, 'Unicamp', 1)" +
          ") v(instituicao, ano, banca, n) cross join lateral generate_series(1,v.n) " +
          "returning id, instituicao, ano, banca, answer",
        [admin],
      );
      const answered = prior[0]!.id;
      await db.query(
        "insert into public.user_answers (user_id, question_id, bank, selected, correct, detail)" +
          "values ($1, $2, 'public', 'A', true, '{\"hist\":[{\"at\":456}]}')",
        [reader, answered],
      );

      const countReport = async () => {
        const [report] = await db.exec(await sqlDoc("public-institution-preview"));
        return Object.fromEntries(
          (report?.rows as { label: string; institution_count: number }[]).map((r) => [
            r.label,
            r.institution_count,
          ]),
        );
      };

      expect(await countReport()).toEqual({
        "ENARE - Exame Nacional de Residência Médica": 4,
        "Exame Nacional de Residência Médica - ENARE": 6,
        "Exame Nacional de Residência Médica EBSERH - ENARE": 1,
        Unicamp: 1,
        ENARE: 1,
        UNICAMP: 1,
        "ENARE / ENAMED": 1,
      });

      const sql = await deferredMigration("0019_standardize_public_institutions");
      await db.exec(sql);
      await db.exec(sql);

      const { rows: after } = await db.query(
        "select id, instituicao, ano, banca, answer from public.public_questions where id = any($1::uuid[]) order by id",
        [prior.map((q) => q.id)],
      );
      const targets = new Map([
        ["ENARE - Exame Nacional de Residência Médica", "ENARE"],
        ["Exame Nacional de Residência Médica - ENARE", "ENARE"],
        ["Exame Nacional de Residência Médica EBSERH - ENARE", "ENARE"],
        ["Unicamp", "UNICAMP"],
      ]);
      expect(after).toEqual(
        prior
          .map((q) => ({
            ...q,
            instituicao: (q.instituicao ? targets.get(q.instituicao) : null) ?? q.instituicao,
          }))
          .sort((a, b) => a.id.localeCompare(b.id)),
      );
      expect(await countReport()).toEqual({
        "ENARE - Exame Nacional de Residência Médica": 0,
        "Exame Nacional de Residência Médica - ENARE": 0,
        "Exame Nacional de Residência Médica EBSERH - ENARE": 0,
        Unicamp: 0,
        ENARE: 12,
        UNICAMP: 2,
        "ENARE / ENAMED": 1,
      });
      expect(
        (
          await db.query(
            "select selected, correct, detail from public.user_answers where question_id = $1",
            [answered],
          )
        ).rows,
      ).toEqual([{ selected: "A", correct: true, detail: { hist: [{ at: 456 }] } }]);

      await asAccount(admin, async () => {
        // The public JSON importer uses a bulk insert through PostgREST.
        const result = await db.query(
          "insert into public.public_questions (area, subject, statement, answer, ano, instituicao) values " +
            "('Medicina', 'Instituições', 'Importada 1', 'B', 2025, 'Exame Nacional de Residência Médica - ENARE'), " +
            "('Medicina', 'Instituições', 'Importada 2', 'B', 2025, 'ENARE / ENAMED'), " +
            "('Medicina', 'Instituições', 'Importada 3', 'B', 2025, 'Enare - Exame Nacional de Residência Médica') " +
            "returning instituicao, institution_filter, ano",
        );
        expect(result.rows).toEqual([
          { instituicao: "ENARE", institution_filter: "ENARE", ano: 2025 },
          { instituicao: "ENARE / ENAMED", institution_filter: "ENARE / ENAMED", ano: 2025 },
          {
            instituicao: "Enare - Exame Nacional de Residência Médica",
            institution_filter: "Enare - Exame Nacional de Residência Médica",
            ano: 2025,
          },
        ]);
      });

      await asAccount(reader, async () => {
        const direct = await db.query(
          "select count(*) as total from public.public_questions where institution_filter = 'ENARE' and ano = 2025",
        );
        expect(direct.rows).toEqual([{ total: 8 }]);
        const filters = { banca: ["ENARE"], ano: ["2025"] };
        expect(await page(filters)).toMatchObject({ total: 8 });
        expect(await pick(filters)).toHaveLength(8);
        expect(await page({ ...filters, ano: ["2024"] })).toMatchObject({ total: 4 });
        const meta = await db.query<{ result: { kind: string; value: string; n: number }[] }>(
          "select public.get_public_filter_meta() as result",
        );
        const institutions = meta.rows[0]?.result.filter((m) => m.kind === "institution");
        expect(institutions).toContainEqual(expect.objectContaining({ value: "ENARE", n: 13 }));
        expect(institutions).toContainEqual(expect.objectContaining({ value: "Unicamp", n: 1 }));
        expect(institutions).not.toContainEqual(
          expect.objectContaining({ value: "Exame Nacional de Residência Médica - ENARE" }),
        );
      });
    } finally {
      await db.exec("ROLLBACK");
    }
  });
});
