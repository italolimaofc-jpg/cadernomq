-- Execute no SQL Editor de um projeto de teste vazio. As tabelas são apenas
-- a superfície de leitura para o teste de identidade Web e Android.
begin;

create table public.question_notebooks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  unique (id, user_id)
);

create table public.questions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  area text not null default 'Homologação',
  subject text not null default 'Amostra',
  statement text not null,
  options jsonb not null default '[]',
  answer text,
  explanation text,
  banca text,
  ano integer,
  tags text[] not null default '{}',
  source text,
  difficulty text,
  attempt jsonb,
  images text[] not null default '{}',
  created_at timestamptz not null default now(),
  unique (id, user_id)
);

create table public.public_questions (like public.questions including defaults including indexes);
alter table public.public_questions
  drop column user_id,
  drop column source,
  drop column difficulty,
  drop column attempt,
  add column instituicao text;

create table public.question_notebook_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  notebook_id uuid not null,
  public_question_id uuid references public.public_questions(id) on delete cascade,
  private_question_id uuid,
  created_at timestamptz not null default now(),
  foreign key (notebook_id, user_id) references public.question_notebooks(id, user_id) on delete cascade,
  foreign key (private_question_id, user_id) references public.questions(id, user_id) on delete cascade,
  check (num_nonnulls(public_question_id, private_question_id) = 1)
);

create table public.question_notebook_covers (
  user_id uuid not null references auth.users(id) on delete cascade,
  notebook_id uuid primary key,
  revision integer not null,
  foreign key (notebook_id, user_id) references public.question_notebooks(id, user_id) on delete cascade
);

create table public.user_answers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  question_id uuid not null,
  bank text not null,
  selected text,
  correct boolean,
  response text,
  detail jsonb,
  answered_at timestamptz not null default now()
);

create table public.flashcard_decks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  description text,
  area text not null default 'Homologação',
  subject text not null default 'Amostra',
  image_source text,
  created_at timestamptz not null default now(),
  unique (id, user_id)
);

create table public.flashcards (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  deck_id uuid not null,
  front text not null,
  back text not null,
  image text,
  image_side text,
  image_annotation jsonb,
  image_id uuid,
  image_position integer,
  next_due timestamptz,
  created_at timestamptz not null default now(),
  foreign key (deck_id, user_id) references public.flashcard_decks(id, user_id) on delete cascade
);

create table public.flashcard_deck_images (
  id uuid primary key default gen_random_uuid(),
  deck_id uuid not null references public.flashcard_decks(id) on delete cascade,
  image_source text,
  position integer not null default 0
);

do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'question_notebooks', 'questions', 'question_notebook_items', 'question_notebook_covers',
    'user_answers', 'flashcard_decks', 'flashcards', 'public_questions', 'flashcard_deck_images'
  ] loop
    execute format('alter table public.%I enable row level security', table_name);
    execute format('revoke all on public.%I from public, anon, authenticated', table_name);
    execute format('grant select on public.%I to authenticated', table_name);
    if table_name not in ('public_questions', 'flashcard_deck_images') then
      execute format(
        'create policy read_own on public.%I for select to authenticated using (user_id = (select auth.uid()))',
        table_name
      );
      execute format('create index on public.%I (user_id)', table_name);
    end if;
  end loop;
end $$;

create policy read_public_bank on public.public_questions for select to authenticated using (true);
create policy read_owned_deck_images on public.flashcard_deck_images for select to authenticated
  using (exists (
    select 1 from public.flashcard_decks as deck
    where deck.id = flashcard_deck_images.deck_id and deck.user_id = (select auth.uid())
  ));
create index on public.flashcard_deck_images (deck_id);

commit;
