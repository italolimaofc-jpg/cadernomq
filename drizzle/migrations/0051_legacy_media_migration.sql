-- Lote 3B: operator-only, non-destructive migration support. This DDL
-- does not copy, delete, or rewrite existing media. Run the dry-run first.
BEGIN;
CREATE TABLE caderno_media_internal.legacy_migrations(
 old_path text PRIMARY KEY,
 new_path text NOT NULL UNIQUE,
 asset_id uuid NOT NULL UNIQUE REFERENCES caderno_media_internal.assets(id),
 sha256 text NOT NULL CHECK(sha256 ~ '^[a-f0-9]{64}$'),
 migrated_at timestamptz NOT NULL DEFAULT now(),
 row_count integer NOT NULL CHECK(row_count>0)
);
ALTER TABLE caderno_media_internal.legacy_migrations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON caderno_media_internal.legacy_migrations FROM PUBLIC,anon,authenticated;
-- Reserve the future private path before it exists in Storage, so that
-- neither an old client nor an owner can mint a long-lived URL for the copy.
CREATE TABLE caderno_media_internal.legacy_reservations(
 old_path text PRIMARY KEY,new_path text NOT NULL UNIQUE,
 sha256 text NOT NULL CHECK(sha256 ~ '^[a-f0-9]{64}$'),
 created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE caderno_media_internal.legacy_reservations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON caderno_media_internal.legacy_reservations FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION public.caderno_media_legacy_read(p_path text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT auth.uid() IS NOT NULL AND split_part(p_path,'/',1)=auth.uid()::text
  AND NOT EXISTS(SELECT 1 FROM caderno_media_internal.assets a WHERE a.object_path=p_path)
  AND NOT EXISTS(SELECT 1 FROM caderno_media_internal.legacy_reservations r WHERE r.new_path=p_path)
$$;
CREATE OR REPLACE FUNCTION public.caderno_media_can_delete(p_path text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT auth.uid() IS NOT NULL AND split_part(p_path,'/',1)=auth.uid()::text
  AND NOT EXISTS(SELECT 1 FROM caderno_media_internal.assets a JOIN caderno_media_internal.refs r ON r.asset_id=a.id WHERE a.object_path=p_path)
  AND NOT EXISTS(SELECT 1 FROM caderno_media_internal.legacy_reservations r WHERE r.new_path=p_path)
$$;
DROP POLICY IF EXISTS "qimg own insert" ON storage.objects;
CREATE POLICY "qimg own insert" ON storage.objects FOR INSERT TO authenticated
 WITH CHECK(bucket_id='question-images' AND (storage.foldername(name))[1]=(SELECT auth.uid()::text)
 AND public.caderno_media_legacy_read(name));
CREATE OR REPLACE FUNCTION public.caderno_media_register(p_path text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE u uuid:=auth.uid(); result text;
BEGIN
 IF u IS NULL OR p_path IS NULL OR split_part(p_path,'/',1)<>u::text
  OR p_path !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}[.](png|jpg|jpeg|webp|gif)$'
  OR EXISTS(SELECT 1 FROM caderno_media_internal.legacy_reservations r WHERE r.new_path=p_path OR r.old_path=p_path)
 THEN RAISE EXCEPTION 'Imagem indisponível.' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM storage.objects o WHERE o.bucket_id='question-images' AND o.name=p_path
  AND lower(coalesce(o.metadata->>'mimetype','')) IN ('image/png','image/jpeg','image/webp','image/gif')) THEN
  RAISE EXCEPTION 'Imagem indisponível.';
 END IF;
 INSERT INTO caderno_media_internal.assets(owner_id,object_path,origin) SELECT u,p_path,origin FROM caderno_media_internal.settings WHERE singleton
 ON CONFLICT(object_path) DO NOTHING;
 SELECT origin||'/api/media/'||id::text INTO result FROM caderno_media_internal.assets WHERE object_path=p_path AND owner_id=u;
 RETURN result;
END $$;
CREATE FUNCTION public.caderno_media_legacy_reserve(p_old text,p_new text,p_sha256 text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF p_old IS NULL OR p_new IS NULL OR p_old=p_new OR p_sha256 IS NULL OR p_sha256 !~ '^[a-f0-9]{64}$'
 OR p_old !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}[.](png|jpg|jpeg|webp|gif)$'
 OR p_new !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}[.](png|jpg|jpeg|webp|gif)$'
 OR split_part(p_old,'/',1)<>split_part(p_new,'/',1) OR split_part(p_old,'.',2)<>split_part(p_new,'.',2)
 THEN RAISE EXCEPTION 'Reserva inválida.'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_old,0));
 IF EXISTS(SELECT 1 FROM caderno_media_internal.legacy_reservations WHERE old_path=p_old AND new_path=p_new AND sha256=p_sha256) THEN RETURN true; END IF;
 IF EXISTS(SELECT 1 FROM caderno_media_internal.legacy_migrations WHERE old_path=p_old AND new_path=p_new AND sha256=p_sha256) THEN RETURN true; END IF;
 IF EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id='question-images' AND name=p_new)
 OR EXISTS(SELECT 1 FROM caderno_media_internal.assets WHERE object_path IN(p_old,p_new))
 OR NOT EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id='question-images' AND name=p_old)
 THEN RAISE EXCEPTION 'Caminho indisponível.'; END IF;
 INSERT INTO caderno_media_internal.legacy_reservations(old_path,new_path,sha256) VALUES(p_old,p_new,p_sha256);
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.caderno_media_legacy_reserve(text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.caderno_media_legacy_reserve(text,text,text) TO service_role;
-- Exact list of columns indexed by 0048. Everything else is a blocker,
-- not an invitation to change an unknown field.
CREATE FUNCTION caderno_media_internal.legacy_fields(t text) RETURNS text[]
LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT CASE t
 WHEN 'public_questions' THEN ARRAY['images','statement','options','explanation']
 WHEN 'questions' THEN ARRAY['images','statement','options','explanation']
 WHEN 'summaries' THEN ARRAY['content']
 WHEN 'flashcards' THEN ARRAY['image','front','back']
 WHEN 'flashcard_decks' THEN ARRAY['image_source']
 WHEN 'flashcard_deck_images' THEN ARRAY['image_source']
 WHEN 'study_group_materials' THEN ARRAY['payload']
 WHEN 'study_kit_editions' THEN ARRAY['snapshot']
 ELSE ARRAY[]::text[] END
$$;
CREATE FUNCTION caderno_media_internal.legacy_pattern(p_origin text,p_path text DEFAULT NULL) RETURNS text
LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
BEGIN
 IF p_origin IS NULL OR p_origin !~ '^https://[a-z0-9.-]+$' OR
    (p_path IS NOT NULL AND p_path !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}[.](png|jpg|jpeg|webp|gif)$') THEN
   RAISE EXCEPTION 'Origem ou caminho inválido.';
 END IF;
 RETURN replace(p_origin,'.','[.]')||'/storage/v1/object/sign/question-images/('||
    coalesce(replace(p_path,'.','[.]'),'[0-9a-f-]{36}/[0-9a-f-]{36}[.](?:png|jpg|jpeg|webp|gif)')||
    ')[?]token=[A-Za-z0-9_.-]+(?=$|[[:space:]<>"''()\\\]])';
END $$;
-- Use only table identifiers selected from the fixed allowlist and catalog.
CREATE VIEW caderno_media_internal.legacy_docs AS
 SELECT 'public_questions'::text t,id,created_by u,true active,jsonb_build_array(images,statement,options,explanation)::text doc FROM public.public_questions
 UNION ALL SELECT 'questions',id,user_id,true,jsonb_build_array(images,statement,options,explanation)::text FROM public.questions
 UNION ALL SELECT 'summaries',id,user_id,true,to_jsonb(content)::text FROM public.summaries
 UNION ALL SELECT 'flashcards',id,user_id,true,jsonb_build_array(image,front,back)::text FROM public.flashcards
 UNION ALL SELECT 'flashcard_decks',id,user_id,true,to_jsonb(image_source)::text FROM public.flashcard_decks
 UNION ALL SELECT 'flashcard_deck_images',i.id,d.user_id,d.id IS NOT NULL,to_jsonb(i.image_source)::text FROM public.flashcard_deck_images i LEFT JOIN public.flashcard_decks d ON d.id=i.deck_id
 UNION ALL SELECT 'study_group_materials',id,author_id,true,payload::text FROM public.study_group_materials
 UNION ALL SELECT 'study_kit_editions',id,owner_id,revoked_at IS NULL,snapshot::text FROM public.study_kit_editions;
REVOKE ALL ON caderno_media_internal.legacy_docs FROM PUBLIC,anon,authenticated;

-- Dry-run: scan recognized fields and other public table columns, once per
-- invocation. No image bytes or old signed tokens leave the database.
CREATE FUNCTION public.caderno_media_legacy_plan(p_origin text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $plan$
DECLARE pat text:=caderno_media_internal.legacy_pattern(p_origin); extras text; result jsonb;
BEGIN
 SELECT string_agg(format('SELECT (to_jsonb(t)-%L::text[])::text doc FROM public.%I t',
 caderno_media_internal.legacy_fields(table_name),table_name),' UNION ALL ')
 INTO extras FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE'
 AND EXISTS(SELECT 1 FROM information_schema.columns c WHERE c.table_schema='public' AND c.table_name=tables.table_name
   AND c.data_type IN ('text','character varying','jsonb','json','ARRAY'));
 IF extras IS NULL THEN RAISE EXCEPTION 'Catálogo indisponível.'; END IF;
 EXECUTE format($query$
 WITH docs AS MATERIALIZED(
  SELECT t,id,u,active,doc FROM caderno_media_internal.legacy_docs WHERE strpos(coalesce(doc,''),'/')>0
 ), raw AS (
  SELECT m[1] path,count(*) n FROM docs CROSS JOIN LATERAL regexp_matches(doc,'([0-9a-f-]{36}/[0-9a-f-]{36}[.](?:png|jpg|jpeg|webp|gif))','g') m GROUP BY 1
 ), extra AS (
  SELECT m[1] path,count(*) n FROM (%s) e CROSS JOIN LATERAL regexp_matches(e.doc,'([0-9a-f-]{36}/[0-9a-f-]{36}[.](?:png|jpg|jpeg|webp|gif))','g') m
  WHERE strpos(e.doc,'/')>0 GROUP BY 1
 ), hits AS (
  SELECT m[1] path,t,id,u,active,count(*) n FROM docs CROSS JOIN LATERAL regexp_matches(doc,$1,'g') m GROUP BY 1,2,3,4,5
 ), by_path AS (
  SELECT path,sum(n) n,bool_and(active AND coalesce(u::text=split_part(path,'/',1),false)) owned,
  jsonb_agg(jsonb_build_object('table',t,'id',id,'count',n) ORDER BY t,id) refs FROM hits GROUP BY path
 ), inventory AS (
  SELECT o.name path,o.metadata->>'mimetype' mime,coalesce(b.n,0) matches,b.refs,res.new_path destination,res.sha256,
   CASE WHEN a.id IS NOT NULL THEN 'managed'
    WHEN lm.old_path IS NOT NULL THEN 'migrated_retained'
    WHEN staged.new_path IS NOT NULL THEN 'staged_copy'
    WHEN b.n IS NULL AND coalesce(r.n,0)+coalesce(e.n,0)=0 THEN 'unreferenced_review'
    WHEN b.n IS NULL OR coalesce(r.n,0)<>b.n OR coalesce(e.n,0)>0 THEN 'unsupported_reference'
    WHEN NOT b.owned THEN 'foreign_or_inactive_reference'
    WHEN lower(coalesce(o.metadata->>'mimetype','')) NOT IN ('image/png','image/jpeg','image/webp','image/gif') THEN 'unsupported_type'
    WHEN o.name !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}[.](png|jpg|jpeg|webp|gif)$' THEN 'unsupported_path'
    ELSE 'eligible' END state
  FROM storage.objects o
  LEFT JOIN by_path b ON b.path=o.name LEFT JOIN raw r ON r.path=o.name LEFT JOIN extra e ON e.path=o.name
  LEFT JOIN caderno_media_internal.assets a ON a.object_path=o.name
  LEFT JOIN caderno_media_internal.legacy_migrations lm ON lm.old_path=o.name
  LEFT JOIN caderno_media_internal.legacy_reservations res ON res.old_path=o.name
  LEFT JOIN caderno_media_internal.legacy_reservations staged ON staged.new_path=o.name
  WHERE o.bucket_id='question-images'
 ), counts AS (SELECT state,count(*) n FROM inventory GROUP BY state)
 SELECT jsonb_build_object(
  'counts',coalesce((SELECT jsonb_object_agg(state,n) FROM counts),'{}'),
  'missing_objects',(SELECT count(*) FROM by_path b WHERE NOT EXISTS(SELECT 1 FROM inventory i WHERE i.path=b.path)),
  'retained_with_recognised_refs',(SELECT count(*) FROM inventory i LEFT JOIN raw r ON r.path=i.path LEFT JOIN extra e ON e.path=i.path WHERE i.state='migrated_retained' AND coalesce(r.n,0)+coalesce(e.n,0)>0),
  'retained_without_recognised_refs',(SELECT count(*) FROM inventory i LEFT JOIN raw r ON r.path=i.path LEFT JOIN extra e ON e.path=i.path WHERE i.state='migrated_retained' AND coalesce(r.n,0)+coalesce(e.n,0)=0),
  'eligible',coalesce((SELECT jsonb_agg(jsonb_build_object('path',path,'mime',mime,'refs',refs,'destination',destination,'sha256',sha256) ORDER BY path) FROM inventory WHERE state='eligible'),'[]')
 )
 $query$,extras) INTO result USING pat;
 RETURN result;
END $plan$;
REVOKE ALL ON FUNCTION public.caderno_media_legacy_plan(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.caderno_media_legacy_plan(text) TO service_role;

-- Commit one already verified copy. Each row is locked and rechecked against
-- the inventory; failures roll back the whole image's reference changes.
-- Old objects are never deleted. The operator must separately verify bytes
-- via Storage API and provide SHA-256; SQL checks matching Storage metadata.
CREATE FUNCTION public.caderno_media_legacy_commit(p_origin text,p_old text,p_new text,p_sha256 text,p_refs jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $commit$
<<migration>>
DECLARE pat text:=caderno_media_internal.legacy_pattern(p_origin,p_old); u uuid;
 aid uuid; url text; dest_type text; src_type text; src_size text; dst_size text;
 i jsonb; t text; rid uuid; expected integer; actual integer; owned uuid;
 alive boolean; sets text; f text; typ text; changed integer:=0; n integer;
 old_migration caderno_media_internal.legacy_migrations%ROWTYPE;
BEGIN
 IF p_old IS NULL OR p_new IS NULL OR p_new=p_old OR p_new !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}[.](png|jpg|jpeg|webp|gif)$'
 OR split_part(p_old,'/',1)<>split_part(p_new,'/',1) OR split_part(p_old,'.',2)<>split_part(p_new,'.',2)
 OR p_sha256 IS NULL OR p_sha256 !~ '^[a-f0-9]{64}$'
 OR jsonb_typeof(p_refs) IS DISTINCT FROM 'array' OR jsonb_array_length(p_refs) NOT BETWEEN 1 AND 500
 THEN RAISE EXCEPTION 'Manifesto inválido.'; END IF;
 u:=split_part(p_old,'/',1)::uuid;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_old,0));
 SELECT * INTO old_migration FROM caderno_media_internal.legacy_migrations WHERE old_path=p_old;
 IF FOUND THEN
  IF old_migration.new_path<>p_new OR old_migration.sha256<>p_sha256 THEN RAISE EXCEPTION 'Migração já registrada com outra cópia.'; END IF;
  RETURN jsonb_build_object('status','already_committed','rows',old_migration.row_count);
 END IF;
 IF NOT EXISTS(SELECT 1 FROM caderno_media_internal.legacy_reservations WHERE old_path=p_old AND new_path=p_new AND sha256=p_sha256) THEN RAISE EXCEPTION 'Reserva não confirmada.'; END IF;
 IF EXISTS(SELECT 1 FROM caderno_media_internal.assets WHERE object_path IN(p_old,p_new)) THEN RAISE EXCEPTION 'Arquivo já gerenciado.'; END IF;
 SELECT lower(metadata->>'mimetype'),metadata->>'size' INTO src_type,src_size FROM storage.objects WHERE bucket_id='question-images' AND name=p_old;
 SELECT lower(metadata->>'mimetype'),metadata->>'size' INTO dest_type,dst_size FROM storage.objects WHERE bucket_id='question-images' AND name=p_new;
 IF src_type IS NULL OR src_type NOT IN ('image/png','image/jpeg','image/webp','image/gif') OR src_type IS DISTINCT FROM dest_type
 OR src_size IS NULL OR src_size !~ '^[0-9]+$' OR src_size::bigint<=0 OR src_size IS DISTINCT FROM dst_size
 THEN RAISE EXCEPTION 'Cópia ausente ou metadados divergentes.'; END IF;
 INSERT INTO caderno_media_internal.assets(owner_id,object_path,origin,first_linked_at)
 SELECT u,p_new,origin,now() FROM caderno_media_internal.settings WHERE singleton RETURNING id,origin||'/api/media/'||id::text INTO aid,url;
 IF aid IS NULL THEN RAISE EXCEPTION 'Registro indisponível.'; END IF;
 FOR i IN SELECT value FROM jsonb_array_elements(p_refs) ORDER BY value->>'table',value->>'id' LOOP
  t:=i->>'table'; rid:=(i->>'id')::uuid; expected:=(i->>'count')::integer;
  IF cardinality(caderno_media_internal.legacy_fields(t))=0 OR rid IS NULL OR expected IS NULL OR expected<1 THEN RAISE EXCEPTION 'Referência inválida.'; END IF;
  EXECUTE format('SELECT count(*) FROM (SELECT id FROM public.%I WHERE id=$1 FOR UPDATE) x',t) INTO n USING rid;
  IF n<>1 THEN RAISE EXCEPTION 'Registro alterado; refaça o inventário.'; END IF;
  SELECT d.u,d.active,(SELECT count(*) FROM regexp_matches(d.doc,pat,'g')) INTO owned,alive,actual FROM caderno_media_internal.legacy_docs d WHERE d.t=migration.t AND d.id=rid;
  IF owned IS DISTINCT FROM u OR alive IS DISTINCT FROM true OR actual IS DISTINCT FROM expected THEN RAISE EXCEPTION 'Vínculo alterado; refaça o inventário.'; END IF;
  sets:='';
  FOREACH f IN ARRAY caderno_media_internal.legacy_fields(t) LOOP
   SELECT data_type INTO typ FROM information_schema.columns WHERE table_schema='public' AND table_name=t AND column_name=f;
   IF typ='text' THEN sets:=sets||format('%I=regexp_replace(%I,$1,$2,''g''),',f,f);
   ELSIF typ='jsonb' THEN sets:=sets||format('%I=regexp_replace(%I::text,$1,$2,''g'')::jsonb,',f,f);
   ELSIF typ='ARRAY' THEN sets:=sets||format('%I=CASE WHEN %I IS NULL THEN NULL ELSE ARRAY(SELECT regexp_replace(x,$1,$2,''g'') FROM unnest(%I) WITH ORDINALITY v(x,k) ORDER BY k) END,',f,f,f);
   ELSE RAISE EXCEPTION 'Tipo de coluna não previsto.'; END IF;
  END LOOP;
  EXECUTE format('UPDATE public.%I SET %s WHERE id=$3',t,left(sets,-1)) USING pat,url,rid;
  IF NOT EXISTS(SELECT 1 FROM caderno_media_internal.refs r WHERE r.asset_id=aid AND r.source_table=t AND r.source_id=rid AND r.owner_id=u) THEN RAISE EXCEPTION 'Novo vínculo não confirmado.'; END IF;
  IF EXISTS(SELECT 1 FROM caderno_media_internal.legacy_docs d WHERE d.t=migration.t AND d.id=rid AND d.doc~pat) THEN RAISE EXCEPTION 'Referência antiga não substituída.'; END IF;
  changed:=changed+1;
 END LOOP;
 INSERT INTO caderno_media_internal.legacy_migrations VALUES(p_old,p_new,aid,p_sha256,now(),changed);
 RETURN jsonb_build_object('status','committed','rows',changed);
END $commit$;
REVOKE ALL ON FUNCTION public.caderno_media_legacy_commit(text,text,text,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.caderno_media_legacy_commit(text,text,text,text,jsonb) TO service_role;
REVOKE ALL ON FUNCTION caderno_media_internal.legacy_fields(text),caderno_media_internal.legacy_pattern(text,text) FROM PUBLIC,anon,authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
