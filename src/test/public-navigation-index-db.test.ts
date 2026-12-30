// @vitest-environment node
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const db = new PGlite();
const alice = "00000000-0000-0000-0000-000000000001";
const bob = "00000000-0000-0000-0000-000000000002";
const ids = [1, 2, 3, 4].map((n) => "00000000-0000-0000-0001-" + String(n).padStart(12, "0"));
const sql = readFileSync(
  new URL("../../drizzle/migrations/0058_public_navigation_index.sql", import.meta.url),
  "utf8",
);

beforeAll(async () => {
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated;
    CREATE SCHEMA auth;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
      SELECT nullif(current_setting('request.jwt.claim.sub', true),'')::uuid
    $$;
    GRANT USAGE ON SCHEMA auth TO authenticated;
    CREATE TABLE public.public_questions (
      id uuid PRIMARY KEY, created_at timestamptz NOT NULL, area text, subject text,
      instituicao text,banca text,institution_filter text GENERATED ALWAYS AS(coalesce(instituicao,banca)) STORED,
      ano integer,tipo text,tag_keys text[],statement text,modalidade text,especialidade_prova text
    );
    CREATE TABLE public.user_answers (
      id uuid PRIMARY KEY, question_id uuid,user_id uuid,bank text,correct boolean,detail jsonb,
      UNIQUE (question_id,user_id,bank)
    );
    ALTER TABLE public.public_questions ENABLE ROW LEVEL SECURITY;
    ALTER TABLE public.user_answers ENABLE ROW LEVEL SECURITY;
    CREATE POLICY read_public ON public.public_questions FOR SELECT TO authenticated USING (true);
    CREATE POLICY own_answers ON public.user_answers FOR SELECT TO authenticated USING (auth.uid()=user_id);
    GRANT SELECT ON public.public_questions,public.user_answers TO authenticated;
    CREATE FUNCTION public.public_tag_keys(labels text[]) RETURNS text[] LANGUAGE sql IMMUTABLE STRICT AS $$
      SELECT ARRAY(SELECT lower(label) FROM unnest(labels) WITH ORDINALITY AS u(label,ord) ORDER BY ord)
    $$;
    CREATE FUNCTION public.public_question_origins(q public.public_questions) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$
      SELECT CASE WHEN q.institution_filter='UFPE' THEN ARRAY['Prova'] ELSE ARRAY['Outro'] END
    $$;
    CREATE FUNCTION public.public_question_status_matches(a public.user_answers, f jsonb)
      RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path='' AS $$
      SELECT CASE coalesce(f->>'status','Todas')
        WHEN 'Todas' THEN true WHEN 'Respondidas' THEN a.id IS NOT NULL
        WHEN 'Não respondidas' THEN a.id IS NULL WHEN 'Acertadas' THEN a.correct
        WHEN 'Erradas' THEN a.correct=false WHEN 'review' THEN a.id IS NOT NULL AND
          (CASE WHEN a.detail ? 'streak' THEN (a.detail->>'streak')::int < greatest(1, least(5,coalesce((f->>'goal')::int,1))) ELSE NOT a.correct END)
        ELSE false END
      $$;
    INSERT INTO public.public_questions(id,created_at,area,subject,instituicao,banca,ano,tipo,tag_keys,statement) VALUES
    ('${ids[0]}','2026-01-01','Pediatria','Asma','UFPE',NULL,2025,'Objetiva',ARRAY['pulmão'],'bronco espasmo'),
    ('${ids[1]}','2026-01-02','Pediatria','Asma',NULL,'UFPE',NULL,'Objetiva',ARRAY['pulmão'],'bronco espasmo'),
    ('${ids[2]}','2026-01-02','Clínica','Asma','Outra',NULL,2024,'Objetiva',ARRAY['pulmão','asma'],'bronco espasmo'),
    ('${ids[3]}','2026-01-03','Clínica','Outra','UFPE',NULL,2024,'Discursiva',ARRAY['outra'],'outra questão');
    INSERT INTO public.user_answers VALUES
    (gen_random_uuid(),'${ids[0]}','${alice}','public',false,'{}'),
    (gen_random_uuid(),'${ids[1]}','${alice}','public',true,'{"streak":1}'),
    (gen_random_uuid(),'${ids[2]}','${alice}','public',false,'{"streak":null}'),
    (gen_random_uuid(),'${ids[3]}','${bob}','public',true,'{}');
    `);
  await db.exec(sql);
  await db.exec(readFileSync(new URL("../../drizzle/migrations/0088_public_navigation_fast_index.sql",import.meta.url),"utf8"));
  await db.exec(`UPDATE public.public_questions SET modalidade='r_mais', especialidade_prova='Pediatria' WHERE id='${ids[0]}'`);
}, 30000);
afterAll(() => db.close());

async function load(filters: object = {}, offset = 0, limit = 10000, user = alice) {
  await db.exec(
    `RESET ROLE; SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub','${alice}',false);`,
  );
  const r = await db.query<{ result: unknown[] }>(
    "SELECT public.public_question_navigation_index($1,$2,$3,$4) result",
    [user, JSON.stringify(filters), offset, limit],
  );
  return r.rows[0]!.result;
}
describe("compact public navigation", () => {
  it("retains global order, null status and exact paging, without another account's result", async () => {
    expect(await load()).toEqual([
      [ids[3], null],
      [ids[1], true],
      [ids[2], false],
      [ids[0], false],
    ]);
    expect(await load({}, 1, 2)).toEqual([
      [ids[1], true],
      [ids[2], false],
    ]);
    expect(await load({ sort: "ano-asc" })).toEqual([
      [ids[3], null],
      [ids[2], false],
      [ids[0], false],
      [ids[1], true],
    ]);
    expect(await load({ sort: "ano-desc" })).toEqual([
      [ids[0], false],
      [ids[3], null],
      [ids[2], false],
      [ids[1], true],
    ]);
    expect(await load({ sort: "resp" })).toEqual([
      [ids[3], null],
      [ids[1], true],
      [ids[2], false],
      [ids[0], false],
    ]);
  });
  it("preserves filters, tag intersection and review streak semantics", async () => {
    expect(
      await load({
        area: ["Pediatria"],
        subject: ["Asma"],
        banca: ["UFPE"],
        ano: ["2025"],
        tipo: ["Objetiva"],
        tags: ["PULMÃO"],
        search: "bronco_espasmo",
      }),
    ).toEqual([[ids[0], false]]);
    expect(await load({ status: "review", goal: 2 })).toEqual([
      [ids[1], true],
      [ids[0], false],
    ]);
    expect(await load({ status: "Não respondidas" })).toEqual([[ids[3], null]]);
    expect(await load({ status: "Erradas" })).toEqual([
      [ids[2], false],
      [ids[0], false],
    ]);
    expect(await load({ q: ids[2] })).toEqual([[ids[2], false]]);
  });
  it("preserves taxonomy pairs, origins, specialties and strict year labels", async () => {
    expect(await load({area: ["Pediatria"], subject: ["Canonical"], area_subject_pairs:[{area:"Pediatria",subject:"Asma"}], modalidade:["r_mais:Pediatria"], origem:"Prova", ano:["2025"]})).toEqual([[ids[0],false]]);
    expect(await load({ano:["02025", "-0", "2147483648", "not-year"]})).toEqual([]);
    expect(await load({modalidade:["nao_identificada"], origem:"Outro"})).toEqual([[ids[2],false]]);
  });
  it("denies other accounts and anonymous execution", async () => {
    await expect(load({}, 0, 5, bob)).rejects.toThrow("AUTH_REQUIRED");
    await db.exec("RESET ROLE; SET ROLE anon");
    await expect(
      db.query("SELECT public.public_question_navigation_index($1)", [alice]),
    ).rejects.toThrow(/permission denied/);
    await db.exec("RESET ROLE");
  });
});
