-- Grupos de estudo privados. A migração 0035 está reservada à revisão de segurança.
BEGIN;
CREATE SCHEMA caderno_groups_internal;
REVOKE ALL ON SCHEMA caderno_groups_internal FROM PUBLIC, anon, authenticated;
CREATE TABLE public.study_groups (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 100),
 description text NOT NULL DEFAULT '' CHECK(length(description)<=600),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.study_group_members (
 group_id uuid NOT NULL REFERENCES public.study_groups(id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 role text NOT NULL CHECK(role IN ('owner','admin','member')),
 active boolean NOT NULL DEFAULT false, joined_at timestamptz NOT NULL DEFAULT now(),
 last_read bigint NOT NULL DEFAULT 0, PRIMARY KEY(group_id,user_id)
);
CREATE INDEX study_group_member_user ON public.study_group_members(user_id,active,group_id);
CREATE TABLE public.study_group_invites (
 token uuid PRIMARY KEY DEFAULT gen_random_uuid(), group_id uuid NOT NULL REFERENCES public.study_groups(id) ON DELETE CASCADE,
 created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 expires_at timestamptz NOT NULL DEFAULT now()+interval '7 days'
);
CREATE TABLE public.study_group_materials (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), group_id uuid NOT NULL REFERENCES public.study_groups(id) ON DELETE CASCADE,
 author_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE, kind text NOT NULL CHECK(kind IN ('question','summary','deck','kit')),
 title text NOT NULL, area text NOT NULL DEFAULT '', subject text NOT NULL DEFAULT '',
 allow_import boolean NOT NULL DEFAULT false, payload jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(group_id,id)
);
CREATE INDEX study_group_materials_order ON public.study_group_materials(group_id,created_at DESC,id);
CREATE TABLE public.study_group_messages (
 seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 group_id uuid NOT NULL REFERENCES public.study_groups(id) ON DELETE CASCADE,
 sender_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 request_id uuid NOT NULL, body text NOT NULL CHECK(length(body)<=4000),
 reply_seq bigint, material_id uuid, pinned boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(group_id,seq), UNIQUE(group_id,sender_id,request_id),
 FOREIGN KEY(group_id,reply_seq) REFERENCES public.study_group_messages(group_id,seq) ON DELETE SET NULL(reply_seq),
 FOREIGN KEY(group_id,material_id) REFERENCES public.study_group_materials(group_id,id) ON DELETE CASCADE,
 CHECK(length(btrim(body))>0 OR material_id IS NOT NULL)
);
CREATE INDEX study_group_messages_order ON public.study_group_messages(group_id,seq DESC);
CREATE TABLE public.study_group_imports (
 material_id uuid NOT NULL REFERENCES public.study_group_materials(id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 result jsonb NOT NULL, PRIMARY KEY(material_id,user_id)
);
ALTER TABLE public.study_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.study_group_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.study_group_invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.study_group_materials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.study_group_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.study_group_imports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.study_groups,public.study_group_members,public.study_group_invites,public.study_group_materials,public.study_group_messages,public.study_group_imports FROM PUBLIC, anon, authenticated;
CREATE FUNCTION caderno_groups_internal.role_of(g uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT role FROM public.study_group_members WHERE group_id=g AND user_id=auth.uid() AND active
$$;
REVOKE ALL ON FUNCTION caderno_groups_internal.role_of(uuid) FROM PUBLIC,anon;
GRANT USAGE ON SCHEMA caderno_groups_internal TO authenticated;
GRANT EXECUTE ON FUNCTION caderno_groups_internal.role_of(uuid) TO authenticated;
GRANT SELECT ON public.study_group_messages TO authenticated;
CREATE POLICY group_messages_members_read ON public.study_group_messages FOR SELECT TO authenticated
 USING(caderno_groups_internal.role_of(group_id) IS NOT NULL);

CREATE FUNCTION public.study_group_create(p_name text,p_description text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE g uuid; u uuid:=auth.uid();
BEGIN
 IF u IS NULL THEN RAISE EXCEPTION 'Entre na sua conta.'; END IF;
 IF length(btrim(coalesce(p_name,''))) NOT BETWEEN 1 AND 100 OR length(coalesce(p_description,''))>600 THEN RAISE EXCEPTION 'Nome ou descrição inválidos.'; END IF;
 IF (SELECT count(*) FROM public.study_groups WHERE owner_id=u)>=30 THEN RAISE EXCEPTION 'Limite de grupos criados atingido.'; END IF;
 INSERT INTO public.study_groups(owner_id,name,description) VALUES(u,btrim(p_name),btrim(coalesce(p_description,''))) RETURNING id INTO g;
 INSERT INTO public.study_group_members(group_id,user_id,role,active) VALUES(g,u,'owner',true);
 RETURN g;
END $$;

CREATE FUNCTION public.study_group_list() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',g.id,'name',g.name,'description',g.description,'role',m.role,
  'members',CASE WHEN m.active THEN (SELECT count(*) FROM public.study_group_members x WHERE x.group_id=g.id AND x.active) ELSE 0 END,
  'unread',CASE WHEN m.active THEN (SELECT count(*) FROM public.study_group_messages x WHERE x.group_id=g.id AND x.seq>m.last_read AND x.sender_id<>auth.uid()) ELSE 0 END,
  'active',m.active) ORDER BY g.created_at DESC),'[]'::jsonb)
 FROM public.study_groups g JOIN public.study_group_members m ON m.group_id=g.id WHERE m.user_id=auth.uid()
