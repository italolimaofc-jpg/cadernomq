-- Community reactions: one private vote per account and published material.
BEGIN;
CREATE TABLE public.community_material_votes (
  kind text NOT NULL CHECK (kind IN ('summary','deck','notebook','kit')),
  material_id uuid NOT NULL,
  voter_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  vote smallint NOT NULL CHECK (vote IN (-1,1)),
  PRIMARY KEY (kind, material_id, voter_id),
  summary_id uuid GENERATED ALWAYS AS (CASE WHEN kind='summary' THEN material_id END) STORED REFERENCES public.summaries(id) ON DELETE CASCADE,
  deck_id uuid GENERATED ALWAYS AS (CASE WHEN kind='deck' THEN material_id END) STORED REFERENCES public.flashcard_decks(id) ON DELETE CASCADE,
  notebook_id uuid GENERATED ALWAYS AS (CASE WHEN kind='notebook' THEN material_id END) STORED REFERENCES public.notebook_publications(id) ON DELETE CASCADE,
  kit_id uuid GENERATED ALWAYS AS (CASE WHEN kind='kit' THEN material_id END) STORED REFERENCES public.study_kit_editions(id) ON DELETE CASCADE
);
CREATE INDEX community_votes_voter_idx ON public.community_material_votes(voter_id);
CREATE INDEX community_votes_summary_idx ON public.community_material_votes(summary_id) WHERE summary_id IS NOT NULL;
CREATE INDEX community_votes_deck_idx ON public.community_material_votes(deck_id) WHERE deck_id IS NOT NULL;
CREATE INDEX community_votes_notebook_idx ON public.community_material_votes(notebook_id) WHERE notebook_id IS NOT NULL;
CREATE INDEX community_votes_kit_idx ON public.community_material_votes(kit_id) WHERE kit_id IS NOT NULL;
ALTER TABLE public.community_material_votes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.community_material_votes FROM PUBLIC, anon, authenticated;

-- Only aggregates and the caller's own selection are returned, never voter identities.
CREATE FUNCTION public.community_material_vote_counts(p_kind text, p_ids uuid[])
RETURNS TABLE(material_id uuid, likes bigint, dislikes bigint, my_vote smallint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Entre na sua conta.' USING ERRCODE='42501'; END IF;
  IF p_kind IS NULL OR p_kind NOT IN ('summary','deck','notebook','kit') OR coalesce(cardinality(p_ids),0)>300 THEN
    RAISE EXCEPTION 'Consulta invalida.' USING ERRCODE='22023';
  END IF;
  RETURN QUERY
  WITH ids AS (SELECT DISTINCT unnest(p_ids) AS id),
  visible AS (
    SELECT s.id FROM ids JOIN public.summaries s ON s.id=ids.id WHERE p_kind='summary' AND s.is_public
    UNION ALL SELECT d.id FROM ids JOIN public.flashcard_decks d ON d.id=ids.id WHERE p_kind='deck' AND d.is_public
    UNION ALL SELECT n.id FROM ids JOIN public.notebook_publications n ON n.id=ids.id WHERE p_kind='notebook'
    UNION ALL SELECT k.id FROM ids JOIN public.study_kit_editions k ON k.id=ids.id WHERE p_kind='kit' AND k.visibility='community' AND k.revoked_at IS NULL
  )
  SELECT t.id, count(*) FILTER (WHERE v.vote=1), count(*) FILTER (WHERE v.vote=-1),
    coalesce(max(v.vote) FILTER (WHERE v.voter_id=auth.uid()),0)::smallint
  FROM visible t LEFT JOIN public.community_material_votes v ON v.kind=p_kind AND v.material_id=t.id
  GROUP BY t.id;
END;
$$;

-- Explicit desired state rather than toggle: retries cannot duplicate a vote.
CREATE FUNCTION public.community_material_vote_set(p_kind text, p_id uuid, p_vote smallint)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE u uuid := auth.uid(); visible_id uuid; result jsonb;
BEGIN
  IF u IS NULL THEN RAISE EXCEPTION 'Entre na sua conta.' USING ERRCODE='42501'; END IF;
  IF p_vote IS NULL OR p_vote NOT IN (-1,0,1) OR p_kind IS NULL OR p_kind NOT IN ('summary','deck','notebook','kit') OR p_id IS NULL THEN
    RAISE EXCEPTION 'Voto invalido.' USING ERRCODE='22023';
  END IF;
  -- Lock the source while verifying that the material is still published.
  CASE p_kind
    WHEN 'summary' THEN SELECT id INTO visible_id FROM public.summaries WHERE id=p_id AND is_public FOR SHARE;
    WHEN 'deck' THEN SELECT id INTO visible_id FROM public.flashcard_decks WHERE id=p_id AND is_public FOR SHARE;
    WHEN 'notebook' THEN SELECT id INTO visible_id FROM public.notebook_publications WHERE id=p_id FOR SHARE;
    WHEN 'kit' THEN SELECT id INTO visible_id FROM public.study_kit_editions WHERE id=p_id AND visibility='community' AND revoked_at IS NULL FOR SHARE;
  END CASE;
  IF visible_id IS NULL THEN RAISE EXCEPTION 'Material indisponivel.' USING ERRCODE='42501'; END IF;
  IF p_vote=0 THEN
    DELETE FROM public.community_material_votes WHERE kind=p_kind AND material_id=p_id AND voter_id=u;
  ELSE
    INSERT INTO public.community_material_votes(kind,material_id,voter_id,vote)
    VALUES(p_kind,p_id,u,p_vote) ON CONFLICT(kind,material_id,voter_id) DO UPDATE SET vote=excluded.vote;
  END IF;
  SELECT to_jsonb(c) INTO result FROM public.community_material_vote_counts(p_kind,ARRAY[p_id]) c;
  RETURN result;
END;
$$;
REVOKE ALL ON FUNCTION public.community_material_vote_counts(text,uuid[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.community_material_vote_set(text,uuid,smallint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.community_material_vote_counts(text,uuid[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.community_material_vote_set(text,uuid,smallint) TO authenticated;
COMMIT;
