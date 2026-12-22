BEGIN;
SET LOCAL lock_timeout = '5s';
LOCK TABLE public.summaries, public.flashcard_decks, public.flashcards IN SHARE ROW EXCLUSIVE MODE;
DROP FUNCTION public.study_sync_changes;
DO $$
DECLARE tab text;
BEGIN
  FOREACH tab IN ARRAY ARRAY['summaries','flashcard_decks','flashcards'] LOOP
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
