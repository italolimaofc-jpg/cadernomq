-- Run in the migration runner's transaction (psql: --single-transaction).
LOCK TABLE public.public_questions IN SHARE ROW EXCLUSIVE MODE;

CREATE TABLE IF NOT EXISTS public.public_subject_normalization_log (
  question_id uuid PRIMARY KEY,
  area text NOT NULL,
  source_subject text NOT NULL,
  target_subject text NOT NULL,
  changed_later boolean NOT NULL DEFAULT false
);
ALTER TABLE public.public_subject_normalization_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.public_subject_normalization_log FROM PUBLIC, anon, authenticated, service_role;

DO $$
DECLARE
  total_before bigint;
  expected bigint;
  changed bigint;
  pass integer;
  entry record;
BEGIN
  CREATE TEMP TABLE public_subject_mapping (
    area text COLLATE "C" NOT NULL,
    source_subject text COLLATE "C" NOT NULL,
    target_subject text COLLATE "C" NOT NULL,
    PRIMARY KEY (area, source_subject),
    UNIQUE (area, target_subject)
  ) ON COMMIT DROP;

  INSERT INTO public_subject_mapping (area, source_subject, target_subject) VALUES
  ('Dermatologia', 'Tumores Cutâneos', 'Tumores cutâneos'),
  ('Ginecologia', 'Câncer de Endométrio', 'Câncer de endométrio'),
  ('Ginecologia', 'Síndrome dos Ovários Policísticos (SOP)', 'Síndrome dos ovários policísticos (SOP)'),
  ('Ginecologia', 'SUA e Mioma uterino', 'SUA e mioma uterino'),
  ('Ginecologia', 'Patologias benignas e malignas da vulva', 'Patologias malignas e benignas da vulva'),
  ('Pediatria', 'Atresias Intestinais', 'Atresias intestinais'),
  ('Pediatria', 'Crises febris e síndromes epilépticas', 'Crises febris e Síndromes epilépticas'),
  ('Pediatria', 'Doença reumática', 'Doença Reumática'),
  ('Pediatria', 'Estenose Hipertrófica do Piloro', 'Estenose hipertrófica do piloro'),
  ('Pediatria', 'Gravidez e parentalidade na adolescência', 'Gravidez e Parentalidade na adolescência'),
  ('Pediatria', 'Obesidade e Síndrome metabólica', 'Obesidade e síndrome metabólica'),
  ('Pediatria', 'Transtorno do Espectro Autista (TEA)', 'Transtorno do espectro autista (TEA)'),
  ('Pediatria', 'ITU', 'Infecções do trato urinário (ITU)'),
  ('Pediatria', 'TDAH', 'Transtorno do Déficit de Atenção e Hiperatividade (TDAH)'),
  ('Pediatria', 'Meningoencefalites', 'Meningoencefalites (MGES)'),
  ('Obstetrícia', 'Ultrassom em obstetrícia', 'Ultrassonografia em obstetrícia');

  SELECT count(*) INTO total_before FROM public.public_questions;
  SELECT count(*) INTO expected
  FROM public.public_questions q
  JOIN public_subject_mapping m ON m.area = q.area AND m.source_subject = q.subject
  WHERE NOT EXISTS (SELECT 1 FROM public.public_subject_normalization_log l WHERE l.question_id = q.id);

  FOR pass IN 1..2 LOOP
    IF (SELECT count(*) FROM public.public_questions) <> total_before THEN
      RAISE EXCEPTION 'Unexpected public question total';
    END IF;

    -- Check every taxonomy counter against the current question rows.
    IF EXISTS (
      WITH actual AS (
        SELECT k.kind, k.value, k.parent, count(*) AS n
        FROM public.public_questions q
        CROSS JOIN LATERAL (VALUES
          ('area', q.area, ''), ('subject', q.subject, q.area),
          ('institution', coalesce(q.instituicao, q.banca), ''), ('banca', q.banca, ''),
          ('ano', q.ano::text, ''), ('tipo', q.tipo, '')
        ) AS k(kind, value, parent)
        WHERE k.value IS NOT NULL
        GROUP BY k.kind, k.value, k.parent
      )
      SELECT 1 FROM actual a
      FULL JOIN public.question_filter_meta m USING (kind, value, parent)
      WHERE coalesce(a.n, 0) <> coalesce(m.n, 0)
    ) THEN
      RAISE EXCEPTION 'Public question taxonomy counters do not match (check %)', pass;
    END IF;

    FOR entry IN
      SELECT m.area, m.source_subject, m.target_subject,
        count(*) FILTER (WHERE q.subject = m.source_subject) AS source_count,
        count(*) FILTER (WHERE q.subject = m.target_subject) AS target_count
      FROM public_subject_mapping m
      LEFT JOIN public.public_questions q ON q.area = m.area AND q.subject IN (m.source_subject, m.target_subject)
      GROUP BY m.area, m.source_subject, m.target_subject
      ORDER BY m.area, m.source_subject
    LOOP
      RAISE NOTICE 'Check % | % | % (%) -> % (%)', pass, entry.area,
        entry.source_subject, entry.source_count, entry.target_subject, entry.target_count;
    END LOOP;

    EXIT WHEN pass = 2;

    WITH updated AS (
      UPDATE public.public_questions q
      SET subject = m.target_subject
      FROM public_subject_mapping m
      WHERE q.area = m.area AND q.subject = m.source_subject
        AND NOT EXISTS (SELECT 1 FROM public.public_subject_normalization_log l WHERE l.question_id = q.id)
      RETURNING q.id, m.area, m.source_subject, m.target_subject
    )
    INSERT INTO public.public_subject_normalization_log (question_id, area, source_subject, target_subject)
    SELECT id, area, source_subject, target_subject FROM updated;

    GET DIAGNOSTICS changed = ROW_COUNT;
    IF changed <> expected THEN
      RAISE EXCEPTION 'Expected to update % public subjects, updated %', expected, changed;
    END IF;
  END LOOP;

  DROP TABLE public_subject_mapping;
  RAISE NOTICE 'Public questions: % before and after. Subjects updated: %', total_before, changed;
END
$$;

CREATE OR REPLACE FUNCTION public.track_public_subject_normalization_edit()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    UPDATE public.public_subject_normalization_log SET changed_later = true
    WHERE question_id = OLD.id AND NOT changed_later;
  ELSIF OLD.id IS DISTINCT FROM NEW.id
     OR OLD.area COLLATE "C" IS DISTINCT FROM NEW.area COLLATE "C"
     OR OLD.subject COLLATE "C" IS DISTINCT FROM NEW.subject COLLATE "C" THEN
    UPDATE public.public_subject_normalization_log SET changed_later = true
    WHERE question_id = OLD.id AND NOT changed_later;
  END IF;
  RETURN NULL;
END
$$;
REVOKE EXECUTE ON FUNCTION public.track_public_subject_normalization_edit() FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE TRIGGER public_question_normalization_edit
AFTER UPDATE OF id, area, subject OR DELETE ON public.public_questions
FOR EACH ROW EXECUTE FUNCTION public.track_public_subject_normalization_edit();
