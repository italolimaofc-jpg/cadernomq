-- A receipt and its changes commit together, so retries can report the original result.
CREATE TABLE public.notebook_batch_receipts (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  operation_id uuid NOT NULL,
  result jsonb NOT NULL,
  PRIMARY KEY (user_id, operation_id)
);
ALTER TABLE public.notebook_batch_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.notebook_batch_receipts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.notebook_batch_receipts TO authenticated;
CREATE POLICY notebook_batch_receipts_read ON public.notebook_batch_receipts
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
CREATE POLICY notebook_batch_receipts_insert ON public.notebook_batch_receipts
  FOR INSERT TO authenticated WITH CHECK (user_id = (SELECT auth.uid()));

CREATE FUNCTION public.notebook_batch_check(p_user_id uuid, p_notebook_id uuid, p_remove boolean)
RETURNS void LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL OR p_user_id IS DISTINCT FROM auth.uid()
    OR p_remove IS NULL OR (p_remove AND p_notebook_id IS NULL)
    OR (p_notebook_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.question_notebooks n WHERE n.id = p_notebook_id AND n.user_id = p_user_id
    )) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Caderno indisponível.';
  END IF;
END;
$$;

-- Equivalent to questionType() for the legacy Meu Banco rows.
CREATE FUNCTION public.notebook_batch_private_type(p_options jsonb, p_answer text)
RETURNS text LANGUAGE sql IMMUTABLE STRICT SET search_path = ''
AS $$
  SELECT CASE
    WHEN jsonb_typeof(p_options) <> 'array' THEN 'discursiva'
    WHEN jsonb_array_length(p_options) < 2 THEN 'discursiva'
    WHEN upper(btrim(p_answer)) ~ '^[VF]+$'
      AND char_length(btrim(p_answer)) = jsonb_array_length(p_options)
      AND NOT EXISTS (
        SELECT 1 FROM jsonb_array_elements(p_options) AS opt
        WHERE coalesce(opt->>'letter', '') !~ '^[0-9]+$'
      ) THEN 'verdadeiro_falso'
    WHEN (
      SELECT string_agg(upper(opt->>'letter'), '' ORDER BY upper(opt->>'letter') COLLATE "C")
      FROM jsonb_array_elements(p_options) AS opt
    ) IN ('FV', 'CE') THEN 'certo_errado'
    ELSE 'fechada'
  END
$$;

