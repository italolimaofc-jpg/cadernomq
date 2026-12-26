-- Least-privilege time-limited collaboration. Only text-only unanswered-comment
-- multiple-choice questions in the public catalog are eligible in this pilot.
BEGIN;
CREATE SCHEMA ai_collab;
REVOKE ALL ON SCHEMA ai_collab FROM PUBLIC, anon, authenticated;
CREATE TABLE ai_collab.grants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  secret_hash text UNIQUE NOT NULL CHECK(secret_hash ~ '^[0-9a-f]{64}$'),
  label text NOT NULL CHECK(length(label) BETWEEN 1 AND 80),
  area text NOT NULL,
  quota integer NOT NULL CHECK(quota BETWEEN 1 AND 50),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  revoked_by uuid
);
CREATE TABLE ai_collab.items (
  grant_id uuid NOT NULL REFERENCES ai_collab.grants(id),
  question_id uuid NOT NULL,
  state text NOT NULL DEFAULT 'reserved' CHECK(state IN ('reserved','applied','released','rolled_back')),
  question jsonb NOT NULL,
  original_hash bytea NOT NULL,
  prior_explanation text,
  new_explanation text,
  proposed_answer text,
  answer_reason text,
  proposal_status text NOT NULL DEFAULT 'none' CHECK(proposal_status IN ('none','pending','approved','rejected')),
  applied_hash bytea,
  applied_at timestamptz,
  decided_at timestamptz,
  decided_by uuid,
  rolled_back_at timestamptz,
  rolled_back_by uuid,
  PRIMARY KEY(grant_id,question_id)
);
CREATE UNIQUE INDEX ai_collab_reserved_question ON ai_collab.items(question_id) WHERE state='reserved';
CREATE INDEX ai_collab_grant_items ON ai_collab.items(grant_id,state);
-- A partial index avoids repeatedly scanning the full public catalog.
CREATE INDEX IF NOT EXISTS pq_ai_collab_eligible ON public.public_questions(area,id)
WHERE tipo='fechada' AND coalesce(btrim(explanation),'')='' AND coalesce(cardinality(images),0)=0;
ALTER TABLE ai_collab.grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_collab.items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA ai_collab FROM PUBLIC, anon, authenticated;

CREATE FUNCTION ai_collab.require_admin() RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(public.has_role(auth.uid(),'admin'::public.app_role),false) THEN
    RAISE EXCEPTION 'Administrator required' USING ERRCODE='42501';
  END IF;
END $$;

CREATE FUNCTION ai_collab.row_hash(q public.public_questions) RETURNS bytea
LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.to_jsonb(q)::text,'UTF8'))
$$;

CREATE FUNCTION ai_collab.check_token(p_token text) RETURNS ai_collab.grants
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE g ai_collab.grants;
BEGIN
  IF p_token IS NULL OR p_token !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Invalid or expired access' USING ERRCODE='42501';
  END IF;
  SELECT * INTO g FROM ai_collab.grants
  WHERE secret_hash=pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p_token,'UTF8')),'hex')
    AND revoked_at IS NULL AND expires_at>clock_timestamp()
  FOR UPDATE;
  IF NOT FOUND OR g.expires_at<=clock_timestamp() THEN
    RAISE EXCEPTION 'Invalid or expired access' USING ERRCODE='42501';
  END IF;
  RETURN g;
END $$;

CREATE FUNCTION ai_collab.valid_comment(p text) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT coalesce(length(p) BETWEEN 500 AND 20000
   AND position('**resumo do conteúdo**' in lower(p))>0
   AND position('**resolução**' in lower(p))>position('**resumo do conteúdo**' in lower(p))
   AND position('**pontos-chave para prova**' in lower(p))>position('**resolução**' in lower(p))
   AND position('**fontes consultadas**' in lower(p))>position('**pontos-chave para prova**' in lower(p))
   AND (SELECT count(*) FROM pg_catalog.regexp_split_to_table(
      split_part(split_part(lower(p),'**resumo do conteúdo**',2),'**resolução**',1), E'\\r?\\n') AS ln WHERE length(btrim(ln))>=25)>=6
   AND p !~* '<[a-z!/][^>]*>'
   AND position('![' in p)=0 AND p !~* '(javascript:|vbscript:|data:text/html)', false)
$$;

CREATE FUNCTION public.ai_collab_areas() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
 PERFORM ai_collab.require_admin();
 SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.area),'[]'::jsonb) INTO result FROM (
   SELECT q.area,count(*)::int AS available
   FROM public.public_questions q
   WHERE q.tipo='fechada' AND coalesce(btrim(q.explanation),'')='' AND coalesce(cardinality(q.images),0)=0
     AND q.answer ~ '^[A-E]$' AND jsonb_typeof(q.options)='array'
     AND NOT EXISTS(SELECT 1 FROM ai_collab.items i JOIN ai_collab.grants g ON g.id=i.grant_id
        WHERE i.question_id=q.id AND i.state='reserved' AND g.revoked_at IS NULL AND g.expires_at>clock_timestamp())
   GROUP BY q.area
 ) t;
 RETURN result;
