// @vitest-environment node
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, it } from "vitest";
const db = new PGlite();
const a = "00000000-0000-0000-0000-000000000101",
  b = "00000000-0000-0000-0000-000000000102";
let summary = "",
  comment = "";
const migration = (file: string) =>
  readFile(
    new URL("../../drizzle/migrations/" + file, import.meta.url),
    "utf8",
  );
async function as(id: string) {
  await db.exec("reset role");
  await db.query("select set_config('test.user',$1,false)", [id]);
  await db.exec("set role authenticated");
}
beforeAll(async () => {
  await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth;
    grant usage on schema auth to authenticated;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.user', true),'')::uuid $$;`);
  await db.exec(await migration("0015_summaries.sql"));
  await db.exec(await migration("0038_summary_comments.sql"));
  await as(a);
  summary = (
    await db.query<{ id: string }>(
      "insert into public.summaries(title,area,subject,content,is_public) values ('Original','Medicina','Semiologia','texto original',true) returning id",
    )
  ).rows[0]!.id;
}, 30000);
afterAll(async () => {
  await db.close();
});
it("owner creates, edits and deletes a private comment; summary content is unchanged", async () => {
  await as(a);
  comment = (
    await db.query<{ id: string }>(
      "insert into public.summary_comments(summary_id,quote,start_offset,body) values($1,'texto',0,'nota A') returning id",
      [summary],
    )
  ).rows[0]!.id;
  expect(
    (
      await db.query(
        "update public.summary_comments set body='nota editada' where id=$1 returning body",
        [comment],
      )
    ).rows,
  ).toEqual([{ body: "nota editada" }]);
  expect(
    (
      await db.query("select content from public.summaries where id=$1", [
        summary,
      ])
    ).rows,
  ).toEqual([{ content: "texto original" }]);
  await expect(
    db.query("update public.summary_comments set quote='outro' where id=$1", [
      comment,
    ]),
  ).rejects.toThrow();
  await expect(
    db.query(
      "insert into public.summary_comments(summary_id,user_id,quote,start_offset,body) values($1,$2,'texto',0,'invasão')",
      [summary, b],
    ),
  ).rejects.toThrow();
});
it("public summary and fork do not expose private notes; cross-account writes are blocked", async () => {
  await as(b);
  expect(
    (
      await db.query(
        "select id from public.summary_comments where summary_id=$1",
        [summary],
      )
    ).rows,
  ).toEqual([]);
  expect(
    (
      await db.query(
        "update public.summary_comments set body='invasão' where id=$1 returning id",
        [comment],
      )
    ).rows,
  ).toEqual([]);
  expect(
    (
      await db.query(
        "delete from public.summary_comments where id=$1 returning id",
        [comment],
      )
    ).rows,
  ).toEqual([]);
  await expect(
    db.query(
      "insert into public.summary_comments(summary_id,quote,start_offset,body) values($1,'texto',0,'invasão')",
      [summary],
    ),
  ).rejects.toThrow();
  const copy = (
    await db.query<{ fork_summary: string }>("select public.fork_summary($1)", [
      summary,
    ])
  ).rows[0]!.fork_summary;
  expect(
    (
      await db.query(
        "select id from public.summary_comments where summary_id=$1",
        [copy],
      )
    ).rows,
  ).toEqual([]);
  expect(
    (
      await db.query(
        "insert into public.summary_comments(summary_id,quote,start_offset,body) values($1,'texto',0,'nota B') returning body",
        [copy],
      )
    ).rows,
  ).toEqual([{ body: "nota B" }]);
  await as(a);
  expect(
    (await db.query("select body from public.summary_comments")).rows,
  ).toEqual([{ body: "nota editada" }]);
});
it("anonymous access is denied; deletion of own summary cascades only its own comments", async () => {
  await db.exec("reset role; set role anon");
  await expect(
    db.query("select * from public.summary_comments"),
  ).rejects.toThrow();
  await as(a);
  await db.query("delete from public.summaries where id=$1", [summary]);
  expect(
    (await db.query("select * from public.summary_comments")).rows,
  ).toEqual([]);
  await as(b);
  expect(
    (await db.query("select body from public.summary_comments")).rows,
  ).toEqual([{ body: "nota B" }]);
});
