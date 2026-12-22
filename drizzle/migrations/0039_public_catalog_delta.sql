-- Upgrade the installed version-only protocol or bootstrap a new installation.
BEGIN;
SET LOCAL lock_timeout = '5s';
LOCK TABLE public.public_questions IN SHARE ROW EXCLUSIVE MODE;

CREATE TABLE IF NOT EXISTS public.public_catalog_revision (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  generation uuid NOT NULL DEFAULT gen_random_uuid(),
  revision bigint NOT NULL DEFAULT 0 CHECK (revision >= 0)
);
ALTER TABLE public.public_catalog_revision ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.public_catalog_revision FROM PUBLIC, anon, authenticated, service_role;
INSERT INTO public.public_catalog_revision DEFAULT VALUES ON CONFLICT DO NOTHING;
ALTER TABLE public.public_catalog_revision ADD COLUMN history_floor bigint NOT NULL DEFAULT 0;
UPDATE public.public_catalog_revision SET history_floor = revision WHERE singleton;

CREATE SCHEMA catalog_sync;
REVOKE ALL ON SCHEMA catalog_sync FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA catalog_sync TO authenticated;
-- Only the last mutation per UUID matters for a fixed target revision.
CREATE TABLE catalog_sync.changes (
  question_id uuid PRIMARY KEY,
  revision bigint NOT NULL,
  removed boolean NOT NULL
);
CREATE INDEX changes_cursor ON catalog_sync.changes(revision, question_id) INCLUDE (removed);
ALTER TABLE catalog_sync.changes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON catalog_sync.changes FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION catalog_sync.capture() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  next_revision bigint;
BEGIN
  IF TG_OP <> 'TRUNCATE' THEN
    IF NOT EXISTS (SELECT FROM changed_rows) THEN RETURN NULL; END IF;
  END IF;
  -- This row stays locked until COMMIT. No sequence, timestamp or xmin cursor.
  UPDATE public.public_catalog_revision
  SET generation = CASE WHEN TG_OP = 'TRUNCATE' OR revision = 9223372036854775807
                        THEN pg_catalog.gen_random_uuid() ELSE generation END,
      history_floor = CASE WHEN TG_OP = 'TRUNCATE' OR revision = 9223372036854775807
                           THEN 0 ELSE history_floor END,
      revision = CASE WHEN TG_OP = 'TRUNCATE' OR revision = 9223372036854775807
                      THEN 0 ELSE revision + 1 END
  WHERE singleton RETURNING revision INTO STRICT next_revision;
  IF next_revision = 0 THEN
    DELETE FROM catalog_sync.changes;
    RETURN NULL;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    -- A changed primary key must also remove the old identity.
    INSERT INTO catalog_sync.changes
    SELECT prev.id, next_revision, true FROM previous_rows prev
    WHERE NOT EXISTS (SELECT FROM changed_rows n WHERE n.id = prev.id)
    ON CONFLICT (question_id) DO UPDATE SET revision = excluded.revision, removed = true;
  END IF;
  INSERT INTO catalog_sync.changes
  SELECT id, next_revision, TG_OP = 'DELETE' OR tipo NOT IN
    ('fechada','certo_errado','verdadeiro_falso','discursiva') FROM changed_rows
  ON CONFLICT (question_id) DO UPDATE SET revision = excluded.revision, removed = excluded.removed;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION catalog_sync.capture() FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS public_catalog_revision_on_insert ON public.public_questions;
