-- Group covers and conversation previews. Keeps existing mobile RPC fields compatible.
BEGIN;
ALTER TABLE public.study_groups ADD COLUMN cover_path text
 CHECK(cover_path IS NULL OR cover_path ~ ('^'||id::text||'/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.]jpg$'));

INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
VALUES('caderno-group-covers','caderno-group-covers',false,1048576,ARRAY['image/jpeg'])
ON CONFLICT(id) DO NOTHING;

-- Private group covers: active members only. Public covers are discoverable by
-- authenticated students who are not blocked. Only admins may upload/remove.
CREATE FUNCTION caderno_groups_internal.cover_access(p_path text,p_action text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE g uuid; r text; old_path text; v text;
BEGIN
 IF auth.uid() IS NULL OR p_path IS NULL OR p_path !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.]jpg$' THEN RETURN false; END IF;
 g:=split_part(p_path,'/',1)::uuid;
 SELECT visibility,cover_path INTO v,old_path FROM public.study_groups WHERE id=g;
 IF NOT FOUND THEN RETURN false; END IF;
 r:=caderno_groups_internal.role_of(g);
 IF p_action='upload' THEN RETURN coalesce(r IN ('owner','admin'),false); END IF;
 IF p_action='delete' THEN RETURN coalesce(r IN ('owner','admin'),false) AND old_path IS DISTINCT FROM p_path; END IF;
 IF p_action='read' THEN
  RETURN coalesce(r IN ('owner','admin'),false) OR (old_path=p_path AND (r IS NOT NULL OR
   (v='public' AND NOT EXISTS(SELECT 1 FROM public.study_group_public_blocks b WHERE b.group_id=g AND b.user_id=auth.uid()))));
 END IF;
 RETURN false;
END $$;
REVOKE ALL ON FUNCTION caderno_groups_internal.cover_access(text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION caderno_groups_internal.cover_access(text,text) TO authenticated;
CREATE POLICY group_cover_upload ON storage.objects FOR INSERT TO authenticated
 WITH CHECK(bucket_id='caderno-group-covers' AND caderno_groups_internal.cover_access(name,'upload'));
CREATE POLICY group_cover_read ON storage.objects FOR SELECT TO authenticated
 USING(bucket_id='caderno-group-covers' AND caderno_groups_internal.cover_access(name,'read'));
CREATE POLICY group_cover_delete ON storage.objects FOR DELETE TO authenticated
 USING(bucket_id='caderno-group-covers' AND caderno_groups_internal.cover_access(name,'delete'));

CREATE FUNCTION public.study_group_set_cover(p_group uuid,p_path text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE previous text;
BEGIN
 IF coalesce(caderno_groups_internal.role_of(p_group),'') NOT IN ('owner','admin') THEN RAISE EXCEPTION 'Apenas administradores podem alterar a foto do grupo.'; END IF;
 SELECT cover_path INTO previous FROM public.study_groups WHERE id=p_group FOR UPDATE;
 IF NOT FOUND OR coalesce(caderno_groups_internal.role_of(p_group),'') NOT IN ('owner','admin') THEN RAISE EXCEPTION 'Grupo indisponível.'; END IF;
 IF p_path IS NOT NULL AND (p_path !~ ('^'||p_group::text||'/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.]jpg$')
  OR NOT EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id='caderno-group-covers' AND name=p_path)) THEN
  RAISE EXCEPTION 'Foto indisponível.';
 END IF;
 UPDATE public.study_groups SET cover_path=p_path WHERE id=p_group;
 RETURN previous;
END $$;
REVOKE ALL ON FUNCTION public.study_group_set_cover(uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.study_group_set_cover(uuid,text) TO authenticated;

-- One indexed latest-message lookup per joined group, no message payloads from
-- pending memberships. Existing clients can ignore the added JSON fields.
CREATE OR REPLACE FUNCTION public.study_group_list() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',g.id,'name',g.name,'description',g.description,'join_mode',g.join_mode,
  'visibility',g.visibility,'competition_enabled',g.competition_enabled,'role',m.role,
  'members',CASE WHEN m.active THEN (SELECT count(*) FROM public.study_group_members x WHERE x.group_id=g.id AND x.active) ELSE 0 END,
  'unread',CASE WHEN m.active THEN (SELECT count(*) FROM public.study_group_messages x WHERE x.group_id=g.id AND x.seq>m.last_read AND x.sender_id<>auth.uid()) ELSE 0 END,
  'active',m.active,'cover_path',CASE WHEN m.active THEN g.cover_path ELSE NULL END,
  'latest_at',last_msg.created_at,'latest_sender_id',last_msg.sender_id,
  'latest_author',coalesce(nullif(btrim(p.display_name),''),'Estudante'),
  'latest_preview',CASE WHEN last_msg.seq IS NULL THEN NULL
   WHEN mat.id IS NOT NULL AND btrim(last_msg.body)='' THEN left(concat('Compartilhou ',CASE mat.kind WHEN 'question' THEN 'uma questão' WHEN 'summary' THEN 'um resumo' WHEN 'deck' THEN 'flashcards' ELSE 'um kit' END,': ',mat.title),160)
   ELSE left(last_msg.body,160) END)
  ORDER BY coalesce(last_msg.created_at,g.created_at) DESC,g.id),'[]'::jsonb)
 FROM public.study_groups g JOIN public.study_group_members m ON m.group_id=g.id
 LEFT JOIN LATERAL (SELECT seq,sender_id,body,material_id,created_at FROM public.study_group_messages
  WHERE group_id=g.id AND m.active ORDER BY seq DESC LIMIT 1) last_msg ON true
 LEFT JOIN public.profiles p ON p.id=last_msg.sender_id
 LEFT JOIN public.study_group_materials mat ON mat.group_id=g.id AND mat.id=last_msg.material_id
 WHERE m.user_id=auth.uid()
$$;

CREATE OR REPLACE FUNCTION public.study_group_discover(p_search text DEFAULT '',p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.created_at DESC,q.id),'[]'::jsonb) FROM (
  SELECT g.id,g.name,g.description,g.visibility,g.competition_enabled,g.created_at,g.cover_path,
   (SELECT count(*) FROM public.study_group_members m WHERE m.group_id=g.id AND m.active) members
  FROM public.study_groups g WHERE auth.uid() IS NOT NULL AND g.visibility='public'
   AND NOT EXISTS(SELECT 1 FROM public.study_group_members m WHERE m.group_id=g.id AND m.user_id=auth.uid())
   AND NOT EXISTS(SELECT 1 FROM public.study_group_public_blocks b WHERE b.group_id=g.id AND b.user_id=auth.uid())
   AND (coalesce(p_search,'')='' OR strpos(lower(g.name||' '||g.description),lower(left(btrim(p_search),100)))>0)
  ORDER BY g.created_at DESC,g.id LIMIT 24 OFFSET greatest(0,least(coalesce(p_offset,0),10000))
 ) q
$$;
REVOKE ALL ON FUNCTION public.study_group_list(), public.study_group_discover(text,integer) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.study_group_list(), public.study_group_discover(text,integer) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