END $$;

CREATE FUNCTION public.ai_collab_create(p_hash text,p_label text,p_area text,p_count integer,p_hours integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE g ai_collab.grants; n integer;
BEGIN
 PERFORM ai_collab.require_admin();
 IF p_hash IS NULL OR p_hash !~ '^[0-9a-f]{64}$' OR p_label IS NULL OR length(btrim(p_label)) NOT BETWEEN 1 AND 80
    OR p_area IS NULL OR length(btrim(p_area)) NOT BETWEEN 1 AND 150 OR p_count IS NULL OR p_count NOT BETWEEN 1 AND 50
    OR p_hours IS NULL OR p_hours NOT BETWEEN 1 AND 24 THEN
   RAISE EXCEPTION 'Invalid scope or limits' USING ERRCODE='22023';
 END IF;
 -- Serialize grant allocation; per-question unique reservation is a second guard.
 PERFORM pg_catalog.pg_advisory_xact_lock(136301212,65);
 UPDATE ai_collab.items i SET state='released' FROM ai_collab.grants oldg
  WHERE i.grant_id=oldg.id AND i.state='reserved' AND (oldg.revoked_at IS NOT NULL OR oldg.expires_at<=clock_timestamp());
 INSERT INTO ai_collab.grants(secret_hash,label,area,quota,created_by,expires_at)
 VALUES(p_hash,btrim(p_label),btrim(p_area),p_count,auth.uid(),clock_timestamp()+make_interval(hours=>p_hours))
 RETURNING * INTO g;
 INSERT INTO ai_collab.items(grant_id,question_id,question,original_hash,prior_explanation)
 SELECT g.id,q.id,jsonb_build_object('id',q.id,'area',q.area,'assunto',q.subject,'enunciado',q.statement,
        'alternativas',q.options,'resposta',q.answer,'instituicao',coalesce(q.instituicao,q.banca),'ano',q.ano,
        'tipo',q.tipo,'modalidade',q.modalidade,'especialidade_prova',q.especialidade_prova),
        ai_collab.row_hash(q),q.explanation
 FROM public.public_questions q
 WHERE q.area=g.area AND q.tipo='fechada' AND coalesce(btrim(q.explanation),'')='' AND coalesce(cardinality(q.images),0)=0
   AND q.answer ~ '^[A-E]$' AND jsonb_typeof(q.options)='array'
   AND NOT EXISTS(SELECT 1 FROM ai_collab.items i WHERE i.question_id=q.id AND i.state='reserved')
 ORDER BY q.id LIMIT p_count FOR UPDATE OF q SKIP LOCKED;
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n=0 THEN RAISE EXCEPTION 'No eligible questions' USING ERRCODE='22023'; END IF;
 RETURN jsonb_build_object('id',g.id,'label',g.label,'area',g.area,'expires_at',g.expires_at,'reserved',n);
END $$;

CREATE FUNCTION public.ai_collab_read(p_token text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE g ai_collab.grants; items jsonb;
BEGIN
 g:=ai_collab.check_token(p_token);
 SELECT coalesce(jsonb_agg(i.question ORDER BY i.question_id),'[]'::jsonb) INTO items
 FROM ai_collab.items i WHERE i.grant_id=g.id AND i.state='reserved';
 RETURN jsonb_build_object('label',g.label,'area',g.area,'expires_at',g.expires_at,'questions',items);
END $$;

CREATE FUNCTION public.ai_collab_submit(p_token text,p_items jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE g ai_collab.grants; n integer; applied integer; r record; existing ai_collab.items;
BEGIN
 g:=ai_collab.check_token(p_token);
 IF p_items IS NULL OR jsonb_typeof(p_items)<>'array' OR octet_length(p_items::text)>1100000 THEN
   RAISE EXCEPTION 'Invalid batch' USING ERRCODE='22023';
 END IF;
 n:=jsonb_array_length(p_items);
 IF n NOT BETWEEN 1 AND g.quota THEN RAISE EXCEPTION 'Invalid batch size' USING ERRCODE='22023'; END IF;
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

CREATE FUNCTION public.ai_collab_list() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
 PERFORM ai_collab.require_admin();
 SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.created_at DESC),'[]'::jsonb) INTO result FROM (
   SELECT g.id,g.label,g.area,g.created_at,g.expires_at,g.revoked_at,g.quota,
     count(i.question_id)::int AS total,
     count(*) FILTER(WHERE i.state='reserved' AND g.revoked_at IS NULL AND g.expires_at>clock_timestamp())::int AS reserved,
     count(*) FILTER(WHERE i.state='applied')::int AS applied,
     count(*) FILTER(WHERE i.state='applied' AND i.proposal_status='pending')::int AS pending,
     count(*) FILTER(WHERE i.state='rolled_back')::int AS rolled_back
   FROM ai_collab.grants g LEFT JOIN ai_collab.items i ON i.grant_id=g.id
   GROUP BY g.id ORDER BY g.created_at DESC LIMIT 100
 ) t;
 RETURN result;
END $$;

CREATE FUNCTION public.ai_collab_details(p_grant uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
 PERFORM ai_collab.require_admin();
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',i.question_id,'question',i.question,'state',i.state,
    'explicacao',i.new_explanation,'resposta_proposta',i.proposed_answer,'justificativa',i.answer_reason,
    'proposal_status',i.proposal_status,'applied_at',i.applied_at) ORDER BY i.question_id),'[]'::jsonb)
 INTO result FROM ai_collab.items i WHERE i.grant_id=p_grant;
 RETURN result;
