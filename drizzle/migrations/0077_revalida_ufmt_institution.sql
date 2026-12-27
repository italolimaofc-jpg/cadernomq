-- Preserve the Revalida prefix for UFMT without relabeling ordinary UFMT questions.
BEGIN;
SET LOCAL lock_timeout = '10s';
SET LOCAL statement_timeout = '180s';
DO $migration$
DECLARE definition text;
        marker constant text := '  RETURN jsonb_build_object(''instituicao'',nullif(inst,''''),''modalidade'',mode,''especialidade_prova'',specialty,''subtipo_prova'',subtype);';
        insertion constant text := '  IF inst = ''UFMT'' AND mode = ''revalida'' THEN inst := ''REVALIDA UFMT''; END IF;';
        trigger_marker constant text := '  RETURN NEW;';
        trigger_insertion constant text := '  IF NEW.modalidade = ''revalida'' AND NEW.instituicao = ''UFMT'' THEN NEW.instituicao := ''REVALIDA UFMT''; END IF;';
BEGIN
  SELECT pg_get_functiondef('public.normalize_exam_taxonomy(text)'::regprocedure) INTO definition;
  IF strpos(definition, insertion) = 0 THEN
    IF strpos(definition, marker) = 0 THEN RAISE EXCEPTION 'Unexpected institution normalizer'; END IF;
    EXECUTE replace(definition, marker, insertion || chr(10) || marker);
  END IF;
  SELECT pg_get_functiondef('public.normalize_public_exam_taxonomy()'::regprocedure) INTO definition;
  IF strpos(definition, trigger_insertion) = 0 THEN
    IF strpos(definition, trigger_marker) = 0 THEN RAISE EXCEPTION 'Unexpected taxonomy trigger'; END IF;
    EXECUTE replace(definition, trigger_marker, trigger_insertion || chr(10) || trigger_marker);
  END IF;
  IF public.normalize_exam_taxonomy('REVALIDA UFMT')->>'instituicao' IS DISTINCT FROM 'REVALIDA UFMT'
     OR public.normalize_exam_taxonomy('REVALIDA UFMT')->>'modalidade' IS DISTINCT FROM 'revalida'
     OR public.normalize_exam_taxonomy('UFMT')->>'instituicao' IS DISTINCT FROM 'UFMT'
     OR public.normalize_exam_taxonomy('UFMT')->>'modalidade' IS NOT NULL
     OR public.normalize_exam_taxonomy('REVALIDA INEP')->>'instituicao' IS DISTINCT FROM 'REVALIDA INEP' THEN
    RAISE EXCEPTION 'Institution normalization validation failed';
  END IF;
END
$migration$;

LOCK TABLE public.public_questions IN SHARE ROW EXCLUSIVE MODE;
CREATE TEMP TABLE revalida_ufmt_check ON COMMIT DROP AS
SELECT id, md5((to_jsonb(q) - 'instituicao' - 'institution_filter')::text) AS payload_hash
FROM public.public_questions q WHERE instituicao = 'UFMT' AND modalidade = 'revalida';

UPDATE public.public_questions SET instituicao = 'REVALIDA UFMT' WHERE instituicao = 'UFMT' AND modalidade = 'revalida';

DO $check$
DECLARE affected bigint;
BEGIN
  SELECT count(*) INTO affected FROM revalida_ufmt_check;
  IF EXISTS (SELECT 1 FROM revalida_ufmt_check s LEFT JOIN public.public_questions q ON q.id=s.id
             WHERE q.id IS NULL OR q.instituicao IS DISTINCT FROM 'REVALIDA UFMT'
               OR md5((to_jsonb(q) - 'instituicao' - 'institution_filter')::text) IS DISTINCT FROM s.payload_hash)
     OR EXISTS (SELECT 1 FROM public.public_questions WHERE instituicao='UFMT' AND modalidade='revalida') THEN
    RAISE EXCEPTION 'Label-only integrity validation failed';
  END IF;
  RAISE NOTICE 'Verified % renamed records with unchanged payloads', affected;
END
$check$;

COMMIT;
