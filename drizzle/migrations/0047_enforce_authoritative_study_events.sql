-- Security lot 2B. Only run AFTER the new website has been published and clients
-- are on the supported RPC flows (mobile already calls these same signatures).
BEGIN;

DO $guard$
BEGIN
 IF to_regprocedure('public.sync_extended_question_attempt(uuid,uuid,uuid,text,text,timestamptz,text,integer,bigint)') IS NULL
  OR NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid=to_regprocedure('public.sync_question_attempt(uuid,uuid,uuid,text,text,timestamptz,integer,bigint)') AND prosecdef)
  OR NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid=to_regprocedure('public.sync_offline_flashcard_review(uuid,uuid,text,timestamptz)') AND prosecdef)
 THEN RAISE EXCEPTION 'Aplique a migração 0046 primeiro.'; END IF;
END
$guard$;

-- The authenticated client may read its own progress and reset its own
-- questions (DELETE), but cannot construct or alter a scoring record.
REVOKE ALL ON public.user_answers, public.question_attempt_receipts, public.flashcard_reviews FROM PUBLIC, anon, authenticated;
DROP POLICY IF EXISTS "own answers insert" ON public.user_answers;
DROP POLICY IF EXISTS "own answers update" ON public.user_answers;
DROP POLICY IF EXISTS "own reviews insert" ON public.flashcard_reviews;
DROP POLICY IF EXISTS "own reviews delete" ON public.flashcard_reviews;
DROP POLICY IF EXISTS own_receipts ON public.question_attempt_receipts;
CREATE POLICY own_receipts ON public.question_attempt_receipts FOR SELECT TO authenticated USING (auth.uid()=user_id);
GRANT SELECT, DELETE ON public.user_answers TO authenticated;
GRANT SELECT ON public.question_attempt_receipts, public.flashcard_reviews TO authenticated;

-- Editing and creating educational content still uses the existing RLS policies.
-- Scheduling and mastery are exclusively written by the review RPC.
REVOKE ALL ON public.flashcards FROM PUBLIC, anon, authenticated;
GRANT INSERT (id,deck_id,user_id,front,back,area,subject,tags,difficulty,origin,image,created_at,image_side,image_annotation,image_position,image_id)
 ON public.flashcards TO authenticated;
GRANT UPDATE (deck_id,front,back,area,subject,tags,difficulty,origin,image,image_side,image_annotation,image_position,image_id)
 ON public.flashcards TO authenticated;
GRANT SELECT, DELETE ON public.flashcards TO authenticated;

NOTIFY pgrst,'reload schema';
COMMIT;
