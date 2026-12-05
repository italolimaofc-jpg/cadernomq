-- Read-only report. Run before and after 0019.
WITH audit(label, source_count_at_audit, projected_delta_at_audit) AS (VALUES
  ('ENARE - Exame Nacional de Residência Médica', 4, -4),
  ('Exame Nacional de Residência Médica - ENARE', 6, -6),
  ('Exame Nacional de Residência Médica EBSERH - ENARE', 1, -1),
  ('Unicamp', 1, -1),
  ('ENARE', NULL, 11),
  ('UNICAMP', NULL, 1),
  ('ENARE / ENAMED', 1, 0)
)
SELECT a.label, a.source_count_at_audit, a.projected_delta_at_audit,
  count(q.id) FILTER (WHERE q.instituicao COLLATE "C" = a.label) AS institution_count,
  count(q.id) FILTER (WHERE q.institution_filter COLLATE "C" = a.label) AS filter_count
FROM audit a LEFT JOIN public.public_questions q
  ON q.instituicao COLLATE "C" = a.label OR q.institution_filter COLLATE "C" = a.label
GROUP BY a.label, a.source_count_at_audit, a.projected_delta_at_audit
ORDER BY a.label;

SELECT institution_filter, ano, count(*) AS question_count
FROM public.public_questions
WHERE institution_filter COLLATE "C" IN ('ENARE', 'ENARE / ENAMED', 'UNICAMP')
GROUP BY institution_filter, ano
ORDER BY institution_filter, ano;
