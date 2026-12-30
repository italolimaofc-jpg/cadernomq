-- Optional, revision-pinned bounded mobile download. Existing RLS and grants
-- remain the authority; no data is changed and no image bodies are transferred.
BEGIN;
-- The capability is additive; old mobile clients ignore the new field.
CREATE OR REPLACE FUNCTION public.public_catalog_version() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $fn$
 SELECT jsonb_build_object('geracao',generation::text,'revisao',revision::text,'delta',1,'taxonomia',1,'pagina_rapida',1)
 FROM public.public_catalog_revision WHERE singleton
$fn$;
CREATE OR REPLACE FUNCTION public.public_catalog_mobile_page(
  p_geracao uuid, p_revisao bigint, p_depois uuid DEFAULT NULL,
  p_ate uuid DEFAULT NULL, p_limite integer DEFAULT 2000
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = '' AS $fn$
DECLARE
  v jsonb;
  rows jsonb;
  total bigint;
BEGIN
  IF auth.uid() IS NULL THEN RAISE insufficient_privilege; END IF;
  IF p_limite IS NULL OR p_limite < 1 OR p_limite > 2000 OR
     (p_depois IS NOT NULL AND p_ate IS NOT NULL AND p_depois >= p_ate) THEN
    RAISE invalid_parameter_value;
  END IF;
  v := public.public_catalog_version();
  IF p_geracao::text IS DISTINCT FROM v->>'geracao' OR p_revisao::text IS DISTINCT FROM v->>'revisao' THEN
    RETURN jsonb_build_object('estado','mudou');
  END IF;
  IF p_depois IS NULL AND p_ate IS NULL THEN
    SELECT count(*) INTO total FROM public.public_questions q
    WHERE q.tipo IN ('fechada','certo_errado','verdadeiro_falso','discursiva');
  END IF;
  -- Both bounds are indexable even with generic plans. The extra predicate
  -- excludes the cursor without losing the all-zero UUID in the first page.
  WITH batch AS MATERIALIZED (
    SELECT q.id, q.xmin::text AS versao, q.area, q.subject, q.tags, q.banca, q.ano,
      q.statement, q.options, q.answer, q.instituicao, q.tipo, q.modalidade,
      q.especialidade_prova, q.subtipo_prova,
      coalesce(cardinality(q.images),0)>0 AS tem_imagem,
      CASE WHEN q.tipo='discursiva' THEN q.explanation ELSE NULL END AS explanation
    FROM public.public_questions q
    WHERE q.tipo IN ('fechada','certo_errado','verdadeiro_falso','discursiva')
      AND q.id >= coalesce(p_depois,'00000000-0000-0000-0000-000000000000'::uuid)
      AND (p_depois IS NULL OR q.id <> p_depois)
      AND q.id <= coalesce(p_ate,'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid)
    ORDER BY q.id LIMIT p_limite
  )
  SELECT coalesce(jsonb_agg(
    CASE WHEN tipo='discursiva' THEN to_jsonb(batch) ELSE to_jsonb(batch)-'explanation' END
    ORDER BY id),'[]'::jsonb) INTO rows FROM batch;
  RETURN jsonb_build_object('estado','ok','geracao',p_geracao::text,'revisao',p_revisao::text,
     'linhas',rows,'count',total);
END;
$fn$;
REVOKE ALL ON FUNCTION public.public_catalog_mobile_page(uuid,bigint,uuid,uuid,integer) FROM PUBLIC, anon, service_role, authenticated;
GRANT EXECUTE ON FUNCTION public.public_catalog_mobile_page(uuid,bigint,uuid,uuid,integer) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
