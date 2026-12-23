-- Read-only conservative inventory. A path absent from the recognised
-- references is NOT proof that the object can be deleted: links may have been
-- exported or shared outside the app. No mutations in this script.
WITH docs AS (
 SELECT concat_ws(' ',array_to_string(images,' '),statement,options::text,explanation) AS doc FROM public.public_questions
 UNION ALL SELECT concat_ws(' ',array_to_string(images,' '),statement,options::text,explanation,note) FROM public.questions
 UNION ALL SELECT content FROM public.summaries
 UNION ALL SELECT concat_ws(' ',image,front,back) FROM public.flashcards
 UNION ALL SELECT concat_ws(' ',image_source,description) FROM public.flashcard_decks
 UNION ALL SELECT image_source FROM public.flashcard_deck_images
 UNION ALL SELECT snapshot::text FROM public.study_kit_editions
 UNION ALL SELECT payload::text FROM public.study_group_materials
 UNION ALL SELECT body FROM public.study_group_messages
 UNION ALL SELECT to_jsonb(c)::text FROM public.summary_comments c
 UNION ALL SELECT to_jsonb(r)::text FROM public.question_reports r
), named_paths AS (
 SELECT DISTINCT lower(m[1]) AS path FROM docs CROSS JOIN LATERAL regexp_matches(coalesce(doc,''),'([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](?:png|jpg|jpeg|webp|gif))','gi') m
 WHERE strpos(coalesce(doc,''),'/')>0
), inventory AS (
 SELECT o.name,o.created_at,n.path IS NOT NULL AS referenced FROM storage.objects o LEFT JOIN named_paths n ON n.path=lower(o.name) WHERE o.bucket_id='question-images'
)
SELECT count(*) AS total, count(*) FILTER(WHERE referenced) AS recognised_references,
 count(*) FILTER(WHERE NOT referenced) AS no_recognised_reference,
 count(*) FILTER(WHERE NOT referenced AND created_at<now()-interval '7 days') AS no_recognised_reference_older_7d
FROM inventory;
