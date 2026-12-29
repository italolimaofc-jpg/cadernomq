BEGIN;
ALTER TABLE public.flashcards
 ADD COLUMN front_images text[] NOT NULL DEFAULT '{}',
 ADD COLUMN back_images text[] NOT NULL DEFAULT '{}',
 ADD COLUMN front_count integer GENERATED ALWAYS AS (cardinality(front_images)) STORED,
 ADD COLUMN back_count integer GENERATED ALWAYS AS (cardinality(back_images)) STORED,
 ADD COLUMN media_version uuid;

GRANT INSERT(front_images,back_images), UPDATE(front_images,back_images) ON public.flashcards TO authenticated;
GRANT SELECT(front_images,back_images,front_count,back_count,media_version) ON public.flashcards TO authenticated;

CREATE FUNCTION public.validate_flashcard_faces() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
DECLARE src text; total bigint:=0;
BEGIN
 IF TG_OP='UPDATE' AND NEW.front_images=OLD.front_images AND NEW.back_images=OLD.back_images
 AND NEW.front=OLD.front AND NEW.back=OLD.back AND NEW.image IS NOT DISTINCT FROM OLD.image AND NEW.image_annotation IS NOT DISTINCT FROM OLD.image_annotation THEN
 RETURN NEW;
 END IF;
 IF cardinality(NEW.front_images)+cardinality(NEW.back_images)=0 THEN
   NEW.media_version:=NULL;
   RETURN NEW;
 END IF;
 IF NEW.image IS NOT NULL OR NEW.image_annotation IS NOT NULL
 OR coalesce(array_ndims(NEW.front_images),1)<>1 OR coalesce(array_ndims(NEW.back_images),1)<>1
 OR array_lower(NEW.front_images,1)<>1 OR array_lower(NEW.back_images,1)<>1
 OR cardinality(NEW.front_images)>12 OR cardinality(NEW.back_images)>12
 OR (btrim(NEW.front)='' AND cardinality(NEW.front_images)=0)
 OR (btrim(NEW.back)='' AND cardinality(NEW.back_images)=0) THEN
   RAISE EXCEPTION 'Cartão com imagens inválido';
 END IF;
 FOREACH src IN ARRAY (NEW.front_images || NEW.back_images) LOOP
   IF src IS NULL OR length(src)>13981050 OR src !~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$' THEN
     RAISE EXCEPTION 'Imagem inválida';
   END IF;
   IF octet_length(decode(split_part(src,',',2),'base64'))>10485760 THEN RAISE EXCEPTION 'Imagem acima de 10 MB'; END IF;
   total:=total+octet_length(decode(split_part(src,',',2),'base64'));
 END LOOP;
 IF total>20971520 THEN RAISE EXCEPTION 'Limite de 20 MB por cartão'; END IF;
 IF TG_OP='INSERT' OR NEW.front_images IS DISTINCT FROM OLD.front_images OR NEW.back_images IS DISTINCT FROM OLD.back_images THEN NEW.media_version:=gen_random_uuid(); END IF;
 RETURN NEW;
END;
$$;
CREATE TRIGGER flashcard_faces BEFORE INSERT OR UPDATE OF front_images,back_images,image,image_annotation,front,back
ON public.flashcards FOR EACH ROW EXECUTE FUNCTION public.validate_flashcard_faces();

CREATE FUNCTION public.flashcard_photo(p_id uuid,p_version uuid,p_index integer) RETURNS text
LANGUAGE sql SECURITY INVOKER STABLE SET search_path='' AS $$
 SELECT CASE WHEN p_index<front_count THEN front_images[p_index+1] ELSE back_images[p_index-front_count+1] END
 FROM public.flashcards WHERE id=p_id AND media_version=p_version AND p_index>=0 AND user_id=auth.uid()
