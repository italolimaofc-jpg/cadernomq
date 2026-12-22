-- Run independently of a transaction in HML. Each statement is concurrent.
CREATE INDEX CONCURRENTLY summaries_owner_updated_id_idx
  ON public.summaries(user_id,updated_at DESC,id);
CREATE INDEX CONCURRENTLY flashcards_owner_created_id_idx
  ON public.flashcards(user_id,created_at,id);
