-- Original production function, captured read-only before migration 0088. Recheck before deployment if production changed.
BEGIN;
SET LOCAL lock_timeout='5s';
CREATE OR REPLACE FUNCTION public.public_question_navigation_index(p_user_id uuid, p_filters jsonb DEFAULT '{}'::jsonb, p_offset integer DEFAULT 0, p_limit integer DEFAULT 10000)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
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
        AND (cardinality(subjects) = 0 OR q.subject = ANY(subjects) OR EXISTS (SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_filters->'area_subject_pairs')='array' THEN CASE WHEN jsonb_array_length(p_filters->'area_subject_pairs')<=100 THEN p_filters->'area_subject_pairs' ELSE '[]'::jsonb END ELSE '[]'::jsonb END) p WHERE p->>'area'=q.area AND p->>'subject'=q.subject))
        AND (cardinality(institutions) = 0 OR q.institution_filter = ANY(institutions))
        AND (cardinality(years) = 0 OR q.ano::text = ANY(years))
        AND (cardinality(types) = 0 OR q.tipo = ANY(types))
        AND public.exam_modalidade_matches(q.modalidade,q.especialidade_prova,p_filters)
        AND (coalesce(p_filters->>'origem','')='' OR p_filters->>'origem'=ANY(public.public_question_origins(q)))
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
$function$;
NOTIFY pgrst,'reload schema';
COMMIT;
