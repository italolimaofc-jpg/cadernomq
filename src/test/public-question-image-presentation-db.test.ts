import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";

const migration = (name: string) => readFile(resolve("drizzle", "migrations", `${name}.sql`), "utf8");
const admin = "00000000-0000-0000-0000-000000000001";
const reader = "00000000-0000-0000-0000-000000000002";

it("preserva as figuras antigas e só permite ao admin salvar legenda e disposição", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE ROLE authenticated; CREATE ROLE service_role;
      CREATE SCHEMA auth; GRANT USAGE ON SCHEMA auth TO authenticated;
      CREATE TABLE auth.users (id uuid PRIMARY KEY, email text);
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
        SELECT nullif(current_setting('test.user', true), '')::uuid
      $$;
      CREATE TABLE public.questions (id uuid, user_id uuid, attempt jsonb);
    `);
    await db.exec(await migration("0005_public_bank_roles_answers"));
    await db.query("INSERT INTO auth.users (id) VALUES ($1), ($2)", [admin, reader]);
    await db.query("INSERT INTO public.user_roles (user_id, role) VALUES ($1, 'admin')", [admin]);
    await db.query("INSERT INTO public.public_questions (created_by, subject, statement, answer, images) VALUES ($1, 'Assunto', 'Questão', 'A', ARRAY['a.jpg','b.jpg'])", [admin]);
    await db.exec(await migration("0020_public_question_image_presentation"));

    const presentation = { layout: "side-by-side", captions: ["", "Corte lateral"] };
    const update = () => db.query("UPDATE public.public_questions SET image_presentation=$1::jsonb RETURNING image_presentation", [JSON.stringify(presentation)]);
    const read = () => db.query("SELECT images, image_presentation FROM public.public_questions");
    await db.query("SELECT set_config('test.user',$1,false)", [reader]);
    await db.exec("SET ROLE authenticated");
    expect((await read()).rows).toEqual([{ images: ["a.jpg", "b.jpg"], image_presentation: {} }]);
    expect((await update()).rows).toEqual([]);
    await db.exec("RESET ROLE");
    await db.query("SELECT set_config('test.user',$1,false)", [admin]);
    await db.exec("SET ROLE authenticated");
    expect((await update()).rows).toEqual([{ image_presentation: presentation }]);
    await db.exec("RESET ROLE");
    await db.query("SELECT set_config('test.user',$1,false)", [reader]);
    await db.exec("SET ROLE authenticated");
    expect((await read()).rows).toEqual([{ images: ["a.jpg", "b.jpg"], image_presentation: presentation }]);
  } finally {
    await db.close();
  }
}, 20_000);
