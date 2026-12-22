BEGIN;
SET LOCAL lock_timeout = '5s';
LOCK TABLE public.summaries, public.flashcard_decks, public.flashcards,
  public.questions, public.summary_comments, public.user_answers, public.question_notebooks, public.question_notebook_items IN SHARE ROW EXCLUSIVE MODE;
DROP FUNCTION public.study_notebooks;
DROP FUNCTION public.study_sync_changes;
DO $$
DECLARE tab text;
BEGIN
  FOREACH tab IN ARRAY ARRAY['questions','summary_comments','summaries','flashcard_decks','flashcards','user_answers','question_notebooks','question_notebook_items'] LOOP
    EXECUTE format('DROP TRIGGER study_insert ON public.%I',tab);
    EXECUTE format('DROP TRIGGER study_update ON public.%I',tab);
    EXECUTE format('DROP TRIGGER study_delete ON public.%I',tab);
    EXECUTE format('DROP TRIGGER study_truncate ON public.%I',tab);
  END LOOP;
END;
$$;
DROP FUNCTION catalog_sync.capture_study;
DROP TABLE catalog_sync.owner_changes, catalog_sync.owner_revision, catalog_sync.epoch;
NOTIFY pgrst, 'reload schema';
COMMIT;
