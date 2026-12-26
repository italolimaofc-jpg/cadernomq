-- Public exam taxonomy; preserve original labels and all question IDs/content.
BEGIN;
ALTER TABLE public.public_questions
  ADD COLUMN IF NOT EXISTS modalidade text,
  ADD COLUMN IF NOT EXISTS especialidade_prova text,
  ADD COLUMN IF NOT EXISTS subtipo_prova text,
  ADD COLUMN IF NOT EXISTS instituicao_original text;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.public_questions'::regclass AND conname='public_exam_taxonomy_valid') THEN
    ALTER TABLE public.public_questions ADD CONSTRAINT public_exam_taxonomy_valid CHECK (
      (modalidade IS NULL OR modalidade IN ('acesso_direto','r_mais','revalida','graduacao','titulo_especialista'))
      AND (especialidade_prova IS NULL OR modalidade IS NOT DISTINCT FROM 'r_mais')
      AND (subtipo_prova IS NULL OR (modalidade IS NOT DISTINCT FROM 'r_mais' AND subtipo_prova IN ('pre_requisito','ano_adicional','area_atuacao')))
    );
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.normalize_exam_taxonomy(p_label text) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $fn$
DECLARE label text:=nullif(btrim(p_label),''); inst text:=label; mode text; specialty text; subtype text; tail text;
BEGIN
  IF label IS NULL THEN RETURN jsonb_build_object('instituicao',NULL,'modalidade',NULL,'especialidade_prova',NULL,'subtipo_prova',NULL); END IF;
  IF label ~* '\s*[-–—]?\s*acesso\s+direto\s*$' THEN
    mode:='acesso_direto'; inst:=btrim(regexp_replace(label,'\s*[-–—]?\s*acesso\s+direto\s*$','','i'));
  ELSIF label ~* '\s*[-–—]?\s*(ano adicional|pré-requisito|pre-requisito|área de atuação|area de atuacao|r\+)\s*([-–—]\s*)?.*$' THEN
    mode:='r_mais';
    tail:=regexp_replace(label,'^.*?\s*[-–—]?\s*(ano adicional|pré-requisito|pre-requisito|área de atuação|area de atuacao|r\+)\s*([-–—]\s*)?','','i');
    inst:=btrim(regexp_replace(label,'\s*[-–—]?\s*(ano adicional|pré-requisito|pre-requisito|área de atuação|area de atuacao|r\+)\s*([-–—]\s*)?.*$','','i'));
    subtype:=CASE WHEN label ~* 'ano adicional' THEN 'ano_adicional' WHEN label ~* 'pré-requisito|pre-requisito' THEN 'pre_requisito' WHEN label ~* 'área de atuação|area de atuacao' THEN 'area_atuacao' END;
    specialty:=nullif(btrim(regexp_replace(tail,'^[\s–—-]+','','g')),'');
  ELSIF label ~* '^revalida\s+(inep|ufmt)(\s*[-–—]\s*\d{4}(/\d+)?)?$' THEN
    mode:='revalida'; inst:=upper(substring(label from '(?i)^revalida\s+(inep|ufmt)'));
  ELSIF label ~* '^febrasgo\s+tego$' THEN
    mode:='titulo_especialista'; inst:='FEBRASGO';
  END IF;
  IF inst ~* '^(SES|PSU|PUC|HSJ)[ -]+[A-Z]{2}$' THEN inst:=upper(regexp_replace(inst,'[ -]+','-','g')); END IF;
  IF inst ~* '^(enare|ufpe|inep|ufmt|febrasgo)$' THEN inst:=upper(inst); END IF;
  RETURN jsonb_build_object('instituicao',nullif(inst,''),'modalidade',mode,'especialidade_prova',specialty,'subtipo_prova',subtype);
END
$fn$;

