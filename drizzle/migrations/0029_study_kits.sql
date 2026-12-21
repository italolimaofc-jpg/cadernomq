CREATE TABLE public.study_kits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL,
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 100),
  description text NOT NULL DEFAULT '' CHECK (length(description) <= 600),
  items jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(items) = 'array' AND jsonb_array_length(items) <= 200),
  imported boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX study_kits_owner_idx ON public.study_kits(owner_id, updated_at DESC);

CREATE TABLE public.study_kit_editions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kit_id uuid REFERENCES public.study_kits(id) ON DELETE SET NULL,
  owner_id uuid NOT NULL,
  title text NOT NULL,
  description text NOT NULL,
  author text NOT NULL,
  visibility text NOT NULL CHECK (visibility IN ('link','community')),
  manifest jsonb NOT NULL,
  snapshot jsonb NOT NULL,
  published_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz
);
CREATE UNIQUE INDEX study_kit_active_edition_idx ON public.study_kit_editions(kit_id) WHERE revoked_at IS NULL;
CREATE INDEX study_kit_public_index ON public.study_kit_editions(published_at DESC,id) WHERE visibility='community' AND revoked_at IS NULL;

CREATE TABLE public.study_kit_imports (
  owner_id uuid NOT NULL,
  request_id uuid NOT NULL,
  edition_id uuid NOT NULL REFERENCES public.study_kit_editions(id),
  kit_id uuid REFERENCES public.study_kits(id) ON DELETE SET NULL,
  skipped integer NOT NULL DEFAULT 0,
  PRIMARY KEY (owner_id,request_id)
);
CREATE INDEX study_kit_import_lookup_idx ON public.study_kit_imports(owner_id,edition_id);

CREATE TABLE public.study_kit_material_copies (
  owner_id uuid NOT NULL,
  edition_id uuid NOT NULL REFERENCES public.study_kit_editions(id),
  kind text NOT NULL CHECK(kind IN ('summary','deck')),
  source_id uuid NOT NULL,
  target_id uuid NOT NULL,
  PRIMARY KEY(owner_id,edition_id,kind,source_id)
);

ALTER TABLE public.study_kits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.study_kit_editions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.study_kit_imports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.study_kit_material_copies ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.study_kits, public.study_kit_editions, public.study_kit_imports, public.study_kit_material_copies FROM public, anon, authenticated;

CREATE FUNCTION public.study_kit_items(p_items jsonb, p_owner uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', x.ref->>'id', 'kind', x.ref->>'kind',
    'title', coalesce(s.title, d.name, CASE WHEN q.id IS NOT NULL THEN left(regexp_replace(q.statement,'<[^>]*>','','g'),120) END, 'Material indisponível'),
    'area', coalesce(s.area,d.area,q.area,''), 'subject', coalesce(s.subject,d.subject,q.subject,''),
    'available', coalesce(s.id,d.id,q.id) IS NOT NULL
  ) ORDER BY x.pos), '[]'::jsonb)
  FROM jsonb_array_elements(p_items) WITH ORDINALITY AS x(ref,pos)
  LEFT JOIN public.summaries s ON x.ref->>'kind'='summary' AND s.id=(x.ref->>'id')::uuid AND s.user_id=p_owner
  LEFT JOIN public.flashcard_decks d ON x.ref->>'kind'='deck' AND d.id=(x.ref->>'id')::uuid AND d.user_id=p_owner
  LEFT JOIN public.public_questions q ON x.ref->>'kind'='question' AND q.id=(x.ref->>'id')::uuid
$$;

CREATE FUNCTION public.study_kits_list()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object(
  'id', k.id, 'title', k.title, 'description', k.description, 'imported', k.imported,
  'items', public.study_kit_items(k.items,k.owner_id), 'edition', e.id, 'visibility', e.visibility
 ) ORDER BY k.updated_at DESC,k.id), '[]'::jsonb)
 FROM public.study_kits k LEFT JOIN public.study_kit_editions e ON e.kit_id=k.id AND e.revoked_at IS NULL
 WHERE k.owner_id = auth.uid()
$$;

