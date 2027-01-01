BEGIN;
SET LOCAL lock_timeout='5s';
CREATE OR REPLACE FUNCTION public.search_public_tags(p_search text DEFAULT '', p_limit integer DEFAULT 12)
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
DROP FUNCTION public.search_public_tags_scoped(text,integer,text[],text[],text[]);
DROP INDEX incidence_internal.incidence_general_tag_search_key;
NOTIFY pgrst,'reload schema';
COMMIT;
