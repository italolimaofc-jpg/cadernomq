-- Published snapshots are separate from the owner's notebook. Access to both
-- tables goes through the RPCs below, with RLS denying direct access by default.
CREATE TABLE public.notebook_publications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  notebook_id uuid NOT NULL UNIQUE,
  owner_id uuid NOT NULL,
  title text NOT NULL,
  cover_mime text,
  cover_image bytea,
  published_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (notebook_id, owner_id)
    REFERENCES public.question_notebooks (id, user_id) ON DELETE CASCADE,
  CHECK ((cover_mime IS NULL) = (cover_image IS NULL))
);

CREATE TABLE public.notebook_publication_questions (
  publication_id uuid NOT NULL REFERENCES public.notebook_publications (id) ON DELETE CASCADE,
  position integer NOT NULL CHECK (position > 0),
  question_id uuid NOT NULL REFERENCES public.public_questions (id) ON DELETE CASCADE,
  PRIMARY KEY (publication_id, position),
  UNIQUE (publication_id, question_id)
);
CREATE INDEX notebook_publication_question_source ON public.notebook_publication_questions (question_id);
CREATE INDEX notebook_publications_recent ON public.notebook_publications (published_at DESC, id);

ALTER TABLE public.notebook_publications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notebook_publication_questions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.notebook_publications, public.notebook_publication_questions FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.notebook_publication_status(p_user_id uuid, p_notebook_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT jsonb_build_object(
    'publicationId', p.id,
    'publicCount', counts.public_count,
    'excludedCount', counts.excluded_count
  )
  FROM public.question_notebooks n
  LEFT JOIN public.notebook_publications p ON p.notebook_id = n.id
  CROSS JOIN LATERAL (
    SELECT count(i.public_question_id) AS public_count, count(i.private_question_id) AS excluded_count
    FROM public.question_notebook_items i WHERE i.notebook_id = n.id AND i.user_id = n.user_id
  ) counts
  WHERE n.id = p_notebook_id AND n.user_id = p_user_id AND p_user_id = auth.uid();
$$;

CREATE FUNCTION public.notebook_publish(
  p_user_id uuid, p_notebook_id uuid, p_public_count integer, p_excluded_count integer
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  source_title text;
  public_ids uuid[];
  excluded_count bigint;
  published_id uuid;
BEGIN
  IF p_user_id IS NULL OR p_user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Conta inválida para publicar cadernos.';
  END IF;

  SELECT n.name INTO source_title
    FROM public.question_notebooks n WHERE n.id = p_notebook_id AND n.user_id = p_user_id
    FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Caderno indisponível.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.notebook_publications p WHERE p.notebook_id = p_notebook_id) THEN
    RAISE EXCEPTION USING ERRCODE = '40001', MESSAGE = 'Este caderno já foi publicado.';
  END IF;

  SELECT COALESCE(array_agg(i.public_question_id ORDER BY i.created_at, i.id)
      FILTER (WHERE i.public_question_id IS NOT NULL), '{}'::uuid[]),
    count(i.private_question_id)
    INTO public_ids, excluded_count
    FROM public.question_notebook_items i WHERE i.notebook_id = p_notebook_id AND i.user_id = p_user_id;
  IF p_public_count IS DISTINCT FROM cardinality(public_ids) OR p_excluded_count IS DISTINCT FROM excluded_count THEN
    RAISE EXCEPTION USING ERRCODE = '40001', MESSAGE = 'O caderno mudou. Confira a contagem antes de publicar.';
  END IF;

  INSERT INTO public.notebook_publications (notebook_id, owner_id, title, cover_mime, cover_image)
  SELECT p_notebook_id, p_user_id, source_title, c.mime_type, c.image
  FROM (VALUES (p_notebook_id)) source(id)
  LEFT JOIN public.question_notebook_covers c ON c.notebook_id = source.id AND c.user_id = p_user_id
  RETURNING id INTO published_id;

  INSERT INTO public.notebook_publication_questions (publication_id, position, question_id)
  SELECT published_id, q.position, q.id FROM unnest(public_ids) WITH ORDINALITY AS q(id, position);
  RETURN published_id;
END;
$$;

CREATE FUNCTION public.notebook_unpublish(p_user_id uuid, p_notebook_id uuid, p_publication_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF p_user_id IS NULL OR p_user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Conta inválida para despublicar cadernos.';
  END IF;
  PERFORM 1 FROM public.question_notebooks n WHERE n.id = p_notebook_id AND n.user_id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Caderno indisponível.';
  END IF;
  DELETE FROM public.notebook_publications
  WHERE id = p_publication_id AND notebook_id = p_notebook_id AND owner_id = p_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '40001', MESSAGE = 'A publicação mudou.';
  END IF;
END;
$$;

CREATE FUNCTION public.notebook_community_catalog(p_user_id uuid, p_title text, p_offset integer) RETURNS jsonb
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
        'author', coalesce(nullif(btrim(a.display_name), ''), 'Estudante'),
        'questionCount', (SELECT count(*) FROM public.notebook_publication_questions q WHERE q.publication_id = p.id)
      ) ORDER BY page.published_at DESC, page.id)
      FROM page
      JOIN public.notebook_publications p ON p.id = page.id
      LEFT JOIN public.profiles a ON a.id = p.owner_id
    ), '[]'::jsonb)
  );
