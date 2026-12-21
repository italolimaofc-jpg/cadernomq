-- Edições de kits podem compartilhar somente snapshots explicitamente preparados.
-- Depende de 0029, 0031, 0032 e da identificação de operações do Supabase Storage.
BEGIN;

DO $$
BEGIN
  IF to_regprocedure('storage.allow_only_operation(text)') IS NULL THEN
    RAISE EXCEPTION 'O Storage deste projeto precisa oferecer políticas por operação antes de compartilhar PDFs.';
  END IF;
END;
$$;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('caderno-shared-kit-pdfs','caderno-shared-kit-pdfs',false,20971520,ARRAY['application/pdf']);

CREATE TABLE public.study_kit_pdf_bundles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kit_id uuid REFERENCES public.study_kits(id) ON DELETE SET NULL,
  edition_id uuid UNIQUE REFERENCES public.study_kit_editions(id) ON DELETE CASCADE,
  request_id uuid NOT NULL,
  expires_at timestamptz NOT NULL DEFAULT now() + interval '24 hours',
  UNIQUE (owner_id, request_id)
);
CREATE INDEX study_kit_pdf_bundles_staged_idx
ON public.study_kit_pdf_bundles(owner_id,expires_at) WHERE edition_id IS NULL;

CREATE TABLE public.study_kit_pdf_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bundle_id uuid NOT NULL REFERENCES public.study_kit_pdf_bundles(id) ON DELETE CASCADE,
  source_id uuid NOT NULL,
  ordinal integer NOT NULL CHECK (ordinal BETWEEN 1 AND 5),
  title text NOT NULL,
  area text,
  subject text,
  size_bytes integer NOT NULL CHECK (size_bytes BETWEEN 1 AND 20971520),
  -- Chave opaca. O ID do arquivo original nunca compõe o caminho de leitura.
  path text GENERATED ALWAYS AS (bundle_id::text || '/' || id::text || '.pdf') STORED UNIQUE,
  UNIQUE (bundle_id, source_id),
  UNIQUE (bundle_id, ordinal)
);

ALTER TABLE public.study_kit_pdf_bundles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.study_kit_pdf_snapshots ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.study_kit_pdf_bundles, public.study_kit_pdf_snapshots FROM public, anon, authenticated;

CREATE SCHEMA caderno_kit_pdf_internal;
REVOKE ALL ON SCHEMA caderno_kit_pdf_internal FROM public, anon, authenticated;

-- Estes auxiliares são chamados por OID nas políticas. Não são RPCs do esquema público.
CREATE FUNCTION caderno_kit_pdf_internal.can_upload(p_path text,p_owner_id text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT auth.uid() IS NOT NULL AND p_owner_id = auth.uid()::text AND EXISTS (
    SELECT FROM public.study_kit_pdf_snapshots f
    JOIN public.study_kit_pdf_bundles b ON b.id=f.bundle_id
    JOIN public.study_kits k ON k.id=b.kit_id AND k.owner_id=b.owner_id
    JOIN public.study_kit_pdfs l ON l.kit_id=k.id AND l.pdf_id=f.source_id AND l.owner_id=b.owner_id
    JOIN public.study_pdfs d ON d.id=f.source_id AND d.user_id=b.owner_id AND d.ready
    WHERE f.path=p_path AND b.owner_id=auth.uid() AND b.edition_id IS NULL AND b.expires_at>now()
  )
$$;

CREATE FUNCTION caderno_kit_pdf_internal.can_download(p_path text,p_owner_id text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT FROM public.study_kit_pdf_snapshots f
    JOIN public.study_kit_pdf_bundles b ON b.id=f.bundle_id
    JOIN public.study_kit_editions e ON e.id=b.edition_id
      AND e.owner_id=b.owner_id AND e.kit_id=b.kit_id AND e.revoked_at IS NULL
    WHERE f.path=p_path AND b.owner_id::text=p_owner_id
  )
$$;

REVOKE ALL ON FUNCTION caderno_kit_pdf_internal.can_upload(text,text),
  caderno_kit_pdf_internal.can_download(text,text) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION caderno_kit_pdf_internal.can_upload(text,text),
  caderno_kit_pdf_internal.can_download(text,text) TO authenticated, anon;

-- As restrições prevalecem sobre eventuais políticas permissivas de outros buckets.
CREATE POLICY study_kit_shared_pdf_download_boundary ON storage.objects AS RESTRICTIVE FOR SELECT TO public
USING (
  CASE WHEN bucket_id <> 'caderno-shared-kit-pdfs' THEN true
       WHEN auth.uid() IS NULL THEN false
       ELSE storage.allow_only_operation('storage.object.get_authenticated')
            AND caderno_kit_pdf_internal.can_download(name,owner_id)
  END
);
CREATE POLICY study_kit_shared_pdf_download ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'caderno-shared-kit-pdfs');

