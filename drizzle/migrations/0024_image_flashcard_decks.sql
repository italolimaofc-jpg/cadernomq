ALTER TABLE public.flashcard_decks
  ADD COLUMN image_source text CHECK (
    length(image_source) <= 13981039
    AND image_source ~ '^data:image/(png|jpeg|webp);base64,'
  );

CREATE FUNCTION public.valid_flashcard_annotation(annotation jsonb)
RETURNS boolean LANGUAGE sql IMMUTABLE STRICT SET search_path = '' AS $$
  SELECT (
    jsonb_typeof(annotation) = 'object'
    AND jsonb_path_match(annotation, 'strict $.tip.x >= 0 && $.tip.x <= 1 && $.tip.y >= 0 && $.tip.y <= 1', '{}', true)
    AND jsonb_path_match(annotation, 'strict $.label.x >= 0 && $.label.x <= 1 && $.label.y >= 0 && $.label.y <= 1', '{}', true)
    AND (NOT (annotation ? 'color') OR (
      jsonb_typeof(annotation->'color') = 'string' AND annotation->>'color' ~ '^#[0-9A-Fa-f]{6}$'
    ))
    AND (
      NOT (annotation ? 'mask') OR (
        jsonb_path_match(annotation, 'strict $.mask.x >= 0 && $.mask.y >= 0 && $.mask.width > 0 && $.mask.height > 0', '{}', true)
        AND CASE WHEN jsonb_typeof(annotation #> '{mask,x}') = 'number'
                  AND jsonb_typeof(annotation #> '{mask,y}') = 'number'
                  AND jsonb_typeof(annotation #> '{mask,width}') = 'number'
                  AND jsonb_typeof(annotation #> '{mask,height}') = 'number'
          THEN (annotation #>> '{mask,x}')::numeric + (annotation #>> '{mask,width}')::numeric <= 1.0000000000000003
           AND (annotation #>> '{mask,y}')::numeric + (annotation #>> '{mask,height}')::numeric <= 1.0000000000000003
        END
      )
    )
  ) IS TRUE;
$$;

ALTER TABLE public.flashcards
  ADD COLUMN image_annotation jsonb,
  ADD COLUMN image_position integer,
  ADD CONSTRAINT flashcard_annotation_shape CHECK (
    (image_annotation IS NULL AND image_position IS NULL) OR (
      image_annotation IS NOT NULL AND image_position IS NOT NULL AND image_position > 0
      AND image IS NULL AND public.valid_flashcard_annotation(image_annotation)
    )
  );

CREATE UNIQUE INDEX flashcards_image_position_idx ON public.flashcards (deck_id, image_position)
  WHERE image_position IS NOT NULL;

CREATE FUNCTION public.check_flashcard_deck() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.flashcard_decks d WHERE d.id = NEW.deck_id AND d.user_id = NEW.user_id
      AND (d.image_source IS NULL) = (NEW.image_annotation IS NULL)
  ) THEN
    RAISE EXCEPTION 'card must match its deck owner and type' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER flashcard_deck_type BEFORE INSERT OR UPDATE OF deck_id, user_id, image_annotation
  ON public.flashcards FOR EACH ROW EXECUTE FUNCTION public.check_flashcard_deck();

-- Published image decks expose content through the export and copy RPCs only.
-- A direct read of the card row would also expose its current SRS state.
DROP POLICY "own or public cards select" ON public.flashcards;
CREATE POLICY "own or public text cards select" ON public.flashcards FOR SELECT TO authenticated
  USING (
    (select auth.uid()) = user_id OR (
      image_annotation IS NULL AND deck_id IN (SELECT id FROM public.flashcard_decks WHERE is_public AND image_source IS NULL)
    )
  );

CREATE FUNCTION public.create_image_flashcard_deck(
  p_name text, p_description text, p_area text, p_subject text, p_image_source text, p_cards jsonb
) RETURNS uuid LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE new_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not authenticated'; END IF;
  IF nullif(btrim(p_name), '') IS NULL OR p_image_source IS NULL
    OR jsonb_typeof(p_cards) IS DISTINCT FROM 'array' OR jsonb_array_length(p_cards) = 0 THEN
    RAISE EXCEPTION 'invalid image deck';
  END IF;
  INSERT INTO public.flashcard_decks (name, description, area, subject, image_source)
  VALUES (p_name, p_description, p_area, p_subject, p_image_source)
  RETURNING id INTO new_id;

  INSERT INTO public.flashcards (deck_id, front, back, area, subject, tags, difficulty, origin, image_annotation, image_position)
  SELECT new_id, btrim(card->>'front'), btrim(card->>'back'),
    coalesce(nullif(card->>'area', ''), p_area), coalesce(nullif(card->>'subject', ''), p_subject),
    ARRAY(SELECT jsonb_array_elements_text(coalesce(card->'tags', '[]'::jsonb))),
    card->>'difficulty', 'imagem', card->'annotation', position::integer
  FROM jsonb_array_elements(p_cards) WITH ORDINALITY AS entries(card, position);
  RETURN new_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.create_image_flashcard_deck(text, text, text, text, text, jsonb) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.create_image_flashcard_deck(text, text, text, text, text, jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.fork_deck(target_deck_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE src public.flashcard_decks; new_id uuid; uid uuid := auth.uid();
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'not authenticated'; END IF;
  SELECT * INTO src FROM public.flashcard_decks WHERE id = target_deck_id AND (is_public OR user_id = uid) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'deck not found'; END IF;
  INSERT INTO public.flashcard_decks (user_id, name, description, area, subject, is_public, forked_from_id, image_source)
  VALUES (uid, src.name || ' (cópia)', src.description, src.area, src.subject, false, src.id, src.image_source)
  RETURNING id INTO new_id;
  INSERT INTO public.flashcards (deck_id, user_id, front, back, area, subject, tags, difficulty, origin, image, image_side, image_annotation, image_position)
  SELECT new_id, uid, front, back, area, subject, tags, difficulty, 'comunidade', image, image_side, image_annotation, image_position
  FROM public.flashcards WHERE deck_id = src.id AND user_id = src.user_id;
  IF uid <> src.user_id THEN
    UPDATE public.flashcard_decks SET copies_count = copies_count + 1 WHERE id = src.id;
  END IF;
  RETURN new_id;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.fork_deck(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.fork_deck(uuid) TO authenticated, service_role;

CREATE FUNCTION public.export_public_flashcard_deck(target_deck_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_strip_nulls(jsonb_build_object(
    'deck', d.name, 'imageSource', d.image_source,
    'cards', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'front', c.front, 'back', c.back, 'subject', c.area, 'topic', c.subject,
        'tags', c.tags, 'difficulty', c.difficulty, 'annotation', c.image_annotation,
        'image', c.image, 'image_side', c.image_side
      ) ORDER BY c.image_position, c.created_at, c.id)
      FROM public.flashcards c WHERE c.deck_id = d.id AND c.user_id = d.user_id
    ), '[]'::jsonb)
  ))
  FROM public.flashcard_decks d
  WHERE auth.uid() IS NOT NULL AND d.id = target_deck_id AND d.is_public;
$$;
REVOKE EXECUTE ON FUNCTION public.export_public_flashcard_deck(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.export_public_flashcard_deck(uuid) TO authenticated;
