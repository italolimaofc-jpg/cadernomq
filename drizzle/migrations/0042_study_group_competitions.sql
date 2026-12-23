-- Public study groups, optional competitions, and public-facing account identity.
-- Requires 0036/0037. Existing groups remain private and competitions remain disabled.
BEGIN;
ALTER TABLE public.study_groups ADD COLUMN visibility text NOT NULL DEFAULT 'private' CHECK (visibility IN ('private','public'));
ALTER TABLE public.study_groups ADD COLUMN competition_enabled boolean NOT NULL DEFAULT false;
ALTER TABLE public.profiles ADD COLUMN avatar_path text CHECK (avatar_path IS NULL OR avatar_path ~ ('^' || id::text || '/[0-9a-f-]{36}[.]jpg$'));
CREATE INDEX study_groups_public_catalog_idx ON public.study_groups(created_at DESC,id) WHERE visibility='public';

-- Only the owner may upload to their own avatar folder. Public read is intentional:
-- avatars appear beside the display name (never an e-mail or private study content).
INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
VALUES('caderno-profile-avatars','caderno-profile-avatars',true,5242880,ARRAY['image/jpeg'])
ON CONFLICT(id) DO NOTHING;
CREATE POLICY caderno_avatar_upload ON storage.objects FOR INSERT TO authenticated
 WITH CHECK(bucket_id='caderno-profile-avatars' AND name ~ ('^'||auth.uid()::text||'/[0-9a-f-]{36}[.]jpg$'));
CREATE POLICY caderno_avatar_own_read ON storage.objects FOR SELECT TO authenticated
 USING(bucket_id='caderno-profile-avatars' AND split_part(name,'/',1)=auth.uid()::text);
CREATE POLICY caderno_avatar_own_delete ON storage.objects FOR DELETE TO authenticated
 USING(bucket_id='caderno-profile-avatars' AND split_part(name,'/',1)=auth.uid()::text);

CREATE FUNCTION public.caderno_profile_save(p_user uuid,p_display_name text,p_avatar_path text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE u uuid:=auth.uid(); n text:=btrim(coalesce(p_display_name,''));
BEGIN
 IF u IS NULL OR u IS DISTINCT FROM p_user THEN RAISE EXCEPTION 'Entre na sua conta.'; END IF;
 IF length(n) NOT BETWEEN 2 AND 80 OR n ~ '[[:cntrl:]]' THEN RAISE EXCEPTION 'Digite um nome de 2 a 80 caracteres.'; END IF;
 IF p_avatar_path IS NOT NULL AND (p_avatar_path !~ ('^'||u::text||'/[0-9a-f-]{36}[.]jpg$') OR NOT EXISTS(
  SELECT 1 FROM storage.objects WHERE bucket_id='caderno-profile-avatars' AND name=p_avatar_path
 )) THEN RAISE EXCEPTION 'Foto indisponível.'; END IF;
 INSERT INTO public.profiles(id,display_name,avatar_path) VALUES(u,n,p_avatar_path)
 ON CONFLICT(id) DO UPDATE SET display_name=excluded.display_name,avatar_path=excluded.avatar_path;
 UPDATE public.study_kit_editions SET author=n WHERE owner_id=u AND author IS DISTINCT FROM n;
END $$;

CREATE FUNCTION public.study_group_create_v2(p_name text,p_description text,p_join_mode text,p_visibility text,p_competition boolean)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE g uuid;
BEGIN
 IF p_visibility IS NULL OR p_visibility NOT IN ('public','private') OR p_competition IS NULL THEN RAISE EXCEPTION 'Configuração inválida.'; END IF;
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Entre na sua conta.'; END IF;
 PERFORM 1 FROM auth.users WHERE id=auth.uid() FOR UPDATE;
 g:=public.study_group_create_with_mode(p_name,p_description,CASE WHEN p_visibility='public' THEN 'direct' ELSE p_join_mode END);
 UPDATE public.study_groups SET visibility=p_visibility,competition_enabled=p_competition WHERE id=g;
 RETURN g;
END $$;

CREATE OR REPLACE FUNCTION public.study_group_list() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',g.id,'name',g.name,'description',g.description,'join_mode',g.join_mode,
  'visibility',g.visibility,'competition_enabled',g.competition_enabled,'role',m.role,
  'members',CASE WHEN m.active THEN (SELECT count(*) FROM public.study_group_members x WHERE x.group_id=g.id AND x.active) ELSE 0 END,
  'unread',CASE WHEN m.active THEN (SELECT count(*) FROM public.study_group_messages x WHERE x.group_id=g.id AND x.seq>m.last_read AND x.sender_id<>auth.uid()) ELSE 0 END,
  'active',m.active) ORDER BY g.created_at DESC),'[]'::jsonb)
 FROM public.study_groups g JOIN public.study_group_members m ON m.group_id=g.id WHERE m.user_id=auth.uid()
