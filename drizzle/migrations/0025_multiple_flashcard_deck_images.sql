CREATE TABLE public.flashcard_deck_images (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  deck_id uuid NOT NULL REFERENCES public.flashcard_decks(id) ON DELETE CASCADE,
  position integer NOT NULL CHECK (position > 0),
  image_source text NOT NULL CHECK (
    length(image_source) <= 13981039 AND image_source ~ '^data:image/(png|jpeg|webp);base64,'
  ),
  UNIQUE (deck_id, id),
  UNIQUE (deck_id, position)
);

ALTER TABLE public.flashcard_deck_images ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.flashcard_deck_images TO authenticated;
GRANT ALL ON public.flashcard_deck_images TO service_role;
CREATE POLICY "own deck images select" ON public.flashcard_deck_images FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.flashcard_decks d WHERE d.id = deck_id AND d.user_id = (select auth.uid())
  ));

-- A imagem de 0024 fica no baralho. Cartões dessa imagem mantêm seus IDs e o image_id nulo.
ALTER TABLE public.flashcards
  ADD COLUMN image_id uuid,
  ADD CONSTRAINT flashcard_image_deck_fkey FOREIGN KEY (deck_id, image_id)
    REFERENCES public.flashcard_deck_images(deck_id, id) ON DELETE CASCADE,
  ADD CONSTRAINT flashcard_image_requires_annotation CHECK (image_id IS NULL OR image_annotation IS NOT NULL);

DROP INDEX public.flashcards_image_position_idx;
CREATE UNIQUE INDEX flashcards_image_position_idx ON public.flashcards (deck_id, image_position)
  WHERE image_position IS NOT NULL AND image_id IS NULL;
CREATE UNIQUE INDEX flashcards_position_per_image_idx ON public.flashcards (image_id, image_position)
  WHERE image_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.check_flashcard_deck() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.flashcard_decks d
    WHERE d.id = NEW.deck_id AND d.user_id = NEW.user_id
      AND (NEW.image_annotation IS NULL OR NEW.image_id IS NOT NULL OR d.image_source IS NOT NULL)
  ) THEN
    RAISE EXCEPTION 'card must match its deck owner and image' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER flashcard_deck_type ON public.flashcards;
CREATE TRIGGER flashcard_deck_type BEFORE INSERT OR UPDATE OF deck_id, user_id, image_annotation, image_id
  ON public.flashcards FOR EACH ROW EXECUTE FUNCTION public.check_flashcard_deck();

