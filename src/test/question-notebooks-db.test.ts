// @vitest-environment node
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PGlite, type Transaction } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const db = new PGlite();
const alice = "10000000-0000-4000-8000-000000000001";
const bob = "10000000-0000-4000-8000-000000000002";
const itemA = "20000000-0000-4000-8000-000000000001";
const itemB = "20000000-0000-4000-8000-000000000002";
const publicItem = "30000000-0000-4000-8000-000000000001";
type Listing = { id: string; name: string; isDefault: boolean; questions: { bank: string; questionId: string }[] };

const migration = () => readFile(new URL("../../drizzle/migrations/0021_question_notebooks.sql", import.meta.url), "utf8");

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
    CREATE TABLE public.public_questions (id uuid PRIMARY KEY, statement text NOT NULL DEFAULT 'Enunciado público', answer text NOT NULL DEFAULT 'Gabarito');
    CREATE TABLE public.profiles (id uuid PRIMARY KEY REFERENCES auth.users(id), display_name text);
    ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
    CREATE TABLE public.user_answers (user_id uuid NOT NULL, question_id uuid NOT NULL, selected text NOT NULL);
    ALTER TABLE public.user_answers ENABLE ROW LEVEL SECURITY;
    CREATE POLICY own_answers ON public.user_answers FOR SELECT TO authenticated USING (user_id = auth.uid());
    GRANT SELECT ON public.user_answers TO authenticated;
    ALTER TABLE public.questions ENABLE ROW LEVEL SECURITY;
    CREATE POLICY own_questions ON public.questions FOR SELECT TO authenticated USING (user_id = auth.uid());
    GRANT SELECT ON public.questions, public.public_questions TO authenticated;
  `);
  await db.query("INSERT INTO auth.users (id) VALUES ($1), ($2)", [alice, bob]);
  await db.query("INSERT INTO public.profiles VALUES ($1, 'Alice'), ($2, 'Bob')", [alice, bob]);
  await db.query("INSERT INTO public.questions VALUES ($1, $2), ($3, $4)", [itemA, alice, itemB, bob]);
  await db.query("INSERT INTO public.public_questions VALUES ($1)", [publicItem]);
  await db.exec(await migration());
  const migrationsDir = await mkdtemp(join(tmpdir(), "caderno-comunidade-"));
  try {
    const tags = ["0022_notebook_gallery", "0023_notebook_community"];
    const migrations = new URL("../../drizzle/migrations/", import.meta.url);
    const { entries } = JSON.parse(await readFile(new URL("meta/_journal.json", migrations), "utf8")) as {
      entries: { tag: string; when: number }[];
    };
    const pending = entries.filter(entry => tags.includes(entry.tag));
    expect(pending.map(entry => entry.tag)).toEqual(tags);
    await mkdir(join(migrationsDir, "meta"));
    await writeFile(join(migrationsDir, "meta", "_journal.json"), JSON.stringify({ entries: pending }));
    for (const tag of tags) {
      await writeFile(join(migrationsDir, tag + ".sql"), await readFile(new URL(tag + ".sql", migrations)));
    }
    // Match the production driver, which uses the simple protocol for raw migration files.
    const transact = db.transaction.bind(db);
    db.transaction = <T>(callback: (tx: Transaction) => Promise<T>) =>
      transact(tx => callback({
        ...tx,
        query: async <R>(statement: string, params?: unknown[], options?: Parameters<Transaction["query"]>[2]) => {
          if (params?.length) return tx.query<R>(statement, params, options);
          return (await tx.exec(statement, options)).at(-1) as Awaited<ReturnType<Transaction["query"]>> & { rows: R[] };
        },
      }));
    try {
      await migrate(drizzle(db), { migrationsFolder: migrationsDir, migrationsSchema: "notebook_migration_test" });
    } finally {
      db.transaction = transact;
    }
    const recorded = await db.query<{ created_at: string }>(
      "SELECT created_at FROM notebook_migration_test.__drizzle_migrations ORDER BY created_at",
    );
    expect(recorded.rows.map(row => Number(row.created_at))).toEqual(pending.map(entry => entry.when));
  } finally {
    await rm(migrationsDir, { recursive: true, force: true });
  }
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
  it("publica apenas referências públicas e cria cópias privadas independentes", async () => {
    const detail = "SELECT public.notebook_detail($1,$2) AS data";
    const status = "SELECT public.notebook_publication_status($1,$2) AS data";
    const catalog = "SELECT public.notebook_community_catalog($1,$2,0) AS data";
    const preview = "SELECT public.notebook_community_preview($1,$2) AS data";
    const publicCover = "SELECT public.notebook_community_cover($1,$2) AS data";
    const publish = "SELECT public.notebook_publish($1,$2,$3,$4) AS data";
    const unpublish = "SELECT public.notebook_unpublish($1,$2,$3)";
    const copy = "SELECT public.notebook_community_copy($1,$2) AS data";
    const save = "SELECT public.notebook_save_card($1,$2,$3,$4,$5,$6) AS data";
    const link = "SELECT public.notebook_set_question($1,$2,$3,$4,true)";
    const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aJ1kAAAAASUVORK5CYII=";
    const dataUrl = "data:image/png;base64," + png;
    const title = "Revisão Comunitária";
    const id = await as(alice, async () => {
      const created = (await db.query<{ data: string }>(save, [alice, null, title, true, "image/png", png])).rows[0]!.data;
      await db.query(link, [alice, created, "public", publicItem]);
      await db.query(link, [alice, created, "private", itemA]);
      expect((await db.query(status, [alice, created])).rows).toEqual([{
        data: { publicationId: null, publicCount: 1, excludedCount: 1 },
      }]);
      return created;
    });
    await db.query("INSERT INTO public.user_answers VALUES ($1,$2,'Resposta exclusiva da Alice')", [alice, publicItem]);

    await as(bob, async () => {
      expect((await db.query(catalog, [bob, title])).rows).toEqual([{ data: { items: [], total: 0 } }]);
      expect((await db.query(detail, [bob, id])).rows).toEqual([{ data: null }]);
      expect((await db.query(detail, [alice, id])).rows).toEqual([{ data: null }]);
      expect((await db.query(status, [bob, id])).rows).toEqual([{ data: null }]);
      expect((await db.query(preview, [bob, id])).rows).toEqual([{ data: null }]);
      await expect(db.query(publish, [bob, id, 1, 1])).rejects.toThrow("Caderno indisponível");
      await expect(db.query(publish, [alice, id, 1, 1])).rejects.toThrow("Conta inválida");
      await expect(db.query(copy, [bob, id])).rejects.toThrow("Caderno indisponível");
      await expect(db.query("SELECT * FROM public.notebook_publications")).rejects.toThrow("permission denied");
      await expect(db.query("DELETE FROM public.notebook_publication_questions")).rejects.toThrow("permission denied");
    });

    const shared = await as(alice, async () => {
      await expect(db.query(publish, [alice, id, 1, 0])).rejects.toThrow("Confira a contagem");
      const result = await db.query<{ data: string }>(publish, [alice, id, 1, 1]);
      const shared = result.rows[0]!.data;
      expect(shared).not.toBe(id);
      await expect(db.query(publish, [alice, id, 1, 1])).rejects.toThrow("já foi publicado");
      await db.query(save, [alice, id, "Nome privado atualizado", true, null, null]);
      return shared;
    });
    await db.exec("SET ROLE anon");
    try {
      await expect(db.query(preview, [bob, shared])).rejects.toThrow("permission denied");
      await expect(db.query(copy, [bob, shared])).rejects.toThrow("permission denied");
    } finally {
      await db.exec("RESET ROLE");
    }

    const imported = await as(bob, async () => {
      expect((await db.query(catalog, [bob, "REVISAO COMUNITARIA"])).rows).toEqual([{
        data: { total: 1, items: [{ id: shared, title, author: "Alice", hasCover: true, questionCount: 1 }] },
      }]);
      expect((await db.query(catalog, [bob, "Nome privado atualizado"])).rows).toEqual([{ data: { items: [], total: 0 } }]);
      expect((await db.query(preview, [bob, shared])).rows).toEqual([{
        data: { title, questionCount: 1, questions: ["Enunciado público"] },
      }]);
      expect((await db.query(publicCover, [bob, shared])).rows).toEqual([{ data: dataUrl }]);
      await expect(db.query(unpublish, [bob, id, shared])).rejects.toThrow("Caderno indisponível");
      await expect(db.query(copy, [alice, shared])).rejects.toThrow("Conta inválida");
      const collision = (await db.query<{ data: string }>("SELECT public.notebook_create($1,$2) AS data", [bob, title])).rows[0]!.data;
      const first = (await db.query<{ data: string }>(copy, [bob, shared])).rows[0]!.data;
      const second = (await db.query<{ data: string }>(copy, [bob, shared])).rows[0]!.data;
      expect(second).not.toBe(first);
      const linked = { bank: "public", questionId: publicItem };
      expect((await db.query(detail, [bob, first])).rows).toMatchObject([{
        data: { name: title + " (cópia)", coverRevision: expect.any(String), questions: [linked] },
      }]);
      expect((await db.query(detail, [bob, second])).rows).toMatchObject([{
        data: { name: title + " (cópia 2)", questions: [linked] },
      }]);
      expect((await db.query(status, [bob, first])).rows).toEqual([{
        data: { publicationId: null, publicCount: 1, excludedCount: 0 },
      }]);
      expect((await db.query("SELECT selected FROM public.user_answers WHERE question_id = $1", [publicItem])).rows).toEqual([]);
      return { first, second, collision };
    });

    await as(alice, async () => {
      expect((await db.query(detail, [alice, imported.first])).rows).toEqual([{ data: null }]);
      expect((await db.query("SELECT selected FROM public.user_answers WHERE question_id = $1", [publicItem])).rows).toEqual([
        { selected: "Resposta exclusiva da Alice" },
      ]);
      await expect(db.query(unpublish, [alice, id, imported.first])).rejects.toThrow("publicação mudou");
      await db.query(unpublish, [alice, id, shared]);
      expect((await db.query(detail, [alice, id])).rows).toMatchObject([{
        data: { questions: expect.arrayContaining([{ bank: "private", questionId: itemA }, { bank: "public", questionId: publicItem }]) },
      }]);
    });
    await as(bob, async () => {
      expect((await db.query(catalog, [bob, ""])).rows).toEqual([{ data: { items: [], total: 0 } }]);
      expect((await db.query(preview, [bob, shared])).rows).toEqual([{ data: null }]);
      expect((await db.query(publicCover, [bob, shared])).rows).toEqual([{ data: null }]);
      await expect(db.query(copy, [bob, shared])).rejects.toThrow("Caderno indisponível");
      const importedRows = await db.query<{ data: { coverRevision: string; questions: unknown[] } }>(detail, [bob, imported.first]);
      expect(importedRows.rows[0]!.data.questions).toEqual([{ bank: "public", questionId: publicItem }]);
      const cover = await db.query("SELECT public.notebook_cover($1,$2,$3) AS data", [bob, imported.first, importedRows.rows[0]!.data.coverRevision]);
      expect(cover.rows).toEqual([{ data: dataUrl }]);
      for (const copiedId of Object.values(imported)) await db.query("SELECT public.notebook_delete($1,$2)", [bob, copiedId]);
    });
    await as(alice, () => db.query("SELECT public.notebook_delete($1,$2)", [alice, id]));
  });

  it("isola a capa e os detalhes por conta e mantém a galeria sem referências a questões", async () => {
    const gallery = "SELECT public.notebook_gallery($1) AS cards";
    const detail = "SELECT public.notebook_detail($1,$2) AS notebook";
    const cover = "SELECT public.notebook_cover($1,$2,$3) AS image";
    const save = "SELECT public.notebook_save_card($1,$2,$3,$4,$5,$6) AS id";
    const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aJ1kAAAAASUVORK5CYII=";
    const dataUrl = "data:image/png;base64," + png;
    const { id, revision } = await as(alice, async () => {
      const created = await db.query<{ id: string }>(save, [alice, null, "Revisão com capa", true, "image/png", png]);
      const id = created.rows[0]!.id;
      await db.query("SELECT public.notebook_set_question($1,$2,$3,$4,true)", [alice, id, "private", itemA]);
      const result = await db.query<{ cards: { id: string; coverRevision: string }[] }>(gallery, [alice]);
      const card = result.rows[0]!.cards.find(row => row.id === id)!;
      expect(card).toEqual({ id, name: "Revisão com capa", isDefault: false, coverRevision: expect.any(String), questionCount: 1 });
      expect((await db.query(detail, [alice, id])).rows).toMatchObject([{
        notebook: { questions: [{ bank: "private", questionId: itemA }] },
      }]);
      expect((await db.query(cover, [alice, id, card.coverRevision])).rows).toEqual([{ image: dataUrl }]);
      return { id, revision: card.coverRevision };
    });

    await as(bob, async () => {
      expect((await db.query(detail, [bob, id])).rows).toEqual([{ notebook: null }]);
      expect((await db.query(cover, [bob, id, revision])).rows).toEqual([{ image: null }]);
      expect((await db.query(cover, [alice, id, revision])).rows).toEqual([{ image: null }]);
      expect((await db.query("SELECT image FROM public.question_notebook_covers WHERE notebook_id = $1", [id])).rows).toEqual([]);
      await expect(db.query(save, [bob, id, null, true, null, null])).rejects.toThrow("Caderno indisponível");
      await expect(db.query(gallery, [alice])).rejects.toThrow("Conta inválida");
    });

    await as(alice, async () => {
      await expect(db.query(save, [alice, id, "Nome inválido para esta operação", true, "image/jpeg", png])).rejects.toThrow("check constraint");
      expect((await db.query(detail, [alice, id])).rows).toMatchObject([{ notebook: { name: "Revisão com capa", coverRevision: revision } }]);
      await db.query(save, [alice, id, "Revisão editada", true, "image/png", png]);
      const edited = await db.query<{ notebook: { coverRevision: string } }>(detail, [alice, id]);
      const next = edited.rows[0]!.notebook.coverRevision;
      expect(next).not.toBe(revision);
      expect((await db.query(cover, [alice, id, revision])).rows).toEqual([{ image: null }]);
      expect((await db.query(cover, [alice, id, next])).rows).toEqual([{ image: dataUrl }]);
      await db.query(save, [alice, id, null, true, null, null]);
      expect((await db.query(detail, [alice, id])).rows).toMatchObject([{
        notebook: { coverRevision: null, questions: [{ bank: "private", questionId: itemA }] },
      }]);
      await db.query("SELECT public.notebook_delete($1,$2)", [alice, id]);
    });
  });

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
  it("reaplica a 0021 sem alterar cadernos existentes", async () => {
    const before = await as(alice, async () => {
      await db.query("SELECT public.notebook_create($1,$2,$3,$4)", [alice, "Reaplicação", "public", publicItem]);
      return list(alice);
    });
    await db.exec(await migration());
    expect(await as(alice, () => list(alice))).toEqual(before);
    await as(bob, async () => { await expect(list(alice)).rejects.toThrow("Conta inválida"); });
  });

  it("recusa objetos sem o marcador e não altera as tabelas existentes", async () => {
    await expect(db.transaction(async (tx) => {
      await tx.exec("COMMENT ON TABLE public.question_notebook_items IS NULL");
      await tx.exec(await migration());
    })).rejects.toThrow("instalação parcial ou não reconhecida");
    await db.exec(await migration());
  });

  it("recusa reaplicação quando as políticas esperadas não estão ativas", async () => {
    await expect(db.transaction(async (tx) => {
      await tx.exec("ALTER TABLE public.question_notebooks DISABLE ROW LEVEL SECURITY");
      await tx.exec(await migration());
    })).rejects.toThrow("políticas esperadas");
    await db.exec(await migration());
  });
  it("aceita as migrações formais depois das duas aplicações manuais, sem perder dados", async () => {
    const migrationsDir = await mkdtemp(join(tmpdir(), "caderno-0021-"));
    const imagesTag = "0020_public_question_image_presentation";
    const notebooksTag = "0021_question_notebooks";
    const existingImage = { layout: "side-by-side", captions: ["Legenda preservada"] };
    try {
      // Mesmo estado de produção: a coluna da 0020 já existe, mas o registro formal não.
      await db.exec("ALTER TABLE public.public_questions ADD COLUMN image_presentation jsonb NOT NULL DEFAULT '{}'::jsonb");
      await db.query("UPDATE public.public_questions SET image_presentation = $1::jsonb WHERE id = $2", [JSON.stringify(existingImage), publicItem]);
      const saved = await as(alice, () => list(alice));
      const entries = (JSON.parse(await readFile(new URL("../../drizzle/migrations/meta/_journal.json", import.meta.url), "utf8")) as {
        entries: { tag: string; when: number }[];
      }).entries.filter(entry => [imagesTag, notebooksTag].includes(entry.tag));
      expect(entries.map(entry => entry.tag)).toEqual([imagesTag, notebooksTag]);
      await mkdir(join(migrationsDir, "meta"));
      await writeFile(join(migrationsDir, "meta", "_journal.json"), JSON.stringify({ entries }));
      await writeFile(join(migrationsDir, imagesTag + ".sql"), await readFile(new URL("../../drizzle/migrations/" + imagesTag + ".sql", import.meta.url)));
      await writeFile(join(migrationsDir, notebooksTag + ".sql"), await migration());

      await migrate(drizzle(db), { migrationsFolder: migrationsDir });
      const recorded = await db.query<{ created_at: string }>("SELECT created_at FROM drizzle.__drizzle_migrations ORDER BY created_at");
      expect(recorded.rows.map(row => Number(row.created_at))).toEqual(entries.map(entry => entry.when));
      const image = await db.query<{ image_presentation: unknown }>("SELECT image_presentation FROM public.public_questions WHERE id = $1", [publicItem]);
      expect(image.rows[0]!.image_presentation).toEqual(existingImage);
      expect(await as(alice, () => list(alice))).toEqual(saved);
    } finally {
      await rm(migrationsDir, { recursive: true, force: true });
    }
  });
  it("salva uma seleção pública em uma operação e ignora vínculos repetidos", async () => {
    const another = "30000000-0000-4000-8000-000000000002";
    await db.query("INSERT INTO public.public_questions VALUES ($1)", [another]);
    await as(alice, async () => {
      const created = await db.query<{ id: string }>("SELECT public.notebook_create($1,$2) AS id", [alice, "Lote público"]);
      const id = created.rows[0]!.id;
      const insert = `INSERT INTO public.question_notebook_items (user_id, notebook_id, public_question_id)
        VALUES ($1,$2,$3), ($1,$2,$4) ON CONFLICT (notebook_id, public_question_id) DO NOTHING`;
      await db.query(insert, [alice, id, publicItem, another]);
      await db.query(insert, [alice, id, publicItem, another]);
      const found = (await list(alice)).find(row => row.id === id);
      expect(found?.questions).toHaveLength(2);
      expect(found?.questions).toEqual(expect.arrayContaining([
        { bank: "public", questionId: publicItem }, { bank: "public", questionId: another },
      ]));
    });
  });

  it("não grava parcialmente um lote que inclui questão particular de outra conta", async () => {
    await as(alice, async () => {
      const created = await db.query<{ id: string }>("SELECT public.notebook_create($1,$2) AS id", [alice, "Lote particular"]);
      const id = created.rows[0]!.id;
      const insert = `INSERT INTO public.question_notebook_items (user_id, notebook_id, private_question_id)
        VALUES ($1,$2,$3), ($1,$2,$4) ON CONFLICT (notebook_id, private_question_id) DO NOTHING`;
      await expect(db.query(insert, [alice, id, itemA, itemB])).rejects.toThrow("row-level security");
      expect((await list(alice)).find(row => row.id === id)?.questions).toEqual([]);
      await db.query(insert, [alice, id, itemA, itemA]);
      expect((await list(alice)).find(row => row.id === id)?.questions).toEqual([{ bank: "private", questionId: itemA }]);
    });
  });
});
