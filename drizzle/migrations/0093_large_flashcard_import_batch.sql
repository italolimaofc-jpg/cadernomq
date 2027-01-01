BEGIN;

-- One authenticated, transactional write plus exact owner/deck confirmation.
-- Only import fields are accepted; existing review/progress fields are never updated.
CREATE FUNCTION public.caderno_import_flashcards_batch(p_deck_id uuid, p_cards jsonb)
RETURNS uuid[]
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  owner_id uuid := auth.uid();
  incoming uuid[];
  confirmed uuid[];
  card_count integer;
  payload_bytes integer;
BEGIN
  IF owner_id IS NULL OR p_deck_id IS NULL THEN
    RAISE EXCEPTION 'not authenticated or invalid deck' USING ERRCODE='42501';
  END IF;
  IF jsonb_typeof(p_cards) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'invalid cards batch' USING ERRCODE='22023';
  END IF;
  card_count := jsonb_array_length(p_cards);
  -- JSONB's canonical text has spaces absent from the client's compact JSON.
  -- Allow 16 KiB for this representation only; the client retains 4 MiB/50.
  payload_bytes := octet_length(p_cards::text);
  IF card_count NOT BETWEEN 1 AND 50 OR
    payload_bytes > (CASE WHEN card_count=1 THEN (28*1024*1024+16384)
                        ELSE (4*1024*1024+16384) END) THEN
    RAISE EXCEPTION 'invalid cards batch size' USING ERRCODE='22023';
  END IF;
  PERFORM 1 FROM public.flashcard_decks d
  WHERE d.id=p_deck_id AND d.user_id=owner_id FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'deck not available to owner' USING ERRCODE='42501';
  END IF;

  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_cards) AS entry(card)
    WHERE jsonb_typeof(card) IS DISTINCT FROM 'object'
      OR card->>'id' IS NULL
      OR (card->>'user_id')::uuid IS DISTINCT FROM owner_id
      OR (card->>'deck_id')::uuid IS DISTINCT FROM p_deck_id
  ) THEN
    RAISE EXCEPTION 'invalid card owner or destination' USING ERRCODE='42501';
  END IF;
  SELECT array_agg((card->>'id')::uuid) INTO incoming FROM jsonb_array_elements(p_cards) AS entry(card);
  IF (SELECT count(DISTINCT id) FROM unnest(incoming) AS i(id))<>card_count THEN
    RAISE EXCEPTION 'duplicate card IDs in batch' USING ERRCODE='22023';
  END IF;

  INSERT INTO public.flashcards
    (id,user_id,deck_id,front,back,area,subject,tags,difficulty,origin,
     front_images,back_images,image,image_side)
  SELECT c.id,owner_id,p_deck_id,c.front,c.back,c.area,c.subject,c.tags,c.difficulty,'json',
    c.front_images,c.back_images,c.image,c.image_side
  FROM jsonb_to_recordset(p_cards) AS c(
    id uuid,front text,back text,area text,subject text,tags text[],difficulty text,
    front_images text[],back_images text[],image text,image_side text
  )
  ON CONFLICT (id) DO NOTHING;

  SELECT array_agg(c.id ORDER BY c.id) INTO confirmed
  FROM public.flashcards c
  WHERE c.id=ANY(incoming) AND c.user_id=owner_id AND c.deck_id=p_deck_id;
  IF coalesce(cardinality(confirmed),0)<>card_count THEN
    -- A collision with any different owner or deck must roll back this batch.
    RAISE EXCEPTION 'cards batch confirmation failed' USING ERRCODE='22023';
  END IF;
  RETURN confirmed;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.caderno_import_flashcards_batch(uuid,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.caderno_import_flashcards_batch(uuid,jsonb) TO authenticated;

COMMIT;
