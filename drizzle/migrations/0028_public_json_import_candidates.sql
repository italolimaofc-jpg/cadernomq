-- A coarse filter only. The browser still verifies the full legacy fingerprint.
-- The name and projection are versioned together with publicImportStatementKey.
CREATE OR REPLACE FUNCTION public.public_import_statement_key_v1(input text)
RETURNS text
LANGUAGE sql
IMMUTABLE STRICT PARALLEL SAFE
SET search_path = ''
AS $$
  SELECT pg_catalog.left(
    pg_catalog.regexp_replace(
      pg_catalog.translate(normalize(input, NFD),
        'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz'),
      '[^abcdefghijklmnopqrstuvwxyz0123456789]', '', 'g'
    ), 160
  );
$$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS pq_public_import_statement_key_v1_idx
  ON public.public_questions (public.public_import_statement_key_v1(statement), id);
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.public_json_import_candidates_v1(
  p_keys text[],
  p_after uuid DEFAULT NULL
)
RETURNS TABLE(id uuid, statement text, options jsonb, answer text)
LANGUAGE sql
STABLE SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT q.id, q.statement, q.options, q.answer
  FROM public.public_questions AS q
  WHERE cardinality(p_keys) BETWEEN 1 AND 400
    AND public.public_import_statement_key_v1(q.statement) = ANY(p_keys)
    AND (p_after IS NULL OR q.id > p_after)
  ORDER BY q.id
  LIMIT 400;
$$;
--> statement-breakpoint
-- Do not widen the table's SELECT policies. Only signed-in clients can call this RPC.
REVOKE ALL ON FUNCTION public.public_json_import_candidates_v1(text[], uuid) FROM PUBLIC, anon;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.public_json_import_candidates_v1(text[], uuid) TO authenticated;
--> statement-breakpoint
NOTIFY pgrst, 'reload schema';
