-- Exact supplemental taxonomy pairs for public notebook candidates only.
BEGIN;
SET LOCAL lock_timeout='5s';
DO $guard$
BEGIN
 IF encode(sha256(convert_to(replace(pg_get_functiondef('public.notebook_batch_candidates(uuid,uuid,boolean,jsonb)'::regprocedure),chr(13),''),'UTF8')),'hex') <> 'd0743f9769a16afbd6c34e6dcabaa222d99efee4744b37ecfcbb346bc5d93d7a'
 THEN RAISE EXCEPTION 'Existing notebook filter differs from homologated base'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.notebook_batch_candidates(p_user_id uuid, p_notebook_id uuid, p_remove boolean, p_filters jsonb)
 RETURNS TABLE(bank text, id uuid, area text, subject text, institution text, year integer, difficulty text, tags text[], source text, created_at timestamp with time zone, progress text, in_notebook boolean)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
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
      AND (cardinality(f.subjects) = 0 OR q.subject = ANY(f.subjects) OR EXISTS (SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_filters->'area_subject_pairs')='array' THEN CASE WHEN jsonb_array_length(p_filters->'area_subject_pairs')<=100 THEN p_filters->'area_subject_pairs' ELSE '[]'::jsonb END ELSE '[]'::jsonb END) p WHERE p->>'area'=q.area AND p->>'subject'=q.subject))
      AND (cardinality(f.institutions) = 0 OR q.institution_filter = ANY(f.institutions))
      AND public.exam_modalidade_matches(q.modalidade,q.especialidade_prova,p_filters)
      AND (coalesce(p_filters->>'origem','')='' OR p_filters->>'origem'=ANY(public.public_question_origins(q)))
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
      AND coalesce(p_filters->>'origem','')='' AND coalesce(jsonb_array_length(p_filters->'modalidade'),0)=0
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
$function$;

NOTIFY pgrst, 'reload schema';
COMMIT;