CREATE FUNCTION public.study_kit_find(p_kind text,p_search text DEFAULT '')
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_owner uuid:=auth.uid(); v_query text:=lower(left(btrim(coalesce(p_search,'')),100)); v_refs jsonb;
BEGIN
 IF v_owner IS NULL THEN RAISE EXCEPTION 'Entre na sua conta.'; END IF;
 IF p_kind='summary' THEN
  SELECT jsonb_agg(jsonb_build_object('kind',p_kind,'id',x.id) ORDER BY x.title,x.id) INTO v_refs FROM (
   SELECT s.id,s.title FROM public.summaries s WHERE s.user_id=v_owner AND (v_query='' OR strpos(lower(concat_ws(' ',s.title,s.area,s.subject)),v_query)>0)
   ORDER BY s.title,s.id LIMIT 60) x;
 ELSIF p_kind='deck' THEN
  SELECT jsonb_agg(jsonb_build_object('kind',p_kind,'id',x.id) ORDER BY x.name,x.id) INTO v_refs FROM (
   SELECT d.id,d.name FROM public.flashcard_decks d WHERE d.user_id=v_owner AND (v_query='' OR strpos(lower(concat_ws(' ',d.name,d.area,d.subject)),v_query)>0)
   ORDER BY d.name,d.id LIMIT 60) x;
 ELSIF p_kind='question' THEN
  IF length(v_query)<3 THEN RETURN '[]'::jsonb; END IF;
  SELECT jsonb_agg(jsonb_build_object('kind',p_kind,'id',x.id) ORDER BY x.id) INTO v_refs FROM (
   SELECT q.id FROM public.public_questions q WHERE strpos(lower(concat_ws(' ',q.statement,q.area,q.subject)),v_query)>0
   ORDER BY q.id LIMIT 40) x;
 ELSE RAISE EXCEPTION 'Tipo de material inválido.'; END IF;
 RETURN public.study_kit_items(coalesce(v_refs,'[]'::jsonb),v_owner);
END $$;

CREATE FUNCTION public.study_kit_save(p_id uuid,p_title text,p_description text,p_items jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_owner uuid:=auth.uid(); v_items jsonb;
BEGIN
 IF v_owner IS NULL THEN RAISE EXCEPTION 'Entre na sua conta.'; END IF;
 IF p_id IS NULL OR jsonb_typeof(p_items) IS DISTINCT FROM 'array' OR jsonb_array_length(p_items)>200 THEN RAISE EXCEPTION 'Kit inválido.'; END IF;
 IF EXISTS(SELECT FROM jsonb_array_elements(p_items) x WHERE coalesce(x->>'kind','') NOT IN ('summary','deck','question')
   OR coalesce(x->>'id','') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$') THEN RAISE EXCEPTION 'Material inválido.'; END IF;
 IF EXISTS(SELECT FROM jsonb_array_elements(p_items) x GROUP BY x->>'kind',lower(x->>'id') HAVING count(*)>1)
 THEN RAISE EXCEPTION 'O kit contém materiais repetidos.'; END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('kind',x->>'kind','id',lower(x->>'id')) ORDER BY pos),'[]'::jsonb)
  INTO v_items FROM jsonb_array_elements(p_items) WITH ORDINALITY r(x,pos);
 IF EXISTS(SELECT FROM jsonb_array_elements(public.study_kit_items(v_items,v_owner)) x
   WHERE NOT (x->>'available')::boolean AND NOT EXISTS (
      SELECT 1 FROM public.study_kits k,jsonb_array_elements(k.items) old
      WHERE k.id=p_id AND k.owner_id=v_owner AND old->>'kind'=x->>'kind' AND old->>'id'=x->>'id'))
 THEN RAISE EXCEPTION 'Um material não pertence ao seu acervo ou está indisponível.'; END IF;
 INSERT INTO public.study_kits(id,owner_id,title,description,items)
 VALUES(p_id,v_owner,btrim(p_title),btrim(coalesce(p_description,'')),v_items)
 ON CONFLICT(id) DO UPDATE SET title=excluded.title,description=excluded.description,items=excluded.items,updated_at=now()
 WHERE study_kits.owner_id=v_owner;
 IF NOT FOUND THEN RAISE EXCEPTION 'Kit indisponível.'; END IF;
 RETURN p_id;
END $$;

CREATE FUNCTION public.study_kit_withdraw(p_id uuid,p_remove boolean DEFAULT false)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
 PERFORM 1 FROM public.study_kits WHERE id=p_id AND owner_id=auth.uid() FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Kit indisponível.'; END IF;
 UPDATE public.study_kit_editions SET revoked_at=now() WHERE kit_id=p_id AND revoked_at IS NULL;
 IF p_remove THEN DELETE FROM public.study_kits WHERE id=p_id AND owner_id=auth.uid(); END IF;
END $$;

