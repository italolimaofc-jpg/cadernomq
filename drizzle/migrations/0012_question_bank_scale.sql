create extension if not exists pg_trgm with schema extensions;
create index if not exists pq_area_subject_idx on public.public_questions(area,subject,created_at desc,id);
create index if not exists pq_subject_idx on public.public_questions(subject,created_at desc,id);
create index if not exists pq_banca_ano_idx on public.public_questions(banca,ano,created_at desc,id);
create index if not exists pq_institution_idx on public.public_questions((coalesce(instituicao,banca)),created_at desc,id);
create index if not exists pq_ano_idx on public.public_questions(ano,created_at desc,id);
create index if not exists pq_tipo_idx on public.public_questions(tipo,created_at desc,id);
create index if not exists pq_created_idx on public.public_questions(created_at desc,id);
create index if not exists pq_statement_trgm_idx on public.public_questions using gin(statement extensions.gin_trgm_ops);
create index if not exists ua_user_bank_time_idx on public.user_answers(user_id,bank,answered_at desc,question_id);
create index if not exists ua_user_bank_correct_idx on public.user_answers(user_id,bank,correct,question_id);
create table public.question_filter_meta(kind text not null,value text not null,parent text not null default '',n bigint not null default 0,primary key(kind,value,parent));
grant select on public.question_filter_meta to authenticated;
grant all on public.question_filter_meta to service_role;
alter table public.question_filter_meta enable row level security;
create policy "Connected users read filter labels" on public.question_filter_meta for select to authenticated using ((select auth.uid()) is not null);
insert into public.question_filter_meta(kind,value,parent,n)
select 'area',area,'',count(*) from public.public_questions group by area
union all select 'subject',subject,area,count(*) from public.public_questions group by subject,area
union all select 'institution',coalesce(instituicao,banca),'',count(*) from public.public_questions where coalesce(instituicao,banca) is not null group by coalesce(instituicao,banca)
union all select 'banca',banca,'',count(*) from public.public_questions where banca is not null group by banca
union all select 'ano',ano::text,'',count(*) from public.public_questions where ano is not null group by ano
union all select 'tipo',tipo,'',count(*) from public.public_questions group by tipo;
create function public.sync_question_filter_meta() returns trigger language plpgsql security definer set search_path=public as $$
declare r public.public_questions; delta integer; k text; v text; p text;
begin
 for delta in select d from unnest(case when tg_op='INSERT' then array[1] when tg_op='DELETE' then array[-1] else array[-1,1] end) d loop
  if delta=-1 then r:=old; else r:=new; end if;
  for k,v,p in select * from (values ('area',r.area,''),('subject',r.subject,r.area),('institution',coalesce(r.instituicao,r.banca),''),('banca',r.banca,''),('ano',r.ano::text,''),('tipo',r.tipo,'')) x(kind,value,parent) loop
   if v is not null then
    insert into public.question_filter_meta(kind,value,parent,n) values(k,v,p,delta) on conflict(kind,value,parent) do update set n=question_filter_meta.n+excluded.n;
   end if;
  end loop;
 end loop;
 return null;
end $$;
revoke execute on function public.sync_question_filter_meta() from public,anon,authenticated;
create trigger public_question_taxonomy after insert or update or delete on public.public_questions for each row execute function public.sync_question_filter_meta();
create function public.scale_question_matches(q public.public_questions,f jsonb) returns boolean language sql immutable as $$
 select
 (coalesce(jsonb_array_length(f->'area'),0)=0 or q.area in(select jsonb_array_elements_text(f->'area')))
 and (coalesce(jsonb_array_length(f->'subject'),0)=0 or q.subject in(select jsonb_array_elements_text(f->'subject')))
 and (coalesce(jsonb_array_length(f->'banca'),0)=0 or coalesce(q.instituicao,q.banca) in(select jsonb_array_elements_text(f->'banca')))
 and (coalesce(jsonb_array_length(f->'ano'),0)=0 or q.ano::text in(select jsonb_array_elements_text(f->'ano')))
 and (coalesce(jsonb_array_length(f->'tipo'),0)=0 or q.tipo in(select jsonb_array_elements_text(f->'tipo')))
 and (coalesce(f->>'q','')='' or q.id::text=f->>'q')
 and (length(trim(regexp_replace(coalesce(f->>'search',''),'[%_]',' ','g')))<3 or q.statement ilike '%'||trim(regexp_replace(f->>'search','[%_]',' ','g'))||'%')
