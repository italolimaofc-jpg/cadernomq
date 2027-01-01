// @vitest-environment node
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const db = new PGlite();
beforeAll(async () => {
  await db.exec([
    "create role anon; create role authenticated; create role service_role;",
    "create schema auth; create schema incidence_internal;",
    "grant usage on schema auth to authenticated;",
    "create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.user',true),'')::uuid $$;",
    "create function public.public_tag_key(label text) returns text language sql immutable strict as $$ select lower(regexp_replace(normalize(btrim(label),NFD),U&'[\\0300-\\036f]','','g') collate \"C\") $$;",
    "create table incidence_internal.general_tag_counts(area text not null, subject text not null, mode text not null, specialty text not null, key text not null, label text collate \"C\" not null, n bigint not null, primary key(area,subject,mode,specialty,key,label));",
    "revoke all on incidence_internal.general_tag_counts from public,anon,authenticated,service_role;",
    "create function public.search_public_tags(p_search text default '',p_limit integer default 12) returns table(label text,key text) language sql stable as $$ select null::text,null::text where false $$;",
    "insert into incidence_internal.general_tag_counts values",
    "('Cardiologia','Hipertensão','acesso_direto','','hipertensao','Hipertensão',8),",
    "('Cardiologia','Hipertensão','acesso_direto','','hipertensao arterial','Hipertensão arterial',5),",
    "('Cardiologia','Insuficiência','acesso_direto','','hipertensao arterial','hipertensão arterial',2),",
    "('Cardiologia','Hipertensão','r_mais','Cardiologia','hipertensao','Hipertensão',1),",
    "('Pediatria','Nefrologia','acesso_direto','','hipertensao pediatrica','Hipertensão pediátrica',3),",
    "('Cardiologia','Hipertensão','acesso_direto','','tratamento hipertensao','Tratamento hipertensão',2),",
    "('Cardiologia','Hipertensão','acesso_direto','','hipertensao removida','Hipertensão removida',0),",
    "('Cardiologia','Hipertensão','acesso_direto','','50% de risco','50% de risco',1);",
  ].join("\n"));
  await db.exec(await readFile(new URL("../../drizzle/migrations/0091_public_tag_search_fast.sql", import.meta.url), "utf8"));
});
afterAll(async () => db.close());
async function query(sql: string) {
  await db.exec("reset role; set role authenticated; select set_config('test.user','00000000-0000-0000-0000-000000000001',false);");
  return (await db.query(sql)).rows;
}
describe("Busca de tags projetada", () => {
  it("mantém rótulos únicos, prefixo antes de substring e compatibilidade global", async () => {
    const rows=await query("select * from public.search_public_tags('HIPERTENSÃO',12)");
    expect(rows).toEqual([
      {label:"Hipertensão",key:"hipertensao"},
      {label:"Hipertensão arterial",key:"hipertensao arterial"},
      {label:"Hipertensão pediátrica",key:"hipertensao pediatrica"},
      {label:"Tratamento hipertensão",key:"tratamento hipertensao"},
    ]);
  });
  it("limita escopo e exclui tags já selecionadas antes do limite", async () => {
    expect(await query("select * from public.search_public_tags_scoped('hipertensao',2,array['Cardiologia'],array['Hipertensão'],array['hipertensao'])")).toEqual([
      {label:"Hipertensão arterial",key:"hipertensao arterial"},
      {label:"Tratamento hipertensão",key:"tratamento hipertensao"},
    ]);
    expect(await query("select * from public.search_public_tags_scoped('',12,array['Pediatria'],array['Hipertensão'])")).toEqual([]);
  });
  it("aceita filtros vazios, termos literais e zero como teste de capacidade", async () => {
    expect(await query("select * from public.search_public_tags_scoped('%',12)")).toEqual([{key:"50% de risco",label:"50% de risco"}]);
    expect(await query("select * from public.search_public_tags('',0)")).toEqual([]);
    expect(await query("select * from public.search_public_tags_scoped('',1)")).toEqual([{key:"50% de risco",label:"50% de risco"}]);
  });
  it("não expõe tabela interna nem retorna dados sem identidade", async () => {
    await query("select * from public.search_public_tags('',1)");
    await expect(db.query("select * from incidence_internal.general_tag_counts")).rejects.toThrow();
    await db.exec("select set_config('test.user','',false)");
    expect((await db.query("select * from public.search_public_tags_scoped('',12)")).rows).toEqual([]);
    await db.exec("reset role; set role anon");
    await expect(db.query("select * from public.search_public_tags_scoped('',12)")).rejects.toThrow();
    await db.exec("reset role");
  });
});
