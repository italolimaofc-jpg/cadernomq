-- Revocation of a fixed, operator-authorized legacy manifest. No files are
-- removed by installing SQL. Only the leased Storage API worker may remove an
-- original, after a byte-for-byte check of both copies.
BEGIN;
CREATE TABLE caderno_media_internal.retire_jobs(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), token_hash text UNIQUE NOT NULL CHECK(token_hash~'^[a-f0-9]{64}$'),
 state text NOT NULL DEFAULT 'review' CHECK(state IN('review','pilot','pilot_done','active','paused','done','cancelled')),
 expires_at timestamptz NOT NULL DEFAULT now()+interval '4 hours',created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE caderno_media_internal.retire_items(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),job_id uuid NOT NULL REFERENCES caderno_media_internal.retire_jobs(id),
 ordinal int NOT NULL, source_path text UNIQUE NOT NULL, target_bucket text NOT NULL CHECK(target_bucket IN('question-images','caderno-legacy-backup')),
 target_path text NOT NULL, sha256 text NOT NULL CHECK(sha256~'^[a-f0-9]{64}$'),
 mime text NOT NULL, bytes bigint NOT NULL CHECK(bytes BETWEEN 1 AND 10485760),etag text NOT NULL,
 state text NOT NULL DEFAULT 'pending' CHECK(state IN('pending','running','done','blocked')),
 lease uuid,lease_until timestamptz,attempts int NOT NULL DEFAULT 0,checked_at timestamptz,revoked_at timestamptz,error_code text,pilot_link_denied boolean,
 UNIQUE(job_id,ordinal),CHECK(source_path<>target_path OR target_bucket<>'question-images')
);
CREATE INDEX retire_items_filename_idx ON caderno_media_internal.retire_items((split_part(split_part(source_path,'/',2),'.',1)));
ALTER TABLE caderno_media_internal.retire_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE caderno_media_internal.retire_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON caderno_media_internal.retire_jobs,caderno_media_internal.retire_items FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION caderno_media_internal.retire_manifest(p_backup_job uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $manifest$
 WITH candidates AS (
 SELECT m.old_path source_path,'question-images'::text target_bucket,m.new_path target_path,m.sha256,0 kind
 FROM caderno_media_internal.legacy_migrations m JOIN caderno_media_internal.assets a ON a.id=m.asset_id AND a.object_path=m.new_path
 WHERE EXISTS(SELECT 1 FROM caderno_media_internal.refs r WHERE r.asset_id=m.asset_id)
 UNION ALL
 SELECT i.source_path,'caderno-legacy-backup',i.backup_path,i.sha256,1
 FROM caderno_media_internal.backup_items i JOIN caderno_media_internal.backup_jobs j ON j.id=i.job_id
 WHERE i.job_id=p_backup_job AND j.state='done' AND i.state='done' AND i.verified_at IS NOT NULL
 ), matched AS (
 SELECT c.*,lower(o.metadata->>'mimetype') mime,o.metadata->>'size' bytes,o.metadata->>'eTag' etag,
 row_number() OVER(PARTITION BY kind ORDER BY c.source_path) rn
 FROM candidates c JOIN storage.objects o ON o.bucket_id='question-images' AND o.name=c.source_path
 JOIN storage.objects b ON b.bucket_id=c.target_bucket AND b.name=c.target_path
 WHERE o.metadata->>'size'=b.metadata->>'size' AND lower(o.metadata->>'mimetype')=lower(b.metadata->>'mimetype')
 AND o.metadata->>'eTag'=b.metadata->>'eTag' AND c.sha256~'^[a-f0-9]{64}$'
 AND NOT EXISTS(SELECT 1 FROM caderno_media_internal.retire_items i WHERE i.source_path=c.source_path)
 )
 SELECT coalesce(jsonb_agg(jsonb_build_object('source',source_path,'bucket',target_bucket,'target',target_path,'sha256',sha256,'mime',mime,'bytes',bytes,'etag',etag)
 ORDER BY CASE WHEN (kind=0 AND rn<=3) OR (kind=1 AND rn<=2) THEN 0 ELSE 1 END,kind,source_path),'[]'::jsonb) FROM matched;
$manifest$;
REVOKE ALL ON FUNCTION caderno_media_internal.retire_manifest(uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION caderno_media_internal.start_retire_job(p_backup_job uuid,p_token_hash text,p_manifest_hash text,p_expected_count int) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $start$
DECLARE jid uuid; manifest jsonb;
BEGIN
 IF p_token_hash IS NULL OR p_token_hash !~ '^[a-f0-9]{64}$' OR p_manifest_hash IS NULL OR p_manifest_hash !~ '^[a-f0-9]{64}$'
 OR p_expected_count IS NULL OR p_expected_count NOT BETWEEN 5 AND 2000 THEN RAISE EXCEPTION 'Manifesto inválido.'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('caderno_media_retire_job',0));
 IF EXISTS(SELECT 1 FROM caderno_media_internal.retire_jobs WHERE state IN('review','pilot','pilot_done','active') AND expires_at>now()) THEN RAISE EXCEPTION 'Operação ativa.'; END IF;
 manifest:=caderno_media_internal.retire_manifest(p_backup_job);
 IF jsonb_array_length(manifest)<>p_expected_count OR encode(sha256(convert_to(manifest::text,'UTF8')),'hex')<>p_manifest_hash THEN RAISE EXCEPTION 'Manifesto alterado.'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(manifest) x WHERE x->>'source' !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}[.](png|jpg|jpeg|webp|gif)$'
 OR x->>'mime' NOT IN('image/png','image/jpeg','image/webp','image/gif') OR x->>'bytes' !~ '^[0-9]+$' OR (x->>'bytes')::bigint NOT BETWEEN 1 AND 10485760 OR x->>'etag' IS NULL) THEN RAISE EXCEPTION 'Objeto inválido.'; END IF;
 INSERT INTO caderno_media_internal.retire_jobs(token_hash) VALUES(p_token_hash) RETURNING id INTO jid;
 INSERT INTO caderno_media_internal.retire_items(job_id,ordinal,source_path,target_bucket,target_path,sha256,mime,bytes,etag)
 SELECT jid,k::int,x->>'source',x->>'bucket',x->>'target',x->>'sha256',x->>'mime',(x->>'bytes')::bigint,x->>'etag'
 FROM jsonb_array_elements(manifest) WITH ORDINALITY v(x,k);
 RETURN jsonb_build_object('job_id',jid,'count',jsonb_array_length(manifest),'status','review');
