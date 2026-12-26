BEGIN;
CREATE OR REPLACE FUNCTION public.admin_server_metrics()
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER SET search_path = ''
AS $monitor$
DECLARE result jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT COALESCE(public.has_role(auth.uid(), 'admin'::public.app_role), false) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Acesso restrito a administradores.';
  END IF;
  SELECT pg_catalog.jsonb_build_object(
    'latest', (SELECT pg_catalog.jsonb_build_object('captured_at',s.captured_at,'metrics',s.snapshot)
               FROM caderno_monitor_internal.samples s ORDER BY s.captured_at DESC LIMIT 1),
    'history', COALESCE((SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'captured_at',h.captured_at,'cpu_percent',h.snapshot->'cpu_percent',
      'ram_percent',h.snapshot->'ram_percent',
      'cpu_temp_c',h.snapshot->'cpu_temp_c') ORDER BY h.captured_at)
      FROM (SELECT s.captured_at,s.snapshot FROM caderno_monitor_internal.samples s
      WHERE s.captured_at >= pg_catalog.now() - interval '1 hour'
      ORDER BY s.captured_at DESC LIMIT 60) h),'[]'::jsonb)
  ) INTO result;
  RETURN result;
END;
$monitor$;
REVOKE ALL ON FUNCTION public.admin_server_metrics() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_server_metrics() TO authenticated;
COMMIT;
NOTIFY pgrst, 'reload schema';
