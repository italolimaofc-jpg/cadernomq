-- Large admin allocations and reversals are bounded by the request, not a question count.
-- PostgREST hoists statement_timeout from function settings into its transaction.
-- Keep the normal authenticated/anonymous and public-table limits untouched.
BEGIN;
ALTER FUNCTION public.ai_collab_create_filtered(text,text,text,text,text,text,text,integer,integer) SET statement_timeout TO '90s';
ALTER FUNCTION public.ai_collab_create(text,text,text,integer,integer) SET statement_timeout TO '90s';
ALTER FUNCTION public.ai_collab_revoke(uuid) SET statement_timeout TO '90s';
ALTER FUNCTION public.ai_collab_rollback(uuid) SET statement_timeout TO '90s';
NOTIFY pgrst,'reload schema';
COMMIT;
