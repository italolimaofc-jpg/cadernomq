-- Run outside a transaction. The collector filters each table by time across all accounts.
CREATE INDEX CONCURRENTLY user_answers_monitor_time_idx
  ON public.user_answers (answered_at) INCLUDE (user_id);

CREATE INDEX CONCURRENTLY flashcard_reviews_monitor_time_idx
  ON public.flashcard_reviews (reviewed_at) INCLUDE (user_id);

CREATE INDEX CONCURRENTLY study_group_messages_monitor_time_idx
  ON public.study_group_messages (created_at) INCLUDE (sender_id);