CREATE OR REPLACE FUNCTION public.normalize_public_exam_taxonomy() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $fn$
DECLARE raw text; normalized jsonb; inferred boolean;
BEGIN
  raw:=coalesce(nullif(btrim(NEW.instituicao),''),nullif(btrim(NEW.banca),''));
  inferred:=TG_OP='INSERT' OR (TG_OP='UPDATE' AND (NEW.instituicao,NEW.banca) IS DISTINCT FROM (OLD.instituicao,OLD.banca));
  IF inferred THEN
    normalized:=public.normalize_exam_taxonomy(raw);
    IF TG_OP='UPDATE' THEN NEW.instituicao_original:=coalesce(OLD.instituicao_original,NEW.instituicao_original,raw); ELSE NEW.instituicao_original:=coalesce(NEW.instituicao_original,raw); END IF;
    NEW.instituicao:=normalized->>'instituicao';
    IF NEW.modalidade IS NULL OR (TG_OP='UPDATE' AND NEW.modalidade IS NOT DISTINCT FROM OLD.modalidade AND normalized->>'modalidade' IS NOT NULL) THEN NEW.modalidade:=normalized->>'modalidade'; END IF;
    IF NEW.modalidade='r_mais' THEN
      NEW.especialidade_prova:=coalesce(nullif(btrim(NEW.especialidade_prova),''),normalized->>'especialidade_prova');
      NEW.subtipo_prova:=coalesce(NEW.subtipo_prova,normalized->>'subtipo_prova');
    END IF;
  END IF;
  IF NEW.modalidade IS DISTINCT FROM 'r_mais' THEN NEW.especialidade_prova:=NULL; NEW.subtipo_prova:=NULL;
  ELSE NEW.especialidade_prova:=nullif(btrim(NEW.especialidade_prova),''); END IF;
  RETURN NEW;
END
$fn$;
DROP TRIGGER IF EXISTS normalize_public_exam_taxonomy ON public.public_questions;
DROP TRIGGER IF EXISTS sync_public_exam_meta ON public.public_questions;
-- Backfill only previously unclassified rows with a source label, preserving historical provenance.
WITH source AS (
 SELECT id,coalesce(nullif(btrim(instituicao),''),nullif(btrim(banca),'')) raw,
 public.normalize_exam_taxonomy(coalesce(nullif(btrim(instituicao),''),nullif(btrim(banca),''))) meta
 FROM public.public_questions WHERE instituicao_original IS NULL AND coalesce(nullif(btrim(instituicao),''),nullif(btrim(banca),'')) IS NOT NULL
)
UPDATE public.public_questions q SET instituicao_original=s.raw,instituicao=s.meta->>'instituicao',
 modalidade=coalesce(q.modalidade,s.meta->>'modalidade'),
 especialidade_prova=coalesce(q.especialidade_prova,s.meta->>'especialidade_prova'),
 subtipo_prova=coalesce(q.subtipo_prova,s.meta->>'subtipo_prova')
 FROM source s WHERE q.id=s.id;
CREATE TRIGGER normalize_public_exam_taxonomy BEFORE INSERT OR UPDATE OF instituicao,banca,modalidade,especialidade_prova,subtipo_prova, instituicao_original
 ON public.public_questions FOR EACH ROW EXECUTE FUNCTION public.normalize_public_exam_taxonomy();
CREATE INDEX IF NOT EXISTS pq_modalidade_idx ON public.public_questions(modalidade,created_at DESC,id);
CREATE INDEX IF NOT EXISTS pq_modalidade_especialidade_idx ON public.public_questions(modalidade,especialidade_prova,created_at DESC,id);

DELETE FROM public.question_filter_meta WHERE kind IN ('modalidade','especialidade_prova');
INSERT INTO public.question_filter_meta(kind,value,parent,n)
 SELECT 'modalidade',coalesce(modalidade,'nao_identificada'),'',count(*) FROM public.public_questions GROUP BY modalidade
 UNION ALL SELECT 'especialidade_prova',especialidade_prova,'r_mais',count(*) FROM public.public_questions WHERE modalidade='r_mais' AND especialidade_prova IS NOT NULL GROUP BY especialidade_prova;

