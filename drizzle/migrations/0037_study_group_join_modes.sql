-- Modos de entrada dos grupos privados. A migração 0036 deve estar aplicada.
BEGIN;
ALTER TABLE public.study_groups ADD COLUMN join_mode text NOT NULL DEFAULT 'approval' CHECK(join_mode IN ('approval','direct'));

CREATE FUNCTION public.study_group_create_with_mode(p_name text,p_description text,p_join_mode text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE g uuid; u uuid:=auth.uid();
BEGIN
 IF u IS NULL THEN RAISE EXCEPTION 'Entre na sua conta.'; END IF;
 IF p_join_mode IS NULL OR p_join_mode NOT IN ('approval','direct') THEN RAISE EXCEPTION 'Modo de entrada inválido.'; END IF;
 IF length(btrim(coalesce(p_name,''))) NOT BETWEEN 1 AND 100 OR length(coalesce(p_description,''))>600 THEN RAISE EXCEPTION 'Nome ou descrição inválidos.'; END IF;
 IF (SELECT count(*) FROM public.study_groups WHERE owner_id=u)>=30 THEN RAISE EXCEPTION 'Limite de grupos criados atingido.'; END IF;
 INSERT INTO public.study_groups(owner_id,name,description,join_mode) VALUES(u,btrim(p_name),btrim(coalesce(p_description,'')),p_join_mode) RETURNING id INTO g;
 INSERT INTO public.study_group_members(group_id,user_id,role,active) VALUES(g,u,'owner',true);
 RETURN g;
END $$;
REVOKE ALL ON FUNCTION public.study_group_create_with_mode(text,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.study_group_create_with_mode(text,text,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.study_group_list() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',g.id,'name',g.name,'description',g.description,'join_mode',g.join_mode,'role',m.role,
  'members',CASE WHEN m.active THEN (SELECT count(*) FROM public.study_group_members x WHERE x.group_id=g.id AND x.active) ELSE 0 END,
  'unread',CASE WHEN m.active THEN (SELECT count(*) FROM public.study_group_messages x WHERE x.group_id=g.id AND x.seq>m.last_read AND x.sender_id<>auth.uid()) ELSE 0 END,
  'active',m.active) ORDER BY g.created_at DESC),'[]'::jsonb)
 FROM public.study_groups g JOIN public.study_group_members m ON m.group_id=g.id WHERE m.user_id=auth.uid()
$$;

CREATE OR REPLACE FUNCTION public.study_group_invite(p_group uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE t uuid;
BEGIN
 IF coalesce(caderno_groups_internal.role_of(p_group),'') NOT IN ('owner','admin') THEN RAISE EXCEPTION 'Apenas administradores podem convidar.'; END IF;
 PERFORM 1 FROM public.study_groups WHERE id=p_group FOR UPDATE;
 IF coalesce(caderno_groups_internal.role_of(p_group),'') NOT IN ('owner','admin') THEN RAISE EXCEPTION 'Apenas administradores podem convidar.'; END IF;
 INSERT INTO public.study_group_invites(group_id,created_by) VALUES(p_group,auth.uid()) RETURNING token INTO t;
 RETURN t;
END $$;

CREATE OR REPLACE FUNCTION public.study_group_join(p_token uuid) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE g uuid; u uuid:=auth.uid(); mode text; existing boolean;
BEGIN
 IF u IS NULL THEN RAISE EXCEPTION 'Entre na sua conta.'; END IF;
 SELECT group_id INTO g FROM public.study_group_invites WHERE token=p_token AND expires_at>now();
 IF NOT FOUND THEN RAISE EXCEPTION 'Convite inválido ou expirado.'; END IF;
 SELECT join_mode INTO mode FROM public.study_groups WHERE id=g FOR UPDATE;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM public.study_group_invites WHERE token=p_token AND group_id=g AND expires_at>now()) THEN
  RAISE EXCEPTION 'Convite inválido ou expirado.';
 END IF;
 SELECT active INTO existing FROM public.study_group_members WHERE group_id=g AND user_id=u;
 IF FOUND THEN RETURN CASE WHEN existing THEN 'Você já participa deste grupo.' ELSE 'Aguardando aprovação.' END; END IF;
 IF (SELECT count(*) FROM public.study_group_members WHERE user_id=u)>=80 THEN RAISE EXCEPTION 'Limite de grupos atingido.'; END IF;
 IF mode='direct' AND (SELECT count(*) FROM public.study_group_members WHERE group_id=g AND active)>=100 THEN
  RAISE EXCEPTION 'Limite de 100 membros atingido.';
 END IF;
 INSERT INTO public.study_group_members(group_id,user_id,role,active) VALUES(g,u,'member',mode='direct');
 RETURN CASE WHEN mode='direct' THEN 'Você entrou no grupo!' ELSE 'Aguardando aprovação.' END;
