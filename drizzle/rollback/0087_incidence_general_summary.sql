BEGIN;
SET LOCAL lock_timeout='5s';
LOCK TABLE public.public_questions IN SHARE ROW EXCLUSIVE MODE;
DROP TRIGGER incidence_summary_insert ON public.public_questions;
DROP TRIGGER incidence_summary_delete ON public.public_questions;
DROP TRIGGER incidence_summary_update ON public.public_questions;
DROP TRIGGER incidence_summary_truncate ON public.public_questions;
DO $restore$
BEGIN
 EXECUTE replace(pg_get_functiondef('incidence_internal.compute_scoped_legacy(jsonb)'::regprocedure),
   'FUNCTION incidence_internal.compute_scoped_legacy(', 'FUNCTION incidence_internal.compute(');
END $restore$;
DROP FUNCTION incidence_internal.compute_scoped_legacy(jsonb);
DROP FUNCTION incidence_internal.capture_general();
DROP TABLE incidence_internal.general_tag_counts,incidence_internal.general_subject_counts;
DELETE FROM incidence_internal.cache;
NOTIFY pgrst,'reload schema';
COMMIT;