END $$;

CREATE FUNCTION public.ai_collab_revoke(p_grant uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE n integer;
BEGIN
 PERFORM ai_collab.require_admin();
 UPDATE ai_collab.grants SET revoked_at=coalesce(revoked_at,clock_timestamp()),revoked_by=coalesce(revoked_by,auth.uid()) WHERE id=p_grant;
 IF NOT FOUND THEN RAISE EXCEPTION 'Unknown grant' USING ERRCODE='22023'; END IF;
 UPDATE ai_collab.items SET state='released' WHERE grant_id=p_grant AND state='reserved';
 GET DIAGNOSTICS n=ROW_COUNT;
 RETURN jsonb_build_object('released',n);
END $$;

CREATE FUNCTION public.ai_collab_decide(p_grant uuid,p_id uuid,p_approve boolean) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE i ai_collab.items; h bytea;
BEGIN
 PERFORM ai_collab.require_admin();
 PERFORM 1 FROM ai_collab.grants WHERE id=p_grant FOR UPDATE;
 SELECT * INTO i FROM ai_collab.items WHERE grant_id=p_grant AND question_id=p_id FOR UPDATE;
 IF NOT FOUND OR i.state<>'applied' OR i.proposal_status<>'pending' OR p_approve IS NULL THEN
   RAISE EXCEPTION 'No pending proposal' USING ERRCODE='22023';
 END IF;
 IF p_approve THEN
   UPDATE public.public_questions q SET answer=i.proposed_answer
   WHERE q.id=p_id AND ai_collab.row_hash(q)=i.applied_hash RETURNING ai_collab.row_hash(q) INTO h;
   IF NOT FOUND THEN RAISE EXCEPTION 'Question changed after submission' USING ERRCODE='40001'; END IF;
 END IF;
 UPDATE ai_collab.items SET proposal_status=CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END,
   applied_hash=coalesce(h,applied_hash),decided_at=clock_timestamp(),decided_by=auth.uid()
 WHERE grant_id=p_grant AND question_id=p_id;
 RETURN jsonb_build_object('approved',p_approve);
END $$;

CREATE FUNCTION public.ai_collab_rollback(p_grant uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE n integer; reverted integer;
BEGIN
 PERFORM ai_collab.require_admin();
 PERFORM public.ai_collab_revoke(p_grant);
 SELECT count(*)::int INTO n FROM ai_collab.items WHERE grant_id=p_grant AND state='applied';
 WITH changed AS (
   UPDATE public.public_questions q SET explanation=i.prior_explanation,answer=i.question->>'resposta'
   FROM ai_collab.items i WHERE i.grant_id=p_grant AND i.state='applied' AND i.question_id=q.id
   AND ai_collab.row_hash(q)=i.applied_hash RETURNING q.id
 ), logged AS (
   UPDATE ai_collab.items i SET state='rolled_back',rolled_back_at=clock_timestamp(),rolled_back_by=auth.uid()
   FROM changed c WHERE i.grant_id=p_grant AND i.question_id=c.id RETURNING i.question_id
 ) SELECT count(*)::int INTO reverted FROM logged;
 RETURN jsonb_build_object('reverted',reverted,'conflicts',n-reverted);
END $$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA ai_collab FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ai_collab_areas(), public.ai_collab_create(text,text,text,integer,integer), public.ai_collab_list(),
 public.ai_collab_details(uuid),public.ai_collab_revoke(uuid),public.ai_collab_decide(uuid,uuid,boolean),public.ai_collab_rollback(uuid),
 public.ai_collab_read(text),public.ai_collab_submit(text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ai_collab_areas(),public.ai_collab_create(text,text,text,integer,integer),public.ai_collab_list(),
 public.ai_collab_details(uuid),public.ai_collab_revoke(uuid),public.ai_collab_decide(uuid,uuid,boolean),public.ai_collab_rollback(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ai_collab_read(text),public.ai_collab_submit(text,jsonb) TO anon,authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
