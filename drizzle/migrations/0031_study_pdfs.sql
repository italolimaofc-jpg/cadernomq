-- Biblioteca privada de PDFs. Nenhum arquivo ou dado existente é alterado.
BEGIN;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('caderno-study-pdfs', 'caderno-study-pdfs', false, 20971520, ARRAY['application/pdf']);

CREATE TABLE public.study_pdfs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 180),
  area text CHECK (area IS NULL OR char_length(btrim(area)) BETWEEN 1 AND 180),
  subject text CHECK (subject IS NULL OR (area IS NOT NULL AND char_length(btrim(subject)) BETWEEN 1 AND 180)),
  size_bytes integer NOT NULL CHECK (size_bytes BETWEEN 1 AND 20971520),
  ready boolean NOT NULL DEFAULT false,
  last_page integer NOT NULL DEFAULT 1 CHECK (last_page BETWEEN 1 AND 100000),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX study_pdfs_owner_created_idx ON public.study_pdfs (user_id, created_at DESC, id DESC);

ALTER TABLE public.study_pdfs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.study_pdfs FROM public, anon, authenticated;
GRANT SELECT, DELETE ON public.study_pdfs TO authenticated;
GRANT INSERT (id, user_id, title, area, subject, size_bytes) ON public.study_pdfs TO authenticated;
GRANT UPDATE (last_page) ON public.study_pdfs TO authenticated;

CREATE POLICY study_pdfs_read_own ON public.study_pdfs FOR SELECT TO authenticated
USING (user_id = (SELECT auth.uid()));
CREATE POLICY study_pdfs_insert_own ON public.study_pdfs FOR INSERT TO authenticated
WITH CHECK (user_id = (SELECT auth.uid()));
CREATE POLICY study_pdfs_update_own ON public.study_pdfs FOR UPDATE TO authenticated
USING (user_id = (SELECT auth.uid()) AND ready) WITH CHECK (user_id = (SELECT auth.uid()) AND ready);
-- O arquivo deve ser removido pela API de Storage antes dos metadados.
CREATE POLICY study_pdfs_delete_own ON public.study_pdfs FOR DELETE TO authenticated
USING (
  user_id = (SELECT auth.uid()) AND NOT EXISTS (
    SELECT 1 FROM storage.objects AS o
    WHERE o.bucket_id = 'caderno-study-pdfs' AND o.name = study_pdfs.user_id::text || '/' || study_pdfs.id::text || '.pdf'
  )
);

-- As políticas restritivas isolam este bucket mesmo se já houver políticas
-- permissivas de Storage para outros recursos do mesmo projeto.
CREATE POLICY study_pdf_objects_owner_boundary ON storage.objects AS RESTRICTIVE FOR ALL TO public
USING (bucket_id <> 'caderno-study-pdfs' OR (
  owner_id = (SELECT auth.uid())::text AND split_part(name, '/', 1) = (SELECT auth.uid())::text
))
WITH CHECK (bucket_id <> 'caderno-study-pdfs' OR (
  owner_id = (SELECT auth.uid())::text AND split_part(name, '/', 1) = (SELECT auth.uid())::text
));
CREATE POLICY study_pdf_objects_no_replacement ON storage.objects AS RESTRICTIVE FOR UPDATE TO public
USING (bucket_id <> 'caderno-study-pdfs') WITH CHECK (bucket_id <> 'caderno-study-pdfs');

CREATE POLICY study_pdf_objects_read ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'caderno-study-pdfs' AND owner_id = (SELECT auth.uid())::text
  AND split_part(name, '/', 1) = (SELECT auth.uid())::text
);
CREATE POLICY study_pdf_objects_upload_boundary ON storage.objects AS RESTRICTIVE FOR INSERT TO authenticated
WITH CHECK (bucket_id <> 'caderno-study-pdfs' OR EXISTS (
  SELECT 1 FROM public.study_pdfs AS d
  WHERE d.user_id = (SELECT auth.uid()) AND NOT d.ready
    AND name = d.user_id::text || '/' || d.id::text || '.pdf'
));
CREATE POLICY study_pdf_objects_upload ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'caderno-study-pdfs' AND owner_id = (SELECT auth.uid())::text
  AND EXISTS (
    SELECT 1 FROM public.study_pdfs AS d
    WHERE d.user_id = (SELECT auth.uid()) AND NOT d.ready
      AND name = d.user_id::text || '/' || d.id::text || '.pdf'
  )
);
CREATE POLICY study_pdf_objects_delete ON storage.objects FOR DELETE TO authenticated
USING (
  bucket_id = 'caderno-study-pdfs' AND owner_id = (SELECT auth.uid())::text
  AND split_part(name, '/', 1) = (SELECT auth.uid())::text
);

-- A confirmação é idempotente: uma resposta de rede perdida não cria outro PDF.
CREATE FUNCTION public.finalize_study_pdf(p_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_owner uuid := auth.uid(); v_doc public.study_pdfs%ROWTYPE;
BEGIN
  IF v_owner IS NULL THEN
    RAISE EXCEPTION 'Conta necessária.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_doc FROM public.study_pdfs WHERE id = p_id AND user_id = v_owner FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM storage.objects AS o
    WHERE o.bucket_id = 'caderno-study-pdfs'
      AND o.owner_id = v_owner::text
      AND o.name = v_owner::text || '/' || p_id::text || '.pdf'
      AND o.metadata->>'size' = v_doc.size_bytes::text
  ) THEN RETURN false; END IF;
  IF NOT v_doc.ready THEN UPDATE public.study_pdfs SET ready = true WHERE id = p_id AND user_id = v_owner; END IF;
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.finalize_study_pdf(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.finalize_study_pdf(uuid) TO authenticated;
COMMIT;
