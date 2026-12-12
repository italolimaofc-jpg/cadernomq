-- Apply offline review events exactly once and only to the signed-in owner's card.
CREATE FUNCTION public.sync_offline_flashcard_review(
  p_event_id uuid, p_card_id uuid, p_rating text, p_reviewed_at timestamptz
) RETURNS text
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  uid uuid := auth.uid();
  card public.flashcards%ROWTYPE;
  stamp timestamptz;
  last_review timestamptz;
  days_next integer;
  ease_next real;
  reps_next integer;
  mastery_next text;
  due_next timestamptz;
  inserted uuid;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF p_event_id IS NULL OR p_card_id IS NULL OR p_rating IS NULL
    OR p_rating NOT IN ('nao_sei', 'dificil', 'sei') OR p_reviewed_at IS NULL
    OR NOT pg_catalog.isfinite(p_reviewed_at) THEN
    RAISE EXCEPTION 'Invalid offline review' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO card FROM public.flashcards
    WHERE id = p_card_id AND user_id = uid FOR UPDATE;
  IF NOT FOUND THEN RETURN 'missing'; END IF;

  stamp := LEAST(p_reviewed_at, pg_catalog.statement_timestamp());
  SELECT MAX(reviewed_at) INTO last_review FROM public.flashcard_reviews
    WHERE card_id = p_card_id AND user_id = uid;
  IF last_review IS NOT NULL AND stamp < last_review THEN
    -- Keep the historical answer without undoing a newer review from another device.
    INSERT INTO public.flashcard_reviews (id, card_id, user_id, rating, reviewed_at, interval_days, mastery)
      VALUES (p_event_id, p_card_id, uid, p_rating, stamp, card.interval_days, card.mastery)
      ON CONFLICT (id) DO NOTHING RETURNING id INTO inserted;
    RETURN CASE WHEN inserted IS NULL THEN 'duplicate' ELSE 'recorded' END;
  END IF;

  days_next := CASE WHEN card.mastery = 'novo' THEN 0 ELSE card.interval_days::integer END;
  ease_next := CASE WHEN card.mastery = 'novo' THEN 2.5 ELSE card.ease END;
  reps_next := CASE WHEN card.mastery = 'novo' THEN 0 ELSE card.reps END;
  IF p_rating = 'nao_sei' THEN
    reps_next := 0; days_next := 0; ease_next := GREATEST(1.3, ease_next - 0.2);
    due_next := stamp + interval '10 minutes';
  ELSIF p_rating = 'dificil' THEN
    reps_next := reps_next + 1;
    days_next := GREATEST(1, pg_catalog.round((CASE WHEN days_next = 0 THEN 1 ELSE days_next END) * 1.2)::integer);
    ease_next := GREATEST(1.3, ease_next - 0.15);
    due_next := stamp + pg_catalog.make_interval(secs => days_next::double precision * 86400);
  ELSE
    reps_next := reps_next + 1;
    days_next := CASE WHEN reps_next = 1 THEN 1 WHEN reps_next = 2 THEN 3
                      ELSE pg_catalog.round(days_next::numeric * ease_next::numeric)::integer END;
    ease_next := LEAST(3, ease_next + 0.1);
    due_next := stamp + pg_catalog.make_interval(secs => days_next::double precision * 86400);
  END IF;
  mastery_next := CASE WHEN p_rating = 'nao_sei' THEN 'dificil'
    WHEN p_rating = 'sei' AND reps_next >= 3 AND days_next >= 7 THEN 'dominado' ELSE 'aprendendo' END;

  INSERT INTO public.flashcard_reviews (id, card_id, user_id, rating, reviewed_at, interval_days, mastery)
    VALUES (p_event_id, p_card_id, uid, p_rating, stamp, days_next, mastery_next)
    ON CONFLICT (id) DO NOTHING RETURNING id INTO inserted;
  IF inserted IS NULL THEN RETURN 'duplicate'; END IF;

  UPDATE public.flashcards SET interval_days = days_next, ease = ease_next,
    reps = reps_next, mastery = mastery_next, last_rating = p_rating, next_due = due_next
    WHERE id = p_card_id AND user_id = uid;
  RETURN 'applied';
END;
$$;

REVOKE ALL ON FUNCTION public.sync_offline_flashcard_review(uuid, uuid, text, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sync_offline_flashcard_review(uuid, uuid, text, timestamptz) TO authenticated;
