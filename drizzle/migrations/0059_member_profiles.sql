BEGIN;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS bio text NOT NULL DEFAULT '';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS is_public boolean NOT NULL DEFAULT false;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_bio_length CHECK (char_length(bio) <= 280);
CREATE FUNCTION public.caderno_profile_preferences(p_user uuid,p_bio text,p_is_public boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE u uuid:=auth.uid(); b text:=btrim(coalesce(p_bio,''));
BEGIN
 IF u IS NULL OR u IS DISTINCT FROM p_user THEN RAISE EXCEPTION 'Entre na sua conta.'; END IF;
 IF char_length(b)>280 OR p_is_public IS NULL THEN RAISE EXCEPTION 'Preferências inválidas.'; END IF;
 INSERT INTO public.profiles(id,bio,is_public) VALUES(u,b,p_is_public)
 ON CONFLICT(id) DO UPDATE SET bio=excluded.bio,is_public=excluded.is_public;
END $$;
CREATE FUNCTION public.caderno_profile_save_details(p_user uuid,p_display_name text,p_avatar_path text,p_bio text,p_is_public boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM public.caderno_profile_save(p_user,p_display_name,p_avatar_path);
 PERFORM public.caderno_profile_preferences(p_user,p_bio,p_is_public);
END $$;
CREATE FUNCTION public.caderno_group_member_profile(p_group uuid,p_member uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE u uuid:=auth.uid(); p public.profiles%ROWTYPE; q bigint; a numeric; f bigint; groups jsonb; base jsonb;
BEGIN
 IF u IS NULL OR NOT EXISTS (SELECT 1 FROM public.study_group_members WHERE group_id=p_group AND user_id=u AND active)
 OR NOT EXISTS (SELECT 1 FROM public.study_group_members WHERE group_id=p_group AND user_id=p_member AND active)
 THEN RAISE EXCEPTION 'Perfil indisponível.' USING ERRCODE='42501'; END IF;
 SELECT * INTO p FROM public.profiles WHERE id=p_member;
 base:=jsonb_build_object('id',p_member,'name',coalesce(nullif(p.display_name,''),'Estudante'),'avatar_path',p.avatar_path,'is_public',coalesce(p.is_public,false));
 IF NOT coalesce(p.is_public,false) THEN RETURN base; END IF;
 SELECT count(*),round(100.0*count(*) FILTER (WHERE result='acertou')/nullif(count(*) FILTER (WHERE result IN ('acertou','errou','parcial')),0),0)
 INTO q,a FROM public.user_answers WHERE user_id=p_member;
 SELECT count(DISTINCT card_id) INTO f FROM public.flashcard_reviews WHERE user_id=p_member;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',g.id,'name',g.name,'visibility',g.visibility) ORDER BY g.name,g.id),'[]'::jsonb) INTO groups
 FROM public.study_group_members m JOIN public.study_groups g ON g.id=m.group_id
 WHERE m.user_id=p_member AND m.active AND (
 EXISTS (SELECT 1 FROM public.study_group_members mine WHERE mine.group_id=g.id AND mine.user_id=u AND mine.active)
 OR (g.visibility='public' AND NOT EXISTS (SELECT 1 FROM public.study_group_public_blocks blocked WHERE blocked.group_id=g.id AND blocked.user_id=u)));
 RETURN base||jsonb_build_object('bio',p.bio,'stats',jsonb_build_object('questions',q,'accuracy',a,'flashcards',f),'groups',groups);
END $$;
REVOKE ALL ON FUNCTION public.caderno_profile_preferences(uuid,text,boolean),public.caderno_profile_save_details(uuid,text,text,text,boolean),public.caderno_group_member_profile(uuid,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.caderno_profile_preferences(uuid,text,boolean),public.caderno_profile_save_details(uuid,text,text,text,boolean),public.caderno_group_member_profile(uuid,uuid) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
