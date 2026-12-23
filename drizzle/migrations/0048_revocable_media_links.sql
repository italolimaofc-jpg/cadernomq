-- Security lot 3A: replace ten-year Storage URLs in new uploads with revocable
-- random capabilities, compatible with the current browser and native image
-- renderers. No object is deleted or existing URL rewritten by this migration.
BEGIN;
CREATE SCHEMA IF NOT EXISTS caderno_media_internal;
REVOKE ALL ON SCHEMA caderno_media_internal FROM PUBLIC,anon,authenticated;
CREATE TABLE IF NOT EXISTS caderno_media_internal.settings(
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 origin text NOT NULL CHECK(origin ~ '^https://[a-z0-9.-]+$')
);
INSERT INTO caderno_media_internal.settings(singleton,origin) VALUES(true,'https://cadernomq.lovable.app') ON CONFLICT DO NOTHING;
ALTER TABLE caderno_media_internal.settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON caderno_media_internal.settings FROM PUBLIC,anon,authenticated;
CREATE TABLE IF NOT EXISTS caderno_media_internal.assets(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 owner_id uuid NOT NULL,
 object_path text UNIQUE NOT NULL,
 origin text NOT NULL CHECK(origin ~ '^https://[a-z0-9.-]+$'),
 created_at timestamptz NOT NULL DEFAULT now(),
 first_linked_at timestamptz,
 CHECK(object_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}[.](png|jpg|jpeg|webp|gif)$'),
 CHECK(split_part(object_path,'/',1)=owner_id::text)
);
CREATE TABLE IF NOT EXISTS caderno_media_internal.copy_grants(
 asset_id uuid NOT NULL REFERENCES caderno_media_internal.assets ON DELETE CASCADE,
 owner_id uuid NOT NULL,
 PRIMARY KEY(asset_id,owner_id)
);
CREATE TABLE IF NOT EXISTS caderno_media_internal.refs(
 source_table text NOT NULL, source_id uuid NOT NULL, owner_id uuid NOT NULL,
 asset_id uuid NOT NULL REFERENCES caderno_media_internal.assets ON DELETE CASCADE,
 PRIMARY KEY(source_table,source_id,asset_id)
);
CREATE INDEX IF NOT EXISTS media_refs_asset_idx ON caderno_media_internal.refs(asset_id);
ALTER TABLE caderno_media_internal.assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE caderno_media_internal.copy_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE caderno_media_internal.refs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON caderno_media_internal.assets,caderno_media_internal.copy_grants,caderno_media_internal.refs FROM PUBLIC,anon,authenticated;

-- On upload, register the exact owned raster object. Existing paths can only
-- be registered by their owner; repeated registration returns the same ID.
CREATE OR REPLACE FUNCTION public.caderno_media_register(p_path text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $register$
DECLARE u uuid:=auth.uid(); result text;
BEGIN
 IF u IS NULL OR p_path IS NULL OR split_part(p_path,'/',1)<>u::text
  OR p_path !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}[.](png|jpg|jpeg|webp|gif)$'
 THEN RAISE EXCEPTION 'Imagem indisponível.' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM storage.objects o WHERE o.bucket_id='question-images' AND o.name=p_path
  AND lower(coalesce(o.metadata->>'mimetype','')) IN ('image/png','image/jpeg','image/webp','image/gif')) THEN
  RAISE EXCEPTION 'Imagem indisponível.';
 END IF;
 INSERT INTO caderno_media_internal.assets(owner_id,object_path,origin) SELECT u,p_path,origin FROM caderno_media_internal.settings WHERE singleton
 ON CONFLICT(object_path) DO NOTHING;
 SELECT origin||'/api/media/'||id::text INTO result FROM caderno_media_internal.assets WHERE object_path=p_path AND owner_id=u;
 RETURN result;
