-- Requires 0039. Separate clocks for each account and type of material.
BEGIN;
SET LOCAL lock_timeout = '5s';
LOCK TABLE public.summaries, public.flashcard_decks, public.flashcards,
  public.questions, public.summary_comments, public.user_answers, public.question_notebooks, public.question_notebook_items IN SHARE ROW EXCLUSIVE MODE;

CREATE TABLE catalog_sync.epoch (
  singleton boolean PRIMARY KEY CHECK (singleton), generation uuid NOT NULL DEFAULT gen_random_uuid()
);
INSERT INTO catalog_sync.epoch(singleton) VALUES (true);
CREATE TABLE catalog_sync.owner_revision (
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  resource text NOT NULL CHECK (resource IN ('resumos','baralhos','respostas','cadernos','meu')
    OR resource ~ '^comentarios:[0-9a-f-]{36}$'),
  revision bigint NOT NULL,
  PRIMARY KEY(owner_id,resource)
);
CREATE TABLE catalog_sync.owner_changes (
  owner_id uuid NOT NULL, resource text NOT NULL, item uuid NOT NULL, revision bigint NOT NULL,
  PRIMARY KEY(owner_id,resource,item),
  FOREIGN KEY(owner_id,resource) REFERENCES catalog_sync.owner_revision ON DELETE CASCADE
);
CREATE INDEX owner_changes_cursor ON catalog_sync.owner_changes(owner_id,resource,revision,item);
ALTER TABLE catalog_sync.epoch ENABLE ROW LEVEL SECURITY;
ALTER TABLE catalog_sync.owner_revision ENABLE ROW LEVEL SECURITY;
ALTER TABLE catalog_sync.owner_changes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON catalog_sync.epoch, catalog_sync.owner_revision, catalog_sync.owner_changes
  FROM PUBLIC, anon, authenticated, service_role;
CREATE POLICY own_revision ON catalog_sync.owner_revision FOR SELECT TO authenticated
  USING (owner_id = (SELECT auth.uid()));
CREATE POLICY own_changes ON catalog_sync.owner_changes FOR SELECT TO authenticated
  USING (owner_id = (SELECT auth.uid()));
CREATE POLICY read_epoch ON catalog_sync.epoch FOR SELECT TO authenticated USING ((SELECT auth.uid()) IS NOT NULL);
GRANT SELECT ON catalog_sync.epoch, catalog_sync.owner_revision, catalog_sync.owner_changes TO authenticated;

-- Only IDs, never HTML, review data, images or answers. A card invalidates
-- its deck, including both decks on a move. One increment per owner per statement.
CREATE FUNCTION catalog_sync.capture_study() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  domain_name text := TG_ARGV[0];
  column_name text := TG_ARGV[1];
  source_rows text;
  changes record;
  rev bigint;
