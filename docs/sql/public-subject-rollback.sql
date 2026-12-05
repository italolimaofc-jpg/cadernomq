-- Run with psql --single-transaction using the migration role.
LOCK TABLE public.public_questions IN SHARE ROW EXCLUSIVE MODE;

UPDATE public.public_questions q
SET subject = l.source_subject
FROM public.public_subject_normalization_log l
WHERE q.id = l.question_id AND NOT l.changed_later
  AND q.area COLLATE "C" = l.area AND q.subject COLLATE "C" = l.target_subject
RETURNING q.id, q.area, l.target_subject AS previous_subject, q.subject AS restored_subject;