$$;

CREATE TABLE public.study_group_public_blocks (
 group_id uuid NOT NULL REFERENCES public.study_groups(id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 PRIMARY KEY(group_id,user_id)
);
ALTER TABLE public.study_group_public_blocks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.study_group_public_blocks FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.study_group_discover(p_search text DEFAULT '',p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.created_at DESC,q.id),'[]'::jsonb) FROM (
  SELECT g.id,g.name,g.description,g.visibility,g.competition_enabled,g.created_at,
   (SELECT count(*) FROM public.study_group_members m WHERE m.group_id=g.id AND m.active) members
  FROM public.study_groups g WHERE auth.uid() IS NOT NULL AND g.visibility='public'
   AND NOT EXISTS(SELECT 1 FROM public.study_group_members m WHERE m.group_id=g.id AND m.user_id=auth.uid())
   AND NOT EXISTS(SELECT 1 FROM public.study_group_public_blocks b WHERE b.group_id=g.id AND b.user_id=auth.uid())
   AND (coalesce(p_search,'')='' OR strpos(lower(g.name||' '||g.description),lower(left(btrim(p_search),100)))>0)
  ORDER BY g.created_at DESC,g.id LIMIT 24 OFFSET greatest(0,least(coalesce(p_offset,0),10000))
 ) q
$$;

