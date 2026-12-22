-- Reverte apenas o protocolo incremental. Preserva a versão e as questões.
BEGIN;
SET LOCAL lock_timeout = '5s';
LOCK TABLE public.public_questions IN SHARE ROW EXCLUSIVE MODE;
DROP TRIGGER public_catalog_revision_on_insert ON public.public_questions;
DROP TRIGGER public_catalog_revision_on_update ON public.public_questions;
DROP TRIGGER public_catalog_revision_on_delete ON public.public_questions;
DROP TRIGGER public_catalog_revision_on_truncate ON public.public_questions;
DROP FUNCTION public.public_catalog_delta;
DROP FUNCTION catalog_sync.page;
DROP FUNCTION catalog_sync.prune;
DROP FUNCTION catalog_sync.capture;
DROP TABLE catalog_sync.changes;
DROP SCHEMA catalog_sync;
ALTER TABLE public.public_catalog_revision DROP COLUMN history_floor;

CREATE OR REPLACE FUNCTION public.bump_public_catalog_revision()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP <> 'TRUNCATE' THEN
    -- Uma instrução sem linhas autorizadas pela RLS não pode invalidar o catálogo.
    IF NOT EXISTS (SELECT 1 FROM changed_rows) THEN
      RETURN NULL;
    END IF;
  END IF;
  UPDATE public.public_catalog_revision
     SET generation = CASE WHEN revision = 9223372036854775807
                           THEN pg_catalog.gen_random_uuid() ELSE generation END,
         revision = CASE WHEN revision = 9223372036854775807
                         THEN 0 ELSE revision + 1 END
   WHERE singleton;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Public catalog revision missing';
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.bump_public_catalog_revision() FROM PUBLIC, anon, authenticated, service_role;

-- A linha de controle serializa incrementos. A alteração e o incremento
-- confirmam ou revertem juntos, inclusive em upserts e importações em lote.
CREATE TRIGGER public_catalog_revision_on_insert
AFTER INSERT ON public.public_questions
REFERENCING NEW TABLE AS changed_rows
FOR EACH STATEMENT EXECUTE FUNCTION public.bump_public_catalog_revision();
CREATE TRIGGER public_catalog_revision_on_update
AFTER UPDATE ON public.public_questions
REFERENCING NEW TABLE AS changed_rows
FOR EACH STATEMENT EXECUTE FUNCTION public.bump_public_catalog_revision();
CREATE TRIGGER public_catalog_revision_on_delete
AFTER DELETE ON public.public_questions
REFERENCING OLD TABLE AS changed_rows
FOR EACH STATEMENT EXECUTE FUNCTION public.bump_public_catalog_revision();
CREATE TRIGGER public_catalog_revision_on_truncate
AFTER TRUNCATE ON public.public_questions
FOR EACH STATEMENT EXECUTE FUNCTION public.bump_public_catalog_revision();

CREATE OR REPLACE FUNCTION public.public_catalog_version()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT pg_catalog.jsonb_build_object('geracao', generation::text, 'revisao', revision::text)
  FROM public.public_catalog_revision
  WHERE singleton;
$$;
REVOKE ALL ON FUNCTION public.public_catalog_version() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.public_catalog_version() TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
