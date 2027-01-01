-- Reuse the transactionally maintained public-question incidence projection.
-- No question rows, catalog revision or private data are changed.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='120s';

CREATE INDEX incidence_general_tag_search_key
ON incidence_internal.general_tag_counts (key COLLATE "C", label)
WHERE n > 0;

CREATE FUNCTION public.search_public_tags_scoped(
  p_search text DEFAULT '',
  p_limit integer DEFAULT 12,
  p_areas text[] DEFAULT '{}',
  p_subjects text[] DEFAULT '{}',
  p_excluded text[] DEFAULT '{}'
) RETURNS TABLE (label text, key text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' SET plan_cache_mode = 'force_custom_plan'
AS $fn$
DECLARE
  term text := public.public_tag_key(coalesce(p_search, ''));
  cap integer := greatest(0, least(coalesce(p_limit, 12), 20));
BEGIN
  IF auth.uid() IS NULL OR cap = 0 THEN RETURN; END IF;
  RETURN QUERY
    WITH prefix AS MATERIALIZED (
      SELECT min(t.label COLLATE "C") AS label, t.key COLLATE "C" AS key
      FROM incidence_internal.general_tag_counts t
      WHERE t.n > 0
        AND t.key COLLATE "C" >= term COLLATE "C"
        AND starts_with(t.key, term)
        AND (coalesce(cardinality(p_areas),0)=0 OR t.area=ANY(p_areas))
        AND (coalesce(cardinality(p_subjects),0)=0 OR t.subject=ANY(p_subjects))
        AND NOT (t.key=ANY(coalesce(p_excluded,'{}'::text[])))
      GROUP BY t.key COLLATE "C"
      ORDER BY t.key COLLATE "C" LIMIT cap
    ), contains AS MATERIALIZED (
      SELECT min(t.label COLLATE "C") AS label, t.key COLLATE "C" AS key
      FROM incidence_internal.general_tag_counts t
      WHERE t.n>0 AND term<>'' AND strpos(t.key,term)>0
        AND NOT starts_with(t.key,term)
        AND (coalesce(cardinality(p_areas),0)=0 OR t.area=ANY(p_areas))
        AND (coalesce(cardinality(p_subjects),0)=0 OR t.subject=ANY(p_subjects))
        AND NOT (t.key=ANY(coalesce(p_excluded,'{}'::text[])))
      GROUP BY t.key COLLATE "C"
      ORDER BY t.key COLLATE "C"
      LIMIT greatest(0,cap-(SELECT count(*)::int FROM prefix))
    )
    SELECT result.label,result.key FROM (
      SELECT p.label,p.key,0 AS priority FROM prefix p
      UNION ALL
      SELECT c.label,c.key,1 AS priority FROM contains c
    ) result ORDER BY result.priority,result.key COLLATE "C";
END $fn$;

REVOKE ALL ON FUNCTION public.search_public_tags_scoped(text,integer,text[],text[],text[])
FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.search_public_tags_scoped(text,integer,text[],text[],text[])
TO authenticated,service_role;

-- Keep the original signature, including the zero-limit capability probe.
CREATE OR REPLACE FUNCTION public.search_public_tags(p_search text DEFAULT '', p_limit integer DEFAULT 12)
RETURNS TABLE(label text,key text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=''
AS $fn$
 SELECT * FROM public.search_public_tags_scoped(p_search,p_limit,'{}','{}','{}')
$fn$;
REVOKE EXECUTE ON FUNCTION public.search_public_tags(text,integer) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.search_public_tags(text,integer) TO authenticated,service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
