-- Caderno (cadernomq). Executar o arquivo inteiro, de uma vez, apenas no banco do site.
-- Alternativa à execução pelo Drizzle. Não marca migrações anteriores como aplicadas.
-- Não executar novamente pelo Drizzle sem antes reconciliar o histórico.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

do $guard$
begin
  if to_regclass('public.question_attempt_receipts') is not null
     or exists (select 1 from pg_proc where pronamespace='public'::regnamespace
                and proname='sync_question_attempt') then
    raise exception '0028 interrompida. Tabela ou função já existente. Confira o estado antes de continuar.';
  end if;
  if to_regclass('public.questions') is null or to_regclass('public.user_answers') is null
     or to_regclass('public.public_questions') is null or to_regprocedure('auth.uid()') is null then
    raise exception '0028 interrompida. Estrutura do banco do Caderno ausente.';
  end if;
end;
$guard$;

create table public.question_attempt_receipts (
  user_id uuid not null references auth.users(id) on delete cascade,
  event_id uuid not null,
  question_id uuid not null,
  bank text not null check (bank in ('private','public')),
  selected text not null,
  answered_at timestamptz not null,
  primary key(user_id,event_id)
);
alter table public.question_attempt_receipts enable row level security;
revoke all on public.question_attempt_receipts from public, anon, authenticated;
grant select,insert on public.question_attempt_receipts to authenticated;
create policy own_receipts on public.question_attempt_receipts to authenticated
  using (user_id=auth.uid()) with check (user_id=auth.uid());

create function public.sync_question_attempt(
  p_user_id uuid, p_event_id uuid, p_question_id uuid, p_bank text,
  p_selected text, p_answered_at timestamptz,
  p_ms integer default null, p_streak_cutoff bigint default null
) returns uuid language plpgsql security invoker set search_path=pg_catalog,pg_temp as $$
declare
  prev jsonb;
  hist jsonb;
  current_attempt jsonb;
  stamp bigint := floor(extract(epoch from p_answered_at)*1000);
  answer_key text;
  choices jsonb;
  ok boolean;
  mirror public.user_answers%rowtype;
begin
  if p_user_id is null or p_user_id is distinct from auth.uid() then
    raise exception 'Conta inválida' using errcode='42501';
  end if;
  if p_ms not between 0 and 900000 or p_answered_at > now()+interval '5 minutes' or length(p_selected)>32 then
    raise exception 'Tentativa inválida';
  end if;
  insert into public.question_attempt_receipts values
    (p_user_id,p_event_id,p_question_id,p_bank,p_selected,p_answered_at)
    on conflict do nothing;
  if not found then
    if not exists (select 1 from public.question_attempt_receipts
      where user_id=p_user_id and event_id=p_event_id and question_id=p_question_id
        and bank=p_bank and selected=p_selected and answered_at=p_answered_at) then
      raise exception 'Evento incompatível';
    end if;
    return p_event_id;
  end if;

  -- Serializa também quando não existe ainda um espelho para bloquear.
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text||p_question_id::text||p_bank,0));
  if p_bank='private' then
    select attempt,answer,options into prev,answer_key,choices from public.questions
      where user_id=p_user_id and id=p_question_id for update;
  else
    select answer,options into answer_key,choices from public.public_questions
      where id=p_question_id and tipo in ('fechada','certo_errado');
    select * into mirror from public.user_answers
      where user_id=p_user_id and question_id=p_question_id and bank=p_bank for update;
    if found then
      prev := coalesce(mirror.detail,'{}') || jsonb_build_object(
        'at',floor(extract(epoch from mirror.answered_at)*1000),'selected',mirror.selected,
        'correct',mirror.correct,'result',mirror.result);
    end if;
  end if;
  if answer_key is null or not exists (
    select 1 from jsonb_array_elements(choices) o where o->>'letter'=p_selected
  ) then raise exception 'Questão ou alternativa indisponível'; end if;
  ok := upper(trim(p_selected))=upper(trim(answer_key));

  -- Mesmo formato de pushHist, incluindo o último resultado legado sem hist.
  hist := coalesce(nullif(prev->'hist','null'::jsonb), case when prev->>'selected' is null then '[]'::jsonb
    else jsonb_build_array(jsonb_build_object('at',prev->'at','c',prev->'correct','s',prev->'selected')) end);
  hist := hist || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
    'at',stamp,'c',ok,'s',p_selected,'ms',p_ms)));
  select jsonb_agg(item order by ms,ord) into hist from (
    select item,ord,(item->>'at')::bigint ms from jsonb_array_elements(hist) with ordinality x(item,ord)
    order by ms desc,ord desc limit 50
  ) recent;

  if (prev->>'at')::bigint > stamp then
    current_attempt := prev;
  else
    current_attempt := jsonb_build_object('at',stamp,'selected',p_selected,'correct',ok,
      'result',case when ok then 'acertou' else 'errou' end);
    if p_bank='public' and p_ms is not null then
      current_attempt := current_attempt || jsonb_build_object('ms',p_ms);
    end if;
    -- A Web calcula o limite local. A preferência nunca é gravada.
    if prev->>'correct'='false' or prev ? 'streak' then
      current_attempt := current_attempt || case
        when not ok then jsonb_build_object('streak',0)
        when (prev->>'streak')::integer > 0 and (prev->>'streakAt')::bigint > coalesce(p_streak_cutoff,stamp)
          then jsonb_build_object('streak',prev->'streak','streakAt',prev->'streakAt')
        else jsonb_build_object('streak',coalesce((prev->>'streak')::integer,0)+1,'streakAt',stamp)
      end;
    end if;
  end if;
  if p_bank='private' and (prev ? 'ms' or p_ms is not null) then
    current_attempt := current_attempt || jsonb_build_object('ms',
      coalesce((prev->>'ms')::bigint,0)+coalesce(p_ms,0));
  end if;
  current_attempt := current_attempt || jsonb_build_object('hist',hist);
  if p_bank='private' then
    update public.questions set attempt=current_attempt where id=p_question_id and user_id=p_user_id;
    if not found then raise exception 'Questão indisponível'; end if;
  end if;
  insert into public.user_answers(user_id,question_id,bank,selected,correct,result,answered_at,detail,response)
    values(p_user_id,p_question_id,p_bank,current_attempt->>'selected',(current_attempt->>'correct')::boolean,
      current_attempt->>'result',to_timestamp((current_attempt->>'at')::bigint/1000.0),
      case when p_bank='public' then current_attempt - 'at' - 'correct' - 'selected' - 'result' end,null)
    on conflict(user_id,question_id,bank) do update set
      selected=excluded.selected,correct=excluded.correct,result=excluded.result,
      answered_at=excluded.answered_at,detail=excluded.detail,response=excluded.response;
  return p_event_id;
end;
$$;
revoke all on function public.sync_question_attempt(uuid,uuid,uuid,text,text,timestamptz,integer,bigint) from public,anon;
grant execute on function public.sync_question_attempt(uuid,uuid,uuid,text,text,timestamptz,integer,bigint) to authenticated;

notify pgrst, 'reload schema';
commit;

select '0028 aplicada' as resultado
where to_regclass('public.question_attempt_receipts') is not null
  and to_regprocedure('public.sync_question_attempt(uuid,uuid,uuid,text,text,timestamptz,integer,bigint)') is not null;
