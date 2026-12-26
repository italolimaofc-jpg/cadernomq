BEGIN;
SET LOCAL lock_timeout='5s';

-- Separate revision for the dimensions used by the incidence panel. Comment, answer,
-- text and media edits still update the full catalog protocol but not incidence.
CREATE TABLE incidence_internal.revision (
  singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
  generation uuid NOT NULL DEFAULT gen_random_uuid(),
  revision bigint NOT NULL DEFAULT 0 CHECK(revision>=0)
);
ALTER TABLE incidence_internal.revision ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON incidence_internal.revision FROM PUBLIC,anon,authenticated,service_role;
INSERT INTO incidence_internal.revision DEFAULT VALUES;

CREATE FUNCTION incidence_internal.capture() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
  IF TG_OP='UPDATE' THEN
    IF NOT EXISTS (
      SELECT 1 FROM incidence_old o FULL JOIN incidence_new n USING(id)
      WHERE o.id IS NULL OR n.id IS NULL
      OR ROW(o.institution_filter,o.ano,o.modalidade,o.especialidade_prova,o.instituicao_original,o.area,o.subject,o.tags,o.tag_keys)
         IS DISTINCT FROM
         ROW(n.institution_filter,n.ano,n.modalidade,n.especialidade_prova,n.instituicao_original,n.area,n.subject,n.tags,n.tag_keys)
    ) THEN RETURN NULL; END IF;
  ELSIF TG_OP<>'TRUNCATE' THEN
    IF NOT EXISTS(SELECT 1 FROM incidence_changed) THEN RETURN NULL; END IF;
  END IF;
  UPDATE incidence_internal.revision
    SET generation=CASE WHEN TG_OP='TRUNCATE' OR revision=9223372036854775807 THEN gen_random_uuid() ELSE generation END,
        revision=CASE WHEN TG_OP='TRUNCATE' OR revision=9223372036854775807 THEN 0 ELSE revision+1 END
    WHERE singleton;
  RETURN NULL;
END $fn$;
REVOKE ALL ON FUNCTION incidence_internal.capture() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER incidence_revision_insert AFTER INSERT ON public.public_questions REFERENCING NEW TABLE AS incidence_changed FOR EACH STATEMENT EXECUTE FUNCTION incidence_internal.capture();
CREATE TRIGGER incidence_revision_delete AFTER DELETE ON public.public_questions REFERENCING OLD TABLE AS incidence_changed FOR EACH STATEMENT EXECUTE FUNCTION incidence_internal.capture();
CREATE TRIGGER incidence_revision_update AFTER UPDATE ON public.public_questions REFERENCING OLD TABLE AS incidence_old NEW TABLE AS incidence_new FOR EACH STATEMENT EXECUTE FUNCTION incidence_internal.capture();
CREATE TRIGGER incidence_revision_truncate AFTER TRUNCATE ON public.public_questions FOR EACH STATEMENT EXECUTE FUNCTION incidence_internal.capture();

CREATE FUNCTION public.public_incidence_version() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $fn$
 SELECT jsonb_build_object('geracao',generation::text,'revisao',revision::text)
 FROM incidence_internal.revision WHERE singleton AND auth.uid() IS NOT NULL
$fn$;
REVOKE ALL ON FUNCTION public.public_incidence_version() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.public_incidence_version() TO authenticated;

