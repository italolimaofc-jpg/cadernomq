-- Expand collaboration links without unbounded HTTP response sizes.
BEGIN;
ALTER TABLE public.public_questions ADD COLUMN attention_required boolean NOT NULL DEFAULT false;
CREATE INDEX pq_attention_required ON public.public_questions(area,subject,id) WHERE attention_required;
ALTER TABLE ai_collab.grants DROP CONSTRAINT grants_quota_check;
ALTER TABLE ai_collab.grants ADD CONSTRAINT grants_quota_positive CHECK(quota >= 1);
ALTER TABLE ai_collab.grants ADD COLUMN scope jsonb NOT NULL DEFAULT '{}'::jsonb;
-- The flag is independent of editorial content; preserve fingerprints of existing grants.
CREATE OR REPLACE FUNCTION ai_collab.row_hash(q public.public_questions) RETURNS bytea
LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT pg_catalog.sha256(pg_catalog.convert_to((pg_catalog.to_jsonb(q)-'attention_required')::text,'UTF8'))
$$;
CREATE FUNCTION public.set_public_question_attention(p_id uuid,p_attention boolean) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM ai_collab.require_admin();
 IF p_id IS NULL OR p_attention IS NULL THEN RAISE EXCEPTION 'Invalid attention flag' USING ERRCODE='22023'; END IF;
 UPDATE public.public_questions SET attention_required=p_attention WHERE id=p_id AND attention_required IS DISTINCT FROM p_attention;
 IF NOT EXISTS(SELECT 1 FROM public.public_questions WHERE id=p_id) THEN RAISE EXCEPTION 'Question not found' USING ERRCODE='22023'; END IF;
 RETURN p_attention;
END $$;
CREATE FUNCTION ai_collab.check_scope(p_area text,p_subject text,p_answer text,p_comment text,p_attention text)
RETURNS void LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
BEGIN
 IF (p_area IS NOT NULL AND length(btrim(p_area)) NOT BETWEEN 1 AND 150)
 OR (p_subject IS NOT NULL AND length(btrim(p_subject)) NOT BETWEEN 1 AND 250)
 OR p_answer IS NULL OR p_answer NOT IN ('all','yes','no')
 OR p_comment IS NULL OR p_comment NOT IN ('all','yes','no')
 OR p_attention IS NULL OR p_attention NOT IN ('all','yes','no') THEN
   RAISE EXCEPTION 'Invalid filters' USING ERRCODE='22023';
 END IF;
END $$;
-- Preserve the text-only objective-question safety scope, but include questions
-- with missing answers or existing explanations when requested.
CREATE FUNCTION ai_collab.eligible(p_area text,p_subject text,p_answer text,p_comment text,p_attention text)
RETURNS TABLE(id uuid,area text,subject text) LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT q.id,q.area,q.subject FROM public.public_questions q
 WHERE q.tipo='fechada' AND coalesce(cardinality(q.images),0)=0 AND jsonb_typeof(q.options)='array'
 AND (p_area IS NULL OR q.area=p_area)
 AND (p_subject IS NULL OR q.subject=p_subject)
 AND (p_answer='all' OR (nullif(btrim(q.answer),'') IS NOT NULL)=(p_answer='yes'))
 AND (p_comment='all' OR (nullif(btrim(q.explanation),'') IS NOT NULL)=(p_comment='yes'))
 AND (p_attention='all' OR q.attention_required=(p_attention='yes'))
 AND NOT EXISTS(SELECT 1 FROM ai_collab.items i JOIN ai_collab.grants g ON g.id=i.grant_id
   WHERE i.question_id=q.id AND i.state='reserved' AND g.revoked_at IS NULL AND g.expires_at>statement_timestamp())