$$;
revoke execute on function public.scale_question_matches(public.public_questions,jsonb) from public,anon;
grant execute on function public.scale_question_matches(public.public_questions,jsonb) to authenticated,service_role;
create function public.public_questions_page(p_filters jsonb default '{}',p_offset integer default 0,p_limit integer default 25) returns jsonb language plpgsql stable security invoker set search_path=public as $$
declare uid uuid:=(select auth.uid()); status text:=coalesce(p_filters->>'status','Todas'); sort text:=coalesce(p_filters->>'sort','padrao'); total bigint; rows jsonb;
begin
 if uid is null then raise exception 'AUTH_REQUIRED'; end if;
 select count(*) into total from public.public_questions q left join public.user_answers a on a.question_id=q.id and a.user_id=uid and a.bank='public'
 where public.scale_question_matches(q,p_filters) and (status='Todas' or status='Respondidas' and a.id is not null or status='Não respondidas' and a.id is null or status='Acertadas' and a.correct or status='Erradas' and a.correct=false or status='review' and a.id is not null and (case when a.detail ? 'streak' then (a.detail->>'streak')::int<greatest(1,least(5,coalesce((p_filters->>'goal')::int,1))) else not a.correct end));
 select coalesce(jsonb_agg(to_jsonb(s) order by s.rn),'[]') into rows from (
 select limited.*,row_number() over () rn from (
 select q.*,to_jsonb(a) as saved_attempt from public.public_questions q left join public.user_answers a on a.question_id=q.id and a.user_id=uid and a.bank='public'
 where public.scale_question_matches(q,p_filters) and (status='Todas' or status='Respondidas' and a.id is not null or status='Não respondidas' and a.id is null or status='Acertadas' and a.correct or status='Erradas' and a.correct=false or status='review' and a.id is not null and (case when a.detail ? 'streak' then (a.detail->>'streak')::int<greatest(1,least(5,coalesce((p_filters->>'goal')::int,1))) else not a.correct end))
 order by case when sort='random' then md5(q.id::text||coalesce(p_filters->>'seed','')) end,
 case when sort='ano-desc' then q.ano end desc nulls last,case when sort='ano-asc' then q.ano end asc nulls last,
 case when sort='resp' then (a.id is not null)::int end,
 case when sort='instituicao' then coalesce(q.instituicao,q.banca) when sort='area' then q.area when sort='assunto' then q.subject end asc nulls last,
 q.created_at desc,q.id
 limit least(25,greatest(1,p_limit)) offset greatest(0,p_offset)) limited) s;
 return jsonb_build_object('total',total,'rows',rows);
end $$;
revoke execute on function public.public_questions_page(jsonb,integer,integer) from public,anon;
grant execute on function public.public_questions_page(jsonb,integer,integer) to authenticated,service_role;
create function public.simulado_pick_ids(p_filters jsonb default '{}',p_n integer default 30,p_unanswered boolean default false) returns uuid[] language sql volatile security invoker set search_path=public as $$
 select coalesce(array_agg(s.id),'{}'::uuid[]) from (select q.id from public.public_questions q where (select auth.uid()) is not null and public.scale_question_matches(q,p_filters) and (not p_unanswered or not exists(select 1 from public.user_answers a where a.user_id=(select auth.uid()) and a.bank='public' and a.question_id=q.id)) order by random() limit least(200,greatest(1,p_n))) s
$$;
revoke execute on function public.simulado_pick_ids(jsonb,integer,boolean) from public,anon;
grant execute on function public.simulado_pick_ids(jsonb,integer,boolean) to authenticated,service_role;