BEGIN
  IF TG_OP = 'TRUNCATE' THEN
    UPDATE catalog_sync.epoch SET generation = pg_catalog.gen_random_uuid();
    RETURN NULL;
  END IF;
  -- Separate revisions per summary so opening one never loads other annotations.
  source_rows := format('SELECT user_id, %I AS item, %s AS resource_key FROM changed_rows', column_name,
    CASE WHEN domain_name = 'comentarios' THEN '''comentarios:'' || summary_id::text'
      ELSE quote_literal(domain_name) || '::text' END);
  IF domain_name = 'respostas' THEN source_rows := source_rows || ' WHERE bank = ''public'''; END IF;
  IF TG_OP = 'UPDATE' THEN
    source_rows := source_rows || ' UNION ALL ' || replace(source_rows,'changed_rows','previous_rows');
  END IF;
  FOR changes IN EXECUTE
    'SELECT user_id, resource_key, array_agg(DISTINCT item) AS ids FROM (' || source_rows ||
    ') s GROUP BY user_id,resource_key ORDER BY user_id,resource_key'
  LOOP
    IF NOT EXISTS (SELECT FROM auth.users WHERE id = changes.user_id) THEN CONTINUE; END IF;
    INSERT INTO catalog_sync.owner_revision AS r VALUES (changes.user_id, changes.resource_key, 1)
      ON CONFLICT (owner_id, resource) DO UPDATE SET revision = r.revision + 1
      RETURNING revision INTO rev;
    INSERT INTO catalog_sync.owner_changes
      SELECT changes.user_id, changes.resource_key, unnest(changes.ids), rev
      ON CONFLICT (owner_id,resource,item) DO UPDATE SET revision = excluded.revision;
    IF rev % 1000 = 0 THEN
      DELETE FROM catalog_sync.owner_changes WHERE owner_id = changes.user_id AND resource = changes.resource_key
        AND revision <= rev - 10000;
    END IF;
  END LOOP;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION catalog_sync.capture_study FROM PUBLIC, anon, authenticated, service_role;

DO $$
DECLARE
  spec record;
  suffix text;
BEGIN
  FOR spec IN SELECT * FROM (VALUES ('summaries','resumos','id'),('flashcard_decks','baralhos','id'),
    ('questions','meu','id'),('summary_comments','comentarios','id'),
    ('flashcards','baralhos','deck_id'),('user_answers','respostas','question_id'),
    ('question_notebooks','cadernos','id'),('question_notebook_items','cadernos','notebook_id')) AS t(tab,domain_name,col)
  LOOP
    suffix := format(' FOR EACH STATEMENT EXECUTE FUNCTION catalog_sync.capture_study(%L,%L)',spec.domain_name,spec.col);
    EXECUTE format('CREATE TRIGGER study_insert AFTER INSERT ON public.%I REFERENCING NEW TABLE AS changed_rows',spec.tab) || suffix;
    EXECUTE format('CREATE TRIGGER study_update AFTER UPDATE ON public.%I REFERENCING OLD TABLE AS previous_rows NEW TABLE AS changed_rows',spec.tab) || suffix;
    EXECUTE format('CREATE TRIGGER study_delete AFTER DELETE ON public.%I REFERENCING OLD TABLE AS changed_rows',spec.tab) || suffix;
    EXECUTE format('CREATE TRIGGER study_truncate AFTER TRUNCATE ON public.%I',spec.tab) || suffix;
  END LOOP;
END;
$$;

-- NULL means snapshot. An empty list means an unchanged account resource.
CREATE FUNCTION public.study_sync_changes(p_conta uuid, p_recurso text, p_geracao uuid, p_desde bigint)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  owner_key uuid := auth.uid();
  gen uuid;
  rev bigint;
  changes jsonb;
  summary_key uuid;
BEGIN
  IF owner_key IS NULL OR owner_key IS DISTINCT FROM p_conta THEN RAISE insufficient_privilege; END IF;
  IF p_recurso LIKE 'comentarios:%' THEN
    summary_key := split_part(p_recurso,':',2)::uuid;
    IF p_recurso <> 'comentarios:' || summary_key::text THEN RAISE invalid_parameter_value; END IF;
  ELSIF p_recurso NOT IN ('resumos','baralhos','respostas','cadernos','meu') OR p_recurso IS NULL THEN
    RAISE invalid_parameter_value;
  END IF;
  SELECT generation INTO STRICT gen FROM catalog_sync.epoch WHERE singleton;
  SELECT coalesce((SELECT revision FROM catalog_sync.owner_revision
    WHERE owner_id = owner_key AND resource = p_recurso),0) INTO rev;
  IF gen = p_geracao AND p_desde BETWEEN greatest(0,rev - 10000) AND rev THEN
    SELECT CASE WHEN count(*) > 500 THEN NULL ELSE coalesce(jsonb_agg(jsonb_build_object(
      'id', c.item, 'excluir', CASE WHEN p_recurso = 'resumos' THEN
        NOT EXISTS (SELECT FROM public.summaries s WHERE s.id = c.item AND s.user_id = owner_key)
      WHEN summary_key IS NOT NULL THEN NOT EXISTS (SELECT FROM public.summary_comments m
        WHERE m.user_id = owner_key AND m.summary_id = summary_key AND m.id = c.item)
      WHEN p_recurso = 'meu' THEN NOT EXISTS (SELECT FROM public.questions q WHERE q.user_id = owner_key AND q.id = c.item)
      WHEN p_recurso = 'respostas' THEN NOT EXISTS (SELECT FROM public.user_answers a
        WHERE a.user_id = owner_key AND a.bank = 'public' AND a.question_id = c.item)
      WHEN p_recurso = 'cadernos' THEN NOT EXISTS (SELECT FROM public.question_notebooks n
        WHERE n.user_id = owner_key AND n.id = c.item)
      ELSE NOT EXISTS (SELECT FROM public.flashcard_decks d WHERE d.id = c.item AND d.user_id = owner_key)
      END) ORDER BY c.revision,c.item),'[]'::jsonb) END INTO changes
    FROM (SELECT item, revision FROM catalog_sync.owner_changes
      WHERE owner_id = owner_key AND resource = p_recurso AND revision > p_desde
      ORDER BY revision,item LIMIT 501) c;
  END IF;
  RETURN jsonb_build_object('geracao',gen,'revisao',rev::text,'itens',changes,
    'quantidade',jsonb_array_length(changes));
END;
$$;
REVOKE ALL ON FUNCTION public.study_sync_changes FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.study_sync_changes TO authenticated;
-- Keep notebook_list and its creation of the default notebook for older clients.
-- Return the ordering key so the app can merge only the modified notebooks.
CREATE FUNCTION public.study_notebooks(p_conta uuid, p_ids uuid[]) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL OR p_conta IS DISTINCT FROM auth.uid() THEN RAISE insufficient_privilege; END IF;
  IF p_ids IS NULL AND NOT EXISTS (SELECT FROM public.question_notebooks
    WHERE user_id = p_conta AND is_default) THEN
    PERFORM public.notebook_list(p_conta);
  END IF;
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id',n.id,'name',n.name,'isDefault',n.is_default,'createdAt',n.created_at,
    'questions',coalesce((SELECT jsonb_agg(jsonb_build_object(
      'questionId',coalesce(i.public_question_id,i.private_question_id)) ORDER BY i.created_at,i.id)
      FROM public.question_notebook_items i WHERE i.user_id = p_conta AND i.notebook_id = n.id),'[]'::jsonb)
    ) ORDER BY n.is_default DESC,n.created_at,n.id),'[]'::jsonb)
    FROM public.question_notebooks n
    WHERE n.user_id = p_conta AND (p_ids IS NULL OR n.id = ANY(p_ids)));
END;
$$;
REVOKE ALL ON FUNCTION public.study_notebooks FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.study_notebooks TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
