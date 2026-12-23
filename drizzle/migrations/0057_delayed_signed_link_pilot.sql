-- Delayed, two-phase signed-link probe. SQL and worker protect original
-- removal receipts; no signed test URL is ever sent to the caller.
BEGIN;
ALTER TABLE caderno_media_internal.retire_jobs DROP CONSTRAINT retire_jobs_pilot_limit_check;
ALTER TABLE caderno_media_internal.retire_jobs ADD CONSTRAINT retire_jobs_pilot_limit_check CHECK(pilot_limit IN(5,6,7));
ALTER TABLE caderno_media_internal.retire_items ADD COLUMN probe_url text,ADD COLUMN probe_after timestamptz,
 ADD COLUMN probe_deadline timestamptz,ADD COLUMN probe_removed_at timestamptz;

-- Record the second physical removal honestly; still require five actual
-- signed-link tests, within a separately approved seven-path pilot.
CREATE FUNCTION caderno_media_internal.reconcile_second_retire_pilot(p_job uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $reconcile$
DECLARE j caderno_media_internal.retire_jobs%ROWTYPE; i caderno_media_internal.retire_items%ROWTYPE;
BEGIN
 SELECT * INTO j FROM caderno_media_internal.retire_jobs WHERE id=p_job FOR UPDATE;
 IF NOT FOUND OR j.state<>'paused' OR j.pilot_limit<>6 OR j.expires_at<=now() THEN RAISE EXCEPTION 'Operação indisponível.'; END IF;
 SELECT * INTO i FROM caderno_media_internal.retire_items WHERE job_id=p_job AND ordinal=2 FOR UPDATE;
 IF NOT FOUND OR i.state<>'blocked' OR i.error_code<>'verify_failed' OR i.checked_at IS NULL OR i.checked_at>now()-interval '60 seconds'
 OR NOT caderno_media_internal.retire_pair_intact(i.id,false)
 OR EXISTS(SELECT 1 FROM storage.objects o WHERE o.bucket_id='question-images' AND o.name=i.source_path)
 OR NOT EXISTS(SELECT 1 FROM caderno_media_internal.retire_items x WHERE x.job_id=p_job AND x.ordinal=1 AND x.state='done' AND x.reconciled_absent AND NOT x.pilot_link_denied)
 OR EXISTS(SELECT 1 FROM caderno_media_internal.retire_items x WHERE x.job_id=p_job AND x.ordinal>2 AND x.state<>'pending') THEN
 RAISE EXCEPTION 'Não é possível reconciliar a segunda remoção.'; END IF;
 UPDATE caderno_media_internal.retire_items SET state='done',reconciled_absent=true,pilot_link_denied=false,revoked_at=now() WHERE id=i.id;
 UPDATE caderno_media_internal.retire_jobs SET state='pilot',pilot_limit=7 WHERE id=p_job;
 RETURN jsonb_build_object('status','pilot','reconciled',2,'signed_tests_remaining',5);
END $reconcile$;
REVOKE ALL ON FUNCTION caderno_media_internal.reconcile_second_retire_pilot(uuid) FROM PUBLIC,anon,authenticated,service_role;

-- Store only a short-lived token for this old object, in a private table,
-- between removal and its delayed probe. It is never returned to HTTP callers.
CREATE FUNCTION public.caderno_media_retire_prepare_probe(p_token_hash text,p_item uuid,p_lease uuid,p_url text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $prepare$
DECLARE j caderno_media_internal.retire_jobs%ROWTYPE;i caderno_media_internal.retire_items%ROWTYPE;
BEGIN
 SELECT * INTO j FROM caderno_media_internal.retire_jobs WHERE token_hash=p_token_hash AND state='pilot' AND expires_at>now() FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 SELECT * INTO i FROM caderno_media_internal.retire_items WHERE id=p_item AND job_id=j.id AND ordinal<=j.pilot_limit AND state='running' AND lease=p_lease AND lease_until>now() FOR UPDATE;
 IF NOT FOUND OR i.checked_at IS NULL OR p_url IS NULL OR length(p_url)>2048 OR p_url !~ ('^https://[a-z0-9.-]+/storage/v1/object/sign/question-images/'||replace(i.source_path,'.','[.]')||'[?]token=[A-Za-z0-9_.-]+$') THEN RETURN false; END IF;
 UPDATE caderno_media_internal.retire_items SET probe_url=p_url,probe_deadline=now()+interval '8 minutes' WHERE id=i.id;
 RETURN true;
END $prepare$;
REVOKE ALL ON FUNCTION public.caderno_media_retire_prepare_probe(text,uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.caderno_media_retire_prepare_probe(text,uuid,uuid,text) TO service_role;

CREATE FUNCTION public.caderno_media_retire_wait_probe(p_token_hash text,p_item uuid,p_lease uuid,p_retry boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $wait$
DECLARE j caderno_media_internal.retire_jobs%ROWTYPE;i caderno_media_internal.retire_items%ROWTYPE;completed int;remaining int;
BEGIN
 SELECT * INTO j FROM caderno_media_internal.retire_jobs WHERE token_hash=p_token_hash AND state='pilot' AND expires_at>now() FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT * INTO i FROM caderno_media_internal.retire_items WHERE id=p_item AND job_id=j.id AND ordinal<=j.pilot_limit AND state='running' AND lease=p_lease AND lease_until>now() FOR UPDATE;
 IF NOT FOUND OR i.probe_url IS NULL OR i.checked_at IS NULL OR i.probe_deadline<=now() THEN RETURN NULL; END IF;
 IF p_retry AND (i.probe_removed_at IS NULL OR i.attempts>=5) THEN RETURN NULL; END IF;
 UPDATE caderno_media_internal.retire_items SET state='pending',lease=NULL,lease_until=NULL,probe_removed_at=coalesce(probe_removed_at,now()),
 probe_after=now()+CASE WHEN p_retry THEN interval '30 seconds' ELSE interval '65 seconds' END WHERE id=i.id;
 SELECT count(*) FILTER(WHERE state='done'),count(*) FILTER(WHERE state<>'done') INTO completed,remaining FROM caderno_media_internal.retire_items WHERE job_id=j.id;
 RETURN jsonb_build_object('status','waiting','completed',completed,'remaining',remaining);
END $wait$;
REVOKE ALL ON FUNCTION public.caderno_media_retire_wait_probe(text,uuid,uuid,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.caderno_media_retire_wait_probe(text,uuid,uuid,boolean) TO service_role;

CREATE OR REPLACE FUNCTION public.caderno_media_retire_claim(p_token_hash text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $claim$
DECLARE j caderno_media_internal.retire_jobs%ROWTYPE; i caderno_media_internal.retire_items%ROWTYPE; l uuid;
BEGIN
 SELECT * INTO j FROM caderno_media_internal.retire_jobs WHERE token_hash=p_token_hash FOR UPDATE;
 IF NOT FOUND OR j.expires_at<=now() OR j.state='cancelled' THEN RETURN NULL; END IF;
 IF j.state NOT IN('pilot','active') THEN RETURN jsonb_build_object('status',j.state); END IF;
 IF (SELECT count(*) FROM caderno_media_internal.retire_items WHERE job_id=j.id AND state='running' AND lease_until>now())>=3 THEN RETURN jsonb_build_object('status','busy'); END IF;
 SELECT * INTO i FROM caderno_media_internal.retire_items WHERE job_id=j.id AND (j.state='active' OR ordinal<=j.pilot_limit)
 AND (state='pending' OR (state='running' AND lease_until<=now())) AND (probe_after IS NULL OR probe_after<=now()) ORDER BY ordinal LIMIT 1 FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','busy'); END IF;
 IF i.attempts >= (CASE WHEN i.ordinal<=j.pilot_limit THEN 5 ELSE 3 END) OR (i.probe_deadline IS NOT NULL AND i.probe_deadline<=now()) THEN UPDATE caderno_media_internal.retire_items SET state='blocked',error_code='lease_exhausted',probe_url=NULL WHERE id=i.id;
 UPDATE caderno_media_internal.retire_jobs SET state='paused' WHERE id=j.id; RETURN jsonb_build_object('status','paused'); END IF;
 l:=gen_random_uuid();
 UPDATE caderno_media_internal.retire_items SET state='running',lease=l,lease_until=now()+interval '2 minutes',attempts=attempts+1 WHERE id=i.id;
 RETURN jsonb_build_object('status','claimed','item',i.id,'lease',l,'path',i.source_path,'target_bucket',i.target_bucket,'target',i.target_path,'mime',i.mime,'bytes',i.bytes,'sha256',i.sha256,'pilot',i.ordinal<=j.pilot_limit,'previously_checked',i.checked_at IS NOT NULL,'probe_url',i.probe_url,'stage',CASE WHEN i.probe_removed_at IS NOT NULL THEN 'probe' ELSE 'remove' END);
END $claim$;
CREATE OR REPLACE FUNCTION public.caderno_media_retire_finish(p_token_hash text,p_item uuid,p_lease uuid,p_code text,p_link_denied boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $finish$
DECLARE j uuid; i caderno_media_internal.retire_items%ROWTYPE; completed int; remaining int; current_state text; pilot_max int;
BEGIN
 IF p_code IS NULL OR p_code NOT IN('ok','preflight_failed','delete_failed','verify_failed','invalid') THEN RETURN NULL; END IF;
 SELECT id,state,retire_jobs.pilot_limit INTO j,current_state,pilot_max FROM caderno_media_internal.retire_jobs WHERE token_hash=p_token_hash AND state IN('pilot','active','paused') AND expires_at>now() FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT * INTO i FROM caderno_media_internal.retire_items WHERE id=p_item AND job_id=j AND state='running' AND lease=p_lease AND lease_until>now() FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF p_code='ok' AND (i.checked_at IS NULL OR NOT caderno_media_internal.retire_pair_intact(i.id,false) OR
 EXISTS(SELECT 1 FROM storage.objects o WHERE o.bucket_id='question-images' AND o.name=i.source_path)
 OR (i.ordinal<=pilot_max AND (p_link_denied IS DISTINCT FROM true OR i.probe_removed_at IS NULL OR i.probe_after>now() OR i.probe_deadline<=now()))) THEN p_code:='verify_failed'; END IF;
 IF p_code='ok' THEN UPDATE caderno_media_internal.retire_items SET state='done',revoked_at=now(),pilot_link_denied=p_link_denied,lease=NULL,lease_until=NULL,probe_url=NULL WHERE id=i.id;
 ELSE UPDATE caderno_media_internal.retire_items SET state='blocked',error_code=p_code,lease=NULL,lease_until=NULL,probe_url=NULL WHERE id=i.id;
  UPDATE caderno_media_internal.retire_jobs SET state='paused' WHERE id=j;current_state:='paused';
 END IF;
 SELECT count(*) FILTER(WHERE state='done'),count(*) FILTER(WHERE state<>'done') INTO completed,remaining FROM caderno_media_internal.retire_items WHERE job_id=j;
 IF remaining=0 THEN UPDATE caderno_media_internal.retire_jobs SET state='done' WHERE id=j;current_state:='done';
 ELSIF current_state='pilot' AND (SELECT count(*) FROM caderno_media_internal.retire_items WHERE job_id=j AND ordinal<=pilot_max AND state='done')=pilot_max THEN
  UPDATE caderno_media_internal.retire_jobs SET state='pilot_done' WHERE id=j;current_state:='pilot_done';
 END IF;
 RETURN jsonb_build_object('status',CASE WHEN current_state IN('pilot','active') THEN 'progress' ELSE current_state END,'completed',completed,'remaining',remaining);
END $finish$;
NOTIFY pgrst,'reload schema';
COMMIT;
