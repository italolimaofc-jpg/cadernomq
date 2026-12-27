-- Bounded read-only export through the same temporary token and reservation.
BEGIN;
CREATE FUNCTION public.ai_collab_archive_info(p_token text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE g ai_collab.grants; n integer;
BEGIN
 g:=ai_collab.check_token(p_token);
 SELECT count(*)::integer INTO n FROM ai_collab.items i WHERE i.grant_id=g.id AND i.state='reserved';
 RETURN jsonb_build_object('remaining',n,'expires_at',g.expires_at);
END $$;
CREATE FUNCTION public.ai_collab_archive_page(p_token text,p_after uuid,p_limit integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE g ai_collab.grants; items jsonb; next_id uuid;
BEGIN
 g:=ai_collab.check_token(p_token);
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'Invalid page size' USING ERRCODE='22023'; END IF;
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
REVOKE ALL ON FUNCTION public.ai_collab_archive_info(text),public.ai_collab_archive_page(text,uuid,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.ai_collab_archive_info(text),public.ai_collab_archive_page(text,uuid,integer) TO anon,authenticated;
COMMIT;
