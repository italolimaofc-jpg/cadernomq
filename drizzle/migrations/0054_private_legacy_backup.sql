-- Private backup of an explicitly audited legacy inventory. Never deletes or
-- rewrites source objects/materials. No app-user read or write access.
BEGIN;
INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
VALUES('caderno-legacy-backup','caderno-legacy-backup',false,10485760,ARRAY['image/png','image/jpeg','image/webp','image/gif']);
CREATE POLICY "deny app access to legacy backup" ON storage.objects AS RESTRICTIVE
FOR ALL TO anon,authenticated
USING(bucket_id<>'caderno-legacy-backup') WITH CHECK(bucket_id<>'caderno-legacy-backup');

CREATE TABLE caderno_media_internal.backup_jobs(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), token_hash text UNIQUE NOT NULL CHECK(token_hash~'^[a-f0-9]{64}$'),
 state text NOT NULL DEFAULT 'active' CHECK(state IN('active','paused','done','cancelled')),
 expires_at timestamptz NOT NULL DEFAULT now()+interval '4 hours',
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE caderno_media_internal.backup_items(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), job_id uuid NOT NULL REFERENCES caderno_media_internal.backup_jobs(id),
 ordinal int NOT NULL, source_path text NOT NULL, backup_path text NOT NULL UNIQUE,
 mime text NOT NULL, bytes bigint NOT NULL CHECK(bytes BETWEEN 1 AND 10485760), etag text NOT NULL,
 state text NOT NULL DEFAULT 'pending' CHECK(state IN('pending','running','done','blocked')),
 lease uuid, lease_until timestamptz, attempts int NOT NULL DEFAULT 0, sha256 text CHECK(sha256~'^[a-f0-9]{64}$'),
 error_code text, verified_at timestamptz, UNIQUE(job_id,ordinal), UNIQUE(job_id,source_path)
);
ALTER TABLE caderno_media_internal.backup_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE caderno_media_internal.backup_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON caderno_media_internal.backup_jobs,caderno_media_internal.backup_items FROM PUBLIC,anon,authenticated,service_role;

-- Only unmanaged Storage objects. No eligibility for deletion is implied.
CREATE FUNCTION caderno_media_internal.backup_manifest() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $manifest$
 SELECT coalesce(jsonb_agg(jsonb_build_object('path',o.name,'mime',lower(o.metadata->>'mimetype'),
 'bytes',o.metadata->>'size','etag',o.metadata->>'eTag') ORDER BY o.name),'[]'::jsonb)
 FROM storage.objects o WHERE o.bucket_id='question-images'
 AND NOT EXISTS(SELECT 1 FROM caderno_media_internal.assets a WHERE a.object_path=o.name)
 AND NOT EXISTS(SELECT 1 FROM caderno_media_internal.legacy_migrations m WHERE m.old_path=o.name)
 AND NOT EXISTS(SELECT 1 FROM caderno_media_internal.legacy_reservations r WHERE r.new_path=o.name);
