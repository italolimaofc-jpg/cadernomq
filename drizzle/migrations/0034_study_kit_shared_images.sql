-- Partilha imagens privadas como cópias raster da edição. Sem buckets ou políticas novas.
BEGIN;

CREATE OR REPLACE FUNCTION public.study_kit_share_with_images(p_id uuid,p_visibility text,p_images jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $kit_share_images$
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
     'front',c.front,'back',c.back,'tags',c.tags,'difficulty',c.difficulty,'image',c.image,'image_side',c.image_side,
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
   WHERE c->>'image' IS NOT NULL AND c->>'image' !~* '^data:image/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$')))
 THEN RAISE EXCEPTION 'O kit tem mídia protegida ou incompatível. Use uma imagem pública estável no resumo ou retire o material antes de compartilhar.'; END IF;
 IF octet_length(v_snapshot::text)>35*1024*1024 THEN RAISE EXCEPTION 'O kit compartilhável excede 35 MiB.'; END IF;
 SELECT nullif(btrim(display_name),'') INTO v_author FROM public.profiles WHERE id=v_owner;
 UPDATE public.study_kit_editions SET revoked_at=now() WHERE kit_id=k.id AND revoked_at IS NULL;
 INSERT INTO public.study_kit_editions(kit_id,owner_id,title,description,author,visibility,manifest,snapshot)
 VALUES(k.id,v_owner,k.title,k.description,coalesce(v_author,'Estudante do Caderno'),p_visibility,v_manifest,v_snapshot)
 RETURNING id INTO v_id;
 RETURN v_id;
END $kit_share_images$;

REVOKE ALL ON FUNCTION public.study_kit_share_with_images(uuid,text,jsonb) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.study_kit_share_with_images(uuid,text,jsonb) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
