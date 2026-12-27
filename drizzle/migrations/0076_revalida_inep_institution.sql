-- Standardize the institution label used for Revalida without changing question metadata.
BEGIN;
SET LOCAL lock_timeout = '10s';
SET LOCAL statement_timeout = '180s';

DO $migration$
DECLARE definition text;
        marker constant text := '  RETURN jsonb_build_object(''instituicao'',nullif(inst,''''),''modalidade'',mode,''especialidade_prova'',specialty,''subtipo_prova'',subtype);';
        insertion constant text := '  IF inst = ''INEP'' THEN inst := ''REVALIDA INEP''; END IF;';
BEGIN
  SELECT pg_get_functiondef('public.normalize_exam_taxonomy(text)'::regprocedure) INTO definition;
  IF strpos(definition, insertion) = 0 THEN
    IF strpos(definition, marker) = 0 THEN
      RAISE EXCEPTION 'Unexpected institution normalizer; review before migration';
    END IF;
    EXECUTE replace(definition, marker, insertion || chr(10) || marker);
  END IF;
  IF public.normalize_exam_taxonomy('INEP')->>'instituicao' IS DISTINCT FROM 'REVALIDA INEP'
     OR public.normalize_exam_taxonomy('REVALIDA INEP')->>'instituicao' IS DISTINCT FROM 'REVALIDA INEP'
     OR public.normalize_exam_taxonomy('REVALIDA INEP')->>'modalidade' IS DISTINCT FROM 'revalida'
     OR public.normalize_exam_taxonomy('REVALIDA UFMT')->>'instituicao' IS DISTINCT FROM 'UFMT' THEN
    RAISE EXCEPTION 'Institution normalization validation failed';
  END IF;
END
$migration$;

LOCK TABLE public.public_questions IN SHARE ROW EXCLUSIVE MODE;
CREATE TEMP TABLE revalida_inep_check ON COMMIT DROP AS
SELECT id, md5((to_jsonb(q) - 'instituicao' - 'institution_filter')::text) AS payload_hash
FROM public.public_questions q WHERE instituicao = 'INEP';

-- Bypass only the taxonomy inference trigger during this label-only backfill,
-- leaving security, catalog synchronization and filter triggers enabled.
ALTER TABLE public.public_questions DISABLE TRIGGER normalize_public_exam_taxonomy;
UPDATE public.public_questions SET instituicao = 'REVALIDA INEP' WHERE instituicao = 'INEP';
ALTER TABLE public.public_questions ENABLE TRIGGER normalize_public_exam_taxonomy;

DO $check$
DECLARE affected bigint;
BEGIN
  SELECT count(*) INTO affected FROM revalida_inep_check;
  IF EXISTS (SELECT 1 FROM revalida_inep_check s LEFT JOIN public.public_questions q ON q.id=s.id
             WHERE q.id IS NULL OR q.instituicao IS DISTINCT FROM 'REVALIDA INEP'
               OR md5((to_jsonb(q) - 'instituicao' - 'institution_filter')::text) IS DISTINCT FROM s.payload_hash)
     OR EXISTS (SELECT 1 FROM public.public_questions WHERE instituicao='INEP') THEN
    RAISE EXCEPTION 'Label-only integrity validation failed';
  END IF;
  RAISE NOTICE 'Verified % renamed records with unchanged payloads', affected;
END
$check$;

COMMIT;
