import { testarPrivado } from "./testar-delta-privado.mjs";
// node scripts/testar-delta-publico.mjs <prefixo npm com embedded-postgres@17.12.0-beta.19>
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const require = createRequire(resolve(process.argv[2], "package.json"));
const { default: PG } = await import(pathToFileURL(require.resolve("embedded-postgres")).href);
const socket = createServer();
await new Promise(ok => socket.listen(0, "127.0.0.1", ok));
const port = socket.address().port;
await new Promise(ok => socket.close(ok));
const servidor = new PG({ port, user: "postgres", password: randomBytes(20).toString("hex"),
  databaseDir: await mkdtemp(join(tmpdir(), "catalogo-delta-")), persistent: false,
  initdbFlags: ["--encoding=UTF8","--locale=C"], postgresFlags: ["-h","127.0.0.1"],
  onLog() {}, onError() {} });
const sql = nome => readFile(new URL("../drizzle/migrations/" + nome + ".sql", import.meta.url), "utf8");
const clientes = [];
const id = n => "a0000000-0000-4000-8000-" + String(n).padStart(12, "0");
try {
  await servidor.initialise();
  await servidor.start();
  for (let i = 0; i < 3; i++) {
    const c = servidor.getPgClient("postgres", "127.0.0.1");
    clientes.push(c);
    await c.connect();
  }
  const [db, leitor, escritor] = clientes;
  await db.query(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA auth; CREATE SCHEMA extensions; CREATE SCHEMA storage;
    GRANT USAGE ON SCHEMA auth TO authenticated;
    CREATE TABLE auth.users (id uuid PRIMARY KEY, email text, raw_user_meta_data jsonb);
    CREATE TABLE storage.objects (name text, bucket_id text);
    CREATE FUNCTION storage.foldername(text) RETURNS text[] LANGUAGE sql AS
      $$ SELECT string_to_array($1, '/') $$;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
      $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
  `);
  for (const nome of ["0000_profiles_and_questions","0001_add_area","0002_question_images",
    "0004_difficulty_highlights","0005_public_bank_roles_answers","0006_public_instituicao_tipo",
    "0007_detailed_answers_vf","0012_question_bank_scale","0014_indexed_bank_filter_path",
    "0018_public_question_tags","0020_public_question_image_presentation","0028_public_json_import_candidates"]) {
    await db.query(await sql(nome));
  }
  const migracao = await sql("0039_public_catalog_delta");
  const reverter = await readFile(new URL("../docs/hml/0039-rollback.sql", import.meta.url), "utf8");
  const versao = async () => (await leitor.query("SELECT public.public_catalog_version() v")).rows[0].v;
  const pagina = async (base, alvo, cursor) => (await leitor.query(
    "SELECT public.public_catalog_delta($1,$2,$3,$4,$5) d",
    [base.geracao,base.revisao,alvo.revisao,cursor?.revisao,cursor?.id])).rows[0].d;
  await db.query(migracao);
  await leitor.query("SET ROLE authenticated");
  const inicial = await versao();
  await assert.rejects(pagina(inicial,inicial), { code: "42501" });
  await leitor.query("SELECT set_config('test.uid',$1,false)", [randomUUID()]);
  await assert.rejects(leitor.query("SELECT * FROM catalog_sync.changes"), { code: "42501" });
  await assert.rejects(leitor.query("SELECT catalog_sync.prune()"), { code: "42501" });
  const anon = await db.query("SELECT has_function_privilege('anon','public.public_catalog_delta(uuid,bigint,bigint,bigint,uuid)','EXECUTE') allowed");
  assert.equal(anon.rows[0].allowed, false);
  assert.equal(inicial.delta, 1);
  await db.query(`INSERT INTO public.public_questions(id,created_by,subject,statement,options,answer,tipo)
    SELECT ('a0000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,$1,'Área','Teste',
    '[{"letter":"A","text":"A"},{"letter":"B","text":"B"}]'::jsonb,'A','fechada'
    FROM generate_series(1,18835) n`, [randomUUID()]);
  const carga = await versao();
  assert.equal(carga.revisao, "1");
  const inicio = await pagina(inicial,carga);
  assert.equal(inicio.itens.length, 80);
  assert.equal(inicio.mais, true);
  const meio = await pagina(inicial,carga,inicio.itens.at(-1));
  assert.equal(meio.itens[0].id, id(81));
  await leitor.query("DELETE FROM public.public_questions WHERE id=$1", [id(2)]);
  assert.deepEqual(await versao(), carga);
  await escritor.query("BEGIN");
  await escritor.query("UPDATE public.public_questions SET images=ARRAY['exemplo'] WHERE id=$1", [id(1)]);
  const concorrente = db.query("UPDATE public.public_questions SET explanation='texto' WHERE id=$1", [id(2)]);
  await new Promise(ok => setTimeout(ok, 40));
  assert.deepEqual(await versao(), carga);
  await escritor.query("COMMIT");
  await concorrente;
  const depois = await versao();
  assert.equal(depois.revisao,"3");
  assert.equal((await pagina(inicial,carga,inicio.itens.at(-1))).estado,"mudou");
  assert.deepEqual((await pagina(carga,depois)).itens.map(i => i.revisao),["2","3"]);
  await db.query("BEGIN; DELETE FROM public.public_questions; ROLLBACK");
  assert.deepEqual(await versao(), depois);
  await db.query("DELETE FROM public.public_questions WHERE id=$1",[id(1)]);
  await db.query("UPDATE public.public_questions SET id=$1 WHERE id=$2",[id(20000),id(2)]);
  const final = await versao();
  const alteradas = await pagina(carga,final);
  assert.deepEqual(alteradas.itens.map(i => [i.id,i.excluir]),[[id(1),true],[id(2),true],[id(20000),false]]);
  assert.equal(alteradas.mais,false);
  await db.query("ANALYZE catalog_sync.changes");
  const plano = await db.query(`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
    SELECT revision,question_id,removed FROM catalog_sync.changes
    WHERE revision > 1 AND revision <= 5 AND (revision,question_id) > (1,$1::uuid)
    ORDER BY revision,question_id LIMIT 81`, [id(0)]);
  const resultado = plano.rows[0]["QUERY PLAN"][0].Plan;
  assert.match(JSON.stringify(resultado), /changes_cursor/);
  console.log(JSON.stringify({ consulta: resultado.Plans[0]["Node Type"], linhas: resultado["Actual Rows"],
    blocos: resultado["Shared Hit Blocks"], milissegundos: resultado["Actual Total Time"] }));
  await db.query("UPDATE public.public_catalog_revision SET revision=10006; SELECT catalog_sync.prune()");
  assert.equal((await pagina(carga,await versao())).estado,"expirado");
  await testarPrivado(db, leitor, sql);
  await db.query("TRUNCATE public.public_questions, public.question_notebook_items");
  const nova = await versao();
  assert.notEqual(nova.geracao, final.geracao);
  await db.query(reverter);
  const antiga = await versao();
  assert.equal(antiga.delta, undefined);
  await db.query("TRUNCATE public.public_questions, public.question_notebook_items");
  const legado = await versao();
  assert.equal(legado.revisao,"1");
  await db.query(migracao);
  assert.deepEqual(await versao(), { ...legado, delta: 1 });
  assert.equal((await pagina(antiga,legado)).estado,"expirado");
  console.log("OK · concorrência, RLS, cursor, retenção, reversão e atualização");
} finally {
  await Promise.allSettled(clientes.map(c => c.end()));
  await servidor.stop().catch(() => {});
}
