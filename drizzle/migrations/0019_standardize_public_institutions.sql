-- Run in the migration runner's transaction (psql: --single-transaction).
LOCK TABLE public.public_questions IN SHARE ROW EXCLUSIVE MODE;

CREATE OR REPLACE FUNCTION public.public_institution_aliases()
RETURNS TABLE (source_label text, target_label text)
LANGUAGE sql IMMUTABLE SET search_path = ''
AS $$
  VALUES
    ('ENARE - Exame Nacional de Residência Médica', 'ENARE'),
    ('Exame Nacional de Residência Médica - ENARE', 'ENARE'),
    ('Exame Nacional de Residência Médica EBSERH - ENARE', 'ENARE'),
    ('Unicamp', 'UNICAMP')
$$;
REVOKE EXECUTE ON FUNCTION public.public_institution_aliases() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.public_institution_aliases() TO authenticated, service_role;

DO $$
DECLARE
  total_before bigint;
  expected bigint;
  changed bigint;
  phase integer;
  entry record;
BEGIN
  SELECT count(*) INTO total_before FROM public.public_questions;
  SELECT count(*) INTO expected
  FROM public.public_questions q
  JOIN public.public_institution_aliases() a ON q.instituicao COLLATE "C" = a.source_label;

  FOR phase IN 1..2 LOOP
    IF (SELECT count(*) FROM public.public_questions) <> total_before THEN
      RAISE EXCEPTION 'Unexpected public question total';
    END IF;

    IF EXISTS (
      WITH actual AS (
        SELECT institution_filter AS value, count(*) AS n
        FROM public.public_questions
        WHERE institution_filter IS NOT NULL
        GROUP BY institution_filter
      ), metadata AS (
        SELECT value, n FROM public.question_filter_meta WHERE kind = 'institution' AND parent = ''
      )
      SELECT 1 FROM actual a FULL JOIN metadata m USING (value)
      WHERE coalesce(a.n, 0) <> coalesce(m.n, 0)
    ) THEN
      RAISE EXCEPTION 'Public institution counters do not match (check %)', phase;
    END IF;

    FOR entry IN
      WITH labels AS (
        SELECT source_label AS label FROM public.public_institution_aliases()
        UNION SELECT target_label FROM public.public_institution_aliases()
        UNION SELECT 'ENARE / ENAMED'
      )
      SELECT l.label, count(q.id) FILTER (WHERE q.instituicao COLLATE "C" = l.label) AS stored_count,
        count(q.id) FILTER (WHERE q.institution_filter COLLATE "C" = l.label) AS filter_count
      FROM labels l LEFT JOIN public.public_questions q
        ON q.instituicao COLLATE "C" = l.label OR q.institution_filter COLLATE "C" = l.label
      GROUP BY l.label
      ORDER BY l.label
    LOOP
      RAISE NOTICE 'Check % | % | instituicao: % | institution_filter: %',
        phase, entry.label, entry.stored_count, entry.filter_count;
    END LOOP;

    EXIT WHEN phase = 2;

    UPDATE public.public_questions q
    SET instituicao = a.target_label
    FROM public.public_institution_aliases() a
    WHERE q.instituicao COLLATE "C" = a.source_label;

    GET DIAGNOSTICS changed = ROW_COUNT;
    IF changed <> expected THEN
      RAISE EXCEPTION 'Expected to update % public institutions, updated %', expected, changed;
    END IF;
  END LOOP;

  RAISE NOTICE 'Public questions: % before and after. Institutions updated: %', total_before, changed;
END
$$;

-- The public JSON importer inserts into this table, using the same aliases as the backfill.
CREATE OR REPLACE FUNCTION public.normalize_public_institution_insert()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $$
BEGIN
  NEW.instituicao := coalesce(
    (SELECT a.target_label FROM public.public_institution_aliases() a
     WHERE NEW.instituicao COLLATE "C" = a.source_label),
    NEW.instituicao
  );
  RETURN NEW;
END
$$;
REVOKE EXECUTE ON FUNCTION public.normalize_public_institution_insert() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE TRIGGER public_question_normalize_institution
BEFORE INSERT ON public.public_questions
FOR EACH ROW EXECUTE FUNCTION public.normalize_public_institution_insert();