$$;
CREATE FUNCTION public.ai_collab_facets(p_area text,p_subject text,p_answer text,p_comment text,p_attention text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE areas jsonb; subjects jsonb; n integer;
BEGIN
 PERFORM ai_collab.require_admin();
 PERFORM ai_collab.check_scope(p_area,p_subject,p_answer,p_comment,p_attention);
 SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.area),'[]'::jsonb) INTO areas FROM (
 SELECT q.area,count(*)::int AS available FROM ai_collab.eligible(NULL,NULL,p_answer,p_comment,p_attention) q GROUP BY q.area
 ) t;
 SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.subject),'[]'::jsonb) INTO subjects FROM (
 SELECT q.subject,count(*)::int AS available FROM ai_collab.eligible(p_area,NULL,p_answer,p_comment,p_attention) q GROUP BY q.subject
 ) t;
 SELECT count(*)::int INTO n FROM ai_collab.eligible(p_area,p_subject,p_answer,p_comment,p_attention);
 RETURN jsonb_build_object('areas',areas,'subjects',subjects,'available',n);
END $$;
CREATE FUNCTION public.ai_collab_create_filtered(p_hash text,p_label text,p_area text,p_subject text,p_answer text,p_comment text,p_attention text,p_count integer,p_hours integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE g ai_collab.grants; n integer;
BEGIN
 PERFORM ai_collab.require_admin();
 PERFORM ai_collab.check_scope(p_area,p_subject,p_answer,p_comment,p_attention);
 IF p_hash IS NULL OR p_hash !~ '^[0-9a-f]{64}$' OR p_label IS NULL OR length(btrim(p_label)) NOT BETWEEN 1 AND 80
 OR (p_count IS NOT NULL AND p_count<1) OR p_hours IS NULL OR p_hours NOT BETWEEN 1 AND 24 THEN
   RAISE EXCEPTION 'Invalid scope or limits' USING ERRCODE='22023';
 END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(136301212,65);
 UPDATE ai_collab.items i SET state='released' FROM ai_collab.grants oldg
 WHERE i.grant_id=oldg.id AND i.state='reserved' AND (oldg.revoked_at IS NOT NULL OR oldg.expires_at<=clock_timestamp());
 INSERT INTO ai_collab.grants(secret_hash,label,area,quota,created_by,expires_at,scope)
 VALUES(p_hash,btrim(p_label),coalesce(p_area,'Todas as áreas'),1,auth.uid(),clock_timestamp()+make_interval(hours=>p_hours),
 jsonb_build_object('area',p_area,'subject',p_subject,'answer',p_answer,'comment',p_comment,'attention',p_attention,'count',p_count))
 RETURNING * INTO g;
 -- LIMIT NULL means every matching question. The advisory lock and unique
 -- reservation prevent duplicate allocations; content is CAS-checked on submission.
 INSERT INTO ai_collab.items(grant_id,question_id,question,original_hash,prior_explanation)
 SELECT g.id,q.id,jsonb_build_object('id',q.id,'area',q.area,'assunto',q.subject,'enunciado',q.statement,
    'alternativas',q.options,'resposta',q.answer,'instituicao',coalesce(q.instituicao,q.banca),'ano',q.ano,
    'tipo',q.tipo,'modalidade',q.modalidade,'especialidade_prova',q.especialidade_prova,
    'explicacao',q.explanation,'attention_required',q.attention_required),ai_collab.row_hash(q),q.explanation
 FROM ai_collab.eligible(p_area,p_subject,p_answer,p_comment,p_attention) e JOIN public.public_questions q ON q.id=e.id ORDER BY q.id LIMIT p_count;
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n=0 THEN RAISE EXCEPTION 'No eligible questions' USING ERRCODE='22023'; END IF;
 UPDATE ai_collab.grants SET quota=n WHERE id=g.id;
 RETURN jsonb_build_object('id',g.id,'label',g.label,'area',g.area,'expires_at',g.expires_at,'reserved',n);
END $$;
-- Backward-compatible allocation API also loses the old link quota ceiling.
CREATE OR REPLACE FUNCTION public.ai_collab_create(p_hash text,p_label text,p_area text,p_count integer,p_hours integer)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 SELECT public.ai_collab_create_filtered(p_hash,p_label,p_area,NULL,'yes','no','all',p_count,p_hours)
$$;
CREATE FUNCTION public.ai_collab_read_page(p_token text,p_after uuid,p_limit integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE g ai_collab.grants; items jsonb; next_id uuid; n integer;
BEGIN
 g:=ai_collab.check_token(p_token);
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50 THEN RAISE EXCEPTION 'Invalid page size' USING ERRCODE='22023'; END IF;
 SELECT count(*)::int INTO n FROM ai_collab.items WHERE grant_id=g.id AND state='reserved';
 WITH candidates AS MATERIALIZED (
   SELECT i.question_id,i.question FROM ai_collab.items i
   WHERE i.grant_id=g.id AND i.state='reserved' AND (p_after IS NULL OR i.question_id>p_after)
   ORDER BY i.question_id LIMIT p_limit+1
 ), page AS (SELECT * FROM candidates ORDER BY question_id LIMIT p_limit)
 SELECT coalesce(jsonb_agg(question ORDER BY question_id),'[]'::jsonb),
   CASE WHEN (SELECT count(*) FROM candidates)>p_limit THEN (array_agg(question_id ORDER BY question_id DESC))[1] END
 INTO items,next_id FROM page;
 RETURN jsonb_build_object('label',g.label,'area',g.area,'expires_at',g.expires_at,'questions',items,'remaining',n,'next_cursor',next_id);
END $$;
CREATE OR REPLACE FUNCTION public.ai_collab_read(p_token text) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 SELECT public.ai_collab_read_page(p_token,NULL,50)-'remaining'-'next_cursor'
$$;
CREATE FUNCTION public.ai_collab_details_page(p_grant uuid,p_after uuid,p_limit integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE items jsonb; next_id uuid;
BEGIN
 PERFORM ai_collab.require_admin();
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50 THEN RAISE EXCEPTION 'Invalid page size' USING ERRCODE='22023'; END IF;
 WITH candidates AS MATERIALIZED (
   SELECT i.* FROM ai_collab.items i WHERE i.grant_id=p_grant AND (p_after IS NULL OR i.question_id>p_after)
   ORDER BY i.question_id LIMIT p_limit+1
 ), page AS (SELECT * FROM candidates ORDER BY question_id LIMIT p_limit)
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',question_id,'question',question,'state',state,
   'explicacao',new_explanation,'resposta_proposta',proposed_answer,'justificativa',answer_reason,
   'proposal_status',proposal_status,'applied_at',applied_at) ORDER BY question_id),'[]'::jsonb),
   CASE WHEN (SELECT count(*) FROM candidates)>p_limit THEN (array_agg(question_id ORDER BY question_id DESC))[1] END
 INTO items,next_id FROM page;
 RETURN jsonb_build_object('items',items,'next_cursor',next_id);