$$;
REVOKE EXECUTE ON FUNCTION public.flashcard_photo(uuid,uuid,integer) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.flashcard_photo(uuid,uuid,integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.import_flashcard_deck_images(p_deck_id uuid, p_name text, p_images jsonb, p_cards jsonb)
RETURNS uuid LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE target_id uuid := p_deck_id; entry jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not authenticated'; END IF;
  IF jsonb_typeof(p_images) IS DISTINCT FROM 'array' OR (jsonb_array_length(p_images) = 0 AND jsonb_array_length(p_cards)=0)
    OR jsonb_typeof(p_cards) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'invalid image deck';
  END IF;
  IF target_id IS NULL THEN
    INSERT INTO public.flashcard_decks (name) VALUES (btrim(p_name)) RETURNING id INTO target_id;
  END IF;
  FOR entry IN SELECT value FROM jsonb_array_elements(p_images) LOOP
    PERFORM public.append_flashcard_deck_image(target_id, entry->>'source', entry->'cards');
  END LOOP;
  INSERT INTO public.flashcards (deck_id, front, back, area, subject, tags, difficulty, origin, image, image_side, front_images, back_images)
  SELECT target_id, card->>'front', card->>'back', card->>'area', card->>'subject',
    ARRAY(SELECT jsonb_array_elements_text(coalesce(card->'tags', '[]'::jsonb))),
    card->>'difficulty', 'json', card->>'image', coalesce(card->>'image_side', 'back'), ARRAY(SELECT jsonb_array_elements_text(nullif(card->'front_images','null'::jsonb))), ARRAY(SELECT jsonb_array_elements_text(nullif(card->'back_images','null'::jsonb)))
  FROM jsonb_array_elements(p_cards) AS entries(card);
  RETURN target_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.export_flashcard_deck(target_deck_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH source_deck AS (
    SELECT d.* FROM public.flashcard_decks d
    WHERE auth.uid() IS NOT NULL AND d.id = target_deck_id AND (d.is_public OR d.user_id = auth.uid())
  ), images AS (
    SELECT NULL::uuid AS id, 1 AS position, d.image_source FROM source_deck d WHERE d.image_source IS NOT NULL
    UNION ALL
    SELECT i.id, i.position, i.image_source
    FROM public.flashcard_deck_images i JOIN source_deck d ON d.id = i.deck_id
  ), cards AS (
    SELECT c.image_id, c.image_annotation IS NOT NULL AS annotated, c.image_position, c.created_at, c.id,
      jsonb_strip_nulls(jsonb_build_object(
        'front', c.front, 'back', c.back, 'subject', c.area, 'topic', c.subject,
        'tags', c.tags, 'difficulty', c.difficulty, 'annotation', c.image_annotation,
        'image', c.image, 'image_side', c.image_side, 'front_images',c.front_images,'back_images',c.back_images
      )) AS content
    FROM public.flashcards c JOIN source_deck d ON c.deck_id = d.id AND c.user_id = d.user_id
  )
  SELECT jsonb_build_object(
    'deck', d.name,
    'cards', coalesce((SELECT jsonb_agg(c.content ORDER BY c.created_at, c.id) FROM cards c WHERE NOT c.annotated), '[]'::jsonb),
    'images', coalesce((
      SELECT jsonb_agg(jsonb_build_object('source', i.image_source, 'cards', marks.cards) ORDER BY i.position)
      FROM images i
      CROSS JOIN LATERAL (
        SELECT jsonb_agg(c.content ORDER BY c.image_position) AS cards
        FROM cards c WHERE c.annotated AND c.image_id IS NOT DISTINCT FROM i.id
      ) AS marks
      WHERE marks.cards IS NOT NULL
    ), '[]'::jsonb)
  )
  FROM source_deck d;
$$;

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

  INSERT INTO public.flashcards (deck_id, user_id, front, back, area, subject, tags, difficulty, origin, image, image_side, front_images, back_images, image_annotation, image_position)
  SELECT new_id, uid, front, back, area, subject, tags, difficulty, 'comunidade', image, image_side, front_images, back_images, image_annotation, image_position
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
      INSERT INTO public.flashcards(deck_id,user_id,front,back,area,subject,tags,difficulty,origin,image,image_side,front_images,back_images,image_annotation,image_position,image_id)
      VALUES(dst,u,c->>'front',c->>'back',a,s,ARRAY(SELECT jsonb_array_elements_text(c->'tags')),c->>'difficulty',
       'comunidade',c->>'image',coalesce(c->>'image_side','back'),ARRAY(SELECT jsonb_array_elements_text(nullif(c->'front_images','null'::jsonb))), ARRAY(SELECT jsonb_array_elements_text(nullif(c->'back_images','null'::jsonb))),nullif(c->'image_annotation','null'::jsonb),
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
      INSERT INTO public.flashcards(deck_id,user_id,front,back,area,subject,tags,difficulty,origin,image,image_side,front_images,back_images,image_annotation,image_position,image_id)
      VALUES(dst,v_owner,c->>'front',c->>'back',a,s,ARRAY(SELECT jsonb_array_elements_text(c->'tags')),c->>'difficulty',
       'comunidade',c->>'image',coalesce(c->>'image_side','back'),ARRAY(SELECT jsonb_array_elements_text(nullif(c->'front_images','null'::jsonb))), ARRAY(SELECT jsonb_array_elements_text(nullif(c->'back_images','null'::jsonb))),nullif(c->'image_annotation','null'::jsonb),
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

CREATE OR REPLACE FUNCTION public.study_kit_share(p_id uuid, p_visibility text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE k public.study_kits; v_owner uuid:=auth.uid(); v_manifest jsonb; v_snapshot jsonb; v_id uuid; v_author text;
BEGIN
 IF p_visibility IS NULL OR p_visibility NOT IN ('link','community') THEN RAISE EXCEPTION 'Escolha como compartilhar.'; END IF;
 SELECT * INTO k FROM public.study_kits WHERE id=p_id AND owner_id=v_owner FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Kit indisponível.'; END IF;
 IF jsonb_array_length(k.items)=0 THEN RAISE EXCEPTION 'Adicione pelo menos um material.'; END IF;
 -- Prevent deletion/edits between checking ownership and capturing the edition.
 PERFORM 1 FROM public.summaries s JOIN jsonb_array_elements(k.items) x ON
   x->>'kind'='summary' AND s.id=(x->>'id')::uuid AND s.user_id=v_owner ORDER BY s.id FOR SHARE OF s;
 PERFORM 1 FROM public.flashcard_decks d JOIN jsonb_array_elements(k.items) x ON
   x->>'kind'='deck' AND d.id=(x->>'id')::uuid AND d.user_id=v_owner ORDER BY d.id FOR SHARE OF d;
 v_manifest:=public.study_kit_items(k.items,v_owner);
 IF EXISTS(SELECT FROM jsonb_array_elements(v_manifest) x WHERE NOT (x->>'available')::boolean)
 THEN RAISE EXCEPTION 'Retire do kit os materiais indisponíveis antes de compartilhar.'; END IF;

 SELECT jsonb_agg(x.meta || CASE x.meta->>'kind'
  WHEN 'summary' THEN jsonb_build_object('content',s.content)
  WHEN 'deck' THEN jsonb_build_object('description',d.description,'image_source',d.image_source,'images',
   coalesce((SELECT jsonb_agg(jsonb_build_object('id',i.id,'position',i.position,'source',i.image_source) ORDER BY i.position)
    FROM public.flashcard_deck_images i WHERE i.deck_id=d.id),'[]'::jsonb),'cards',
   coalesce((SELECT jsonb_agg(jsonb_build_object(
     'front',c.front,'back',c.back,'tags',c.tags,'difficulty',c.difficulty,'image',c.image,'image_side',c.image_side, 'front_images',c.front_images,'back_images',c.back_images,
     'image_annotation',c.image_annotation,'image_position',c.image_position,'image_id',c.image_id) ORDER BY c.created_at,c.id)
    FROM public.flashcards c WHERE c.deck_id=d.id AND c.user_id=v_owner),'[]'::jsonb))
  ELSE '{}'::jsonb END ORDER BY x.pos)
 INTO v_snapshot
 FROM jsonb_array_elements(v_manifest) WITH ORDINALITY AS x(meta,pos)
 LEFT JOIN public.summaries s ON x.meta->>'kind'='summary' AND s.id=(x.meta->>'id')::uuid AND s.user_id=v_owner
 LEFT JOIN public.flashcard_decks d ON x.meta->>'kind'='deck' AND d.id=(x.meta->>'id')::uuid AND d.user_id=v_owner;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(v_snapshot) q
  WHERE (q->>'kind'='summary' AND (
   q->>'content' IS NULL OR q->>'content' ~* '<(iframe|object|embed|video|audio|svg|math|source)[[:space:]>]'
   OR q->>'content' ~* '[?&#](access_token|token|signature|sig|api[_-]?key|x-amz-[^=]+|x-goog-[^=]+)='
   OR q->>'content' ~* 'srcset[[:space:]]*=|url[[:space:]]*\(|on[a-z]+[[:space:]]*='
   OR q->>'content' ~* '/storage/v1/object/(sign|authenticated)/|https://([a-z0-9-]+\.)*(localhost|local|internal)(/|["''])'
   OR regexp_replace(q->>'content','[[:space:]]src[[:space:]]*=[[:space:]]*["'']https://([a-z0-9-]+\.)+[a-z]{2,}(/[a-z0-9/%._~+@=-]*)?["'']','','gi')
      ~* '[[:space:]]src[[:space:]]*=|!\[[^]]*\][[:space:]]*\('
  )) OR (q->>'kind'='deck' AND EXISTS(SELECT FROM jsonb_array_elements(q->'cards') c
   WHERE c->>'image' IS NOT NULL AND c->>'image' !~* '^data:image/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$' AND NOT caderno_media_internal.is_managed_url(c->>'image',v_owner))))
 THEN RAISE EXCEPTION 'O kit tem mídia protegida ou incompatível. Use uma imagem pública estável no resumo ou retire o material antes de compartilhar.'; END IF;
 IF octet_length(v_snapshot::text)>35*1024*1024 THEN RAISE EXCEPTION 'O kit compartilhável excede 35 MiB.'; END IF;
 SELECT nullif(btrim(display_name),'') INTO v_author FROM public.profiles WHERE id=v_owner;
 PERFORM caderno_media_internal.assert_snapshot(v_owner,v_snapshot::text);
 UPDATE public.study_kit_editions SET revoked_at=now() WHERE kit_id=k.id AND revoked_at IS NULL;
 INSERT INTO public.study_kit_editions(kit_id,owner_id,title,description,author,visibility,manifest,snapshot)
 VALUES(k.id,v_owner,k.title,k.description,coalesce(v_author,'Estudante do Caderno'),p_visibility,v_manifest,v_snapshot)
 RETURNING id INTO v_id;
 RETURN v_id;
END $function$;

CREATE OR REPLACE FUNCTION public.study_kit_share_with_images(p_id uuid, p_visibility text, p_images jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE k public.study_kits; v_owner uuid:=auth.uid(); v_manifest jsonb; v_snapshot jsonb; v_id uuid; v_author text;
  media record; summary_row record; remaining text; chunks text[]; encoded text; image_bytes bytea; summary_title text; offset_at int; total_encoded bigint := 0;
BEGIN
 IF p_visibility IS NULL OR p_visibility NOT IN ('link','community') THEN RAISE EXCEPTION 'Escolha como compartilhar.'; END IF;
 IF coalesce(jsonb_typeof(p_images),'') <> 'object' OR octet_length(p_images::text)>24*1024*1024
    OR (SELECT count(*) FROM jsonb_object_keys(p_images))>250
 THEN RAISE EXCEPTION 'A edição excede o limite de imagens.'; END IF;
 SELECT * INTO k FROM public.study_kits WHERE id=p_id AND owner_id=v_owner FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Kit indisponível.'; END IF;
 IF jsonb_array_length(k.items)=0 THEN RAISE EXCEPTION 'Adicione pelo menos um material.'; END IF;
 -- Prevent deletion/edits between checking ownership and capturing the edition.
 PERFORM 1 FROM public.summaries s JOIN jsonb_array_elements(k.items) x ON
   x->>'kind'='summary' AND s.id=(x->>'id')::uuid AND s.user_id=v_owner ORDER BY s.id FOR SHARE OF s;
 PERFORM 1 FROM public.flashcard_decks d JOIN jsonb_array_elements(k.items) x ON
   x->>'kind'='deck' AND d.id=(x->>'id')::uuid AND d.user_id=v_owner ORDER BY d.id FOR SHARE OF d;
 v_manifest:=public.study_kit_items(k.items,v_owner);
 IF EXISTS(SELECT FROM jsonb_array_elements(v_manifest) x WHERE NOT (x->>'available')::boolean)
 THEN RAISE EXCEPTION 'Retire do kit os materiais indisponíveis antes de compartilhar.'; END IF;

 SELECT jsonb_agg(x.meta || CASE x.meta->>'kind'
  WHEN 'summary' THEN jsonb_build_object('content',s.content)
  WHEN 'deck' THEN jsonb_build_object('description',d.description,'image_source',d.image_source,'images',
   coalesce((SELECT jsonb_agg(jsonb_build_object('id',i.id,'position',i.position,'source',i.image_source) ORDER BY i.position)
    FROM public.flashcard_deck_images i WHERE i.deck_id=d.id),'[]'::jsonb),'cards',
   coalesce((SELECT jsonb_agg(jsonb_build_object(
     'front',c.front,'back',c.back,'tags',c.tags,'difficulty',c.difficulty,'image',c.image,'image_side',c.image_side, 'front_images',c.front_images,'back_images',c.back_images,
     'image_annotation',c.image_annotation,'image_position',c.image_position,'image_id',c.image_id) ORDER BY c.created_at,c.id)
    FROM public.flashcards c WHERE c.deck_id=d.id AND c.user_id=v_owner),'[]'::jsonb))
  ELSE '{}'::jsonb END ORDER BY x.pos)
 INTO v_snapshot
 FROM jsonb_array_elements(v_manifest) WITH ORDINALITY AS x(meta,pos)
 LEFT JOIN public.summaries s ON x.meta->>'kind'='summary' AND s.id=(x.meta->>'id')::uuid AND s.user_id=v_owner
 LEFT JOIN public.flashcard_decks d ON x.meta->>'kind'='deck' AND d.id=(x.meta->>'id')::uuid AND d.user_id=v_owner;
 -- Copia apenas imagens do dono que já aparecem nos resumos persistidos.
 FOR summary_row IN SELECT q.item,q.pos FROM jsonb_array_elements(v_snapshot) WITH ORDINALITY q(item,pos)
  WHERE q.item->>'kind'='summary'
 LOOP
  summary_title := coalesce(summary_row.item->>'title','Resumo');
  remaining := summary_row.item->>'content';
  chunks := ARRAY[]::text[];
  FOR media IN
   SELECT x.ref[1] AS attr,x.ref[2] AS url,x.ref[3] AS path
   FROM regexp_matches(remaining,
    $src$([[:space:]]src[[:space:]]*=[[:space:]]*["'](https://[a-z0-9.-]+/storage/v1/object/(?:sign|authenticated)/question-images/([a-z0-9_.-]+/[a-z0-9_.-]+)(?:\?[^"'<>[:space:]]*)?)["'])$src$,'gi') x(ref)
  LOOP
   IF split_part(media.path,'/',1)<>v_owner::text
     OR NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id='question-images' AND o.name=media.path)
   THEN RAISE EXCEPTION 'A imagem de “%” não está no seu acervo ou não está mais disponível.', summary_title; END IF;
   encoded := p_images->>media.path;
   IF encoded IS NULL OR octet_length(encoded)>256*1024
     OR encoded !~ $webp$^data:image/webp;base64,[A-Za-z0-9+/]+={0,2}$$webp$
     OR length(substr(encoded,24)) % 4 <> 0
   THEN RAISE EXCEPTION 'Não foi possível preparar a imagem de “%”. Nenhuma edição foi publicada.', summary_title; END IF;
   total_encoded := total_encoded + octet_length(encoded);
   IF total_encoded>28*1024*1024 THEN RAISE EXCEPTION 'Divida o kit: a edição contém imagens demais.'; END IF;
   offset_at := strpos(remaining,media.attr);
   IF offset_at=0 THEN RAISE EXCEPTION 'Não foi possível preparar as imagens de “%”.', summary_title; END IF;
   chunks := array_append(chunks,substr(remaining,1,offset_at-1)||replace(media.attr,media.url,encoded));
   remaining := substr(remaining,offset_at+length(media.attr));
  END LOOP;
  IF cardinality(chunks)>0 THEN
   v_snapshot := jsonb_set(v_snapshot,ARRAY[(summary_row.pos-1)::text,'content'],to_jsonb(array_to_string(chunks,'')||remaining),false);
  END IF;
 END LOOP;
 -- Valida também as imagens WebP que já vieram de kits importados.
 FOR media IN
  SELECT x.ref[1] AS encoded
  FROM jsonb_array_elements(v_snapshot) q(item)
  CROSS JOIN LATERAL regexp_matches(q.item->>'content',
   $inline$[[:space:]]src[[:space:]]*=[[:space:]]*["'](data:image/webp;base64,[A-Za-z0-9+/]+={0,2})["']$inline$,'gi') x(ref)
  WHERE q.item->>'kind'='summary'
 LOOP
  IF octet_length(media.encoded)>256*1024 OR length(substr(media.encoded,24)) % 4 <> 0
  THEN RAISE EXCEPTION 'A edição contém uma imagem incorporada inválida ou grande demais.'; END IF;
  image_bytes := decode(substr(media.encoded,24),'base64');
  IF octet_length(image_bytes)<20 OR substring(image_bytes FROM 1 FOR 4) <> convert_to('RIFF','UTF8')
    OR substring(image_bytes FROM 9 FOR 4) <> convert_to('WEBP','UTF8')
  THEN RAISE EXCEPTION 'A edição contém uma imagem incorporada que não é WebP.'; END IF;
 END LOOP;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(v_snapshot) q
  WHERE (q->>'kind'='summary' AND (
   q->>'content' IS NULL OR q->>'content' ~* '<(iframe|object|embed|video|audio|svg|math|source)[[:space:]>]'
   OR q->>'content' ~* '[?&#](access_token|token|signature|sig|api[_-]?key|x-amz-[^=]+|x-goog-[^=]+)='
   OR q->>'content' ~* 'srcset[[:space:]]*=|url[[:space:]]*\(|on[a-z]+[[:space:]]*='
   OR q->>'content' ~* '/storage/v1/object/(sign|authenticated)/|https://([a-z0-9-]+\.)*(localhost|local|internal)(/|["''])'
   OR regexp_replace(q->>'content','[[:space:]]src[[:space:]]*=[[:space:]]*["''](https://([a-z0-9-]+\.)+[a-z]{2,}(/[a-z0-9/%._~+@=-]*)?|data:image/webp;base64,[A-Za-z0-9+/]+={0,2})["'']','','gi')
      ~* '[[:space:]]src[[:space:]]*=|!\[[^]]*\][[:space:]]*\('
  )) OR (q->>'kind'='deck' AND EXISTS(SELECT FROM jsonb_array_elements(q->'cards') c
   WHERE c->>'image' IS NOT NULL AND c->>'image' !~* '^data:image/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$' AND NOT caderno_media_internal.is_managed_url(c->>'image',v_owner))))
 THEN RAISE EXCEPTION 'O kit tem mídia protegida ou incompatível. Use uma imagem pública estável no resumo ou retire o material antes de compartilhar.'; END IF;
 IF octet_length(v_snapshot::text)>35*1024*1024 THEN RAISE EXCEPTION 'O kit compartilhável excede 35 MiB.'; END IF;
 SELECT nullif(btrim(display_name),'') INTO v_author FROM public.profiles WHERE id=v_owner;
 PERFORM caderno_media_internal.assert_snapshot(v_owner,v_snapshot::text);
 UPDATE public.study_kit_editions SET revoked_at=now() WHERE kit_id=k.id AND revoked_at IS NULL;
 INSERT INTO public.study_kit_editions(kit_id,owner_id,title,description,author,visibility,manifest,snapshot)
 VALUES(k.id,v_owner,k.title,k.description,coalesce(v_author,'Estudante do Caderno'),p_visibility,v_manifest,v_snapshot)
 RETURNING id INTO v_id;
 RETURN v_id;
END $function$;

CREATE OR REPLACE FUNCTION caderno_groups_internal.capture(p_refs jsonb, p_images jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_owner uuid:=auth.uid(); v_manifest jsonb; v_snapshot jsonb;
 media record; summary_row record; remaining text; chunks text[]; encoded text; image_bytes bytea; summary_title text; offset_at int; total_encoded bigint:=0;
BEGIN
 IF v_owner IS NULL OR jsonb_typeof(p_refs) IS DISTINCT FROM 'array' OR jsonb_array_length(p_refs) NOT BETWEEN 1 AND 200 THEN RAISE EXCEPTION 'Material inválido.'; END IF;
 IF coalesce(jsonb_typeof(p_images),'') <> 'object' OR octet_length(p_images::text)>24*1024*1024 OR (SELECT count(*) FROM jsonb_object_keys(p_images))>250 THEN RAISE EXCEPTION 'Limite de imagens.'; END IF;
 -- Prevent deletion/edits between checking ownership and capturing the edition.
 PERFORM 1 FROM public.summaries s JOIN jsonb_array_elements(p_refs) x ON
   x->>'kind'='summary' AND s.id=(x->>'id')::uuid AND s.user_id=v_owner ORDER BY s.id FOR SHARE OF s;
 PERFORM 1 FROM public.flashcard_decks d JOIN jsonb_array_elements(p_refs) x ON
   x->>'kind'='deck' AND d.id=(x->>'id')::uuid AND d.user_id=v_owner ORDER BY d.id FOR SHARE OF d;
 v_manifest:=public.study_kit_items(p_refs,v_owner);
 IF EXISTS(SELECT FROM jsonb_array_elements(v_manifest) x WHERE NOT (x->>'available')::boolean)
 THEN RAISE EXCEPTION 'Retire do kit os materiais indisponíveis antes de compartilhar.'; END IF;

 SELECT jsonb_agg(x.meta || CASE x.meta->>'kind'
  WHEN 'summary' THEN jsonb_build_object('content',s.content)
  WHEN 'deck' THEN jsonb_build_object('description',d.description,'image_source',d.image_source,'images',
   coalesce((SELECT jsonb_agg(jsonb_build_object('id',i.id,'position',i.position,'source',i.image_source) ORDER BY i.position)
    FROM public.flashcard_deck_images i WHERE i.deck_id=d.id),'[]'::jsonb),'cards',
   coalesce((SELECT jsonb_agg(jsonb_build_object(
     'front',c.front,'back',c.back,'tags',c.tags,'difficulty',c.difficulty,'image',c.image,'image_side',c.image_side, 'front_images',c.front_images,'back_images',c.back_images,
     'image_annotation',c.image_annotation,'image_position',c.image_position,'image_id',c.image_id) ORDER BY c.created_at,c.id)
    FROM public.flashcards c WHERE c.deck_id=d.id AND c.user_id=v_owner),'[]'::jsonb))
  ELSE '{}'::jsonb END ORDER BY x.pos)
 INTO v_snapshot
 FROM jsonb_array_elements(v_manifest) WITH ORDINALITY AS x(meta,pos)
 LEFT JOIN public.summaries s ON x.meta->>'kind'='summary' AND s.id=(x.meta->>'id')::uuid AND s.user_id=v_owner
 LEFT JOIN public.flashcard_decks d ON x.meta->>'kind'='deck' AND d.id=(x.meta->>'id')::uuid AND d.user_id=v_owner;
 -- Copia apenas imagens do dono que já aparecem nos resumos persistidos.
 FOR summary_row IN SELECT q.item,q.pos FROM jsonb_array_elements(v_snapshot) WITH ORDINALITY q(item,pos)
  WHERE q.item->>'kind'='summary'
 LOOP
  summary_title := coalesce(summary_row.item->>'title','Resumo');
  remaining := summary_row.item->>'content';
  chunks := ARRAY[]::text[];
  FOR media IN
   SELECT x.ref[1] AS attr,x.ref[2] AS url,x.ref[3] AS path
   FROM regexp_matches(remaining,
    $src$([[:space:]]src[[:space:]]*=[[:space:]]*["'](https://[a-z0-9.-]+/storage/v1/object/(?:sign|authenticated)/question-images/([a-z0-9_.-]+/[a-z0-9_.-]+)(?:\?[^"'<>[:space:]]*)?)["'])$src$,'gi') x(ref)
  LOOP
   IF split_part(media.path,'/',1)<>v_owner::text
     OR NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id='question-images' AND o.name=media.path)
   THEN RAISE EXCEPTION 'A imagem de “%” não está no seu acervo ou não está mais disponível.', summary_title; END IF;
   encoded := p_images->>media.path;
   IF encoded IS NULL OR octet_length(encoded)>256*1024
     OR encoded !~ $webp$^data:image/webp;base64,[A-Za-z0-9+/]+={0,2}$$webp$
     OR length(substr(encoded,24)) % 4 <> 0
   THEN RAISE EXCEPTION 'Não foi possível preparar a imagem de “%”. Nenhuma edição foi publicada.', summary_title; END IF;
   total_encoded := total_encoded + octet_length(encoded);
   IF total_encoded>28*1024*1024 THEN RAISE EXCEPTION 'Divida o kit: a edição contém imagens demais.'; END IF;
   offset_at := strpos(remaining,media.attr);
   IF offset_at=0 THEN RAISE EXCEPTION 'Não foi possível preparar as imagens de “%”.', summary_title; END IF;
   chunks := array_append(chunks,substr(remaining,1,offset_at-1)||replace(media.attr,media.url,encoded));
   remaining := substr(remaining,offset_at+length(media.attr));
  END LOOP;
  IF cardinality(chunks)>0 THEN
   v_snapshot := jsonb_set(v_snapshot,ARRAY[(summary_row.pos-1)::text,'content'],to_jsonb(array_to_string(chunks,'')||remaining),false);
  END IF;
 END LOOP;
 -- Valida também as imagens WebP que já vieram de kits importados.
 FOR media IN
  SELECT x.ref[1] AS encoded
  FROM jsonb_array_elements(v_snapshot) q(item)
  CROSS JOIN LATERAL regexp_matches(q.item->>'content',
   $inline$[[:space:]]src[[:space:]]*=[[:space:]]*["'](data:image/webp;base64,[A-Za-z0-9+/]+={0,2})["']$inline$,'gi') x(ref)
  WHERE q.item->>'kind'='summary'
 LOOP
  IF octet_length(media.encoded)>256*1024 OR length(substr(media.encoded,24)) % 4 <> 0
  THEN RAISE EXCEPTION 'A edição contém uma imagem incorporada inválida ou grande demais.'; END IF;
  image_bytes := decode(substr(media.encoded,24),'base64');
  IF octet_length(image_bytes)<20 OR substring(image_bytes FROM 1 FOR 4) <> convert_to('RIFF','UTF8')
    OR substring(image_bytes FROM 9 FOR 4) <> convert_to('WEBP','UTF8')
  THEN RAISE EXCEPTION 'A edição contém uma imagem incorporada que não é WebP.'; END IF;
 END LOOP;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(v_snapshot) q
  WHERE (q->>'kind'='summary' AND (
   q->>'content' IS NULL OR q->>'content' ~* '<(iframe|object|embed|video|audio|svg|math|source)[[:space:]>]'
   OR q->>'content' ~* '[?&#](access_token|token|signature|sig|api[_-]?key|x-amz-[^=]+|x-goog-[^=]+)='
   OR q->>'content' ~* 'srcset[[:space:]]*=|url[[:space:]]*\(|on[a-z]+[[:space:]]*='
   OR q->>'content' ~* '/storage/v1/object/(sign|authenticated)/|https://([a-z0-9-]+\.)*(localhost|local|internal)(/|["''])'
   OR regexp_replace(q->>'content','[[:space:]]src[[:space:]]*=[[:space:]]*["''](https://([a-z0-9-]+\.)+[a-z]{2,}(/[a-z0-9/%._~+@=-]*)?|data:image/webp;base64,[A-Za-z0-9+/]+={0,2})["'']','','gi')
      ~* '[[:space:]]src[[:space:]]*=|!\[[^]]*\][[:space:]]*\('
  )) OR (q->>'kind'='deck' AND EXISTS(SELECT FROM jsonb_array_elements(q->'cards') c
   WHERE c->>'image' IS NOT NULL AND c->>'image' !~* '^data:image/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$' AND NOT caderno_media_internal.is_managed_url(c->>'image',v_owner))))
 THEN RAISE EXCEPTION 'O kit tem mídia protegida ou incompatível. Use uma imagem pública estável no resumo ou retire o material antes de compartilhar.'; END IF;
 IF octet_length(v_snapshot::text)>35*1024*1024 THEN RAISE EXCEPTION 'O kit compartilhável excede 35 MiB.'; END IF;

 IF EXISTS(SELECT 1 FROM jsonb_array_elements(v_snapshot) q
  CROSS JOIN LATERAL (SELECT q->>'image_source' AS url UNION ALL SELECT i->>'source' FROM jsonb_array_elements(coalesce(q->'images','[]')) i) m
  WHERE q->>'kind'='deck' AND m.url IS NOT NULL AND m.url<>'' AND
   (m.url !~* '^(https://([a-z0-9-]+\.)+[a-z]{2,}(/[a-z0-9/%._~+@=-]*)?|data:image/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+)$'
    OR m.url ~* '/storage/v1/object/(sign|authenticated)/|https://([a-z0-9-]+\.)*(localhost|local|internal)/'))
 THEN RAISE EXCEPTION 'Um baralho contém mídia protegida ou incompatível.'; END IF;
 PERFORM caderno_media_internal.assert_snapshot(v_owner,v_snapshot::text);
 RETURN v_snapshot;
END $function$;
COMMIT;