-- Build only fixed predicates; all caller-supplied values remain bound as $1.
-- Replanning the filtered metadata projection allows existing indexes to be used.
CREATE OR REPLACE FUNCTION incidence_internal.compute(s jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $fn$
DECLARE result jsonb; predicate text:='true'; modality text:=s->>'modalidade';
BEGIN
 IF s->>'instituicao' IS NOT NULL THEN predicate:=predicate||' AND q.institution_filter=($1->>''instituicao'')'; END IF;
 IF s->>'ano' IS NOT NULL THEN predicate:=predicate||' AND q.ano=($1->>''ano'')::integer'; END IF;
 IF s->>'area' IS NOT NULL THEN predicate:=predicate||' AND q.area=($1->>''area'')'; END IF;
 IF modality='nao_identificada' THEN predicate:=predicate||' AND coalesce(q.modalidade,''nao_identificada'')=''nao_identificada''';
 ELSIF modality LIKE 'r_mais:%' THEN predicate:=predicate||' AND q.modalidade=''r_mais'' AND q.especialidade_prova=substring($1->>''modalidade'' FROM 8)';
 ELSIF modality IS NOT NULL THEN predicate:=predicate||' AND q.modalidade=($1->>''modalidade'')'; END IF;
 IF s->>'origem' IS NOT NULL THEN predicate:=predicate||' AND ($1->>''origem'')=ANY(public.proof_origin_tokens(q.instituicao_original))'; END IF;
 IF s->>'kind'='tags' THEN
   predicate:=predicate||' AND q.area=($1->>''subject_area'') AND q.subject=($1->>''subject'')';
   EXECUTE 'WITH base AS MATERIALIZED (SELECT q.id,q.tags,q.tag_keys FROM public.public_questions q WHERE '||predicate||'),
     tags AS (SELECT t.key,min(t.label COLLATE "C") label,count(DISTINCT b.id)::int total FROM base b CROSS JOIN LATERAL unnest(b.tags,b.tag_keys) t(label,key) WHERE nullif(t.key,'''') IS NOT NULL GROUP BY t.key)
     SELECT jsonb_build_object(''total'',(SELECT count(*)::int FROM base),''tags'',coalesce(jsonb_agg(jsonb_build_object(''tag'',label,''key'',key,''total'',total) ORDER BY total DESC,label COLLATE "C"),''[]''::jsonb)) FROM tags'
   INTO result USING s;
 ELSIF s->>'kind'='options' THEN
   WITH base AS MATERIALIZED (SELECT q.institution_filter instituicao,q.ano,q.modalidade,q.especialidade_prova,q.instituicao_original FROM public.public_questions q WHERE q.institution_filter=s->>'instituicao'),
   season AS MATERIALIZED (SELECT * FROM base WHERE s->>'ano' IS NULL OR ano=(s->>'ano')::integer),
   selected AS MATERIALIZED (SELECT * FROM season WHERE modality IS NULL OR modality=coalesce(modalidade,'nao_identificada') OR (modalidade='r_mais' AND modalidade IS NOT NULL AND modality='r_mais:'||especialidade_prova)),
   distinct_sources AS (SELECT DISTINCT instituicao,instituicao_original FROM selected),
   origins AS (SELECT DISTINCT origin FROM distinct_sources CROSS JOIN LATERAL unnest(public.proof_origin_tokens(instituicao_original)) origin WHERE s->>'instituicao' IS NOT NULL AND s->>'ano' IS NOT NULL AND length(origin)<=600 AND origin ~ '[0-9]{4}' AND public.public_tag_key(origin)<>public.public_tag_key(instituicao)),
   modes AS (SELECT DISTINCT coalesce(modalidade,'nao_identificada') token FROM season UNION SELECT DISTINCT 'r_mais:'||especialidade_prova FROM season WHERE modalidade='r_mais' AND especialidade_prova IS NOT NULL)
   SELECT jsonb_build_object('years',coalesce((SELECT jsonb_agg(ano ORDER BY ano DESC) FROM (SELECT DISTINCT ano FROM base WHERE ano IS NOT NULL) y),'[]'::jsonb),'modalities',coalesce((SELECT jsonb_agg(token ORDER BY token) FROM modes),'[]'::jsonb),'origins',coalesce((SELECT jsonb_agg(origin ORDER BY origin) FROM origins),'[]'::jsonb)) INTO result;
 ELSE
   EXECUTE 'WITH base AS MATERIALIZED (SELECT q.id,q.area,q.subject,q.tags,q.tag_keys FROM public.public_questions q WHERE '||predicate||'),
     totals AS (SELECT area,subject,count(*)::int total FROM base WHERE nullif(btrim(area),'''') IS NOT NULL AND nullif(btrim(subject),'''') IS NOT NULL GROUP BY area,subject),
     tag_counts AS (SELECT b.area,b.subject,t.key,min(t.label COLLATE "C") label,count(DISTINCT b.id)::int total FROM base b CROSS JOIN LATERAL unnest(b.tags,b.tag_keys) t(label,key) WHERE nullif(t.key,'''') IS NOT NULL GROUP BY b.area,b.subject,t.key),
     ranked AS (SELECT *,dense_rank() OVER(PARTITION BY area,subject ORDER BY total DESC) position FROM tag_counts),
     best AS (SELECT area,subject,min(label COLLATE "C") label,max(total) total,count(*)::int ties FROM ranked WHERE position=1 GROUP BY area,subject)
     SELECT jsonb_build_object(''total'',(SELECT count(*)::int FROM base),''tagged'',(SELECT count(*)::int FROM base WHERE cardinality(tags)>0),''classified'',coalesce(sum(t.total),0),''subjects'',count(*)::int,''rows'',coalesce(jsonb_agg(jsonb_build_object(''area'',t.area,''subject'',t.subject,''total'',t.total,''topTag'',b.label,''tagTotal'',b.total,''ties'',coalesce(b.ties,0)) ORDER BY t.total DESC,t.area COLLATE "C",t.subject COLLATE "C"),''[]''::jsonb)) FROM totals t LEFT JOIN best b USING(area,subject)'
   INTO result USING s;
 END IF;
 RETURN result;
END $fn$;

-- Existing web clients still receive the full catalog generation/revision fields;
-- upgraded clients compare incidenceGeneration/incidenceRevision instead.
CREATE FUNCTION incidence_internal.with_versions(payload jsonb,g uuid,r bigint) RETURNS jsonb
LANGUAGE sql STABLE SET search_path='' AS $fn$
 SELECT payload||jsonb_build_object('generation',c.generation::text,'revision',c.revision::text,'incidenceGeneration',g::text,'incidenceRevision',r::text)
 FROM public.public_catalog_revision c WHERE c.singleton
$fn$;
REVOKE ALL ON FUNCTION incidence_internal.with_versions(jsonb,uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION incidence_internal.cached(s jsonb) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE g uuid; r bigint; k text; found_payload jsonb; fresh jsonb;
BEGIN
 IF auth.uid() IS NULL THEN RAISE insufficient_privilege; END IF;
 SELECT generation,revision INTO STRICT g,r FROM incidence_internal.revision WHERE singleton;
 k:=md5(s::text||'/'||g::text||'/'||r::text);
 SELECT payload INTO found_payload FROM incidence_internal.cache WHERE key=k AND scope=s AND generation=g AND revision=r;
 IF found_payload IS NOT NULL THEN RETURN incidence_internal.with_versions(found_payload,g,r); END IF;
 -- Same scope coalesces; up to two independent computations at a time.
 PERFORM pg_advisory_xact_lock(750074,hashtext(k));
 SELECT payload INTO found_payload FROM incidence_internal.cache WHERE key=k AND scope=s AND generation=g AND revision=r;
 IF found_payload IS NOT NULL THEN RETURN incidence_internal.with_versions(found_payload,g,r); END IF;
 IF NOT pg_try_advisory_xact_lock(750075,1) THEN
   IF NOT pg_try_advisory_xact_lock(750075,2) THEN PERFORM pg_advisory_xact_lock(750075,1); END IF;
 END IF;
 IF NOT EXISTS(SELECT 1 FROM incidence_internal.revision WHERE singleton AND generation=g AND revision=r) THEN RAISE EXCEPTION 'INCIDENCE_CHANGED' USING ERRCODE='40001'; END IF;
 fresh:=incidence_internal.compute(s);
 PERFORM pg_advisory_xact_lock(750075,3);
 IF NOT EXISTS(SELECT 1 FROM incidence_internal.revision WHERE singleton AND generation=g AND revision=r) THEN RAISE EXCEPTION 'INCIDENCE_CHANGED' USING ERRCODE='40001'; END IF;
 DELETE FROM incidence_internal.cache WHERE generation<>g OR revision<>r;
 DELETE FROM incidence_internal.cache WHERE key IN (SELECT c.key FROM incidence_internal.cache c ORDER BY created_at DESC,c.key OFFSET 63);
 INSERT INTO incidence_internal.cache(key,scope,generation,revision,payload) VALUES(k,s,g,r,fresh) ON CONFLICT(key) DO NOTHING;
 RETURN incidence_internal.with_versions(fresh,g,r);
END $fn$;

-- Only disposable derived results, no public question data.
DELETE FROM incidence_internal.cache;
NOTIFY pgrst,'reload schema';
COMMIT;