$manifest$;
REVOKE ALL ON FUNCTION caderno_media_internal.backup_manifest() FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION caderno_media_internal.start_backup_job(p_token_hash text,p_manifest_hash text,p_expected_count int) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $start$
DECLARE manifest jsonb; jid uuid;
BEGIN
 IF p_token_hash IS NULL OR p_token_hash !~ '^[a-f0-9]{64}$' OR p_manifest_hash IS NULL OR p_manifest_hash !~ '^[a-f0-9]{64}$'
 OR p_expected_count IS NULL OR p_expected_count NOT BETWEEN 1 AND 1000 THEN RAISE EXCEPTION 'Manifesto inválido.'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('caderno_media_backup_job',0));
 IF EXISTS(SELECT 1 FROM caderno_media_internal.backup_jobs WHERE state='active' AND expires_at>now())
 OR EXISTS(SELECT 1 FROM caderno_media_internal.backup_items WHERE state='running' AND lease_until>now()) THEN RAISE EXCEPTION 'Backup ativo.'; END IF;
 manifest:=caderno_media_internal.backup_manifest();
 IF jsonb_array_length(manifest)<>p_expected_count OR encode(sha256(convert_to(manifest::text,'UTF8')),'hex')<>p_manifest_hash THEN
  RAISE EXCEPTION 'Inventário alterado; conferir novamente.'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(manifest) x WHERE x->>'path' !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}[.](png|jpg|jpeg|webp|gif)$'
 OR x->>'mime' NOT IN('image/png','image/jpeg','image/webp','image/gif') OR x->>'etag' IS NULL OR x->>'bytes' IS NULL
 OR x->>'bytes' !~ '^[0-9]+$' OR (x->>'bytes')::bigint NOT BETWEEN 1 AND 10485760) THEN RAISE EXCEPTION 'Objeto inválido.'; END IF;
 INSERT INTO caderno_media_internal.backup_jobs(token_hash) VALUES(p_token_hash) RETURNING id INTO jid;
 INSERT INTO caderno_media_internal.backup_items(job_id,ordinal,source_path,backup_path,mime,bytes,etag)
 SELECT jid,k::int,x->>'path',jid::text||'/'||(x->>'path'),x->>'mime',(x->>'bytes')::bigint,x->>'etag'
 FROM jsonb_array_elements(manifest) WITH ORDINALITY v(x,k);
 RETURN jsonb_build_object('job_id',jid,'count',jsonb_array_length(manifest));
