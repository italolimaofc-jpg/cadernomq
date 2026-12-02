alter table public.public_questions add column institution_filter text generated always as (coalesce(instituicao,banca)) stored;
create index pq_institution_filter_idx on public.public_questions(institution_filter,created_at desc,id);
create function public.get_public_filter_meta() returns jsonb language sql stable security invoker set search_path=public as $$ select coalesce(jsonb_agg(m order by kind,value),'[]'::jsonb) from public.question_filter_meta m where n>0 $$;
revoke execute on function public.get_public_filter_meta() from public,anon;
grant execute on function public.get_public_filter_meta() to authenticated,service_role;