-- Read-only preview. Run again after applying the migration.
WITH mapping(area, source_subject, target_subject, audit_source_count) AS (VALUES
  ('Dermatologia', 'Tumores Cutâneos', 'Tumores cutâneos', 7),
  ('Ginecologia', 'Câncer de Endométrio', 'Câncer de endométrio', 3),
  ('Ginecologia', 'Síndrome dos Ovários Policísticos (SOP)', 'Síndrome dos ovários policísticos (SOP)', 5),
  ('Ginecologia', 'SUA e Mioma uterino', 'SUA e mioma uterino', 2),
  ('Ginecologia', 'Patologias benignas e malignas da vulva', 'Patologias malignas e benignas da vulva', 3),
  ('Pediatria', 'Atresias Intestinais', 'Atresias intestinais', 2),
  ('Pediatria', 'Crises febris e síndromes epilépticas', 'Crises febris e Síndromes epilépticas', 3),
  ('Pediatria', 'Doença reumática', 'Doença Reumática', 2),
  ('Pediatria', 'Estenose Hipertrófica do Piloro', 'Estenose hipertrófica do piloro', 6),
  ('Pediatria', 'Gravidez e parentalidade na adolescência', 'Gravidez e Parentalidade na adolescência', 2),
  ('Pediatria', 'Obesidade e Síndrome metabólica', 'Obesidade e síndrome metabólica', 12),
  ('Pediatria', 'Transtorno do Espectro Autista (TEA)', 'Transtorno do espectro autista (TEA)', 7),
  ('Pediatria', 'ITU', 'Infecções do trato urinário (ITU)', 4),
  ('Pediatria', 'TDAH', 'Transtorno do Déficit de Atenção e Hiperatividade (TDAH)', 2),
  ('Pediatria', 'Meningoencefalites', 'Meningoencefalites (MGES)', 2),
  ('Obstetrícia', 'Ultrassom em obstetrícia', 'Ultrassonografia em obstetrícia', 96)
)
SELECT m.area, m.source_subject, m.target_subject, m.audit_source_count,
       count(*) FILTER (WHERE q.subject COLLATE "C" = m.source_subject) AS source_count,
       count(*) FILTER (WHERE q.subject COLLATE "C" = m.target_subject) AS target_count,
       count(q.id) AS projected_target_count
FROM mapping m
LEFT JOIN public.public_questions q
  ON q.area COLLATE "C" = m.area AND q.subject COLLATE "C" IN (m.source_subject, m.target_subject)
GROUP BY m.area, m.source_subject, m.target_subject, m.audit_source_count
ORDER BY m.area, m.source_subject;

SELECT count(*) AS total_questions,
       count(DISTINCT area) AS areas,
       count(DISTINCT (area, subject)) AS area_subject_pairs,
       count(*) FILTER (WHERE btrim(subject) = '') AS empty_subjects
FROM public.public_questions;