$$;

CREATE FUNCTION public.notebook_community_preview(p_user_id uuid, p_publication_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT jsonb_build_object(
    'title', p.title,
    'questionCount', (SELECT count(*) FROM public.notebook_publication_questions i WHERE i.publication_id = p.id),
    'questions', COALESCE((
      SELECT jsonb_agg(preview.statement ORDER BY preview.position)
      FROM (
        SELECT q.statement, i.position
        FROM public.notebook_publication_questions i
        JOIN public.public_questions q ON q.id = i.question_id
        WHERE i.publication_id = p.id ORDER BY i.position LIMIT 12
      ) preview
    ), '[]'::jsonb)
  )
  FROM public.notebook_publications p WHERE p.id = p_publication_id AND p_user_id = auth.uid();
$$;

CREATE FUNCTION public.notebook_community_cover(p_user_id uuid, p_publication_id uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT 'data:' || p.cover_mime || ';base64,' || replace(encode(p.cover_image, 'base64'), chr(10), '')
  FROM public.notebook_publications p WHERE p.id = p_publication_id AND p_user_id = auth.uid();
$$;

CREATE FUNCTION public.notebook_community_copy(p_user_id uuid, p_publication_id uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  snapshot public.notebook_publications%ROWTYPE;
  target_id uuid;
  copy_name text;
  suffix text;
  copies integer := 0;
  copied_at timestamptz := now();
BEGIN
  IF p_user_id IS NULL OR p_user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Conta inválida para copiar cadernos.';
  END IF;

  SELECT * INTO snapshot FROM public.notebook_publications p WHERE p.id = p_publication_id FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Caderno indisponível na Comunidade.';
  END IF;

  copy_name := snapshot.title;
  LOOP
    -- The default title is reserved, even if the account has never opened its gallery.
    IF lower(copy_name) <> 'questões salvas' THEN
      INSERT INTO public.question_notebooks (user_id, name) VALUES (p_user_id, copy_name)
      ON CONFLICT (user_id, lower(name)) DO NOTHING RETURNING id INTO target_id;
      EXIT WHEN FOUND;
    END IF;
    copies := copies + 1;
    suffix := CASE WHEN copies = 1 THEN ' (cópia)' ELSE ' (cópia ' || copies || ')' END;
    copy_name := rtrim(left(snapshot.title, 60 - char_length(suffix))) || suffix;
  END LOOP;

  INSERT INTO public.question_notebook_items (notebook_id, user_id, public_question_id, created_at)
  SELECT target_id, p_user_id, q.question_id, copied_at + q.position * interval '1 microsecond'
  FROM public.notebook_publication_questions q WHERE q.publication_id = snapshot.id;
  IF snapshot.cover_image IS NOT NULL THEN
    INSERT INTO public.question_notebook_covers (notebook_id, user_id, mime_type, image)
    VALUES (target_id, p_user_id, snapshot.cover_mime, snapshot.cover_image);
  END IF;

  RETURN target_id;
END;
$$;

REVOKE ALL ON FUNCTION public.notebook_publication_status(uuid, uuid),
  public.notebook_publish(uuid, uuid, integer, integer), public.notebook_unpublish(uuid, uuid, uuid),
  public.notebook_community_catalog(uuid, text, integer), public.notebook_community_preview(uuid, uuid),
  public.notebook_community_cover(uuid, uuid), public.notebook_community_copy(uuid, uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.notebook_publication_status(uuid, uuid),
  public.notebook_publish(uuid, uuid, integer, integer), public.notebook_unpublish(uuid, uuid, uuid),
  public.notebook_community_catalog(uuid, text, integer), public.notebook_community_preview(uuid, uuid),
  public.notebook_community_cover(uuid, uuid), public.notebook_community_copy(uuid, uuid)
  TO authenticated;
