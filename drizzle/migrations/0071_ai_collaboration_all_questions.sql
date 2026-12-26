-- All question types and image metadata; individual image delivery within a temporary grant.
BEGIN;
CREATE OR REPLACE FUNCTION ai_collab.eligible(p_area text,p_subject text,p_answer text,p_comment text,p_attention text)
RETURNS TABLE(id uuid,area text,subject text) LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT q.id,q.area,q.subject FROM public.public_questions q
 WHERE (p_area IS NULL OR q.area=p_area)
 AND (p_subject IS NULL OR q.subject=p_subject)
 AND (p_answer='all' OR (nullif(btrim(q.answer),'') IS NOT NULL)=(p_answer='yes'))
 AND (p_comment='all' OR (nullif(btrim(q.explanation),'') IS NOT NULL)=(p_comment='yes'))
 AND (p_attention='all' OR q.attention_required=(p_attention='yes'))
 AND NOT EXISTS(SELECT 1 FROM ai_collab.items i JOIN ai_collab.grants g ON g.id=i.grant_id
   WHERE i.question_id=q.id AND i.state='reserved' AND g.revoked_at IS NULL AND g.expires_at>statement_timestamp())
$$;
CREATE OR REPLACE FUNCTION public.ai_collab_create_filtered(p_hash text,p_label text,p_area text,p_subject text,p_answer text,p_comment text,p_attention text,p_count integer,p_hours integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET statement_timeout TO '90s' AS $$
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
    'explicacao',q.explanation,'attention_required',q.attention_required,'imagens_count',coalesce(cardinality(q.images),0),'image_presentation',q.image_presentation),ai_collab.row_hash(q),q.explanation
 FROM ai_collab.eligible(p_area,p_subject,p_answer,p_comment,p_attention) e JOIN public.public_questions q ON q.id=e.id ORDER BY q.id LIMIT p_count;
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n=0 THEN RAISE EXCEPTION 'No eligible questions' USING ERRCODE='22023'; END IF;
 UPDATE ai_collab.grants SET quota=n WHERE id=g.id;
 RETURN jsonb_build_object('id',g.id,'label',g.label,'area',g.area,'expires_at',g.expires_at,'reserved',n);
END $$;
CREATE FUNCTION ai_collab.valid_proposal(p_question jsonb,p_answer text,p_reason text) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE kind text:=p_question->>'tipo'; previous text:=p_question->>'resposta'; opts jsonb:=p_question->'alternativas';
BEGIN
 IF p_answer IS NULL THEN RETURN nullif(btrim(coalesce(p_reason,'')),'') IS NULL; END IF;
 IF coalesce(length(btrim(p_reason)),0) NOT BETWEEN 30 AND 4000
   OR p_answer=coalesce(previous,'') OR jsonb_typeof(opts) IS DISTINCT FROM 'array' THEN RETURN false; END IF;
 IF kind='discursiva' THEN RETURN false;
 ELSIF kind='verdadeiro_falso' THEN RETURN p_answer ~ '^[VF]+$' AND length(p_answer)=jsonb_array_length(opts);
 ELSE
   RETURN p_answer ~ '^[A-Z]$' AND EXISTS(SELECT 1 FROM jsonb_array_elements(opts) opt WHERE opt->>'letter'=p_answer);
 END IF;
END $$;
-- Images are transferred individually, not embedded in the grant snapshot or
-- the default page payload. Authorization and CAS checks precede every read.
CREATE FUNCTION public.ai_collab_image(p_token text,p_id uuid,p_index integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE g ai_collab.grants; value text;
BEGIN
 g:=ai_collab.check_token(p_token);
 IF p_id IS NULL OR p_index IS NULL OR p_index<1 THEN RAISE EXCEPTION 'Invalid image request' USING ERRCODE='22023'; END IF;
 SELECT q.images[p_index] INTO value
 FROM ai_collab.items i JOIN public.public_questions q ON q.id=i.question_id
 WHERE i.grant_id=g.id AND i.question_id=p_id AND i.state='reserved'
 AND p_index<=coalesce(cardinality(q.images),0) AND ai_collab.row_hash(q)=i.original_hash;
 IF NOT FOUND OR value IS NULL THEN RAISE EXCEPTION 'Image unavailable or outside allocation' USING ERRCODE='42501'; END IF;
 RETURN jsonb_build_object('imagem',value,'indice',p_index);
END $$;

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
   IF NOT ai_collab.valid_comment(r.explicacao) OR NOT ai_collab.valid_proposal(existing.question,r.resposta_proposta,r.justificativa) THEN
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

REVOKE ALL ON FUNCTION ai_collab.valid_proposal(jsonb,text,text),public.ai_collab_image(text,uuid,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.ai_collab_image(text,uuid,integer) TO anon,authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
