// @vitest-environment node
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, afterAll, expect, test } from "vitest";
const db=new PGlite();
const sql=readFileSync(new URL("../../drizzle/migrations/0085_public_catalog_mobile_page.sql",import.meta.url),"utf8");
const g="00000000-0000-0000-0000-000000000001";
const uuid=(i:number)=>i.toString(16).padStart(8,"0")+"-0000-0000-0000-000000000000";
beforeAll(async()=>{
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE SCHEMA auth;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT CASE WHEN current_setting('request.uid',true)='yes' THEN '10000000-0000-0000-0000-000000000000'::uuid ELSE NULL END $$;
    GRANT USAGE ON SCHEMA auth TO authenticated,anon,service_role;
    CREATE TABLE public.public_questions (
      id uuid PRIMARY KEY, area text, subject text, tags text[], banca text, ano integer,
      statement text, options jsonb, answer text, instituicao text, tipo text, modalidade text,
      especialidade_prova text, subtipo_prova text, images text[], explanation text, hidden bool
    );
    CREATE TABLE public.public_catalog_revision(singleton bool,generation uuid,revision bigint); INSERT INTO public.public_catalog_revision VALUES(true,'${g}',12);
    CREATE FUNCTION public.public_catalog_version() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
      SELECT jsonb_build_object('geracao',generation::text,'revisao',revision::text,'taxonomia',1) FROM public.public_catalog_revision WHERE singleton
    $$;
    REVOKE ALL ON FUNCTION public.public_catalog_version() FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION public.public_catalog_version() TO authenticated;
    ALTER TABLE public.public_questions ENABLE ROW LEVEL SECURITY;
    GRANT SELECT ON public.public_questions TO authenticated;
    CREATE POLICY visible ON public.public_questions FOR SELECT TO authenticated USING (NOT hidden);
    INSERT INTO public.public_questions
    SELECT (lpad(to_hex(i),8,'0')||'-0000-0000-0000-000000000000')::uuid,
      'Area','Tema',ARRAY['tag'],'Banca',2025,'Pergunta '||i,'[{"letter":"A","text":"a"},{"letter":"B","text":"b"}]'::jsonb,
      'A','Instituicao',CASE WHEN i%5=0 THEN 'discursiva' WHEN i%7=0 THEN 'outro' ELSE 'fechada' END,
      'acesso_direto',NULL,NULL,CASE WHEN i%3=0 THEN ARRAY['imagebase64'] ELSE ARRAY[]::text[] END,
      'Modelo ou comentario',i=13
    FROM generate_series(0,5000) i;
    `);
  await db.exec(sql);
},30000);
afterAll(async()=>db.close());
type Row={id:string;versao:string;tipo:string;tem_imagem:boolean;explanation?:string;images?:unknown};
type Page={estado:string;geracao?:string;revisao?:string;count:number|null;linhas:Row[]};
async function page(depois:string|null=null,ate:string|null=null,limite=2000,revisao=12) {
  return (await db.query<{v:Page}>("SELECT public.public_catalog_mobile_page($1,$2,$3,$4,$5) v",[g,revisao,depois,ate,limite])).rows[0]!.v;
}
test("pagina RPC autenticada, RLS, keyset sem perdas, modelos e flags sem imagens",async()=>{
 await db.exec("SET ROLE authenticated; SET request.uid='yes'");
 const version=(await db.query<{v:Record<string,unknown>}>("SELECT public.public_catalog_version() v")).rows[0]!.v;
 expect(version).toMatchObject({geracao:g,revisao:"12",delta:1,taxonomia:1,pagina_rapida:1});
 const p1=await page();
 const p2=await page(p1.linhas.at(-1)!.id);
 const p3=await page(p2.linhas.at(-1)!.id);
 const juntas=[...p1.linhas,...p2.linhas,...p3.linhas];
 const baseline=(await db.query<{id:string;versao:string}>("SELECT id,xmin::text AS versao FROM public.public_questions WHERE tipo IN ('fechada','discursiva') ORDER BY id")).rows;
 expect(juntas.map(q=>({id:q.id,versao:q.versao}))).toEqual(baseline);
 expect(p1.count).toBe(baseline.length); expect(p2.count).toBeNull(); expect(p3.count).toBeNull();
 expect(p1.linhas).toHaveLength(2000); expect(juntas[0]!.id).toBe(uuid(0));
 expect(juntas.some(q=>q.id===uuid(13))).toBe(false);
 for (const q of juntas) {
  expect(q).not.toHaveProperty("images");
  if(q.tipo==="discursiva")expect(q.explanation).toBe("Modelo ou comentario");
  else expect(q).not.toHaveProperty("explanation");
 }
 expect(juntas[0]!.tem_imagem).toBe(true);
 const faixa=await page(uuid(200),uuid(400));
 expect(faixa.linhas.map(q=>q.id)).toEqual(baseline.filter(q=>q.id>uuid(200)&&q.id<=uuid(400)).map(q=>q.id));
 expect((await page(null,null,2000,11)).estado).toBe("mudou");
 await expect(page(null,null,2001)).rejects.toThrow();
 await db.exec("RESET ROLE;");
});
test("RPC nao concede acesso anonimo, service_role ou usuario sem uid",async()=>{
 for(const role of ["anon","service_role","authenticated"]){
  await db.exec("SET ROLE "+role+"; SET request.uid='no'");
  await expect(page()).rejects.toThrow();
  await db.exec("RESET ROLE;");
 }
});
