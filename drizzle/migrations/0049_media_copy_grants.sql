-- Security lot 3A, step 2: authorized imports preserve media references.
BEGIN;
-- Existing verified copy/share operations grant media access only after their normal ownership or membership checks.
CREATE OR REPLACE FUNCTION public.fork_summary(p_summary_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_new_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Não autenticado';
  END IF;

  PERFORM caderno_media_internal.allow_copy(auth.uid(),s.user_id,s.content)
    FROM public.summaries s WHERE s.id=p_summary_id AND (s.is_public OR s.user_id=auth.uid()) FOR SHARE;
  INSERT INTO public.summaries (user_id, title, area, subject, content, is_public)
  SELECT auth.uid(), s.title || ' (cópia)', s.area, s.subject, s.content, false
  FROM public.summaries s
  WHERE s.id = p_summary_id AND (s.is_public = true OR s.user_id = auth.uid())
  RETURNING id INTO v_new_id;

  IF v_new_id IS NULL THEN
    RAISE EXCEPTION 'Resumo não encontrado ou não é público';
  END IF;

  RETURN v_new_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.fork_deck(target_deck_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  src public.flashcard_decks;
  src_image public.flashcard_deck_images;
  new_id uuid;
  new_image_id uuid;
  uid uuid := auth.uid();
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'not authenticated'; END IF;
  SELECT * INTO src FROM public.flashcard_decks WHERE id = target_deck_id AND (is_public OR user_id = uid) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'deck not found'; END IF;
  PERFORM 1 FROM public.flashcards c WHERE c.deck_id=src.id AND c.user_id=src.user_id ORDER BY c.id FOR SHARE;
  PERFORM 1 FROM public.flashcard_deck_images i WHERE i.deck_id=src.id ORDER BY i.id FOR SHARE;
  PERFORM caderno_media_internal.allow_copy(uid,src.user_id,src.image_source);
  PERFORM caderno_media_internal.allow_copy(uid,src.user_id,jsonb_build_array(c.image,c.front,c.back)::text)
    FROM public.flashcards c WHERE c.deck_id=src.id AND c.user_id=src.user_id;
  PERFORM caderno_media_internal.allow_copy(uid,src.user_id,i.image_source)
    FROM public.flashcard_deck_images i WHERE i.deck_id=src.id;
  INSERT INTO public.flashcard_decks (user_id, name, description, area, subject, is_public, forked_from_id, image_source)
  VALUES (uid, src.name || ' (cópia)', src.description, src.area, src.subject, false, src.id, src.image_source)
  RETURNING id INTO new_id;

  INSERT INTO public.flashcards (deck_id, user_id, front, back, area, subject, tags, difficulty, origin, image, image_side, image_annotation, image_position)
  SELECT new_id, uid, front, back, area, subject, tags, difficulty, 'comunidade', image, image_side, image_annotation, image_position
  FROM public.flashcards WHERE deck_id = src.id AND user_id = src.user_id AND image_id IS NULL;
  FOR src_image IN SELECT * FROM public.flashcard_deck_images WHERE deck_id = src.id ORDER BY position LOOP
    INSERT INTO public.flashcard_deck_images (deck_id, position, image_source)
    VALUES (new_id, src_image.position, src_image.image_source) RETURNING id INTO new_image_id;
    INSERT INTO public.flashcards (deck_id, user_id, image_id, front, back, area, subject, tags, difficulty, origin, image_annotation, image_position)
    SELECT new_id, uid, new_image_id, front, back, area, subject, tags, difficulty, 'comunidade', image_annotation, image_position
    FROM public.flashcards WHERE deck_id = src.id AND user_id = src.user_id AND image_id = src_image.id;
  END LOOP;
  IF uid <> src.user_id THEN
    UPDATE public.flashcard_decks SET copies_count = copies_count + 1 WHERE id = src.id;
  END IF;
  RETURN new_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.study_group_import(p_group uuid, p_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE u uuid:=auth.uid(); mat public.study_group_materials; existing jsonb; refs jsonb:='[]';
 item jsonb; img jsonb; c jsonb; image_map jsonb; kind text; src uuid; dst uuid; image_dst uuid; a text; s text; v_kit uuid;
BEGIN
 IF caderno_groups_internal.role_of(p_group) IS NULL THEN RAISE EXCEPTION 'Grupo indisponível.'; END IF;
 PERFORM 1 FROM public.study_group_members WHERE group_id=p_group AND user_id=u AND active FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Grupo indisponível.'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(u::text,709602));
 SELECT * INTO mat FROM public.study_group_materials WHERE group_id=p_group AND id=p_id AND allow_import FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'O autor não permitiu importar este material.'; END IF;
 SELECT result INTO existing FROM public.study_group_imports WHERE material_id=p_id AND user_id=u;
 IF FOUND THEN RETURN existing; END IF;
 PERFORM caderno_media_internal.allow_copy(u,mat.author_id,mat.payload::text);
 IF mat.kind='question' THEN
  INSERT INTO public.questions(user_id,statement,area,subject,options,answer,explanation,images,source)
  VALUES(u,mat.payload->>'statement',mat.area,mat.subject,coalesce(mat.payload->'options','[]'),mat.payload->>'answer',mat.payload->>'explanation',
   ARRAY(SELECT jsonb_array_elements_text(coalesce(mat.payload->'images','[]'))),'manual') RETURNING id INTO dst;
  existing:=jsonb_build_object('kind','question','id',dst);
 ELSE
  FOR item IN SELECT value FROM jsonb_array_elements(mat.payload->'items') LOOP
   kind:=item->>'kind'; src:=(item->>'id')::uuid; dst:=NULL;
   IF kind='question' THEN
    IF NOT EXISTS(SELECT FROM public.public_questions WHERE id=src) THEN CONTINUE; END IF;
    dst:=src;
   ELSE
    a:=btrim(coalesce(item->>'area','')); s:=btrim(coalesce(item->>'subject',''));
    IF a='' THEN a:='Sem vínculo'; s:='Sem vínculo'; ELSIF s='' THEN s:='Sem assunto'; END IF;
    IF kind='summary' THEN
     INSERT INTO public.summaries(user_id,title,area,subject,content,is_public)
     VALUES(u,item->>'title',a,s,item->>'content',false) RETURNING id INTO dst;
    ELSIF kind='deck' THEN
     INSERT INTO public.flashcard_decks(user_id,name,description,area,subject,image_source,is_public)
     VALUES(u,item->>'title',item->>'description',a,s,item->>'image_source',false) RETURNING id INTO dst;
     image_map:='{}';
     FOR img IN SELECT value FROM jsonb_array_elements(item->'images') LOOP
      INSERT INTO public.flashcard_deck_images(deck_id,position,image_source)
      VALUES(dst,(img->>'position')::integer,img->>'source') RETURNING id INTO image_dst;
      image_map:=image_map||jsonb_build_object(img->>'id',image_dst);
     END LOOP;
     FOR c IN SELECT value FROM jsonb_array_elements(item->'cards') LOOP
      INSERT INTO public.flashcards(deck_id,user_id,front,back,area,subject,tags,difficulty,origin,image,image_side,image_annotation,image_position,image_id)
      VALUES(dst,u,c->>'front',c->>'back',a,s,ARRAY(SELECT jsonb_array_elements_text(c->'tags')),c->>'difficulty',
       'comunidade',c->>'image',coalesce(c->>'image_side','back'),nullif(c->'image_annotation','null'::jsonb),
       (c->>'image_position')::integer,(image_map->>(c->>'image_id'))::uuid);
     END LOOP;
    ELSE RAISE EXCEPTION 'Material inválido.'; END IF;
   END IF;
   refs:=refs||jsonb_build_array(jsonb_build_object('kind',kind,'id',dst));
  END LOOP;
  IF jsonb_array_length(refs)=0 THEN RAISE EXCEPTION 'Nenhum material disponível.'; END IF;
  IF mat.kind='kit' THEN
   INSERT INTO public.study_kits(owner_id,title,description,items,imported) VALUES(u,mat.title,coalesce(mat.payload->>'description',''),refs,true) RETURNING id INTO v_kit;
   existing:=jsonb_build_object('kind','kit','id',v_kit);
  ELSE existing:=refs->0; END IF;
 END IF;
 INSERT INTO public.study_group_imports(material_id,user_id,result) VALUES(p_id,u,existing);
 RETURN existing;
END $function$;

CREATE OR REPLACE FUNCTION public.study_kit_import(p_edition uuid, p_request uuid, p_links jsonb, p_copy_kit boolean DEFAULT false, p_copy_items boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
 v_owner uuid:=auth.uid(); pub public.study_kit_editions; receipt public.study_kit_imports;
 item jsonb; img jsonb; c jsonb; link jsonb; image_map jsonb; refs jsonb:='[]';
 kind text; src uuid; dst uuid; image_dst uuid; a text; s text; v_kit uuid; v_skipped integer:=0;
BEGIN
 IF v_owner IS NULL OR p_request IS NULL OR jsonb_typeof(p_links) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Importação inválida.'; END IF;
 -- Serialize a recipient's imports so independent retries cannot duplicate copies.
 PERFORM pg_advisory_xact_lock(hashtextextended(v_owner::text,739102));
 SELECT * INTO receipt FROM public.study_kit_imports WHERE owner_id=v_owner AND request_id=p_request;
 IF FOUND THEN
  IF receipt.edition_id<>p_edition OR receipt.kit_id IS NULL THEN RAISE EXCEPTION 'Operação de importação indisponível.'; END IF;
  RETURN jsonb_build_object('id',receipt.kit_id,'skipped',receipt.skipped);
 END IF;
 SELECT * INTO pub FROM public.study_kit_editions WHERE id=p_edition AND revoked_at IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Esta edição não está mais disponível.'; END IF;
 IF NOT p_copy_kit THEN
  SELECT * INTO receipt FROM public.study_kit_imports WHERE owner_id=v_owner AND edition_id=p_edition AND kit_id IS NOT NULL LIMIT 1;
  IF FOUND THEN
   INSERT INTO public.study_kit_imports VALUES(v_owner,p_request,p_edition,receipt.kit_id,receipt.skipped);
   RETURN jsonb_build_object('id',receipt.kit_id,'skipped',receipt.skipped);
  END IF;
 END IF;
 PERFORM caderno_media_internal.allow_copy(v_owner,pub.owner_id,pub.snapshot::text);
 FOR item IN SELECT value FROM jsonb_array_elements(pub.snapshot) LOOP
  kind:=item->>'kind'; src:=(item->>'id')::uuid; dst:=NULL;
  IF kind='question' THEN
   IF NOT EXISTS(SELECT FROM public.public_questions WHERE id=src) THEN v_skipped:=v_skipped+1; CONTINUE; END IF;
   dst:=src;
  ELSE
   IF NOT p_copy_items THEN
    SELECT target_id INTO dst FROM public.study_kit_material_copies
    WHERE owner_id=v_owner AND edition_id=p_edition AND source_id=src AND study_kit_material_copies.kind=item->>'kind';
    IF dst IS NOT NULL AND ((kind='summary' AND NOT EXISTS(SELECT FROM public.summaries WHERE id=dst AND user_id=v_owner))
     OR (kind='deck' AND NOT EXISTS(SELECT FROM public.flashcard_decks WHERE id=dst AND user_id=v_owner))) THEN dst:=NULL; END IF;
   END IF;
   IF dst IS NULL THEN
    link:=p_links->(kind||':'||src::text); a:=btrim(coalesce(link->>'area','')); s:=btrim(coalesce(link->>'subject',''));
    IF length(a) NOT BETWEEN 1 AND 180 OR length(s) NOT BETWEEN 1 AND 180 OR ((a='Sem vínculo')<>(s='Sem vínculo'))
    THEN RAISE EXCEPTION 'Escolha uma área e um assunto, ou Sem vínculo.'; END IF;
    IF NOT (a='Sem vínculo' AND s='Sem vínculo') AND NOT EXISTS(
      SELECT FROM public.public_questions q WHERE q.area=a AND (q.subject=s OR s='Sem assunto')
      UNION ALL SELECT FROM public.questions q WHERE q.user_id=v_owner AND q.area=a AND (q.subject=s OR s='Sem assunto')
    ) THEN RAISE EXCEPTION 'O destino não existe no seu catálogo. Escolha outro vínculo.'; END IF;
    IF kind='summary' THEN
     INSERT INTO public.summaries(user_id,title,area,subject,content,is_public)
     VALUES(v_owner,item->>'title',a,s,item->>'content',false) RETURNING id INTO dst;
    ELSIF kind='deck' THEN
     INSERT INTO public.flashcard_decks(user_id,name,description,area,subject,image_source,is_public)
     VALUES(v_owner,item->>'title',item->>'description',a,s,item->>'image_source',false) RETURNING id INTO dst;
     image_map:='{}';
     FOR img IN SELECT value FROM jsonb_array_elements(item->'images') LOOP
      INSERT INTO public.flashcard_deck_images(deck_id,position,image_source)
      VALUES(dst,(img->>'position')::integer,img->>'source') RETURNING id INTO image_dst;
      image_map:=image_map||jsonb_build_object(img->>'id',image_dst);
     END LOOP;
     FOR c IN SELECT value FROM jsonb_array_elements(item->'cards') LOOP
      INSERT INTO public.flashcards(deck_id,user_id,front,back,area,subject,tags,difficulty,origin,image,image_side,image_annotation,image_position,image_id)
      VALUES(dst,v_owner,c->>'front',c->>'back',a,s,ARRAY(SELECT jsonb_array_elements_text(c->'tags')),c->>'difficulty',
       'comunidade',c->>'image',coalesce(c->>'image_side','back'),nullif(c->'image_annotation','null'::jsonb),
       (c->>'image_position')::integer,(image_map->>(c->>'image_id'))::uuid);
     END LOOP;
    ELSE RAISE EXCEPTION 'Material inválido.'; END IF;
    INSERT INTO public.study_kit_material_copies VALUES(v_owner,p_edition,kind,src,dst)
      ON CONFLICT ON CONSTRAINT study_kit_material_copies_pkey DO UPDATE SET target_id=excluded.target_id;
   END IF;
  END IF;
  refs:=refs||jsonb_build_array(jsonb_build_object('kind',kind,'id',dst));
 END LOOP;
 IF jsonb_array_length(refs)=0 THEN RAISE EXCEPTION 'Nenhum material deste kit está disponível.'; END IF;
 INSERT INTO public.study_kits(owner_id,title,description,items,imported)
 VALUES(v_owner,pub.title,pub.description,refs,true) RETURNING id INTO v_kit;
 INSERT INTO public.study_kit_imports VALUES(v_owner,p_request,p_edition,v_kit,v_skipped);
 RETURN jsonb_build_object('id',v_kit,'skipped',v_skipped);
END $function$;


NOTIFY pgrst,'reload schema';
COMMIT;