-- Trava o baralho durante o cálculo da posição para que envios concorrentes tenham posições distintas.
CREATE FUNCTION public.append_flashcard_deck_image(p_deck_id uuid, p_source text, p_cards jsonb, p_image_id uuid DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE src public.flashcard_decks; new_image_id uuid; next_position integer; uid uuid := auth.uid();
BEGIN
  SELECT * INTO src FROM public.flashcard_decks WHERE id = p_deck_id AND user_id = uid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'deck not found'; END IF;
  IF EXISTS (SELECT 1 FROM public.flashcard_deck_images WHERE id = p_image_id AND deck_id = src.id) THEN
    RETURN p_image_id;
  END IF;
  IF jsonb_typeof(p_cards) IS DISTINCT FROM 'array' OR jsonb_array_length(p_cards) = 0 THEN
    RAISE EXCEPTION 'image must have cards';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_cards) AS entry(card)
    WHERE nullif(btrim(card->>'front'), '') IS NULL OR nullif(btrim(card->>'back'), '') IS NULL
      OR public.valid_flashcard_annotation(card->'annotation') IS DISTINCT FROM true
  ) THEN
    RAISE EXCEPTION 'invalid image card';
  END IF;

  SELECT greatest(coalesce(max(i.position), 0), CASE WHEN src.image_source IS NULL THEN 0 ELSE 1 END) + 1
    INTO next_position FROM public.flashcard_deck_images i WHERE i.deck_id = src.id;
  INSERT INTO public.flashcard_deck_images (id, deck_id, position, image_source)
  VALUES (coalesce(p_image_id, gen_random_uuid()), src.id, next_position, p_source) RETURNING id INTO new_image_id;

  INSERT INTO public.flashcards (deck_id, user_id, image_id, front, back, area, subject, tags, difficulty, origin, image_annotation, image_position)
  SELECT src.id, uid, new_image_id, btrim(card->>'front'), btrim(card->>'back'),
    coalesce(nullif(card->>'area', ''), src.area), coalesce(nullif(card->>'subject', ''), src.subject),
    ARRAY(SELECT jsonb_array_elements_text(coalesce(card->'tags', '[]'::jsonb))),
    card->>'difficulty', 'imagem', card->'annotation', ordinal::integer
  FROM jsonb_array_elements(p_cards) WITH ORDINALITY AS entries(card, ordinal);
  RETURN new_image_id;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.append_flashcard_deck_image(uuid, text, jsonb, uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.append_flashcard_deck_image(uuid, text, jsonb, uuid) TO authenticated;

CREATE FUNCTION public.import_flashcard_deck_images(p_deck_id uuid, p_name text, p_images jsonb, p_cards jsonb)
RETURNS uuid LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE target_id uuid := p_deck_id; entry jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not authenticated'; END IF;
  IF jsonb_typeof(p_images) IS DISTINCT FROM 'array' OR jsonb_array_length(p_images) = 0
    OR jsonb_typeof(p_cards) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'invalid image deck';
  END IF;
  IF target_id IS NULL THEN
    INSERT INTO public.flashcard_decks (name) VALUES (btrim(p_name)) RETURNING id INTO target_id;
  END IF;
  FOR entry IN SELECT value FROM jsonb_array_elements(p_images) LOOP
    PERFORM public.append_flashcard_deck_image(target_id, entry->>'source', entry->'cards');
  END LOOP;
  INSERT INTO public.flashcards (deck_id, front, back, area, subject, tags, difficulty, origin, image, image_side)
  SELECT target_id, card->>'front', card->>'back', card->>'area', card->>'subject',
    ARRAY(SELECT jsonb_array_elements_text(coalesce(card->'tags', '[]'::jsonb))),
    card->>'difficulty', 'json', card->>'image', coalesce(card->>'image_side', 'back')
  FROM jsonb_array_elements(p_cards) AS entries(card);
  RETURN target_id;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.import_flashcard_deck_images(uuid, text, jsonb, jsonb) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.import_flashcard_deck_images(uuid, text, jsonb, jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.fork_deck(target_deck_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  src public.flashcard_decks;
  src_image public.flashcard_deck_images;
  new_id uuid;
  new_image_id uuid;
  uid uuid := auth.uid();
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'not authenticated'; END IF;
  SELECT * INTO src FROM public.flashcard_decks WHERE id = target_deck_id AND (is_public OR user_id = uid) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'deck not found'; END IF;
  INSERT INTO public.flashcard_decks (user_id, name, description, area, subject, is_public, forked_from_id, image_source)
  VALUES (uid, src.name || ' (cópia)', src.description, src.area, src.subject, false, src.id, src.image_source)
  RETURNING id INTO new_id;

  INSERT INTO public.flashcards (deck_id, user_id, front, back, area, subject, tags, difficulty, origin, image, image_side, image_annotation, image_position)
  SELECT new_id, uid, front, back, area, subject, tags, difficulty, 'comunidade', image, image_side, image_annotation, image_position
  FROM public.flashcards WHERE deck_id = src.id AND user_id = src.user_id AND image_id IS NULL;
  FOR src_image IN SELECT * FROM public.flashcard_deck_images WHERE deck_id = src.id ORDER BY position LOOP
    INSERT INTO public.flashcard_deck_images (deck_id, position, image_source)
    VALUES (new_id, src_image.position, src_image.image_source) RETURNING id INTO new_image_id;
    INSERT INTO public.flashcards (deck_id, user_id, image_id, front, back, area, subject, tags, difficulty, origin, image_annotation, image_position)
    SELECT new_id, uid, new_image_id, front, back, area, subject, tags, difficulty, 'comunidade', image_annotation, image_position
    FROM public.flashcards WHERE deck_id = src.id AND user_id = src.user_id AND image_id = src_image.id;
  END LOOP;
  IF uid <> src.user_id THEN
    UPDATE public.flashcard_decks SET copies_count = copies_count + 1 WHERE id = src.id;
  END IF;
  RETURN new_id;
END;
$$;

CREATE FUNCTION public.export_flashcard_deck(target_deck_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH source_deck AS (
    SELECT d.* FROM public.flashcard_decks d
    WHERE auth.uid() IS NOT NULL AND d.id = target_deck_id AND (d.is_public OR d.user_id = auth.uid())
  ), images AS (
    SELECT NULL::uuid AS id, 1 AS position, d.image_source FROM source_deck d WHERE d.image_source IS NOT NULL
    UNION ALL
    SELECT i.id, i.position, i.image_source
    FROM public.flashcard_deck_images i JOIN source_deck d ON d.id = i.deck_id
  ), cards AS (
    SELECT c.image_id, c.image_annotation IS NOT NULL AS annotated, c.image_position, c.created_at, c.id,
      jsonb_strip_nulls(jsonb_build_object(
        'front', c.front, 'back', c.back, 'subject', c.area, 'topic', c.subject,
        'tags', c.tags, 'difficulty', c.difficulty, 'annotation', c.image_annotation,
        'image', c.image, 'image_side', c.image_side
      )) AS content
    FROM public.flashcards c JOIN source_deck d ON c.deck_id = d.id AND c.user_id = d.user_id
  )
  SELECT jsonb_build_object(
    'deck', d.name,
    'cards', coalesce((SELECT jsonb_agg(c.content ORDER BY c.created_at, c.id) FROM cards c WHERE NOT c.annotated), '[]'::jsonb),
    'images', coalesce((
      SELECT jsonb_agg(jsonb_build_object('source', i.image_source, 'cards', marks.cards) ORDER BY i.position)
      FROM images i
      CROSS JOIN LATERAL (
        SELECT jsonb_agg(c.content ORDER BY c.image_position) AS cards
        FROM cards c WHERE c.annotated AND c.image_id IS NOT DISTINCT FROM i.id
      ) AS marks
      WHERE marks.cards IS NOT NULL
    ), '[]'::jsonb)
  )
  FROM source_deck d;
$$;
REVOKE EXECUTE ON FUNCTION public.export_flashcard_deck(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.export_flashcard_deck(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.export_public_flashcard_deck(target_deck_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT public.export_flashcard_deck(d.id)
  FROM public.flashcard_decks d WHERE d.id = target_deck_id AND d.is_public;
$$;