$$;

CREATE FUNCTION public.study_group_invite(p_group uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE t uuid;
BEGIN
 IF coalesce(caderno_groups_internal.role_of(p_group),'') NOT IN ('owner','admin') THEN RAISE EXCEPTION 'Apenas administradores podem convidar.'; END IF;
 INSERT INTO public.study_group_invites(group_id,created_by) VALUES(p_group,auth.uid()) RETURNING token INTO t;
 RETURN t;
END $$;
CREATE FUNCTION public.study_group_join(p_token uuid) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE g uuid; u uuid:=auth.uid();
BEGIN
 IF u IS NULL THEN RAISE EXCEPTION 'Entre na sua conta.'; END IF;
 SELECT group_id INTO g FROM public.study_group_invites WHERE token=p_token AND expires_at>now();
 IF NOT FOUND THEN RAISE EXCEPTION 'Convite inválido ou expirado.'; END IF;
 IF (SELECT count(*) FROM public.study_group_members WHERE user_id=u)>=80 THEN RAISE EXCEPTION 'Limite de grupos atingido.'; END IF;
 INSERT INTO public.study_group_members(group_id,user_id,role) VALUES(g,u,'member') ON CONFLICT DO NOTHING;
 RETURN CASE WHEN caderno_groups_internal.role_of(g) IS NULL THEN 'Aguardando aprovação.' ELSE 'Você já participa deste grupo.' END;
END $$;
CREATE FUNCTION public.study_group_members_list(p_group uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE r text:=caderno_groups_internal.role_of(p_group); result jsonb;
BEGIN
 IF r IS NULL THEN RAISE EXCEPTION 'Grupo indisponível.'; END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',m.user_id,'name',coalesce(nullif(btrim(p.display_name),''),'Estudante'),'role',m.role,'active',m.active)
  ORDER BY m.active DESC,m.joined_at),'[]'::jsonb) INTO result
 FROM public.study_group_members m LEFT JOIN public.profiles p ON p.id=m.user_id
 WHERE m.group_id=p_group AND (m.active OR r IN ('owner','admin'));
 RETURN result;
END $$;
CREATE FUNCTION public.study_group_manage(p_group uuid,p_action text,p_user uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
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
 ELSIF p_action='remove' THEN DELETE FROM public.study_group_members WHERE group_id=p_group AND user_id=p_user;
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

CREATE FUNCTION public.study_group_messages_list(p_group uuid,p_before bigint DEFAULT NULL,p_search text DEFAULT '',p_pinned boolean DEFAULT false) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
 IF caderno_groups_internal.role_of(p_group) IS NULL THEN RAISE EXCEPTION 'Grupo indisponível.'; END IF;
 IF length(coalesce(p_search,''))>150 THEN RAISE EXCEPTION 'Busca muito longa.'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.seq),'[]'::jsonb) INTO result FROM (
  SELECT m.seq,m.sender_id,coalesce(nullif(btrim(p.display_name),''),'Estudante') author,m.body,m.reply_seq,m.pinned,m.created_at,
   m.material_id,t.kind material_kind,t.title material_title,t.area material_area,t.subject material_subject,
   r.body reply_body
  FROM public.study_group_messages m LEFT JOIN public.profiles p ON p.id=m.sender_id
  LEFT JOIN public.study_group_materials t ON t.id=m.material_id AND t.group_id=m.group_id
  LEFT JOIN public.study_group_messages r ON r.seq=m.reply_seq AND r.group_id=m.group_id
  WHERE m.group_id=p_group AND (p_before IS NULL OR m.seq<p_before) AND (NOT p_pinned OR m.pinned)
   AND (coalesce(p_search,'')='' OR strpos(lower(m.body),lower(p_search))>0 OR strpos(lower(coalesce(t.title,'')),lower(p_search))>0)
  ORDER BY m.seq DESC LIMIT 40
 ) q; RETURN result;
