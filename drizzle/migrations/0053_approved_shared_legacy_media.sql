-- 0053: explicitly approved historical cross-account references.
-- No user data changes on installation. The SQL editor must start a job
-- against an exact SHA-256 fingerprint of the audited manifest.
BEGIN;
ALTER TABLE caderno_media_internal.legacy_jobs ADD COLUMN shared_owner uuid;

CREATE FUNCTION caderno_media_internal.shared_legacy_manifest(p_origin text,p_owner uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $manifest$
 WITH docs AS MATERIALIZED (
  SELECT t,id,u,active,doc FROM caderno_media_internal.legacy_docs
  WHERE strpos(doc,p_owner::text||'/')>0
 ), raw AS (
  SELECT m[1] path,count(*) n FROM docs CROSS JOIN LATERAL
  regexp_matches(doc,'([0-9a-f-]{36}/[0-9a-f-]{36}[.](?:png|jpg|jpeg|webp|gif))','g') m
  WHERE split_part(m[1],'/',1)=p_owner::text GROUP BY 1
 ), hits AS (
  SELECT m[1] path,t,id,u,active,count(*) n FROM docs CROSS JOIN LATERAL
  regexp_matches(doc,caderno_media_internal.legacy_pattern(p_origin),'g') m
  WHERE split_part(m[1],'/',1)=p_owner::text GROUP BY 1,2,3,4,5
 ), grouped AS (
  SELECT path,sum(n) n,bool_and(active AND u IS NOT NULL) valid,
  bool_or(u<>p_owner) foreign_ref,
  bool_and(u=p_owner OR t IN ('summaries','flashcards','questions','public_questions')) supported,
  jsonb_agg(jsonb_build_object('table',t,'id',id,'count',n,'owner',u) ORDER BY t,id) refs
  FROM hits GROUP BY path
 )
 SELECT coalesce(jsonb_agg(jsonb_build_object('path',g.path,'mime',lower(o.metadata->>'mimetype'),'refs',g.refs)
  ORDER BY g.path),'[]'::jsonb)
 FROM grouped g JOIN raw r ON r.path=g.path AND r.n=g.n
 JOIN storage.objects o ON o.bucket_id='question-images' AND o.name=g.path
 WHERE g.valid AND g.foreign_ref AND g.supported
 AND g.path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}[.](png|jpg|jpeg|webp|gif)$'
 AND lower(o.metadata->>'mimetype') IN ('image/png','image/jpeg','image/webp','image/gif')
 AND NOT EXISTS(SELECT 1 FROM caderno_media_internal.assets a WHERE a.object_path=g.path)
 AND NOT EXISTS(SELECT 1 FROM caderno_media_internal.legacy_migrations m WHERE m.old_path=g.path)
 AND NOT EXISTS(SELECT 1 FROM caderno_media_internal.legacy_reservations v WHERE v.old_path=g.path OR v.new_path=g.path);
$manifest$;
REVOKE ALL ON FUNCTION caderno_media_internal.shared_legacy_manifest(text,uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION caderno_media_internal.start_shared_legacy_job(p_origin text,p_owner uuid,p_token_hash text,p_manifest_hash text,p_expected_count int) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $start$
DECLARE jid uuid; manifest jsonb; n integer;
BEGIN
 IF p_owner IS NULL OR p_token_hash IS NULL OR p_token_hash !~ '^[a-f0-9]{64}$'
 OR p_manifest_hash IS NULL OR p_manifest_hash !~ '^[a-f0-9]{64}$'
 OR p_expected_count IS NULL OR p_expected_count NOT BETWEEN 1 AND 1000 THEN RAISE EXCEPTION 'Manifesto inválido.'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('caderno_media_legacy_job',0));
 IF EXISTS(SELECT 1 FROM caderno_media_internal.legacy_jobs WHERE state='active' AND expires_at>now())
 OR EXISTS(SELECT 1 FROM caderno_media_internal.legacy_job_items WHERE state='running' AND lease_until>now()) THEN RAISE EXCEPTION 'Já existe uma operação ativa.'; END IF;
 manifest:=caderno_media_internal.shared_legacy_manifest(p_origin,p_owner);
 IF jsonb_array_length(manifest)<>p_expected_count OR encode(sha256(convert_to(manifest::text,'UTF8')),'hex')<>p_manifest_hash
 THEN RAISE EXCEPTION 'Manifesto mudou. Refazer auditoria e conferir autorização.'; END IF;
 INSERT INTO caderno_media_internal.legacy_jobs(token_hash,origin,shared_owner) VALUES(p_token_hash,p_origin,p_owner) RETURNING id INTO jid;
 INSERT INTO caderno_media_internal.legacy_job_items(job_id,ordinal,old_path,new_path,mime,refs)
 SELECT jid,k::int,x->>'path',p_owner::text||'/'||gen_random_uuid()::text||'.'||split_part(x->>'path','.',2),x->>'mime',x->'refs'
 FROM jsonb_array_elements(manifest) WITH ORDINALITY v(x,k);
 GET DIAGNOSTICS n=ROW_COUNT;
 RETURN jsonb_build_object('job_id',jid,'count',n);
