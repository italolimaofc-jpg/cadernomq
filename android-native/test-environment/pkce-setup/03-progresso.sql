-- Upgrade only the isolated PKCE schema installed by 01-esquema.sql.
-- Next, install the existing question-submission and offline review RPCs.
begin;

alter table public.user_answers
  add column result text,
  add constraint user_answers_user_question_bank_key unique (user_id, question_id, bank);

alter table public.flashcards
  add column interval_days real not null default 0,
  add column ease real not null default 2.5,
  add column reps integer not null default 0,
  add column mastery text not null default 'novo',
  add column last_rating text,
  add constraint flashcards_id_user_key unique (id, user_id);

create table public.flashcard_reviews (
  id uuid primary key default gen_random_uuid(),
  card_id uuid not null,
  user_id uuid not null,
  rating text not null,
  reviewed_at timestamptz not null default now(),
  interval_days real not null default 0,
  mastery text not null default 'novo',
  foreign key (card_id, user_id) references public.flashcards(id, user_id) on delete cascade
);

alter table public.flashcard_reviews enable row level security;
revoke all on public.flashcard_reviews from public, anon, authenticated;
grant select, insert on public.flashcard_reviews to authenticated;
create policy read_own on public.flashcard_reviews for select to authenticated
  using (user_id = (select auth.uid()));
create policy add_own on public.flashcard_reviews for insert to authenticated
  with check (user_id = (select auth.uid()));

grant update (attempt) on public.questions to authenticated;
create policy update_own on public.questions for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant update (interval_days, ease, reps, mastery, last_rating, next_due) on public.flashcards to authenticated;
create policy update_own on public.flashcards for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant insert (user_id, question_id, bank, selected, correct, result, response, detail, answered_at)
  on public.user_answers to authenticated;
grant update (selected, correct, result, response, detail, answered_at) on public.user_answers to authenticated;
create policy add_own on public.user_answers for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy update_own on public.user_answers for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

commit;
