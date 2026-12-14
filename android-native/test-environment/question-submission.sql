-- Apply only to the isolated Caderno test database. The web keeps its existing write paths.
create table public.beta_question_receipts (
  owner uuid not null,
  event_id uuid not null,
  bank text not null check (bank in ('private', 'public')),
  question_id uuid not null,
  selected text not null,
  response text,
  primary key (owner, event_id)
);

alter table public.beta_question_receipts enable row level security;
create policy beta_receipt_read on public.beta_question_receipts for select to authenticated
  using (owner = (select auth.uid()));
create policy beta_receipt_write on public.beta_question_receipts for insert to authenticated
  with check (owner = (select auth.uid()));
grant select, insert on public.beta_question_receipts to authenticated;

create function public.record_beta_question_attempt(
  p_event uuid, p_bank text, p_question uuid, p_selected text,
  p_response text default null, p_gap_hours integer default 0
) returns text
language plpgsql security invoker set search_path = ''
as $$
declare
  learner uuid := auth.uid();
  exists_receipt public.beta_question_receipts%rowtype;
  options jsonb;
  answer text;
  previous jsonb;
  picked text := upper(btrim(p_selected));
  typed_response text := nullif(btrim(p_response), '');
  is_right boolean;
  result text;
  hits integer;
  total integer;
  at_time bigint;
  streak integer;
  streak_at bigint;
  history jsonb;
  snapshot jsonb;
  detail jsonb;
begin
  if learner is null or p_event is null or p_question is null or p_selected is null
    or p_bank is null or p_bank not in ('private', 'public') then
    raise exception 'Invalid answer request';
  end if;

  -- The learner's profile provides an RLS-protected lock for concurrent Android submissions.
  perform 1 from public.profiles where id = learner for update;
  if not found then raise exception 'Unavailable learner'; end if;

  select * into exists_receipt from public.beta_question_receipts
    where owner = learner and event_id = p_event;
  if found then
    if exists_receipt.bank <> p_bank or exists_receipt.question_id <> p_question
      or exists_receipt.selected <> p_selected or exists_receipt.response is distinct from typed_response then
      raise exception 'Event already belongs to another answer';
    end if;
    return 'duplicate';
  end if;

  if p_bank = 'private' then
    select q.options, q.answer, q.attempt into options, answer, previous
      from public.questions q where q.id = p_question and q.user_id = learner for update;
  else
    select q.options, q.answer,
      case when a.question_id is not null then coalesce(a.detail, '{}'::jsonb) ||
        jsonb_build_object('selected', a.selected, 'correct', a.correct,
          'at', (extract(epoch from a.answered_at) * 1000)::bigint) end
      into options, answer, previous
      from public.public_questions q
      left join public.user_answers a on a.question_id = q.id and a.user_id = learner and a.bank = 'public'
      where q.id = p_question;
  end if;
  if not found then raise exception 'Question unavailable'; end if;

  if jsonb_array_length(options) < 2 then
    if p_selected not in ('acertou', 'parcial', 'errou') or typed_response is null then
      raise exception 'Invalid open answer';
    end if;
    picked := p_selected;
    result := picked;
    is_right := result = 'acertou';
  elsif upper(btrim(coalesce(answer, ''))) ~ '^[VF]+$'
    and length(btrim(answer)) = jsonb_array_length(options)
    and not exists (select 1 from jsonb_array_elements(options) o where coalesce(o->>'letter', '') !~ '^\d+$') then
    total := length(answer);
    if picked !~ '^[VF]+$' or length(picked) <> total then raise exception 'Invalid sequence'; end if;
    select count(*) into hits from generate_series(1, total) i
      where substring(upper(answer), i, 1) = substring(picked, i, 1);
    is_right := hits = total;
    result := case when is_right then 'acertou' else 'errou' end;
  else
    if not exists (select 1 from jsonb_array_elements(options) o where upper(o->>'letter') = picked) then
      raise exception 'Invalid option';
    end if;
    is_right := picked = upper(btrim(coalesce(answer, ''))) and picked <> '';
    result := case when is_right then 'acertou' else 'errou' end;
  end if;

  at_time := trunc(extract(epoch from clock_timestamp()) * 1000)::bigint;
  if previous is not null and ((previous->>'correct')::boolean = false or previous ? 'streak') then
    if not is_right then
      streak := 0;
    else
      streak := coalesce((previous->>'streak')::integer, 0);
      streak_at := (previous->>'streakAt')::bigint;
      if streak = 0 or streak_at is null or
        at_time - streak_at >= greatest(0, least(coalesce(p_gap_hours, 0), 720))::bigint * 3600000 then
        streak := streak + 1;
        streak_at := at_time;
      end if;
    end if;
  end if;

  history := case when jsonb_typeof(previous->'hist') = 'array' then previous->'hist'
    when previous is not null then jsonb_build_array(jsonb_build_object(
      'at', previous->'at', 'c', previous->'correct', 's', previous->'selected'))
    else '[]'::jsonb end;
  history := history || jsonb_build_array(jsonb_build_object('at', at_time, 'c', is_right, 's', picked));
  select jsonb_agg(item order by position) into history
    from jsonb_array_elements(history) with ordinality h(item, position)
    where position > jsonb_array_length(history) - 50;

  detail := jsonb_strip_nulls(jsonb_build_object(
    'streak', streak, 'streakAt', streak_at, 'hits', hits, 'total', total, 'hist', history));
  snapshot := detail || jsonb_strip_nulls(jsonb_build_object('at', at_time,
    'selected', picked, 'correct', is_right, 'result', result,
    'response', typed_response, 'ms', previous->'ms'));

  if p_bank = 'private' then
    update public.questions set attempt = snapshot where id = p_question and user_id = learner;
  end if;
  insert into public.user_answers(user_id, question_id, bank, selected, correct, result, response, detail, answered_at)
    values (learner, p_question, p_bank, picked, is_right, result, typed_response,
      case when p_bank = 'public' then detail when total is not null then jsonb_build_object('hits', hits, 'total', total) end,
      to_timestamp(at_time / 1000.0))
    on conflict (user_id, question_id, bank) do update set
      selected = excluded.selected, correct = excluded.correct, result = excluded.result,
      response = excluded.response, detail = excluded.detail, answered_at = excluded.answered_at;
  insert into public.beta_question_receipts(owner, event_id, bank, question_id, selected, response)
    values (learner, p_event, p_bank, p_question, p_selected, typed_response);
  return 'applied';
end;
$$;

revoke all on function public.record_beta_question_attempt(uuid, text, uuid, text, text, integer) from public;
grant execute on function public.record_beta_question_attempt(uuid, text, uuid, text, text, integer) to authenticated;
