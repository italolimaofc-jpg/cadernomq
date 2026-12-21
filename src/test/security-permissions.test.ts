// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { migrateSecurity, setupSecurityDb } from "./security-db";
import { sendReport } from "@/lib/reports";

const insert = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: { getUser: async () => ({ data: { user: { email: "aluno@example.invalid" } } }) },
    from: (table: string) => {
      expect(table).toBe("question_reports");
      return { insert };
    },
  },
}));

const db = new PGlite();
const admin = "00000000-0000-4000-8000-000000000001";
const student = "00000000-0000-4000-8000-000000000002";
const question = "00000000-0000-4000-8000-000000000003";
async function session(id: string | null) {
  await db.exec("reset role");
  await db.query("select set_config('test.uid',$1,false)", [id ?? ""]);
  await db.exec(id ? "set role authenticated" : "set role anon");
}
const rows = async (sql: string, params: unknown[] = []) => (await db.query(sql, params)).rows;
const role = (id: string, name: string) => rows("select has_role($1,$2) as allowed", [id, name]);
const resolve =
  "update question_reports set status='resolvido',resolved_at=now() where question_id=$1 returning status";
const reserve = "select reserve_ai_usage('deepenChat','workspace')";

beforeAll(async () => {
  await setupSecurityDb(db);
  await db.query(
    "insert into auth.users(id,email) values ($1,'admin@example.invalid'),($2,'aluno@example.invalid')",
    [admin, student],
  );
  await db.query("insert into user_roles(user_id,role) values ($1,'admin'),($2,'user')", [
    admin,
    student,
  ]);
  await db.query(
    "insert into question_reports(question_id,user_id,status,resolved_at,category) values(gen_random_uuid(),$1,'resolvido',now(),'Outro')",
    [admin],
  );
  const snapshot = async () => [
    await rows("select * from question_reports"),
    await rows(
      "select pg_get_functiondef(oid) from pg_proc where proname like 'study_kit_%' order by oid",
    ),
  ];
  const before = await snapshot();
  await migrateSecurity(db);
  expect(await snapshot()).toEqual(before);
}, 30000);
afterAll(async () => {
  await db.close();
});

it("nega acesso anônimo a papéis, relatos e créditos", async () => {
  await session(null);
  for (const query of [
    () => role(admin, "admin"),
    () => rows("select * from question_reports"),
    () => rows(reserve),
  ]) {
    await expect(query()).rejects.toThrow(/permission denied/);
  }
});

it("mantém perfil e permissões da própria conta, RPCs administrativas e bancos isolados", async () => {
  await session(admin);
  expect(await role(admin, "admin")).toEqual([{ allowed: true }]);
  expect(await role(student, "user")).toEqual([{ allowed: true }]);
  expect(await rows("select * from find_public_duplicate_groups()")).toEqual([]);
  await rows(reserve);
  await rows(
    "insert into public_questions(id,subject,statement,answer) values($1,'Teste','Caso','A')",
    [question],
  );
  await rows("insert into questions(source,subject,statement) values('manual','Teste','Privada')");
  await session(student);
  expect(await rows("select display_name from profiles")).toEqual([{ display_name: "aluno" }]);
  expect(await rows("select role from user_roles")).toEqual([{ role: "user" }]);
  expect(await role(student, "user")).toEqual([{ allowed: true }]);
  expect(await role(student, "admin")).toEqual([{ allowed: false }]);
  expect(await role(admin, "admin")).toEqual([{ allowed: false }]);
  await expect(rows(reserve)).rejects.toThrow("AI_ADMIN_ONLY");
  await rows("select reserve_ai_usage('deepenChat','byok')");
  await expect(rows("select * from find_public_duplicate_groups()")).rejects.toThrow("forbidden");
  expect(await rows("select id from public_questions")).toEqual([{ id: question }]);
  expect(await rows("update public_questions set answer='B' returning id")).toEqual([]);
  expect(await rows("select * from questions")).toEqual([]);
});

it("aceita o envio compartilhado com Android e reserva a resolução ao administrador", async () => {
  await session(student);
  expect(await rows("select * from question_reports")).toEqual([]);
  for (const [owner, status, date] of [
    [admin, "pendente", null],
    [student, "resolvido", null],
    [student, "pendente", "2026-01-01"],
  ]) {
    await expect(
      rows(
        "insert into question_reports(question_id,category,user_id,status,resolved_at) values($1,'Outro',$2,$3,$4)",
        [question, owner, status, date],
      ),
    ).rejects.toThrow(/row-level security/);
  }
  insert.mockImplementationOnce(async (payload) => {
    expect(Object.keys(payload).sort()).toEqual([
      "category",
      "description",
      "question_id",
      "user_email",
    ]);
    await rows(
      "insert into question_reports(question_id,category,description,user_email) values($1,$2,$3,$4)",
      [payload.question_id, payload.category, payload.description, payload.user_email],
    );
    return { error: null };
  });
  await sendReport(question, "Outro", "Revisar");
  expect(await rows(resolve, [question])).toEqual([]);
  expect(await rows("delete from question_reports returning id")).toEqual([]);
  await session(admin);
  expect(
    await rows(
      "select user_id,resolved_at from question_reports where status='pendente' order by created_at desc",
    ),
  ).toEqual([{ user_id: student, resolved_at: null }]);
  expect(await rows(resolve, [question])).toEqual([{ status: "resolvido" }]);
  await session(student);
  expect(
    await rows("update question_reports set status='pendente',resolved_at=null returning id"),
  ).toEqual([]);
  expect(await rows("select status from question_reports")).toEqual([{ status: "resolvido" }]);
});
