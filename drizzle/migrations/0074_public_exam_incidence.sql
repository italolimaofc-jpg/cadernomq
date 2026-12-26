BEGIN;
-- Read-only aggregate capability with a bounded, private revision-keyed cache.
CREATE SCHEMA IF NOT EXISTS incidence_internal;
REVOKE ALL ON SCHEMA incidence_internal FROM PUBLIC, anon, authenticated, service_role;
CREATE TABLE incidence_internal.cache (
  key text PRIMARY KEY, scope jsonb NOT NULL, generation uuid NOT NULL, revision bigint NOT NULL,
  payload jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE incidence_internal.cache ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON incidence_internal.cache FROM PUBLIC, anon, authenticated, service_role;

-- Exact origin tokens preserve multi-source questions without counting a question twice.
CREATE FUNCTION public.proof_origin_tokens(source text) RETURNS text[]
LANGUAGE sql IMMUTABLE SET search_path='' AS $$
  SELECT coalesce(array_agg(DISTINCT btrim(part) ORDER BY btrim(part)) FILTER (WHERE btrim(part)<>''),'{}'::text[])
  FROM regexp_split_to_table(coalesce(source,''),';') part;
$$;
CREATE FUNCTION public.public_question_origins(q public.public_questions) RETURNS text[]
LANGUAGE sql IMMUTABLE SET search_path='' AS $$ SELECT public.proof_origin_tokens(q.instituicao_original) $$;
REVOKE EXECUTE ON FUNCTION public.proof_origin_tokens(text),public.public_question_origins(public.public_questions) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.proof_origin_tokens(text),public.public_question_origins(public.public_questions) TO authenticated,service_role;

-- Central scope used by rankings, detail and proof-specific navigation. No private questions.
CREATE FUNCTION incidence_internal.scope(p_instituicao text,p_ano integer,p_modalidade text,p_origem text,p_area text) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
BEGIN
  IF length(coalesce(p_instituicao,''))>300 OR length(coalesce(p_modalidade,''))>300 OR length(coalesce(p_origem,''))>600 OR length(coalesce(p_area,''))>300 OR (p_ano IS NOT NULL AND p_ano NOT BETWEEN 1900 AND 2200) THEN RAISE invalid_parameter_value; END IF;
  IF nullif(p_origem,'') IS NOT NULL AND (nullif(p_instituicao,'') IS NULL OR p_ano IS NULL) THEN RAISE invalid_parameter_value; END IF;
  IF nullif(p_modalidade,'') IS NOT NULL AND p_modalidade NOT IN ('acesso_direto','r_mais','revalida','graduacao','titulo_especialista','nao_identificada') AND p_modalidade NOT LIKE 'r_mais:_%' THEN RAISE invalid_parameter_value; END IF;
  RETURN jsonb_build_object('instituicao',nullif(p_instituicao,''),'ano',p_ano,'modalidade',nullif(p_modalidade,''),'origem',nullif(p_origem,''),'area',nullif(p_area,''));
END $$;

CREATE FUNCTION incidence_internal.matches(q public.public_questions,s jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT (s->>'instituicao' IS NULL OR q.institution_filter=s->>'instituicao')
 AND (s->>'ano' IS NULL OR q.ano=(s->>'ano')::integer)
 AND (s->>'modalidade' IS NULL OR public.exam_modalidade_matches(q.modalidade,q.especialidade_prova,jsonb_build_object('modalidade',jsonb_build_array(s->>'modalidade'))))
 AND (s->>'area' IS NULL OR q.area=s->>'area')
 AND (s->>'origem' IS NULL OR s->>'origem'=ANY(public.public_question_origins(q)))
$$;

CREATE FUNCTION incidence_internal.compute(s jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
  IF s->>'kind'='tags' THEN
    WITH base AS MATERIALIZED (SELECT q.id,q.tags,q.tag_keys FROM public.public_questions q WHERE incidence_internal.matches(q,s) AND q.area=s->>'subject_area' AND q.subject=s->>'subject'),
    tags AS (SELECT t.key,min(t.label COLLATE "C") label,count(DISTINCT b.id)::int total FROM base b CROSS JOIN LATERAL unnest(b.tags,b.tag_keys) t(label,key) WHERE nullif(t.key,'') IS NOT NULL GROUP BY t.key)
    SELECT jsonb_build_object('total',(SELECT count(*)::int FROM base),'tags',coalesce(jsonb_agg(jsonb_build_object('tag',label,'key',key,'total',total) ORDER BY total DESC,label COLLATE "C"),'[]'::jsonb)) INTO result FROM tags;
  ELSIF s->>'kind'='options' THEN
    WITH base AS MATERIALIZED (SELECT q.institution_filter instituicao,q.ano,q.modalidade,q.especialidade_prova,q.instituicao_original FROM public.public_questions q WHERE s->>'instituicao' IS NULL OR q.institution_filter=s->>'instituicao'),
    season AS MATERIALIZED (SELECT * FROM base WHERE s->>'ano' IS NULL OR ano=(s->>'ano')::integer),
    selected AS MATERIALIZED (SELECT * FROM season WHERE s->>'modalidade' IS NULL OR public.exam_modalidade_matches(modalidade,especialidade_prova,jsonb_build_object('modalidade',jsonb_build_array(s->>'modalidade')))),
    origins AS (SELECT DISTINCT origin FROM selected CROSS JOIN LATERAL unnest(public.proof_origin_tokens(instituicao_original)) origin WHERE s->>'instituicao' IS NOT NULL AND s->>'ano' IS NOT NULL AND length(origin)<=600 AND origin ~ '[0-9]{4}' AND public.public_tag_key(origin)<>public.public_tag_key(instituicao)),
    modes AS (SELECT DISTINCT coalesce(modalidade,'nao_identificada') token FROM season UNION SELECT DISTINCT 'r_mais:'||especialidade_prova FROM season WHERE modalidade='r_mais' AND especialidade_prova IS NOT NULL)
    SELECT jsonb_build_object('years',coalesce((SELECT jsonb_agg(ano ORDER BY ano DESC) FROM (SELECT DISTINCT ano FROM base WHERE ano IS NOT NULL) y),'[]'::jsonb),'modalities',coalesce((SELECT jsonb_agg(token ORDER BY token) FROM modes),'[]'::jsonb),'origins',coalesce((SELECT jsonb_agg(origin ORDER BY origin) FROM origins),'[]'::jsonb)) INTO result;
  ELSE
    WITH base AS MATERIALIZED (SELECT q.id,q.area,q.subject,q.tags,q.tag_keys FROM public.public_questions q WHERE incidence_internal.matches(q,s)),
    totals AS (SELECT area,subject,count(*)::int total FROM base WHERE nullif(btrim(area),'') IS NOT NULL AND nullif(btrim(subject),'') IS NOT NULL GROUP BY area,subject),
    tag_counts AS (SELECT b.area,b.subject,t.key,min(t.label COLLATE "C") label,count(DISTINCT b.id)::int total FROM base b CROSS JOIN LATERAL unnest(b.tags,b.tag_keys) t(label,key) WHERE nullif(t.key,'') IS NOT NULL GROUP BY b.area,b.subject,t.key),
    ranked AS (SELECT *,dense_rank() OVER(PARTITION BY area,subject ORDER BY total DESC) position FROM tag_counts),
    best AS (SELECT area,subject,min(label COLLATE "C") label,max(total) total,count(*)::int ties FROM ranked WHERE position=1 GROUP BY area,subject)
    SELECT jsonb_build_object('total',(SELECT count(*)::int FROM base),'tagged',(SELECT count(*)::int FROM base WHERE cardinality(tags)>0),'classified',coalesce(sum(t.total),0),'subjects',count(*)::int,'rows',coalesce(jsonb_agg(jsonb_build_object('area',t.area,'subject',t.subject,'total',t.total,'topTag',b.label,'tagTotal',b.total,'ties',coalesce(b.ties,0)) ORDER BY t.total DESC,t.area COLLATE "C",t.subject COLLATE "C"),'[]'::jsonb)) INTO result FROM totals t LEFT JOIN best b USING(area,subject);
  END IF;
  RETURN result;
END $$;

CREATE FUNCTION incidence_internal.cached(s jsonb) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE g uuid; r bigint; k text; found_payload jsonb; fresh jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE insufficient_privilege; END IF;
  SELECT generation,revision INTO STRICT g,r FROM public.public_catalog_revision WHERE singleton;
  k:=md5(s::text||'/'||g::text||'/'||r::text);
  SELECT payload INTO found_payload FROM incidence_internal.cache WHERE key=k AND scope=s AND generation=g AND revision=r;
  IF found_payload IS NOT NULL THEN RETURN found_payload||jsonb_build_object('revision',r::text,'generation',g::text); END IF;
  -- Serialize cache misses, never repeatedly aggregate on each browser request.
  IF NOT pg_try_advisory_xact_lock(740074::bigint) THEN RAISE EXCEPTION 'INCIDENCE_BUSY' USING ERRCODE='55P03'; END IF;
  SELECT payload INTO found_payload FROM incidence_internal.cache WHERE key=k AND scope=s AND generation=g AND revision=r;
  IF found_payload IS NOT NULL THEN RETURN found_payload||jsonb_build_object('revision',r::text,'generation',g::text); END IF;
  fresh:=incidence_internal.compute(s);
  -- Import may commit while aggregating. Discard stale cache rather than silently reuse it.
  IF NOT EXISTS(SELECT 1 FROM public.public_catalog_revision WHERE singleton AND generation=g AND revision=r) THEN RAISE EXCEPTION 'INCIDENCE_CHANGED' USING ERRCODE='40001'; END IF;
  DELETE FROM incidence_internal.cache WHERE generation<>g OR revision<>r;
  DELETE FROM incidence_internal.cache WHERE key IN (SELECT c.key FROM incidence_internal.cache c ORDER BY created_at DESC,c.key OFFSET 63);
  INSERT INTO incidence_internal.cache(key,scope,generation,revision,payload) VALUES(k,s,g,r,fresh) ON CONFLICT(key) DO NOTHING;
  RETURN fresh||jsonb_build_object('revision',r::text,'generation',g::text);
END $$;

CREATE FUNCTION public.public_incidence_rank(p_instituicao text DEFAULT NULL,p_ano integer DEFAULT NULL,p_modalidade text DEFAULT NULL,p_origem text DEFAULT NULL,p_area text DEFAULT NULL,p_offset integer DEFAULT 0,p_limit integer DEFAULT 6) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE payload jsonb; rows jsonb;
BEGIN
 IF auth.uid() IS NULL THEN RAISE insufficient_privilege; END IF;
 payload:=incidence_internal.cached(incidence_internal.scope(p_instituicao,p_ano,p_modalidade,p_origem,p_area)||jsonb_build_object('kind','rank'));
 SELECT coalesce(jsonb_agg(x.value ORDER BY x.ordinality),'[]'::jsonb) INTO rows FROM (SELECT value,ordinality FROM jsonb_array_elements(payload->'rows') WITH ORDINALITY WHERE ordinality>greatest(0,coalesce(p_offset,0)) ORDER BY ordinality LIMIT least(50,greatest(1,coalesce(p_limit,6)))) x;
 RETURN (payload-'rows')||jsonb_build_object('rows',rows);
END $$;
CREATE FUNCTION public.public_incidence_tags(p_subject_area text,p_subject text,p_instituicao text DEFAULT NULL,p_ano integer DEFAULT NULL,p_modalidade text DEFAULT NULL,p_origem text DEFAULT NULL,p_area text DEFAULT NULL,p_offset integer DEFAULT 0,p_limit integer DEFAULT 6) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE payload jsonb; rows jsonb;
BEGIN
 IF auth.uid() IS NULL THEN RAISE insufficient_privilege; END IF;
 IF nullif(p_subject_area,'') IS NULL OR nullif(p_subject,'') IS NULL OR length(p_subject_area)>300 OR length(p_subject)>600 THEN RAISE invalid_parameter_value; END IF;
 payload:=incidence_internal.cached(incidence_internal.scope(p_instituicao,p_ano,p_modalidade,p_origem,p_area)||jsonb_build_object('kind','tags','subject_area',p_subject_area,'subject',p_subject));
 SELECT coalesce(jsonb_agg(x.value ORDER BY x.ordinality),'[]'::jsonb) INTO rows FROM (SELECT value,ordinality FROM jsonb_array_elements(payload->'tags') WITH ORDINALITY WHERE ordinality>greatest(0,coalesce(p_offset,0)) ORDER BY ordinality LIMIT least(50,greatest(1,coalesce(p_limit,6)))) x;
 RETURN (payload-'tags')||jsonb_build_object('tagCount',jsonb_array_length(payload->'tags'),'tags',rows);
END $$;
CREATE FUNCTION public.public_incidence_options(p_instituicao text,p_ano integer DEFAULT NULL,p_modalidade text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF auth.uid() IS NULL THEN RAISE insufficient_privilege; END IF;
 IF nullif(p_instituicao,'') IS NULL THEN RAISE invalid_parameter_value; END IF;
 RETURN incidence_internal.cached(incidence_internal.scope(p_instituicao,p_ano,p_modalidade,NULL,NULL)||jsonb_build_object('kind','options'));
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA incidence_internal FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.public_incidence_rank(text,integer,text,text,text,integer,integer),public.public_incidence_tags(text,text,text,integer,text,text,text,integer,integer),public.public_incidence_options(text,integer,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.public_incidence_rank(text,integer,text,text,text,integer,integer),public.public_incidence_tags(text,text,text,integer,text,text,text,integer,integer),public.public_incidence_options(text,integer,text) TO authenticated;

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
 AND (coalesce(f->>'origem','')='' OR f->>'origem'=ANY(public.public_question_origins(q)))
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
$$;


NOTIFY pgrst, 'reload schema';
COMMIT;
