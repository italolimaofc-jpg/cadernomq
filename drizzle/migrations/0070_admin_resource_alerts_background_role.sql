-- Background jobs have no auth.uid(); check the authoritative role table privately.
BEGIN;
CREATE OR REPLACE FUNCTION caderno_monitor_internal.detect_alerts() RETURNS trigger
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
       AND EXISTS(SELECT 1 FROM public.user_roles ur WHERE ur.user_id=d.user_id AND ur.role='admin'::public.app_role)
       AND d.last_seen>now()-interval '60 days' AND (s.not_after IS NULL OR s.not_after>now())
       ON CONFLICT DO NOTHING;
     END IF;
   END IF;
 END LOOP;
 -- Keep operational incidents bounded, retaining all unresolved occurrences.
 DELETE FROM caderno_monitor_internal.alerts WHERE resolved_at<now()-interval '30 days';
 RETURN NEW;
END $$;
-- Backfill only real, recently opened unresolved incidents (if any).
INSERT INTO caderno_monitor_internal.alert_deliveries(alert_id,installation,recipient_id)
SELECT a.id,d.installation,d.user_id FROM caderno_monitor_internal.alerts a
CROSS JOIN caderno_push_internal.devices d
JOIN auth.sessions s ON s.id=d.session_id AND s.user_id=d.user_id
JOIN auth.users u ON u.id=d.user_id
WHERE a.resolved_at IS NULL AND a.opened_at>now()-interval '15 minutes'
AND u.deleted_at IS NULL AND NOT coalesce(u.is_anonymous,false)
AND EXISTS(SELECT 1 FROM public.user_roles ur WHERE ur.user_id=d.user_id AND ur.role='admin'::public.app_role)
AND d.last_seen>now()-interval '60 days' AND (s.not_after IS NULL OR s.not_after>now())
AND EXISTS(SELECT 1 FROM caderno_push_internal.settings WHERE singleton AND enabled)
ON CONFLICT DO NOTHING;
REVOKE ALL ON FUNCTION caderno_monitor_internal.detect_alerts() FROM PUBLIC,anon,authenticated;
COMMIT;
NOTIFY pgrst,'reload schema';
