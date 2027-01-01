-- Personal, account-scoped Anki hierarchy, independent of deck labels and card taxonomy.
-- No existing rows or card/review identities are modified.
BEGIN;

CREATE TABLE public.flashcard_deck_paths (
  deck_id uuid PRIMARY KEY REFERENCES public.flashcard_decks(id) ON DELETE CASCADE,
  user_id uuid NOT NULL DEFAULT auth.uid(),
  path text[] NOT NULL,
  CONSTRAINT flashcard_deck_path_bounds CHECK (
    array_ndims(path) = 1
    AND cardinality(path) BETWEEN 1 AND 64
    AND array_position(path, NULL::text) IS NULL
    AND array_position(path, ''::text) IS NULL
    AND octet_length(array_to_string(path,'')) <= 8192
    AND array_to_string(path,'') !~ '[[:cntrl:]]'
  )
);
CREATE INDEX flashcard_deck_paths_owner_idx ON public.flashcard_deck_paths(user_id);
ALTER TABLE public.flashcard_deck_paths ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.flashcard_deck_paths TO authenticated;
GRANT ALL ON public.flashcard_deck_paths TO service_role;
CREATE POLICY "own flashcard deck paths" ON public.flashcard_deck_paths
  FOR ALL TO authenticated
  USING (
    user_id = (select auth.uid())
    AND EXISTS (SELECT 1 FROM public.flashcard_decks d
      WHERE d.id = deck_id AND d.user_id = (select auth.uid()))
  )
  WITH CHECK (
    user_id = (select auth.uid())
    AND EXISTS (SELECT 1 FROM public.flashcard_decks d
      WHERE d.id = deck_id AND d.user_id = (select auth.uid()))
  );

-- Create a new hierarchy deck or prepare an existing deterministic import destination.
-- A retry never overwrites a title, classification, or path edited independently.
CREATE FUNCTION public.prepare_flashcard_deck_path(
  p_deck_id uuid, p_name text, p_area text, p_subject text, p_path text[],
  p_description text DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE uid uuid := auth.uid();
BEGIN
  IF uid IS NULL OR p_deck_id IS NULL OR nullif(btrim(p_name),'') IS NULL THEN
    RAISE EXCEPTION 'invalid private deck' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.flashcard_decks(id,user_id,name,area,subject,description,is_public)
    VALUES(p_deck_id,uid,btrim(p_name),coalesce(nullif(btrim(p_area),''),'Geral'),
      coalesce(nullif(btrim(p_subject),''),'Geral'),p_description,false)
    ON CONFLICT(id) DO NOTHING;
  IF NOT EXISTS (SELECT 1 FROM public.flashcard_decks d
      WHERE d.id=p_deck_id AND d.user_id=uid) THEN
    RAISE EXCEPTION 'private deck unavailable' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.flashcard_deck_paths(deck_id,user_id,path)
    VALUES(p_deck_id,uid,p_path) ON CONFLICT(deck_id) DO NOTHING;
  RETURN p_deck_id;
END;
$$;
REVOKE ALL ON FUNCTION public.prepare_flashcard_deck_path(uuid,text,text,text,text[],text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.prepare_flashcard_deck_path(uuid,text,text,text,text[],text) TO authenticated;
COMMIT;

