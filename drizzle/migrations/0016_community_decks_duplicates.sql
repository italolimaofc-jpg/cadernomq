ALTER TABLE public.flashcard_decks
  ADD COLUMN IF NOT EXISTS is_public boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS likes_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS copies_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS forked_from_id uuid REFERENCES public.flashcard_decks(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS flashcard_decks_public_idx ON public.flashcard_decks (is_public, created_at DESC) WHERE is_public;
CREATE INDEX IF NOT EXISTS flashcard_decks_forked_idx ON public.flashcard_decks (forked_from_id);
CREATE INDEX IF NOT EXISTS flashcards_deck_idx ON public.flashcards (deck_id);
CREATE INDEX IF NOT EXISTS summaries_public_idx ON public.summaries (is_public, created_at DESC) WHERE is_public;

DROP POLICY IF EXISTS "own decks select" ON public.flashcard_decks;
CREATE POLICY "own or public decks select" ON public.flashcard_decks FOR SELECT TO authenticated
  USING ((select auth.uid()) = user_id OR is_public = true);

DROP POLICY IF EXISTS "own cards select" ON public.flashcards;
CREATE POLICY "own or public cards select" ON public.flashcards FOR SELECT TO authenticated
  USING ((select auth.uid()) = user_id OR deck_id IN (SELECT id FROM public.flashcard_decks WHERE is_public = true));

CREATE OR REPLACE FUNCTION public.fork_deck(target_deck_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE src public.flashcard_decks; new_id uuid; uid uuid := auth.uid();
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'not authenticated'; END IF;
  SELECT * INTO src FROM public.flashcard_decks WHERE id = target_deck_id AND (is_public OR user_id = uid);
  IF NOT FOUND THEN RAISE EXCEPTION 'deck not found'; END IF;
  INSERT INTO public.flashcard_decks (user_id, name, description, area, subject, is_public, forked_from_id)
  VALUES (uid, src.name || ' (cópia)', src.description, src.area, src.subject, false, src.id)
  RETURNING id INTO new_id;
  INSERT INTO public.flashcards (deck_id, user_id, front, back, area, subject, tags, difficulty, origin, image, image_side)
  SELECT new_id, uid, front, back, area, subject, tags, difficulty, 'comunidade', image, image_side
  FROM public.flashcards WHERE deck_id = src.id;
  UPDATE public.flashcard_decks SET copies_count = copies_count + 1 WHERE id = src.id;
  RETURN new_id;
END $$;
REVOKE EXECUTE ON FUNCTION public.fork_deck(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.fork_deck(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.community_authors(p_ids uuid[])
RETURNS TABLE (id uuid, display_name text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p.id, p.display_name FROM public.profiles p
  WHERE p.id = ANY(p_ids) AND auth.uid() IS NOT NULL
    AND (EXISTS (SELECT 1 FROM public.summaries s WHERE s.user_id = p.id AND s.is_public)
      OR EXISTS (SELECT 1 FROM public.flashcard_decks d WHERE d.user_id = p.id AND d.is_public));
$$;
REVOKE EXECUTE ON FUNCTION public.community_authors(uuid[]) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.community_authors(uuid[]) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.find_public_duplicate_groups()
RETURNS TABLE (duplicates integer, statement text, keep_id uuid, remove_ids uuid[])
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'forbidden'; END IF;
  RETURN QUERY
  WITH ranked AS (
    SELECT q.id, q.statement,
      lower(trim(q.statement)) || '|' || q.options::text || '|' || lower(trim(q.answer)) AS k,
      row_number() OVER (PARTITION BY lower(trim(q.statement)), q.options::text, lower(trim(q.answer))
        ORDER BY (SELECT count(*) FROM public.user_answers a WHERE a.question_id = q.id) DESC, q.created_at, q.id) AS rn
    FROM public.public_questions q
  )
  SELECT (count(*) - 1)::integer, max(CASE WHEN rn = 1 THEN r.statement END),
    (array_agg(r.id ORDER BY rn))[1], (array_agg(r.id ORDER BY rn))[2:]
  FROM ranked r GROUP BY r.k HAVING count(*) > 1 ORDER BY count(*) DESC;
END $$;
REVOKE EXECUTE ON FUNCTION public.find_public_duplicate_groups() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.find_public_duplicate_groups() TO authenticated, service_role;