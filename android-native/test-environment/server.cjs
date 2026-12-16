const { createServer } = require("node:http");
const { createHmac, randomBytes } = require("node:crypto");
const { readFile } = require("node:fs/promises");
const { resolve } = require("node:path");
const { createRequire } = require("node:module");

const repository = resolve(process.argv[2] || resolve(__dirname, "../.."));
const dependencyRoot = resolve(process.env.CADERNO_TEST_DEPS || repository);
const dependencies = createRequire(resolve(dependencyRoot, "package.json"));
const { PGlite } = dependencies("@electric-sql/pglite");
const { pg_trgm } = dependencies("@electric-sql/pglite/contrib/pg_trgm");
const db = new PGlite({ extensions: { pg_trgm } });
const port = Number(process.env.CADERNO_TEST_API_PORT || 4382);
const sitePort = Number(process.env.CADERNO_TEST_SITE_PORT || 4383);
const siteOrigin = `http://127.0.0.1:${sitePort}`;
const endpoint = `http://127.0.0.1:${port}`;
const publishable = "caderno-isolado-public";
const password = process.env.CADERNO_TEST_PASSWORD || "caderno-teste-06";
const signingKey = randomBytes(32);
const credentials = [
  { id: "10000000-0000-4000-8000-000000000001", email: "autora@teste.local", name: "Autora de teste" },
  { id: "10000000-0000-4000-8000-000000000002", email: "leitora@teste.local", name: "Leitora de teste" },
];
const accessTokens = new Map(), refreshTokens = new Map();
const failFirst = new Set(["private", "public", "review"]);
const readableTables = new Set([
  "questions", "public_questions", "user_answers", "profiles", "user_roles", "question_filter_meta",
  "flashcards", "flashcard_decks", "flashcard_deck_images", "flashcard_reviews",
  "summaries", "question_notebooks", "question_notebook_items", "question_notebook_covers", "beta_question_receipts",
]);
const writableTables = new Set(["questions", "user_answers", "flashcards", "flashcard_decks", "summaries", "question_notebooks", "question_notebook_items"]);
const rpc = new Map(Object.entries({
  record_beta_question_attempt: ["p_event", "p_bank", "p_question", "p_selected", "p_response", "p_gap_hours"],
  sync_offline_flashcard_review: ["p_event_id", "p_card_id", "p_rating", "p_reviewed_at"],
  public_questions_page: ["p_filters", "p_offset", "p_limit"],
  public_bank_stats: [],
  get_public_filter_meta: [],
  search_public_tags: ["p_search", "p_limit"],
  notebook_list: ["p_user_id"],
  notebook_gallery: ["p_user_id"],
  append_flashcard_deck_image: ["p_deck_id", "p_source", "p_cards", "p_image_id"],
  community_authors: ["p_ids"],
}));

