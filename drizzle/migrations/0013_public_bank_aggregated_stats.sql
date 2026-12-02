create function public.public_bank_stats() returns jsonb language sql stable security invoker set search_path=public as $$
 with answered as (select q.area,q.subject,a.correct,a.answered_at,coalesce((a.detail->>'ms')::bigint,0) ms from public.user_answers a join public.public_questions q on q.id=a.question_id where a.user_id=(select auth.uid()) and a.bank='public'),
 topics as (select area,subject,count(*) total,count(*) filter(where correct) as right,count(*) filter(where not correct) as wrong,sum(ms) ms from answered group by area,subject),
 areas as (select area name,count(*) total,count(*) filter(where correct) as right,count(*) filter(where not correct) as wrong,sum(ms) ms from answered group by area),
 days as (select answered_at::date as date,count(*) total,count(*) filter(where correct) as right from answered group by answered_at::date)
 select jsonb_build_object('total',(select coalesce(sum(n),0) from public.question_filter_meta where kind='area' and n>0),'done',(select count(*) from answered),'right',(select count(*) from answered where correct),'topics',coalesce((select jsonb_agg(t) from topics t),'[]'::jsonb),'areas',coalesce((select jsonb_agg(a) from areas a),'[]'::jsonb),'days',coalesce((select jsonb_agg(d order by date) from days d),'[]'::jsonb))
$$;
revoke execute on function public.public_bank_stats() from public,anon;
grant execute on function public.public_bank_stats() to authenticated,service_role;