CREATE POLICY study_kit_shared_pdf_upload_boundary ON storage.objects AS RESTRICTIVE FOR INSERT TO public
WITH CHECK (
  CASE WHEN bucket_id <> 'caderno-shared-kit-pdfs' THEN true
       WHEN auth.uid() IS NULL THEN false
       ELSE storage.allow_only_operation('storage.object.upload')
            AND caderno_kit_pdf_internal.can_upload(name,owner_id)
  END
);
CREATE POLICY study_kit_shared_pdf_upload ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'caderno-shared-kit-pdfs');

CREATE POLICY study_kit_shared_pdf_no_update ON storage.objects AS RESTRICTIVE FOR UPDATE TO public
USING (bucket_id <> 'caderno-shared-kit-pdfs') WITH CHECK (bucket_id <> 'caderno-shared-kit-pdfs');
CREATE POLICY study_kit_shared_pdf_no_delete ON storage.objects AS RESTRICTIVE FOR DELETE TO public
USING (bucket_id <> 'caderno-shared-kit-pdfs');
CREATE POLICY study_kit_shared_pdf_bucket_no_update ON storage.buckets AS RESTRICTIVE FOR UPDATE TO public
USING (id <> 'caderno-shared-kit-pdfs') WITH CHECK (id <> 'caderno-shared-kit-pdfs');
CREATE POLICY study_kit_shared_pdf_bucket_no_delete ON storage.buckets AS RESTRICTIVE FOR DELETE TO public
USING (id <> 'caderno-shared-kit-pdfs');