CREATE FUNCTION public.study_group_join_public(p_group uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE u uuid:=auth.uid();
BEGIN
 IF u IS NULL THEN RAISE EXCEPTION 'Entre na sua conta.'; END IF;
 PERFORM 1 FROM auth.users WHERE id=u FOR UPDATE;
 PERFORM 1 FROM public.study_groups WHERE id=p_group AND visibility='public' FOR UPDATE;
 IF NOT FOUND OR EXISTS(SELECT 1 FROM public.study_group_public_blocks WHERE group_id=p_group AND user_id=u) THEN
  RAISE EXCEPTION 'Grupo indisponível.'; END IF;
 IF EXISTS(SELECT 1 FROM public.study_group_members WHERE group_id=p_group AND user_id=u AND active) THEN RETURN 'Você já participa deste grupo.'; END IF;
 IF (SELECT count(*) FROM public.study_group_members WHERE user_id=u)>=80 THEN RAISE EXCEPTION 'Limite de grupos atingido.'; END IF;
 IF (SELECT count(*) FROM public.study_group_members WHERE group_id=p_group AND active)>=1000 THEN RAISE EXCEPTION 'Grupo atingiu o limite de membros.'; END IF;
 INSERT INTO public.study_group_members(group_id,user_id,role,active)
 VALUES(p_group,u,'member',true) ON CONFLICT(group_id,user_id) DO UPDATE SET active=true,joined_at=now();
 RETURN 'Você entrou no grupo!';
END $$;

CREATE FUNCTION public.study_group_set_competition(p_group uuid,p_enabled boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF p_enabled IS NULL OR coalesce(caderno_groups_internal.role_of(p_group),'')<>'owner' THEN RAISE EXCEPTION 'Apenas o dono pode alterar a competição.'; END IF;
 PERFORM 1 FROM public.study_groups WHERE id=p_group FOR UPDATE;
 IF coalesce(caderno_groups_internal.role_of(p_group),'')<>'owner' THEN RAISE EXCEPTION 'Grupo indisponível.'; END IF;
 UPDATE public.study_groups SET competition_enabled=p_enabled WHERE id=p_group;
END $$;

-- Ledger contains only identifiers and catalog labels, never question text,
-- actual answers, flashcard content or other private material.
CREATE TABLE public.study_competition_events (
 group_id uuid NOT NULL REFERENCES public.study_groups(id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 day date NOT NULL, kind text NOT NULL CHECK(kind IN ('question','deck')),
 item_id uuid NOT NULL, event_key text NOT NULL, area text NOT NULL, subject text NOT NULL,
 PRIMARY KEY(group_id,user_id,day,kind,item_id),
 UNIQUE(group_id,user_id,kind,item_id,event_key)
);
CREATE TABLE public.study_competition_daily (
 group_id uuid NOT NULL REFERENCES public.study_groups(id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 day date NOT NULL, questions integer NOT NULL DEFAULT 0, cards integer NOT NULL DEFAULT 0,
 PRIMARY KEY(group_id,day,user_id)
);
CREATE TABLE public.study_competition_topics (
 group_id uuid NOT NULL REFERENCES public.study_groups(id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 day date NOT NULL, kind text NOT NULL, area text NOT NULL, subject text NOT NULL, total integer NOT NULL DEFAULT 0,
 PRIMARY KEY(group_id,day,user_id,kind,area,subject)
);
CREATE TABLE public.study_competition_goals (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 group_id uuid NOT NULL REFERENCES public.study_groups(id) ON DELETE CASCADE,
 day date NOT NULL, kind text NOT NULL CHECK(kind IN ('question','deck')), area text NOT NULL CHECK(length(area) BETWEEN 1 AND 160),
 subject text NOT NULL DEFAULT '' CHECK(length(subject)<=200),
 target integer NOT NULL CHECK(target BETWEEN 1 AND 300),
 bonus integer NOT NULL CHECK(bonus BETWEEN 1 AND 200),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(group_id,day,kind,area,subject)
);
CREATE INDEX study_competition_goals_date ON public.study_competition_goals(group_id,day);
ALTER TABLE public.study_competition_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.study_competition_daily ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.study_competition_topics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.study_competition_goals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.study_competition_events,public.study_competition_daily,public.study_competition_topics,public.study_competition_goals FROM PUBLIC,anon,authenticated;

CREATE FUNCTION caderno_groups_internal.competition_day() RETURNS date
LANGUAGE sql STABLE SET search_path='' AS $$ SELECT (statement_timestamp() AT TIME ZONE 'America/Sao_Paulo')::date $$;

CREATE FUNCTION caderno_groups_internal.record_competition(p_user uuid,p_kind text,p_id uuid,p_key text,p_area text,p_subject text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE g record; d date:=caderno_groups_internal.competition_day(); stamped uuid; q int; f int;
BEGIN
 IF auth.uid() IS DISTINCT FROM p_user OR p_area IS NULL OR p_subject IS NULL THEN RETURN; END IF;
 p_area:=left(p_area,160); p_subject:=left(p_subject,200);
 -- No full-catalog scan; one user's eligible memberships and point totals.
 FOR g IN SELECT m.group_id FROM public.study_group_members m JOIN public.study_groups s ON s.id=m.group_id
   WHERE m.user_id=p_user AND m.active AND s.competition_enabled ORDER BY m.group_id
 LOOP
  INSERT INTO public.study_competition_daily(group_id,user_id,day) VALUES(g.group_id,p_user,d) ON CONFLICT DO NOTHING;
  SELECT questions,cards INTO q,f FROM public.study_competition_daily
   WHERE group_id=g.group_id AND user_id=p_user AND day=d FOR UPDATE;
  IF (p_kind='question' AND q>=300) OR (p_kind='deck' AND f>=500) THEN CONTINUE; END IF;
  INSERT INTO public.study_competition_events(group_id,user_id,day,kind,item_id,event_key,area,subject)
   VALUES(g.group_id,p_user,d,p_kind,p_id,p_key,p_area,p_subject)
   ON CONFLICT DO NOTHING RETURNING item_id INTO stamped;
  IF NOT FOUND THEN CONTINUE; END IF;
  UPDATE public.study_competition_daily SET questions=questions+(p_kind='question')::int,cards=cards+(p_kind='deck')::int
   WHERE group_id=g.group_id AND user_id=p_user AND day=d;
  INSERT INTO public.study_competition_topics(group_id,user_id,day,kind,area,subject,total)
   VALUES(g.group_id,p_user,d,p_kind,p_area,p_subject,1)
   ON CONFLICT(group_id,day,user_id,kind,area,subject) DO UPDATE SET total=public.study_competition_topics.total+1;
 END LOOP;
END $$;

CREATE FUNCTION caderno_groups_internal.competition_answer() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a text; s text;
BEGIN
 IF auth.uid() IS DISTINCT FROM NEW.user_id OR NOT isfinite(NEW.answered_at)
 OR NEW.answered_at < statement_timestamp()-interval '3 days' OR NEW.answered_at > statement_timestamp()+interval '5 minutes'
 OR length(btrim(coalesce(NEW.selected,'')))=0 THEN RETURN NEW; END IF;
 IF TG_OP='UPDATE' THEN IF NEW.answered_at=OLD.answered_at THEN RETURN NEW; END IF; END IF;
 IF NEW.bank='public' THEN SELECT area,subject INTO a,s FROM public.public_questions WHERE id=NEW.question_id;
 ELSIF NEW.bank='private' THEN SELECT area,subject INTO a,s FROM public.questions WHERE id=NEW.question_id AND user_id=NEW.user_id;
 ELSE RETURN NEW; END IF;
 IF FOUND THEN PERFORM caderno_groups_internal.record_competition(NEW.user_id,'question',NEW.question_id,extract(epoch from NEW.answered_at)::text,a,s); END IF;
 RETURN NEW;
END $$;

CREATE FUNCTION caderno_groups_internal.competition_review() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a text; s text;
BEGIN
 IF auth.uid() IS DISTINCT FROM NEW.user_id OR NEW.rating NOT IN ('nao_sei','dificil','sei') OR NOT isfinite(NEW.reviewed_at)
 OR NEW.reviewed_at < statement_timestamp()-interval '3 days' OR NEW.reviewed_at > statement_timestamp()+interval '5 minutes' THEN RETURN NEW; END IF;
 SELECT d.area,d.subject INTO a,s FROM public.flashcards c JOIN public.flashcard_decks d ON d.id=c.deck_id
  WHERE c.id=NEW.card_id AND c.user_id=NEW.user_id AND d.user_id=NEW.user_id;
 IF FOUND THEN PERFORM caderno_groups_internal.record_competition(NEW.user_id,'deck',NEW.card_id,NEW.id::text,a,s); END IF;
 RETURN NEW;
END $$;

CREATE TRIGGER caderno_competition_answer AFTER INSERT OR UPDATE OF answered_at ON public.user_answers
 FOR EACH ROW EXECUTE FUNCTION caderno_groups_internal.competition_answer();
CREATE TRIGGER caderno_competition_review AFTER INSERT ON public.flashcard_reviews
 FOR EACH ROW EXECUTE FUNCTION caderno_groups_internal.competition_review();

CREATE FUNCTION public.study_competition_create_goal(p_group uuid,p_day date,p_kind text,p_area text,p_subject text,p_target int,p_bonus int)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE g uuid; d date:=caderno_groups_internal.competition_day();
BEGIN
 IF coalesce(caderno_groups_internal.role_of(p_group),'') NOT IN ('owner','admin') THEN RAISE EXCEPTION 'Apenas administradores podem criar metas.'; END IF;
 PERFORM 1 FROM public.study_groups WHERE id=p_group AND competition_enabled FOR UPDATE;
 IF NOT FOUND OR coalesce(caderno_groups_internal.role_of(p_group),'') NOT IN ('owner','admin') THEN RAISE EXCEPTION 'Competição indisponível.'; END IF;
 IF p_day IS NULL OR p_day<d OR p_day>d+30 OR p_kind NOT IN ('question','deck') OR p_target IS NULL OR p_bonus IS NULL OR p_target NOT BETWEEN 1 AND 300 OR p_bonus NOT BETWEEN 1 AND 200 THEN RAISE EXCEPTION 'Meta inválida.'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.public_questions WHERE area=btrim(p_area) AND (coalesce(btrim(p_subject),'')='' OR subject=btrim(p_subject))) THEN RAISE EXCEPTION 'Selecione uma área e assunto do catálogo.'; END IF;
 IF (SELECT count(*) FROM public.study_competition_goals WHERE group_id=p_group AND day=p_day)>=10 THEN RAISE EXCEPTION 'Limite de 10 metas por dia.'; END IF;
 INSERT INTO public.study_competition_goals(group_id,day,kind,area,subject,target,bonus)
 VALUES(p_group,p_day,p_kind,btrim(p_area),btrim(coalesce(p_subject,'')),p_target,p_bonus) RETURNING id INTO g;
 RETURN g;
END $$;

CREATE FUNCTION public.study_competition_goals_today(p_group uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE d date:=caderno_groups_internal.competition_day(); u uuid:=auth.uid();
BEGIN
 IF caderno_groups_internal.role_of(p_group) IS NULL OR NOT EXISTS(SELECT 1 FROM public.study_groups WHERE id=p_group AND competition_enabled) THEN RAISE EXCEPTION 'Competição indisponível.'; END IF;
 RETURN jsonb_build_object('day',d,'goals',coalesce((
  SELECT jsonb_agg(to_jsonb(g)||jsonb_build_object('progress',least(g.target,coalesce((SELECT sum(t.total) FROM public.study_competition_topics t
    WHERE t.group_id=g.group_id AND t.day=g.day AND t.user_id=u AND t.kind=g.kind AND t.area=g.area AND (g.subject='' OR t.subject=g.subject)),0))) ORDER BY g.created_at,g.id)
  FROM public.study_competition_goals g WHERE g.group_id=p_group AND g.day=d
 ),'[]'::jsonb));
END $$;

CREATE FUNCTION public.study_competition_ranking(p_group uuid,p_period text DEFAULT 'week',p_offset integer DEFAULT 0) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE d date:=caderno_groups_internal.competition_day(); start_day date;
BEGIN
 IF caderno_groups_internal.role_of(p_group) IS NULL OR NOT EXISTS(SELECT 1 FROM public.study_groups WHERE id=p_group AND competition_enabled) THEN RAISE EXCEPTION 'Competição indisponível.'; END IF;
 IF p_period NOT IN ('week','month','all') OR p_period IS NULL THEN RAISE EXCEPTION 'Período inválido.'; END IF;
 start_day:=CASE p_period WHEN 'week' THEN date_trunc('week',d::timestamp)::date WHEN 'month' THEN date_trunc('month',d::timestamp)::date ELSE '-infinity'::date END;
 RETURN (
  WITH base AS (
    SELECT user_id,sum(questions::bigint*2+cards) points FROM public.study_competition_daily
    WHERE group_id=p_group AND day>=start_day AND day<=d GROUP BY user_id
  ), completed AS (
    SELECT t.user_id,g.id,g.bonus FROM public.study_competition_goals g
    JOIN public.study_competition_topics t ON t.group_id=g.group_id AND t.day=g.day AND t.kind=g.kind AND t.area=g.area AND (g.subject='' OR t.subject=g.subject)
    WHERE g.group_id=p_group AND g.day>=start_day AND g.day<=d
    GROUP BY t.user_id,g.id,g.bonus,g.target HAVING sum(t.total)>=g.target
  ), bonuses AS (SELECT user_id,sum(bonus) points FROM completed GROUP BY user_id),
  scored AS (
   SELECT m.user_id,coalesce(nullif(btrim(p.display_name),''),'Estudante') name,p.avatar_path,
    coalesce(b.points,0)+coalesce(x.points,0) points
   FROM public.study_group_members m LEFT JOIN public.profiles p ON p.id=m.user_id LEFT JOIN base b ON b.user_id=m.user_id LEFT JOIN bonuses x ON x.user_id=m.user_id
   WHERE m.group_id=p_group AND m.active
  ), ranked AS (
   SELECT user_id,name,avatar_path,points,dense_rank() over(ORDER BY points DESC) rank FROM scored
  ), top3 AS (SELECT * FROM ranked WHERE points>0 ORDER BY rank,user_id LIMIT 3),
  page AS (SELECT * FROM ranked ORDER BY rank,user_id LIMIT 24 OFFSET greatest(0,least(coalesce(p_offset,0),10000)))
  SELECT jsonb_build_object('day',d,'start',CASE WHEN p_period='all' THEN NULL ELSE start_day END,
   'total',(SELECT count(*) FROM ranked),'me',(SELECT to_jsonb(r) FROM ranked r WHERE user_id=auth.uid()),
   'podium',coalesce((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.rank,t.user_id) FROM top3 t),'[]'::jsonb),
   'items',coalesce((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.rank,t.user_id) FROM page t),'[]'::jsonb))
 );
END $$;

-- Explicit grants; no RPC allows callers to supply a score/event.
REVOKE ALL ON FUNCTION caderno_groups_internal.competition_day(),caderno_groups_internal.record_competition(uuid,text,uuid,text,text,text),caderno_groups_internal.competition_answer(),caderno_groups_internal.competition_review() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.caderno_profile_save(uuid,text,text),public.study_group_create_v2(text,text,text,text,boolean),public.study_group_discover(text,integer),public.study_group_join_public(uuid),public.study_group_set_competition(uuid,boolean),public.study_competition_create_goal(uuid,date,text,text,text,int,int),public.study_competition_goals_today(uuid),public.study_competition_ranking(uuid,text,integer) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.caderno_profile_save(uuid,text,text),public.study_group_create_v2(text,text,text,text,boolean),public.study_group_discover(text,integer),public.study_group_join_public(uuid),public.study_group_set_competition(uuid,boolean),public.study_competition_create_goal(uuid,date,text,text,text,int,int),public.study_competition_goals_today(uuid),public.study_competition_ranking(uuid,text,integer) TO authenticated;


CREATE OR REPLACE FUNCTION public.study_group_join(p_token uuid) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE g uuid; u uuid:=auth.uid(); mode text; existing boolean;
BEGIN
 IF u IS NULL THEN RAISE EXCEPTION 'Entre na sua conta.'; END IF;
 SELECT group_id INTO g FROM public.study_group_invites WHERE token=p_token AND expires_at>now();
 IF NOT FOUND THEN RAISE EXCEPTION 'Convite inválido ou expirado.'; END IF;
 IF EXISTS(SELECT 1 FROM public.study_groups WHERE id=g AND visibility='public') THEN RETURN public.study_group_join_public(g); END IF;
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
  IF EXISTS(SELECT 1 FROM public.study_groups WHERE id=p_group AND visibility='public') THEN
   INSERT INTO public.study_group_public_blocks(group_id,user_id) VALUES(p_group,p_user) ON CONFLICT DO NOTHING;
  END IF;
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
CREATE OR REPLACE FUNCTION public.study_group_members_list(p_group uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE r text:=caderno_groups_internal.role_of(p_group); result jsonb;
BEGIN
 IF r IS NULL THEN RAISE EXCEPTION 'Grupo indisponível.'; END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',m.user_id,'name',coalesce(nullif(btrim(p.display_name),''),'Estudante'),'role',m.role,'active',m.active,'avatar_path',p.avatar_path)
  ORDER BY m.active DESC,m.joined_at),'[]'::jsonb) INTO result
 FROM public.study_group_members m LEFT JOIN public.profiles p ON p.id=m.user_id
 WHERE m.group_id=p_group AND (m.active OR r IN ('owner','admin'));
 RETURN result;
END $$;
CREATE OR REPLACE FUNCTION public.study_group_messages_list(p_group uuid,p_before bigint DEFAULT NULL,p_search text DEFAULT '',p_pinned boolean DEFAULT false) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
 IF caderno_groups_internal.role_of(p_group) IS NULL THEN RAISE EXCEPTION 'Grupo indisponível.'; END IF;
 IF length(coalesce(p_search,''))>150 THEN RAISE EXCEPTION 'Busca muito longa.'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.seq),'[]'::jsonb) INTO result FROM (
  SELECT m.seq,m.sender_id,p.avatar_path,coalesce(nullif(btrim(p.display_name),''),'Estudante') author,m.body,m.reply_seq,m.pinned,m.created_at,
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
CREATE OR REPLACE FUNCTION public.study_group_materials_list(p_group uuid,p_kind text DEFAULT '',p_search text DEFAULT '',p_offset integer DEFAULT 0) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
 IF caderno_groups_internal.role_of(p_group) IS NULL THEN RAISE EXCEPTION 'Grupo indisponível.'; END IF;
 IF length(coalesce(p_search,''))>150 OR p_offset<0 THEN RAISE EXCEPTION 'Busca inválida.'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.created_at DESC,q.id),'[]'::jsonb) INTO result FROM (
  SELECT t.id,t.kind,t.title,t.area,t.subject,t.created_at,t.allow_import,p.avatar_path,coalesce(nullif(btrim(p.display_name),''),'Estudante') author
  FROM public.study_group_materials t LEFT JOIN public.profiles p ON p.id=t.author_id
  WHERE t.group_id=p_group AND (coalesce(p_kind,'')='' OR t.kind=p_kind)
   AND (coalesce(p_search,'')='' OR strpos(lower(t.title||' '||t.area||' '||t.subject),lower(p_search))>0)
  ORDER BY t.created_at DESC,t.id LIMIT 24 OFFSET p_offset
 ) q; RETURN result;
