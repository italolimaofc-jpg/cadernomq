BEGIN;
CREATE OR REPLACE FUNCTION public.scale_question_matches(q public.public_questions,f jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path='' AS $fn$
 SELECT
 (coalesce(jsonb_array_length(f->'area'),0)=0 OR q.area IN (SELECT jsonb_array_elements_text(f->'area')))
 AND (coalesce(jsonb_array_length(f->'subject'),0)=0 OR q.subject IN (SELECT jsonb_array_elements_text(f->'subject')))
 AND (coalesce(jsonb_array_length(f->'banca'),0)=0 OR q.institution_filter IN (SELECT jsonb_array_elements_text(f->'banca')))
 AND (coalesce(jsonb_array_length(f->'ano'),0)=0 OR q.ano::text IN (SELECT jsonb_array_elements_text(f->'ano')))
 AND (coalesce(jsonb_array_length(f->'tipo'),0)=0 OR q.tipo IN (SELECT jsonb_array_elements_text(f->'tipo')))
 AND (coalesce(f->>'q','')='' OR q.id::text=f->>'q')
 AND (length(trim(regexp_replace(coalesce(f->>'search',''),'[%_]',' ','g')))<3 OR q.statement ILIKE '%'||trim(regexp_replace(f->>'search','[%_]',' ','g'))||'%')
 AND public.exam_modalidade_matches(q.modalidade,q.especialidade_prova,f)
$fn$;

CREATE OR REPLACE FUNCTION public.public_question_navigation_index(
  p_user_id uuid,
  p_filters jsonb DEFAULT '{}'::jsonb,
  p_offset integer DEFAULT 0,
  p_limit integer DEFAULT 10000
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = ''
AS $fn$
DECLARE
  uid uuid := (SELECT auth.uid());
  sort text := coalesce(p_filters->>'sort', 'padrao');
  areas text[] := ARRAY(SELECT jsonb_array_elements_text(p_filters->'area'));
  subjects text[] := ARRAY(SELECT jsonb_array_elements_text(p_filters->'subject'));
  institutions text[] := ARRAY(SELECT jsonb_array_elements_text(p_filters->'banca'));
  years text[] := ARRAY(SELECT jsonb_array_elements_text(p_filters->'ano'));
  types text[] := ARRAY(SELECT jsonb_array_elements_text(p_filters->'tipo'));
  required_tags text[] := public.public_tag_keys(ARRAY(SELECT jsonb_array_elements_text(p_filters->'tags')));
  term text := trim(regexp_replace(coalesce(p_filters->>'search', ''), '[%_]', ' ', 'g'));
  wanted_id uuid := nullif(p_filters->>'q', '')::uuid;
  rows jsonb;
BEGIN
  IF uid IS NULL OR p_user_id IS DISTINCT FROM uid THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;
  -- All filters, ordering and per-account status mirror public_questions_page.
  -- Return one JSON value (not thousands of PostgREST rows) per bounded page.
  SELECT coalesce(jsonb_agg(jsonb_build_array(s.id, s.correct) ORDER BY s.rn), '[]'::jsonb)
  INTO rows
  FROM (
    SELECT limited.*, row_number() OVER () AS rn
    FROM (
      SELECT q.id, a.correct
      FROM public.public_questions q
      LEFT JOIN public.user_answers a ON a.question_id = q.id AND a.user_id = uid AND a.bank = 'public'
      WHERE (cardinality(areas) = 0 OR q.area = ANY(areas))
        AND (cardinality(subjects) = 0 OR q.subject = ANY(subjects))
        AND (cardinality(institutions) = 0 OR q.institution_filter = ANY(institutions))
        AND (cardinality(years) = 0 OR q.ano::text = ANY(years))
        AND (cardinality(types) = 0 OR q.tipo = ANY(types))
        AND public.exam_modalidade_matches(q.modalidade,q.especialidade_prova,p_filters)
        AND (cardinality(required_tags) = 0 OR q.tag_keys @> required_tags)
        AND (wanted_id IS NULL OR q.id = wanted_id)
        AND (length(term) < 3 OR q.statement ILIKE '%' || term || '%')
        AND public.public_question_status_matches(a, p_filters)
      ORDER BY
        CASE WHEN sort = 'random' THEN md5(q.id::text || coalesce(p_filters->>'seed', '')) END,
        CASE WHEN sort = 'ano-desc' THEN q.ano END DESC NULLS LAST,
        CASE WHEN sort = 'ano-asc' THEN q.ano END ASC NULLS LAST,
        CASE WHEN sort = 'resp' THEN (a.id IS NOT NULL)::int END,
        CASE WHEN sort = 'instituicao' THEN q.institution_filter
          WHEN sort = 'area' THEN q.area WHEN sort = 'assunto' THEN q.subject END ASC NULLS LAST,
        q.created_at DESC, q.id
      LIMIT least(10000, greatest(1, coalesce(p_limit, 10000)))
      OFFSET greatest(0, coalesce(p_offset, 0))
    ) limited
  ) s;
  RETURN rows;
END;
$fn$;

REVOKE ALL ON FUNCTION public.public_question_navigation_index(uuid,jsonb,integer,integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.public_question_navigation_index(uuid,jsonb,integer,integer) TO authenticated;
CREATE OR REPLACE FUNCTION public.notebook_batch_candidates(
  p_user_id uuid, p_notebook_id uuid, p_remove boolean, p_filters jsonb
) RETURNS TABLE (
  bank text, id uuid, area text, subject text, institution text, year integer,
  difficulty text, tags text[], source text, created_at timestamptz,
  progress text, in_notebook boolean
)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $$
  WITH f AS (
    SELECT
      ARRAY(SELECT jsonb_array_elements_text(p_filters->'banks')) AS banks,
      ARRAY(SELECT jsonb_array_elements_text(p_filters->'areas')) AS areas,
      ARRAY(SELECT jsonb_array_elements_text(p_filters->'subjects')) AS subjects,
      public.public_tag_keys(ARRAY(SELECT jsonb_array_elements_text(p_filters->'subjects'))) AS subject_keys,
      ARRAY(SELECT jsonb_array_elements_text(p_filters->'institutions')) AS institutions,
      ARRAY(SELECT jsonb_array_elements_text(p_filters->'years')::int) AS years,
      ARRAY(SELECT jsonb_array_elements_text(p_filters->'difficulties')) AS difficulties,
      public.public_tag_keys(ARRAY(SELECT jsonb_array_elements_text(p_filters->'tags'))) AS tags,
      public.public_tag_keys(ARRAY(SELECT jsonb_array_elements_text(p_filters->'requiredTags'))) AS required_tags,
      ARRAY(SELECT jsonb_array_elements_text(p_filters->'types')) AS types,
      ARRAY(SELECT jsonb_array_elements_text(p_filters->'sources')) AS sources,
      ARRAY(SELECT jsonb_array_elements_text(p_filters->'statuses')) AS statuses,
      (p_filters->>'yearFrom')::integer AS year_from,
      (p_filters->>'yearTo')::integer AS year_to,
      (p_filters->>'reviewGoal')::integer AS review_goal,
      (p_filters->>'questionId')::uuid AS question_id,
      btrim(translate(coalesce(p_filters->>'search', ''), E'%_\\', '   ')) AS term
  ),
  candidates AS (
    SELECT 'public'::text AS bank, q.id, q.area, q.subject, q.institution_filter AS institution,
      q.ano AS year, NULL::text AS difficulty, q.tags, NULL::text AS source, q.created_at,
      CASE WHEN a.id IS NULL THEN 'unanswered' WHEN a.correct THEN 'right'
        WHEN a.result = 'parcial' THEN 'partial' ELSE 'wrong' END AS progress,
      i.id IS NOT NULL AS in_notebook
    FROM public.public_questions q CROSS JOIN f
    LEFT JOIN public.user_answers a ON a.user_id = (SELECT auth.uid()) AND a.bank = 'public' AND a.question_id = q.id
    LEFT JOIN public.question_notebook_items i ON i.notebook_id = p_notebook_id AND i.public_question_id = q.id
    WHERE (SELECT auth.uid()) = p_user_id
      AND (cardinality(f.banks) = 0 OR 'public' = ANY(f.banks)) AND (NOT p_remove OR i.id IS NOT NULL)
      AND (cardinality(f.areas) = 0 OR q.area = ANY(f.areas))
      AND (cardinality(f.subjects) = 0 OR q.subject = ANY(f.subjects))
      AND (cardinality(f.institutions) = 0 OR q.institution_filter = ANY(f.institutions))
      AND (cardinality(f.years) = 0 OR q.ano = ANY(f.years))
      AND (f.year_from IS NULL OR q.ano >= f.year_from) AND (f.year_to IS NULL OR q.ano <= f.year_to)
      AND cardinality(f.difficulties) = 0 AND cardinality(f.sources) = 0
      AND (cardinality(f.tags) = 0 OR q.tag_keys && f.tags)
      AND (cardinality(f.required_tags) = 0 OR q.tag_keys @> f.required_tags)
      AND (cardinality(f.types) = 0 OR q.tipo = ANY(f.types))
      AND (p_filters->>'images' IS NULL OR (cardinality(q.images) > 0) = (p_filters->>'images')::boolean)
      AND (p_filters->>'comments' IS NULL OR (btrim(coalesce(q.explanation, '')) <> '') = (p_filters->>'comments')::boolean)
      AND (f.question_id IS NULL OR q.id = f.question_id)
      AND (char_length(f.term) < 3 OR q.statement ILIKE '%' || f.term || '%')
      AND (f.review_goal IS NULL OR public.public_question_status_matches(
        a, jsonb_build_object('status', 'review', 'goal', f.review_goal)
      ))
    UNION ALL
    SELECT 'private', q.id, q.area, q.subject, q.banca, q.ano, q.difficulty, q.tags,
      q.source, q.created_at,
      CASE WHEN nullif(q.attempt, 'null'::jsonb) IS NULL THEN 'unanswered'
        WHEN q.attempt->>'correct' = 'true' THEN 'right'
        WHEN q.attempt->>'result' = 'parcial' THEN 'partial' ELSE 'wrong' END,
      i.id IS NOT NULL
    FROM public.questions q CROSS JOIN f
    LEFT JOIN public.question_notebook_items i ON i.notebook_id = p_notebook_id AND i.private_question_id = q.id
    WHERE (SELECT auth.uid()) = p_user_id AND q.user_id = p_user_id
      AND (cardinality(f.banks) = 0 OR 'private' = ANY(f.banks)) AND (NOT p_remove OR i.id IS NOT NULL)
      AND (cardinality(f.areas) = 0 OR q.area = ANY(f.areas))
      AND (cardinality(f.subject_keys) = 0 OR public.public_tag_key(q.subject) = ANY(f.subject_keys))
      AND (cardinality(f.institutions) = 0 OR q.banca = ANY(f.institutions))
      AND (cardinality(f.years) = 0 OR q.ano = ANY(f.years))
      AND (f.year_from IS NULL OR q.ano >= f.year_from) AND (f.year_to IS NULL OR q.ano <= f.year_to)
      AND (cardinality(f.difficulties) = 0 OR q.difficulty = ANY(f.difficulties))
      AND (cardinality(f.tags) = 0 OR public.public_tag_keys(q.tags) && f.tags)
      AND (cardinality(f.required_tags) = 0 OR public.public_tag_keys(q.tags) @> f.required_tags)
      AND (cardinality(f.sources) = 0 OR q.source = ANY(f.sources))
      AND (cardinality(f.types) = 0 OR public.notebook_batch_private_type(q.options, coalesce(q.answer, '')) = ANY(f.types))
      AND (p_filters->>'images' IS NULL OR (cardinality(q.images) > 0) = (p_filters->>'images')::boolean)
      AND (p_filters->>'comments' IS NULL OR (btrim(coalesce(q.explanation, '')) <> '') = (p_filters->>'comments')::boolean)
      AND (f.question_id IS NULL OR q.id = f.question_id)
      AND (char_length(f.term) < 3 OR q.statement ILIKE '%' || f.term || '%')
      AND f.review_goal IS NULL
  )
  SELECT c.* FROM candidates c CROSS JOIN f
  WHERE cardinality(f.statuses) = 0 OR c.progress = ANY(f.statuses)
    OR ('answered' = ANY(f.statuses) AND c.progress <> 'unanswered')
    OR ('incorrect' = ANY(f.statuses) AND c.progress IN ('wrong', 'partial'))
$$;

DROP FUNCTION public.public_incidence_rank(text,integer,text,text,text,integer,integer),public.public_incidence_tags(text,text,text,integer,text,text,text,integer,integer),public.public_incidence_options(text,integer,text);
DROP FUNCTION incidence_internal.cached(jsonb);
DROP FUNCTION incidence_internal.compute(jsonb);
DROP FUNCTION incidence_internal.matches(public.public_questions,jsonb);
DROP FUNCTION incidence_internal.scope(text,integer,text,text,text);
DROP FUNCTION public.public_question_origins(public.public_questions);
DROP FUNCTION public.proof_origin_tokens(text);
DROP TABLE incidence_internal.cache;
DROP SCHEMA incidence_internal;
NOTIFY pgrst, 'reload schema';
COMMIT;