END $$;
CREATE FUNCTION public.study_group_mark_read(p_group uuid,p_seq bigint) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF caderno_groups_internal.role_of(p_group) IS NULL THEN RAISE EXCEPTION 'Grupo indisponível.'; END IF;
 UPDATE public.study_group_members SET last_read=greatest(last_read,p_seq)
 WHERE group_id=p_group AND user_id=auth.uid() AND EXISTS(SELECT 1 FROM public.study_group_messages WHERE group_id=p_group AND seq=p_seq);
END $$;
CREATE FUNCTION public.study_group_send(p_group uuid,p_request uuid,p_body text,p_reply bigint DEFAULT NULL) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE s bigint; u uuid:=auth.uid();
BEGIN
 IF caderno_groups_internal.role_of(p_group) IS NULL THEN RAISE EXCEPTION 'Grupo indisponível.'; END IF;
 PERFORM 1 FROM public.study_group_members WHERE group_id=p_group AND user_id=u AND active FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Grupo indisponível.'; END IF;
 IF p_request IS NULL OR length(btrim(coalesce(p_body,''))) NOT BETWEEN 1 AND 4000 THEN RAISE EXCEPTION 'Mensagem inválida.'; END IF;
 SELECT seq INTO s FROM public.study_group_messages WHERE group_id=p_group AND sender_id=u AND request_id=p_request;
 IF FOUND THEN RETURN s; END IF;
 IF p_reply IS NOT NULL AND NOT EXISTS(SELECT FROM public.study_group_messages WHERE group_id=p_group AND seq=p_reply) THEN RAISE EXCEPTION 'Resposta indisponível.'; END IF;
 INSERT INTO public.study_group_messages(group_id,sender_id,request_id,body,reply_seq) VALUES(p_group,u,p_request,btrim(p_body),p_reply)
 ON CONFLICT(group_id,sender_id,request_id) DO NOTHING RETURNING seq INTO s;
 IF s IS NULL THEN SELECT seq INTO s FROM public.study_group_messages WHERE group_id=p_group AND sender_id=u AND request_id=p_request; END IF;
 RETURN s;
