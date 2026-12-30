-- Exact, incremental metadata aggregates for complete-bank rankings.
-- This avoids reading question bodies/unpacking every tag for every cache miss.
-- A locked, transactional initial backfill and statement-level transition-table
-- deltas keep aggregates consistent with the existing incidence revision.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='120s';
SET LOCAL work_mem='32MB';
LOCK TABLE public.public_questions IN SHARE ROW EXCLUSIVE MODE;
DO $guard$
BEGIN
 IF position('alias_map AS MATERIALIZED' in pg_get_functiondef('incidence_internal.compute(jsonb)'::regprocedure))=0 THEN
   RAISE EXCEPTION 'Expected canonical incidence implementation (0084)';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM caderno_taxonomia.registro WHERE singleton)
    OR (SELECT count(*) FROM pg_trigger WHERE tgrelid='public.public_questions'::regclass AND tgname IN
       ('incidence_revision_insert','incidence_revision_delete','incidence_revision_update','incidence_revision_truncate') AND tgenabled IN ('O','A'))<>4 THEN
   RAISE EXCEPTION 'Expected taxonomy registry and enabled revision triggers';
 END IF;
END $guard$;


CREATE TABLE incidence_internal.general_subject_counts(
  area text NOT NULL, subject text NOT NULL, mode text NOT NULL, specialty text NOT NULL,
  n bigint NOT NULL CHECK(n>=0), tagged bigint NOT NULL CHECK(tagged>=0 AND tagged<=n),
  PRIMARY KEY(area,subject,mode,specialty)
);
CREATE TABLE incidence_internal.general_tag_counts(
  area text NOT NULL, subject text NOT NULL, mode text NOT NULL, specialty text NOT NULL,
  key text NOT NULL, label text COLLATE "C" NOT NULL, n bigint NOT NULL CHECK(n>=0),
  PRIMARY KEY(area,subject,mode,specialty,key,label)
);
ALTER TABLE incidence_internal.general_subject_counts ENABLE ROW LEVEL SECURITY;
ALTER TABLE incidence_internal.general_tag_counts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON incidence_internal.general_subject_counts,incidence_internal.general_tag_counts FROM PUBLIC,anon,authenticated,service_role;

