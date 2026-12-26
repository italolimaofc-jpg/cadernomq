// @vitest-environment node
import { createHash } from "node:crypto";
import { cp, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite, type Transaction } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { expect, it } from "vitest";

const migrations = fileURLToPath(new URL("../../drizzle/migrations/", import.meta.url));
const deferred = fileURLToPath(
  new URL("../../docs/migrations-adiadas/tags-primeiro/", import.meta.url),
);
const admin = "10000000-1000-1000-1000-000000000001";
const reader = "10000000-1000-1000-1000-000000000002";
const question = "20000000-2000-2000-2000-000000000001";

it("executa tags e sua migração de disparo após 0016 e permite ativar as padronizações depois", async () => {
  const root = await mkdtemp(join(tmpdir(), "tags-release-"));
  const db = new PGlite({ extensions: { pg_trgm } });
  try {
    // Our hand-written migration files contain multiple statements per chunk.
    // Use PGlite's simple protocol for unparameterized chunks, as a PostgreSQL
    // client does with the production driver; retain Drizzle's transaction and
    // real ledger, parameters, SQL and file hashes.
    const transact = db.transaction.bind(db);
    db.transaction = <T>(callback: (tx: Transaction) => Promise<T>) =>
      transact((tx) => callback({
        ...tx,
        query: async <R>(statement: string, params?: unknown[], options?: Parameters<Transaction["query"]>[2]) => {
          if (params?.length) return tx.query<R>(statement, params, options);
          const results = await tx.exec(statement, options);
          return results.at(-1) as Awaited<ReturnType<Transaction["query"]>> & { rows: R[] };
        },
      }));
    const runner = drizzle(db);
    const folder = join(root, "migrations");
    const journal = join(folder, "meta", "_journal.json");
    await cp(migrations, folder, { recursive: true });
    // The repository stores SQL as LF. Checkout conversion on Windows must
    // not change the bytes of the historical migration ledger in this fixture.
    for (const filename of await readdir(folder)) {
      if (!filename.endsWith(".sql")) continue;
      const path = join(folder, filename);
      const raw = await readFile(path, "utf8");
      await writeFile(path, raw.replace(/\r\n/g, "\n"), "utf8");
    }
    const current = JSON.parse(await readFile(journal, "utf8"));
    // Replay the historical tags release without applying newer migrations.
    const release = { ...current, entries: current.entries.slice(0, 19) };
    const base = release.entries.slice(0, 17);
    const [tags, trigger] = release.entries.slice(17);
    expect(base.map((e: { idx: number }) => e.idx)).toEqual(
      Array.from({ length: 17 }, (_, index) => index),
    );
    expect(base.at(-1).tag).toBe("0016_community_decks_duplicates");
    expect(tags).toMatchObject({ idx: 17, tag: "0018_public_question_tags", when: 1796446046403 });
    expect(trigger).toMatchObject({ idx: 18, tag: "0018_trigger_0018_queue", when: 1796602277916 });
    expect(release.entries).toHaveLength(19);

    const snapshot16 = JSON.parse(await readFile(join(folder, "meta", "0016_snapshot.json"), "utf8"));
    const snapshotName = `${String(tags.idx).padStart(4, "0")}_snapshot.json`;
    const tagsSnapshot = JSON.parse(await readFile(join(folder, "meta", snapshotName), "utf8"));
    expect(tagsSnapshot.prevId).toBe(snapshot16.id);
    const triggerSnapshot = JSON.parse(await readFile(join(folder, "meta", "0018_snapshot.json"), "utf8"));
    expect(triggerSnapshot.id).not.toBe(tagsSnapshot.id);
    expect(triggerSnapshot).toEqual({ ...tagsSnapshot, id: triggerSnapshot.id, prevId: tagsSnapshot.id });
    const triggerHash = createHash("sha256")
      .update(await readFile(join(folder, trigger.tag + ".sql")))
      .digest("hex");
    const tagsHash = createHash("sha256")
      .update(await readFile(join(folder, tags.tag + ".sql")))
      .digest("hex");
    expect(tagsHash).toBe("b62963402a8e5d74f694cf26096b53cdd924b6351693d0714fb39e5a6069b828");

    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
      CREATE SCHEMA extensions;
      CREATE SCHEMA auth; GRANT USAGE ON SCHEMA auth TO authenticated;
      CREATE TABLE auth.users (id uuid primary key, email text, raw_user_meta_data jsonb);
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
        SELECT nullif(current_setting('test.user', true), '')::uuid
      $$;
      CREATE SCHEMA storage;
      CREATE TABLE storage.objects (bucket_id text, name text);
      ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
      CREATE FUNCTION storage.foldername(name text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$
        SELECT string_to_array(name, '/')
      $$;
    `);
    await writeFile(journal, JSON.stringify({ ...release, entries: base }));
    await migrate(runner, { migrationsFolder: folder });
    const history = () =>
      db.query<{ created_at: number; hash: string }>(
        "SELECT created_at, hash FROM drizzle.__drizzle_migrations ORDER BY created_at",
      );
    const initialHistory = (await history()).rows;
    expect(initialHistory).toHaveLength(17);
    expect(Number(initialHistory.at(-1)?.created_at)).toBe(base.at(-1).when);

    await db.query("INSERT INTO auth.users (id,email) VALUES ($1,'admin@test.invalid'), ($2,'reader@test.invalid')", [admin, reader]);
    await db.query("INSERT INTO public.user_roles(user_id,role) VALUES ($1,'admin')", [admin]);
    await db.query(
      "INSERT INTO public.public_questions (id,created_by,area,subject,instituicao,statement,answer) " +
      "VALUES ($1,$2,'Pediatria','ITU','Unicamp','Questão sintética','A')",
      [question, admin],
    );
    const stored = () => db.query(
      "SELECT to_jsonb(q) - 'tags' - 'tag_keys' AS registro FROM public.public_questions q ORDER BY q.id",
    );
    const before = (await stored()).rows;

    await writeFile(journal, JSON.stringify({ ...release, entries: [...base, tags] }));
    await migrate(runner, { migrationsFolder: folder });
    await migrate(runner, { migrationsFolder: folder });
    const afterTags = (await history()).rows;
    expect(afterTags.slice(0, -1)).toEqual(initialHistory);
    expect(Number(afterTags.at(-1)?.created_at)).toBe(tags.when);
    expect(afterTags.at(-1)?.hash).toBe(tagsHash);
    expect((await stored()).rows).toEqual(before);

    await writeFile(journal, JSON.stringify(release));
    await migrate(runner, { migrationsFolder: folder });
    await migrate(runner, { migrationsFolder: folder });
    const afterTrigger = (await history()).rows;
    expect(afterTrigger.slice(0, -1)).toEqual(afterTags);
    expect(afterTrigger).toHaveLength(afterTags.length + 1);
    expect(Number(afterTrigger.at(-1)?.created_at)).toBe(trigger.when);
    expect(afterTrigger.at(-1)?.hash).toBe(triggerHash);
    expect((await stored()).rows).toEqual(before);
    const notYet = await db.query(
      "SELECT to_regclass('public.public_subject_normalization_log') IS NULL AS assuntos_pendentes, " +
      "to_regprocedure('public.public_institution_aliases()') IS NULL AS instituicoes_pendentes",
    );
    expect(notYet.rows).toEqual([{ assuntos_pendentes: true, instituicoes_pendentes: true }]);

    const editTag = () => db.query(
      "UPDATE public.public_questions SET tags = array['Infecção urinária'] WHERE id=$1 RETURNING id",
      [question],
    );
    await db.query("SELECT set_config('test.user',$1,false)", [reader]);
    await db.exec("SET ROLE authenticated");
    expect((await editTag()).rows).toEqual([]);
    await db.exec("RESET ROLE");

    await db.query("SELECT set_config('test.user',$1,false)", [admin]);
    await db.exec("SET ROLE authenticated");
    expect((await editTag()).rows).toEqual([{ id: question }]);
    const filtered = await db.query<{ result: { total: number; rows: { id: string }[] } }>(
      "SELECT public.public_questions_page($1,0,25) AS result",
      [JSON.stringify({ tags: ["infeccao urinaria"] })],
    );
    expect(filtered.rows[0]?.result).toMatchObject({ total: 1, rows: [{ id: question }] });
    await db.exec("RESET ROLE");

    const restored = [
      ["0017_standardize_public_subjects", "0020_standardize_public_subjects"],
      ["0019_standardize_public_institutions", "0021_standardize_public_institutions"],
    ];
    // New timestamps ensure the deferred SQL is not skipped after the full tags release, including the trigger.
    for (const [i, [archived, tag]] of restored.entries()) {
      await cp(join(deferred, archived + ".sql"), join(folder, tag + ".sql"));
      release.entries.push({ ...tags, idx: trigger.idx + 1 + i, when: trigger.when + 1 + i, tag });
    }
    await writeFile(journal, JSON.stringify(release));
    await migrate(runner, { migrationsFolder: folder });
    await migrate(runner, { migrationsFolder: folder });
    const finalHistory = (await history()).rows;
    expect(finalHistory.slice(0, afterTrigger.length)).toEqual(afterTrigger);
    expect(finalHistory).toHaveLength(afterTrigger.length + 2);
    expect((await db.query(
      "SELECT subject,instituicao,tags,statement,answer FROM public.public_questions WHERE id=$1",
      [question],
    )).rows).toEqual([{
      subject: "Infecções do trato urinário (ITU)",
      instituicao: "UNICAMP",
      tags: ["Infecção urinária"],
      statement: "Questão sintética",
      answer: "A",
    }]);
  } finally {
    await db.close();
    await rm(root, { recursive: true, force: true });
  }
}, 45_000);
