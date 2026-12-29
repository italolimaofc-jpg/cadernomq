-- Reverse only the Stage E read-only RPC. Stage D registry and all records remain.
BEGIN;
SET LOCAL lock_timeout = '5s';
DO $guard$
DECLARE actual text;
BEGIN
 SELECT string_agg(encode(sha256(convert_to(replace(pg_get_functiondef(oid),chr(13),''),'UTF8')),'hex'),'|' ORDER BY proname) INTO actual FROM pg_proc WHERE oid IN ('public.caderno_public_taxonomy_v2()'::regprocedure,'public.caderno_public_taxonomy_version_v2()'::regprocedure);
 IF actual <> '7f9d01f38f6a728a7a8bd8ab5146fe29bb23a0768f20a9588c1948bb9cd8c383|e0c0ccc0c5dae50fdd3da73a34debe12354372a43d996f4c2d3c8034d000952d' THEN RAISE EXCEPTION 'Stage E API changed after deployment'; END IF;
END $guard$;
DROP FUNCTION public.caderno_public_taxonomy_v2();
DROP FUNCTION public.caderno_public_taxonomy_version_v2();
NOTIFY pgrst, 'reload schema';
COMMIT;
