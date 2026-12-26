BEGIN;
CREATE SCHEMA IF NOT EXISTS caderno_push_internal;
REVOKE ALL ON SCHEMA caderno_push_internal FROM PUBLIC,anon,authenticated;
CREATE TABLE caderno_push_internal.settings (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 enabled boolean NOT NULL DEFAULT false
);
INSERT INTO caderno_push_internal.settings(singleton) VALUES(true);
CREATE TABLE caderno_push_internal.devices (
 installation uuid PRIMARY KEY,
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 session_id uuid NOT NULL REFERENCES auth.sessions(id) ON DELETE CASCADE,
 token text NOT NULL UNIQUE CHECK(length(token) BETWEEN 20 AND 512),
 last_seen timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX push_devices_user_idx ON caderno_push_internal.devices(user_id,last_seen);
CREATE TABLE caderno_push_internal.outbox (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 installation uuid NOT NULL REFERENCES caderno_push_internal.devices(installation) ON DELETE CASCADE,
 recipient_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 group_id uuid NOT NULL,
 message_seq bigint NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 next_attempt timestamptz NOT NULL DEFAULT now(),
 attempts integer NOT NULL DEFAULT 0,
 UNIQUE(installation,message_seq)
);
CREATE INDEX push_outbox_pending_idx ON caderno_push_internal.outbox(next_attempt,id);
ALTER TABLE caderno_push_internal.settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE caderno_push_internal.devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE caderno_push_internal.outbox ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA caderno_push_internal FROM PUBLIC,anon,authenticated;
ALTER TABLE public.study_group_members ADD COLUMN IF NOT EXISTS muted_until timestamptz;

CREATE FUNCTION public.study_group_push_register(p_installation uuid,p_token text,p_platform text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE u uuid:=auth.uid(); sid uuid;
BEGIN
 IF u IS NULL OR p_installation IS NULL OR p_platform IS DISTINCT FROM 'android' OR p_token IS NULL OR length(p_token) NOT BETWEEN 20 AND 512 OR p_token ~ '[[:space:][:cntrl:]]' THEN RAISE EXCEPTION 'Registro inválido.'; END IF;
 IF coalesce(auth.jwt()->>'session_id','') !~ '^[0-9a-f-]{36}$' THEN RAISE EXCEPTION 'Sessão inválida.'; END IF;
 sid:=(auth.jwt()->>'session_id')::uuid;
 IF NOT EXISTS(SELECT 1 FROM auth.sessions x WHERE x.id=sid AND x.user_id=u AND (x.not_after IS NULL OR x.not_after>now())) THEN RAISE EXCEPTION 'Sessão inválida.'; END IF;
 DELETE FROM caderno_push_internal.devices WHERE token=p_token AND installation<>p_installation;
 DELETE FROM caderno_push_internal.outbox WHERE installation=p_installation AND recipient_id<>u;
 INSERT INTO caderno_push_internal.devices(installation,user_id,session_id,token,last_seen)
 VALUES(p_installation,u,sid,p_token,now())
 ON CONFLICT(installation) DO UPDATE SET user_id=excluded.user_id,session_id=excluded.session_id,token=excluded.token,last_seen=now();
 RETURN (SELECT enabled FROM caderno_push_internal.settings WHERE singleton);
END $$;
CREATE FUNCTION public.study_group_push_unregister(p_installation uuid) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 DELETE FROM caderno_push_internal.devices WHERE installation=p_installation AND user_id=auth.uid();
$$;
CREATE FUNCTION public.study_group_set_mute(p_group uuid,p_duration text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE u uuid:=auth.uid(); until_time timestamptz;
BEGIN
 IF u IS NULL OR p_duration IS NULL OR p_duration NOT IN ('8h','7d','forever','off') THEN RAISE EXCEPTION 'Preferência inválida.'; END IF;
 until_time:=CASE p_duration WHEN '8h' THEN now()+interval '8 hours' WHEN '7d' THEN now()+interval '7 days' WHEN 'forever' THEN 'infinity'::timestamptz ELSE NULL END;
 UPDATE public.study_group_members SET muted_until=until_time WHERE group_id=p_group AND user_id=u AND active;
 IF NOT FOUND THEN RAISE EXCEPTION 'Grupo indisponível.' USING ERRCODE='42501'; END IF;
 RETURN until_time::text;
END $$;
CREATE OR REPLACE FUNCTION public.study_group_list() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',g.id,'name',g.name,'description',g.description,'join_mode',g.join_mode,
  'visibility',g.visibility,'competition_enabled',g.competition_enabled,'role',m.role,
  'members',CASE WHEN m.active THEN (SELECT count(*) FROM public.study_group_members x WHERE x.group_id=g.id AND x.active) ELSE 0 END,
  'unread',CASE WHEN m.active THEN (SELECT count(*) FROM public.study_group_messages x WHERE x.group_id=g.id AND x.seq>m.last_read AND x.sender_id<>auth.uid()) ELSE 0 END,
  'active',m.active,'cover_path',CASE WHEN m.active THEN g.cover_path ELSE NULL END,
  'muted_until',m.muted_until,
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
CREATE FUNCTION caderno_push_internal.enqueue_message() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM caderno_push_internal.settings WHERE singleton AND enabled) THEN RETURN NEW; END IF;
 INSERT INTO caderno_push_internal.outbox(installation,recipient_id,group_id,message_seq)
 SELECT d.installation,d.user_id,NEW.group_id,NEW.seq
 FROM public.study_group_members m JOIN caderno_push_internal.devices d ON d.user_id=m.user_id
 JOIN auth.sessions s ON s.id=d.session_id AND s.user_id=d.user_id
 WHERE m.group_id=NEW.group_id AND m.active AND m.user_id<>NEW.sender_id AND m.last_read<NEW.seq
 AND (m.muted_until IS NULL OR m.muted_until<=now())
 AND d.last_seen>now()-interval '60 days' AND (s.not_after IS NULL OR s.not_after>now())
 ON CONFLICT DO NOTHING;
 RETURN NEW;
END $$;
CREATE TRIGGER study_group_enqueue_push AFTER INSERT ON public.study_group_messages FOR EACH ROW EXECUTE FUNCTION caderno_push_internal.enqueue_message();
REVOKE ALL ON FUNCTION public.study_group_push_register(uuid,text,text),public.study_group_push_unregister(uuid),public.study_group_set_mute(uuid,text),caderno_push_internal.enqueue_message() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.study_group_push_register(uuid,text,text),public.study_group_push_unregister(uuid),public.study_group_set_mute(uuid,text) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