END $$;
CREATE OR REPLACE FUNCTION public.notebook_community_catalog(p_user_id uuid, p_title text, p_offset integer) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  WITH matching AS (
    SELECT p.id, p.published_at
    FROM public.notebook_publications p
    WHERE p_user_id = auth.uid()
      AND strpos(
        regexp_replace(lower(normalize(p.title, NFD)), U&'[\0300-\036f]', '', 'g'),
        regexp_replace(lower(normalize(left(btrim(coalesce(p_title, '')), 60), NFD)), U&'[\0300-\036f]', '', 'g')
      ) > 0
  ),
  page AS (
    SELECT * FROM matching ORDER BY published_at DESC, id LIMIT 24 OFFSET greatest(p_offset, 0)
  )
  SELECT jsonb_build_object(
    'total', (SELECT count(*) FROM matching),
    'items', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', p.id, 'title', p.title, 'hasCover', p.cover_mime IS NOT NULL,
        'author', coalesce(nullif(btrim(a.display_name), ''), 'Estudante'), 'avatar_path',a.avatar_path,
        'questionCount', (SELECT count(*) FROM public.notebook_publication_questions q WHERE q.publication_id = p.id)
      ) ORDER BY page.published_at DESC, page.id)
      FROM page
      JOIN public.notebook_publications p ON p.id = page.id
      LEFT JOIN public.profiles a ON a.id = p.owner_id
    ), '[]'::jsonb)
  );