async function setup() {
  // The previous flashcard validation used the same engine, auth.uid binding, users and migration files.
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; create schema storage; create schema extensions;
    grant usage on schema auth, extensions to authenticated;
    create table auth.users(id uuid primary key, email text, raw_user_meta_data jsonb);
    create function auth.uid() returns uuid stable language sql as
      $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create table storage.objects(bucket_id text, name text);
    create function storage.foldername(text) returns text[] immutable language sql as
      $$ select string_to_array($1, '/') $$;
  `);
  const migrations = [
    "0000_profiles_and_questions", "0001_add_area", "0002_question_images", "0003_question_images_select",
    "0004_difficulty_highlights", "0005_public_bank_roles_answers", "0006_public_instituicao_tipo",
    "0007_detailed_answers_vf", "0008_create_flashcards_module", "0010_flashcard_image_side",
    "0012_question_bank_scale", "0013_public_bank_aggregated_stats", "0014_indexed_bank_filter_path",
    "0015_summaries", "0016_community_decks_duplicates", "0018_public_question_tags",
    "0020_public_question_image_presentation", "0021_question_notebooks", "0022_notebook_gallery",
    "0024_image_flashcard_decks", "0025_multiple_flashcard_deck_images", "0026_offline_flashcard_reviews",
  ];
  for (const migration of migrations) {
    try {
      await db.exec(await readFile(resolve(repository, "drizzle/migrations", migration + ".sql"), "utf8"));
    } catch (error) {
      throw new Error(migration + ": " + error.message);
    }
  }
  await db.exec(await readFile(resolve(__dirname, "question-submission.sql"), "utf8"));
  for (const user of credentials) {
    await db.query("insert into auth.users values ($1, $2, $3)", [user.id, user.email, { display_name: user.name }]);
  }
  const options = JSON.stringify([{ letter: "A", text: "Opção alfa" }, { letter: "B", text: "Opção beta" }]);
  for (const [index, name] of [[1, "Privada A"], [2, "Privada B"]]) {
    await db.query(`insert into public.questions
      (id,user_id,source,area,subject,statement,options,answer,explanation,tags)
      values ($1,$2,'Homologação','Clínica médica','Cardiologia',$3,$4,'A','Comentário da questão de teste.',array['Teste'])`,
      [`21000000-0000-4000-8000-00000000000${index}`, credentials[index - 1].id, `Questão ${name} da homologação`, options]);
  }
  await db.query(`insert into public.public_questions
    (id,created_by,area,subject,statement,options,answer,explanation,instituicao,ano,tags)
    values ('22000000-0000-4000-8000-000000000001',$1,'Clínica médica','Cardiologia',
      'Questão pública da homologação',$2,'A','Comentário público da questão de teste.','ENARE',2025,array['Teste'])`,
    [credentials[0].id, options]);
  await db.query(`insert into public.questions
    (id,user_id,source,area,subject,statement,options,answer,explanation,tags)
    values ('21000000-0000-4000-8000-000000000003',$1,'Homologação','Clínica médica','Cardiologia',
      'Segunda questão privada da homologação',$2,'A','Comentário da segunda questão.',array['Teste'])`,
    [credentials[0].id, options]);
  await db.query(`insert into public.public_questions
    (id,created_by,area,subject,statement,options,answer,explanation,instituicao,ano,tags,created_at)
    values ('22000000-0000-4000-8000-000000000002',$1,'Clínica médica','Cardiologia',
      'Segunda questão pública da homologação',$2,'A','Comentário da segunda questão.','ENARE',2025,array['Teste'],now() - interval '1 day')`,
    [credentials[0].id, options]);
  const bulkRows = Math.max(0, Math.min(Number(process.env.CADERNO_TEST_BANK_ROWS || 0), 10000));
  if (bulkRows) {
    await db.query(`insert into public.public_questions
      (created_by,area,subject,statement,options,answer,explanation,instituicao,ano,tags,created_at)
      select $1, 'Cardiologia', 'Tema ' || (n % 1000), 'Questão sintética ' || n, $2, 'A',
        repeat('Comentário sintético com ×, ≥, e 50%. ', 24), 'Instituição ' || (n % 40),
        2000 + (n % 26), array['Categoria ' || (n % 300)], now() - interval '2 days'
      from generate_series(1, $3::integer) n`, [credentials[0].id, options, bulkRows]);
  }
  await db.query(`update public.public_questions
    set explanation = $1 where id = '22000000-0000-4000-8000-000000000001'`,
    ["**Resumo do conteúdo:** A proporção pode ser ≥ 50%.\n\n**Resolução:** **A)** Correta. **B)** Incorreta.\n\n**Atenção:** <u>Mantenha o símbolo ×</u>.\n\n**Fontes consultadas:** [Caderno de teste](https://example.test/caderno)"]);
  await db.query(`insert into public.flashcard_decks(id,user_id,name) values
    ('20000000-0000-4000-8000-000000000001',$1,'Texto e imagens'),
    ('20000000-0000-4000-8000-000000000003',$2,'Baralho da leitora')`, credentials.map(user => user.id));
  const picture = "data:image/png;base64," + (await readFile(resolve(repository, "native-shell/icon.png"))).toString("base64");
  await db.query(`insert into public.flashcards(id,deck_id,user_id,front,back,origin,image,image_side) values
    ('40000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001',$1,
      'Texto front','Resposta front','manual',$3,'front'),
    ('40000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000001',$1,
      'Texto back','Resposta back','manual',$3,'back'),
    ('40000000-0000-4000-8000-000000000003','20000000-0000-4000-8000-000000000003',$2,
      'Leitura','Resposta','manual',null,'back')`, [...credentials.map(user => user.id), picture]);
}

function issue(user) {
  const now = Math.floor(Date.now() / 1000), exp = now + 3600;
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const claims = Buffer.from(JSON.stringify({ sub: user.id, aud: "authenticated", exp, iat: now, jti: randomBytes(16).toString("hex") })).toString("base64url");
  const input = header + "." + claims;
  const token = input + "." + createHmac("sha256", signingKey).update(input).digest("base64url");
  const refresh = randomBytes(32).toString("hex");
  accessTokens.set(token, { user, exp, refresh });
  refreshTokens.set(refresh, user);
  return {
    access_token: token, refresh_token: refresh, expires_at: exp, expires_in: 3600, token_type: "bearer",
    user: publicUser(user),
  };
}

function publicUser(user) {
  return {
    id: user.id, email: user.email, role: "authenticated", aud: "authenticated",
    created_at: "2026-01-01T00:00:00Z", user_metadata: { display_name: user.name }, app_metadata: { provider: "email" },
  };
}

const field = (name) => {
  if (!/^[a-z_][a-z0-9_]*$/i.test(name)) throw new Error("Campo desconhecido");
  return '"' + name + '"';
};

function projection(value) {
  if (!value || value === "*") return "*";
  return value.split(",").map(term => {
    if (term === "*") return term;
    const [alias, target] = term.includes(":") ? term.split(":") : [null, term];
    const [column, key] = target.split("->");
    if (key && !/^[a-z_][a-z0-9_]*$/i.test(key)) throw new Error("Chave desconhecida");
    return field(column) + (key ? "->'" + key + "'" : "") + (alias ? " as " + field(alias) : "");
  }).join(",");
}

function filterQuery(params, args) {
  const conditions = [];
  for (const [key, operand] of params) {
    if (["select", "limit", "offset", "order", "on_conflict"].includes(key)) continue;
    const [operator, ...parts] = operand.split(".");
    const value = parts.join(".");
    if (operator === "in") {
      const values = value.slice(1, -1).split(",").map(item => item.replace(/^"|"$/g, ""));
      if (value === "()") conditions.push("false");
      else conditions.push(field(key) + " in (" + values.map(item => "$" + args.push(item)).join(",") + ")");
    } else if (operator === "is" && value === "null") {
      conditions.push(field(key) + " is null");
    } else {
      const sql = { eq: "=", gt: ">", gte: ">=", lt: "<", lte: "<=", ilike: "ilike", cs: "@>" }[operator];
      if (!sql) throw new Error("Filtro indisponível na homologação");
      conditions.push(field(key) + " " + sql + " $" + args.push(value));
    }
  }
  return conditions.length ? " where " + conditions.join(" and ") : "";
}

async function readRows(tx, table, params, headers) {
  const args = [], where = filterQuery(params, args);
  const exact = (headers.prefer || "").includes("count=exact");
  const total = exact ? Number((await tx.query("select count(*) as n from " + table + where, args)).rows[0].n) : "*";
  const range = /^(\d+)-(\d+)$/.exec(headers.range || "");
  const start = Number(params.get("offset") ?? range?.[1] ?? 0);
  const limit = Number(params.get("limit") ?? (range ? Number(range[2]) - start + 1 : 1000));
  const order = (params.get("order") || "").split(",").filter(Boolean).map(part => {
    const [column, direction, nulls] = part.split(".");
    return field(column) + (direction === "desc" ? " desc" : " asc") + (nulls === "nullsfirst" ? " nulls first" : " nulls last");
  }).join(",");
  const rows = (await tx.query("select " + projection(params.get("select")) + " from " + table + where +
    (order ? " order by " + order : "") + " limit $" + args.push(Math.min(1000, limit)) + " offset $" + args.push(start), args)).rows;
  return { rows, range: rows.length ? `${start}-${start + rows.length - 1}/${total}` : `*/${total}` };
}

async function writeRows(tx, table, method, params, body, prefer = "") {
  if (Array.isArray(body)) {
    const rows = [];
    for (const item of body) rows.push(...await writeRows(tx, table, method, params, item, prefer));
    return rows;
  }
  const args = [], columns = Object.keys(body || {});
  const selected = projection(params.get("select"));
  if (method === "PATCH") {
    const set = columns.map(key => field(key) + " = $" + args.push(body[key])).join(",");
    const where = filterQuery(params, args);
    if (!where) throw new Error("Atualização exige filtro");
    return (await tx.query(`update ${table} set ${set}${where} returning ${selected}`, args)).rows;
  }
  if (method !== "POST" || !columns.length) throw new Error("Método de homologação não disponível");
  const values = columns.map(key => "$" + args.push(key === "options" ? JSON.stringify(body[key]) : body[key])).join(",");
  const conflict = params.get("on_conflict");
  const update = conflict ? " on conflict (" + conflict.split(",").map(field).join(",") + ")" +
    (prefer.includes("resolution=ignore-duplicates") ? " do nothing" : " do update set " +
      columns.filter(c => !conflict.split(",").includes(c)).map(c => field(c) + "=excluded." + field(c)).join(",")) : "";
  return (await tx.query(`insert into ${table} (${columns.map(field).join(",")}) values (${values})${update} returning ${selected}`, args)).rows;
}

function authContext(user, action) {
  return db.transaction(async tx => {
    await tx.query("select set_config('test.uid', $1, true)", [user.id]);
    await tx.exec("set local role authenticated");
    return action(tx);
  });
}

function reply(response, status, data) {
  response.writeHead(status).end(data == null ? "" : JSON.stringify(data));
}

async function dispatch(request, response) {
  response.setHeader("Content-Type", "application/json");
  response.setHeader("Access-Control-Allow-Origin", siteOrigin);
  response.setHeader("Access-Control-Allow-Headers", "*");
  response.setHeader("Access-Control-Allow-Methods", "GET,POST,PATCH,DELETE,OPTIONS");
  response.setHeader("Access-Control-Expose-Headers", "Content-Range");
  if (request.method === "OPTIONS") return reply(response, 204);
  const url = new URL(request.url, endpoint);
  if (url.pathname === "/health") return reply(response, 200, { environment: "caderno-isolado" });
  if (request.headers.apikey !== publishable) return reply(response, 401, { message: "Chave de teste exigida" });
  const chunks = [];
  let length = 0;
  for await (const chunk of request) {
    length += chunk.length;
    if (length > 1048576) return reply(response, 413, { message: "Operação muito grande" });
    chunks.push(chunk);
  }
  const body = length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {};
  if (url.pathname === "/auth/v1/token" && request.method === "POST") {
    const grant = url.searchParams.get("grant_type");
    let user;
    if (grant === "password" && body.password === password) {
      user = credentials.find(item => item.email === body.email);
    } else if (grant === "refresh_token") {
      user = refreshTokens.get(body.refresh_token);
      refreshTokens.delete(body.refresh_token);
    }
    return user ? reply(response, 200, issue(user)) : reply(response, 400, { message: "Login de teste inválido" });
  }
  const token = (request.headers.authorization || "").replace(/^Bearer /, "");
  const session = accessTokens.get(token);
  if (!session || session.exp <= Math.floor(Date.now() / 1000)) return reply(response, 401, { message: "Sessão de teste exigida" });
  if (url.pathname === "/auth/v1/user") return reply(response, 200, publicUser(session.user));
  if (url.pathname === "/auth/v1/logout") {
    refreshTokens.delete(session.refresh);
    accessTokens.delete(token);
    return reply(response, 204);
  }
  if (!url.pathname.startsWith("/rest/v1/")) return reply(response, 404, { message: "Rota indisponível" });
  const target = url.pathname.slice("/rest/v1/".length);
  if (target.startsWith("rpc/")) {
    const name = target.slice(4), keys = rpc.get(name);
    if (!keys || request.method !== "POST") return reply(response, 404, { message: "RPC indisponível" });
    const args = keys.filter(key => key in body);
    const placeholders = args.map((key, index) => field(key) + " => $" + (index + 1)).join(",");
    const result = await authContext(session.user, async tx =>
      (await tx.query(`select public.${field(name)}(${placeholders}) as value`, args.map(key => body[key]))).rows[0].value);
    if (name === "record_beta_question_attempt" && result === "applied" && failFirst.delete(body.p_bank)) {
      return reply(response, 503, { message: "Confirmação descartada pelo teste após a gravação" });
    }
    if (name === "sync_offline_flashcard_review" && result === "applied" && failFirst.delete("review")) {
      return reply(response, 503, { message: "Confirmação descartada pelo teste após a revisão" });
    }
    return reply(response, 200, result);
  }
  if (!readableTables.has(target)) return reply(response, 404, { message: "Tabela indisponível" });
  const table = "public." + field(target), object = (request.headers.accept || "").includes("vnd.pgrst.object");
  if (request.method === "DELETE") {
    const params = url.searchParams;
    if (target !== "user_answers" || params.get("bank") !== "eq.public" || !params.has("question_id")) {
      return reply(response, 405, { message: "Refazer exige uma questão do Banco Público" });
    }
    const args = [];
    const where = filterQuery(params, args);
    await authContext(session.user, tx => tx.query("delete from public.user_answers" + where, args));
    return reply(response, 204);
  }
  const result = await authContext(session.user, async tx => {
    if (request.method === "GET") return readRows(tx, table, url.searchParams, request.headers);
    if (!writableTables.has(target)) throw new Error("Use a API autorizada para este recurso");
    return { rows: await writeRows(tx, table, request.method, url.searchParams, body, request.headers.prefer) };
  });
  if (result.range) response.setHeader("Content-Range", result.range);
  if (object && result.rows.length !== 1) return reply(response, 406, { code: "PGRST116", message: "Resultado individual indisponível" });
  if (request.method !== "GET" && !(request.headers.prefer || "").includes("return=representation")) return reply(response, 204);
  return reply(response, 200, object ? result.rows[0] : result.rows);
}

setup().then(() => {
  createServer((request, response) => dispatch(request, response).catch(error => {
    console.error(request.method, new URL(request.url, endpoint).pathname, error.code || "request", error.message);
    if (!response.headersSent) reply(response, 400, { code: error.code || "test_error", message: error.message });
    else response.end();
  })).listen(port, "127.0.0.1", () => console.log("Caderno isolado em " + endpoint));
}).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
