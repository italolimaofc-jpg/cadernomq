// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { it, expect } from "vitest";

it("isola membros, convites, chat e materiais sem publicar edições na Comunidade", async () => {
  const db = new PGlite();
  const id = (n: number) =>
    "abc00000-0000-4000-8000-" + String(n).padStart(12, "0");
  const [A, B, C, Q, S, D, K] = [1, 2, 3, 4, 5, 6, 7].map(id) as [
    string,
    string,
    string,
    string,
    string,
    string,
    string,
  ];
  const read = async <T>(query: string, args: unknown[] = []): Promise<T> =>
    Object.values((await db.query(query, args)).rows[0] ?? {})[0] as T;
  const as = async (u: string | null) => {
    await db.exec("reset role");
    await db.query("select set_config('test.uid',$1,false)", [u ?? ""]);
    await db.exec("set role " + (u ? "authenticated" : "anon"));
  };
  try {
    await db.exec(`
 create role anon; create role authenticated; create role service_role;
 create schema auth; create table auth.users(id uuid primary key); grant usage on schema auth to anon,authenticated;
 create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid',true),'')::uuid $$;
 create schema storage; create table storage.objects(bucket_id text,name text);
 create table public.profiles(id uuid primary key,display_name text);
 create table public.public_questions(id uuid primary key,area text,subject text,statement text,options jsonb,answer text,explanation text,images text[],tipo text);
 create table public.questions(id uuid primary key default gen_random_uuid(),user_id uuid,area text,subject text,statement text,options jsonb,answer text,explanation text,images text[],source text);
 `);
    for (const tag of [
      "0008_create_flashcards_module",
      "0010_flashcard_image_side",
      "0015_summaries",
      "0016_community_decks_duplicates",
      "0024_image_flashcard_decks",
      "0025_multiple_flashcard_deck_images",
      "0029_study_kits",
      "0034_study_kit_shared_images",
      "0036_private_study_groups",
      "0037_study_group_join_modes",
    ])
      await db.exec(
        await readFile(
          new URL("../../drizzle/migrations/" + tag + ".sql", import.meta.url),
          "utf8",
        ),
      );
    await db.query("insert into auth.users select unnest($1::uuid[])", [
      [A, B, C],
    ]);
    await db.query(
      "insert into profiles values($1,'Ana'),($2,'Beto'),($3,'Caio')",
      [A, B, C],
    );
    await db.query(
      "insert into public_questions values($1,'Pediatria','Asma','Questão de teste','[]','A','Explicação','{}','multipla_escolha')",
      [Q],
    );
    await db.query(
      "insert into summaries(id,user_id,title,area,subject,content,is_public) values($1,$2,'Resumo privado','Pediatria','Asma','<p>Texto</p>',false)",
      [S, A],
    );
    await db.query(
      "insert into flashcard_decks(id,user_id,name,area,subject,is_public) values($1,$2,'Baralho privado','Pediatria','Asma',false)",
      [D, A],
    );
    await as(A);
    const g = await read<string>(
      "select study_group_create('Turma privada','')",
    );
    await read("select study_kit_save($1,'Kit privado','',$2::jsonb)", [
      K,
      JSON.stringify([
        { kind: "summary", id: S },
        { kind: "deck", id: D },
        { kind: "question", id: Q },
      ]),
    ]);
    const token = await read<string>("select study_group_invite($1)", [g]);
    const seq = await read<number>(
      "select study_group_send($1,$2,'Olá',null)",
      [g, id(8)],
    );
    expect(
      await read("select study_group_send($1,$2,'Olá',null)", [g, id(8)]),
    ).toBe(seq);
    await as(B);
    expect(await read("select study_group_join($1)", [token])).toMatch(
      /Aguardando/,
    );
    expect(await read("select count(*)::int from study_group_messages")).toBe(
      0,
    );
    await expect(
      read("select study_group_messages_list($1)", [g]),
    ).rejects.toThrow("Grupo indisponível");
    await as(A);
    await read("select study_group_manage($1,'approve',$2)", [g, B]);
    await read(
      "select study_group_share($1,$2,'kit',$3,'Bons estudos',true,'{}')",
      [g, id(9), K],
    );
    await read(
      "select study_group_share($1,$2,'question',$3,'Minha dúvida',false,'{}')",
      [g, id(10), Q],
    );
    await as(B);
    expect(await read("select count(*)::int from study_group_messages")).toBe(
      3,
    );
    const listing = await read<Array<{ id: string; kind: string }>>(
      "select study_group_materials_list($1)",
      [g],
    );
    const kit = listing.find((r) => r.kind === "kit")!,
      question = listing.find((r) => r.kind === "question")!;
    const copy = await read<{ id: string; kind: string }>(
      "select study_group_import($1,$2)",
      [g, kit.id],
    );
    expect(copy.kind).toBe("kit");
    expect(await read("select study_group_import($1,$2)", [g, kit.id])).toEqual(
      copy,
    );
    await expect(
      read("select study_group_import($1,$2)", [g, question.id]),
    ).rejects.toThrow("autor não permitiu");
    await as(C);
    await expect(
      read("select study_group_material_read($1,$2)", [g, kit.id]),
    ).rejects.toThrow("Grupo indisponível");
    await expect(
      read("select study_group_send($1,$2,'Intruso',null)", [g, id(11)]),
    ).rejects.toThrow("Grupo indisponível");
    expect(await read("select study_group_list()")).toEqual([]);
    await as(A);
    await read("select study_group_manage($1,'remove',$2)", [g, B]);
    await as(B);
    expect(await read("select count(*)::int from study_group_messages")).toBe(
      0,
    );
    await expect(
      read("select study_group_material_read($1,$2)", [g, kit.id]),
    ).rejects.toThrow("Grupo indisponível");
    await as(A);
    const direct = await read<string>(
      "select study_group_create_with_mode('Direto','','direct')",
    );
    const directToken = await read<string>("select study_group_invite($1)", [
      direct,
    ]);
    await as(C);
    expect(await read("select study_group_join($1)", [directToken])).toMatch(
      /entrou/,
    );
    await expect(
      read("select study_group_set_join_mode($1,'approval')", [direct]),
    ).rejects.toThrow("Apenas o dono");
    await as(A);
    await read("select study_group_manage($1,'remove',$2)", [direct, C]);
    await as(C);
    await expect(
      read("select study_group_join($1)", [directToken]),
    ).rejects.toThrow("Convite inválido");
    await as(A);
    const fresh = await read<string>("select study_group_invite($1)", [direct]);
    await read("select study_group_set_join_mode($1,'approval')", [direct]);
    await as(C);
    await expect(read("select study_group_join($1)", [fresh])).rejects.toThrow(
      "Convite inválido",
    );
    await as(A);
    const approval = await read<string>("select study_group_invite($1)", [
      direct,
    ]);
    await as(C);
    expect(await read("select study_group_join($1)", [approval])).toMatch(
      /Aguardando/,
    );
    await db.exec("reset role");
    expect(
      await read("select count(*)::int from public.study_kit_editions"),
    ).toBe(0);
    expect(
      await read(
        "select count(*)::int from public.summaries where user_id=$1",
        [B],
      ),
    ).toBe(1);
    expect(
      await read(
        "select count(*)::int from public.flashcard_decks where user_id=$1",
        [B],
      ),
    ).toBe(1);
  } finally {
    await db.close();
  }
}, 30000);
