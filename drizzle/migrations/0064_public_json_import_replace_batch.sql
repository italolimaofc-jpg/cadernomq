-- Bounded, atomic public-import replacements. Retain existing IDs and RLS.
BEGIN;
CREATE OR REPLACE FUNCTION public.public_json_import_replace_batch_v1(p_items jsonb)
RETURNS TABLE(updated integer, unchanged integer)
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = ''
AS $$
DECLARE n integer; locked integer; changed integer;
BEGIN
  IF auth.uid() IS NULL OR NOT COALESCE(public.has_role(auth.uid(), 'admin'::public.app_role), false) THEN
    RAISE EXCEPTION 'Administrator required' USING ERRCODE='42501';
  END IF;
  IF p_items IS NULL OR pg_catalog.jsonb_typeof(p_items) <> 'array' THEN
    RAISE EXCEPTION 'Invalid replacement batch' USING ERRCODE='22023';
  END IF;
  n := pg_catalog.jsonb_array_length(p_items);
  IF n NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'Replacement batch must contain 1 to 100 questions' USING ERRCODE='22023';
  END IF;
  IF (SELECT count(DISTINCT b.id) FROM pg_catalog.jsonb_to_recordset(p_items) AS b(id uuid, expected jsonb, incoming jsonb)) <> n
     OR EXISTS (SELECT 1 FROM pg_catalog.jsonb_to_recordset(p_items) AS b(id uuid, expected jsonb, incoming jsonb)
       WHERE pg_catalog.jsonb_typeof(b.expected) IS DISTINCT FROM 'object'
          OR pg_catalog.jsonb_typeof(b.incoming) IS DISTINCT FROM 'object'
          OR b.expected->>'statement' IS NULL OR b.expected->'options' IS NULL OR b.expected->>'answer' IS NULL) THEN
    RAISE EXCEPTION 'Invalid or repeated question ID' USING ERRCODE='22023';
  END IF;

  -- Lock matches in a stable order. If even one question changed, abort this whole chunk.
  SELECT count(*) INTO locked FROM (
    SELECT q.id FROM pg_catalog.jsonb_to_recordset(p_items) AS b(id uuid, expected jsonb, incoming jsonb)
    JOIN public.public_questions q ON q.id=b.id
    WHERE q.statement IS NOT DISTINCT FROM b.expected->>'statement'
      AND q.options IS NOT DISTINCT FROM b.expected->'options'
      AND q.answer IS NOT DISTINCT FROM b.expected->>'answer'
    ORDER BY q.id FOR UPDATE OF q
  ) AS matched;
  IF locked <> n THEN
    RAISE EXCEPTION 'A versão do Banco Público mudou. Abra o arquivo novamente para comparar.' USING ERRCODE='40001';
  END IF;

  -- Merge only the editable metadata. Preserve nonempty comments, images and tags if the
  -- incoming document does not supply them. Avoid rewriting image layout when bytes match.
  WITH desired AS (
    SELECT q.id,
      COALESCE(NULLIF(NULLIF(i.area,''),'Geral'),q.area,'Geral') AS area,
      COALESCE(NULLIF(NULLIF(i.subject,''),'Geral'),q.subject,'Geral') AS subject,
      COALESCE(NULLIF(i.explanation,''),NULLIF(q.explanation,'')) AS explanation,
      CASE WHEN cardinality(i.images)>0 THEN i.images ELSE q.images END AS images,
      CASE WHEN cardinality(i.tags)>0 THEN i.tags ELSE q.tags END AS tags,
      COALESCE(NULLIF(i.instituicao,''),NULLIF(q.instituicao,''),NULLIF(q.banca,'')) AS instituicao,
      COALESCE(i.ano,q.ano) AS ano,
      COALESCE(i.modalidade,q.modalidade) AS modalidade,
      CASE WHEN COALESCE(i.modalidade,q.modalidade) IS DISTINCT FROM 'r_mais' THEN NULL
           ELSE COALESCE(i.especialidade_prova,q.especialidade_prova) END AS especialidade_prova,
      CASE WHEN COALESCE(i.modalidade,q.modalidade) IS DISTINCT FROM 'r_mais' THEN NULL
           ELSE COALESCE(i.subtipo_prova,q.subtipo_prova) END AS subtipo_prova,
      CASE WHEN cardinality(i.images)>0 AND i.images IS DISTINCT FROM q.images THEN '{}'::jsonb
           ELSE q.image_presentation END AS image_presentation
    FROM pg_catalog.jsonb_to_recordset(p_items) AS b(id uuid, expected jsonb, incoming jsonb)
    JOIN public.public_questions q ON q.id=b.id
    CROSS JOIN LATERAL pg_catalog.jsonb_populate_record(NULL::public.public_questions,b.incoming) AS i
  )
  UPDATE public.public_questions q
  SET area=d.area, subject=d.subject, explanation=d.explanation, images=d.images, tags=d.tags,
      instituicao=d.instituicao, ano=d.ano, modalidade=d.modalidade,
      especialidade_prova=d.especialidade_prova, subtipo_prova=d.subtipo_prova,
      image_presentation=d.image_presentation
  FROM desired d WHERE q.id=d.id
    AND (q.area,q.subject,q.explanation,q.images,q.tags,q.instituicao,q.ano,q.modalidade,
         q.especialidade_prova,q.subtipo_prova,q.image_presentation)
        IS DISTINCT FROM
        (d.area,d.subject,d.explanation,d.images,d.tags,d.instituicao,d.ano,d.modalidade,
         d.especialidade_prova,d.subtipo_prova,d.image_presentation);
  GET DIAGNOSTICS changed = ROW_COUNT;
  RETURN QUERY SELECT changed, n-changed;
END;
$$;
REVOKE ALL ON FUNCTION public.public_json_import_replace_batch_v1(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.public_json_import_replace_batch_v1(jsonb) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;

