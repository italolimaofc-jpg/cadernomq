BEGIN;

-- Use exactly the same counts as member profiles (0059), but scope this
-- private aggregate to the authenticated account, including private profiles.
-- SECURITY INVOKER also retains the underlying tables' owner-only RLS.
CREATE FUNCTION public.caderno_my_profile_stats(p_owner uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' AS $$
DECLARE
  u uuid := auth.uid();
  q bigint;
  a numeric;
  f bigint;
BEGIN
  IF u IS NULL OR u IS DISTINCT FROM p_owner THEN
    RAISE EXCEPTION 'Estatísticas indisponíveis.' USING ERRCODE='42501';
  END IF;
  SELECT count(*),
         round(100.0 * count(*) FILTER (WHERE result='acertou') /
               nullif(count(*) FILTER (WHERE result IN ('acertou','errou','parcial')),0),0)
    INTO q,a FROM public.user_answers WHERE user_id=u;
  SELECT count(DISTINCT card_id) INTO f FROM public.flashcard_reviews WHERE user_id=u;
  RETURN jsonb_build_object('questions',q,'accuracy',a,'flashcards',f);
END $$;

REVOKE ALL ON FUNCTION public.caderno_my_profile_stats(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.caderno_my_profile_stats(uuid) TO authenticated;
NOTIFY pgrst,'reload schema';

COMMIT;