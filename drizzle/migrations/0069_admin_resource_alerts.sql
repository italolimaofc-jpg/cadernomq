BEGIN;
-- One incident per metric until recovery. Host samples are inserted by the
-- existing local collector only; no client can manufacture an incident.
CREATE TABLE caderno_monitor_internal.alerts (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 metric text NOT NULL CHECK(metric IN ('cpu','ram','temperature')),
 threshold numeric NOT NULL,
 opened_value numeric NOT NULL,
 peak_value numeric NOT NULL,
 last_value numeric NOT NULL,
 opened_at timestamptz NOT NULL,
 last_seen_at timestamptz NOT NULL,
 resolved_at timestamptz
);
CREATE UNIQUE INDEX monitor_one_active_alert ON caderno_monitor_internal.alerts(metric) WHERE resolved_at IS NULL;
CREATE INDEX monitor_alert_recent ON caderno_monitor_internal.alerts(opened_at DESC);
CREATE INDEX monitor_alert_resolved ON caderno_monitor_internal.alerts(resolved_at) WHERE resolved_at IS NOT NULL;
CREATE TABLE caderno_monitor_internal.alert_deliveries (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 alert_id bigint NOT NULL REFERENCES caderno_monitor_internal.alerts(id) ON DELETE CASCADE,
 installation uuid NOT NULL REFERENCES caderno_push_internal.devices(installation) ON DELETE CASCADE,
 recipient_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 created_at timestamptz NOT NULL DEFAULT now(),
 next_attempt timestamptz NOT NULL DEFAULT now(),
 attempts integer NOT NULL DEFAULT 0,
 sent_at timestamptz,
 UNIQUE(alert_id,installation)
);
CREATE INDEX monitor_alert_delivery_pending ON caderno_monitor_internal.alert_deliveries(next_attempt,id) WHERE sent_at IS NULL;
ALTER TABLE caderno_monitor_internal.alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE caderno_monitor_internal.alert_deliveries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE caderno_monitor_internal.alerts,caderno_monitor_internal.alert_deliveries FROM PUBLIC,anon,authenticated;

CREATE FUNCTION caderno_monitor_internal.detect_alerts() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r record; active_id bigint; new_id bigint;
BEGIN
 PERFORM pg_catalog.pg_advisory_xact_lock(136301212,69);
 FOR r IN
 SELECT v.metric,v.high,v.clear_at,
   CASE WHEN jsonb_typeof(NEW.snapshot->v.k)='number' THEN (NEW.snapshot->>v.k)::numeric END AS measurement
 FROM (VALUES ('cpu','cpu_percent',90,85),('ram','ram_percent',90,85),('temperature','cpu_temp_c',85,80)) v(metric,k,high,clear_at)
 LOOP
   IF r.measurement IS NULL OR r.measurement<0 OR r.measurement>(CASE WHEN r.metric='temperature' THEN 150 ELSE 100 END) THEN CONTINUE; END IF;
   active_id:=NULL;
   SELECT a.id INTO active_id FROM caderno_monitor_internal.alerts a WHERE a.metric=r.metric AND a.resolved_at IS NULL FOR UPDATE;
   IF active_id IS NOT NULL THEN
     UPDATE caderno_monitor_internal.alerts SET last_seen_at=NEW.captured_at,last_value=r.measurement,
       peak_value=greatest(peak_value,r.measurement),
       resolved_at=CASE WHEN r.measurement<r.clear_at THEN NEW.captured_at ELSE NULL END
     WHERE id=active_id AND NEW.captured_at>=last_seen_at;
   ELSIF r.measurement>=r.high THEN
     INSERT INTO caderno_monitor_internal.alerts(metric,threshold,opened_value,peak_value,last_value,opened_at,last_seen_at)
     VALUES(r.metric,r.high,r.measurement,r.measurement,r.measurement,NEW.captured_at,NEW.captured_at)
     RETURNING id INTO new_id;
     -- Enqueue only registered, still valid devices of actual site administrators.
     -- A second authorization/session check occurs in the FCM worker right before delivery.
     IF EXISTS(SELECT 1 FROM caderno_push_internal.settings WHERE singleton AND enabled) THEN
       INSERT INTO caderno_monitor_internal.alert_deliveries(alert_id,installation,recipient_id)
       SELECT new_id,d.installation,d.user_id
       FROM caderno_push_internal.devices d
       JOIN auth.sessions s ON s.id=d.session_id AND s.user_id=d.user_id
       JOIN auth.users u ON u.id=d.user_id
       WHERE u.deleted_at IS NULL AND NOT coalesce(u.is_anonymous,false)
       AND public.has_role(d.user_id,'admin'::public.app_role)
       AND d.last_seen>now()-interval '60 days' AND (s.not_after IS NULL OR s.not_after>now())
       ON CONFLICT DO NOTHING;
     END IF;
   END IF;
 END LOOP;
 -- Keep operational incidents bounded, retaining all unresolved occurrences.
 DELETE FROM caderno_monitor_internal.alerts WHERE resolved_at<now()-interval '30 days';
 RETURN NEW;
END $$;
CREATE TRIGGER monitor_detect_alerts AFTER INSERT ON caderno_monitor_internal.samples
FOR EACH ROW EXECUTE FUNCTION caderno_monitor_internal.detect_alerts();

CREATE FUNCTION public.admin_server_alerts() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
 IF auth.uid() IS NULL OR NOT coalesce(public.has_role(auth.uid(),'admin'::public.app_role),false) THEN
  RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Acesso restrito a administradores.';
 END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.resolved_at IS NOT NULL,t.opened_at DESC,t.id),'[]'::jsonb) INTO result
 FROM (SELECT a.id::text AS id,a.metric,a.threshold,a.opened_value,a.peak_value,a.last_value,a.opened_at,a.last_seen_at,a.resolved_at
 FROM caderno_monitor_internal.alerts a
 ORDER BY a.resolved_at IS NOT NULL,a.opened_at DESC,a.id DESC LIMIT 100) t;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION caderno_monitor_internal.detect_alerts(),public.admin_server_alerts() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.admin_server_alerts() TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
