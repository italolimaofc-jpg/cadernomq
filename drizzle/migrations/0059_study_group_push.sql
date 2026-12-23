-- Notificações privadas de grupos, por instalação e sessão autenticada.
-- Não ativa envio externo: a operação de habilitação fica em docs/sql.
BEGIN;
CREATE SCHEMA caderno_group_push;
REVOKE ALL ON SCHEMA caderno_group_push FROM PUBLIC,anon,authenticated;
ALTER TABLE public.study_group_members ADD COLUMN muted_until timestamptz;
CREATE TABLE caderno_group_push.settings (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton), enabled boolean NOT NULL DEFAULT false
);
INSERT INTO caderno_group_push.settings VALUES(true,false);
CREATE TABLE caderno_group_push.devices (
 installation uuid PRIMARY KEY,
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 session_id uuid NOT NULL REFERENCES auth.sessions(id) ON DELETE CASCADE,
 token text NOT NULL UNIQUE CHECK(token ~ '^(ExpoPushToken|ExponentPushToken)\[[A-Za-z0-9_-]{10,200}\]$'),
 platform text NOT NULL CHECK(platform IN ('android','ios')),
 refreshed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX group_push_devices_user ON caderno_group_push.devices(user_id);
CREATE TABLE caderno_group_push.jobs (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 group_id uuid NOT NULL, seq bigint NOT NULL,
 installation uuid NOT NULL REFERENCES caderno_group_push.devices(installation) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 state text NOT NULL DEFAULT 'queued' CHECK(state IN ('queued','sending','receipt','checking','done','failed','cancelled')),
 attempts integer NOT NULL DEFAULT 0, next_at timestamptz NOT NULL DEFAULT now(),
 created_at timestamptz NOT NULL DEFAULT now(), requested_at timestamptz,
 request_id bigint, batch_index integer, ticket text, sent_token text, last_code text,
 UNIQUE(seq,installation),
 FOREIGN KEY(group_id,seq) REFERENCES public.study_group_messages(group_id,seq) ON DELETE CASCADE
);
CREATE INDEX group_push_due ON caderno_group_push.jobs(state,next_at);
ALTER TABLE caderno_group_push.settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE caderno_group_push.devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE caderno_group_push.jobs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA caderno_group_push FROM PUBLIC,anon,authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA caderno_group_push FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.study_group_set_mute(p_group uuid,p_duration text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE u uuid:=auth.uid(); until_at timestamptz;
BEGIN
 IF u IS NULL THEN RAISE EXCEPTION 'Entre na sua conta.'; END IF;
 CASE p_duration WHEN 'off' THEN until_at:=NULL;
 WHEN '8h' THEN until_at:=now()+interval '8 hours';
 WHEN '7d' THEN until_at:=now()+interval '7 days';
 WHEN 'forever' THEN until_at:='infinity'::timestamptz;
 ELSE RAISE EXCEPTION 'Duração inválida.'; END CASE;
 UPDATE public.study_group_members SET muted_until=until_at
 WHERE group_id=p_group AND user_id=u AND active;
 IF NOT FOUND THEN RAISE EXCEPTION 'Grupo indisponível.'; END IF;
 IF until_at IS NOT NULL THEN
  UPDATE caderno_group_push.jobs SET state='cancelled'
  WHERE group_id=p_group AND user_id=u AND state='queued';
 END IF;
 RETURN to_jsonb(until_at)#>>'{}';
END $$;

-- Uma instalação é identificada por UUID aleatório, não por um ID escolhido pelo servidor.
-- O token registrado não pode ser transferido para outra conta por uma instalação desconhecida.
CREATE FUNCTION public.study_group_push_register(p_installation uuid,p_token text,p_platform text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE u uuid:=auth.uid(); sid uuid; existing record;
BEGIN
 IF u IS NULL THEN RAISE EXCEPTION 'Entre na sua conta.'; END IF;
 sid:=nullif(auth.jwt()->>'session_id','')::uuid;
 IF sid IS NULL OR NOT EXISTS(SELECT 1 FROM auth.sessions s WHERE s.id=sid AND s.user_id=u) THEN
  RAISE EXCEPTION 'Sessão indisponível.';
 END IF;
 IF p_installation IS NULL OR p_token IS NULL OR p_token !~ '^(ExpoPushToken|ExponentPushToken)\[[A-Za-z0-9_-]{10,200}\]$'
 OR p_platform IS NULL OR p_platform NOT IN ('android','ios') THEN RAISE EXCEPTION 'Dispositivo inválido.'; END IF;
 -- Serializa registros por token, para que duas sessões não tomem a mesma instalação.
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_token,0));
 SELECT installation,user_id INTO existing FROM caderno_group_push.devices WHERE token=p_token FOR UPDATE;
 IF FOUND AND existing.installation<>p_installation THEN
  IF existing.user_id<>u THEN RAISE EXCEPTION 'Dispositivo já registrado.'; END IF;
  DELETE FROM caderno_group_push.devices WHERE installation=existing.installation;
 END IF;
 IF NOT EXISTS(SELECT 1 FROM caderno_group_push.devices WHERE installation=p_installation AND user_id=u)
 AND (SELECT count(*) FROM caderno_group_push.devices WHERE user_id=u)>=10 THEN RAISE EXCEPTION 'Limite de dispositivos atingido.'; END IF;
 -- A troca de conta na MESMA instalação encerra notificações antigas.
 DELETE FROM caderno_group_push.jobs WHERE installation=p_installation AND user_id<>u;
 INSERT INTO caderno_group_push.devices(installation,user_id,session_id,token,platform)
 VALUES(p_installation,u,sid,p_token,p_platform)
 ON CONFLICT(installation) DO UPDATE SET user_id=excluded.user_id,session_id=excluded.session_id,
 token=excluded.token,platform=excluded.platform,refreshed_at=now();
 RETURN EXISTS(SELECT 1 FROM caderno_group_push.settings WHERE enabled);
END $$;

CREATE FUNCTION public.study_group_push_unregister(p_installation uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Entre na sua conta.'; END IF;
 DELETE FROM caderno_group_push.devices WHERE installation=p_installation AND user_id=auth.uid()
 AND session_id=nullif(auth.jwt()->>'session_id','')::uuid;
END $$;

REVOKE ALL ON FUNCTION public.study_group_set_mute(uuid,text), public.study_group_push_register(uuid,text,text), public.study_group_push_unregister(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.study_group_set_mute(uuid,text), public.study_group_push_register(uuid,text,text), public.study_group_push_unregister(uuid) TO authenticated;

-- Inserção idempotente, somente para os membros ativos, distintos do remetente.
-- Um erro de infraestrutura de push nunca deve impedir o envio da mensagem.
CREATE FUNCTION caderno_group_push.enqueue() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM caderno_group_push.settings WHERE enabled) THEN RETURN NEW; END IF;
 INSERT INTO caderno_group_push.jobs(group_id,seq,installation,user_id)
 SELECT NEW.group_id,NEW.seq,d.installation,m.user_id
 FROM public.study_group_members m
 JOIN caderno_group_push.devices d ON d.user_id=m.user_id
 JOIN auth.sessions s ON s.id=d.session_id AND s.user_id=d.user_id
 WHERE m.group_id=NEW.group_id AND m.active AND m.user_id<>NEW.sender_id
 AND (m.muted_until IS NULL OR m.muted_until<=now())
 AND d.refreshed_at>now()-interval '90 days'
 ON CONFLICT(seq,installation) DO NOTHING;
 RETURN NEW;
EXCEPTION WHEN OTHERS THEN
 RAISE WARNING 'Não foi possível enfileirar a notificação de grupo (SQLSTATE %).',SQLSTATE;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION caderno_group_push.enqueue() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER group_push_enqueue AFTER INSERT ON public.study_group_messages
FOR EACH ROW EXECUTE FUNCTION caderno_group_push.enqueue();

-- Checagem imediatamente antes de entregar: não envia a grupos silenciados,
-- membros removidos, mensagens lidas, sessões revogadas ou instalações trocadas.
CREATE FUNCTION caderno_group_push.eligible(p_job bigint) RETURNS text
LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT d.token FROM caderno_group_push.jobs j
 JOIN caderno_group_push.devices d ON d.installation=j.installation AND d.user_id=j.user_id
 JOIN auth.sessions s ON s.id=d.session_id AND s.user_id=d.user_id
 JOIN public.study_group_members m ON m.group_id=j.group_id AND m.user_id=j.user_id AND m.active
 WHERE j.id=p_job AND m.last_read<j.seq AND (m.muted_until IS NULL OR m.muted_until<=now())
 AND d.refreshed_at>now()-interval '90 days'
$$;
REVOKE ALL ON FUNCTION caderno_group_push.eligible(bigint) FROM PUBLIC,anon,authenticated;

-- Worker do servidor (pg_net/pg_cron são habilitados separadamente).
-- Nenhum texto, nome do grupo ou remetente é enviado ao serviço Expo.
CREATE FUNCTION caderno_group_push.tick() RETURNS void
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE j record; resp record; result jsonb; item jsonb; token text;
 headers jsonb:='{"Content-Type":"application/json","Accept":"application/json"}'::jsonb;
 secret text; code text; ticket_id text; req bigint;
 batch jsonb; job_ids bigint[]; pos integer;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM caderno_group_push.settings WHERE enabled) THEN RETURN; END IF;
 -- Apenas um worker por vez; não bloquear outras transações.
 IF NOT pg_catalog.pg_try_advisory_xact_lock(772402590) THEN RETURN; END IF;
 SELECT decrypted_secret INTO secret FROM vault.decrypted_secrets WHERE name='caderno_expo_push_access_token' LIMIT 1;
 IF secret IS NOT NULL THEN headers:=headers||jsonb_build_object('Authorization','Bearer '||secret); END IF;
 -- Confirma tickets e recibos assincronamente. O token antigo nunca revoga um novo.
 FOR j IN SELECT * FROM caderno_group_push.jobs WHERE state IN ('sending','checking')
   AND next_at<=now() ORDER BY next_at,id LIMIT 600 FOR UPDATE SKIP LOCKED
 LOOP
  SELECT status_code,content,timed_out,error_msg INTO resp FROM net._http_response WHERE id=j.request_id;
  IF NOT FOUND AND j.requested_at>now()-interval '2 minutes' THEN
   UPDATE caderno_group_push.jobs SET next_at=now()+interval '10 seconds' WHERE id=j.id;
   CONTINUE;
  END IF;
  IF NOT FOUND OR resp.timed_out OR resp.error_msg IS NOT NULL OR resp.status_code=429 OR resp.status_code>=500 THEN
   -- Timeout de envio é ambíguo: não repetir automaticamente uma entrega possivelmente aceita.
   IF j.state='sending' AND (NOT FOUND OR resp.timed_out OR resp.error_msg IS NOT NULL) THEN
    UPDATE caderno_group_push.jobs SET state='failed',last_code='ambiguous_transport',sent_token=NULL WHERE id=j.id;
   ELSIF j.state='sending' AND j.attempts<3 THEN
    UPDATE caderno_group_push.jobs SET state='queued',next_at=now()+interval '1 minute'*j.attempts,last_code='temporary_http' WHERE id=j.id;
   ELSIF j.state='checking' AND j.created_at>now()-interval '24 hours' THEN
    UPDATE caderno_group_push.jobs SET state='receipt',next_at=now()+interval '5 minutes' WHERE id=j.id;
   ELSE UPDATE caderno_group_push.jobs SET state='failed',last_code='http_error',sent_token=NULL WHERE id=j.id;
   END IF;
   CONTINUE;
  END IF;
  IF resp.status_code IS DISTINCT FROM 200 THEN
   UPDATE caderno_group_push.jobs SET state='failed',last_code='http_error',sent_token=NULL WHERE id=j.id;
   CONTINUE;
  END IF;
  BEGIN
   result:=resp.content::jsonb;
  EXCEPTION WHEN OTHERS THEN
   UPDATE caderno_group_push.jobs SET state='failed',last_code='invalid_response',sent_token=NULL WHERE id=j.id;
   CONTINUE;
  END;
  IF j.state='sending' THEN
   item:=result->'data';
   IF jsonb_typeof(item)='array' THEN item:=item->j.batch_index; END IF;
  ELSE item:=result->'data'->j.ticket; END IF;
  code:=item->'details'->>'error';
  IF code='DeviceNotRegistered' THEN
   DELETE FROM caderno_group_push.devices d WHERE d.installation=j.installation AND d.token=j.sent_token AND d.user_id=j.user_id;
   UPDATE caderno_group_push.jobs SET state='failed',last_code='device_not_registered',sent_token=NULL WHERE id=j.id;
  ELSIF item->>'status'='ok' AND j.state='sending' AND length(item->>'id') BETWEEN 1 AND 100 THEN
   ticket_id:=item->>'id';
   UPDATE caderno_group_push.jobs SET state='receipt',ticket=ticket_id,next_at=now()+interval '15 minutes' WHERE id=j.id;
  ELSIF item->>'status'='ok' AND j.state='checking' THEN
   UPDATE caderno_group_push.jobs SET state='done',sent_token=NULL WHERE id=j.id;
  ELSIF j.state='checking' AND item IS NULL AND j.created_at>now()-interval '24 hours' THEN
   UPDATE caderno_group_push.jobs SET state='receipt',next_at=now()+interval '5 minutes' WHERE id=j.id;
  ELSIF j.state='sending' AND code='MessageRateExceeded' AND j.attempts<3 THEN
   UPDATE caderno_group_push.jobs SET state='queued',next_at=now()+interval '1 minute'*j.attempts,last_code='rate_limit' WHERE id=j.id;
  ELSE
   UPDATE caderno_group_push.jobs SET state='failed',last_code='expo_error',sent_token=NULL WHERE id=j.id;
  END IF;
 END LOOP;
 -- Evita acúmulo e não envia uma fila antiga após uma longa interrupção.
 UPDATE caderno_group_push.jobs SET state='cancelled',sent_token=NULL
 WHERE state='queued' AND created_at<now()-interval '24 hours';
 DELETE FROM caderno_group_push.jobs WHERE created_at<now()-interval '2 days';
 -- Lotes de até 100 notificações; até 300 destinatários por ciclo.
 -- O índice do ticket é persistido porque o Expo responde na ordem enviada.
 batch:='[]'::jsonb; job_ids:=ARRAY[]::bigint[];
 FOR j IN SELECT * FROM caderno_group_push.jobs WHERE state='queued' AND next_at<=now()
  ORDER BY next_at,id LIMIT 300 FOR UPDATE SKIP LOCKED
 LOOP
  token:=caderno_group_push.eligible(j.id);
  IF token IS NULL THEN
   UPDATE caderno_group_push.jobs SET state='cancelled',sent_token=NULL WHERE id=j.id;
   CONTINUE;
  END IF;
  pos:=jsonb_array_length(batch);
  batch:=batch||jsonb_build_array(jsonb_build_object('to',token,'title','Caderno','body','Nova mensagem em um grupo de estudo.',
    'sound','default','priority','high','channelId','mensagens-grupo',
    'ttl',86400,'data',jsonb_build_object('kind','group-message','groupId',j.group_id::text,
    'recipientId',j.user_id::text,'messageId',j.seq::text)));
  job_ids:=array_append(job_ids,j.id);
  UPDATE caderno_group_push.jobs SET state='sending',attempts=attempts+1,batch_index=pos,
   requested_at=now(),next_at=now()+interval '10 seconds',sent_token=token WHERE id=j.id;
  IF jsonb_array_length(batch)=100 THEN
   SELECT net.http_post(url:='https://exp.host/--/api/v2/push/send',headers:=headers,body:=batch,timeout_milliseconds:=10000) INTO req;
   UPDATE caderno_group_push.jobs SET request_id=req WHERE id=ANY(job_ids);
   batch:='[]'::jsonb; job_ids:=ARRAY[]::bigint[];
  END IF;
 END LOOP;
 IF jsonb_array_length(batch)>0 THEN
  SELECT net.http_post(url:='https://exp.host/--/api/v2/push/send',headers:=headers,body:=batch,timeout_milliseconds:=10000) INTO req;
  UPDATE caderno_group_push.jobs SET request_id=req WHERE id=ANY(job_ids);
 END IF;
 batch:='[]'::jsonb; job_ids:=ARRAY[]::bigint[];
 FOR j IN SELECT * FROM caderno_group_push.jobs WHERE state='receipt' AND next_at<=now()
  ORDER BY next_at,id LIMIT 300 FOR UPDATE SKIP LOCKED
 LOOP
  batch:=batch||jsonb_build_array(j.ticket);
  job_ids:=array_append(job_ids,j.id);
  IF jsonb_array_length(batch)=100 THEN
   SELECT net.http_post(url:='https://exp.host/--/api/v2/push/getReceipts',headers:=headers,
     body:=jsonb_build_object('ids',batch),timeout_milliseconds:=10000) INTO req;
   UPDATE caderno_group_push.jobs SET state='checking',request_id=req,requested_at=now(),
    next_at=now()+interval '10 seconds' WHERE id=ANY(job_ids);
   batch:='[]'::jsonb; job_ids:=ARRAY[]::bigint[];
  END IF;
 END LOOP;
 IF jsonb_array_length(batch)>0 THEN
  SELECT net.http_post(url:='https://exp.host/--/api/v2/push/getReceipts',headers:=headers,
    body:=jsonb_build_object('ids',batch),timeout_milliseconds:=10000) INTO req;
  UPDATE caderno_group_push.jobs SET state='checking',request_id=req,requested_at=now(),
   next_at=now()+interval '10 seconds' WHERE id=ANY(job_ids);
 END IF;
END $$;
REVOKE ALL ON FUNCTION caderno_group_push.tick() FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION public.study_group_list()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',g.id,'name',g.name,'description',g.description,'join_mode',g.join_mode,
  'visibility',g.visibility,'competition_enabled',g.competition_enabled,'role',m.role,
  'members',CASE WHEN m.active THEN (SELECT count(*) FROM public.study_group_members x WHERE x.group_id=g.id AND x.active) ELSE 0 END,
  'unread',CASE WHEN m.active THEN (SELECT count(*) FROM public.study_group_messages x WHERE x.group_id=g.id AND x.seq>m.last_read AND x.sender_id<>auth.uid()) ELSE 0 END,
  'active',m.active,'muted_until',CASE WHEN m.active AND m.muted_until>now() THEN m.muted_until ELSE NULL END,'cover_path',CASE WHEN m.active THEN g.cover_path ELSE NULL END,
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
$function$
;
REVOKE ALL ON FUNCTION public.study_group_list() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.study_group_list() TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
