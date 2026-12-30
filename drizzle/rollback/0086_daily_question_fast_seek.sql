BEGIN;
SET LOCAL lock_timeout='5s';
DO $restore$
BEGIN
 EXECUTE replace(pg_get_functiondef('public._daily_question_candidate_legacy(date,uuid)'::regprocedure),
   'FUNCTION public._daily_question_candidate_legacy(', 'FUNCTION public._daily_question_candidate(');
END $restore$;
DROP FUNCTION public._daily_question_row(date,uuid);
DROP FUNCTION public._daily_question_candidate_legacy(date,uuid);
NOTIFY pgrst,'reload schema';
COMMIT;