END $$;
CREATE OR REPLACE FUNCTION public.ai_collab_details(p_grant uuid) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 SELECT public.ai_collab_details_page(p_grant,NULL,50)->'items'
$$;
CREATE OR REPLACE FUNCTION public.ai_collab_submit(p_token text,p_items jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE g ai_collab.grants; n integer; applied integer; r record; existing ai_collab.items;
BEGIN
 g:=ai_collab.check_token(p_token);
 IF p_items IS NULL OR jsonb_typeof(p_items)<>'array' OR octet_length(p_items::text)>1100000 THEN
   RAISE EXCEPTION 'Invalid batch' USING ERRCODE='22023';
 END IF;
 n:=jsonb_array_length(p_items);
 IF n NOT BETWEEN 1 AND least(50,g.quota) THEN RAISE EXCEPTION 'Invalid batch size' USING ERRCODE='22023'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_items) x
    WHERE jsonb_typeof(x)<>'object' OR (x-'id'-'explicacao'-'resposta_proposta'-'justificativa')<>'{}'::jsonb
    OR jsonb_typeof(x->'id') IS DISTINCT FROM 'string' OR jsonb_typeof(x->'explicacao') IS DISTINCT FROM 'string'
    OR (x->'resposta_proposta' IS NOT NULL AND jsonb_typeof(x->'resposta_proposta') NOT IN ('string','null'))
    OR (x->'justificativa' IS NOT NULL AND jsonb_typeof(x->'justificativa') NOT IN ('string','null')))
 OR (SELECT count(DISTINCT x.id) FROM jsonb_to_recordset(p_items) x(id uuid))<>n THEN
   RAISE EXCEPTION 'Invalid or duplicate ID, or extra fields' USING ERRCODE='22023';
 END IF;
 -- Validate the entire batch before any write. Locks acquired in a stable order.
 FOR r IN SELECT * FROM jsonb_to_recordset(p_items) x(id uuid,explicacao text,resposta_proposta text,justificativa text) ORDER BY id LOOP
   SELECT * INTO existing FROM ai_collab.items i WHERE i.grant_id=g.id AND i.question_id=r.id FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'Question outside allocation' USING ERRCODE='42501'; END IF;
   IF NOT ai_collab.valid_comment(r.explicacao) OR (r.resposta_proposta IS NOT NULL AND
     (r.resposta_proposta !~ '^[A-E]$' OR r.resposta_proposta=existing.question->>'resposta'
      OR ascii(r.resposta_proposta)-64>jsonb_array_length(existing.question->'alternativas')
      OR coalesce(length(btrim(r.justificativa)),0) NOT BETWEEN 30 AND 4000))
      OR (r.resposta_proposta IS NULL AND nullif(btrim(coalesce(r.justificativa,'')),'') IS NOT NULL) THEN
     RAISE EXCEPTION 'Invalid comment structure or answer proposal' USING ERRCODE='22023';
   END IF;
   IF existing.state='applied' AND existing.new_explanation=r.explicacao
      AND existing.proposed_answer IS NOT DISTINCT FROM r.resposta_proposta
      AND existing.answer_reason IS NOT DISTINCT FROM r.justificativa THEN CONTINUE; END IF;
   IF existing.state<>'reserved' THEN RAISE EXCEPTION 'Question already processed' USING ERRCODE='40001'; END IF;
   PERFORM 1 FROM public.public_questions q WHERE q.id=r.id AND ai_collab.row_hash(q)=existing.original_hash FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'Question changed since assignment' USING ERRCODE='40001'; END IF;
 END LOOP;
 IF g.expires_at<=clock_timestamp() THEN RAISE EXCEPTION 'Invalid or expired access' USING ERRCODE='42501'; END IF;
 WITH updated AS (
   UPDATE public.public_questions q SET explanation=x.explicacao
   FROM jsonb_to_recordset(p_items) x(id uuid,explicacao text,resposta_proposta text,justificativa text)
   JOIN ai_collab.items i ON i.question_id=x.id AND i.grant_id=g.id AND i.state='reserved'
   WHERE q.id=x.id AND ai_collab.row_hash(q)=i.original_hash RETURNING q.id,ai_collab.row_hash(q) AS final_hash
 ), logged AS (
   UPDATE ai_collab.items i SET state='applied',new_explanation=x.explicacao,
   proposed_answer=x.resposta_proposta,answer_reason=x.justificativa,
   proposal_status=CASE WHEN x.resposta_proposta IS NULL THEN 'none' ELSE 'pending' END,
   applied_at=clock_timestamp(),applied_hash=u.final_hash
   FROM updated u JOIN jsonb_to_recordset(p_items) x(id uuid,explicacao text,resposta_proposta text,justificativa text) ON x.id=u.id
   WHERE i.grant_id=g.id AND i.question_id=u.id RETURNING i.question_id
 ) SELECT count(*)::int INTO applied FROM logged;
 RETURN jsonb_build_object('applied',applied,'already_applied',n-applied);
END $$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA ai_collab FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.set_public_question_attention(uuid,boolean),
 public.ai_collab_facets(text,text,text,text,text),
 public.ai_collab_create_filtered(text,text,text,text,text,text,text,integer,integer),
 public.ai_collab_read_page(text,uuid,integer),
 public.ai_collab_details_page(uuid,uuid,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.set_public_question_attention(uuid,boolean),
 public.ai_collab_facets(text,text,text,text,text),
 public.ai_collab_create_filtered(text,text,text,text,text,text,text,integer,integer),
 public.ai_collab_details_page(uuid,uuid,integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ai_collab_read_page(text,uuid,integer) TO anon,authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
