-- Execute separately outside a transaction, only for indexes installed by 0072.
DROP INDEX CONCURRENTLY IF EXISTS public.study_group_messages_monitor_time_idx;
DROP INDEX CONCURRENTLY IF EXISTS public.flashcard_reviews_monitor_time_idx;
DROP INDEX CONCURRENTLY IF EXISTS public.user_answers_monitor_time_idx;