CREATE OR REPLACE FUNCTION public.sync_public_exam_meta() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE r public.public_questions; d int;
BEGIN
 IF TG_OP='UPDATE' AND (OLD.modalidade,OLD.especialidade_prova) IS NOT DISTINCT FROM (NEW.modalidade,NEW.especialidade_prova) THEN RETURN NULL; END IF;
 FOR d IN SELECT unnest(CASE TG_OP WHEN 'INSERT' THEN ARRAY[1] WHEN 'DELETE' THEN ARRAY[-1] ELSE ARRAY[-1,1] END) LOOP
  IF d=-1 THEN r:=OLD; ELSE r:=NEW; END IF;
  INSERT INTO public.question_filter_meta(kind,value,parent,n) VALUES('modalidade',coalesce(r.modalidade,'nao_identificada'),'',d)
   ON CONFLICT(kind,value,parent) DO UPDATE SET n=public.question_filter_meta.n+excluded.n;
  IF r.modalidade='r_mais' AND r.especialidade_prova IS NOT NULL THEN
   INSERT INTO public.question_filter_meta(kind,value,parent,n) VALUES('especialidade_prova',r.especialidade_prova,'r_mais',d)
    ON CONFLICT(kind,value,parent) DO UPDATE SET n=public.question_filter_meta.n+excluded.n;
  END IF;
 END LOOP;
 RETURN NULL;
END
$fn$;
CREATE TRIGGER sync_public_exam_meta AFTER INSERT OR UPDATE OR DELETE ON public.public_questions
 FOR EACH ROW EXECUTE FUNCTION public.sync_public_exam_meta();
