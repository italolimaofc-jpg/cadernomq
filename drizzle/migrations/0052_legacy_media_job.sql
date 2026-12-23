-- Temporary operational queue for safe server-side migration. No existing
-- material or Storage object is changed by installing this migration.
BEGIN;
CREATE TABLE caderno_media_internal.legacy_jobs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 token_hash text UNIQUE NOT NULL CHECK(token_hash ~ '^[a-f0-9]{64}$'),
 origin text NOT NULL CHECK(origin ~ '^https://[a-z0-9.-]+$'),
 expires_at timestamptz NOT NULL DEFAULT now()+interval '4 hours',
 state text NOT NULL DEFAULT 'active' CHECK(state IN ('active','paused','done','cancelled')),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE caderno_media_internal.legacy_job_items(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 job_id uuid NOT NULL REFERENCES caderno_media_internal.legacy_jobs(id),
 ordinal integer NOT NULL,
 old_path text NOT NULL,
 new_path text NOT NULL,
 mime text NOT NULL,
 refs jsonb NOT NULL,
 sha256 text,
 lease uuid, lease_until timestamptz,
 attempts integer NOT NULL DEFAULT 0,
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','running','done','blocked')),
 error_code text,
 UNIQUE(job_id,old_path), UNIQUE(job_id,ordinal)
);
ALTER TABLE caderno_media_internal.legacy_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE caderno_media_internal.legacy_job_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON caderno_media_internal.legacy_jobs,caderno_media_internal.legacy_job_items FROM PUBLIC,anon,authenticated,service_role;

-- SQL-editor owner only, not remotely callable through PostgREST. Snapshot
-- ONLY the eligible inventory, before accepting any work. Never store the
-- bearer token itself; caller passes SHA-256 of a securely generated token.
CREATE FUNCTION caderno_media_internal.start_legacy_job(p_origin text,p_token_hash text,p_limit int) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE jid uuid; n integer; manifest jsonb;
BEGIN
 IF p_token_hash IS NULL OR p_token_hash !~ '^[a-f0-9]{64}$' OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 1000 THEN RAISE EXCEPTION 'Manifesto inválido.'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('caderno_media_legacy_job',0));
 IF EXISTS(SELECT 1 FROM caderno_media_internal.legacy_jobs WHERE state='active' AND expires_at>now()) THEN RAISE EXCEPTION 'Já existe uma operação ativa.'; END IF;
 IF EXISTS(SELECT 1 FROM caderno_media_internal.legacy_job_items WHERE state='running' AND lease_until>now()) THEN RAISE EXCEPTION 'Ainda há um arquivo em processamento.'; END IF;
 manifest:=public.caderno_media_legacy_plan(p_origin);
 IF (manifest->>'missing_objects')::int<>0 THEN RAISE EXCEPTION 'Há objetos ausentes. Revise antes de migrar.'; END IF;
 INSERT INTO caderno_media_internal.legacy_jobs(token_hash,origin) VALUES(p_token_hash,p_origin) RETURNING id INTO jid;
 INSERT INTO caderno_media_internal.legacy_job_items(job_id,ordinal,old_path,new_path,mime,refs,sha256)
 SELECT jid,k::int,x->>'path',coalesce(x->>'destination',split_part(x->>'path','/',1)||'/'||gen_random_uuid()::text||'.'||split_part(x->>'path','.',2)),x->>'mime',x->'refs',x->>'sha256'
 FROM jsonb_array_elements(manifest->'eligible') WITH ORDINALITY v(x,k) WHERE k<=p_limit;
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n=0 THEN UPDATE caderno_media_internal.legacy_jobs SET state='done' WHERE id=jid; END IF;
 RETURN jsonb_build_object('job_id',jid,'count',n);
END $$;
REVOKE ALL ON FUNCTION caderno_media_internal.start_legacy_job(text,text,int) FROM PUBLIC,anon,authenticated,service_role;