END $$;
CREATE FUNCTION public.study_group_message_manage(p_group uuid,p_seq bigint,p_action text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r text:=caderno_groups_internal.role_of(p_group); m public.study_group_messages;
BEGIN
 IF r IS NULL THEN RAISE EXCEPTION 'Grupo indisponível.'; END IF;
 SELECT * INTO m FROM public.study_group_messages WHERE group_id=p_group AND seq=p_seq FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Mensagem indisponível.'; END IF;
 IF p_action='delete' AND (m.sender_id=auth.uid() OR r IN ('owner','admin')) THEN
  IF m.material_id IS NULL THEN DELETE FROM public.study_group_messages WHERE seq=p_seq;
  ELSE DELETE FROM public.study_group_materials WHERE id=m.material_id AND group_id=p_group; END IF;
 ELSIF p_action IN ('pin','unpin') AND r IN ('owner','admin') THEN UPDATE public.study_group_messages SET pinned=p_action='pin' WHERE seq=p_seq;
 ELSE RAISE EXCEPTION 'Ação não permitida.'; END IF;
END $$;
CREATE FUNCTION caderno_groups_internal.capture(p_refs jsonb,p_images jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $capture$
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

 IF EXISTS(SELECT 1 FROM jsonb_array_elements(v_snapshot) q
  CROSS JOIN LATERAL (SELECT q->>'image_source' AS url UNION ALL SELECT i->>'source' FROM jsonb_array_elements(coalesce(q->'images','[]')) i) m
  WHERE q->>'kind'='deck' AND m.url IS NOT NULL AND m.url<>'' AND
   (m.url !~* '^(https://([a-z0-9-]+\.)+[a-z]{2,}(/[a-z0-9/%._~+@=-]*)?|data:image/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+)$'
    OR m.url ~* '/storage/v1/object/(sign|authenticated)/|https://([a-z0-9-]+\.)*(localhost|local|internal)/'))
 THEN RAISE EXCEPTION 'Um baralho contém mídia protegida ou incompatível.'; END IF;
 RETURN v_snapshot;
END $capture$;
REVOKE ALL ON FUNCTION caderno_groups_internal.capture(jsonb,jsonb) FROM PUBLIC, anon, authenticated;

-- Never publish a group copy via the public edition tables.
CREATE FUNCTION public.study_group_share(p_group uuid,p_request uuid,p_kind text,p_source uuid,p_body text,p_allow_import boolean,p_images jsonb) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE u uuid:=auth.uid(); payload jsonb; refs jsonb; v_title text; v_area text:=''; v_subject text:=''; v_kind text:=p_kind;
 k public.study_kits; m_id uuid; s bigint;
BEGIN
 IF caderno_groups_internal.role_of(p_group) IS NULL THEN RAISE EXCEPTION 'Grupo indisponível.'; END IF;
 PERFORM 1 FROM public.study_group_members WHERE group_id=p_group AND user_id=u AND active FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Grupo indisponível.'; END IF;
 IF p_request IS NULL OR p_source IS NULL OR length(coalesce(p_body,''))>4000 THEN RAISE EXCEPTION 'Material inválido.'; END IF;
 -- Idempotency covers both the material and the message.
 PERFORM pg_advisory_xact_lock(hashtextextended(u::text,709601));
 SELECT seq INTO s FROM public.study_group_messages WHERE group_id=p_group AND sender_id=u AND request_id=p_request;
 IF FOUND THEN RETURN s; END IF;
 IF p_kind='kit' THEN
  SELECT * INTO k FROM public.study_kits WHERE id=p_source AND owner_id=u FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Kit indisponível.'; END IF;
  refs:=k.items; v_title:=k.title;
  payload:=jsonb_build_object('description',k.description,'items',caderno_groups_internal.capture(refs,p_images));
 ELSIF p_kind IN ('summary','deck') THEN
  refs:=jsonb_build_array(jsonb_build_object('id',p_source,'kind',p_kind));
  payload:=jsonb_build_object('items',caderno_groups_internal.capture(refs,p_images));
  v_title:=payload->'items'->0->>'title'; v_area:=coalesce(payload->'items'->0->>'area',''); v_subject:=coalesce(payload->'items'->0->>'subject','');
 ELSIF p_kind='question' THEN
  SELECT jsonb_build_object('id',id,'statement',statement,'area',area,'subject',subject,'options',options,'answer',answer,'explanation',explanation,'images',images,'tipo',tipo),
   left(statement,150),area,subject INTO payload,v_title,v_area,v_subject FROM public.public_questions WHERE id=p_source;
  IF NOT FOUND THEN RAISE EXCEPTION 'Questão indisponível.'; END IF;
 ELSIF p_kind='private_question' THEN
  v_kind:='question';
  SELECT jsonb_build_object('id',id,'statement',statement,'area',area,'subject',subject,'options',options,'answer',answer,'explanation',explanation,'images',images,'tipo','multipla_escolha'),
   left(statement,150),area,subject INTO payload,v_title,v_area,v_subject FROM public.questions WHERE id=p_source AND user_id=u;
  IF NOT FOUND THEN RAISE EXCEPTION 'Questão indisponível.'; END IF;
 ELSE RAISE EXCEPTION 'Material inválido.'; END IF;
 IF v_kind='question' AND EXISTS(SELECT FROM jsonb_array_elements_text(coalesce(payload->'images','[]'::jsonb)) x
  WHERE x !~* '^(https://([a-z0-9-]+\.)+[a-z]{2,}(/[a-z0-9/%._~+@=-]*)?|data:image/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+)$'
   OR x ~* '/storage/v1/object/(sign|authenticated)/|https://([a-z0-9-]+\.)*(localhost|local|internal)/')
 THEN RAISE EXCEPTION 'Esta questão contém mídia privada ou incompatível.'; END IF;
 IF octet_length(payload::text)>35*1024*1024 THEN RAISE EXCEPTION 'Material grande demais para compartilhar.'; END IF;
 INSERT INTO public.study_group_materials(group_id,author_id,kind,title,area,subject,allow_import,payload)
 VALUES(p_group,u,v_kind,v_title,coalesce(v_area,''),coalesce(v_subject,''),coalesce(p_allow_import,false),payload) RETURNING id INTO m_id;
 INSERT INTO public.study_group_messages(group_id,sender_id,request_id,body,material_id)
 VALUES(p_group,u,p_request,btrim(coalesce(p_body,'')),m_id) RETURNING seq INTO s;
 RETURN s;
END $$;

CREATE FUNCTION public.study_group_materials_list(p_group uuid,p_kind text DEFAULT '',p_search text DEFAULT '',p_offset integer DEFAULT 0) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
 IF caderno_groups_internal.role_of(p_group) IS NULL THEN RAISE EXCEPTION 'Grupo indisponível.'; END IF;
 IF length(coalesce(p_search,''))>150 OR p_offset<0 THEN RAISE EXCEPTION 'Busca inválida.'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.created_at DESC,q.id),'[]'::jsonb) INTO result FROM (
  SELECT t.id,t.kind,t.title,t.area,t.subject,t.created_at,t.allow_import,coalesce(nullif(btrim(p.display_name),''),'Estudante') author
  FROM public.study_group_materials t LEFT JOIN public.profiles p ON p.id=t.author_id
  WHERE t.group_id=p_group AND (coalesce(p_kind,'')='' OR t.kind=p_kind)
   AND (coalesce(p_search,'')='' OR strpos(lower(t.title||' '||t.area||' '||t.subject),lower(p_search))>0)
  ORDER BY t.created_at DESC,t.id LIMIT 24 OFFSET p_offset
 ) q; RETURN result;
