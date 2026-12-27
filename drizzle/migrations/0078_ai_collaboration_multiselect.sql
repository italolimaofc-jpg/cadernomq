-- Allow multi-area/subject allocation while leaving existing access APIs intact.
BEGIN;

CREATE FUNCTION ai_collab.check_multi_scope(p_areas text[],p_subjects text[],p_answer text,p_comment text,p_attention text)
RETURNS void LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
BEGIN
 PERFORM ai_collab.check_scope(NULL,NULL,p_answer,p_comment,p_attention);
 IF coalesce(array_ndims(p_areas),1)<>1 OR coalesce(array_ndims(p_subjects),1)<>1
 OR EXISTS(SELECT 1 FROM unnest(p_areas) x WHERE x IS NULL OR length(btrim(x)) NOT BETWEEN 1 AND 150 OR x<>btrim(x))
 OR EXISTS(SELECT 1 FROM unnest(p_subjects) x WHERE x IS NULL OR length(btrim(x)) NOT BETWEEN 1 AND 250 OR x<>btrim(x))
 OR coalesce(cardinality(p_areas),0)<>(SELECT count(DISTINCT x) FROM unnest(p_areas) x)
 OR coalesce(cardinality(p_subjects),0)<>(SELECT count(DISTINCT x) FROM unnest(p_subjects) x) THEN
   RAISE EXCEPTION 'Invalid filters' USING ERRCODE='22023';
 END IF;
END $$;

CREATE FUNCTION ai_collab.eligible_multi(p_areas text[],p_subjects text[],p_answer text,p_comment text,p_attention text)
RETURNS TABLE(id uuid,area text,subject text) LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT e.id,e.area,e.subject FROM ai_collab.eligible(NULL,NULL,p_answer,p_comment,p_attention) e
 WHERE (coalesce(cardinality(p_areas),0)=0 OR e.area=ANY(p_areas))
   AND (coalesce(cardinality(p_subjects),0)=0 OR e.subject=ANY(p_subjects))
$$;