REVOKE EXECUTE ON FUNCTION public.normalize_public_exam_taxonomy(), public.sync_public_exam_meta() FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.exam_modalidade_matches(mode text,specialty text,f jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path='' AS $fn$
 SELECT coalesce(jsonb_array_length(f->'modalidade'),0)=0 OR EXISTS (
  SELECT 1 FROM jsonb_array_elements_text(f->'modalidade') x
  WHERE x=coalesce(mode,'nao_identificada') OR (mode='r_mais' AND specialty IS NOT NULL AND x='r_mais:'||specialty)
 )
$fn$;
REVOKE EXECUTE ON FUNCTION public.exam_modalidade_matches(text,text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.exam_modalidade_matches(text,text,jsonb) TO authenticated,service_role;

CREATE OR REPLACE FUNCTION public.scale_question_matches(q public.public_questions,f jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path='' AS $fn$
 SELECT
 (coalesce(jsonb_array_length(f->'area'),0)=0 OR q.area IN (SELECT jsonb_array_elements_text(f->'area')))
 AND (coalesce(jsonb_array_length(f->'subject'),0)=0 OR q.subject IN (SELECT jsonb_array_elements_text(f->'subject')))
 AND (coalesce(jsonb_array_length(f->'banca'),0)=0 OR q.institution_filter IN (SELECT jsonb_array_elements_text(f->'banca')))
 AND (coalesce(jsonb_array_length(f->'ano'),0)=0 OR q.ano::text IN (SELECT jsonb_array_elements_text(f->'ano')))
 AND (coalesce(jsonb_array_length(f->'tipo'),0)=0 OR q.tipo IN (SELECT jsonb_array_elements_text(f->'tipo')))
 AND (coalesce(f->>'q','')='' OR q.id::text=f->>'q')
 AND (length(trim(regexp_replace(coalesce(f->>'search',''),'[%_]',' ','g')))<3 OR q.statement ILIKE '%'||trim(regexp_replace(f->>'search','[%_]',' ','g'))||'%')
 AND public.exam_modalidade_matches(q.modalidade,q.especialidade_prova,f)
$fn$;

CREATE OR REPLACE FUNCTION public.public_catalog_version() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $fn$
 SELECT jsonb_build_object('geracao',generation::text,'revisao',revision::text,'delta',1,'taxonomia',1)
 FROM public.public_catalog_revision WHERE singleton
$fn$;
CREATE OR REPLACE FUNCTION public.public_question_navigation_index(
  p_user_id uuid,
  p_filters jsonb DEFAULT '{}'::jsonb,
  p_offset integer DEFAULT 0,
  p_limit integer DEFAULT 10000
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = ''
AS $fn$
DECLARE
  uid uuid := (SELECT auth.uid());
  sort text := coalesce(p_filters->>'sort', 'padrao');
  areas text[] := ARRAY(SELECT jsonb_array_elements_text(p_filters->'area'));
  subjects text[] := ARRAY(SELECT jsonb_array_elements_text(p_filters->'subject'));
  institutions text[] := ARRAY(SELECT jsonb_array_elements_text(p_filters->'banca'));
  years text[] := ARRAY(SELECT jsonb_array_elements_text(p_filters->'ano'));
  types text[] := ARRAY(SELECT jsonb_array_elements_text(p_filters->'tipo'));
  required_tags text[] := public.public_tag_keys(ARRAY(SELECT jsonb_array_elements_text(p_filters->'tags')));
  term text := trim(regexp_replace(coalesce(p_filters->>'search', ''), '[%_]', ' ', 'g'));
  wanted_id uuid := nullif(p_filters->>'q', '')::uuid;
  rows jsonb;
BEGIN
  IF uid IS NULL OR p_user_id IS DISTINCT FROM uid THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;
  -- All filters, ordering and per-account status mirror public_questions_page.
  -- Return one JSON value (not thousands of PostgREST rows) per bounded page.
  SELECT coalesce(jsonb_agg(jsonb_build_array(s.id, s.correct) ORDER BY s.rn), '[]'::jsonb)
  INTO rows
  FROM (
    SELECT limited.*, row_number() OVER () AS rn
    FROM (
      SELECT q.id, a.correct
      FROM public.public_questions q
      LEFT JOIN public.user_answers a ON a.question_id = q.id AND a.user_id = uid AND a.bank = 'public'
      WHERE (cardinality(areas) = 0 OR q.area = ANY(areas))
        AND (cardinality(subjects) = 0 OR q.subject = ANY(subjects))
        AND (cardinality(institutions) = 0 OR q.institution_filter = ANY(institutions))
        AND (cardinality(years) = 0 OR q.ano::text = ANY(years))
        AND (cardinality(types) = 0 OR q.tipo = ANY(types))
        AND public.exam_modalidade_matches(q.modalidade,q.especialidade_prova,p_filters)
        AND (cardinality(required_tags) = 0 OR q.tag_keys @> required_tags)
        AND (wanted_id IS NULL OR q.id = wanted_id)
        AND (length(term) < 3 OR q.statement ILIKE '%' || term || '%')
        AND public.public_question_status_matches(a, p_filters)
      ORDER BY
        CASE WHEN sort = 'random' THEN md5(q.id::text || coalesce(p_filters->>'seed', '')) END,
        CASE WHEN sort = 'ano-desc' THEN q.ano END DESC NULLS LAST,
        CASE WHEN sort = 'ano-asc' THEN q.ano END ASC NULLS LAST,
        CASE WHEN sort = 'resp' THEN (a.id IS NOT NULL)::int END,
        CASE WHEN sort = 'instituicao' THEN q.institution_filter
          WHEN sort = 'area' THEN q.area WHEN sort = 'assunto' THEN q.subject END ASC NULLS LAST,
        q.created_at DESC, q.id
      LIMIT least(10000, greatest(1, coalesce(p_limit, 10000)))
      OFFSET greatest(0, coalesce(p_offset, 0))
    ) limited
  ) s;
  RETURN rows;
END;
$fn$;

REVOKE ALL ON FUNCTION public.public_question_navigation_index(uuid,jsonb,integer,integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.public_question_navigation_index(uuid,jsonb,integer,integer) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