-- One leased item only. No path, reference, MIME or operation supplied by the
-- HTTP caller. A lost response can be recovered after the lease expires.
CREATE FUNCTION public.caderno_media_job_claim(p_token_hash text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE j caderno_media_internal.legacy_jobs%ROWTYPE; i caderno_media_internal.legacy_job_items%ROWTYPE; l uuid;
BEGIN
 SELECT * INTO j FROM caderno_media_internal.legacy_jobs WHERE token_hash=p_token_hash FOR UPDATE;
 IF NOT FOUND OR j.expires_at<=now() OR j.state='cancelled' THEN RETURN NULL; END IF;
 IF j.state<>'active' THEN RETURN jsonb_build_object('status',j.state); END IF;
 IF EXISTS(SELECT 1 FROM caderno_media_internal.legacy_job_items WHERE job_id=j.id AND state='running' AND lease_until>now()) THEN RETURN jsonb_build_object('status','busy'); END IF;
 SELECT * INTO i FROM caderno_media_internal.legacy_job_items WHERE job_id=j.id AND state IN('pending','running') ORDER BY ordinal LIMIT 1 FOR UPDATE;
 IF NOT FOUND THEN UPDATE caderno_media_internal.legacy_jobs SET state='done' WHERE id=j.id; RETURN jsonb_build_object('status','done'); END IF;
 IF i.attempts>=3 THEN
  UPDATE caderno_media_internal.legacy_job_items SET state='blocked',error_code='lease_exhausted' WHERE id=i.id;
  UPDATE caderno_media_internal.legacy_jobs SET state='paused' WHERE id=j.id;
  RETURN jsonb_build_object('status','paused');
 END IF;
 l:=gen_random_uuid();
 UPDATE caderno_media_internal.legacy_job_items SET lease=l,lease_until=now()+interval '2 minutes',attempts=attempts+1,state='running' WHERE id=i.id;
 RETURN jsonb_build_object('status','claimed','item',i.id,'lease',l,'origin',j.origin,'path',i.old_path,'destination',i.new_path,'mime',i.mime,'refs',i.refs,'sha256',i.sha256);
END $$;
REVOKE ALL ON FUNCTION public.caderno_media_job_claim(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.caderno_media_job_claim(text) TO service_role;

-- Persist source checksum before any upload. Validate lease and exact job.
CREATE FUNCTION public.caderno_media_job_digest(p_token_hash text,p_item uuid,p_lease uuid,p_sha256 text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE j uuid; i caderno_media_internal.legacy_job_items%ROWTYPE;
BEGIN
 IF p_sha256 IS NULL OR p_sha256 !~ '^[a-f0-9]{64}$' THEN RETURN false; END IF;
 SELECT id INTO j FROM caderno_media_internal.legacy_jobs WHERE token_hash=p_token_hash AND state='active' AND expires_at>now() FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 SELECT * INTO i FROM caderno_media_internal.legacy_job_items WHERE id=p_item AND job_id=j AND state='running' AND lease=p_lease AND lease_until>now() FOR UPDATE;
 IF NOT FOUND OR (i.sha256 IS NOT NULL AND i.sha256<>p_sha256) THEN RETURN false; END IF;
 UPDATE caderno_media_internal.legacy_job_items SET sha256=p_sha256 WHERE id=p_item;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.caderno_media_job_digest(text,uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.caderno_media_job_digest(text,uuid,uuid,text) TO service_role;

-- The worker cannot claim success without the exact 0051 receipt and live
-- managed asset. Any error pauses the job; no automatic skipping.
CREATE FUNCTION public.caderno_media_job_finish(p_token_hash text,p_item uuid,p_lease uuid,p_code text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE j uuid; i caderno_media_internal.legacy_job_items%ROWTYPE; completed integer; pending integer;
BEGIN
 IF p_code IS NULL OR p_code NOT IN('ok','invalid','source_failed','copy_failed','commit_failed','delivery_failed') THEN RETURN NULL; END IF;
 SELECT id INTO j FROM caderno_media_internal.legacy_jobs WHERE token_hash=p_token_hash AND state='active' FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT * INTO i FROM caderno_media_internal.legacy_job_items WHERE id=p_item AND job_id=j AND state='running' AND lease=p_lease FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF p_code='ok' AND NOT EXISTS(
  SELECT 1 FROM caderno_media_internal.legacy_migrations m
  WHERE m.old_path=i.old_path AND m.new_path=i.new_path AND m.sha256=i.sha256
   AND m.row_count=jsonb_array_length(i.refs) AND public.caderno_media_delivery(m.asset_id)=i.new_path
 ) THEN p_code:='delivery_failed'; END IF;
 IF p_code='ok' THEN UPDATE caderno_media_internal.legacy_job_items SET state='done',lease=NULL,lease_until=NULL WHERE id=i.id;
 ELSE UPDATE caderno_media_internal.legacy_job_items SET state='blocked',error_code=p_code,lease=NULL,lease_until=NULL WHERE id=i.id;
  UPDATE caderno_media_internal.legacy_jobs SET state='paused' WHERE id=j;
 END IF;
 SELECT count(*) FILTER(WHERE state='done'),count(*) FILTER(WHERE state<>'done') INTO completed,pending FROM caderno_media_internal.legacy_job_items WHERE job_id=j;
 IF pending=0 THEN UPDATE caderno_media_internal.legacy_jobs SET state='done' WHERE id=j; END IF;
 RETURN jsonb_build_object('status',CASE WHEN p_code<>'ok' THEN 'paused' WHEN pending=0 THEN 'done' ELSE 'progress' END,'completed',completed,'remaining',pending);
END $$;
REVOKE ALL ON FUNCTION public.caderno_media_job_finish(text,uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.caderno_media_job_finish(text,uuid,uuid,text) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