-- Snapshot only expressly published content; never serialize entire answer/SRS rows.
-- Raster deck images travel inline. Summaries retain only noncredentialed public HTTPS image sources.
CREATE FUNCTION public.study_kit_share(p_id uuid,p_visibility text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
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
     'front',c.front,'back',c.back,'tags',c.tags,'difficulty',c.difficulty,'image',c.image,'image_side',c.image_side,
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
   WHERE c->>'image' IS NOT NULL AND c->>'image' !~* '^data:image/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$')))
 THEN RAISE EXCEPTION 'O kit tem mídia protegida ou incompatível. Use uma imagem pública estável no resumo ou retire o material antes de compartilhar.'; END IF;
 IF octet_length(v_snapshot::text)>35*1024*1024 THEN RAISE EXCEPTION 'O kit compartilhável excede 35 MiB.'; END IF;
 SELECT nullif(btrim(display_name),'') INTO v_author FROM public.profiles WHERE id=v_owner;
 UPDATE public.study_kit_editions SET revoked_at=now() WHERE kit_id=k.id AND revoked_at IS NULL;
 INSERT INTO public.study_kit_editions(kit_id,owner_id,title,description,author,visibility,manifest,snapshot)
 VALUES(k.id,v_owner,k.title,k.description,coalesce(v_author,'Estudante do Caderno'),p_visibility,v_manifest,v_snapshot)
 RETURNING id INTO v_id;
 RETURN v_id;
END $$;

CREATE FUNCTION public.study_kit_discover(p_query text DEFAULT '',p_area text DEFAULT '',p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',e.id,'title',e.title,'description',e.description,'author',e.author,'items',e.manifest)
  ORDER BY e.published_at DESC,e.id), '[]'::jsonb)
 FROM (SELECT x.id,x.title,x.description,x.author,x.manifest,x.published_at
  FROM public.study_kit_editions x WHERE auth.uid() IS NOT NULL AND x.revoked_at IS NULL AND x.visibility='community'
  AND (coalesce(p_area,'')='' OR EXISTS(SELECT FROM jsonb_array_elements(x.manifest) i WHERE i->>'area'=p_area))
  AND (coalesce(p_query,'')='' OR strpos(lower(concat_ws(' ',x.title,x.description,x.author)),lower(left(p_query,100)))>0
   OR EXISTS(SELECT FROM jsonb_array_elements(x.manifest) i WHERE strpos(lower(concat_ws(' ',i->>'area',i->>'subject')),lower(left(p_query,100)))>0))
  ORDER BY x.published_at DESC,x.id LIMIT 24 OFFSET greatest(0,least(coalesce(p_offset,0),5000))) e
$$;

CREATE FUNCTION public.study_kit_preview(p_edition uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT jsonb_build_object('id',e.id,'title',e.title,'description',e.description,'author',e.author,
   'items',(SELECT coalesce(jsonb_agg(i.value || jsonb_build_object('available',i.value->>'kind'<>'question' OR q.id IS NOT NULL) ORDER BY i.pos),'[]'::jsonb)
    FROM jsonb_array_elements(e.manifest) WITH ORDINALITY i(value,pos)
    LEFT JOIN public.public_questions q ON i.value->>'kind'='question' AND q.id=(i.value->>'id')::uuid),
   'existing_kit',(SELECT s.kit_id FROM public.study_kit_imports s WHERE s.owner_id=auth.uid() AND s.edition_id=e.id AND s.kit_id IS NOT NULL ORDER BY s.kit_id LIMIT 1))
 FROM public.study_kit_editions e WHERE e.id=p_edition AND e.revoked_at IS NULL AND auth.uid() IS NOT NULL
$$;

CREATE FUNCTION public.study_kit_import(p_edition uuid,p_request uuid,p_links jsonb,p_copy_kit boolean DEFAULT false,p_copy_items boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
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
END $$;

REVOKE EXECUTE ON FUNCTION public.study_kit_items(jsonb,uuid) FROM public, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.study_kits_list(),public.study_kit_find(text,text),
 public.study_kit_save(uuid,text,text,jsonb),public.study_kit_withdraw(uuid,boolean),
 public.study_kit_share(uuid,text),public.study_kit_discover(text,text,integer),
 public.study_kit_preview(uuid),public.study_kit_import(uuid,uuid,jsonb,boolean,boolean) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.study_kits_list(),public.study_kit_find(text,text),
 public.study_kit_save(uuid,text,text,jsonb),public.study_kit_withdraw(uuid,boolean),
 public.study_kit_share(uuid,text),public.study_kit_discover(text,text,integer),
 public.study_kit_preview(uuid),public.study_kit_import(uuid,uuid,jsonb,boolean,boolean) TO authenticated;
