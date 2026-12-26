-- Execute each command separately, outside a transaction.
-- The app requests IDs only for these two sparse media scans.
CREATE INDEX CONCURRENTLY pq_media_cursor_idx
  ON public.public_questions (id) WHERE images <> '{}'::text[];

CREATE INDEX CONCURRENTLY flashcards_media_cursor_idx
  ON public.flashcards (user_id, id) WHERE image IS NOT NULL;

-- Overview reads ordered IDs for one account, independent of creation time.
CREATE INDEX CONCURRENTLY flashcards_owner_cursor_idx
  ON public.flashcards (user_id, id);
