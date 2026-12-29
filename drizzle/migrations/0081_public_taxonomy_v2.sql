-- Etapa E: read-only, versioned projection of the approved Stage D registry.
-- Run only after the separately homologated Stage D registry is installed.
-- No question, history, RLS policy or existing RPC is modified.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
DO $pre$
BEGIN
  IF to_regnamespace('caderno_taxonomia') IS NULL THEN
    RAISE EXCEPTION 'Stage D registry missing; install approved registry first';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM caderno_taxonomia.registro WHERE singleton AND manifesto_sha256 = '18e03620bbf63847dd49dd28fe125609b154e6bfb9ee7f8545574d7c2ace7bd7') THEN
    RAISE EXCEPTION 'Unapproved registry manifest';
  END IF;
END
$pre$;
-- Lightweight revision check: no question bodies or large registry payload.
CREATE FUNCTION public.caderno_public_taxonomy_version_v2()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = ''
AS $version$
  SELECT jsonb_build_object(
    'version', 2,
    'manifestHash', (SELECT r.manifesto_sha256 FROM caderno_taxonomia.registro r WHERE r.singleton),
    'revision', (SELECT r.revision FROM public.public_catalog_revision r),
    'facetHash', (SELECT encode(sha256(convert_to(coalesce(jsonb_agg(jsonb_build_array(m.parent,m.value,m.n) ORDER BY m.parent,m.value),'[]'::jsonb)::text,'UTF8')),'hex') FROM public.question_filter_meta m WHERE m.kind='subject' AND m.n>0)
  )
$version$;
REVOKE ALL ON FUNCTION public.caderno_public_taxonomy_version_v2() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.caderno_public_taxonomy_version_v2() TO anon,authenticated;
CREATE FUNCTION public.caderno_public_taxonomy_v2()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = ''
AS $catalog$
  SELECT public.caderno_public_taxonomy_version_v2() || jsonb_build_object(
    'areas', coalesce((SELECT jsonb_agg(jsonb_build_object('id',a.id,'nome',a.nome,'slug',a.slug,'grupo_navegacao',a.grupo_navegacao) ORDER BY a.nome,a.id) FROM caderno_taxonomia.areas a), '[]'::jsonb),
    'assuntos', coalesce((SELECT jsonb_agg(jsonb_build_object('id',s.id,'area_id',s.area_id,'nome',s.nome,'slug',s.slug) ORDER BY s.area_id,s.nome,s.id) FROM caderno_taxonomia.assuntos s), '[]'::jsonb),
    'aliases', coalesce((SELECT jsonb_agg(jsonb_build_object('area_anterior',a.area_anterior,'assunto_anterior',a.assunto_anterior,'assunto_id',a.assunto_id) ORDER BY a.area_anterior,a.assunto_anterior,a.assunto_id) FROM caderno_taxonomia.aliases a), '[]'::jsonb),
    'legados', coalesce((SELECT jsonb_agg(jsonb_build_object('id',l.id,'area',l.area,'assunto',l.assunto,'slug_area',l.slug_area,'slug_assunto',l.slug_assunto) ORDER BY l.area,l.assunto,l.id) FROM caderno_taxonomia.legados l), '[]'::jsonb),
    'destinos', coalesce((SELECT jsonb_agg(jsonb_build_object('legado_id',d.legado_id,'assunto_id',d.assunto_id) ORDER BY d.legado_id,d.assunto_id) FROM caderno_taxonomia.destinos_historicos d), '[]'::jsonb),
    'facetas', coalesce((SELECT jsonb_agg(jsonb_build_object('area',m.parent,'assunto',m.value,'quantidade',m.n,'canonico',(s.id IS NOT NULL)) ORDER BY m.parent,m.value)
      FROM public.question_filter_meta m
      LEFT JOIN caderno_taxonomia.areas a ON a.nome = m.parent
      LEFT JOIN caderno_taxonomia.assuntos s ON s.area_id = a.id AND s.nome = m.value
      WHERE m.kind='subject' AND m.n>0), '[]'::jsonb)
  )
$catalog$;
-- Canonical definitions are returned even when empty for the editor only.
-- Public filters MUST be derived from positive-count facetas, not definitions.
-- Historical destinations are navigation suggestions, never write normalization.
REVOKE ALL ON FUNCTION public.caderno_public_taxonomy_v2() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.caderno_public_taxonomy_v2() TO anon,authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