-- The RLS policies remain in effect for both banks, progress and notebook links.
CREATE FUNCTION public.notebook_batch_candidates(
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

CREATE FUNCTION public.notebook_batch_facets(
  p_user_id uuid, p_notebook_id uuid, p_remove boolean, p_banks jsonb
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = ''
AS $$
BEGIN
  PERFORM public.notebook_batch_check(p_user_id, p_notebook_id, p_remove);
  RETURN (
    WITH candidates AS MATERIALIZED (
      SELECT * FROM public.notebook_batch_candidates(
        p_user_id, p_notebook_id, p_remove, jsonb_build_object('banks', p_banks)
      )
    )
    SELECT jsonb_build_object(
      'areas', ARRAY(SELECT DISTINCT area FROM candidates WHERE area <> '' ORDER BY area),
      'subjects', coalesce((
        SELECT jsonb_agg(to_jsonb(s) ORDER BY s.area, s.subject)
        FROM (SELECT DISTINCT area, subject FROM candidates WHERE subject <> '') s
      ), '[]'::jsonb),
      'institutions', ARRAY(SELECT DISTINCT institution FROM candidates WHERE institution <> '' ORDER BY institution),
      'years', ARRAY(SELECT DISTINCT year FROM candidates WHERE year IS NOT NULL ORDER BY year DESC),
      'difficulties', ARRAY(SELECT DISTINCT difficulty FROM candidates WHERE difficulty <> '' ORDER BY difficulty),
      'tags', ARRAY(
        SELECT min(label) AS label FROM candidates c CROSS JOIN LATERAL unnest(c.tags) AS t(label)
        WHERE btrim(label) <> '' GROUP BY public.public_tag_key(label) ORDER BY min(label)
      ),
      'sources', ARRAY(SELECT DISTINCT source FROM candidates WHERE source <> '' ORDER BY source)
    )
  );
END;
$$;

CREATE FUNCTION public.notebook_batch_plan(
  p_user_id uuid, p_notebook_id uuid, p_remove boolean, p_filters jsonb, p_selection jsonb
) RETURNS TABLE (
  bank text, id uuid, area text, subject text, institution text, year integer, source text,
  progress text, in_notebook boolean, sort_position bigint, selected boolean
)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $$
  WITH keys AS (
    SELECT DISTINCT jsonb_array_elements_text(p_selection->'keys') AS key
  ), ranked AS (
    SELECT c.*, k.key IS NOT NULL AS listed,
      row_number() OVER (ORDER BY
        CASE p_selection->>'priority'
          WHEN 'unanswered' THEN (c.progress <> 'unanswered')::int
          WHEN 'incorrect' THEN (c.progress NOT IN ('wrong', 'partial'))::int
          WHEN 'both' THEN CASE WHEN c.progress = 'unanswered' THEN 0
            WHEN c.progress IN ('wrong', 'partial') THEN 1 ELSE 2 END
          ELSE 0
        END,
        CASE WHEN p_selection->>'mode' = 'random' THEN md5(c.bank || c.id::text || coalesce(p_selection->>'seed', '')) END,
        c.created_at DESC, c.bank, c.id
      ) AS sort_position
    FROM public.notebook_batch_candidates(p_user_id, p_notebook_id, p_remove, p_filters) c
    LEFT JOIN keys k ON k.key = c.bank || ':' || c.id::text
  )
  SELECT r.bank, r.id, r.area, r.subject, r.institution, r.year, r.source, r.progress,
    r.in_notebook, r.sort_position,
    CASE p_selection->>'mode'
      WHEN 'all' THEN NOT r.listed
      WHEN 'manual' THEN r.listed
      WHEN 'quantity' THEN r.sort_position <= greatest(0, coalesce((p_selection->>'quantity')::integer, 0))
      WHEN 'random' THEN r.sort_position <= greatest(0, coalesce((p_selection->>'quantity')::integer, 0))
      ELSE false
    END
  FROM ranked r
$$;

-- The fingerprint covers the actual selected identities and membership in the destination.
CREATE FUNCTION public.notebook_batch_token(p_keys text[])
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = ''
AS $$ SELECT md5(array_to_string(p_keys, ',', '')) $$;

CREATE FUNCTION public.notebook_batch_preview(
  p_user_id uuid, p_notebook_id uuid, p_remove boolean, p_filters jsonb, p_selection jsonb, p_page integer
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = ''
AS $$
BEGIN
  PERFORM public.notebook_batch_check(p_user_id, p_notebook_id, p_remove);
  RETURN (
    WITH plan AS MATERIALIZED (
      SELECT * FROM public.notebook_batch_plan(p_user_id, p_notebook_id, p_remove, p_filters, p_selection)
    ),
    counts AS (
      SELECT count(*) AS total, count(*) FILTER (WHERE selected) AS selected,
        count(*) FILTER (WHERE selected AND in_notebook) AS existing,
        public.notebook_batch_token(coalesce(
          array_agg(bank || id::text || in_notebook::text ORDER BY bank, id) FILTER (WHERE selected),
          '{}'::text[]
        )) AS token
      FROM plan
    ),
    page AS (
      SELECT * FROM plan ORDER BY sort_position OFFSET greatest(coalesce(p_page, 0), 0)::bigint * 20 LIMIT 20
    )
    SELECT to_jsonb(counts) || jsonb_build_object(
      'rows', coalesce((
        SELECT jsonb_agg(jsonb_build_object(
          'bank', p.bank, 'id', p.id, 'area', p.area, 'subject', p.subject,
          'institution', p.institution, 'year', p.year, 'source', p.source,
          'progress', p.progress, 'existing', p.in_notebook, 'selected', p.selected,
          'excerpt', left(btrim(regexp_replace(left(coalesce(pq.statement, q.statement), 900), '<[^>]*>', ' ', 'g')), 240)
        ) ORDER BY p.sort_position)
        FROM page p
        LEFT JOIN public.public_questions pq ON p.bank = 'public' AND pq.id = p.id
        LEFT JOIN public.questions q ON p.bank = 'private' AND q.id = p.id AND q.user_id = p_user_id
      ), '[]'::jsonb)
    ) FROM counts
  );
END;
$$;

CREATE FUNCTION public.notebook_batch_apply(
  p_user_id uuid, p_notebook_id uuid, p_remove boolean, p_filters jsonb, p_selection jsonb,
  p_new_name text, p_operation_id uuid, p_token text, p_confirmed boolean
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  target uuid := p_notebook_id;
  receipt jsonb;
  public_ids uuid[];
  private_ids uuid[];
  current_token text;
  total bigint;
  selected_count bigint;
  affected bigint;
BEGIN
  IF auth.uid() IS NULL OR p_user_id IS DISTINCT FROM auth.uid() OR p_operation_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Conta inválida.';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text || ':' || p_operation_id::text, 27));
  SELECT r.result INTO receipt FROM public.notebook_batch_receipts r
  WHERE r.user_id = p_user_id AND r.operation_id = p_operation_id;
  IF FOUND THEN RETURN receipt; END IF;

  PERFORM public.notebook_batch_check(p_user_id, p_notebook_id, p_remove);
  IF (target IS NULL) IS DISTINCT FROM (p_new_name IS NOT NULL) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Escolha o caderno de destino.';
  END IF;

  SELECT
    array_agg(id ORDER BY id) FILTER (WHERE selected AND bank = 'public' AND in_notebook = p_remove),
    array_agg(id ORDER BY id) FILTER (WHERE selected AND bank = 'private' AND in_notebook = p_remove),
    public.notebook_batch_token(coalesce(
      array_agg(bank || id::text || in_notebook::text ORDER BY bank, id) FILTER (WHERE selected), '{}'::text[]
    )),
    count(*), count(*) FILTER (WHERE selected)
  INTO public_ids, private_ids, current_token, total, selected_count
  FROM public.notebook_batch_plan(p_user_id, target, p_remove, p_filters, p_selection);

  IF current_token IS DISTINCT FROM p_token THEN
    RAISE EXCEPTION USING ERRCODE = '40001', MESSAGE = 'A seleção mudou. Revise as quantidades.';
  END IF;
  IF (p_remove OR (total = selected_count AND (coalesce(p_filters, '{}'::jsonb) - 'banks') = '{}'::jsonb))
     AND p_confirmed IS DISTINCT FROM true THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Confirme a operação.';
  END IF;
  IF selected_count = 0 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Selecione ao menos uma questão.';
  END IF;

  IF target IS NULL THEN
    target := public.notebook_create(p_user_id, p_new_name);
  END IF;
  IF p_remove THEN
    DELETE FROM public.question_notebook_items
    WHERE user_id = p_user_id AND notebook_id = target
      AND (public_question_id = ANY(public_ids) OR private_question_id = ANY(private_ids));
  ELSE
    INSERT INTO public.question_notebook_items (notebook_id, user_id, public_question_id, private_question_id)
    SELECT target, p_user_id, id, NULL::uuid FROM unnest(public_ids) u(id)
    UNION ALL
    SELECT target, p_user_id, NULL::uuid, id FROM unnest(private_ids) u(id)
    ON CONFLICT DO NOTHING;
  END IF;
  GET DIAGNOSTICS affected = ROW_COUNT;

  receipt := jsonb_build_object('notebookId', target, 'affected', affected);
  INSERT INTO public.notebook_batch_receipts (user_id, operation_id, result)
  VALUES (p_user_id, p_operation_id, receipt);
  RETURN receipt;
END;
$$;

REVOKE EXECUTE ON FUNCTION
  public.notebook_batch_check(uuid, uuid, boolean),
  public.notebook_batch_private_type(jsonb, text),
  public.notebook_batch_candidates(uuid, uuid, boolean, jsonb),
  public.notebook_batch_facets(uuid, uuid, boolean, jsonb),
  public.notebook_batch_plan(uuid, uuid, boolean, jsonb, jsonb),
  public.notebook_batch_token(text[]),
  public.notebook_batch_preview(uuid, uuid, boolean, jsonb, jsonb, integer),
  public.notebook_batch_apply(uuid, uuid, boolean, jsonb, jsonb, text, uuid, text, boolean)
FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION
  public.notebook_batch_check(uuid, uuid, boolean),
  public.notebook_batch_private_type(jsonb, text),
  public.notebook_batch_candidates(uuid, uuid, boolean, jsonb),
  public.notebook_batch_facets(uuid, uuid, boolean, jsonb),
  public.notebook_batch_plan(uuid, uuid, boolean, jsonb, jsonb),
  public.notebook_batch_token(text[]),
  public.notebook_batch_preview(uuid, uuid, boolean, jsonb, jsonb, integer),
  public.notebook_batch_apply(uuid, uuid, boolean, jsonb, jsonb, text, uuid, text, boolean)
TO authenticated;