$$;
CREATE OR REPLACE FUNCTION public.study_kit_discover(p_query text DEFAULT '',p_area text DEFAULT '',p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',e.id,'title',e.title,'description',e.description,'author',e.author,'avatar_path',e.avatar_path,'items',e.manifest)
  ORDER BY e.published_at DESC,e.id), '[]'::jsonb)
 FROM (SELECT x.id,x.title,x.description,coalesce(nullif(btrim(p.display_name),''),x.author) author,p.avatar_path,x.manifest,x.published_at
  FROM public.study_kit_editions x LEFT JOIN public.profiles p ON p.id=x.owner_id WHERE auth.uid() IS NOT NULL AND x.revoked_at IS NULL AND x.visibility='community'
  AND (coalesce(p_area,'')='' OR EXISTS(SELECT FROM jsonb_array_elements(x.manifest) i WHERE i->>'area'=p_area))
  AND (coalesce(p_query,'')='' OR strpos(lower(concat_ws(' ',x.title,x.description,x.author)),lower(left(p_query,100)))>0
   OR EXISTS(SELECT FROM jsonb_array_elements(x.manifest) i WHERE strpos(lower(concat_ws(' ',i->>'area',i->>'subject')),lower(left(p_query,100)))>0))
  ORDER BY x.published_at DESC,x.id LIMIT 24 OFFSET greatest(0,least(coalesce(p_offset,0),5000))) e