-- Receives a fixed relation from this migration/trigger only, never client input.
-- Signed counts are grouped once per statement. UPDATE runs first so CHECK
-- constraints can enforce non-negative aggregates even for negative deltas.
CREATE FUNCTION incidence_internal.apply_general_delta(source_sql text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
  EXECUTE 'WITH changed AS MATERIALIZED ('||source_sql||'),
    delta AS MATERIALIZED (
      SELECT area,subject,coalesce(modalidade,''nao_identificada'') mode,
        CASE WHEN modalidade=''r_mais'' THEN coalesce(especialidade_prova,'''') ELSE '''' END specialty,
        sum(sign)::bigint n,sum(CASE WHEN cardinality(tags)>0 THEN sign ELSE 0 END)::bigint tagged
      FROM changed GROUP BY 1,2,3,4 HAVING sum(sign)<>0 OR sum(CASE WHEN cardinality(tags)>0 THEN sign ELSE 0 END)<>0
    ), updated AS (
      UPDATE incidence_internal.general_subject_counts a
      SET n=a.n+d.n,tagged=a.tagged+d.tagged FROM delta d
      WHERE (a.area,a.subject,a.mode,a.specialty)=(d.area,d.subject,d.mode,d.specialty)
      RETURNING a.area,a.subject,a.mode,a.specialty
    )
    INSERT INTO incidence_internal.general_subject_counts(area,subject,mode,specialty,n,tagged)
    SELECT d.area,d.subject,d.mode,d.specialty,d.n,d.tagged FROM delta d
    WHERE NOT EXISTS(SELECT 1 FROM updated u WHERE (u.area,u.subject,u.mode,u.specialty)=(d.area,d.subject,d.mode,d.specialty))';
  EXECUTE 'WITH changed AS MATERIALIZED ('||source_sql||'),
    delta AS MATERIALIZED (
      SELECT c.area,c.subject,coalesce(c.modalidade,''nao_identificada'') mode,
        CASE WHEN c.modalidade=''r_mais'' THEN coalesce(c.especialidade_prova,'''') ELSE '''' END specialty,
        t.key,t.label,sum(c.sign)::bigint n
      FROM changed c CROSS JOIN LATERAL (
        SELECT x.key,min(x.label COLLATE "C") label FROM unnest(c.tags,c.tag_keys) x(label,key)
        WHERE nullif(x.key,'''') IS NOT NULL GROUP BY x.key
      ) t
      GROUP BY 1,2,3,4,5,6 HAVING sum(c.sign)<>0
    ), updated AS (
      UPDATE incidence_internal.general_tag_counts a SET n=a.n+d.n FROM delta d
      WHERE (a.area,a.subject,a.mode,a.specialty,a.key,a.label)=(d.area,d.subject,d.mode,d.specialty,d.key,d.label)
      RETURNING a.area,a.subject,a.mode,a.specialty,a.key,a.label
    )
    INSERT INTO incidence_internal.general_tag_counts(area,subject,mode,specialty,key,label,n)
    SELECT d.area,d.subject,d.mode,d.specialty,d.key,d.label,d.n FROM delta d
    WHERE NOT EXISTS(SELECT 1 FROM updated u WHERE (u.area,u.subject,u.mode,u.specialty,u.key,u.label)=(d.area,d.subject,d.mode,d.specialty,d.key,d.label))';
END $fn$;
REVOKE ALL ON FUNCTION incidence_internal.apply_general_delta(text) FROM PUBLIC,anon,authenticated,service_role;

-- Initial projection takes one read of potentially large public question rows.
CREATE TEMP TABLE incidence_general_seed ON COMMIT DROP AS
SELECT area,subject,modalidade,especialidade_prova,tags,tag_keys,1 AS sign FROM public.public_questions;
SELECT incidence_internal.apply_general_delta('SELECT * FROM pg_temp.incidence_general_seed');
DROP FUNCTION incidence_internal.apply_general_delta(text);
CREATE INDEX incidence_general_subject_zero ON incidence_internal.general_subject_counts(n) WHERE n=0;
CREATE INDEX incidence_general_tag_zero ON incidence_internal.general_tag_counts(n) WHERE n=0;
ANALYZE incidence_internal.general_subject_counts;
ANALYZE incidence_internal.general_tag_counts;

CREATE FUNCTION incidence_internal.capture_general() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE cols constant text:='area,subject,modalidade,especialidade_prova,tags,tag_keys'; source_sql text;
BEGIN
  IF TG_OP='TRUNCATE' THEN
    TRUNCATE incidence_internal.general_subject_counts,incidence_internal.general_tag_counts;
    RETURN NULL;
  ELSIF TG_OP='INSERT' THEN
    source_sql:='SELECT '||cols||',1 AS sign FROM general_changed';
  ELSIF TG_OP='DELETE' THEN
    source_sql:='SELECT '||cols||',-1 AS sign FROM general_changed';
  ELSE
    -- Unchanged comments, media, answers and statements incur no aggregation work.
    IF NOT EXISTS(SELECT 1 FROM general_old o FULL JOIN general_new n USING(id)
      WHERE o.id IS NULL OR n.id IS NULL OR ROW(o.area,o.subject,o.modalidade,o.especialidade_prova,o.tags,o.tag_keys)
      IS DISTINCT FROM ROW(n.area,n.subject,n.modalidade,n.especialidade_prova,n.tags,n.tag_keys)) THEN
      RETURN NULL;
    END IF;
    source_sql:='SELECT o.area,o.subject,o.modalidade,o.especialidade_prova,o.tags,o.tag_keys,-1 AS sign
       FROM general_old o LEFT JOIN general_new n USING(id)
       WHERE n.id IS NULL OR ROW(o.area,o.subject,o.modalidade,o.especialidade_prova,o.tags,o.tag_keys)
       IS DISTINCT FROM ROW(n.area,n.subject,n.modalidade,n.especialidade_prova,n.tags,n.tag_keys)
       UNION ALL
       SELECT n.area,n.subject,n.modalidade,n.especialidade_prova,n.tags,n.tag_keys,1 AS sign
       FROM general_new n LEFT JOIN general_old o USING(id)
       WHERE o.id IS NULL OR ROW(o.area,o.subject,o.modalidade,o.especialidade_prova,o.tags,o.tag_keys)
       IS DISTINCT FROM ROW(n.area,n.subject,n.modalidade,n.especialidade_prova,n.tags,n.tag_keys)';
  END IF;
  EXECUTE 'WITH changed AS MATERIALIZED ('||source_sql||'),
    delta AS MATERIALIZED (
      SELECT area,subject,coalesce(modalidade,''nao_identificada'') mode,
        CASE WHEN modalidade=''r_mais'' THEN coalesce(especialidade_prova,'''') ELSE '''' END specialty,
        sum(sign)::bigint n,sum(CASE WHEN cardinality(tags)>0 THEN sign ELSE 0 END)::bigint tagged
      FROM changed GROUP BY 1,2,3,4 HAVING sum(sign)<>0 OR sum(CASE WHEN cardinality(tags)>0 THEN sign ELSE 0 END)<>0
    ), updated AS (
      UPDATE incidence_internal.general_subject_counts a
      SET n=a.n+d.n,tagged=a.tagged+d.tagged FROM delta d
      WHERE (a.area,a.subject,a.mode,a.specialty)=(d.area,d.subject,d.mode,d.specialty)
      RETURNING a.area,a.subject,a.mode,a.specialty
    )
    INSERT INTO incidence_internal.general_subject_counts(area,subject,mode,specialty,n,tagged)
    SELECT d.area,d.subject,d.mode,d.specialty,d.n,d.tagged FROM delta d
    WHERE NOT EXISTS(SELECT 1 FROM updated u WHERE (u.area,u.subject,u.mode,u.specialty)=(d.area,d.subject,d.mode,d.specialty))';
  EXECUTE 'WITH changed AS MATERIALIZED ('||source_sql||'),
    delta AS MATERIALIZED (
      SELECT c.area,c.subject,coalesce(c.modalidade,''nao_identificada'') mode,
        CASE WHEN c.modalidade=''r_mais'' THEN coalesce(c.especialidade_prova,'''') ELSE '''' END specialty,
        t.key,t.label,sum(c.sign)::bigint n
      FROM changed c CROSS JOIN LATERAL (
        SELECT x.key,min(x.label COLLATE "C") label FROM unnest(c.tags,c.tag_keys) x(label,key)
        WHERE nullif(x.key,'''') IS NOT NULL GROUP BY x.key
      ) t
      GROUP BY 1,2,3,4,5,6 HAVING sum(c.sign)<>0
    ), updated AS (
      UPDATE incidence_internal.general_tag_counts a SET n=a.n+d.n FROM delta d
      WHERE (a.area,a.subject,a.mode,a.specialty,a.key,a.label)=(d.area,d.subject,d.mode,d.specialty,d.key,d.label)
      RETURNING a.area,a.subject,a.mode,a.specialty,a.key,a.label
    )
    INSERT INTO incidence_internal.general_tag_counts(area,subject,mode,specialty,key,label,n)
    SELECT d.area,d.subject,d.mode,d.specialty,d.key,d.label,d.n FROM delta d
    WHERE NOT EXISTS(SELECT 1 FROM updated u WHERE (u.area,u.subject,u.mode,u.specialty,u.key,u.label)=(d.area,d.subject,d.mode,d.specialty,d.key,d.label))';
  DELETE FROM incidence_internal.general_subject_counts WHERE n=0;
  DELETE FROM incidence_internal.general_tag_counts WHERE n=0;
  RETURN NULL;
END $fn$;
REVOKE ALL ON FUNCTION incidence_internal.capture_general() FROM PUBLIC,anon,authenticated,service_role;
-- Alphabetical order: existing incidence_revision_* locks the revision row first.
CREATE TRIGGER incidence_summary_insert AFTER INSERT ON public.public_questions REFERENCING NEW TABLE AS general_changed FOR EACH STATEMENT EXECUTE FUNCTION incidence_internal.capture_general();
CREATE TRIGGER incidence_summary_delete AFTER DELETE ON public.public_questions REFERENCING OLD TABLE AS general_changed FOR EACH STATEMENT EXECUTE FUNCTION incidence_internal.capture_general();
CREATE TRIGGER incidence_summary_update AFTER UPDATE ON public.public_questions REFERENCING OLD TABLE AS general_old NEW TABLE AS general_new FOR EACH STATEMENT EXECUTE FUNCTION incidence_internal.capture_general();
CREATE TRIGGER incidence_summary_truncate AFTER TRUNCATE ON public.public_questions FOR EACH STATEMENT EXECUTE FUNCTION incidence_internal.capture_general();

-- Keep the previous implementation for every institution/year/source scope and options.
-- Only the bank-wide aggregate uses the much smaller exact summary.
-- Keep compute's original OID, so incidence_internal.cached() references
-- the new implementation even in already-existing database sessions.
DO $copy$
BEGIN
 EXECUTE replace(pg_get_functiondef('incidence_internal.compute(jsonb)'::regprocedure),
   'FUNCTION incidence_internal.compute(', 'FUNCTION incidence_internal.compute_scoped_legacy(');
END $copy$;
REVOKE ALL ON FUNCTION incidence_internal.compute_scoped_legacy(jsonb) FROM PUBLIC,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION incidence_internal.compute(s jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' SET work_mem='24MB' AS $fn$
DECLARE result jsonb; modality text:=s->>'modalidade';
BEGIN
 IF s->>'kind' NOT IN ('rank','tags') OR s->>'instituicao' IS NOT NULL
   OR s->>'ano' IS NOT NULL OR s->>'origem' IS NOT NULL THEN
   RETURN incidence_internal.compute_scoped_legacy(s);
 END IF;
 IF s->>'kind'='tags' THEN
   WITH raw_subjects AS MATERIALIZED (
     SELECT assunto FROM caderno_taxonomia.rotulos_para_busca(s->>'subject_area',s->>'subject')
     WHERE area=s->>'subject_area'
   ), total AS (
     SELECT coalesce(sum(n),0)::int n FROM incidence_internal.general_subject_counts
     WHERE area=s->>'subject_area' AND subject IN (SELECT assunto FROM raw_subjects)
     AND (s->>'area' IS NULL OR area=s->>'area')
     AND (modality IS NULL OR mode=modality OR (mode='r_mais' AND modality='r_mais:'||specialty))
   ), tags AS (
     SELECT key,min(label COLLATE "C") label,sum(n)::int total FROM incidence_internal.general_tag_counts
     WHERE area=s->>'subject_area' AND subject IN (SELECT assunto FROM raw_subjects)
     AND (s->>'area' IS NULL OR area=s->>'area')
     AND (modality IS NULL OR mode=modality OR (mode='r_mais' AND modality='r_mais:'||specialty))
     AND n>0 GROUP BY key
   )
   SELECT jsonb_build_object('total',(SELECT n FROM total),'tags',
     coalesce(jsonb_agg(jsonb_build_object('tag',label,'key',key,'total',total) ORDER BY total DESC,label COLLATE "C"),'[]'::jsonb))
   INTO result FROM tags;
 ELSE
   WITH alias_map AS MATERIALIZED (
      SELECT al.area_anterior area,al.assunto_anterior source,min(a_subject.nome) target
      FROM caderno_taxonomia.aliases al
      JOIN caderno_taxonomia.assuntos a_subject ON a_subject.id=al.assunto_id
      JOIN caderno_taxonomia.areas a ON a.id=a_subject.area_id AND a.nome=al.area_anterior
      WHERE NOT EXISTS (SELECT 1 FROM caderno_taxonomia.assuntos other WHERE other.area_id=a_subject.area_id AND other.nome=al.assunto_anterior AND other.id<>a_subject.id)
      GROUP BY al.area_anterior,al.assunto_anterior HAVING count(*)=1
   ), base AS MATERIALIZED (
      SELECT c.area,coalesce(am.target,c.subject) subject,c.n,c.tagged
      FROM incidence_internal.general_subject_counts c LEFT JOIN alias_map am ON (am.area,am.source)=(c.area,c.subject)
      WHERE (s->>'area' IS NULL OR c.area=s->>'area')
        AND (modality IS NULL OR c.mode=modality OR (c.mode='r_mais' AND modality='r_mais:'||c.specialty))
        AND c.n>0
   ), totals AS (
      SELECT area,subject,sum(n)::int total FROM base
      WHERE nullif(btrim(area),'') IS NOT NULL AND nullif(btrim(subject),'') IS NOT NULL GROUP BY area,subject
   ), tag_counts AS (
      SELECT c.area,coalesce(am.target,c.subject) subject,c.key,min(c.label COLLATE "C") label,sum(c.n)::int total
      FROM incidence_internal.general_tag_counts c LEFT JOIN alias_map am ON (am.area,am.source)=(c.area,c.subject)
      WHERE (s->>'area' IS NULL OR c.area=s->>'area')
        AND (modality IS NULL OR c.mode=modality OR (c.mode='r_mais' AND modality='r_mais:'||c.specialty))
        AND c.n>0
      GROUP BY 1,2,3
   ), ranked AS (
      SELECT *,dense_rank() OVER(PARTITION BY area,subject ORDER BY total DESC) position FROM tag_counts
   ), best AS (
      SELECT area,subject,min(label COLLATE "C") label,max(total) total,count(*)::int ties FROM ranked WHERE position=1 GROUP BY area,subject
   )
   SELECT jsonb_build_object('total',(SELECT coalesce(sum(n),0)::int FROM base),
     'tagged',(SELECT coalesce(sum(tagged),0)::int FROM base),'classified',coalesce(sum(t.total),0),
     'subjects',count(*)::int,'rows',coalesce(jsonb_agg(jsonb_build_object('area',t.area,'subject',t.subject,'total',t.total,
     'topTag',b.label,'tagTotal',b.total,'ties',coalesce(b.ties,0)) ORDER BY t.total DESC,t.area COLLATE "C",t.subject COLLATE "C"),'[]'::jsonb))
   INTO result FROM totals t LEFT JOIN best b USING(area,subject);
 END IF;
 RETURN result;
END $fn$;
REVOKE ALL ON FUNCTION incidence_internal.compute(jsonb) FROM PUBLIC,anon,authenticated,service_role;
DELETE FROM incidence_internal.cache;
NOTIFY pgrst,'reload schema';
COMMIT;
