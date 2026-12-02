// @vitest-environment node
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { beforeAll, afterAll, describe, expect, it } from 'vitest';
const db = new PGlite();
const owner = '00000000-0000-0000-0000-000000000001';
const other = '00000000-0000-0000-0000-000000000002';
beforeAll(async () => {
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create schema auth; grant usage on schema auth to authenticated;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.user', true),'')::uuid $$;
    create table public.public_questions(id uuid primary key default gen_random_uuid(),created_by uuid default auth.uid(),area text not null,subject text not null,statement text not null,options jsonb default '[]',answer text default 'A',explanation text,banca text,ano int,images text[] default '{}',created_at timestamptz default now(),instituicao text,tipo text default 'fechada');
    grant select,insert,update,delete on public.public_questions to authenticated;
    alter table public.public_questions enable row level security;
    create policy read_questions on public.public_questions for select to authenticated using(true);
    create table public.user_answers(id uuid primary key default gen_random_uuid(),user_id uuid,question_id uuid,bank text,selected text,correct boolean,answered_at timestamptz default now(),response text,result text,detail jsonb);
    grant select on public.user_answers to authenticated;
    alter table public.user_answers enable row level security;
    create policy own_answers on public.user_answers for select to authenticated using(user_id=(select auth.uid()));`);
  let sql = await readFile(new URL('../../drizzle/migrations/0012_question_bank_scale.sql', import.meta.url), 'utf8');
  // PGlite has no pg_trgm extension; exercise the PostgreSQL functions and access rules unchanged.
  sql = sql.replace(/create extension[^;]+;/g, '').replace(/create index[^;]+using gin[^;]+;/g, '');
  await db.exec(sql);
  await db.exec(await readFile(new URL('../../drizzle/migrations/0013_public_bank_aggregated_stats.sql', import.meta.url), 'utf8'));
  await db.exec(`insert into public.public_questions(area,subject,statement,ano) select case when i<=30 then 'Medicina' else 'Direito' end, 'Assunto '||(i%3), 'Questão exemplo '||i,2026 from generate_series(1,60) i;`);
},30000);
afterAll(async () => { await db.close(); });
async function page(filters: object = {}, offset = 0, limit = 25) {
  const r = await db.query<{ result: { total: number; rows: { id: string; area: string; saved_attempt: unknown }[] } }>('select public.public_questions_page($1,$2,$3) result', [JSON.stringify(filters), offset, limit]);
  const result = r.rows[0]?.result;
  if (!result) throw new Error('Missing result');
  return result;
}
async function asUser(id: string) { await db.query('select set_config($1,$2,false)', ['test.user',id]); }
describe('Banco Público em escala', () => {
  it('retorna no máximo 25 questões mesmo se o cliente pedir 1000', async () => {
    await asUser(owner); const r = await page({},0,1000); expect(r.rows).toHaveLength(25); expect(r.total).toBe(60);
  });
  it('filtra por área antes de paginar e preserva total fora do fim', async () => {
    await asUser(owner); const r = await page({ area:['Medicina'] }); expect(r.total).toBe(30); expect(r.rows.every(q => q.area==='Medicina')).toBe(true);
    const end = await page({ area:['Medicina'] },10000); expect(end.rows).toEqual([]); expect(end.total).toBe(30);
  });
  it('a semente mantém ordem estável e páginas sem repetição', async () => {
    const first = await page({ sort:'random',seed:'A' }); const again = await page({ sort:'random',seed:'A' }); const next = await page({ sort:'random',seed:'A' },25); const changed = await page({ sort:'random',seed:'B' });
    expect(first.rows.map(q=>q.id)).toEqual(again.rows.map(q=>q.id)); expect(new Set([...first.rows,...next.rows].map(q=>q.id)).size).toBe(50); expect(changed.rows.map(q=>q.id)).not.toEqual(first.rows.map(q=>q.id));
  });
  it('sorteia até 200 IDs sem duplicação', async () => {
    await db.exec(`insert into public.public_questions(area,subject,statement) select 'Extra','Extra','Item '||i from generate_series(1,200) i;`);
    const r = await db.query<{ ids: string[] }>('select public.simulado_pick_ids($1,1000,false) ids',['{}']); expect(r.rows[0]?.ids).toHaveLength(200); expect(new Set(r.rows[0]?.ids).size).toBe(200);
  });
  it('não mistura os erros de contas diferentes nem de bancos diferentes', async () => {
    const first = await page(); const id = first.rows[0]?.id; if (!id) throw new Error('Missing question');
    await db.query(`insert into public.user_answers(user_id,question_id,bank,selected,correct,detail) values ($1,$3,'public','B',false,'{"streak":0}'),($2,$3,'public','A',true,null),($2,$3,'private','B',false,null)`,[owner,other,id]);
    await asUser(owner); await db.exec('set role authenticated');
    try { expect((await page({ status:'Erradas' })).total).toBe(1); } finally { await db.exec('reset role'); }
    await asUser(other); await db.exec('set role authenticated');
    try { expect((await page({ status:'Erradas' })).total).toBe(0); const stats=await db.query<{ s: { done:number;right:number } }>('select public.public_bank_stats() s'); expect(stats.rows[0]?.s.done).toBe(1); expect(stats.rows[0]?.s.right).toBe(1); } finally { await db.exec('reset role'); }
  });
  it('mantém a revisão até atingir a meta de acertos consecutivos', async () => {
    await asUser(owner); await db.query(`update public.user_answers set correct=true,detail='{"streak":2}' where user_id=$1 and bank='public'`,[owner]); expect((await page({status:'review',goal:3})).total).toBe(1); expect((await page({status:'review',goal:2})).total).toBe(0);
  });
  it('atualiza metadados após criação, edição e exclusão', async () => {
    const r=await db.query<{id:string}>(`insert into public.public_questions(area,subject,statement) values ('Teste','Tema','Texto') returning id`); const id=r.rows[0]?.id; if(!id) throw new Error('Missing id');
    const count=async(area:string)=> (await db.query<{n:number}>('select n::int n from public.question_filter_meta where kind=$1 and value=$2',['area',area])).rows[0]?.n;
    expect(await count('Teste')).toBe(1); await db.query('update public.public_questions set area=$1 where id=$2',['Novo',id]); expect(await count('Teste')).toBe(0); expect(await count('Novo')).toBe(1); await db.query('delete from public.public_questions where id=$1',[id]); expect(await count('Novo')).toBe(0);
  });
  it('nega chamadas anônimas',async()=>{await db.exec('set role anon'); try {await expect(page()).rejects.toThrow('permission denied');} finally {await db.exec('reset role');}});
});
