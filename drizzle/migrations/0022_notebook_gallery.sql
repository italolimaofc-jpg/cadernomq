-- The existing notebook and item policies remain in force. Covers inherit the
-- notebook owner through the composite foreign key and have independent RLS.
CREATE TABLE public.question_notebook_covers (
  notebook_id uuid PRIMARY KEY,
  user_id uuid NOT NULL,
  revision uuid NOT NULL DEFAULT gen_random_uuid(),
  mime_type text NOT NULL,
  image bytea NOT NULL,
  FOREIGN KEY (notebook_id, user_id)
    REFERENCES public.question_notebooks (id, user_id) ON DELETE CASCADE,
  CHECK (octet_length(image) BETWEEN 12 AND 2097152),
  CHECK (CASE mime_type
    WHEN 'image/png' THEN substring(image FROM 1 FOR 8) = decode('89504e470d0a1a0a', 'hex')
    WHEN 'image/jpeg' THEN substring(image FROM 1 FOR 3) = decode('ffd8ff', 'hex')
    WHEN 'image/webp' THEN substring(image FROM 1 FOR 4) = decode('52494646', 'hex')
      AND substring(image FROM 9 FOR 4) = decode('57454250', 'hex')
    ELSE false
  END)
);
ALTER TABLE public.question_notebook_covers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.question_notebook_covers FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.question_notebook_covers TO authenticated;
GRANT ALL ON public.question_notebook_covers TO service_role;
CREATE POLICY "manage own notebook covers" ON public.question_notebook_covers
  FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

CREATE FUNCTION public.notebook_gallery(p_user_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $$
BEGIN
  IF p_user_id IS NULL OR p_user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Conta inválida para carregar cadernos.';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.question_notebooks WHERE user_id = p_user_id AND is_default) THEN
    INSERT INTO public.question_notebooks (user_id, name, is_default)
    VALUES (p_user_id, 'Questões salvas', true)
    ON CONFLICT (user_id) WHERE is_default DO NOTHING;
  END IF;

  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'id', n.id, 'name', n.name, 'isDefault', n.is_default, 'coverRevision', c.revision,
      'questionCount', (SELECT count(*) FROM public.question_notebook_items i
        WHERE i.user_id = p_user_id AND i.notebook_id = n.id)
    ) ORDER BY n.is_default DESC, n.created_at, n.id)
    FROM public.question_notebooks n
    LEFT JOIN public.question_notebook_covers c ON c.notebook_id = n.id AND c.user_id = n.user_id
    WHERE n.user_id = p_user_id
  ), '[]'::jsonb);
END;
$$;

CREATE FUNCTION public.notebook_detail(p_user_id uuid, p_notebook_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public, pg_temp AS $$
  SELECT jsonb_build_object(
    'id', n.id, 'name', n.name, 'isDefault', n.is_default, 'coverRevision', c.revision,
    'questions', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'bank', CASE WHEN i.public_question_id IS NULL THEN 'private' ELSE 'public' END,
      'questionId', COALESCE(i.public_question_id, i.private_question_id)
    ) ORDER BY i.created_at, i.id), '[]'::jsonb)
      FROM public.question_notebook_items i WHERE i.user_id = n.user_id AND i.notebook_id = n.id)
  )
  FROM public.question_notebooks n
  LEFT JOIN public.question_notebook_covers c ON c.notebook_id = n.id AND c.user_id = n.user_id
  WHERE n.user_id = p_user_id AND p_user_id = auth.uid() AND n.id = p_notebook_id;
$$;

CREATE FUNCTION public.notebook_cover(p_user_id uuid, p_notebook_id uuid, p_revision uuid) RETURNS text
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public, pg_temp AS $$
  SELECT 'data:' || mime_type || ';base64,' || replace(encode(image, 'base64'), chr(10), '')
  FROM public.question_notebook_covers
  WHERE user_id = p_user_id AND p_user_id = auth.uid()
    AND notebook_id = p_notebook_id AND revision = p_revision;
$$;

-- Name and cover changes commit together, including creation with a cover.
CREATE FUNCTION public.notebook_save_card(
  p_user_id uuid, p_notebook_id uuid, p_name text, p_change_cover boolean,
  p_cover_mime text DEFAULT NULL, p_cover_base64 text DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $$
DECLARE
  target_id uuid := p_notebook_id;
BEGIN
  IF p_user_id IS NULL OR p_user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Conta inválida para atualizar cadernos.';
  END IF;
  IF target_id IS NULL THEN
    target_id := public.notebook_create(p_user_id, p_name);
  ELSIF NOT EXISTS (SELECT 1 FROM public.question_notebooks WHERE user_id = p_user_id AND id = target_id) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Caderno indisponível.';
  ELSIF p_name IS NOT NULL THEN
    PERFORM public.notebook_rename(p_user_id, target_id, p_name);
  END IF;

  IF p_change_cover THEN
    IF p_cover_base64 IS NULL AND p_cover_mime IS NULL THEN
      DELETE FROM public.question_notebook_covers WHERE notebook_id = target_id AND user_id = p_user_id;
    ELSE
      IF p_cover_mime IS NULL OR p_cover_base64 IS NULL OR octet_length(p_cover_base64) > 2796204 THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Capa inválida.';
      END IF;
      INSERT INTO public.question_notebook_covers (notebook_id, user_id, mime_type, image)
      VALUES (target_id, p_user_id, p_cover_mime, decode(p_cover_base64, 'base64'))
      ON CONFLICT (notebook_id) DO UPDATE SET mime_type = EXCLUDED.mime_type, image = EXCLUDED.image,
        revision = gen_random_uuid();
    END IF;
  END IF;

  RETURN target_id;
END;
$$;

REVOKE ALL ON FUNCTION public.notebook_gallery(uuid), public.notebook_detail(uuid, uuid),
  public.notebook_cover(uuid, uuid, uuid), public.notebook_save_card(uuid, uuid, text, boolean, text, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.notebook_gallery(uuid), public.notebook_detail(uuid, uuid),
  public.notebook_cover(uuid, uuid, uuid), public.notebook_save_card(uuid, uuid, text, boolean, text, text)
  TO authenticated;
