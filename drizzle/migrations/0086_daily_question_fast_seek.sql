-- Choose a daily question by indexed deterministic UUID seeks, not a bank-wide JSON sort.
-- Keep the exact source eligibility and the existing public snapshot/response RPCs.
BEGIN;
SET LOCAL lock_timeout='5s';
-- Copy the previous body under a private name; retain the OID of the original
-- so cached PL/pgSQL invocations (get_daily_question) continue using it.
DO $copy$
BEGIN
 EXECUTE replace(pg_get_functiondef('public._daily_question_candidate(date,uuid)'::regprocedure),
   'FUNCTION public._daily_question_candidate(', 'FUNCTION public._daily_question_candidate_legacy(');
END $copy$;
REVOKE ALL ON FUNCTION public._daily_question_candidate_legacy(date,uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public._daily_question_row(p_day date, p_question_id uuid)
RETURNS public.daily_questions
LANGUAGE sql STABLE SET search_path = ''
AS $$
  SELECT p_day, q.id, q.area, q.subject, q.statement, q.options,
         opt.texts, q.answer, q.explanation
  FROM public.public_questions AS q
  CROSS JOIN LATERAL (
    SELECT jsonb_agg(o.value->>'text' ORDER BY o.n) AS texts,
           count(*) AS n_opts,
           bool_and(o.value->>'letter' = chr(64 + o.n::integer)
             AND coalesce(length(btrim(o.value->>'text')) BETWEEN 1 AND 450, false)
             AND coalesce(o.value->>'text', '') !~* '(\[imagem\]|\[ilegível\]|<img|!\[)') AS is_valid,
           bool_or(o.value->>'letter' = q.answer) AS has_answer
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(q.options) = 'array' THEN q.options ELSE '[]'::jsonb END)
      WITH ORDINALITY AS o(value, n)
  ) AS opt
  WHERE q.tipo = 'fechada' AND q.id = p_question_id
    AND length(btrim(q.statement)) BETWEEN 10 AND 1000
    AND q.statement !~* '(\[imagem\]|\[ilegível\]|<img|!\[)'
    AND cardinality(q.images) = 0
    AND length(btrim(q.explanation)) BETWEEN 1 AND 30000
    AND opt.n_opts BETWEEN 2 AND 7 AND opt.is_valid AND opt.has_answer
    AND NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(q.options) = 'array' THEN q.options ELSE '[]'::jsonb END) AS entry(value)
      WHERE jsonb_typeof(entry.value) <> 'object'
         OR jsonb_typeof(entry.value->'text') IS DISTINCT FROM 'string'
         OR jsonb_typeof(entry.value->'letter') IS DISTINCT FROM 'string'
    )
    AND q.answer ~ '^[A-G]$'
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public._daily_question_row(date,uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public._daily_question_candidate(p_day date,p_question_id uuid DEFAULT NULL)
RETURNS public.daily_questions LANGUAGE plpgsql STABLE SET search_path='' AS $fn$
DECLARE
  pivot uuid := md5(p_day::text)::uuid;
  candidate public.daily_questions;
  old_day date;
  repeated_area boolean;
  batch integer;
  selected record;
BEGIN
  IF p_question_id IS NOT NULL THEN
    RETURN public._daily_question_row(p_day,p_question_id);
  END IF;
  -- Both halves use the primary-key index. The small materialized ID set is visited in
  -- deterministic day-dependent order, with preference for unseen questions and areas.
  -- Widen only when necessary. The exact old search is a last resort for sparse catalogs.
  FOREACH batch IN ARRAY ARRAY[128,1024,8192] LOOP
    WITH candidates AS MATERIALIZED (
      (SELECT id,0 segment FROM public.public_questions WHERE id>=pivot ORDER BY id LIMIT batch)
      UNION ALL
      (SELECT id,1 segment FROM public.public_questions WHERE id<pivot ORDER BY id LIMIT batch)
    ), eligible AS MATERIALIZED (
      SELECT c.segment, r.*, (
        SELECT max(d.day) FROM public.daily_questions d WHERE d.question_id=r.question_id AND d.day<p_day
      ) last_seen, EXISTS(
        SELECT 1 FROM public.daily_questions d WHERE d.day BETWEEN p_day-3 AND p_day-1 AND d.area=r.area
      ) repeats_area
      FROM candidates c CROSS JOIN LATERAL public._daily_question_row(p_day,c.id) r
      WHERE r.question_id IS NOT NULL
    )
    SELECT ROW(e.day,e.question_id,e.area,e.subject,e.statement,e.source_options,e.options,e.correct,e.explanation)::public.daily_questions AS row,
           e.last_seen,e.repeats_area
      INTO selected
      FROM eligible e
      ORDER BY e.last_seen IS NOT NULL AND e.last_seen>=p_day-90,e.repeats_area,e.last_seen ASC NULLS FIRST,e.segment,e.question_id
      LIMIT 1;
    candidate:=selected.row; old_day:=selected.last_seen; repeated_area:=selected.repeats_area;
    EXIT WHEN candidate.question_id IS NOT NULL AND old_day IS NULL AND NOT repeated_area;
    -- If a non-repeated question is available after widening, do not scan the catalog merely
    -- to find a different area. Rare catalogs with no valid sample use the exact legacy path.
    EXIT WHEN batch>=1024 AND candidate.question_id IS NOT NULL AND (old_day IS NULL OR old_day<p_day-90);
  END LOOP;
  IF candidate.question_id IS NOT NULL THEN RETURN candidate; END IF;
  RETURN public._daily_question_candidate_legacy(p_day,NULL);
END $fn$;
REVOKE ALL ON FUNCTION public._daily_question_candidate(date,uuid) FROM PUBLIC,anon,authenticated,service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