END $start$;
REVOKE ALL ON FUNCTION caderno_media_internal.start_retire_job(uuid,text,text,int) FROM PUBLIC,anon,authenticated,service_role;

-- Prevent reusing the old paths, including stale app uploads/registration.
CREATE OR REPLACE FUNCTION public.caderno_media_legacy_read(p_path text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $read$
 SELECT auth.uid() IS NOT NULL AND split_part(p_path,'/',1)=auth.uid()::text
 AND NOT EXISTS(SELECT 1 FROM caderno_media_internal.assets a WHERE a.object_path=p_path)
 AND NOT EXISTS(SELECT 1 FROM caderno_media_internal.legacy_reservations r WHERE r.new_path=p_path)
 AND NOT EXISTS(SELECT 1 FROM caderno_media_internal.retire_items i WHERE i.source_path=p_path)
$read$;
CREATE OR REPLACE FUNCTION public.caderno_media_can_delete(p_path text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $delete$
 SELECT auth.uid() IS NOT NULL AND split_part(p_path,'/',1)=auth.uid()::text
 AND NOT EXISTS(SELECT 1 FROM caderno_media_internal.assets a JOIN caderno_media_internal.refs r ON r.asset_id=a.id WHERE a.object_path=p_path)
 AND NOT EXISTS(SELECT 1 FROM caderno_media_internal.legacy_reservations r WHERE r.new_path=p_path)
 AND NOT EXISTS(SELECT 1 FROM caderno_media_internal.retire_items i WHERE i.source_path=p_path OR (i.target_bucket='question-images' AND i.target_path=p_path AND i.state<>'done'))
$delete$;
CREATE FUNCTION caderno_media_internal.guard_retired_asset() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $guard$
BEGIN
 IF EXISTS(SELECT 1 FROM caderno_media_internal.retire_items i WHERE i.source_path=NEW.object_path) THEN RAISE EXCEPTION 'Endereço de imagem antigo desativado.'; END IF;
 RETURN NEW;
END $guard$;
CREATE TRIGGER guard_retired_asset BEFORE INSERT OR UPDATE OF object_path ON caderno_media_internal.assets FOR EACH ROW EXECUTE FUNCTION caderno_media_internal.guard_retired_asset();
REVOKE ALL ON FUNCTION caderno_media_internal.guard_retired_asset() FROM PUBLIC,anon,authenticated;

-- Guard ALL existing public text/JSON/array-bearing tables against reintroducing
-- a previously frozen path. New managed URLs and ordinary text are unaffected.
CREATE FUNCTION caderno_media_internal.guard_retired_reference() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $guard$
DECLARE doc text:=to_jsonb(NEW)::text;
BEGIN
 IF doc !~* '(png|jpe?g|webp|gif)' THEN RETURN NEW; END IF;
 IF EXISTS(SELECT 1 FROM regexp_matches(doc,
 '([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:[.]|%2e)(?:png|jpg|jpeg|webp|gif)','gi') m
 JOIN caderno_media_internal.retire_items i ON split_part(split_part(i.source_path,'/',2),'.',1)=lower(m[1])) THEN RAISE EXCEPTION 'Imagem com endereço antigo. Atualize os materiais antes de salvar.'; END IF;
 RETURN NEW;
END $guard$;
REVOKE ALL ON FUNCTION caderno_media_internal.guard_retired_reference() FROM PUBLIC,anon,authenticated;
DO $triggers$
DECLARE rec record;
BEGIN
 FOR rec IN SELECT t.table_name,string_agg(format('%I',c.column_name),',' ORDER BY c.ordinal_position) cols
 FROM information_schema.tables t JOIN information_schema.columns c USING(table_schema,table_name)
 WHERE t.table_schema='public' AND t.table_type='BASE TABLE' AND c.data_type IN('text','character varying','jsonb','json','ARRAY') GROUP BY t.table_name
 LOOP
  EXECUTE format('CREATE TRIGGER guard_retired_reference BEFORE INSERT OR UPDATE OF %s ON public.%I FOR EACH ROW EXECUTE FUNCTION caderno_media_internal.guard_retired_reference()',rec.cols,rec.table_name);
 END LOOP;
END $triggers$;

-- After the freeze transaction commits, check every public text/JSON/array
-- field once against file basenames, including URL-encoded periods.
CREATE FUNCTION caderno_media_internal.retire_assert_no_refs(p_job uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $audit$
DECLARE docs text; hits bigint;
BEGIN
 SELECT string_agg(format('SELECT concat_ws('' '',%s) doc FROM public.%I',cols,table_name),' UNION ALL ')
 INTO docs FROM (SELECT t.table_name,string_agg(format('%I::text',c.column_name),',' ORDER BY c.ordinal_position) cols
 FROM information_schema.tables t JOIN information_schema.columns c USING(table_schema,table_name)
 WHERE t.table_schema='public' AND t.table_type='BASE TABLE' AND c.data_type IN('text','character varying','jsonb','json','ARRAY') GROUP BY t.table_name) d;
 IF docs IS NULL THEN RAISE EXCEPTION 'Catálogo indisponível.'; END IF;
 EXECUTE format($query$ SELECT count(*) FROM (%s) d CROSS JOIN LATERAL regexp_matches(d.doc,
 '([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:[.]|%%2e)(?:png|jpg|jpeg|webp|gif)','gi') m
 JOIN caderno_media_internal.retire_items i ON i.job_id=$1 AND split_part(split_part(i.source_path,'/',2),'.',1)=lower(m[1])
 WHERE d.doc~*'(png|jpe?g|webp|gif)' $query$,docs) INTO hits USING p_job;
 IF hits<>0 THEN RAISE EXCEPTION 'Ainda há referências a caminhos antigos. Nenhuma remoção autorizada.'; END IF;
END $audit$;
REVOKE ALL ON FUNCTION caderno_media_internal.retire_assert_no_refs(uuid) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION caderno_media_internal.activate_retire_job(p_job uuid,p_phase text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $activate$
DECLARE j caderno_media_internal.retire_jobs%ROWTYPE;
BEGIN
 SELECT * INTO j FROM caderno_media_internal.retire_jobs WHERE id=p_job FOR UPDATE;
 IF NOT FOUND OR j.expires_at<=now() THEN RAISE EXCEPTION 'Operação indisponível.'; END IF;
 IF p_phase='pilot' AND j.state='review' THEN
  PERFORM caderno_media_internal.retire_assert_no_refs(p_job);
  UPDATE caderno_media_internal.retire_jobs SET state='pilot' WHERE id=p_job;
 ELSIF p_phase='full' AND j.state='pilot_done' AND (SELECT count(*) FROM caderno_media_internal.retire_items WHERE job_id=p_job AND ordinal<=5 AND state='done' AND pilot_link_denied)=5 THEN
  PERFORM caderno_media_internal.retire_assert_no_refs(p_job);
  UPDATE caderno_media_internal.retire_jobs SET state='active' WHERE id=p_job;
 ELSE RAISE EXCEPTION 'Fase inválida ou piloto não verificado.'; END IF;
 RETURN jsonb_build_object('status',p_phase);
END $activate$;
REVOKE ALL ON FUNCTION caderno_media_internal.activate_retire_job(uuid,text) FROM PUBLIC,anon,authenticated,service_role;

-- Metadata is rechecked immediately before the Storage delete. New targets
-- retain live refs; backup targets remain private. Never delete a new target.
CREATE FUNCTION caderno_media_internal.retire_pair_intact(p_item uuid,p_require_source boolean) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $pair$
 SELECT EXISTS(SELECT 1 FROM caderno_media_internal.retire_items i
 JOIN storage.objects b ON b.bucket_id=i.target_bucket AND b.name=i.target_path
 WHERE i.id=p_item AND lower(b.metadata->>'mimetype')=i.mime AND b.metadata->>'size'=i.bytes::text AND b.metadata->>'eTag'=i.etag
 AND (NOT p_require_source OR EXISTS(SELECT 1 FROM storage.objects o WHERE o.bucket_id='question-images' AND o.name=i.source_path AND lower(o.metadata->>'mimetype')=i.mime AND o.metadata->>'size'=i.bytes::text AND o.metadata->>'eTag'=i.etag))
 AND (i.target_bucket='caderno-legacy-backup' OR EXISTS(SELECT 1 FROM caderno_media_internal.assets a JOIN caderno_media_internal.refs r ON r.asset_id=a.id WHERE a.object_path=i.target_path))
 AND NOT EXISTS(SELECT 1 FROM caderno_media_internal.assets a WHERE a.object_path=i.source_path));
$pair$;
REVOKE ALL ON FUNCTION caderno_media_internal.retire_pair_intact(uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.caderno_media_retire_claim(p_token_hash text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $claim$
DECLARE j caderno_media_internal.retire_jobs%ROWTYPE; i caderno_media_internal.retire_items%ROWTYPE; l uuid;
BEGIN
 SELECT * INTO j FROM caderno_media_internal.retire_jobs WHERE token_hash=p_token_hash FOR UPDATE;
 IF NOT FOUND OR j.expires_at<=now() OR j.state='cancelled' THEN RETURN NULL; END IF;
 IF j.state NOT IN('pilot','active') THEN RETURN jsonb_build_object('status',j.state); END IF;
 IF (SELECT count(*) FROM caderno_media_internal.retire_items WHERE job_id=j.id AND state='running' AND lease_until>now())>=3 THEN RETURN jsonb_build_object('status','busy'); END IF;
 SELECT * INTO i FROM caderno_media_internal.retire_items WHERE job_id=j.id AND (j.state='active' OR ordinal<=5)
 AND (state='pending' OR (state='running' AND lease_until<=now())) ORDER BY ordinal LIMIT 1 FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','busy'); END IF;
 IF i.attempts>=3 THEN UPDATE caderno_media_internal.retire_items SET state='blocked',error_code='lease_exhausted' WHERE id=i.id;
 UPDATE caderno_media_internal.retire_jobs SET state='paused' WHERE id=j.id; RETURN jsonb_build_object('status','paused'); END IF;
 l:=gen_random_uuid();
 UPDATE caderno_media_internal.retire_items SET state='running',lease=l,lease_until=now()+interval '2 minutes',attempts=attempts+1 WHERE id=i.id;
 RETURN jsonb_build_object('status','claimed','item',i.id,'lease',l,'path',i.source_path,'target_bucket',i.target_bucket,'target',i.target_path,'mime',i.mime,'bytes',i.bytes,'sha256',i.sha256,'pilot',i.ordinal<=5,'previously_checked',i.checked_at IS NOT NULL);
END $claim$;
REVOKE ALL ON FUNCTION public.caderno_media_retire_claim(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.caderno_media_retire_claim(text) TO service_role;

CREATE FUNCTION public.caderno_media_retire_checked(p_token_hash text,p_item uuid,p_lease uuid,p_sha256 text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $check$
DECLARE j uuid; i caderno_media_internal.retire_items%ROWTYPE;
BEGIN
 SELECT id INTO j FROM caderno_media_internal.retire_jobs WHERE token_hash=p_token_hash AND state IN('pilot','active') AND expires_at>now() FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 SELECT * INTO i FROM caderno_media_internal.retire_items WHERE id=p_item AND job_id=j AND state='running' AND lease=p_lease AND lease_until>now() FOR UPDATE;
 IF NOT FOUND OR i.sha256 IS DISTINCT FROM p_sha256 OR NOT caderno_media_internal.retire_pair_intact(i.id,true) THEN RETURN false; END IF;
 UPDATE caderno_media_internal.retire_items SET checked_at=now() WHERE id=i.id;
 RETURN true;
END $check$;
REVOKE ALL ON FUNCTION public.caderno_media_retire_checked(text,uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.caderno_media_retire_checked(text,uuid,uuid,text) TO service_role;

CREATE FUNCTION public.caderno_media_retire_finish(p_token_hash text,p_item uuid,p_lease uuid,p_code text,p_link_denied boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $finish$
DECLARE j uuid; i caderno_media_internal.retire_items%ROWTYPE; completed int; remaining int; current_state text;
BEGIN
 IF p_code IS NULL OR p_code NOT IN('ok','preflight_failed','delete_failed','verify_failed','invalid') THEN RETURN NULL; END IF;
 SELECT id,state INTO j,current_state FROM caderno_media_internal.retire_jobs WHERE token_hash=p_token_hash AND state IN('pilot','active','paused') AND expires_at>now() FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT * INTO i FROM caderno_media_internal.retire_items WHERE id=p_item AND job_id=j AND state='running' AND lease=p_lease AND lease_until>now() FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF p_code='ok' AND (i.checked_at IS NULL OR NOT caderno_media_internal.retire_pair_intact(i.id,false) OR
 EXISTS(SELECT 1 FROM storage.objects o WHERE o.bucket_id='question-images' AND o.name=i.source_path)
 OR (i.ordinal<=5 AND p_link_denied IS DISTINCT FROM true)) THEN p_code:='verify_failed'; END IF;
 IF p_code='ok' THEN UPDATE caderno_media_internal.retire_items SET state='done',revoked_at=now(),pilot_link_denied=p_link_denied,lease=NULL,lease_until=NULL WHERE id=i.id;
 ELSE UPDATE caderno_media_internal.retire_items SET state='blocked',error_code=p_code,lease=NULL,lease_until=NULL WHERE id=i.id;
  UPDATE caderno_media_internal.retire_jobs SET state='paused' WHERE id=j;current_state:='paused';
 END IF;
 SELECT count(*) FILTER(WHERE state='done'),count(*) FILTER(WHERE state<>'done') INTO completed,remaining FROM caderno_media_internal.retire_items WHERE job_id=j;
 IF remaining=0 THEN UPDATE caderno_media_internal.retire_jobs SET state='done' WHERE id=j;current_state:='done';
 ELSIF current_state='pilot' AND (SELECT count(*) FROM caderno_media_internal.retire_items WHERE job_id=j AND ordinal<=5 AND state='done')=5 THEN
  UPDATE caderno_media_internal.retire_jobs SET state='pilot_done' WHERE id=j;current_state:='pilot_done';
 END IF;
 RETURN jsonb_build_object('status',CASE WHEN current_state IN('pilot','active') THEN 'progress' ELSE current_state END,'completed',completed,'remaining',remaining);
END $finish$;
REVOKE ALL ON FUNCTION public.caderno_media_retire_finish(text,uuid,uuid,text,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.caderno_media_retire_finish(text,uuid,uuid,text,boolean) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