END $start$;
REVOKE ALL ON FUNCTION caderno_media_internal.start_backup_job(text,text,int) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.caderno_media_backup_claim(p_token_hash text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $claim$
DECLARE j caderno_media_internal.backup_jobs%ROWTYPE; i caderno_media_internal.backup_items%ROWTYPE; l uuid;
BEGIN
 SELECT * INTO j FROM caderno_media_internal.backup_jobs WHERE token_hash=p_token_hash FOR UPDATE;
 IF NOT FOUND OR j.expires_at<=now() OR j.state='cancelled' THEN RETURN NULL; END IF;
 IF j.state<>'active' THEN RETURN jsonb_build_object('status',j.state); END IF;
 IF (SELECT count(*) FROM caderno_media_internal.backup_items WHERE job_id=j.id AND state='running' AND lease_until>now())>=3 THEN RETURN jsonb_build_object('status','busy'); END IF;
 SELECT * INTO i FROM caderno_media_internal.backup_items WHERE job_id=j.id AND (state='pending' OR (state='running' AND lease_until<=now())) ORDER BY ordinal LIMIT 1 FOR UPDATE;
 IF NOT FOUND THEN
  IF EXISTS(SELECT 1 FROM caderno_media_internal.backup_items WHERE job_id=j.id AND state<>'done') THEN RETURN jsonb_build_object('status','busy'); END IF;
  UPDATE caderno_media_internal.backup_jobs SET state='done' WHERE id=j.id;
  RETURN jsonb_build_object('status','done');
 END IF;
 IF i.attempts>=3 THEN
  UPDATE caderno_media_internal.backup_items SET state='blocked',error_code='lease_exhausted' WHERE id=i.id;
  UPDATE caderno_media_internal.backup_jobs SET state='paused' WHERE id=j.id;
  RETURN jsonb_build_object('status','paused');
 END IF;
 l:=gen_random_uuid();
 UPDATE caderno_media_internal.backup_items SET lease=l,lease_until=now()+interval '2 minutes',attempts=attempts+1,state='running' WHERE id=i.id;
 RETURN jsonb_build_object('status','claimed','job',j.id,'item',i.id,'lease',l,'path',i.source_path,'destination',i.backup_path,'mime',i.mime,'bytes',i.bytes,'sha256',i.sha256);
END $claim$;
REVOKE ALL ON FUNCTION public.caderno_media_backup_claim(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.caderno_media_backup_claim(text) TO service_role;

-- Persist the source digest before copying; never overwrite or change it.
CREATE FUNCTION public.caderno_media_backup_digest(p_token_hash text,p_item uuid,p_lease uuid,p_sha256 text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $digest$
DECLARE j uuid; i caderno_media_internal.backup_items%ROWTYPE;
BEGIN
 IF p_sha256 IS NULL OR p_sha256 !~ '^[a-f0-9]{64}$' THEN RETURN false; END IF;
 SELECT id INTO j FROM caderno_media_internal.backup_jobs WHERE token_hash=p_token_hash AND state='active' AND expires_at>now() FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 SELECT * INTO i FROM caderno_media_internal.backup_items WHERE id=p_item AND job_id=j AND state='running' AND lease=p_lease AND lease_until>now() FOR UPDATE;
 IF NOT FOUND OR (i.sha256 IS NOT NULL AND i.sha256<>p_sha256) THEN RETURN false; END IF;
 UPDATE caderno_media_internal.backup_items SET sha256=p_sha256 WHERE id=p_item;
 RETURN true;
END $digest$;
REVOKE ALL ON FUNCTION public.caderno_media_backup_digest(text,uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.caderno_media_backup_digest(text,uuid,uuid,text) TO service_role;

CREATE FUNCTION public.caderno_media_backup_finish(p_token_hash text,p_item uuid,p_lease uuid,p_code text,p_sha256 text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $finish$
DECLARE j uuid; i caderno_media_internal.backup_items%ROWTYPE; completed int; pending int; current_state text;
BEGIN
 IF p_code IS NULL OR p_code NOT IN('ok','source_failed','copy_failed','invalid') THEN RETURN NULL; END IF;
 SELECT id,state INTO j,current_state FROM caderno_media_internal.backup_jobs WHERE token_hash=p_token_hash AND state IN('active','paused') AND expires_at>now() FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT * INTO i FROM caderno_media_internal.backup_items WHERE id=p_item AND job_id=j AND state='running' AND lease=p_lease AND lease_until>now() FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF p_code='ok' AND (i.sha256 IS NULL OR i.sha256 IS DISTINCT FROM p_sha256 OR
 NOT EXISTS(SELECT 1 FROM storage.objects o WHERE o.bucket_id='question-images' AND o.name=i.source_path AND o.metadata->>'eTag'=i.etag AND o.metadata->>'size'=i.bytes::text AND lower(o.metadata->>'mimetype')=i.mime)
 OR NOT EXISTS(SELECT 1 FROM storage.objects o WHERE o.bucket_id='caderno-legacy-backup' AND o.name=i.backup_path AND o.metadata->>'size'=i.bytes::text AND lower(o.metadata->>'mimetype')=i.mime))
 THEN p_code:='copy_failed'; END IF;
 IF p_code='ok' THEN UPDATE caderno_media_internal.backup_items SET state='done',verified_at=now(),lease=NULL,lease_until=NULL WHERE id=i.id;
 ELSE UPDATE caderno_media_internal.backup_items SET state='blocked',error_code=p_code,lease=NULL,lease_until=NULL WHERE id=i.id;
  UPDATE caderno_media_internal.backup_jobs SET state='paused' WHERE id=j; current_state:='paused';
 END IF;
 SELECT count(*) FILTER(WHERE state='done'),count(*) FILTER(WHERE state<>'done') INTO completed,pending FROM caderno_media_internal.backup_items WHERE job_id=j;
 IF pending=0 THEN UPDATE caderno_media_internal.backup_jobs SET state='done' WHERE id=j; current_state:='done'; END IF;
 RETURN jsonb_build_object('status',CASE WHEN current_state='active' THEN 'progress' ELSE current_state END,'completed',completed,'remaining',pending);
END $finish$;
REVOKE ALL ON FUNCTION public.caderno_media_backup_finish(text,uuid,uuid,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.caderno_media_backup_finish(text,uuid,uuid,text,text) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