CREATE FUNCTION public.ai_collab_facets_multi(p_areas text[],p_subjects text[],p_answer text,p_comment text,p_attention text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
 PERFORM ai_collab.require_admin();
 PERFORM ai_collab.check_multi_scope(p_areas,p_subjects,p_answer,p_comment,p_attention);
 WITH eligible AS MATERIALIZED (
   SELECT e.area,e.subject FROM ai_collab.eligible(NULL,NULL,p_answer,p_comment,p_attention) e
 ), by_area AS (
   SELECT area,count(*)::int available FROM eligible GROUP BY area
 ), by_subject AS (
   SELECT subject,array_agg(DISTINCT area ORDER BY area) AS areas,
     count(*) FILTER(WHERE coalesce(cardinality(p_areas),0)=0 OR area=ANY(p_areas))::int AS available
   FROM eligible GROUP BY subject
 )
 SELECT jsonb_build_object(
   'areas',coalesce((SELECT jsonb_agg(to_jsonb(a) ORDER BY a.area) FROM by_area a),'[]'::jsonb),
   'subjects',coalesce((SELECT jsonb_agg(to_jsonb(s) ORDER BY s.subject) FROM by_subject s),'[]'::jsonb),
   'available',(SELECT count(*)::int FROM eligible
     WHERE (coalesce(cardinality(p_areas),0)=0 OR area=ANY(p_areas))
       AND (coalesce(cardinality(p_subjects),0)=0 OR subject=ANY(p_subjects)))
 ) INTO result;
 RETURN result;
END $$;

CREATE FUNCTION public.ai_collab_create_multi(p_hash text,p_label text,p_areas text[],p_subjects text[],p_answer text,p_comment text,p_attention text,p_count integer,p_hours integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET statement_timeout TO '90s' AS $$
DECLARE g ai_collab.grants; n integer;
BEGIN
 PERFORM ai_collab.require_admin();
 PERFORM ai_collab.check_multi_scope(p_areas,p_subjects,p_answer,p_comment,p_attention);
 IF p_hash IS NULL OR p_hash !~ '^[0-9a-f]{64}$' OR p_label IS NULL OR length(btrim(p_label)) NOT BETWEEN 1 AND 80
 OR (p_count IS NOT NULL AND p_count<1) OR p_hours IS NULL OR p_hours NOT BETWEEN 1 AND 24 THEN
   RAISE EXCEPTION 'Invalid scope or limits' USING ERRCODE='22023';
 END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(136301212,65);
 UPDATE ai_collab.items i SET state='released' FROM ai_collab.grants oldg
 WHERE i.grant_id=oldg.id AND i.state='reserved' AND (oldg.revoked_at IS NOT NULL OR oldg.expires_at<=clock_timestamp());
 INSERT INTO ai_collab.grants(secret_hash,label,area,quota,created_by,expires_at,scope)
 VALUES(p_hash,btrim(p_label),CASE WHEN coalesce(cardinality(p_areas),0)=0 THEN 'Todas as áreas' WHEN cardinality(p_areas)=1 THEN p_areas[1] ELSE cardinality(p_areas)::text||' áreas' END,1,auth.uid(),clock_timestamp()+make_interval(hours=>p_hours),
 jsonb_build_object('areas',coalesce(to_jsonb(p_areas),'[]'::jsonb),'subjects',coalesce(to_jsonb(p_subjects),'[]'::jsonb),'answer',p_answer,'comment',p_comment,'attention',p_attention,'count',p_count))
 RETURNING * INTO g;
 -- LIMIT NULL means every matching question. The advisory lock and unique
 -- reservation prevent duplicate allocations; content is CAS-checked on submission.
 INSERT INTO ai_collab.items(grant_id,question_id,question,original_hash,prior_explanation)
 SELECT g.id,q.id,jsonb_build_object('id',q.id,'area',q.area,'assunto',q.subject,'enunciado',q.statement,
    'alternativas',q.options,'resposta',q.answer,'instituicao',coalesce(q.instituicao,q.banca),'ano',q.ano,
    'tipo',q.tipo,'modalidade',q.modalidade,'especialidade_prova',q.especialidade_prova,
    'explicacao',q.explanation,'attention_required',q.attention_required,'imagens_count',coalesce(cardinality(q.images),0),'image_presentation',q.image_presentation),ai_collab.row_hash(q),q.explanation
 FROM ai_collab.eligible_multi(p_areas,p_subjects,p_answer,p_comment,p_attention) e JOIN public.public_questions q ON q.id=e.id ORDER BY q.id LIMIT p_count;
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n=0 THEN RAISE EXCEPTION 'No eligible questions' USING ERRCODE='22023'; END IF;
 UPDATE ai_collab.grants SET quota=n WHERE id=g.id;
 RETURN jsonb_build_object('id',g.id,'label',g.label,'area',g.area,'expires_at',g.expires_at,'reserved',n);
END $$;

-- Export pages don't recount the whole reservation. Use the same keyset and
-- expiry/revocation check as the external portal on every bounded request.
CREATE FUNCTION public.ai_collab_export_page(p_token text,p_after uuid,p_limit integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE g ai_collab.grants; items jsonb; next_id uuid;
BEGIN
 g:=ai_collab.check_token(p_token);
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50 THEN RAISE EXCEPTION 'Invalid page size' USING ERRCODE='22023'; END IF;
 WITH candidates AS MATERIALIZED (
   SELECT i.question_id,i.question FROM ai_collab.items i
   WHERE i.grant_id=g.id AND i.state='reserved' AND (p_after IS NULL OR i.question_id>p_after)
   ORDER BY i.question_id LIMIT p_limit+1
 ), page AS (SELECT * FROM candidates ORDER BY question_id LIMIT p_limit)
 SELECT coalesce(jsonb_agg(question ORDER BY question_id),'[]'::jsonb),
   CASE WHEN (SELECT count(*) FROM candidates)>p_limit THEN (array_agg(question_id ORDER BY question_id DESC))[1] END
 INTO items,next_id FROM page;
 RETURN jsonb_build_object('questions',items,'next_cursor',next_id);
END $$;

REVOKE ALL ON FUNCTION ai_collab.check_multi_scope(text[],text[],text,text,text),
 ai_collab.eligible_multi(text[],text[],text,text,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ai_collab_facets_multi(text[],text[],text,text,text),
 public.ai_collab_create_multi(text,text,text[],text[],text,text,text,integer,integer),
 public.ai_collab_export_page(text,uuid,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ai_collab_facets_multi(text[],text[],text,text,text),
 public.ai_collab_create_multi(text,text,text[],text[],text,text,text,integer,integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ai_collab_export_page(text,uuid,integer) TO anon, authenticated;
COMMIT;
