// @vitest-environment node
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";

type FileItem = {
  id: string;
  source_id: string;
  title: string;
  path: string;
  size_bytes: number;
  uploaded: boolean;
};
type Bundle = { bundle_id: string; files: FileItem[] };
type SharedFile = { id: string; title: string; path: string; size_bytes: number };
type Imported = { id: string; skipped: number };

it("compartilha só snapshots selecionados, preserva a privacidade e revoga acesso inclusive após importar", async () => {
  const db = new PGlite();
  const id = (n: number) => "abc00000-0000-4000-8000-" + String(n).padStart(12, "0");
  const [
    alice,
    bob,
    carla,
    kit,
    pdf,
    omitido,
    privado,
    pendente,
    externo,
    req,
    reqB,
    reqC,
    importReq,
    novo,
    qa,
    legado,
    misto,
  ] = Array.from({ length: 17 }, (_, i) => id(i + 1)) as [
    string,
    string,
    string,
    string,
    string,
    string,
    string,
    string,
    string,
    string,
    string,
    string,
    string,
    string,
    string,
    string,
    string,
  ];
  const bucket = "caderno-shared-kit-pdfs";
  const original = "caderno-study-pdfs";
  const migration = async (tag: string) =>
    db.exec(
      await readFile(new URL("../../drizzle/migrations/" + tag + ".sql", import.meta.url), "utf8"),
    );
  const read = async <T>(sql: string, p: unknown[] = []) =>
    Object.values((await db.query(sql, p)).rows[0] ?? {})[0] as T;
  const role = async (who: string | null, op = "") => {
    await db.exec("reset role");
    await db.query(
      "select set_config('request.jwt.claim.sub',$1,false),set_config('test.storage.operation',$2,false)",
      [who ?? "", op],
    );
    await db.exec("set role " + (who ? "authenticated" : "anon"));
  };
  const prepare = (target: string, pdfs: string[], request = req) =>
    read<Bundle>("select public.prepare_study_kit_pdfs($1,$2::uuid[],$3)", [target, pdfs, request]);
  const share = (bundle: Bundle, visibility = "link", target = kit) =>
    read<string>("select public.share_study_kit_with_pdfs($1,$2,$3)", [
      target,
      visibility,
      bundle.bundle_id,
    ]);
  const upload = (path: string, owner: string, size = 50, mimetype = "application/pdf") =>
    db.query(
      "insert into storage.objects(bucket_id,name,owner_id,metadata) values($1,$2,$3,jsonb_build_object('size',$4::int,'mimetype',$5::text))",
      [bucket, path, owner, size, mimetype],
    );
  const listed = async (bucketId = bucket) =>
    (
      await db.query("select name from storage.objects where bucket_id=$1 order by name", [
        bucketId,
      ])
    ).rows;
  const preview = (edition: string) =>
    read<SharedFile[]>("select public.list_shared_kit_pdfs($1)", [edition]);
  const importedFiles = (target: string) =>
    read<SharedFile[]>("select public.list_imported_kit_pdfs($1)", [target]);

  try {
    // Postgres/RLS reais; somente a identificação da operação HTTP de Storage é simulada aqui.
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema auth; create schema storage;
      grant usage on schema auth,storage to authenticated,anon;
      create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      create function storage.allow_only_operation(name text) returns boolean language sql stable as $$
        select coalesce(current_setting('test.storage.operation',true)=name,false) $$;
      create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
      create table storage.objects(bucket_id text references storage.buckets(id),name text,owner_id text,metadata jsonb,primary key(bucket_id,name));
      alter table storage.objects enable row level security;
      alter table storage.buckets enable row level security;
      grant all on storage.objects,storage.buckets to authenticated,anon;
      create policy old_permissive on storage.objects for all to public using(true) with check(true);
      create policy old_buckets_permissive on storage.buckets for all to public using(true) with check(true);
      insert into storage.buckets(id) values ('unrelated');
      create table public.profiles(id uuid primary key,display_name text);
      create table public.public_questions(id uuid primary key,area text,subject text,statement text);
      create table public.questions(id uuid primary key,user_id uuid,area text,subject text,statement text);
    `);
    for (const tag of [
      "0008_create_flashcards_module",
      "0010_flashcard_image_side",
      "0015_summaries",
      "0016_community_decks_duplicates",
      "0024_image_flashcard_decks",
      "0025_multiple_flashcard_deck_images",
      "0029_study_kits",
      "0031_study_pdfs",
      "0032_study_kit_pdfs",
      "0033_study_kit_pdf_sharing",
    ])
      await migration(tag);
    expect(await read("select public from storage.buckets where id=$1", [bucket])).toBe(false);

    await db.query("insert into auth.users(id) select unnest($1::uuid[])", [[alice, bob, carla]]);
    await db.query("insert into profiles values ($1,'Autora')", [alice]);
    await db.query(
      "insert into public_questions values($1,'Pediatria','Asma','Questão de teste')",
      [qa],
    );
    await db.query(
      "insert into study_kits(id,owner_id,title) values($1,$2,'Só PDFs'),($3,$2,'Outra seleção')",
      [kit, alice, novo],
    );
    await db.query(
      "insert into study_kits(id,owner_id,title,items) values($1,$3,'Legado',$4),($2,$3,'Misto',$4)",
      [legado, misto, alice, JSON.stringify([{ kind: "question", id: qa }])],
    );
    const source = async (doc: string, owner: string, ready = true) => {
      await db.query(
        "insert into study_pdfs(id,user_id,title,area,subject,size_bytes,ready) values($1,$2,$3,'Pediatria','Asma',50,$4)",
        [doc, owner, "PDF " + doc.slice(-2), ready],
      );
      if (ready)
        await db.query(
          'insert into storage.objects values($1,$2,$3,\'{"size":50,"mimetype":"application/pdf"}\')',
          [original, owner + "/" + doc + ".pdf", owner],
        );
    };
    await source(pdf, alice);
    await source(omitido, alice);
    await source(privado, alice);
    await source(pendente, alice, false);
    await source(externo, bob);
    await db.query(
      "insert into study_kit_pdfs(kit_id,pdf_id,owner_id) values($1,$2,$3),($1,$4,$3),($1,$5,$3),($6,$2,$3)",
      [kit, pdf, alice, omitido, pendente, misto],
    );

    await role(null, "storage.object.get_authenticated");
    await expect(prepare(kit, [pdf])).rejects.toThrow(/permission denied/i);
    await expect(preview(id(100))).rejects.toThrow(/permission denied/i);
    await expect(upload("arbitrario.pdf", alice)).rejects.toThrow(/row-level security/i);
    await role(bob, "storage.object.upload");
    await expect(prepare(kit, [pdf])).rejects.toThrow(/Kit indisponível/);
    await expect(upload("arbitrario.pdf", bob)).rejects.toThrow(/row-level security/i);

    await role(alice, "storage.object.upload");
    for (const invalida of [[], [pdf, pdf], Array(6).fill(pdf)])
      await expect(prepare(kit, invalida)).rejects.toThrow(/distintos/);
    for (const outro of [privado, pendente, externo])
      await expect(prepare(kit, [outro])).rejects.toThrow(/não está disponível/);
    const staged = await prepare(kit, [pdf]);
    const file = staged.files[0]!;
    expect(file.source_id).toBe(pdf);
    expect(file.uploaded).toBe(false);
    expect(file.path).not.toContain(pdf);
    expect(file.path).not.toContain(alice);
    expect(await prepare(kit, [pdf])).toEqual(staged);
    await expect(prepare(novo, [pdf])).rejects.toThrow(/outra seleção/);
    await expect(prepare(kit, [omitido])).rejects.toThrow(/outra seleção/);
    await expect(share(staged)).rejects.toThrow(/terminarem/);
    await expect(upload("nome-forjado.pdf", alice)).rejects.toThrow(/row-level security/i);
    await expect(upload(file.path, bob)).rejects.toThrow(/row-level security/i);
    await role(alice, "storage.object.sign_upload_url");
    await expect(upload(file.path, alice)).rejects.toThrow(/row-level security/i);
    await role(alice, "storage.object.copy");
    await expect(upload(file.path, alice)).rejects.toThrow(/row-level security/i);
    await role(bob, "storage.object.upload");
    await expect(upload(file.path, bob)).rejects.toThrow(/row-level security/i);
    await expect(share(staged)).rejects.toThrow();
    await role(alice, "storage.object.upload");
    await upload(file.path, alice);
    expect((await prepare(kit, [pdf])).files[0]?.uploaded).toBe(true);

    for (const who of [alice, bob]) {
      await role(who, "storage.object.get_authenticated");
      expect(await listed()).toEqual([]);
    }
    await role(alice);
    const edition = await share(staged);
    expect(await share(staged)).toBe(edition);
    await expect(share(staged, "community")).rejects.toThrow(/nova edição/);

    await role(null, "storage.object.get_authenticated");
    expect(await listed()).toEqual([]);
    await role(bob, "storage.object.list");
    expect(await listed()).toEqual([]);
    expect(await read<unknown[]>("select study_kit_discover()")).toEqual([]);
    for (const op of [
      "",
      "storage.object.sign",
      "storage.object.sign_many",
      "storage.object.copy",
      "storage.object.get_authenticated_info",
    ]) {
      await role(bob, op);
      expect(await listed()).toEqual([]);
    }
    await role(bob, "storage.object.get_authenticated");
    expect(await listed()).toEqual([{ name: file.path }]);
    expect(await listed(original)).toEqual([{ name: bob + "/" + externo + ".pdf" }]);
    expect(await preview(id(101))).toEqual([]);
    expect(await preview(edition)).toEqual([
      {
        id: file.id,
        title: file.title,
        area: "Pediatria",
        subject: "Asma",
        path: file.path,
        size_bytes: 50,
      },
    ]);
    await expect(db.query("select path from public.study_kit_pdf_snapshots")).rejects.toThrow(
      /permission denied/i,
    );
    const imported = await read<Imported>("select public.study_kit_import($1,$2,'{}')", [
      edition,
      importReq,
    ]);
    expect(imported.skipped).toBe(0);
    expect(await importedFiles(imported.id)).toEqual(await preview(edition));
    await role(carla);
    expect(await importedFiles(imported.id)).toEqual([]);
    expect(await importedFiles(kit)).toEqual([]);

    await role(alice, "storage.object.get_authenticated");
    expect(
      (
        await db.query("update storage.objects set metadata='{}' where name=$1 returning name", [
          file.path,
        ])
      ).rows,
    ).toEqual([]);
    expect(
      (await db.query("delete from storage.objects where name=$1 returning name", [file.path]))
        .rows,
    ).toEqual([]);
    expect(
      (await db.query("update storage.buckets set public=true where id=$1 returning id", [bucket]))
        .rows,
    ).toEqual([]);
    await role(alice, "storage.object.upload");
    await expect(upload(file.path, alice)).rejects.toThrow(/row-level security/i);
    const bad = await prepare(kit, [pdf], reqB);
    await upload(bad.files[0]!.path, alice, 51);
    await expect(share(bad)).rejects.toThrow(/terminarem/);
    expect(await preview(edition)).toHaveLength(1);
    const second = await prepare(kit, [omitido], reqC);
    await upload(second.files[0]!.path, alice);
    const publicEdition = await share(second, "community");
    await role(bob, "storage.object.get_authenticated");
    expect(await preview(edition)).toEqual([]);
    expect(await listed()).toEqual([{ name: second.files[0]!.path }]);
    expect(await importedFiles(imported.id)).toEqual([]);
    expect(await preview(publicEdition)).toHaveLength(1);
    await role(alice);
    await expect(share(staged)).rejects.toThrow(/nova edição/);
    await db.query("select public.study_kit_withdraw($1,false)", [kit]);
    expect(await preview(publicEdition)).toEqual([]);
    await role(alice, "storage.object.upload");
    const compat = await prepare(misto, [pdf], id(102));
    await upload(compat.files[0]!.path, alice);
    const m = await share(compat, "community", misto);
    const classic = await read<string>("select public.study_kit_share($1,'community')", [legado]);
    await role(bob, "storage.object.get_authenticated");
    expect(await preview(classic)).toEqual([]);
    const normalPreview = await read<{ items: unknown[] }>("select public.study_kit_preview($1)", [
      m,
    ]);
    expect(normalPreview.items).toHaveLength(1);
    expect(await listed()).toEqual([{ name: compat.files[0]!.path }]);
    await db.query(
      "insert into storage.objects(bucket_id,name) values('unrelated','cadastro-legado')",
    );
    expect(await listed("unrelated")).toEqual([{ name: "cadastro-legado" }]);
  } finally {
    await db.close();
  }
}, 25000);