$$;
CREATE OR REPLACE FUNCTION public.study_kit_preview(p_edition uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT jsonb_build_object('id',e.id,'title',e.title,'description',e.description,'author',coalesce(nullif(btrim(p.display_name),''),e.author),'avatar_path',p.avatar_path,
   'items',(SELECT coalesce(jsonb_agg(i.value || jsonb_build_object('available',i.value->>'kind'<>'question' OR q.id IS NOT NULL) ORDER BY i.pos),'[]'::jsonb)
    FROM jsonb_array_elements(e.manifest) WITH ORDINALITY i(value,pos)
    LEFT JOIN public.public_questions q ON i.value->>'kind'='question' AND q.id=(i.value->>'id')::uuid),
   'existing_kit',(SELECT s.kit_id FROM public.study_kit_imports s WHERE s.owner_id=auth.uid() AND s.edition_id=e.id AND s.kit_id IS NOT NULL ORDER BY s.kit_id LIMIT 1))
 FROM public.study_kit_editions e LEFT JOIN public.profiles p ON p.id=e.owner_id WHERE e.id=p_edition AND e.revoked_at IS NULL AND auth.uid() IS NOT NULL
$$;
CREATE FUNCTION public.community_authors_v2(p_ids uuid[]) RETURNS TABLE(id uuid,display_name text,avatar_path text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT p.id,p.display_name,p.avatar_path FROM public.profiles p
 JOIN public.community_authors(p_ids) a ON a.id=p.id
 WHERE auth.uid() IS NOT NULL AND cardinality(p_ids)<=300
$$;
REVOKE ALL ON FUNCTION public.community_authors_v2(uuid[]) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.community_authors_v2(uuid[]) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