CREATE FUNCTION public.prepare_study_kit_pdfs(p_kit_id uuid,p_pdf_ids uuid[],p_request_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_owner uuid := auth.uid();
  v_req uuid := coalesce(p_request_id,gen_random_uuid());
  v_bundle public.study_kit_pdf_bundles%ROWTYPE;
  v_ids uuid[];
BEGIN
  IF v_owner IS NULL THEN RAISE EXCEPTION 'Conta necessária.' USING ERRCODE='42501'; END IF;
  IF array_ndims(p_pdf_ids) IS DISTINCT FROM 1 OR cardinality(p_pdf_ids) NOT BETWEEN 1 AND 5
    OR array_position(p_pdf_ids,NULL) IS NOT NULL
    OR (SELECT count(DISTINCT x) FROM unnest(p_pdf_ids) AS x) <> cardinality(p_pdf_ids)
  THEN RAISE EXCEPTION 'Escolha de 1 a 5 PDFs distintos.' USING ERRCODE='22023'; END IF;

  -- Serializa pedidos do mesmo dono, inclusive quando o identificador é reutilizado em outro kit.
  PERFORM pg_advisory_xact_lock(hashtextextended(v_owner::text,739103));
  PERFORM 1 FROM public.study_kits WHERE id=p_kit_id AND owner_id=v_owner FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Kit indisponível.' USING ERRCODE='42501'; END IF;

  SELECT * INTO v_bundle FROM public.study_kit_pdf_bundles WHERE owner_id=v_owner AND request_id=v_req;
  IF FOUND THEN
    SELECT array_agg(source_id ORDER BY source_id) INTO v_ids
    FROM public.study_kit_pdf_snapshots WHERE bundle_id=v_bundle.id;
    IF v_bundle.kit_id IS DISTINCT FROM p_kit_id
      OR v_ids IS DISTINCT FROM (SELECT array_agg(x ORDER BY x) FROM unnest(p_pdf_ids) AS x)
    THEN RAISE EXCEPTION 'Esta solicitação pertence a outra seleção.' USING ERRCODE='22023'; END IF;
    IF (v_bundle.edition_id IS NULL AND v_bundle.expires_at<=now()) OR
       (v_bundle.edition_id IS NOT NULL AND NOT EXISTS (
          SELECT FROM public.study_kit_editions e
          WHERE e.id=v_bundle.edition_id AND e.kit_id=p_kit_id AND e.owner_id=v_owner AND e.revoked_at IS NULL
       ))
    THEN RAISE EXCEPTION 'Esta solicitação expirou. Prepare os PDFs novamente.' USING ERRCODE='22023'; END IF;
  ELSE
    IF (SELECT count(*) FROM public.study_kit_pdf_bundles
        WHERE owner_id=v_owner AND edition_id IS NULL AND expires_at>now()) >= 10
    THEN RAISE EXCEPTION 'Limite de compartilhamentos em preparação. Retome uma solicitação anterior.' USING ERRCODE='22023'; END IF;

    INSERT INTO public.study_kit_pdf_bundles(owner_id,kit_id,request_id) VALUES(v_owner,p_kit_id,v_req)
    RETURNING * INTO v_bundle;
    INSERT INTO public.study_kit_pdf_snapshots(bundle_id,source_id,ordinal,title,area,subject,size_bytes)
    SELECT v_bundle.id,d.id,x.pos::integer,d.title,d.area,d.subject,d.size_bytes
    FROM unnest(p_pdf_ids) WITH ORDINALITY AS x(id,pos)
    JOIN public.study_kit_pdfs l ON l.kit_id=p_kit_id AND l.pdf_id=x.id AND l.owner_id=v_owner
    JOIN public.study_pdfs d ON d.id=x.id AND d.user_id=v_owner AND d.ready
    JOIN storage.objects src ON src.bucket_id='caderno-study-pdfs'
      AND src.name=v_owner::text || '/' || d.id::text || '.pdf'
      AND src.owner_id=v_owner::text AND src.metadata->>'size'=d.size_bytes::text;
    IF (SELECT count(*) FROM public.study_kit_pdf_snapshots WHERE bundle_id=v_bundle.id) <> cardinality(p_pdf_ids)
    THEN RAISE EXCEPTION 'Um dos PDFs não está disponível neste kit.' USING ERRCODE='42501'; END IF;
  END IF;

  RETURN jsonb_build_object('bundle_id',v_bundle.id,'files',(
    SELECT jsonb_agg(jsonb_build_object('id',f.id,'source_id',f.source_id,'title',f.title,'path',f.path,
      'size_bytes',f.size_bytes,'uploaded',EXISTS (
        SELECT FROM storage.objects o WHERE o.bucket_id='caderno-shared-kit-pdfs' AND o.name=f.path
          AND o.owner_id=v_owner::text AND o.metadata->>'size'=f.size_bytes::text
          AND lower(o.metadata->>'mimetype')='application/pdf'
      )) ORDER BY f.ordinal)
    FROM public.study_kit_pdf_snapshots f WHERE f.bundle_id=v_bundle.id
  ));
END
$$;

CREATE FUNCTION public.share_study_kit_with_pdfs(p_kit_id uuid,p_visibility text,p_bundle_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_owner uuid := auth.uid();
  v_kit public.study_kits%ROWTYPE;
  v_bundle public.study_kit_pdf_bundles%ROWTYPE;
  v_edition uuid;
  v_author text;
BEGIN
  IF v_owner IS NULL THEN RAISE EXCEPTION 'Conta necessária.' USING ERRCODE='42501'; END IF;
  IF p_visibility IS NULL OR p_visibility NOT IN ('link','community')
  THEN RAISE EXCEPTION 'Escolha como compartilhar.' USING ERRCODE='22023'; END IF;
  SELECT * INTO v_kit FROM public.study_kits WHERE id=p_kit_id AND owner_id=v_owner FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Kit indisponível.' USING ERRCODE='42501'; END IF;
  SELECT * INTO v_bundle FROM public.study_kit_pdf_bundles
    WHERE id=p_bundle_id AND kit_id=p_kit_id AND owner_id=v_owner FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Preparação indisponível.' USING ERRCODE='42501'; END IF;

  IF v_bundle.edition_id IS NOT NULL THEN
    IF EXISTS (SELECT FROM public.study_kit_editions e WHERE e.id=v_bundle.edition_id AND e.kit_id=p_kit_id
        AND e.owner_id=v_owner AND e.revoked_at IS NULL AND e.visibility=p_visibility)
    THEN RETURN v_bundle.edition_id; END IF;
    RAISE EXCEPTION 'Esta preparação já foi publicada. Prepare uma nova edição.' USING ERRCODE='22023';
  END IF;
  IF v_bundle.expires_at<=now()
  THEN RAISE EXCEPTION 'A preparação dos PDFs expirou.' USING ERRCODE='22023'; END IF;

  -- O autor precisa continuar dono dos PDFs e mantê-los no kit até a publicação.
  PERFORM 1 FROM public.study_kit_pdf_snapshots f
    JOIN public.study_kit_pdfs l ON l.kit_id=p_kit_id AND l.pdf_id=f.source_id AND l.owner_id=v_owner
    JOIN public.study_pdfs d ON d.id=f.source_id AND d.user_id=v_owner AND d.ready
    WHERE f.bundle_id=v_bundle.id ORDER BY d.id FOR SHARE OF l,d;
  IF NOT EXISTS (SELECT FROM public.study_kit_pdf_snapshots WHERE bundle_id=v_bundle.id) OR EXISTS (
    SELECT FROM public.study_kit_pdf_snapshots f WHERE f.bundle_id=v_bundle.id AND
      (NOT EXISTS (
        SELECT FROM public.study_kit_pdfs l JOIN public.study_pdfs d ON d.id=l.pdf_id
        WHERE l.kit_id=p_kit_id AND l.pdf_id=f.source_id AND l.owner_id=v_owner AND d.user_id=v_owner AND d.ready
      ) OR NOT EXISTS (
        SELECT FROM storage.objects o WHERE o.bucket_id='caderno-shared-kit-pdfs' AND o.name=f.path
          AND o.owner_id=v_owner::text AND o.metadata->>'size'=f.size_bytes::text
          AND lower(o.metadata->>'mimetype')='application/pdf'
      ))
  ) THEN RAISE EXCEPTION 'Confira os vínculos e aguarde todos os PDFs terminarem de enviar.' USING ERRCODE='22023'; END IF;

  IF jsonb_array_length(v_kit.items)>0 THEN
    -- Mantém todas as validações, cuidados e formatos da edição normal.
    v_edition := public.study_kit_share(p_kit_id,p_visibility);
  ELSE
    -- O bundle já foi validado: um kit apenas de PDFs também é não vazio.
    SELECT nullif(btrim(display_name),'') INTO v_author FROM public.profiles WHERE id=v_owner;
    UPDATE public.study_kit_editions SET revoked_at=now() WHERE kit_id=p_kit_id AND revoked_at IS NULL;
    INSERT INTO public.study_kit_editions(kit_id,owner_id,title,description,author,visibility,manifest,snapshot)
      VALUES(p_kit_id,v_owner,v_kit.title,v_kit.description,coalesce(v_author,'Estudante do Caderno'),p_visibility,'[]','[]')
    RETURNING id INTO v_edition;
  END IF;
  UPDATE public.study_kit_pdf_bundles SET edition_id=v_edition WHERE id=v_bundle.id;
  RETURN v_edition;
END
$$;

CREATE FUNCTION public.list_shared_kit_pdfs(p_edition uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',f.id,'title',f.title,'area',f.area,'subject',f.subject,
    'size_bytes',f.size_bytes,'path',f.path) ORDER BY f.ordinal),'[]'::jsonb)
  FROM public.study_kit_editions e
  JOIN public.study_kit_pdf_bundles b ON b.edition_id=e.id AND b.owner_id=e.owner_id AND b.kit_id=e.kit_id
  JOIN public.study_kit_pdf_snapshots f ON f.bundle_id=b.id
  WHERE e.id=p_edition AND e.revoked_at IS NULL AND auth.uid() IS NOT NULL
