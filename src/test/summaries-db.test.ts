// @vitest-environment node
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const db = new PGlite();
const author = "00000000-0000-0000-0000-000000000001";
const reader = "00000000-0000-0000-0000-000000000002";
let privateId = "";
let publicId = "";

beforeAll(async () => {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema auth;
    grant usage on schema auth to authenticated;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.user', true), '')::uuid $$;
  `);
  await db.exec(await readFile(new URL("../../drizzle/migrations/0015_summaries.sql", import.meta.url), "utf8"));
  await db.query("select set_config('test.user', $1, false)", [author]);
  await db.exec("set role authenticated");
  const inserted = await db.query<{ id: string; is_public: boolean }>(`
    insert into public.summaries (title, area, subject, content, is_public)
    values ('Privado', 'Medicina', 'Pediatria', 'texto privado', false),
           ('Público', 'Medicina', 'Pediatria', 'texto público', true)
    returning id, is_public
  `);
  privateId = inserted.rows.find((row) => !row.is_public)?.id ?? "";
  publicId = inserted.rows.find((row) => row.is_public)?.id ?? "";
  await db.exec("reset role");
}, 30000);

afterAll(async () => { await db.close(); });

async function asUser(id: string) {
  await db.query("select set_config('test.user', $1, false)", [id]);
  await db.exec("set role authenticated");
}

describe("Resumos da Área de Estudo", () => {
  it("mostra ao leitor somente os próprios resumos e os públicos", async () => {
    await asUser(reader);
    try {
      const result = await db.query<{ id: string }>("select id from public.summaries order by title");
      expect(result.rows.map((row) => row.id)).toEqual([publicId]);
    } finally {
      await db.exec("reset role");
    }
  });

  it("impede editar ou excluir resumo de outro usuário", async () => {
    await asUser(reader);
    try {
      const updated = await db.query("update public.summaries set title='Invasão' where id=$1 returning id", [publicId]);
      const deleted = await db.query("delete from public.summaries where id=$1 returning id", [publicId]);
      expect(updated.rows).toEqual([]);
      expect(deleted.rows).toEqual([]);
    } finally {
      await db.exec("reset role");
    }
  });

  it("copia um resumo público como privado e pertencente a quem copiou", async () => {
    await asUser(reader);
    try {
      const forked = await db.query<{ fork_summary: string }>("select public.fork_summary($1)", [publicId]);
      const copyId = forked.rows[0]?.fork_summary;
      expect(copyId).toBeTruthy();
      const copy = await db.query<{ user_id: string; title: string; content: string; is_public: boolean }>(
        "select user_id, title, content, is_public from public.summaries where id=$1",
        [copyId],
      );
      expect(copy.rows).toEqual([{ user_id: reader, title: "Público (cópia)", content: "texto público", is_public: false }]);
      await expect(db.query("select public.fork_summary($1)", [privateId])).rejects.toThrow("Resumo não encontrado ou não é público");
    } finally {
      await db.exec("reset role");
    }
  });

  it("nega a cópia para visitantes anônimos", async () => {
    await db.exec("set role anon");
    try {
      await expect(db.query("select public.fork_summary($1)", [publicId])).rejects.toThrow("permission denied");
    } finally {
      await db.exec("reset role");
    }
  });
});
