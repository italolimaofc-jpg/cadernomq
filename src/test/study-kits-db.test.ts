// @vitest-environment node
import assert from "node:assert/strict";
import { setupSecurityDb, migrateSecurity } from "./security-db";
import { PGlite } from "@electric-sql/pglite";
import { it } from "vitest";
import type { StudyKit, SharedKit } from "../lib/study-kits";

it("passa pelo ciclo privado, publicação, importação atômica e revogação sem copiar progresso", async () => {
  const db = new PGlite();
  const id = (n: number) => `abc00000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const A = id(1),
    B = id(2),
    C = id(3),
    K = id(4),
    S = id(5),
    D = id(6),
    Q = id(7);
  const R1 = id(8),
    R2 = id(9),
    R3 = id(10),
    IMG = id(11),
    SECRET = id(12);
  const j = JSON.stringify;
  const read = async <T = unknown>(q: string, p: unknown[] = []): Promise<T> =>
    Object.values((await db.query(q, p)).rows[0] ?? {})[0] as T;
  const as = async (who: string | null) => {
    await db.exec("reset role");
    await db.query("select set_config('test.uid',$1,false)", [who ?? ""]);
    await db.exec(`set role ${who ? "authenticated" : "anon"}`);
  };
  await setupSecurityDb(db);
  await migrateSecurity(db);
  await db.query(
    "insert into auth.users(id,email) values ($1,'Autora de teste@example.invalid'),($2,'b@example.invalid'),($3,'c@example.invalid')",
    [A, B, C],
  );
  await db.query(
    "insert into summaries(id,user_id,title,area,subject,content,is_public) values ($1,$2,$3,$4,$5,$6,false),($7,$8,$9,$4,$5,$10,false)",
    [
      S,
      A,
      "Asma",
      "Pediatria",
      "Asma",
      '<p>Conteúdo antes da publicação</p><img src="https://imagens.example.org/figura.png">',
      SECRET,
      C,
      "Segredo",
      "Nota de outra conta",
    ],
  );
  await db.query(
    "insert into flashcard_decks(id,user_id,name,description,area,subject,is_public,image_source) values ($1,$2,$3,$4,$5,$6,false,null)",
    [D, A, "Revisão RN", "Descrição", "Neonatologia", "Icterícia"],
  );
  await db.query("insert into flashcard_deck_images values ($1,$2,1,$3)", [
    IMG,
    D,
    "data:image/png;base64,AA==",
  ]);
  await db.query(
    `insert into flashcards(deck_id,user_id,front,back,area,subject,image_annotation,image_position,image_id,reps,next_due)
 values($1,$2,'pergunta','resposta','Neonatologia','Icterícia','{"tip":{"x":0.5,"y":0.5},"label":{"x":0.3,"y":0.3},"mask":{"x":0,"y":0,"width":0.2,"height":0.2}}',1,$3,8,now())`,
    [D, A, IMG],
  );
  await db.exec("reset role");
  await db.query(
    "insert into public_questions(id,area,subject,statement,answer,created_by) values($1,$2,$3,$4,'A',$9),($5,$6,$7,$8,'A',$9)",
    [
      Q,
      "Pediatria",
      "Asma",
      "Caso clínico de asma",
      id(13),
      "Neonatologia",
      "Icterícia",
      "Caso de icterícia",
      A,
    ],
  );
  await db.query(
    "insert into public_questions(id,area,subject,statement,answer,created_by) values($1,$2,$3,$4,'A',$5)",
    [id(16), "Pediatria", "Asma", "Outra questão no mesmo assunto", A],
  );
  const refs = [
    { kind: "summary", id: S },
    { kind: "deck", id: D },
    { kind: "question", id: Q },
  ];
  const links = {
    ["summary:" + S]: { area: "Pediatria", subject: "Asma" },
    ["deck:" + D]: { area: "Neonatologia", subject: "Icterícia" },
  };
  await as(A);
  assert.equal(
    await read("select study_kit_save($1,$2,$3,$4::jsonb)", [
      K,
      "Kit sintético",
      "Revisão",
      j(refs),
    ]),
    K,
  );
  await assert.rejects(
    read("select study_kit_save($1,$2,$3,$4::jsonb)", [
      id(14),
      "Acesso indevido",
      "",
      j([{ kind: "summary", id: SECRET }]),
    ]),
    /não pertence/,
  );
  assert.equal((await read<StudyKit[]>("select study_kits_list()"))[0]!.items.length, 3);
  const unlisted = await read("select study_kit_share($1,'link')", [K]);
  await as(null);
  await assert.rejects(read("select study_kit_preview($1)", [unlisted]), /permission denied/);
  await as(B);
  assert.equal((await read<SharedKit[]>("select study_kit_discover()")).length, 0);
  assert.equal(
    (await read<SharedKit>("select study_kit_preview($1)", [unlisted])).author,
    "Autora de teste",
  );
  await assert.rejects(read("select snapshot from study_kit_editions"), /permission denied/);
  await assert.rejects(read("select study_kit_withdraw($1,true)", [K]), /indisponível/);
  assert.equal((await read<StudyKit[]>("select study_kits_list()")).length, 0);
  await db.exec("reset role");
  await db.query("update summaries set content=$1 where id=$2", [
    "<p>Edição depois da publicação</p>",
    S,
  ]);
  await as(B);
  await assert.rejects(
    read("select study_kit_import($1,$2,$3::jsonb)", [
      unlisted,
      R1,
      j({ ...links, ["deck:" + D]: { area: "Inexistente", subject: "Inexistente" } }),
    ]),
    /destino não existe/,
  );
  assert.equal((await read<StudyKit[]>("select study_kits_list()")).length, 0);
  const imported = await read("select study_kit_import($1,$2,$3::jsonb)", [unlisted, R1, j(links)]);
  assert.deepEqual(
    imported,
    await read("select study_kit_import($1,$2,$3::jsonb)", [unlisted, R1, j({})]),
  );
  assert.deepEqual(
    imported,
    await read("select study_kit_import($1,$2,$3::jsonb)", [unlisted, R2, j({})]),
  );
  const myKit = (await read<StudyKit[]>("select study_kits_list()"))[0]!;
  assert.equal(myKit.imported, true);
  assert.deepEqual(
    myKit.items.map((x) => [x.kind, x.area, x.subject]),
    [
      ["summary", "Pediatria", "Asma"],
      ["deck", "Neonatologia", "Icterícia"],
      ["question", "Pediatria", "Asma"],
    ],
  );
  await db.exec("reset role");
  assert.equal(await read("select count(*)::int from summaries where user_id=$1", [B]), 1);
  assert.equal(
    await read("select content from summaries where user_id=$1", [B]),
    '<p>Conteúdo antes da publicação</p><img src="https://imagens.example.org/figura.png">',
  );
  assert.equal(
    await read(
      "select count(*)::int from flashcards where user_id=$1 and reps=0 and next_due is null and image_id is not null and image_annotation is not null",
      [B],
    ),
    1,
  );
  await as(A);
  const published = await read("select study_kit_share($1,'community')", [K]);
  await as(B);
  assert.equal(await read("select study_kit_preview($1)", [unlisted]), null);
  assert.equal(
    (await read<SharedKit[]>("select study_kit_discover($1,$2,$3)", ["pediatria", "", 0])).length,
    1,
  );
  await db.exec("reset role");
  await db.query("delete from public_questions where id=$1", [Q]);
  await as(C);
  const third = await read<{ skipped: number }>("select study_kit_import($1,$2,$3::jsonb)", [
    published,
    R3,
    j(links),
  ]);
  assert.equal(third.skipped, 1);
  await as(A);
  await read("select study_kit_withdraw($1,true)", [K]);
  await as(B);
  assert.equal(await read("select study_kit_preview($1)", [published]), null);
  assert.equal((await read<StudyKit[]>("select study_kits_list()")).length, 1);
  const unsafe = id(15);
  await db.exec("reset role");
  await db.query("update summaries set content=$1 where id=$2", [
    '<img src="https://private.test/storage/v1/object/sign/pasta/figura.png?token=nao-compartilhar">',
    S,
  ]);
  await as(A);
  await read("select study_kit_save($1,$2,$3,$4::jsonb)", [
    unsafe,
    "Mídia",
    "",
    j([{ kind: "summary", id: S }]),
  ]);
  await assert.rejects(read("select study_kit_share($1,'community')", [unsafe]), /mídia protegida/);

  // A raster copy makes an expired storage URL portable without sharing credentials.
  const path = A + "/figura.png";
  const foreignPath = C + "/figura.png";
  const privateImage =
    "https://media.lovable.cloud/storage/v1/object/sign/question-images/" +
    path +
    "?token=expirado";
  const html =
    '<figure data-summary-image="true"><img src="' +
    privateImage +
    '"><figcaption>Legenda</figcaption></figure>';
  const encoded = "data:image/webp;base64,UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA";
  await db.exec("reset role");
  await db.query(
    "insert into storage.objects values ('question-images',$1),('question-images',$2)",
    [path, foreignPath],
  );
  await db.query("update summaries set content=$1 where id=$2", [html, S]);
  await as(A);
  await assert.rejects(
    read("select study_kit_share_with_images($1,'community',$2::jsonb)", [unsafe, j({})]),
    /preparar a imagem/,
  );
  const withImages = await read<string>(
    "select study_kit_share_with_images($1,'community',$2::jsonb)",
    [unsafe, j({ [path]: encoded })],
  );
  await as(B);
  assert.ok(await read("select study_kit_preview($1)", [withImages]));
  await assert.rejects(
    read("select study_kit_share_with_images($1,'community',$2::jsonb)", [
      unsafe,
      j({ [path]: encoded }),
    ]),
    /indisponível/,
  );
  const shareCopy = await read<{ id: string }>(
    "select study_kit_import($1,$2,$3::jsonb,true,true)",
    [withImages, id(26), j(links)],
  );
  assert.ok(shareCopy.id);
  await db.exec("reset role");
  assert.equal(await read("select content from summaries where id=$1", [S]), html);
  const snapshot = await read<Array<{ content: string }>>(
    "select snapshot from study_kit_editions where id=$1",
    [withImages],
  );
  assert.ok(snapshot[0]!.content.includes(encoded));
  assert.ok(snapshot[0]!.content.includes("Legenda"));
  assert.ok(!snapshot[0]!.content.includes("token="));
  assert.ok(!snapshot[0]!.content.includes(path));
  await db.query("update summaries set content=replace(content,$1,$2) where id=$3", [
    path,
    foreignPath,
    S,
  ]);
  await as(A);
  await assert.rejects(
    read("select study_kit_share_with_images($1,'community',$2::jsonb)", [
      unsafe,
      j({ [foreignPath]: encoded }),
    ]),
    /não está no seu acervo/,
  );
  assert.ok(await read("select study_kit_preview($1)", [withImages]));

  await db.close();
}, 30000);