$$;

CREATE FUNCTION public.list_imported_kit_pdfs(p_kit_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce((
    SELECT public.list_shared_kit_pdfs(i.edition_id)
    FROM public.study_kit_imports i
    JOIN public.study_kits k ON k.id=i.kit_id AND k.owner_id=i.owner_id AND k.imported
    WHERE i.kit_id=p_kit_id AND i.owner_id=auth.uid()
    ORDER BY i.edition_id LIMIT 1
  ), '[]'::jsonb)
$$;

REVOKE ALL ON FUNCTION public.prepare_study_kit_pdfs(uuid,uuid[],uuid),
  public.share_study_kit_with_pdfs(uuid,text,uuid), public.list_shared_kit_pdfs(uuid),
  public.list_imported_kit_pdfs(uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.prepare_study_kit_pdfs(uuid,uuid[],uuid),
  public.share_study_kit_with_pdfs(uuid,text,uuid), public.list_shared_kit_pdfs(uuid),
  public.list_imported_kit_pdfs(uuid) TO authenticated;

-- Mantém o importador legado; a única expansão é aceitar material vindo da edição PDF.
CREATE OR REPLACE FUNCTION public.study_kit_import(p_edition uuid,p_request uuid,p_links jsonb,p_copy_kit boolean DEFAULT false,p_copy_items boolean DEFAULT false)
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
 IF jsonb_array_length(refs)=0 AND NOT EXISTS (
  SELECT FROM public.study_kit_pdf_bundles b JOIN public.study_kit_pdf_snapshots f ON f.bundle_id=b.id
  WHERE b.edition_id=p_edition AND b.owner_id=pub.owner_id AND b.kit_id=pub.kit_id
 ) THEN RAISE EXCEPTION 'Nenhum material deste kit está disponível.'; END IF;
 INSERT INTO public.study_kits(owner_id,title,description,items,imported)
 VALUES(v_owner,pub.title,pub.description,refs,true) RETURNING id INTO v_kit;
 INSERT INTO public.study_kit_imports VALUES(v_owner,p_request,p_edition,v_kit,v_skipped);
 RETURN jsonb_build_object('id',v_kit,'skipped',v_skipped);
END $$;

COMMIT;