END $$;
CREATE FUNCTION public.study_group_material_read(p_group uuid,p_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
 IF caderno_groups_internal.role_of(p_group) IS NULL THEN RAISE EXCEPTION 'Grupo indisponível.'; END IF;
 SELECT jsonb_build_object('id',t.id,'kind',t.kind,'title',t.title,'allow_import',t.allow_import,'payload',t.payload) INTO result
 FROM public.study_group_materials t WHERE t.id=p_id AND t.group_id=p_group;
 IF result IS NULL THEN RAISE EXCEPTION 'Material indisponível.'; END IF;
 RETURN result;
END $$;

CREATE FUNCTION public.study_group_import(p_group uuid,p_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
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
END $$;
REVOKE ALL ON FUNCTION public.study_group_create(text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.study_group_create(text,text) TO authenticated;
REVOKE ALL ON FUNCTION public.study_group_list() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.study_group_list() TO authenticated;
REVOKE ALL ON FUNCTION public.study_group_invite(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.study_group_invite(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.study_group_join(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.study_group_join(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.study_group_members_list(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.study_group_members_list(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.study_group_manage(uuid,text,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.study_group_manage(uuid,text,uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.study_group_messages_list(uuid,bigint,text,boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.study_group_messages_list(uuid,bigint,text,boolean) TO authenticated;
REVOKE ALL ON FUNCTION public.study_group_mark_read(uuid,bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.study_group_mark_read(uuid,bigint) TO authenticated;
REVOKE ALL ON FUNCTION public.study_group_send(uuid,uuid,text,bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.study_group_send(uuid,uuid,text,bigint) TO authenticated;
REVOKE ALL ON FUNCTION public.study_group_message_manage(uuid,bigint,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.study_group_message_manage(uuid,bigint,text) TO authenticated;
REVOKE ALL ON FUNCTION public.study_group_share(uuid,uuid,text,uuid,text,boolean,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.study_group_share(uuid,uuid,text,uuid,text,boolean,jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.study_group_materials_list(uuid,text,text,integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.study_group_materials_list(uuid,text,text,integer) TO authenticated;
REVOKE ALL ON FUNCTION public.study_group_material_read(uuid,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.study_group_material_read(uuid,uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.study_group_import(uuid,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.study_group_import(uuid,uuid) TO authenticated;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_publication WHERE pubname='supabase_realtime')
 AND NOT EXISTS(SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename='study_group_messages') THEN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.study_group_messages;
 END IF;
END $$;
NOTIFY pgrst, 'reload schema';
COMMIT;