DROP TRIGGER IF EXISTS public_catalog_revision_on_update ON public.public_questions;
DROP TRIGGER IF EXISTS public_catalog_revision_on_delete ON public.public_questions;
DROP TRIGGER IF EXISTS public_catalog_revision_on_truncate ON public.public_questions;
CREATE TRIGGER public_catalog_revision_on_insert AFTER INSERT ON public.public_questions
REFERENCING NEW TABLE AS changed_rows FOR EACH STATEMENT EXECUTE FUNCTION catalog_sync.capture();
CREATE TRIGGER public_catalog_revision_on_update AFTER UPDATE ON public.public_questions
REFERENCING OLD TABLE AS previous_rows NEW TABLE AS changed_rows
FOR EACH STATEMENT EXECUTE FUNCTION catalog_sync.capture();
CREATE TRIGGER public_catalog_revision_on_delete AFTER DELETE ON public.public_questions
REFERENCING OLD TABLE AS changed_rows FOR EACH STATEMENT EXECUTE FUNCTION catalog_sync.capture();
CREATE TRIGGER public_catalog_revision_on_truncate AFTER TRUNCATE ON public.public_questions
FOR EACH STATEMENT EXECUTE FUNCTION catalog_sync.capture();

-- Same generation and revision contract. Older clients ignore the capability.
CREATE OR REPLACE FUNCTION public.public_catalog_version() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object('geracao',generation::text,'revisao',revision::text,'delta',1)
  FROM public.public_catalog_revision WHERE singleton;
$$;
REVOKE ALL ON FUNCTION public.public_catalog_version() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.public_catalog_version() TO authenticated, service_role;

-- Only metadata of the uniformly public bank. Bodies are read through the
-- existing authenticated public_questions SELECT policy, never via this function.
CREATE FUNCTION catalog_sync.page(g uuid, since_rev bigint, target_rev bigint, after_rev bigint, after_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  state public.public_catalog_revision%ROWTYPE;
  items jsonb;
  more boolean;
BEGIN
  IF auth.uid() IS NULL THEN RAISE insufficient_privilege; END IF;
  SELECT * INTO STRICT state FROM public.public_catalog_revision WHERE singleton;
  IF g IS DISTINCT FROM state.generation OR target_rev IS DISTINCT FROM state.revision THEN
    RETURN jsonb_build_object('estado','mudou');
  END IF;
  IF since_rev IS NULL OR since_rev < state.history_floor OR since_rev >= target_rev THEN
    RETURN jsonb_build_object('estado','expirado');
  END IF;
  IF (after_rev IS NULL) <> (after_id IS NULL) OR after_rev <= since_rev OR after_rev > target_rev THEN
    RAISE invalid_parameter_value;
  END IF;
  WITH batch AS MATERIALIZED (
    SELECT revision, question_id, removed FROM catalog_sync.changes
    WHERE revision > since_rev AND revision <= target_rev
      AND (revision,question_id) > (coalesce(after_rev,since_rev), coalesce(after_id,'00000000-0000-0000-0000-000000000000'::uuid))
    ORDER BY revision, question_id LIMIT 81
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',question_id,'revisao',revision::text,'excluir',removed)
                 ORDER BY revision, question_id),'[]'::jsonb),
         (SELECT count(*) > 80 FROM batch)
    INTO items, more FROM (SELECT * FROM batch ORDER BY revision, question_id LIMIT 80) p;
  RETURN jsonb_build_object('estado','ok','geracao',g,'revisao',target_rev::text,
    'itens',items,'quantidade',jsonb_array_length(items),'mais',more);
END;
$$;
REVOKE ALL ON FUNCTION catalog_sync.page FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION catalog_sync.page TO authenticated;
CREATE FUNCTION public.public_catalog_delta(p_geracao uuid, p_desde bigint, p_ate bigint,
  p_revisao bigint DEFAULT NULL, p_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT catalog_sync.page(p_geracao,p_desde,p_ate,p_revisao,p_id);
$$;
REVOKE ALL ON FUNCTION public.public_catalog_delta FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.public_catalog_delta TO authenticated;

-- Maintenance only. The floor and removal of old tombstones commit together.
CREATE FUNCTION catalog_sync.prune() RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  cutoff bigint;
BEGIN
  UPDATE public.public_catalog_revision SET history_floor = greatest(history_floor, revision - 10000)
    WHERE singleton RETURNING history_floor INTO STRICT cutoff;
  DELETE FROM catalog_sync.changes WHERE revision <= cutoff;
END;
$$;
REVOKE ALL ON FUNCTION catalog_sync.prune FROM PUBLIC, anon, authenticated, service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
