BEGIN;
CREATE TABLE public.summary_covers (
  summary_id uuid PRIMARY KEY REFERENCES public.summaries(id) ON DELETE CASCADE,
  design smallint NOT NULL CHECK (design BETWEEN 1 AND 10),
  tone smallint NOT NULL CHECK (tone BETWEEN 1 AND 10),
  image_path text UNIQUE,
  revision integer NOT NULL CHECK (revision >= 1),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.summary_covers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.summary_covers FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.summary_covers TO authenticated;
GRANT ALL ON public.summary_covers TO service_role;
CREATE POLICY summary_covers_visible ON public.summary_covers FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.summaries s WHERE s.id = summary_id AND (s.user_id = auth.uid() OR s.is_public)));

INSERT INTO storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
VALUES ('summary-covers', 'summary-covers', false, 307200, ARRAY['image/webp'])
ON CONFLICT (id) DO NOTHING;

-- Names are immutable. An upload is staged until the owner commits its metadata.
CREATE POLICY summary_cover_upload ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'summary-covers' AND
  EXISTS (SELECT 1 FROM public.summaries s WHERE s.user_id = auth.uid()
    AND name ~ ('^' || s.user_id::text || '/' || s.id::text || '/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}[.]webp$'))
);
CREATE POLICY summary_cover_read ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'summary-covers' AND (
    split_part(name, '/', 1) = auth.uid()::text OR
    EXISTS (SELECT 1 FROM public.summary_covers c JOIN public.summaries s ON s.id=c.summary_id
            WHERE c.image_path=name AND (s.user_id=auth.uid() OR s.is_public))
  )
);
CREATE POLICY summary_cover_delete ON storage.objects FOR DELETE TO authenticated
USING (
  bucket_id = 'summary-covers' AND split_part(name, '/', 1) = auth.uid()::text
  AND NOT EXISTS (SELECT 1 FROM public.summary_covers c WHERE c.image_path=name)
);

CREATE FUNCTION public.summary_cover_save(
  p_summary_id uuid, p_expected_revision integer, p_design integer, p_tone integer,
  p_image_path text DEFAULT NULL
) RETURNS public.summary_covers
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,storage,pg_catalog AS $$
DECLARE
  v_owner uuid := auth.uid();
  v_cover public.summary_covers;
  v_revision integer;
BEGIN
  IF v_owner IS NULL OR NOT EXISTS(
    SELECT 1 FROM public.summaries WHERE id=p_summary_id AND user_id=v_owner FOR UPDATE
  ) THEN RAISE EXCEPTION 'Resumo inexistente ou não autorizado' USING ERRCODE='42501'; END IF;
  IF p_expected_revision IS NULL OR p_expected_revision < 0 OR p_design IS NULL
     OR p_design NOT BETWEEN 1 AND 10 OR p_tone IS NULL OR p_tone NOT BETWEEN 1 AND 10 THEN
    RAISE EXCEPTION 'Capa inválida' USING ERRCODE='22023';
  END IF;
  SELECT revision INTO v_revision FROM public.summary_covers WHERE summary_id=p_summary_id;
  IF COALESCE(v_revision,0) <> p_expected_revision THEN
    RAISE EXCEPTION 'Capa alterada em outro dispositivo' USING ERRCODE='40001';
  END IF;
  IF p_image_path IS NOT NULL THEN
    IF p_image_path !~ ('^' || v_owner::text || '/' || p_summary_id::text || '/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}[.]webp$')
      OR NOT EXISTS(SELECT 1 FROM storage.objects o WHERE o.bucket_id='summary-covers' AND o.name=p_image_path
       AND lower(o.metadata->>'mimetype')='image/webp' AND (o.metadata->>'size')::bigint BETWEEN 1 AND 307200 FOR SHARE) THEN
      RAISE EXCEPTION 'Imagem de capa inválida' USING ERRCODE='22023';
    END IF;
  END IF;
  INSERT INTO public.summary_covers(summary_id,design,tone,image_path,revision)
  VALUES(p_summary_id,p_design,p_tone,p_image_path,COALESCE(v_revision,0)+1)
  ON CONFLICT(summary_id) DO UPDATE SET design=EXCLUDED.design,tone=EXCLUDED.tone,image_path=EXCLUDED.image_path,
      revision=EXCLUDED.revision,updated_at=now()
  RETURNING * INTO v_cover;
  RETURN v_cover;
END;
$$;
REVOKE ALL ON FUNCTION public.summary_cover_save(uuid,integer,integer,integer,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.summary_cover_save(uuid,integer,integer,integer,text) TO authenticated;
COMMIT;