END $$;

CREATE FUNCTION public.study_group_set_join_mode(p_group uuid,p_join_mode text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF p_join_mode IS NULL OR p_join_mode NOT IN ('approval','direct') THEN RAISE EXCEPTION 'Modo de entrada inválido.'; END IF;
 IF coalesce(caderno_groups_internal.role_of(p_group),'')<>'owner' THEN RAISE EXCEPTION 'Apenas o dono pode alterar o modo de entrada.'; END IF;
 PERFORM 1 FROM public.study_groups WHERE id=p_group FOR UPDATE;
 IF coalesce(caderno_groups_internal.role_of(p_group),'')<>'owner' THEN RAISE EXCEPTION 'Apenas o dono pode alterar o modo de entrada.'; END IF;
 UPDATE public.study_groups SET join_mode=p_join_mode WHERE id=p_group AND join_mode<>p_join_mode;
 IF FOUND THEN DELETE FROM public.study_group_invites WHERE group_id=p_group; END IF;
END $$;
REVOKE ALL ON FUNCTION public.study_group_set_join_mode(uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.study_group_set_join_mode(uuid,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.study_group_manage(p_group uuid,p_action text,p_user uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r text:=caderno_groups_internal.role_of(p_group); target public.study_group_members;
BEGIN
 IF r IS NULL THEN RAISE EXCEPTION 'Grupo indisponível.'; END IF;
 PERFORM 1 FROM public.study_groups WHERE id=p_group FOR UPDATE;
 r:=caderno_groups_internal.role_of(p_group);
 IF r IS NULL THEN RAISE EXCEPTION 'Grupo indisponível.'; END IF;
 IF p_action='leave' THEN
  IF r='owner' THEN RAISE EXCEPTION 'Transfira a propriedade do grupo antes de sair.'; END IF;
  DELETE FROM public.study_group_members WHERE group_id=p_group AND user_id=auth.uid();
  RETURN;
 END IF;
 IF r NOT IN ('owner','admin') THEN RAISE EXCEPTION 'Ação restrita a administradores.'; END IF;
 IF p_action='revoke_invites' THEN DELETE FROM public.study_group_invites WHERE group_id=p_group; RETURN; END IF;
 SELECT * INTO target FROM public.study_group_members WHERE group_id=p_group AND user_id=p_user FOR UPDATE;
 IF NOT FOUND OR target.role='owner' OR (r='admin' AND target.role='admin') THEN RAISE EXCEPTION 'Membro indisponível para essa ação.'; END IF;
 IF p_action='approve' AND NOT target.active THEN
  IF (SELECT count(*) FROM public.study_group_members WHERE group_id=p_group AND active)>=100 THEN RAISE EXCEPTION 'Limite de 100 membros atingido.'; END IF;
  UPDATE public.study_group_members SET active=true WHERE group_id=p_group AND user_id=p_user;
 ELSIF p_action='remove' THEN
  DELETE FROM public.study_group_members WHERE group_id=p_group AND user_id=p_user;
  IF EXISTS (SELECT 1 FROM public.study_groups WHERE id=p_group AND join_mode='direct') THEN
   DELETE FROM public.study_group_invites WHERE group_id=p_group;
  END IF;
 ELSIF p_action='promote' AND r='owner' AND target.active AND target.role='member' THEN
  UPDATE public.study_group_members SET role='admin' WHERE group_id=p_group AND user_id=p_user;
 ELSIF p_action='demote' AND r='owner' AND target.role='admin' THEN
  UPDATE public.study_group_members SET role='member' WHERE group_id=p_group AND user_id=p_user;
 ELSIF p_action='transfer' AND r='owner' AND target.active THEN
  UPDATE public.study_group_members SET role='admin' WHERE group_id=p_group AND user_id=auth.uid();
  UPDATE public.study_group_members SET role='owner' WHERE group_id=p_group AND user_id=p_user;
  UPDATE public.study_groups SET owner_id=p_user WHERE id=p_group;
 ELSE RAISE EXCEPTION 'Ação indisponível.'; END IF;
END $$;

NOTIFY pgrst, 'reload schema';
COMMIT;
