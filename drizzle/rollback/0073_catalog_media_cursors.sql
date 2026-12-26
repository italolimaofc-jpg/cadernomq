-- Execute separately outside a transaction, only for indexes installed by 0073.
DROP INDEX CONCURRENTLY IF EXISTS public.flashcards_owner_cursor_idx;
DROP INDEX CONCURRENTLY IF EXISTS public.flashcards_media_cursor_idx;
DROP INDEX CONCURRENTLY IF EXISTS public.pq_media_cursor_idx;