END
$register$;
REVOKE ALL ON FUNCTION public.caderno_media_register(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.caderno_media_register(text) TO authenticated;

-- Only known managed URLs are indexed; legacy or third-party links are never
-- treated as new capabilities. IDs are random, unrelated to the Storage path.
CREATE OR REPLACE FUNCTION caderno_media_internal.ids(p_doc text) RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $ids$
 SELECT DISTINCT a.id
 FROM regexp_matches(coalesce(p_doc,''),'(https://[a-z0-9.-]+)/api/media/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?=[^a-z0-9/?#.%_-]|$)','g') m
 JOIN caderno_media_internal.assets a ON a.id=m[2]::uuid AND a.origin=m[1]
$ids$;
REVOKE ALL ON FUNCTION caderno_media_internal.ids(text) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION caderno_media_internal.may_attach(p_id uuid,p_owner uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $allowed$
 SELECT EXISTS(SELECT 1 FROM caderno_media_internal.assets a
  WHERE a.id=p_id AND (a.owner_id=p_owner OR EXISTS(
   SELECT 1 FROM caderno_media_internal.copy_grants c WHERE c.asset_id=a.id AND c.owner_id=p_owner)))
$allowed$;
REVOKE ALL ON FUNCTION caderno_media_internal.may_attach(uuid,uuid) FROM PUBLIC,anon,authenticated;

-- Called exclusively from already-authorized copy/share RPCs. A reference must
-- be live before it can be copied; possessing a URL alone cannot create a grant.
CREATE OR REPLACE FUNCTION caderno_media_internal.allow_copy(p_owner uuid,p_source_owner uuid,p_doc text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $copy$
BEGIN
 IF p_owner IS NULL OR p_owner IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'Conta inválida.' USING ERRCODE='42501'; END IF;
 INSERT INTO caderno_media_internal.copy_grants(asset_id,owner_id)
 SELECT i,p_owner FROM caderno_media_internal.ids(p_doc) i
 WHERE caderno_media_internal.may_attach(i,p_source_owner)
  AND EXISTS(SELECT 1 FROM caderno_media_internal.refs r WHERE r.asset_id=i AND r.owner_id=p_source_owner)
 ON CONFLICT DO NOTHING;
END
$copy$;
REVOKE ALL ON FUNCTION caderno_media_internal.allow_copy(uuid,uuid,text) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION caderno_media_internal.assert_snapshot(p_owner uuid,p_doc text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $check$
BEGIN
 IF p_owner IS NULL OR p_owner IS DISTINCT FROM auth.uid() OR EXISTS(
   SELECT 1 FROM caderno_media_internal.ids(p_doc) i WHERE NOT caderno_media_internal.may_attach(i,p_owner)
 ) THEN RAISE EXCEPTION 'Uma das imagens não pertence ao seu acervo nem a uma cópia autorizada.'; END IF;
END
$check$;
REVOKE ALL ON FUNCTION caderno_media_internal.assert_snapshot(uuid,text) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION caderno_media_internal.is_managed_url(p_url text,p_owner uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $managed$
 SELECT coalesce(p_url ~ '^https://[a-z0-9.-]+/api/media/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$',false)
  AND EXISTS(SELECT 1 FROM caderno_media_internal.ids(p_url) i WHERE caderno_media_internal.may_attach(i,p_owner))
$managed$;
REVOKE ALL ON FUNCTION caderno_media_internal.is_managed_url(text,uuid) FROM PUBLIC,anon,authenticated;

-- Only stored record references keep an asset live. Direct insertion of another
-- person's URL cannot keep that capability alive. Legitimate imported copies
-- receive a grant from the already-authorized import operation.
CREATE OR REPLACE FUNCTION caderno_media_internal.sync_refs() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $refs$
DECLARE doc jsonb; rid uuid; u uuid; active boolean:=true;
BEGIN
 IF TG_OP='DELETE' THEN
  DELETE FROM caderno_media_internal.refs WHERE source_table=TG_TABLE_NAME AND source_id=OLD.id;
  RETURN OLD;
 END IF;
 rid:=NEW.id;
 CASE TG_TABLE_NAME
  WHEN 'public_questions' THEN u:=NEW.created_by; doc:=jsonb_build_array(NEW.images,NEW.statement,NEW.options,NEW.explanation);
  WHEN 'questions' THEN u:=NEW.user_id; doc:=jsonb_build_array(NEW.images,NEW.statement,NEW.options,NEW.explanation);
  WHEN 'summaries' THEN u:=NEW.user_id; doc:=to_jsonb(NEW.content);
  WHEN 'flashcards' THEN u:=NEW.user_id; doc:=jsonb_build_array(NEW.image,NEW.front,NEW.back);
  WHEN 'flashcard_decks' THEN u:=NEW.user_id; doc:=to_jsonb(NEW.image_source);
  WHEN 'flashcard_deck_images' THEN
   SELECT user_id INTO u FROM public.flashcard_decks WHERE id=NEW.deck_id;
   doc:=to_jsonb(NEW.image_source);
  WHEN 'study_group_materials' THEN u:=NEW.author_id; doc:=NEW.payload;
  WHEN 'study_kit_editions' THEN u:=NEW.owner_id; doc:=NEW.snapshot; active:=NEW.revoked_at IS NULL;
  ELSE RAISE EXCEPTION 'Origem de mídia inválida.';
 END CASE;
 IF TG_OP='INSERT' AND strpos(coalesce(doc::text,''),'/api/media/')=0 THEN RETURN NEW; END IF;
 DELETE FROM caderno_media_internal.refs r WHERE r.source_table=TG_TABLE_NAME AND r.source_id=rid
  AND (NOT active OR r.owner_id IS DISTINCT FROM u OR NOT EXISTS(SELECT 1 FROM caderno_media_internal.ids(doc::text) i WHERE i=r.asset_id));
 IF active AND u IS NOT NULL THEN
  -- A different authorized administrator may edit an existing public question.
  -- Only an asset uploaded by that administrator is delegated to its creator.
  IF TG_TABLE_NAME='public_questions' AND auth.uid() IS NOT NULL THEN
   INSERT INTO caderno_media_internal.copy_grants(asset_id,owner_id)
   SELECT a.id,u FROM caderno_media_internal.ids(doc::text) i JOIN caderno_media_internal.assets a ON a.id=i
   WHERE a.owner_id=auth.uid() ON CONFLICT DO NOTHING;
  END IF;
  INSERT INTO caderno_media_internal.refs(source_table,source_id,owner_id,asset_id)
  SELECT TG_TABLE_NAME,rid,u,i FROM caderno_media_internal.ids(doc::text) i
  WHERE caderno_media_internal.may_attach(i,u)
  ON CONFLICT DO NOTHING;
  UPDATE caderno_media_internal.assets a SET first_linked_at=now() WHERE a.first_linked_at IS NULL
   AND EXISTS(SELECT 1 FROM caderno_media_internal.refs r WHERE r.asset_id=a.id AND r.source_table=TG_TABLE_NAME AND r.source_id=rid);
 END IF;
 RETURN NEW;
END
$refs$;
REVOKE ALL ON FUNCTION caderno_media_internal.sync_refs() FROM PUBLIC,anon,authenticated;
-- Scope the UPDATE triggers to referenced content only, not answer attempts/SRS.
DROP TRIGGER IF EXISTS caderno_media_question_refs ON public.questions;
CREATE TRIGGER caderno_media_question_refs AFTER INSERT OR UPDATE OF images,statement,options,explanation OR DELETE ON public.questions FOR EACH ROW EXECUTE FUNCTION caderno_media_internal.sync_refs();
DROP TRIGGER IF EXISTS caderno_media_public_refs ON public.public_questions;
CREATE TRIGGER caderno_media_public_refs AFTER INSERT OR UPDATE OF images,statement,options,explanation OR DELETE ON public.public_questions FOR EACH ROW EXECUTE FUNCTION caderno_media_internal.sync_refs();
DROP TRIGGER IF EXISTS caderno_media_summary_refs ON public.summaries;
CREATE TRIGGER caderno_media_summary_refs AFTER INSERT OR UPDATE OF content OR DELETE ON public.summaries FOR EACH ROW EXECUTE FUNCTION caderno_media_internal.sync_refs();
DROP TRIGGER IF EXISTS caderno_media_card_refs ON public.flashcards;
CREATE TRIGGER caderno_media_card_refs AFTER INSERT OR UPDATE OF image,front,back OR DELETE ON public.flashcards FOR EACH ROW EXECUTE FUNCTION caderno_media_internal.sync_refs();
DROP TRIGGER IF EXISTS caderno_media_deck_refs ON public.flashcard_decks;
CREATE TRIGGER caderno_media_deck_refs AFTER INSERT OR UPDATE OF image_source OR DELETE ON public.flashcard_decks FOR EACH ROW EXECUTE FUNCTION caderno_media_internal.sync_refs();
DROP TRIGGER IF EXISTS caderno_media_deck_image_refs ON public.flashcard_deck_images;
CREATE TRIGGER caderno_media_deck_image_refs AFTER INSERT OR UPDATE OF image_source,deck_id OR DELETE ON public.flashcard_deck_images FOR EACH ROW EXECUTE FUNCTION caderno_media_internal.sync_refs();
DROP TRIGGER IF EXISTS caderno_media_group_refs ON public.study_group_materials;
CREATE TRIGGER caderno_media_group_refs AFTER INSERT OR UPDATE OF payload OR DELETE ON public.study_group_materials FOR EACH ROW EXECUTE FUNCTION caderno_media_internal.sync_refs();
DROP TRIGGER IF EXISTS caderno_media_kit_refs ON public.study_kit_editions;
CREATE TRIGGER caderno_media_kit_refs AFTER INSERT OR UPDATE OF snapshot,revoked_at OR DELETE ON public.study_kit_editions FOR EACH ROW EXECUTE FUNCTION caderno_media_internal.sync_refs();

-- Keep Storage bucket private and restrict future uploads to raster images.
-- Existing stored files and signed URLs are not touched.
UPDATE storage.buckets SET allowed_mime_types=ARRAY['image/png','image/jpeg','image/webp','image/gif']
 WHERE id='question-images' AND public=false;

-- Once registered, only the server can sign the Storage path. Preserve the
-- owner's direct Storage access for legacy unregistered files (old clients and
-- existing sharing code still need them).
CREATE OR REPLACE FUNCTION public.caderno_media_legacy_read(p_path text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $legacy$
 SELECT auth.uid() IS NOT NULL AND split_part(p_path,'/',1)=auth.uid()::text
  AND NOT EXISTS(SELECT 1 FROM caderno_media_internal.assets a WHERE a.object_path=p_path)
$legacy$;
REVOKE ALL ON FUNCTION public.caderno_media_legacy_read(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.caderno_media_legacy_read(text) TO authenticated;
DROP POLICY IF EXISTS "qimg own select" ON storage.objects;
CREATE POLICY "qimg own select" ON storage.objects FOR SELECT TO authenticated
 USING (bucket_id='question-images' AND (storage.foldername(name))[1]=(SELECT auth.uid()::text) AND public.caderno_media_legacy_read(name));

-- A registered object's owner cannot accidentally remove a file still used by
-- another live reference. RLS does not change the existing legacy-file policy.
CREATE OR REPLACE FUNCTION public.caderno_media_can_delete(p_path text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $delete$
 SELECT auth.uid() IS NOT NULL AND split_part(p_path,'/',1)=auth.uid()::text
  AND NOT EXISTS(SELECT 1 FROM caderno_media_internal.assets a JOIN caderno_media_internal.refs r ON r.asset_id=a.id WHERE a.object_path=p_path)
$delete$;
REVOKE ALL ON FUNCTION public.caderno_media_can_delete(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.caderno_media_can_delete(text) TO authenticated;
DROP POLICY IF EXISTS "qimg own delete" ON storage.objects;
CREATE POLICY "qimg own delete" ON storage.objects FOR DELETE TO authenticated
 USING (bucket_id='question-images' AND (storage.foldername(name))[1]=(SELECT auth.uid()::text) AND public.caderno_media_can_delete(name));

-- Only the website server resolves an opaque capability to a storage path.
-- After the last legitimate reference disappears it immediately stops issuing
-- new signed URLs. An unsaved new upload has a 24-hour draft grace period.
CREATE OR REPLACE FUNCTION public.caderno_media_delivery(p_id uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $deliver$
 SELECT a.object_path FROM caderno_media_internal.assets a
 WHERE a.id=p_id AND (
  EXISTS(SELECT 1 FROM caderno_media_internal.refs r WHERE r.asset_id=a.id)
  OR (a.first_linked_at IS NULL AND a.created_at>now()-interval '24 hours')
 ) AND EXISTS(SELECT 1 FROM storage.objects o WHERE o.bucket_id='question-images' AND o.name=a.object_path)
$deliver$;
REVOKE ALL ON FUNCTION public.caderno_media_delivery(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.caderno_media_delivery(uuid) TO service_role;




NOTIFY pgrst,'reload schema';
COMMIT;
