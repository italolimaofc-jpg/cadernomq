-- Somente Caderno HML com o esquema sintético de 01-esquema.sql.
-- Para um projeto HML que já usa o esquema completo do site, use as migrações
-- normais do repositório e aplique somente question-submission.sql se necessário.
begin;

do $$
begin
  if not exists (
    select from pg_policies where schemaname = 'public' and tablename = 'questions' and policyname = 'read_own'
  ) then
    raise exception 'Este roteiro exige o esquema sintético de homologação do piloto.';
  end if;
end $$;

alter table public.questions add column if not exists highlights text[] not null default '{}';
alter table public.flashcard_decks alter column user_id set default auth.uid();
alter table public.flashcards alter column user_id set default auth.uid();
alter table public.flashcards add column if not exists area text not null default 'Geral';
alter table public.flashcards add column if not exists subject text not null default 'Geral';
alter table public.flashcards add column if not exists tags text[] not null default '{}';
alter table public.flashcards add column if not exists difficulty text;
alter table public.flashcards add column if not exists origin text not null default 'manual';

create unique index if not exists hml_notebook_public_once
  on public.question_notebook_items (notebook_id, public_question_id);
create unique index if not exists hml_notebook_private_once
  on public.question_notebook_items (notebook_id, private_question_id);
create unique index if not exists hml_notebook_name_once
  on public.question_notebooks (user_id, lower(name));

do $$
declare
  target text;
begin
  foreach target in array array['questions', 'question_notebooks', 'question_notebook_items', 'flashcards', 'flashcard_decks'] loop
    execute format('grant insert on public.%I to authenticated', target);
    execute format('drop policy if exists hml_insert_own on public.%I', target);
    execute format('create policy hml_insert_own on public.%I for insert to authenticated with check (user_id = (select auth.uid()))', target);
  end loop;
end $$;

grant update (highlights) on public.questions to authenticated;
drop policy if exists hml_update_marks on public.questions;
create policy hml_update_marks on public.questions for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create table if not exists public.summaries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null,
  area text not null,
  subject text not null,
  content text not null default '',
  is_public boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.summaries enable row level security;
grant select, insert on public.summaries to authenticated;
drop policy if exists hml_read_summary on public.summaries;
create policy hml_read_summary on public.summaries for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists hml_insert_summary on public.summaries;
create policy hml_insert_summary on public.summaries for insert to authenticated
  with check (user_id = (select auth.uid()) and not is_public);

grant insert on public.flashcard_deck_images to authenticated;
drop policy if exists hml_insert_deck_image on public.flashcard_deck_images;
create policy hml_insert_deck_image on public.flashcard_deck_images for insert to authenticated
  with check (exists (
    select from public.flashcard_decks d where d.id = deck_id and d.user_id = (select auth.uid())
  ));

create or replace function public.append_flashcard_deck_image(
  p_deck_id uuid, p_source text, p_cards jsonb, p_image_id uuid default null
) returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  uid uuid := auth.uid();
  new_image uuid := coalesce(p_image_id, gen_random_uuid());
begin
  if uid is null or not exists (
    select from public.flashcard_decks where id = p_deck_id and user_id = uid
  ) then
    raise exception using errcode = '42501', message = 'Baralho indisponível.';
  end if;
  if p_source !~ '^data:image/(png|jpeg|webp);base64,' or jsonb_typeof(p_cards) is distinct from 'array'
    or jsonb_array_length(p_cards) = 0 then
    raise exception using errcode = '22023', message = 'Imagem ou cartões inválidos.';
  end if;
  insert into public.flashcard_deck_images (id, deck_id, image_source, position)
  select new_image, p_deck_id, p_source, coalesce(max(position), 0) + 1
  from public.flashcard_deck_images where deck_id = p_deck_id;
  insert into public.flashcards (user_id, deck_id, image_id, image_position, front, back, area, subject, origin, image_annotation)
  select uid, p_deck_id, new_image, rank::integer, card->>'front', card->>'back',
    card->>'area', card->>'subject', 'imagem', card->'annotation'
  from jsonb_array_elements(p_cards) with ordinality as entries(card, rank);
  return new_image;
end $$;
revoke all on function public.append_flashcard_deck_image(uuid, text, jsonb, uuid) from public, anon;
grant execute on function public.append_flashcard_deck_image(uuid, text, jsonb, uuid) to authenticated;

insert into storage.buckets (id, name, public) values ('question-images', 'question-images', false)
  on conflict (id) do nothing;
do $$
begin
  if exists (select from storage.buckets where id = 'question-images' and public) then
    raise exception 'O bucket question-images precisa ser privado em homologação.';
  end if;
end $$;
drop policy if exists hml_insert_study_image on storage.objects;
create policy hml_insert_study_image on storage.objects for insert to authenticated
  with check (bucket_id = 'question-images' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists hml_read_study_image on storage.objects;
create policy hml_read_study_image on storage.objects for select to authenticated
  using (bucket_id = 'question-images' and (storage.foldername(name))[1] = (select auth.uid())::text);

commit;
