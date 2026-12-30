import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";
import type { DailyChallenge } from "@/lib/daily-question";

it("fixa uma questão e grava só a primeira resposta de cada conta no histórico público", async () => {
  const db = new PGlite();
  const a = "10000000-0000-0000-0000-000000000001";
  const b = "10000000-0000-0000-0000-000000000002";
  const c = "10000000-0000-0000-0000-000000000003";
  const good = "20000000-0000-0000-0000-000000000001";
  const win = async (id: string) => {
    await db.exec("RESET ROLE; SET ROLE authenticated;");
    await db.query("SELECT set_config('test.user', $1, false)", [id]);
  };
  const read = async () => (await db.query<{ data: DailyChallenge }>(
    "SELECT public.get_daily_question() AS data")).rows[0]!.data;
  const submit = async (day: string, id: string, answer: string) => (await db.query<{ data: DailyChallenge }>(
    "SELECT public.submit_daily_question($1::date, $2::uuid, $3::text) AS data", [day, id, answer])).rows[0]!.data;

  try {
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
      CREATE SCHEMA auth; GRANT USAGE ON SCHEMA auth TO authenticated;
      CREATE TABLE auth.users (id uuid PRIMARY KEY, email text, raw_user_meta_data jsonb);
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
        SELECT nullif(current_setting('test.user', true), '')::uuid
      $$;
    `);
    for (const name of ["0000_profiles_and_questions", "0005_public_bank_roles_answers", "0006_public_instituicao_tipo", "0007_detailed_answers_vf"]) {
      await db.exec(await readFile(`drizzle/migrations/${name}.sql`, "utf8"));
    }
    await db.exec(await readFile("docs/hml/tentativas.sql", "utf8"));
    await db.exec(await readFile("drizzle/migrations/0030_daily_question.sql", "utf8"));
    const oidBefore=(await db.query("SELECT 'public._daily_question_candidate(date,uuid)'::regprocedure::oid AS oid")).rows;
    await db.exec(await readFile("drizzle/migrations/0086_daily_question_fast_seek.sql", "utf8"));
    expect((await db.query("SELECT 'public._daily_question_candidate(date,uuid)'::regprocedure::oid AS oid")).rows).toEqual(oidBefore);
    await db.query("INSERT INTO auth.users (id,email) VALUES ($1,'a@example.test'),($2,'b@example.test'),($3,'c@example.test')", [a,b,c]);
    await db.query(`INSERT INTO public.public_questions(id,created_by,subject,statement,options,answer,explanation)
        VALUES ($1,$2,'Anatomia','Qual nervo inerva o reto lateral?',$3,'B','Abducente.')`, [good,a,JSON.stringify([
        { letter: "A", text: "Óptico" }, { letter: "B", text: "Abducente" },
      ])]);
    await db.query(`INSERT INTO public.public_questions(created_by,subject,statement,options,answer,explanation)
        VALUES ($1,'Anatomia','Registro com alternativas inválidas','{"letter":"A"}','A','Não elegível')`, [a]);
    await db.exec("SET ROLE anon;");
    await expect(read()).rejects.toMatchObject({ code: "42501" });

    await win(a);
    const today = await read();
    expect(today.question).toMatchObject({ id: good, options: ["Óptico","Abducente"] });
    expect(today.question).not.toHaveProperty("answer");
    expect(today.question).not.toHaveProperty("explanation");
    expect(today.response).toBeNull();
    await expect(db.query("SELECT * FROM public.daily_questions")).rejects.toMatchObject({ code: "42501" });

    await win(b);
    await db.exec("SET TIME ZONE 'Asia/Tokyo'");
    const other = await read();
    expect(other.question).toEqual(today.question);
    expect(other.day).toEqual(today.day);
    expect(Date.parse(other.expires_at)).toEqual(Date.parse(today.expires_at));
    expect((await db.query("SELECT timezone('America/Sao_Paulo', $1::timestamptz)::date - $2::date AS tomorrow", [other.expires_at, other.day])).rows)
      .toEqual([{ tomorrow: 1 }]);
    await expect(submit(today.day, good, "C")).rejects.toMatchObject({ code: "22023" });
    await expect(submit("2000-01-01", good, "A")).rejects.toMatchObject({ code: "22023" });

    const result = await submit(today.day, good, "A");
    expect(result.response).toEqual({ selected: "A", correct: "B", is_correct: false, explanation: "Abducente." });
    expect((await submit(today.day, good, "B")).response).toEqual(result.response);
    expect((await read()).response).toEqual(result.response);
    expect((await db.query("SELECT jsonb_array_length(detail->'hist') AS attempts FROM public.user_answers")).rows)
      .toEqual([{ attempts: 1 }]);

    await win(a);
    expect((await read()).response).toBeNull();
    expect((await submit(today.day, good, "B")).response?.is_correct).toBe(true);
    expect((await db.query("SELECT selected FROM public.user_answers")).rows).toEqual([{ selected: "B" }]);

    await db.exec("RESET ROLE;");
    await db.query("UPDATE public.public_questions SET statement = statement || ' (editada)' WHERE id=$1", [good]);
    await win(b);
    expect((await read()).response).toEqual(result.response);
    await win(c);
    expect((await read()).question).toBeNull();
    await expect(submit(today.day, good, "A")).rejects.toMatchObject({ code: "22023" });

    await db.exec("RESET ROLE;");
    const otherGood = "20000000-0000-0000-0000-000000000002";
    await db.query(`INSERT INTO public.public_questions(id,created_by,subject,statement,options,answer,explanation)
      VALUES ($1,$2,'Anatomia','Qual nervo é testado nesta pergunta?',$3,'A','Explicação.')`,
      [otherGood,a,JSON.stringify([{letter:"A",text:"Uma opção"},{letter:"B",text:"Outra opção"}])]);
    const nextDay=(await db.query<{ id:string }>("SELECT (_daily_question_candidate($1::date+1)).question_id::text AS id",[today.day])).rows[0];
    expect(nextDay?.id).toBe(otherGood);
    expect((await db.query<{id:string}>("SELECT (_daily_question_candidate($1::date,$2::uuid)).question_id::text AS id",[today.day,good])).rows[0]?.id).toBe(good);
    expect((await db.query("SELECT (_daily_question_candidate($1::date,'ffffffff-ffff-ffff-ffff-ffffffffffff')).question_id AS id",[today.day])).rows[0]).toEqual({id:null});
    await db.exec("SET ROLE authenticated;");
    await expect(db.query("SELECT public._daily_question_candidate(current_date)")).rejects.toMatchObject({code:"42501"});
    await db.exec("RESET ROLE;");
    await db.exec(await readFile("drizzle/rollback/0086_daily_question_fast_seek.sql", "utf8"));
    expect((await db.query("SELECT 'public._daily_question_candidate(date,uuid)'::regprocedure::oid AS oid")).rows).toEqual(oidBefore);
    await db.exec(await readFile("docs/sql/daily-question-rollback.sql", "utf8"));
    expect((await db.query("SELECT count(*)::int AS attempts FROM public.user_answers WHERE bank='public'")).rows).toEqual([{ attempts: 2 }]);
    expect((await db.query("SELECT to_regprocedure('public.sync_question_attempt(uuid,uuid,uuid,text,text,timestamptz,integer,bigint)') IS NOT NULL AS ready")).rows)
      .toEqual([{ ready: true }]);
  } finally {
    await db.close();
  }
}, 20_000);
