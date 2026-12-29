-- Canonical incidence projection for EXACT approved same-area aliases.
-- Historical destinations are never aggregated automatically.
-- Cache namespace and client version change without writing question/history rows.
BEGIN;
SET LOCAL lock_timeout='5s';
DO $guard$
DECLARE actual text;
BEGIN
 SELECT string_agg(encode(sha256(convert_to(replace(pg_get_functiondef(oid),chr(13),''),'UTF8')),'hex'),'|' ORDER BY proname) INTO actual FROM pg_proc WHERE oid IN ('incidence_internal.compute(jsonb)'::regprocedure,'incidence_internal.cached(jsonb)'::regprocedure,'incidence_internal.with_versions(jsonb,uuid,bigint)'::regprocedure,'public.public_incidence_version()'::regprocedure);
 IF actual <> 'e9da3a073221032e2327be52a848c92ef73f55c2a6879658efbb1a1b00ae1a3e|79fc26fd326cc160355b683c975c0c959553ff9f0f69d87ebf2942894dc99805|d0dcb4a9a5ec26f2998ffa66d1d28e2ffc9bf48ff0e2c766573992a9103bf000|4bc45bd0b0c45fb1bd7ac8984c6f5ea29abfa351557e797b34ff7d16b8af789a' THEN RAISE EXCEPTION 'Existing incidence functions differ from homologated base'; END IF;
END $guard$;

CREATE OR REPLACE FUNCTION incidence_internal.compute(s jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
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
   predicate:=predicate||' AND q.area=($1->>''subject_area'') AND q.subject IN (SELECT assunto FROM caderno_taxonomia.rotulos_para_busca($1->>''subject_area'',$1->>''subject'') WHERE area=$1->>''subject_area'')';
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
   EXECUTE 'WITH alias_map AS MATERIALIZED (
      SELECT al.area_anterior area, al.assunto_anterior source, min(s.nome) target
      FROM caderno_taxonomia.aliases al
      JOIN caderno_taxonomia.assuntos s ON s.id=al.assunto_id
      JOIN caderno_taxonomia.areas a ON a.id=s.area_id AND a.nome=al.area_anterior
      WHERE NOT EXISTS (SELECT 1 FROM caderno_taxonomia.assuntos other WHERE other.area_id=s.area_id AND other.nome=al.assunto_anterior AND other.id<>s.id)
      GROUP BY al.area_anterior,al.assunto_anterior HAVING count(*)=1
    ), base AS MATERIALIZED (SELECT q.id,q.area,coalesce(am.target,q.subject) subject,q.tags,q.tag_keys FROM public.public_questions q LEFT JOIN alias_map am ON (am.area,am.source)=(q.area,q.subject) WHERE '||predicate||'),
     totals AS (SELECT area,subject,count(*)::int total FROM base WHERE nullif(btrim(area),'''') IS NOT NULL AND nullif(btrim(subject),'''') IS NOT NULL GROUP BY area,subject),
     tag_counts AS (SELECT b.area,b.subject,t.key,min(t.label COLLATE "C") label,count(DISTINCT b.id)::int total FROM base b CROSS JOIN LATERAL unnest(b.tags,b.tag_keys) t(label,key) WHERE nullif(t.key,'''') IS NOT NULL GROUP BY b.area,b.subject,t.key),
     ranked AS (SELECT *,dense_rank() OVER(PARTITION BY area,subject ORDER BY total DESC) position FROM tag_counts),
     best AS (SELECT area,subject,min(label COLLATE "C") label,max(total) total,count(*)::int ties FROM ranked WHERE position=1 GROUP BY area,subject)
     SELECT jsonb_build_object(''total'',(SELECT count(*)::int FROM base),''tagged'',(SELECT count(*)::int FROM base WHERE cardinality(tags)>0),''classified'',coalesce(sum(t.total),0),''subjects'',count(*)::int,''rows'',coalesce(jsonb_agg(jsonb_build_object(''area'',t.area,''subject'',t.subject,''total'',t.total,''topTag'',b.label,''tagTotal'',b.total,''ties'',coalesce(b.ties,0)) ORDER BY t.total DESC,t.area COLLATE "C",t.subject COLLATE "C"),''[]''::jsonb)) FROM totals t LEFT JOIN best b USING(area,subject)'
   INTO result USING s;
 END IF;
 RETURN result;
END $function$;

CREATE OR REPLACE FUNCTION incidence_internal.cached(s jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE g uuid; r bigint; k text; found_payload jsonb; fresh jsonb;
BEGIN
 IF auth.uid() IS NULL THEN RAISE insufficient_privilege; END IF;
 SELECT generation,revision INTO STRICT g,r FROM incidence_internal.revision WHERE singleton;
 k:=md5('taxonomia-e-v2/'||(SELECT manifesto_sha256 FROM caderno_taxonomia.registro WHERE singleton)||'/'||s::text||'/'||g::text||'/'||r::text);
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
END $function$;

CREATE OR REPLACE FUNCTION incidence_internal.with_versions(payload jsonb, g uuid, r bigint)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 SELECT payload||jsonb_build_object('generation',c.generation::text,'revision',c.revision::text,'incidenceGeneration',(md5(g::text||'/taxonomia-e-v2/'||(SELECT manifesto_sha256 FROM caderno_taxonomia.registro WHERE singleton))::uuid)::text,'incidenceRevision',r::text)
 FROM public.public_catalog_revision c WHERE c.singleton
$function$;

CREATE OR REPLACE FUNCTION public.public_incidence_version()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 SELECT jsonb_build_object('geracao',(md5(generation::text||'/taxonomia-e-v2/'||(SELECT manifesto_sha256 FROM caderno_taxonomia.registro WHERE singleton))::uuid)::text,'revisao',revision::text)
 FROM incidence_internal.revision WHERE singleton AND auth.uid() IS NOT NULL
$function$;

NOTIFY pgrst, 'reload schema';
COMMIT;
