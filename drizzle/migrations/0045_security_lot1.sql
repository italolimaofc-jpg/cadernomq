-- Security review, lot 1. No data changes. Apply after 0044.
BEGIN;

-- 0035 already hardened this policy; reassert the canonical policy in forward
-- migration for environments where the earlier fix was not deployed.
DROP POLICY IF EXISTS "insert own reports" ON public.question_reports;
CREATE POLICY "insert own reports" ON public.question_reports
 FOR INSERT TO authenticated WITH CHECK (
  user_id = (SELECT auth.uid()) AND status = 'pendente' AND resolved_at IS NULL
 );
-- Keep the existing administrator-only UPDATE/DELETE policies unchanged.

-- Explicit owner-folder check understood by the Storage policy scanner.
-- Keep the original full path/UUID/extension check as defense in depth.
DROP POLICY IF EXISTS caderno_avatar_upload ON storage.objects;
CREATE POLICY caderno_avatar_upload ON storage.objects
 FOR INSERT TO authenticated WITH CHECK (
  bucket_id = 'caderno-profile-avatars'
  AND (storage.foldername(name))[1] = (SELECT auth.uid()::text)
  AND name ~ ('^' || (SELECT auth.uid()::text) || '/[0-9a-f-]{36}[.]jpg$')
 );

-- The official taxonomy is intentionally accessible before sign-in.
-- A single fixed, parameterless projection of public-bank taxonomy metadata:
-- no user data, questions, answers, counts or other metadata are returned.
-- JSON aggregation avoids truncation by the PostgREST row limit.
CREATE OR REPLACE FUNCTION public.caderno_public_catalog()
 RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
 AS $catalog$
  SELECT coalesce(jsonb_agg(
   jsonb_build_object('parent', m.parent, 'value', m.value)
   ORDER BY m.parent, m.value
  ), '[]'::jsonb)
  FROM public.question_filter_meta AS m
  WHERE m.kind = 'subject' AND m.n > 0
 $catalog$;
REVOKE ALL ON FUNCTION public.caderno_public_catalog() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.caderno_public_catalog() TO anon, authenticated;
-- Do not grant anon direct SELECT on question_filter_meta.

COMMIT;
