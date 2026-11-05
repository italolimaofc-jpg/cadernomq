CREATE TABLE public.flashcard_decks (
  id uuid not null default gen_random_uuid() primary key,
  user_id uuid not null default auth.uid(),
  name text not null,
  description text,
  area text not null default 'Geral',
  subject text not null default 'Geral',
  created_at timestamp with time zone not null default now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.flashcard_decks TO authenticated;
GRANT ALL ON public.flashcard_decks TO service_role;
ALTER TABLE public.flashcard_decks ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own decks select" ON public.flashcard_decks FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "own decks insert" ON public.flashcard_decks FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "own decks update" ON public.flashcard_decks FOR UPDATE TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "own decks delete" ON public.flashcard_decks FOR DELETE TO authenticated USING (auth.uid() = user_id);

CREATE TABLE public.flashcards (
  id uuid not null default gen_random_uuid() primary key,
  deck_id uuid not null references public.flashcard_decks(id) on delete cascade,
  user_id uuid not null default auth.uid(),
  front text not null,
  back text not null,
  area text not null default 'Geral',
  subject text not null default 'Geral',
  tags text[] not null default '{}',
  difficulty text,
  origin text not null default 'manual',
  image text,
  next_due timestamp with time zone,
  interval_days real not null default 0,
  ease real not null default 2.5,
  reps integer not null default 0,
  mastery text not null default 'novo',
  last_rating text,
  created_at timestamp with time zone not null default now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.flashcards TO authenticated;
GRANT ALL ON public.flashcards TO service_role;
ALTER TABLE public.flashcards ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own cards select" ON public.flashcards FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "own cards insert" ON public.flashcards FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "own cards update" ON public.flashcards FOR UPDATE TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "own cards delete" ON public.flashcards FOR DELETE TO authenticated USING (auth.uid() = user_id);

CREATE TABLE public.flashcard_reviews (
  id uuid not null default gen_random_uuid() primary key,
  card_id uuid not null references public.flashcards(id) on delete cascade,
  user_id uuid not null default auth.uid(),
  rating text not null,
  reviewed_at timestamp with time zone not null default now(),
  interval_days real not null default 0,
  mastery text not null default 'novo'
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.flashcard_reviews TO authenticated;
GRANT ALL ON public.flashcard_reviews TO service_role;
ALTER TABLE public.flashcard_reviews ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own reviews select" ON public.flashcard_reviews FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "own reviews insert" ON public.flashcard_reviews FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "own reviews delete" ON public.flashcard_reviews FOR DELETE TO authenticated USING (auth.uid() = user_id);