END $start$;
REVOKE ALL ON FUNCTION caderno_media_internal.start_shared_legacy_job(text,uuid,text,text,int) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.caderno_media_legacy_commit(p_origin text,p_old text,p_new text,p_sha256 text,p_refs jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $commit$
<<migration>>
DECLARE pat text:=caderno_media_internal.legacy_pattern(p_origin,p_old); u uuid;
 aid uuid; url text; dest_type text; src_type text; src_size text; dst_size text;
 i jsonb; t text; rid uuid; expected integer; actual integer; owned uuid;
 alive boolean; sets text; f text; typ text; changed integer:=0; n integer;
 old_migration caderno_media_internal.legacy_migrations%ROWTYPE;
 shared boolean:=false;
BEGIN
 IF p_old IS NULL OR p_new IS NULL OR p_new=p_old OR p_new !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}[.](png|jpg|jpeg|webp|gif)$'
 OR split_part(p_old,'/',1)<>split_part(p_new,'/',1) OR split_part(p_old,'.',2)<>split_part(p_new,'.',2)
 OR p_sha256 IS NULL OR p_sha256 !~ '^[a-f0-9]{64}$'
 OR jsonb_typeof(p_refs) IS DISTINCT FROM 'array' OR jsonb_array_length(p_refs) NOT BETWEEN 1 AND 500
 THEN RAISE EXCEPTION 'Manifesto inválido.'; END IF;
 u:=split_part(p_old,'/',1)::uuid;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_old,0));
 SELECT * INTO old_migration FROM caderno_media_internal.legacy_migrations WHERE old_path=p_old;
 IF FOUND THEN
  IF old_migration.new_path<>p_new OR old_migration.sha256<>p_sha256 THEN RAISE EXCEPTION 'Migração já registrada com outra cópia.'; END IF;
  RETURN jsonb_build_object('status','already_committed','rows',old_migration.row_count);
 END IF;
 SELECT EXISTS(SELECT 1 FROM caderno_media_internal.legacy_job_items ji JOIN caderno_media_internal.legacy_jobs j ON j.id=ji.job_id
 WHERE j.shared_owner=u AND j.origin=p_origin AND j.state='active' AND j.expires_at>now()
 AND ji.state='running' AND ji.lease_until>now() AND ji.old_path=p_old AND ji.new_path=p_new
 AND ji.sha256=p_sha256 AND ji.refs=p_refs) INTO shared;
 IF NOT EXISTS(SELECT 1 FROM caderno_media_internal.legacy_reservations WHERE old_path=p_old AND new_path=p_new AND sha256=p_sha256) THEN RAISE EXCEPTION 'Reserva não confirmada.'; END IF;
 IF EXISTS(SELECT 1 FROM caderno_media_internal.assets WHERE object_path IN(p_old,p_new)) THEN RAISE EXCEPTION 'Arquivo já gerenciado.'; END IF;
 SELECT lower(metadata->>'mimetype'),metadata->>'size' INTO src_type,src_size FROM storage.objects WHERE bucket_id='question-images' AND name=p_old;
 SELECT lower(metadata->>'mimetype'),metadata->>'size' INTO dest_type,dst_size FROM storage.objects WHERE bucket_id='question-images' AND name=p_new;
 IF src_type IS NULL OR src_type NOT IN ('image/png','image/jpeg','image/webp','image/gif') OR src_type IS DISTINCT FROM dest_type
 OR src_size IS NULL OR src_size !~ '^[0-9]+$' OR src_size::bigint<=0 OR src_size IS DISTINCT FROM dst_size
 THEN RAISE EXCEPTION 'Cópia ausente ou metadados divergentes.'; END IF;
 INSERT INTO caderno_media_internal.assets(owner_id,object_path,origin,first_linked_at)
 SELECT u,p_new,origin,now() FROM caderno_media_internal.settings WHERE singleton RETURNING id,origin||'/api/media/'||id::text INTO aid,url;
 IF aid IS NULL THEN RAISE EXCEPTION 'Registro indisponível.'; END IF;
 FOR i IN SELECT value FROM jsonb_array_elements(p_refs) ORDER BY value->>'table',value->>'id' LOOP
  t:=i->>'table'; rid:=(i->>'id')::uuid; expected:=(i->>'count')::integer;
  IF cardinality(caderno_media_internal.legacy_fields(t))=0 OR rid IS NULL OR expected IS NULL OR expected<1 THEN RAISE EXCEPTION 'Referência inválida.'; END IF;
  EXECUTE format('SELECT count(*) FROM (SELECT id FROM public.%I WHERE id=$1 FOR UPDATE) x',t) INTO n USING rid;
  IF n<>1 THEN RAISE EXCEPTION 'Registro alterado; refaça o inventário.'; END IF;
  SELECT d.u,d.active,(SELECT count(*) FROM regexp_matches(d.doc,pat,'g')) INTO owned,alive,actual FROM caderno_media_internal.legacy_docs d WHERE d.t=migration.t AND d.id=rid;
  IF (owned IS DISTINCT FROM u AND NOT shared) OR (shared AND owned IS DISTINCT FROM (i->>'owner')::uuid) OR owned IS NULL OR alive IS DISTINCT FROM true OR actual IS DISTINCT FROM expected THEN RAISE EXCEPTION 'Vínculo alterado; refaça o inventário.'; END IF;
  -- Explicit owner approval covers only the accounts in the frozen job rows.
  IF owned<>u THEN
   INSERT INTO caderno_media_internal.copy_grants(asset_id,owner_id) VALUES(aid,owned) ON CONFLICT DO NOTHING;
  END IF;
  sets:='';
  FOREACH f IN ARRAY caderno_media_internal.legacy_fields(t) LOOP
   SELECT data_type INTO typ FROM information_schema.columns WHERE table_schema='public' AND table_name=t AND column_name=f;
   IF typ='text' THEN sets:=sets||format('%I=regexp_replace(%I,$1,$2,''g''),',f,f);
   ELSIF typ='jsonb' THEN sets:=sets||format('%I=regexp_replace(%I::text,$1,$2,''g'')::jsonb,',f,f);
   ELSIF typ='ARRAY' THEN sets:=sets||format('%I=CASE WHEN %I IS NULL THEN NULL ELSE ARRAY(SELECT regexp_replace(x,$1,$2,''g'') FROM unnest(%I) WITH ORDINALITY v(x,k) ORDER BY k) END,',f,f,f);
   ELSE RAISE EXCEPTION 'Tipo de coluna não previsto.'; END IF;
  END LOOP;
  EXECUTE format('UPDATE public.%I SET %s WHERE id=$3',t,left(sets,-1)) USING pat,url,rid;
  IF NOT EXISTS(SELECT 1 FROM caderno_media_internal.refs r WHERE r.asset_id=aid AND r.source_table=t AND r.source_id=rid AND r.owner_id=owned) THEN RAISE EXCEPTION 'Novo vínculo não confirmado.'; END IF;
  IF EXISTS(SELECT 1 FROM caderno_media_internal.legacy_docs d WHERE d.t=migration.t AND d.id=rid AND d.doc~pat) THEN RAISE EXCEPTION 'Referência antiga não substituída.'; END IF;
  changed:=changed+1;
 END LOOP;
 INSERT INTO caderno_media_internal.legacy_migrations VALUES(p_old,p_new,aid,p_sha256,now(),changed);
 RETURN jsonb_build_object('status','committed','rows',changed);
END $commit$;
REVOKE ALL ON FUNCTION public.caderno_media_legacy_commit(text,text,text,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.caderno_media_legacy_commit(text,text,text,text,jsonb) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
