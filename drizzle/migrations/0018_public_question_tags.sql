-- Keep readable labels separate from the keys used for equality, containment and search.
CREATE FUNCTION public.clean_public_tag(label text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT SET search_path = ''
AS $$
  SELECT btrim(regexp_replace(normalize(label, NFC),
    U&'[\0009-\000D\0020\00A0\1680\2000-\200A\2028\2029\202F\205F\3000\FEFF]+', ' ', 'g'))
$$;

CREATE FUNCTION public.public_tag_key(label text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT SET search_path = ''
AS $$
  SELECT lower(regexp_replace(normalize(public.clean_public_tag(label), NFD),
    U&'[\0300-\036f]', '', 'g') COLLATE "C")
$$;

CREATE FUNCTION public.public_tag_keys(labels text[]) RETURNS text[]
LANGUAGE sql IMMUTABLE STRICT SET search_path = ''
AS $$
  SELECT ARRAY(SELECT public.public_tag_key(label) FROM unnest(labels) WITH ORDINALITY AS u(label, ordinal)
    ORDER BY ordinal)
$$;

ALTER TABLE public.public_questions
  ADD COLUMN tags text[] NOT NULL DEFAULT '{}',
  ADD COLUMN tag_keys text[] GENERATED ALWAYS AS (public.public_tag_keys(tags)) STORED NOT NULL;
CREATE INDEX public_questions_tag_keys_idx ON public.public_questions USING gin (tag_keys);

CREATE FUNCTION public.normalize_public_question_tags() RETURNS trigger
LANGUAGE plpgsql SET search_path = ''
AS $$
DECLARE
  label text;
  cleaned text[] := '{}';
  keys text[] := '{}';
  key text;
BEGIN
  IF NEW.tags IS NULL THEN
    RAISE EXCEPTION 'Informe uma lista de tags.' USING ERRCODE = '23502';
  END IF;
  FOREACH label IN ARRAY NEW.tags LOOP
    label := public.clean_public_tag(label);
    key := public.public_tag_key(label);
    IF key IS NULL OR key = '' OR char_length(label) > 40 THEN
      RAISE EXCEPTION 'Cada tag deve ter de 1 a 40 caracteres.' USING ERRCODE = '23514';
    END IF;
    IF NOT (key = ANY(keys)) THEN
      cleaned := array_append(cleaned, label);
      keys := array_append(keys, key);
      IF cardinality(cleaned) > 10 THEN
        RAISE EXCEPTION 'Use até 10 tags por questão.' USING ERRCODE = '23514';
      END IF;
    END IF;
  END LOOP;
  NEW.tags := cleaned;
  RETURN NEW;
END
$$;

CREATE TRIGGER public_question_normalize_tags
BEFORE INSERT OR UPDATE OF tags ON public.public_questions
FOR EACH ROW EXECUTE FUNCTION public.normalize_public_question_tags();

CREATE FUNCTION public.search_public_tags(p_search text DEFAULT '', p_limit integer DEFAULT 12)
RETURNS TABLE (label text, key text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $$
  WITH term AS (SELECT public.public_tag_key(coalesce(p_search, '')) AS key)
  SELECT min(t.label COLLATE "C"), t.key
  FROM public.public_questions q
  CROSS JOIN LATERAL unnest(q.tags, q.tag_keys) AS t(label, key)
  CROSS JOIN term
  WHERE (SELECT auth.uid()) IS NOT NULL
    AND strpos(t.key, term.key) > 0
  GROUP BY t.key, term.key
  ORDER BY bool_or(starts_with(t.key, term.key)) DESC, t.key
  LIMIT greatest(0, least(coalesce(p_limit, 12), 20))
$$;

CREATE FUNCTION public.public_question_status_matches(a public.user_answers, f jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = ''
AS $$
  SELECT CASE coalesce(f->>'status', 'Todas')
    WHEN 'Todas' THEN true
    WHEN 'Respondidas' THEN a.id IS NOT NULL
    WHEN 'Não respondidas' THEN a.id IS NULL
    WHEN 'Acertadas' THEN a.correct
    WHEN 'Erradas' THEN a.correct = false
    WHEN 'review' THEN a.id IS NOT NULL AND (
      CASE WHEN a.detail ? 'streak'
        THEN (a.detail->>'streak')::int < greatest(1, least(5, coalesce((f->>'goal')::int, 1)))
        ELSE NOT a.correct
      END)
    ELSE false
  END
$$;

REVOKE EXECUTE ON FUNCTION public.normalize_public_question_tags() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION
  public.clean_public_tag(text), public.public_tag_key(text), public.public_tag_keys(text[]),
  public.search_public_tags(text, integer), public.public_question_status_matches(public.user_answers, jsonb)
FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION
  public.clean_public_tag(text), public.public_tag_key(text), public.public_tag_keys(text[]),
  public.search_public_tags(text, integer), public.public_question_status_matches(public.user_answers, jsonb)
TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.public_questions_page(
  p_filters jsonb DEFAULT '{}', p_offset integer DEFAULT 0, p_limit integer DEFAULT 25
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = public
AS $$
DECLARE
  uid uuid := (SELECT auth.uid());
  sort text := coalesce(p_filters->>'sort', 'padrao');
  required_tags text[] := public.public_tag_keys(ARRAY(SELECT jsonb_array_elements_text(p_filters->'tags')));
  total bigint;
  rows jsonb;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;

  SELECT count(*) INTO total
  FROM public.public_questions q
  LEFT JOIN public.user_answers a ON a.question_id = q.id AND a.user_id = uid AND a.bank = 'public'
  WHERE (cardinality(required_tags) = 0 OR q.tag_keys @> required_tags)
    AND public.scale_question_matches(q, p_filters)
    AND public.public_question_status_matches(a, p_filters);

  SELECT coalesce(jsonb_agg(to_jsonb(s) ORDER BY s.rn), '[]') INTO rows
  FROM (
    SELECT limited.*, row_number() OVER () AS rn
    FROM (
      SELECT q.*, to_jsonb(a) AS saved_attempt
      FROM public.public_questions q
      LEFT JOIN public.user_answers a ON a.question_id = q.id AND a.user_id = uid AND a.bank = 'public'
      WHERE (cardinality(required_tags) = 0 OR q.tag_keys @> required_tags)
        AND public.scale_question_matches(q, p_filters)
        AND public.public_question_status_matches(a, p_filters)
      ORDER BY CASE WHEN sort = 'random' THEN md5(q.id::text || coalesce(p_filters->>'seed', '')) END,
        CASE WHEN sort = 'ano-desc' THEN q.ano END DESC NULLS LAST,
        CASE WHEN sort = 'ano-asc' THEN q.ano END ASC NULLS LAST,
        CASE WHEN sort = 'resp' THEN (a.id IS NOT NULL)::int END,
        CASE WHEN sort = 'instituicao' THEN coalesce(q.instituicao, q.banca)
          WHEN sort = 'area' THEN q.area WHEN sort = 'assunto' THEN q.subject END ASC NULLS LAST,
        q.created_at DESC, q.id
      LIMIT least(25, greatest(1, p_limit)) OFFSET greatest(0, p_offset)
    ) limited
  ) s;
  RETURN jsonb_build_object('total', total, 'rows', rows);
END
$$;

CREATE OR REPLACE FUNCTION public.simulado_pick_ids(
  p_filters jsonb DEFAULT '{}', p_n integer DEFAULT 30, p_unanswered boolean DEFAULT false
) RETURNS uuid[] LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path = public
AS $$
  SELECT coalesce(array_agg(s.id), '{}'::uuid[])
  FROM (
    SELECT q.id
    FROM public.public_questions q
    CROSS JOIN (SELECT public.public_tag_keys(ARRAY(SELECT jsonb_array_elements_text(p_filters->'tags'))) AS tags) f
    LEFT JOIN public.user_answers a
      ON a.question_id = q.id AND a.user_id = (SELECT auth.uid()) AND a.bank = 'public'
    WHERE (SELECT auth.uid()) IS NOT NULL
      AND (cardinality(f.tags) = 0 OR q.tag_keys @> f.tags)
      AND public.scale_question_matches(q, p_filters)
      AND public.public_question_status_matches(a, p_filters)
      AND (NOT p_unanswered OR a.id IS NULL)
    ORDER BY random()
    LIMIT least(200, greatest(1, p_n))
  ) s
$$;
